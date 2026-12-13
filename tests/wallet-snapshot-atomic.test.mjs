import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { replaceWalletSnapshots } from '../PiMonitor_API_v2_5_0_dev.js';

async function createFixture() {
  const mf = new Miniflare({
    modules: true,
    scriptPath: fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url)),
    d1Databases: { DB: 'wallet-snapshot-atomic-test' },
    bindings: { PI_NETWORK: 'testnet' },
    compatibilityDate: '2026-12-12'
  });
  const db = await mf.getD1Database('DB');
  const migration = await readFile(new URL('../migrations/0000_wallet_core.sql', import.meta.url), 'utf8');
  for (const statement of migration.replace(/^\s*--.*$/gm, '').split(';').map(part => part.trim()).filter(Boolean)) {
    await db.prepare(statement).run();
  }

  const address = 'G' + 'A'.repeat(55);
  await db.prepare("INSERT INTO wallets(wallet_name,address,history_mode,history_limit,enabled) VALUES(? ,?,'all',400,1)")
    .bind('Snapshot test wallet', address).run();
  const wallet = await db.prepare('SELECT id FROM wallets WHERE address=?').bind(address).first();
  const id = Number(wallet.id);

  await db.prepare(`INSERT INTO wallet_accounts(wallet_id,public_key,available_pi,locked_pi,lock_count,total_pi_assets,sequence,subentry_count,updated_at,account_json)
    VALUES(?,?,?,?,?,?,?,?,?,?)`)
    .bind(id,address,125.5,10,1,135.5,'old-sequence',1,'2026-12-12T00:00:00.000Z','{"snapshot":"old"}').run();
  await db.prepare(`INSERT INTO wallet_tokens(wallet_id,display_name,asset_type,asset_code,asset_issuer,total_balance,available_balance)
    VALUES(?,?,?,?,?,?,?)`)
    .bind(id,'Old token','credit_alphanum4','OLD','G'+'B'.repeat(55),42,42).run();
  await db.prepare(`INSERT INTO wallet_claimables(wallet_id,balance_id,amount,unlock_at,asset_type,asset_code)
    VALUES(?,?,?,?,?,?)`)
    .bind(id,'old-claimable',5,'2030-01-01T00:00:00Z','native','PI').run();
  await db.prepare(`INSERT INTO wallet_balance_history(wallet_id,available_pi,locked_pi,total_pi_assets,token_balances_json,recorded_at)
    VALUES(?,?,?,?,?,?)`)
    .bind(id,125.5,10,135.5,'[]','2026-12-12T00:00:00.000Z').run();

  return { mf, db, id, address, env: { DB: db } };
}

function makeSnapshot(id, address, { tokenCodes = ['NEW'], claimableIds = ['new-claimable'], available = 250 } = {}) {
  const balances = [
    { asset_type: 'native', balance: String(available), selling_liabilities: '2', buying_liabilities: '0' },
    ...tokenCodes.map((code, index) => ({
      asset_type: 'credit_alphanum4', asset_code: code, asset_issuer: 'G' + 'C'.repeat(55),
      balance: String(index + 1), selling_liabilities: '0', buying_liabilities: '0'
    }))
  ];
  const claimables = claimableIds.map((claimableId, index) => ({
    id: claimableId, amount: String(index + 1), sponsor: 'G' + 'D'.repeat(55),
    claimants: [{ predicate: { abs_before: '2031-01-01T00:00:00Z' } }],
    last_modified_ledger: 123 + index, last_modified_time: '2026-12-13T00:00:00Z',
    asset_type: 'native', asset_code: 'PI', asset_issuer: ''
  }));
  return {
    id, address, account: {
      balances, sequence: 'new-sequence', subentry_count: balances.length,
      thresholds: { low_threshold: 1 }, signers: [], flags: { auth_required: true }
    },
    claimables, available, locked: claimables.reduce((sum, item) => sum + Number(item.amount), 0),
    total: available + claimables.reduce((sum, item) => sum + Number(item.amount), 0),
    now: '2026-12-13T01:02:03.000Z'
  };
}

