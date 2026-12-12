import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { acquireWalletSyncLock } from '../PiMonitor_API_v2_5_0_dev.js';

const root = new URL('../', import.meta.url);
const migrations = [
  'migrations/0000_wallet_core.sql',
  'migrations/0001_pi_auth.sql',
  'migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql',
  'migrations/0004_wallet_sync_progress.sql'
];

test('Worker wallet/auth/RBAC routes run against an isolated Miniflare D1 database', async () => {
  const mf = new Miniflare({
    modules: true,
    scriptPath: fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url)),
    d1Databases: { DB: 'pi-monitor-beta-integration' },
    bindings: { PI_AUTH_ENABLED: 'true', PI_NETWORK: 'testnet', ADMIN_KEY: 'integration-admin-key' },
    compatibilityDate: '2026-12-12'
  });

  try {
    const db = await mf.getD1Database('DB');
    for (const migration of migrations) {
      const sql = (await readFile(new URL('../' + migration, import.meta.url), 'utf8')).replace(/^\s*--.*$/gm, '').trim();
      for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
        await db.prepare(statement).run();
      }
    }

    async function addMember(uid, username, role) {
      await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES(?,?,?,'active')")
        .bind(uid, username, role).run();
    }
    async function addSession(uid, token) {
      const hash = createHash('sha256').update(token).digest('hex');
      const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await db.prepare('INSERT INTO pi_auth_sessions(session_hash,uid,expires_at,created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)')
        .bind(hash, uid, expires).run();
      return token;
    }
    async function api(path, { method = 'GET', token = ownerToken, body, adminKey = false } = {}) {
      const headers = {};
      if (token) headers.Authorization = 'Bearer ' + token;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (adminKey) headers.Authorization = 'Bearer integration-admin-key';
      return mf.dispatchFetch('https://pi-monitor-test.local' + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
      });
    }

    await addMember('owner-1', 'owner', 'owner');
    await addMember('member-1', 'member-one', 'member');
    await addMember('member-2', 'member-two', 'member');
    await addMember('staff-1', 'staff-one', 'staff');
    await addMember('admin-1', 'admin-one', 'admin');

    const ownerToken = await addSession('owner-1', 'owner-integration-token');
    const memberToken = await addSession('member-1', 'member-integration-token');
    const unlinkedToken = await addSession('member-2', 'unlinked-integration-token');
    const staffToken = await addSession('staff-1', 'staff-integration-token');
    const adminToken = await addSession('admin-1', 'admin-integration-token');

    const walletAddress = 'G' + 'A'.repeat(55);
    await db.prepare("INSERT INTO wallets(wallet_name,address,history_mode,history_limit,enabled) VALUES(?,?,'all',400,1)")
      .bind('Integration Wallet', walletAddress).run();
    const wallet = await db.prepare('SELECT id FROM wallets WHERE address=?').bind(walletAddress).first();
    const walletId = Number(wallet.id);

    await db.prepare('INSERT INTO wallet_accounts(wallet_id,public_key,available_pi,locked_pi,total_pi_assets) VALUES(?,?,?,?,?)')
      .bind(walletId, walletAddress, 125.5, 10, 135.5).run();
    await db.prepare("INSERT INTO wallet_tokens(wallet_id,display_name,asset_type,asset_code,asset_issuer,total_balance,available_balance) VALUES(?,?,?,?,?,?,?)")
      .bind(walletId, 'Demo Token', 'credit_alphanum4', 'DEMO', 'G' + 'B'.repeat(55), 42, 42).run();
    await db.prepare("INSERT INTO wallet_claimables(wallet_id,balance_id,amount,unlock_at,asset_type,asset_code) VALUES(?,?,?,?,?,?)")
      .bind(walletId, 'claimable-1', 5, '2030-01-01T00:00:00Z', 'native', 'PI').run();
    await db.prepare("INSERT INTO wallet_history(wallet_id,time_vn,time_utc,change_type,effect_type,asset_amount,from_address,to_address,ledger,tx_hash,effect_id,asset_type,asset_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(walletId, '12/12/2026 17:00:00', '2026-12-12T10:00:00Z', 'Nhận tài sản', 'account_credited', 2, 'G' + 'C'.repeat(55), walletAddress, 100, 'hash-1', 'effect-1', 'native', 'PI').run();
    await db.prepare("INSERT INTO wallet_history(wallet_id,time_vn,time_utc,change_type,effect_type,asset_amount,from_address,to_address,ledger,tx_hash,effect_id,asset_type,asset_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(walletId, '12/12/2026 17:01:00', '2026-12-12T10:01:00Z', 'Nhận tài sản', 'account_credited', 3, 'G' + 'D'.repeat(55), walletAddress, 101, 'hash-2', 'effect-2', 'native', 'PI').run();
    await db.prepare("INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status,history_complete,total_effects,scanned_effects) VALUES(?,'all',400,'success',1,2,2)")
      .bind(walletId).run();
    await db.prepare("INSERT INTO wallet_sync_progress(wallet_id,progress,stage,message,started_at) VALUES(?,100,'completed','Đồng bộ hoàn tất.',CURRENT_TIMESTAMP)")
      .bind(walletId).run();

    // Sync acquisition is an atomic D1 compare-and-set: only one concurrent caller wins.
    const syncLocks = await Promise.all([
      acquireWalletSyncLock({ DB: db }, { id: walletId, history_mode: 'all', history_limit: 400 }),
      acquireWalletSyncLock({ DB: db }, { id: walletId, history_mode: 'all', history_limit: 400 })
    ]);
    assert.equal(syncLocks.filter(Boolean).length, 1);
    await db.prepare("UPDATE wallet_sync_state SET sync_status='success',last_sync_at=CURRENT_TIMESTAMP WHERE wallet_id=?").bind(walletId).run();

    // A lock left behind by a crashed Worker can be reclaimed after the stale threshold.
    await db.prepare("UPDATE wallet_sync_state SET sync_status='running',last_sync_at=datetime('now','-31 minutes') WHERE wallet_id=?").bind(walletId).run();
    assert.equal(await acquireWalletSyncLock({ DB: db }, { id: walletId, history_mode: 'all', history_limit: 400 }), true);
    await db.prepare("UPDATE wallet_sync_state SET sync_status='success',last_sync_at=CURRENT_TIMESTAMP WHERE wallet_id=?").bind(walletId).run();
    await db.prepare('INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES(?,?)').bind('member-1', walletId).run();

    // Owner list, wallet detail, history paging and sync progress use real D1 SQL.
    let response = await api('/api/center/wallets');
    assert.equal(response.status, 200);
    const ownerWalletList = await response.json();
    assert.equal(ownerWalletList.wallets.length, 1);
    assert.equal(ownerWalletList.wallets[0].history_mode, 'all');
    assert.equal(ownerWalletList.wallets[0].history_limit, 400);

    response = await api('/api/center/wallets/' + walletId + '?limit=1&type=account_credited&asset=PI');
    assert.equal(response.status, 200);
    let detail = await response.json();
    assert.equal(detail.account.available_pi, 125.5);
    assert.equal(detail.tokens.length, 1);
    assert.equal(detail.claimables.length, 1);
    assert.equal(detail.history.length, 1);
    assert.equal(detail.history[0].effect_id, 'effect-2');
    assert.equal(detail.history_page.has_more, true);
    assert.equal(detail.history_page.next_cursor.id, 2);
    assert.equal(detail.sync_progress.progress, 100);

    response = await api('/api/center/wallets/' + walletId + '/sync-status');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).progress.stage, 'completed');

    // Member access is enforced by SQL scope, not by client-side filtering.
    response = await api('/api/center/wallets', { token: memberToken });
    assert.equal((await response.json()).wallets.length, 1);
    assert.equal((await api('/api/center/wallets/' + walletId, { token: unlinkedToken })).status, 403);
    assert.equal((await api('/api/center/wallets/' + walletId + '/sync-status', { token: unlinkedToken })).status, 403);

    // Owner can update Member wallet links without deleting any wallet data.
    response = await api('/api/center/admin/members/member-2/wallets', { method: 'PUT', body: { wallet_ids: [walletId] } });
    assert.equal(response.status, 200);
    response = await api('/api/center/wallets', { token: unlinkedToken });
    assert.equal((await response.json()).wallets.length, 1);

    // Manual enrichment processes a bounded batch and writes a sync log.
    response = await api('/api/center/wallets/' + walletId + '/enrich-history', { method: 'POST', body: { limit: 99 } });
    assert.equal(response.status, 200);
    const enrichment = await response.json();
    assert.equal(enrichment.result.processed, 0);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM wallet_sync_logs WHERE wallet_id=?').bind(walletId).first()).n, 1);

    // Staff requires both an active assignment and a Member-scoped allow grant.
    response = await api('/api/center/admin/staff-assignments', {
      method: 'POST', body: { staff_uid: 'staff-1', member_uid: 'member-1', expires_at: '2099-01-01T00:00:00.000Z' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/admin/permission-grants', {
      method: 'POST', body: { uid: 'staff-1', permission_code: 'wallets.view', effect: 'allow', scope_type: 'member', scope_id: 'member-1', reason: 'Integration test' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/wallets', { token: staffToken });
    assert.equal((await response.json()).wallets.length, 1);

    // A scoped deny overrides the allow grant for that Member's wallets.
    response = await api('/api/center/admin/permission-grants', {
      method: 'POST', body: { uid: 'staff-1', permission_code: 'wallets.view', effect: 'deny', scope_type: 'member', scope_id: 'member-1', reason: 'Deny precedence test' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/wallets', { token: staffToken });
    assert.equal((await response.json()).wallets.length, 0);
    assert.equal((await api('/api/center/wallets/' + walletId, { token: staffToken })).status, 403);

    // Admin remains default-deny until Owner grants global permissions.
    response = await api('/api/center/wallets', { token: adminToken });
    assert.equal((await response.json()).wallets.length, 0);
    response = await api('/api/center/admin/permission-grants', {
      method: 'POST', body: { uid: 'admin-1', permission_code: 'wallets.view', effect: 'allow', scope_type: 'global', scope_id: '*', reason: 'Admin view' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/wallets', { token: adminToken });
    assert.equal((await response.json()).wallets.length, 1);

    // Wallet create/edit must reject duplicates and preserve the original history.
    const newAddress = 'G' + 'E'.repeat(55);
    response = await api('/api/center/admin/wallets', {
      method: 'POST', body: { wallet_name: 'Second Wallet', address: newAddress, history_mode: 'all', history_limit: 200 }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/admin/wallets', {
      method: 'POST', body: { wallet_name: 'Duplicate Wallet', address: newAddress, history_mode: 'all', history_limit: 200 }
    });
    assert.equal(response.status, 409);
    response = await api('/api/center/admin/wallets/' + walletId, {
      method: 'PATCH', body: { wallet_name: 'Renamed Wallet', enabled: false }
    });
    assert.equal(response.status, 200);
    const preservedWallet = await db.prepare('SELECT wallet_name,enabled,address FROM wallets WHERE id=?').bind(walletId).first();
    assert.equal(preservedWallet.wallet_name, 'Renamed Wallet');
    assert.equal(preservedWallet.enabled, 0);
    assert.equal(preservedWallet.address, walletAddress);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM wallet_history WHERE wallet_id=?').bind(walletId).first()).n, 2);
    response = await api('/api/center/admin/wallets/' + walletId, {
      method: 'PATCH', body: { address: 'G' + 'F'.repeat(55) }
    });
    assert.equal(response.status, 400);

    // Owner-only grant directory and legacy hard-delete protection.
    response = await api('/api/center/admin/permission-grants');
    assert.equal(response.status, 200);
    assert.ok((await response.json()).grants.length >= 3);
    response = await api('/api/wallets/' + walletId, { method: 'DELETE', adminKey: true });
    assert.equal(response.status, 405);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM wallet_history WHERE wallet_id=?').bind(walletId).first()).n, 2);
  } finally {
    await mf.dispose();
  }
});
