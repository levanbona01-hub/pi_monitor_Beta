import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../PiMonitor_API_v2_5_0_dev.js';
import { readFile } from 'node:fs/promises';

class FakeD1 {
  constructor(role, { linked = false, grants = [], assigned = false, denied = false, syncStatus = 'idle' } = {}) {
    this.role = role;
    this.linked = linked;
    this.grants = grants;
    this.assigned = assigned;
    this.denied = denied;
    this.syncStatus = syncStatus;
    this.enrichLimit = null;
    this.logWrites = 0;
  }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('FROM pi_auth_sessions')) return { uid: 'uid-' + db.role, username: db.role, role: db.role, status: 'active' };
        if (sql.includes('SELECT * FROM wallets WHERE id=?')) return { id: 9, wallet_name: 'History Wallet', address: 'G' + 'A'.repeat(55), enabled: 1, history_mode: 'all', history_limit: 400 };
        if (sql.includes('SELECT sync_status') && sql.includes('FROM wallet_sync_state')) return { sync_status: db.syncStatus, stale: 0 };
        if (sql.includes('FROM pi_member_wallet_access')) return db.linked ? { ok: 1 } : null;
        if (sql.includes('FROM pi_auth_permission_grants g')) {
          const allowed=db.grants.includes('wallets.manage')||db.grants.includes('wallets.manage:member:member-1');
          return allowed && !(db.denied && sql.includes('NOT EXISTS')) ? { ok: 1 } : null;
        }
        if (sql.includes('SELECT a.member_uid FROM pi_auth_staff_member_assignments a')) return db.assigned ? { member_uid: 'member-1' } : null;
        if (sql.includes('FROM pi_auth_staff_member_assignments a')) return db.assigned ? { ok: 1 } : null;
        return null;
      },
      async all() {
        if (sql.includes('PRAGMA table_info')) return { results: [] };
        if (sql.includes('FROM wallet_history')) {
          db.enrichLimit = values[values.length - 1];
          return { results: [] };
        }
        return { results: [] };
      },
      async run() {
        if (sql.includes('INSERT INTO wallet_sync_logs')) db.logWrites++;
        return { success: true, meta: { changes: 1 } };
      }
    };
  }
}

async function enrichAs(role, { body = { limit: 5 }, options = {}, validSession = true } = {}) {
  const db = new FakeD1(role, options);
  const request = new Request('https://worker.test/api/center/wallets/9/enrich-history', {
    method: 'POST',
    headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB: db });
  return { response, db };
}

test('Owner can run a bounded manual history enrichment batch', async () => {
  const { response, db } = await enrichAs('owner', { body: { limit: 99 } });
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.result.processed, 0);
  assert.equal(db.enrichLimit, 10);
  assert.equal(db.logWrites, 1);
});

test('Member can enrich only a wallet explicitly linked to that Member', async () => {
  assert.equal((await enrichAs('member', { options: { linked: true } })).response.status, 200);
  assert.equal((await enrichAs('member', { options: { linked: false } })).response.status, 403);
});

test('Admin requires wallet management permission for manual enrichment', async () => {
  assert.equal((await enrichAs('admin', { options: { grants: ['wallets.manage'] } })).response.status, 200);
  assert.equal((await enrichAs('admin', { options: { grants: [] } })).response.status, 403);
});

test('Staff requires scoped wallet permission and member/team assignment', async () => {
  assert.equal((await enrichAs('staff', { options: { grants: ['wallets.manage'], assigned: true } })).response.status, 200);
  assert.equal((await enrichAs('staff', { options: { grants: [], assigned: true } })).response.status, 403);
});

test('Staff can use a Member-scoped grant only for that assigned Member wallet', async () => {
  assert.equal((await enrichAs('staff', { options: { grants: ['wallets.manage:member:member-1'], assigned: true } })).response.status, 200);
  assert.equal((await enrichAs('staff', { options: { grants: ['wallets.manage:member:member-1'], assigned: true, denied: true } })).response.status, 403);
});

test('Staff team wallet helper applies global, wallet, Member and team deny precedence', async () => {
  const api = await readFile(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url), 'utf8');
  const start = api.indexOf('async function staffTeamWalletAllowed');
  const end = api.indexOf('// Pi-session Admin Center APIs', start);
  const helper = api.slice(start, end);
  for (const scope of ["d.scope_type='global'", "d.scope_type='wallet'", "d.scope_type='member'", "d.scope_type='team'"]) {
    assert.ok(helper.includes(scope), 'Missing deny scope: ' + scope);
  }
});

test('Manual enrichment refuses to run while wallet sync is active', async () => {
  const { response } = await enrichAs('owner', { options: { syncStatus: 'running' } });
  assert.equal(response.status, 409);
});

test('Nexus Wallet history tab exposes manual enrichment control', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.ok(html.includes('data-wallet-enrich'));
  assert.ok(html.includes('/api/center/wallets/'));
});
