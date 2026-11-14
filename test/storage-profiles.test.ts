import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';

import sharp from 'sharp';

import { createFileService } from '../src/app/create-file-service.js';
import { createStorage, retainedStorages } from '../src/app/storage-profiles.js';
import { DirectUploadRouter } from '../src/modules/files/application/direct-upload-router.js';
import { DirectUploadService } from '../src/modules/files/application/direct-upload-service.js';
import type { DirectUploadRepositoryPort } from '../src/modules/files/application/ports/direct-upload-repository.js';
import type { FileRepositoryPort } from '../src/modules/files/application/ports/file-repository.js';
import type { FileRecord, StorageProvider } from '../src/modules/files/domain/file.js';
import { CryptoFileIdentity } from '../src/modules/files/infrastructure/identity/crypto-file-identity.js';
import { ValidatedMediaInspector } from '../src/modules/files/infrastructure/media/media-inspector.js';
import { LocalStorage } from '../src/modules/files/infrastructure/storage/local-storage.js';
import { S3Storage } from '../src/modules/files/infrastructure/storage/s3-storage.js';
import { createHandler } from '../src/modules/files/presentation/http/file-handler.js';
import { LocalObjectStore } from '../src/modules/s3/infrastructure/local-object-store.js';
import { createS3Handler } from '../src/modules/s3/presentation/s3-handler.js';
import { FileError } from '../src/shared/application/file-error.js';

const errorCode = (code: string) => (error: unknown) =>
  error instanceof FileError && error.code === code;

async function nativeStorage(t: TestContext, name: string) {
  const directory = await mkdtemp(join(tmpdir(), `files-profile-${name}-`));
  const store = new LocalObjectStore(directory);
  await store.initialize();
  await store.createBucket(`${name}-bucket`);
  const credentials = {
    accessKeyId: `${name}-access`,
    secretAccessKey: `${name}-secret-${'x'.repeat(32)}`,
  };
  const server = createServer(createS3Handler(store, { ...credentials, region: 'auto' }));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
  });
  return {
    store,
    settings: {
      S3_ENDPOINT: `http://127.0.0.1:${address.port}`,
      S3_REGION: 'auto',
      S3_BUCKET: `${name}-bucket`,
      S3_KEY_PREFIX: `${name}/`,
      S3_ACCESS_KEY_ID: credentials.accessKeyId,
      S3_SECRET_ACCESS_KEY: credentials.secretAccessKey,
      S3_ALLOW_INSECURE_LOCAL: 'true',
      S3_PUBLIC_BASE_URL: `https://${name}.media.example.test`,
    },
  };
}

function metadataRepository() {
  const rows = new Map<string, FileRecord>();
  const listedProviders: StorageProvider[] = [];
  const repository: FileRepositoryPort & DirectUploadRepositoryPort = {
    async insert(file) {
      assert.ok(!rows.has(file.id));
      rows.set(file.id, { ...file, status: 'pending' });
    },
    async setStatus(id, status) {
      rows.get(id)!.status = status;
    },
    async get(id) {
      return rows.get(id);
    },
    async list(projectId, limit, cursor, provider) {
      listedProviders.push(provider);
      return [...rows.values()]
        .filter(
          (row) =>
            row.projectId === projectId &&
            row.provider === provider &&
            row.status === 'ready' &&
            (!cursor || row.id > cursor),
        )
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, limit);
    },
    async queueDelete(id) {
      rows.get(id)!.status = 'deleting';
    },
    async deleteStatus() {
      return undefined;
    },
    async setMultipart(id, uploadId) {
      rows.get(id)!.multipartUploadId = uploadId;
    },
    async completeUpload(id, ownerId, work) {
      const file = rows.get(id);
      if (
        !file ||
        file.ownerId !== ownerId ||
        file.status === 'deleting' ||
        file.status === 'deleted'
      )
        throw new FileError('FILE_NOT_FOUND', 'Unknown upload');
      if (file.status !== 'ready') Object.assign(file, await work(file), { status: 'ready' });
      return file;
    },
    async cancelUpload(id, ownerId) {
      const file = rows.get(id);
      if (!file || file.ownerId !== ownerId)
        throw new FileError('FILE_NOT_FOUND', 'Unknown upload');
      if (file.status === 'pending') file.status = 'deleting';
      return file.status;
    },
  };
  return { rows, listedProviders, repository };
}