async function assertOldSnapshot(db, id) {
  const account = await db.prepare('SELECT available_pi,locked_pi,sequence,account_json FROM wallet_accounts WHERE wallet_id=?').bind(id).first();
  assert.equal(account.available_pi, 125.5);
  assert.equal(account.locked_pi, 10);
  assert.equal(account.sequence, 'old-sequence');
  assert.equal(account.account_json, '{"snapshot":"old"}');

  const tokens = await db.prepare('SELECT asset_code,total_balance FROM wallet_tokens WHERE wallet_id=? ORDER BY id').bind(id).all();
  assert.deepEqual(tokens.results, [{ asset_code: 'OLD', total_balance: 42 }]);
  const claimables = await db.prepare('SELECT balance_id,amount FROM wallet_claimables WHERE wallet_id=? ORDER BY id').bind(id).all();
  assert.deepEqual(claimables.results, [{ balance_id: 'old-claimable', amount: 5 }]);
  const history = await db.prepare('SELECT COUNT(*) AS count FROM wallet_balance_history WHERE wallet_id=?').bind(id).first();
  assert.equal(history.count, 1);
}

test('token insert failure rolls back account update and both old snapshots', async () => {
  const fixture = await createFixture();
  try {
    const { db, id, address, env } = fixture;
    await db.prepare(`CREATE TRIGGER fail_token_snapshot BEFORE INSERT ON wallet_tokens
      WHEN NEW.asset_code='FAIL'
      BEGIN SELECT RAISE(ABORT,'injected token snapshot failure'); END`).run();

    await assert.rejects(
      replaceWalletSnapshots(env, makeSnapshot(id, address, { tokenCodes: ['OK', 'FAIL'] })),
      /injected token snapshot failure/
    );
    await assertOldSnapshot(db, id);
  } finally {
    await fixture.mf.dispose();
  }
});

test('claimable insert failure rolls back token replacement and account update', async () => {
  const fixture = await createFixture();
  try {
    const { db, id, address, env } = fixture;
    await db.prepare(`CREATE TRIGGER fail_claimable_snapshot BEFORE INSERT ON wallet_claimables
      WHEN NEW.balance_id='FAIL-CLAIMABLE'
      BEGIN SELECT RAISE(ABORT,'injected claimable snapshot failure'); END`).run();

    await assert.rejects(
      replaceWalletSnapshots(env, makeSnapshot(id, address, {
        tokenCodes: ['NEW-TOKEN'],
        claimableIds: ['good-claimable', 'FAIL-CLAIMABLE']
      })),
      /injected claimable snapshot failure/
    );
    await assertOldSnapshot(db, id);
  } finally {
    await fixture.mf.dispose();
  }
});

test('snapshot replacement supports multiple JSON chunks and empty snapshots', async () => {
  const fixture = await createFixture();
  try {
    const { db, id, address, env } = fixture;
    const tokenCodes = Array.from({ length: 205 }, (_, index) => 'T' + String(index).padStart(3, '0'));
    const claimableIds = Array.from({ length: 205 }, (_, index) => 'claimable-' + index);
    const snapshot = makeSnapshot(id, address, { tokenCodes, claimableIds, available: 300 });
    const result = await replaceWalletSnapshots(env, snapshot);
    assert.equal(result.token_count, 206); // native PI plus 205 issued assets
    assert.equal(result.claimable_count, 205);

    const account = await db.prepare('SELECT available_pi,locked_pi,sequence FROM wallet_accounts WHERE wallet_id=?').bind(id).first();
    assert.equal(account.available_pi, 300);
    assert.equal(account.locked_pi, 205 * 206 / 2);
    assert.equal(account.sequence, 'new-sequence');
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM wallet_tokens WHERE wallet_id=?').bind(id).first()).count, 206);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM wallet_claimables WHERE wallet_id=?').bind(id).first()).count, 205);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM wallet_balance_history WHERE wallet_id=?').bind(id).first()).count, 2);

    const empty = makeSnapshot(id, address, { tokenCodes: [], claimableIds: [], available: 0 });
    const emptyResult = await replaceWalletSnapshots(env, empty);
    assert.equal(emptyResult.token_count, 1); // the account still has its native PI balance row
    assert.equal(emptyResult.claimable_count, 0);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM wallet_tokens WHERE wallet_id=?').bind(id).first()).count, 1);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM wallet_claimables WHERE wallet_id=?').bind(id).first()).count, 0);
    assert.equal((await db.prepare('SELECT COUNT(*) AS count FROM wallet_balance_history WHERE wallet_id=?').bind(id).first()).count, 3);
  } finally {
    await fixture.mf.dispose();
  }
});
