import assert from 'node:assert/strict';
import test from 'node:test';

import pg from 'pg';

import { connectForMigrations } from '../src/modules/files/infrastructure/persistence/connect-for-migrations.js';

for (const error of [
  Object.assign(new Error('connection refused'), { code: 'ECONNREFUSED' }),
  new Error('Connection terminated due to connection timeout'),
  Object.assign(new Error('database is starting up'), { code: '57P03' }),
]) {
  test(`startup recovers after a transient connection failure: ${error.message}`, async (context) => {
    const pool = new pg.Pool();
    context.after(() => pool.end());
    context.mock.method(console, 'warn', () => {});
    const client = { release() {} };
    let calls = 0;
    context.mock.method(pool, 'connect', async () => {
      if (++calls === 1) throw error;
      return client;
    });
    assert.equal(await connectForMigrations(pool, 0), client);
    assert.equal(calls, 2);
  });
}

test('startup immediately rejects permanent connection errors', async (context) => {
  const pool = new pg.Pool();
  context.after(() => pool.end());
  const error = Object.assign(new Error('password authentication failed'), { code: '28P01' });
  const connect = context.mock.method(pool, 'connect', async () => {
    throw error;
  });
  await assert.rejects(connectForMigrations(pool, 0), (actual) => actual === error);
  assert.equal(connect.mock.callCount(), 1);
});

test('startup stops after the retry budget and preserves the connection error', async (context) => {
  const pool = new pg.Pool();
  context.after(() => pool.end());
  context.mock.method(console, 'warn', () => {});
  const error = new Error('Connection terminated due to connection timeout');
  const connect = context.mock.method(pool, 'connect', async () => {
    throw error;
  });
  await assert.rejects(connectForMigrations(pool, 0), (actual) => actual === error);
  assert.equal(connect.mock.callCount(), 12);
});
