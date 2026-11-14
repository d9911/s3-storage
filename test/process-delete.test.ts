import assert from 'node:assert/strict';
import test from 'node:test';
import { processDelete } from '../src/modules/files/application/process-delete.js';
import type { DeleteJob } from '../src/modules/files/domain/file.js';

for (const bucket of ['original-bucket', 'new-bucket', undefined]) {
  test(`delete worker checks saved bucket for proxy upload: ${bucket ?? 'legacy'}`, async () => {
    const job: DeleteJob = { fileId: 'file', leaseId: 'lease', bucket };
    const objects = new Set(['file']);
    let status = 'running';
    const storage = {
      provider: 's3' as const,
      bucket: 'new-bucket',
      async delete(id: string) {
        objects.delete(id);
      },
    };
    await processDelete(
      {
        async claimDelete() {
          return job;
        },
        async completeDelete() {
          status = 'done';
        },
        async retryDelete() {
          status = 'pending';
        },
      },
      storage,
    );
    const mismatched = bucket === 'original-bucket';
    assert.equal(objects.has('file'), mismatched);
    assert.equal(status, mismatched ? 'pending' : 'done');
  });
}
