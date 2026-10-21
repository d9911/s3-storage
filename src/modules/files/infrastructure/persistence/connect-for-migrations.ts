import { setTimeout } from 'node:timers/promises';

import type { Pool, PoolClient } from 'pg';

const attempts = 12;
const transientCodes = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'EAI_AGAIN',
  '57P03',
  '53300',
]);

function isTransient(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  if ('code' in error && typeof error.code === 'string') {
    return transientCodes.has(error.code) || error.code.startsWith('08');
  }
  // pg-pool does not attach a code to connection timeouts.
  return [
    'Connection terminated due to connection timeout',
    'Connection terminated unexpectedly',
    'timeout exceeded when trying to connect',
  ].includes(error.message);
}

export async function connectForMigrations(pool: Pool, retryDelayMs = 2000): Promise<PoolClient> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await pool.connect();
    } catch (error) {
      if (attempt >= attempts || !isTransient(error)) throw error;
      console.warn(`PostgreSQL временно недоступен; повтор подключения ${attempt + 1}/${attempts}`);
      await setTimeout(retryDelayMs);
    }
  }
}
