import { startLocalS3 } from './start-s3.js';
import { withRequestContext } from '../shared/infrastructure/request-context.js';
import { referenceAuthorization } from '../modules/access/infrastructure/reference-authorization.js';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';

import pg from 'pg';

import { configure } from './configuration.js';
import { processDelete } from '../modules/files/application/process-delete.js';
import { createHandler } from '../modules/files/presentation/http/file-handler.js';
import { PostgresFileRepository } from '../modules/files/infrastructure/persistence/postgres-file-repository.js';
import { createFileService } from './create-file-service.js';
import { PostgresStoragePolicies } from '../modules/files/infrastructure/persistence/postgres-storage-policies.js';
import { StorageAdminService } from '../modules/files/application/storage-admin-service.js';
import { storageAdminAuthorization } from '../modules/access/infrastructure/storage-admin-authorization.js';
import { DirectUploadService } from '../modules/files/application/direct-upload-service.js';
import { DirectUploadRouter } from '../modules/files/application/direct-upload-router.js';
import type { StorageProvider } from '../modules/files/domain/file.js';
import { S3Storage } from '../modules/files/infrastructure/storage/s3-storage.js';
import { ValidatedMediaInspector } from '../modules/files/infrastructure/media/media-inspector.js';
import { CryptoFileIdentity } from '../modules/files/infrastructure/identity/crypto-file-identity.js';

export async function startApplication(): Promise<void> {
  if (process.env.FILES_ROLE === 's3') {
    if (process.env.FILES_S3_ENABLED !== 'true')
      throw new Error('FILES_ROLE=s3 requires FILES_S3_ENABLED=true');
    await startLocalS3();
    return;
  }
  if (!process.env.DATABASE_URL) throw new Error('Не задан DATABASE_URL');
  const { authorization, storage, retainedStorage, options } = configure(process.env);
  const pool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    max: 8,
    connectionTimeoutMillis: 5000,
  });
  const repository = new PostgresFileRepository(
    pool,
    new URL('../../../migrations/', import.meta.url),
  );
  if (process.env.FILES_ROLE !== 'worker') await repository.initialize();
  const service = createFileService(
    repository,
    storage,
    authorization.authorizeProject,
    {
      genericFiles: options.genericFiles,
      deleteEnabled: options.deleteEnabled,
      requireManagedReferences: options.requireManagedReferences,
    },
    retainedStorage,
  );
  const policies = new PostgresStoragePolicies(pool);
  const allStorage = [storage, ...retainedStorage];
  const directServices = new Map<StorageProvider, DirectUploadService>();
  for (const candidate of allStorage) {
    if (candidate instanceof S3Storage && candidate.supportsDirectUploads)
      directServices.set(
        candidate.provider,
        new DirectUploadService(
          repository,
          candidate,
          authorization.authorizeProject,
          new ValidatedMediaInspector(),
          new CryptoFileIdentity(),
        ),
      );
  }
  const activeDirect = directServices.get(storage.provider ?? 'yandex');
  const directUploads = directServices.size
    ? new DirectUploadRouter(repository, activeDirect, directServices)
    : undefined;
  let providerReady = false;
  try {
    await storage.ready();
    providerReady = true;
  } catch {
    console.error('Провайдер хранилища не готов; проверьте настройку доступа');
  }
  if (process.env.FILES_ROLE === 'worker') {
    let stopping = false;
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.on(signal, () => {
        stopping = true;
      });
    let iteration = 0;
    const readyStorage = new Set<typeof storage>();
    while (!stopping) {
      let healthy = true;
      for (const candidate of allStorage)
        try {
          // Не удаляем объекты, если настройки провайдера стали небезопасными.
          if (!readyStorage.has(candidate) || iteration % 60 === 0) {
            readyStorage.delete(candidate);
            await candidate.ready();
            readyStorage.add(candidate);
          }
          if (iteration % 60 === 0) {
            await repository.enqueueAbandoned(candidate.provider ?? 'yandex');
            await policies.enqueueRetention(candidate.provider ?? 'yandex');
          }
          await processDelete(repository, candidate);
        } catch {
          healthy = false;
          console.error('Очередь удаления временно недоступна');
        }
      if (healthy) await writeFile('/tmp/files-worker-ready', 'ok');
      iteration++;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    await pool.end();
  } else {
    await startLocalS3();
    const server = createServer(
      withRequestContext(
        createHandler(
          service,
          authorization.authenticate,
          async () => {
            await pool.query('SELECT 1');
            if (!providerReady) {
              await storage.ready();
              providerReady = true;
            }
          },
          {
            ...options,
            directUploads,
            directUploadsEnabled: !!activeDirect,
            directDownloadOrigins: async () => [
              ...new Set(
                (
                  await Promise.all(
                    [...directServices.values()].map((entry) => entry.uploadOrigin()),
                  )
                ).filter((origin): origin is string => !!origin),
              ),
            ],
            maxFileBytes: async (userId) => (await policies.policy(userId)).maxFileBytes,
            storageAdminService: new StorageAdminService(
              new PostgresStoragePolicies(pool),
              storage.provider ?? 'yandex',
            ),
            authenticateStorageAdmin:
              options.authMode === 'timepost' ? storageAdminAuthorization(process.env) : undefined,
            referenceRepository: repository,
            authenticateReferences:
              options.authMode === 'timepost' ? referenceAuthorization(process.env) : undefined,
            storageProvider: storage.provider,
            staticDirectory: new URL('../../public/', import.meta.url),
          },
        ),
      ),
    );
    server.requestTimeout = 90000;
    server.headersTimeout = 15000;
    server.listen(Number(process.env.PORT ?? 3050), '0.0.0.0');
    for (const signal of ['SIGINT', 'SIGTERM'])
      process.on(signal, () =>
        server.close(() => {
          void pool.end();
        }),
      );
  }
}
