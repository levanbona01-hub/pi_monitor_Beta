import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../PiMonitor_API_v2_5_0_dev.js';
import { readFile } from 'node:fs/promises';

class FakeD1 {
  constructor(role, { grantExists = true, duplicate = false, targetRole = 'member' } = {}) {
    this.role = role;
    this.grantExists = grantExists;
    this.duplicate = duplicate;
    this.targetRole = targetRole;
    this.deletes = 0;
    this.inserts = 0;
  }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('FROM pi_auth_sessions')) return { uid: 'uid-' + db.role, username: db.role, role: db.role, status: 'active' };
        if (sql.includes('SELECT id,uid,permission_code,effect,scope_type,scope_id FROM pi_auth_permission_grants')) {
          return db.grantExists ? { id: Number(values[0]), uid: 'target-1', permission_code: 'wallets.manage', effect: 'allow', scope_type: 'global', scope_id: '*' } : null;
        }
        if (sql.includes('SELECT uid,role FROM pi_auth_members WHERE uid=?')) return { uid: values[0], role: db.targetRole };
        if (sql.includes('SELECT permission_code FROM pi_auth_permissions')) return { permission_code: values[0] };
        if (sql.includes('SELECT id FROM wallets WHERE id=?')) return Number(values[0]) === 1 ? { id: 1 } : null;
        if (sql.includes('SELECT id FROM pi_auth_staff_teams WHERE id=?')) return Number(values[0]) === 1 ? { id: 1 } : null;
        if (sql.includes('SELECT id FROM pi_support_tickets WHERE id=?')) return Number(values[0]) === 1 ? { id: 1 } : null;
        if (sql.includes('SELECT id FROM pi_auth_permission_grants WHERE uid=?')) return db.duplicate ? { id: 4 } : null;
        return null;
      },
      async all() {
        if (sql.includes('FROM pi_auth_permission_grants g JOIN pi_auth_members')) {
          return { results: [{ id: 1, uid: 'target-1', username: 'staff-one', role: 'staff', permission_code: 'wallets.manage', description: 'Manage scoped wallet tracking', effect: 'allow', scope_type: 'global', scope_id: '*', reason: 'ops', expires_at: null }] };
        }
        if (sql.includes('FROM pi_auth_permissions ORDER BY')) return { results: [{ permission_code: 'wallets.manage', resource: 'wallets', action: 'manage', description: 'Manage scoped wallet tracking' }] };
        return { results: [] };
      },
      async run() {
        if (sql.includes('DELETE FROM pi_auth_permission_grants')) db.deletes++;
        if (sql.includes('INSERT INTO pi_auth_permission_grants')) db.inserts++;
        return { success: true, meta: { last_row_id: 55, changes: 1 } };
      }
    };
  }
}

async function call(role, { method = 'GET', path = '/api/center/admin/permission-grants', body, grantExists = true, duplicate = false, targetRole = 'member' } = {}) {
  const request = new Request('https://worker.test' + path, {
    method,
    headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const DB = new FakeD1(role, { grantExists, duplicate, targetRole });
  const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB });
  return { response, DB };
}

test('Owner can list permission grants and permission catalog', async () => {
  const { response } = await call('owner');
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.grants.length, 1);
  assert.equal(data.permissions[0].permission_code, 'wallets.manage');
});

test('Only Owner can inspect permission grants', async () => {
  assert.equal((await call('admin')).response.status, 403);
  assert.equal((await call('staff')).response.status, 403);
});

test('Owner can revoke a grant and the action is persisted', async () => {
  const { response, DB } = await call('owner', { method: 'DELETE', path: '/api/center/admin/permission-grants/1' });
  assert.equal(response.status, 200);
  assert.equal(DB.deletes, 1);
});

test('Only Owner can revoke grants and missing grant IDs are rejected', async () => {
  assert.equal((await call('admin', { method: 'DELETE', path: '/api/center/admin/permission-grants/1' })).response.status, 403);
  assert.equal((await call('owner', { method: 'DELETE', path: '/api/center/admin/permission-grants/99', grantExists: false })).response.status, 404);
});

test('Permission grants validate global scope and future expiry', async () => {
  const base = { uid: 'target-1', permission_code: 'wallets.manage', effect: 'allow', scope_type: 'global', scope_id: '*' };
  assert.equal((await call('owner', { method: 'POST', body: { ...base, scope_id: 'bad' } })).response.status, 400);
  assert.equal((await call('owner', { method: 'POST', body: { ...base, expires_at: '2000-01-01T00:00:00.000Z' } })).response.status, 400);
  assert.equal((await call('owner', { method: 'POST', body: { ...base, scope_type: 'node', scope_id: '1' } })).response.status, 400);
});

test('Permission grants validate wallet scope and reject duplicates', async () => {
  const base = { uid: 'target-1', permission_code: 'wallets.manage', effect: 'allow', scope_type: 'wallet', scope_id: '1' };
  assert.equal((await call('owner', { method: 'POST', body: { ...base, scope_id: 'abc' } })).response.status, 400);
  assert.equal((await call('owner', { method: 'POST', body: base, duplicate: true })).response.status, 409);
  assert.equal((await call('owner', { method: 'POST', body: base })).response.status, 201);
});

test('Owner can provision Staff ticket permissions by team and ticket scope and Admin globally', async () => {
  const staffTeam = { uid: 'target-staff', permission_code: 'tickets.view', effect: 'allow', scope_type: 'team', scope_id: '1' };
  for (const marker of ['grantEffect', 'grantExpiry', 'grantScopeId', 'updateGrantScopeOptions', 'data-grant-revoke', '/api/center/admin/permission-grants', "'tickets'", 'value="ticket"']) {
  const staffTicket = { uid: 'target-staff', permission_code: 'tickets.manage', effect: 'allow', scope_type: 'ticket', scope_id: '1' };
  assert.equal((await call('owner', { method: 'POST', body: staffTicket, targetRole: 'staff' })).response.status, 201);
  const adminGlobal = { uid: 'target-admin', permission_code: 'tickets.view', effect: 'allow', scope_type: 'global', scope_id: '*' };
  assert.equal((await call('owner', { method: 'POST', body: adminGlobal, targetRole: 'admin' })).response.status, 201);
  assert.equal((await call('owner', { method: 'POST', body: { ...staffTicket, uid: 'target-admin' }, targetRole: 'admin' })).response.status, 400);
  assert.equal((await call('owner', { method: 'POST', body: { ...staffTicket, scope_id: '999' }, targetRole: 'staff' })).response.status, 404);
});

test('Nexus Owner permission manager exposes effect, expiry, and revoke controls', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  for (const marker of ['grantEffect', 'grantExpiry', 'grantScopeId', 'updateGrantScopeOptions', 'data-grant-revoke', '/api/center/admin/permission-grants']) {
    assert.ok(html.includes(marker), 'Missing permission manager UI marker: ' + marker);
  }
});
