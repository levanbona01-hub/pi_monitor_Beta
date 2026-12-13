import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const migrations = [
  'migrations/0000_wallet_core.sql',
  'migrations/0001_pi_auth.sql',
  'migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql',
  'migrations/0004_wallet_sync_progress.sql',
  'migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql'
];

test('legacy API rejects wallet hard delete and preserves wallet/history/legacy queue data', async () => {
  const mf = new Miniflare({
    modules: true,
    scriptPath: fileURLToPath(new URL('../PiMonitor_API_v2_4_4.js', import.meta.url)),
    d1Databases: { DB: 'legacy-wallet-hard-delete-test' },
    bindings: { ADMIN_KEY: 'test-only-admin-key' },
    compatibilityDate: '2026-12-12'
  });
  try {
    const db = await mf.getD1Database('DB');
    for (const migration of migrations) {
      const sql = (await readFile(new URL('../' + migration, import.meta.url), 'utf8'))
        .replace(/^[ \t]*--.*$/gm, '').trim();
      for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
        await db.prepare(statement).run();
      }
    }
    await db.prepare('CREATE TABLE telegram_queue(id INTEGER PRIMARY KEY, wallet_id INTEGER NOT NULL, payload TEXT NOT NULL)').run();
    const address = 'G' + 'A'.repeat(55);
    await db.prepare('INSERT INTO wallets(wallet_name,address) VALUES(?,?)').bind('Protected wallet', address).run();
    const wallet = await db.prepare('SELECT id FROM wallets WHERE address=?').bind(address).first();
    const walletId = Number(wallet.id);
    await db.prepare('INSERT INTO wallet_history(wallet_id,effect_id,asset_amount) VALUES(?,?,?)')
      .bind(walletId, 'effect-protected', 12.5).run();
    await db.prepare('INSERT INTO wallet_effects(wallet_id,effect_id,amount) VALUES(?,?,?)')
      .bind(walletId, 'effect-protected', 12.5).run();
    await db.prepare('INSERT INTO wallet_accounts(wallet_id,public_key,available_pi) VALUES(?,?,?)')
      .bind(walletId, address, 100).run();
    await db.prepare('INSERT INTO telegram_queue(wallet_id,payload) VALUES(?,?)')
      .bind(walletId, 'legacy-queue-preserved').run();

    const response = await mf.dispatchFetch('https://legacy-api.test/api/wallets/' + walletId, {
      method: 'DELETE',
      headers: { Authorization: 'Bearer test-only-admin-key' }
    });
    assert.equal(response.status, 405);
    const body = await response.json();
    assert.equal(body.success, false);

    assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM wallets WHERE id=?').bind(walletId).first().then(x => x.count), 1);
    assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM wallet_history WHERE wallet_id=?').bind(walletId).first().then(x => x.count), 1);
    assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM wallet_effects WHERE wallet_id=?').bind(walletId).first().then(x => x.count), 1);
    assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM wallet_accounts WHERE wallet_id=?').bind(walletId).first().then(x => x.count), 1);
    assert.equal(await db.prepare("SELECT COUNT(*) AS count FROM telegram_queue WHERE wallet_id=? AND payload='legacy-queue-preserved'").bind(walletId).first().then(x => x.count), 1);
  } finally {
    await mf.dispose();
  }
});

test('legacy Admin Dashboard no longer exposes a wallet hard-delete control or request', async () => {
  const dashboard = await readFile(new URL('../PiMonitor_Admin_Dashboard_v1.html', import.meta.url), 'utf8');
  assert.doesNotMatch(dashboard, /data-wa="delete"/);
  assert.doesNotMatch(dashboard, /method:'DELETE'/);
  assert.match(dashboard, /Xóa cứng ví đã bị vô hiệu hóa/);
});
