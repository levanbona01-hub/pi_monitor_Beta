import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workerPaths = ['../worker.js', '../PiMonitor_API_v2_5_0_dev.js'];
const schemaPath = '../migrations/0000_wallet_core.sql';

for (const workerPath of workerPaths) {
  test(`storeEffects uses idempotent batched inserts without per-effect D1 reads: ${workerPath}`, async () => {
    const source = await readFile(new URL(workerPath, import.meta.url), 'utf8');
    const start = source.indexOf('async function storeEffects(');
    const end = source.indexOf('export function horizonBase(', start);
    assert.notEqual(start, -1, 'storeEffects function must exist');
    assert.ok(end > start, 'storeEffects function boundary must exist');
    const body = source.slice(start, end);

    assert.doesNotMatch(body, /SELECT\\s+1\\s+AS\\s+ok\\s+FROM\\s+wallet_history/i);
    assert.match(body, /INSERT OR IGNORE INTO wallet_history/i);
    assert.match(body, /INSERT OR IGNORE INTO wallet_effects/i);
    assert.match(body, /env\\.DB\\.batch\\(batch\\)/);
  });
}

test('wallet history and effects enforce unique wallet/effect keys', async () => {
  const schema = await readFile(new URL(schemaPath, import.meta.url), 'utf8');
  assert.match(schema, /UNIQUE\\s*\\(wallet_id\\s*,\\s*effect_id\\)/i);
  const effectsTable = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS wallet_effects'));
  assert.match(effectsTable, /UNIQUE\\s*\\(wallet_id\\s*,\\s*effect_id\\)/i);
});
