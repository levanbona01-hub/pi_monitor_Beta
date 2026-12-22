import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const workerPaths = ['../worker.js', '../PiMonitor_API_v2_5_0_dev.js'];
const schemaPath = '../migrations/0000_wallet_core.sql';
const enrichmentIndexPath = '../migrations/0018_wallet_history_enrichment_index.sql';

for (const workerPath of workerPaths) {
  test(`storeEffects uses idempotent batched inserts without per-effect D1 reads: ${workerPath}`, async () => {
    const source = await readFile(new URL(workerPath, import.meta.url), 'utf8');
    const start = source.indexOf('async function storeEffects(');
    const end = source.indexOf('export function horizonBase(', start);
    assert.notEqual(start, -1, 'storeEffects function must exist');
    assert.ok(end > start, 'storeEffects function boundary must exist');
    const body = source.slice(start, end);

    assert.equal(body.includes('SELECT 1 AS ok FROM wallet_history'), false);
    assert.ok(body.includes('INSERT OR IGNORE INTO wallet_history'));
    assert.ok(body.includes('INSERT OR IGNORE INTO wallet_effects'));
    assert.ok(body.includes('env.DB.batch(batch)'));
  });
}

test('wallet history and effects enforce unique wallet/effect keys', async () => {
  const schema = await readFile(new URL(schemaPath, import.meta.url), 'utf8');
  assert.ok(schema.includes('UNIQUE(wallet_id,effect_id)'));
  const effectsTable = schema.slice(schema.indexOf('CREATE TABLE IF NOT EXISTS wallet_effects'));
  assert.ok(effectsTable.includes('UNIQUE(wallet_id,effect_id)'));
});

for (const workerPath of workerPaths) {
  test(`scheduled processing is staggered and bounded for Free-tier budgets: ${workerPath}`, async () => {
    const source = await readFile(new URL(workerPath, import.meta.url), 'utf8');
    const scheduledStart = source.indexOf('async scheduled(controller, env, ctx)');
    const scheduledEnd = source.indexOf('async function runScheduledEnrichment', scheduledStart);
    assert.ok(scheduledStart >= 0 && scheduledEnd > scheduledStart);
    const scheduled = source.slice(scheduledStart, scheduledEnd);
    assert.ok(scheduled.includes('minute%4'));
    assert.ok(scheduled.includes('processTelegramOutbox(env,fetch,3)'));
    assert.ok(scheduled.includes('processWebPushOutbox(env,fetch,3)'));
    assert.ok(scheduled.includes('slot===0'));
    assert.ok(scheduled.includes('slot===1'));
    assert.ok(scheduled.includes('slot===2'));
    assert.ok(scheduled.includes('slot===3'));

    const enrichStart = source.indexOf('async function runScheduledEnrichment');
    const enrichEnd = source.indexOf('async function setWalletSyncProgress', enrichStart);
    const enrichment = source.slice(enrichStart, enrichEnd);
    assert.ok(enrichment.includes('idx_wallet_history_enrich_candidates'));
    assert.equal(enrichment.includes('COUNT(*) AS incomplete_total'), false);
    assert.ok(enrichment.includes('enrichHistoryRows(env,wallet,1,null)'));
    assert.ok(source.includes('await processWalletSyncQueue(env,1)'));
    assert.ok(source.includes('enrichHistoryRows(env,wallet,1,0,'));
  });
}

test('migration 0018 creates the partial index used by scheduled enrichment', async () => {
  const migration = await readFile(new URL(enrichmentIndexPath, import.meta.url), 'utf8');
  assert.ok(migration.includes('CREATE INDEX IF NOT EXISTS idx_wallet_history_enrich_candidates'));
  assert.ok(migration.includes('ON wallet_history(wallet_id,id)'));
  assert.ok(migration.includes("COALESCE(effect_operation_transaction_json,'')<>''"));
});
