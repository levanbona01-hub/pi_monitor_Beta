import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../PiMonitor_API_v2_5_0_dev.js';
import { readFile } from 'node:fs/promises';

class FakeD1 {
  constructor(role, { linked = false, grants = [], assigned = false } = {}) {
    this.role = role;
    this.linked = linked;
    this.grants = grants;
    this.assigned = assigned;
  }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('FROM pi_auth_sessions')) return { uid: 'uid-' + db.role, username: db.role, role: db.role, status: 'active' };
        if (sql.includes('SELECT id FROM wallets WHERE id=?')) return { id: Number(values[0]) };
        if (sql.includes('SELECT 1 AS ok FROM pi_member_wallet_access')) return db.linked ? { ok: 1 } : null;
        if (sql.includes('SELECT a.member_uid FROM pi_auth_staff_member_assignments a')) return db.assigned ? { member_uid: 'member-1' } : null;
        if (sql.includes('FROM pi_auth_permission_grants g')) return db.grants.includes('wallets.view') ? { ok: 1 } : null;
        if (sql.includes('SELECT sync_status,last_sync_at')) return { sync_status: 'running', last_sync_at: '2026-12-12 10:00:00', last_error: null, history_complete: 0 };
        if (sql.includes('SELECT progress,stage,message,started_at,updated_at')) return { progress: 68, stage: 'history', message: 'Đang quét lịch sử giao dịch.' };
        return null;
      },
      async all() { return { results: [] }; },
      async run() { return { success: true, meta: { changes: 1 } }; }
    };
  }
}

async function statusAs(role, options = {}) {
  const request = new Request('https://worker.test/api/center/wallets/9/sync-status', {
    method: 'GET',
    headers: { Authorization: 'Bearer test-session' }
  });
  return worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB: new FakeD1(role, options) });
}

class SyncLockConflictD1 {
  prepare(sql) {
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('FROM pi_auth_sessions')) return { uid: 'owner-1', username: 'owner', role: 'owner', status: 'active' };
        if (sql.includes('SELECT * FROM wallets WHERE id=?')) return { id: Number(values[0]), wallet_name: 'Locked Wallet', address: 'G' + 'A'.repeat(55), history_mode: 'all', history_limit: 400, enabled: 1 };
        if (sql.includes('SELECT sync_status FROM wallet_sync_state')) return { sync_status: 'idle' };
        return null;
      },
      async run() {
        if (sql.includes('INSERT INTO wallet_sync_state')) return { success: true, meta: { changes: 0 } };
        return { success: true, meta: { changes: 1 } };
      },
      async all() { return { results: [] }; }
    };
  }
}

test('A competing wallet sync receives HTTP 409 when the atomic D1 lock is already held', async () => {
  const request = new Request('https://worker.test/api/center/wallets/9/sync', {
    method: 'POST',
    headers: { Authorization: 'Bearer test-session' }
  });
  const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB: new SyncLockConflictD1() });
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /đang được đồng bộ/i);
});

test('Owner can read staged wallet sync progress', async () => {
  const response = await statusAs('owner');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.sync_state.sync_status, 'running');
  assert.equal(data.progress.progress, 68);
  assert.equal(data.progress.stage, 'history');
});

test('Member can read progress only for an explicitly linked wallet', async () => {
  assert.equal((await statusAs('member', { linked: true })).status, 200);
  assert.equal((await statusAs('member', { linked: false })).status, 403);
});

test('Staff can read progress through assigned Member-scoped wallet grants', async () => {
  assert.equal((await statusAs('staff', { assigned: true, grants: ['wallets.view'] })).status, 200);
  assert.equal((await statusAs('staff', { assigned: false, grants: ['wallets.view'] })).status, 403);
});

test('Admin needs a valid wallet view grant to read progress', async () => {
  assert.equal((await statusAs('admin', { grants: ['wallets.view'] })).status, 200);
  assert.equal((await statusAs('admin', { grants: [] })).status, 403);
});

test('Sync progress is persisted by the API while Member Center uses manual Refresh without browser polling', async () => {
  const api = await readFile(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url), 'utf8');
  const ui = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  for (const stage of ["'starting'", "'account'", "'claimables'", "'tokens'", "'history'", "'enrichment'", "'finalizing'", "'completed'"]) {
    assert.ok(api.includes(stage), 'Missing sync stage: ' + stage);
  }
  assert.ok(api.includes('/sync-status'));
  assert.ok(ui.includes('data-wallet-refresh'));
  assert.ok(ui.includes('data-account-sync'));
  assert.ok(!ui.includes('/sync-status'), 'Member Center must not poll sync progress in the browser');
  assert.ok(!ui.includes('setInterval('), 'Member Center must not run periodic polling');
  assert.ok(api.includes("started_at=CASE WHEN excluded.stage='starting'"));
  assert.ok(api.includes('Đã tải') && api.includes('history_saved'));
});