test('proxy S3 upload retains its bucket and rejects access after a bucket switch', async () => {
  const storage = new S3Storage({
    S3_BUCKET: 'original-bucket',
    S3_REGION: 'test',
    S3_ENDPOINT: 'https://storage.example.test',
    S3_ACCESS_KEY_ID: 'test-access',
    S3_SECRET_ACCESS_KEY: 'test-secret',
  });
  storage.client.send = (async () => ({})) as typeof storage.client.send;
  try {
    const { repository, rows } = metadataRepository();
    const bytes = await sharp({ create: { width: 2, height: 2, channels: 3, background: '#3b7' } })
      .png()
      .toBuffer();
    const file = await createFileService(repository, storage, async () => {}).upload(
      '1',
      '3',
      bytes,
      'image/png',
      'photo.png',
    );
    assert.equal(file.bucket, 'original-bucket');
    assert.equal(rows.get(file.id)!.bucket, 'original-bucket');
    const switchedStorage = {
      provider: 's3' as const,
      bucket: 'new-bucket',
      async ready() {},
      async upload() {},
      async download() {
        throw new Error('Must not read another bucket');
      },
      async delete() {
        throw new Error('Must not delete another bucket');
      },
    };
    const switched = createFileService(repository, switchedStorage, async () => {});
    await assert.rejects(switched.metadata(file.id, '1'), errorCode('STORAGE_PROVIDER_MISMATCH'));
  } finally {
    storage.client.destroy();
  }
});

test('retained profile parser isolates endpoint and credentials and rejects unknown configuration', async () => {
  const active = {
    S3_ENDPOINT: 'https://active.example.test',
    S3_REGION: 'auto',
    S3_BUCKET: 'active-bucket',
    S3_ACCESS_KEY_ID: 'active-access',
    S3_SECRET_ACCESS_KEY: 'active-secret',
  };
  const retained = {
    S3_ENDPOINT: 'https://retained.example.test',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'retained-bucket',
    S3_ACCESS_KEY_ID: 'retained-access',
    S3_SECRET_ACCESS_KEY: 'retained-secret',
  };
  const [storage] = retainedStorages(
    { ...active, FILES_STORAGE_PROFILES: JSON.stringify({ aws: retained }) },
    's3',
  );
  assert.ok(storage instanceof S3Storage);
  try {
    assert.equal(storage.provider, 'aws');
    assert.equal(storage.bucket, 'retained-bucket');
    const url = new URL(
      await storage.presignPut('incoming/user/project/file.png', 'image/png', 1, {}, 60),
    );
    assert.equal(url.hostname, 'retained.example.test');
    assert.ok(url.searchParams.get('X-Amz-Credential')!.startsWith('retained-access/'));
    assert.ok(!url.href.includes('active-access'));
  } finally {
    storage.client.destroy();
  }
  assert.throws(
    () =>
      retainedStorages(
        {
          ...active,
          FILES_STORAGE_PROFILES: JSON.stringify({
            s3: { ...retained, S3_SECRET_ACCESS_KEY: undefined },
          }),
        },
        'aws',
      ),
    /оба S3/,
  );
  for (const value of [
    '{',
    '[]',
    'null',
    '{"unknown":{}}',
    '{"aws":{"DATABASE_URL":"secret"}}',
    '{"aws":{"S3_BUCKET":12}}',
  ])
    assert.throws(() => retainedStorages({ ...active, FILES_STORAGE_PROFILES: value }, 's3'));
  assert.deepEqual(
    retainedStorages({ FILES_STORAGE_PROFILES: JSON.stringify({ s3: active }) }, 's3'),
    [],
  );
});

