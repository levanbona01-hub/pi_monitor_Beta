import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../PiMonitor_API_v2_5_0_dev.js';
import { readFile } from 'node:fs/promises';

class FakeD1 {
  constructor(role, grants = ['staff.manage']) {
    this.role = role;
    this.grants = grants;
    this.assignmentWrites = 0;
    this.assignmentDeletes = 0;
  }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('FROM pi_auth_sessions')) return { uid: 'uid-' + db.role, username: db.role, role: db.role, status: 'active' };
        if (sql.includes('FROM pi_auth_permission_grants g')) return db.grants.includes(values[1]) ? { ok: 1 } : null;
        if (sql.includes("FROM pi_auth_members WHERE uid=? AND status='active'")) {
          return { uid: values[0], role: String(values[0]).startsWith('staff') ? 'staff' : 'member' };
        }
        if (sql.includes('SELECT staff_uid,member_uid,expires_at FROM pi_auth_staff_member_assignments')) {
          return { staff_uid: values[0], member_uid: values[1], expires_at: null };
        }
        return null;
      },
      async all() { return { results: [] }; },
      async run() {
        if (sql.includes('INSERT OR REPLACE INTO pi_auth_staff_member_assignments')) db.assignmentWrites++;
        if (sql.includes('DELETE FROM pi_auth_staff_member_assignments')) db.assignmentDeletes++;
        return { success: true, meta: { changes: 1 } };
      }
    };
  }
}

async function call(role, { method = 'POST', path = '/api/center/admin/staff-assignments', body = { staff_uid: 'staff-1', member_uid: 'member-1', expires_at: '2099-01-01T00:00:00.000Z' }, grants = ['staff.manage'] } = {}) {
  const request = new Request('https://worker.test' + path, {
    method,
    headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const DB = new FakeD1(role, grants);
  const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB });
  return { response, DB };
}

test('Owner can create an expiring Staff-to-Member assignment', async () => {
  const { response, DB } = await call('owner');
  assert.equal(response.status, 201);
  assert.equal(DB.assignmentWrites, 1);
  assert.equal((await response.json()).expires_at, '2099-01-01T00:00:00.000Z');
});

test('Admin requires staff.manage to create an assignment', async () => {
  assert.equal((await call('admin', { grants: ['staff.manage'] })).response.status, 201);
  assert.equal((await call('admin', { grants: ['staff.view'] })).response.status, 403);
});

test('Staff assignment rejects invalid or past expiry values', async () => {
  const { response } = await call('owner', { body: { staff_uid: 'staff-1', member_uid: 'member-1', expires_at: '2000-01-01T00:00:00.000Z' } });
  assert.equal(response.status, 400);
});

test('Owner can revoke a Staff-to-Member assignment', async () => {
  const { response, DB } = await call('owner', { method: 'DELETE', path: '/api/center/admin/staff-assignments/staff-1/member-1', body: undefined });
  assert.equal(response.status, 200);
  assert.equal(DB.assignmentDeletes, 1);
});

test('Admin without staff.manage cannot revoke an assignment', async () => {
  const { response, DB } = await call('admin', { method: 'DELETE', path: '/api/center/admin/staff-assignments/staff-1/member-1', body: undefined, grants: ['staff.view'] });
  assert.equal(response.status, 403);
  assert.equal(DB.assignmentDeletes, 0);
});

test('Nexus Staff page exposes assignment expiry and removal controls', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.ok(html.includes('assignmentExpiry'));
  assert.ok(html.includes('data-assignment-remove'));
  assert.ok(html.includes('/api/center/admin/staff-assignments/'));
});