test('switching upload profile preserves real old S3 and local bytes, inflight completion and merged HTTP history', async (t) => {
  const current = await nativeStorage(t, 'current');
  const old = await nativeStorage(t, 'retained');
  const directory = await mkdtemp(join(tmpdir(), 'files-profile-simulator-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const active = createStorage(current.settings, 's3');
  const retained = retainedStorages(
    {
      ...current.settings,
      FILES_STORAGE_PROFILES: JSON.stringify({
        aws: old.settings,
        simulator: { STORAGE_DIRECTORY: directory },
      }),
    },
    's3',
  );
  assert.ok(active instanceof S3Storage);
  const oldS3 = retained.find((entry) => entry.provider === 'aws');
  const simulator = retained.find((entry) => entry.provider === 'simulator');
  assert.ok(oldS3 instanceof S3Storage);
  assert.ok(simulator instanceof LocalStorage);
  t.after(() => {
    active.client.destroy();
    oldS3.client.destroy();
  });
  await Promise.all([active.ready(), oldS3.ready(), simulator.ready()]);
  const { repository, rows, listedProviders } = metadataRepository();
  const authorize = async (ownerId: string, projectId: string) => {
    if (ownerId !== '1' || projectId !== '3') throw new FileError('PROJECT_FORBIDDEN', 'No access');
  };
  const bytes = await sharp({ create: { width: 3, height: 2, channels: 3, background: '#3b7' } })
    .png()
    .toBuffer();
  const savedS3 = await createFileService(repository, oldS3, authorize).upload(
    '1',
    '3',
    bytes,
    'image/png',
    'old.png',
  );
  const savedLocal = await createFileService(repository, simulator, authorize).upload(
    '1',
    '3',
    bytes,
    'image/png',
    'local.png',
  );
  const oldObjects = await old.store.listObjects(old.settings.S3_BUCKET);
  const inspector = new ValidatedMediaInspector();
  const oldDirect = new DirectUploadService(
    repository,
    oldS3,
    authorize,
    inspector,
    new CryptoFileIdentity(),
  );
  const pending = await oldDirect.init('1', {
    projectId: '3',
    fileName: 'inflight.png',
    mimeType: 'image/png',
    sizeBytes: bytes.length,
  });
  assert.equal(pending.mode, 'put');
  if (pending.mode !== 'put') throw new Error('Expected signed PUT');
  assert.equal(
    (await fetch(pending.uploadUrl, { method: 'PUT', headers: pending.headers, body: bytes }))
      .status,
    200,
  );
  const service = createFileService(
    repository,
    active,
    authorize,
    { deleteEnabled: true },
    retained,
  );
  const activeDirect = new DirectUploadService(
    repository,
    active,
    authorize,
    inspector,
    new CryptoFileIdentity(),
  );
  const router = new DirectUploadRouter(
    repository,
    activeDirect,
    new Map([
      ['s3', activeDirect],
      ['aws', oldDirect],
    ]),
  );
  let uploadsEnabled = false;
  const server = createServer(
    createHandler(
      service,
      async (header) => {
        if (!header) throw new FileError('UNAUTHORIZED', 'Session required');
        return header === 'Bearer owner' ? '1' : '2';
      },
      async () => {},
      {
        directUploads: router,
        directUploadsEnabled: true,
        get uploadsEnabled() {
          return uploadsEnabled;
        },
        storageProvider: 's3',
        contentPrefix: '',
        staticDirectory: new URL('../public/', import.meta.url),
      },
    ),
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  const headers = { Authorization: 'Bearer owner', 'Content-Type': 'application/json' };
  const post = (path: string, body: unknown) =>
    fetch(origin + path, { method: 'POST', headers, body: JSON.stringify(body) });
  const completed = await post('/api/v1/media/upload/complete', { uploadId: pending.uploadId });
  assert.equal(completed.status, 200);
  const oldReady = (await completed.json()).data;
  assert.equal(oldReady.storageProvider, 'aws');
  assert.ok(oldReady.publicationUrl.startsWith('https://retained.media.example.test/'));
  const paused = await post('/api/v1/media/upload/init', {
    projectId: '3',
    fileName: 'paused.png',
    mimeType: 'image/png',
    sizeBytes: bytes.length,
  });
  assert.equal(paused.status, 429);
  assert.equal((await paused.json()).error.code, 'UPLOAD_BUSY');
  assert.equal((await post('/api/v1/files?projectId=3', {})).status, 429);
  const duringSwitch = await fetch(origin + `/api/v1/files/${savedS3.id}/content`, { headers });
  assert.equal(duringSwitch.status, 200);
  assert.deepEqual(Buffer.from(await duringSwitch.arrayBuffer()), bytes);
  assert.equal(rows.size, 3);
  uploadsEnabled = true;
  const initialized = await post('/api/v1/media/upload/init', {
    projectId: '3',
    fileName: 'new.png',
    mimeType: 'image/png',
    sizeBytes: bytes.length,
  });
  assert.equal(initialized.status, 201);
  const session = (await initialized.json()).data;
  assert.equal(new URL(session.uploadUrl).origin, current.settings.S3_ENDPOINT);
  assert.equal(
    (await fetch(session.uploadUrl, { method: 'PUT', headers: session.headers, body: bytes }))
      .status,
    200,
  );
  const activeReadyResponse = await post('/api/v1/media/upload/complete', {
    uploadId: session.uploadId,
  });
  assert.equal(activeReadyResponse.status, 200);
  const activeReady = (await activeReadyResponse.json()).data;
  assert.equal(activeReady.storageProvider, 's3');
  assert.ok(activeReady.publicationUrl.startsWith('https://current.media.example.test/'));
  for (const file of [
    savedS3,
    savedLocal,
    rows.get(pending.uploadId)!,
    rows.get(session.uploadId)!,
  ]) {
    const metadata = await fetch(origin + `/api/v1/files/${file.id}`, { headers });
    assert.equal(metadata.status, 200);
    const savedMetadata = (await metadata.json()).data;
    assert.equal(savedMetadata.storageProvider, file.provider);
    assert.equal(savedMetadata.sizeBytes, bytes.length);
    assert.equal(savedMetadata.width, 3);
    assert.equal(savedMetadata.height, 2);
    assert.ok(savedMetadata.url.startsWith('/api/v1/files/'));
    if (file.provider === 'simulator') assert.equal(savedMetadata.publicationUrl, undefined);
    else
      assert.ok(
        savedMetadata.publicationUrl.startsWith(
          file.provider === 'aws'
            ? 'https://retained.media.example.test/'
            : 'https://current.media.example.test/',
        ),
      );
    const content = await fetch(origin + `/api/v1/files/${file.id}/content`, { headers });
    assert.equal(content.status, 200);
    assert.deepEqual(Buffer.from(await content.arrayBuffer()), bytes);
    const thumbnail = await fetch(origin + `/api/v1/files/${file.id}/thumbnail`, { headers });
    assert.equal(thumbnail.status, 200);
    assert.equal(
      (await sharp(Buffer.from(await thumbnail.arrayBuffer())).metadata()).format,
      'webp',
    );
    const denied = await fetch(origin + `/api/v1/files/${file.id}/content`, {
      headers: { Authorization: 'Bearer stranger' },
    });
    assert.equal(denied.status, 403);
  }
  const download = await fetch(origin + `/api/v1/files/${pending.uploadId}/download`, { headers });
  assert.equal(download.status, 200);
  const signedOld = (await download.json()).data.url;
  assert.equal(new URL(signedOld).origin, old.settings.S3_ENDPOINT);
  assert.deepEqual(Buffer.from(await (await fetch(signedOld)).arrayBuffer()), bytes);
  assert.equal((await fetch(origin + `/api/v1/files/${savedLocal.id}`)).status, 401);
  const actualIds: string[] = [];
  let cursor: string | null = null;
  do {
    const response: Response = await fetch(
      origin + `/api/v1/files?projectId=3&limit=2${cursor ? `&cursor=${cursor}` : ''}`,
      { headers },
    );
    assert.equal(response.status, 200);
    const page = (await response.json()).data;
    actualIds.push(...page.items.map((file: { id: string }) => file.id));
    cursor = page.nextCursor;
    assert.ok(actualIds.length <= 4);
  } while (cursor);
  assert.deepEqual(actualIds, [...rows.keys()].sort());
  assert.equal(new Set(actualIds).size, 4);
  assert.deepEqual([...new Set(listedProviders)].sort(), ['aws', 's3', 'simulator']);
  assert.deepEqual(await readFile(simulator.path(savedLocal.id)), bytes);
  assert.equal((await current.store.listObjects(current.settings.S3_BUCKET)).objects.length, 1);
  const original = (await old.store.listObjects(old.settings.S3_BUCKET)).objects.find(
    (object) => object.key === oldObjects.objects[0]!.key,
  );
  assert.equal(original?.etag, oldObjects.objects[0]!.etag);
  assert.equal(rows.get(savedS3.id)!.provider, 'aws');
  const unknown: FileRecord = { ...rows.get(pending.uploadId)!, id: randomUUID(), provider: 'r2' };
  const wrongBucket: FileRecord = {
    ...rows.get(pending.uploadId)!,
    id: randomUUID(),
    bucket: 'other-bucket',
  };
  rows.set(unknown.id, unknown);
  rows.set(wrongBucket.id, wrongBucket);
  await assert.rejects(service.metadata(unknown.id, '1'), errorCode('STORAGE_PROVIDER_MISMATCH'));
  await assert.rejects(
    service.metadata(wrongBucket.id, '1'),
    errorCode('STORAGE_PROVIDER_MISMATCH'),
  );
  await assert.rejects(router.downloadUrl(wrongBucket), errorCode('STORAGE_PROVIDER_MISMATCH'));
  await assert.rejects(router.complete('2', pending.uploadId), errorCode('FILE_NOT_FOUND'));
});
