import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import worker from '../PiMonitor_API_v2_5_0_dev.js';

class FakeD1 {
  constructor(role, grants = [], validSession = true) {
    this.role = role;
    this.grants = grants;
    this.validSession = validSession;
  }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('FROM pi_auth_sessions')) {
          return db.validSession ? { uid: 'uid-' + db.role, username: db.role, role: db.role, status: 'active' } : null;
        }
        if (sql.includes('FROM pi_auth_permission_grants g')) {
          return db.grants.includes(values[1]) ? { ok: 1 } : null;
        }
        if (sql.includes('SELECT id FROM pi_auth_staff_teams')) return { id: Number(values[0]) };
        if (sql.includes('SELECT * FROM pi_auth_staff_teams WHERE id=?')) return { id: Number(values[0]), team_code: 'OPS', team_name: 'Operations', is_active: 1 };
        if (sql.includes("SELECT uid FROM pi_auth_members WHERE uid=? AND role='staff'")) return { uid: values[0] };
        return null;
      },
      async all() {
        if (sql.includes('FROM pi_auth_staff_teams t')) return { results: [] };
        return { results: [] };
      },
      async run() {
        return { success: true, meta: { last_row_id: 41, changes: 1 } };
      }
    };
  }
}

async function callAs(role, grants, { method = 'GET', path = '/api/center/admin/staff-teams', body, validSession = true } = {}) {
  const headers = {};
  if (validSession) headers.Authorization = 'Bearer test-session';
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const request = new Request('https://worker.test' + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const env = { PI_AUTH_ENABLED: 'true', DB: new FakeD1(role, grants, validSession) };
  return worker.fetch(request, env);
}

test('Owner can list and create staff teams', async () => {
  const list = await callAs('owner', []);
  assert.equal(list.status, 200);
  const create = await callAs('owner', [], { method: 'POST', body: { team_code: 'OPS_NORTH', team_name: 'Operations North' } });
  assert.equal(create.status, 201);
  assert.equal((await create.json()).team_id, 41);
});

test('Admin requires staff.view to list teams and manage capability is scoped', async () => {
  const canView = await callAs('admin', ['staff.view']);
  assert.equal(canView.status, 200);
  assert.equal((await canView.json()).permissions.manage, false);
  const canManage = await callAs('admin', ['staff.view', 'staff.manage']);
  assert.equal(canManage.status, 200);
  assert.equal((await canManage.json()).permissions.manage, true);
  assert.equal((await callAs('admin', [])).status, 403);
});

test('Admin requires staff.manage to create teams', async () => {
  assert.equal((await callAs('admin', ['staff.manage'], { method: 'POST', body: { team_code: 'OPS_EAST', team_name: 'Operations East' } })).status, 201);
  assert.equal((await callAs('admin', ['staff.view'], { method: 'POST', body: { team_code: 'OPS_WEST', team_name: 'Operations West' } })).status, 403);
});

test('Staff cannot access team administration', async () => {
  assert.equal((await callAs('staff', ['staff.view', 'staff.manage'])).status, 403);
  assert.equal((await callAs('staff', ['staff.view', 'staff.manage'], { method: 'POST', body: { team_code: 'OPS', team_name: 'Ops' } })).status, 403);
});

test('Member cannot access team administration', async () => {
  assert.equal((await callAs('member', ['staff.view', 'staff.manage'])).status, 403);
  assert.equal((await callAs('member', ['staff.view', 'staff.manage'], { method: 'POST', body: { team_code: 'OPS', team_name: 'Ops' } })).status, 403);
});

test('Missing or invalid session is denied', async () => {
  assert.equal((await callAs('owner', [], { validSession: false })).status, 401);
});


test('Team member listing follows Owner/Admin staff.view boundary', async () => {
  const path = '/api/center/admin/staff-teams/41/members';
  assert.equal((await callAs('owner', [], { path })).status, 200);
  assert.equal((await callAs('admin', ['staff.view'], { path })).status, 200);
  assert.equal((await callAs('admin', [], { path })).status, 403);
  assert.equal((await callAs('staff', ['staff.view'], { path })).status, 403);
  assert.equal((await callAs('member', ['staff.view'], { path })).status, 403);
});

test('Adding a staff member to a team requires staff.manage', async () => {
  const path = '/api/center/admin/staff-teams/41/members';
  const options = { method: 'POST', path, body: { uid: 'staff-target' } };
  assert.equal((await callAs('owner', [], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.manage'], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.view'], options)).status, 403);
  assert.equal((await callAs('staff', ['staff.manage'], options)).status, 403);
  assert.equal((await callAs('member', ['staff.manage'], options)).status, 403);
});


test('Updating a team requires Owner or Admin staff.manage', async () => {
  const path = '/api/center/admin/staff-teams/41';
  const options = { method: 'PATCH', path, body: { team_name: 'Operations Updated', is_active: 0 } };
  assert.equal((await callAs('owner', [], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.manage'], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.view'], options)).status, 403);
  assert.equal((await callAs('staff', ['staff.manage'], options)).status, 403);
  assert.equal((await callAs('member', ['staff.manage'], options)).status, 403);
});

test('Deleting a team requires Owner or Admin staff.manage', async () => {
  const path = '/api/center/admin/staff-teams/41';
  const options = { method: 'DELETE', path };
  assert.equal((await callAs('owner', [], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.manage'], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.view'], options)).status, 403);
  assert.equal((await callAs('staff', ['staff.manage'], options)).status, 403);
  assert.equal((await callAs('member', ['staff.manage'], options)).status, 403);
});

test('Removing a staff member from a team requires staff.manage', async () => {
  const path = '/api/center/admin/staff-teams/41/members';
  const options = { method: 'DELETE', path, body: { uid: 'staff-target' } };
  assert.equal((await callAs('owner', [], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.manage'], options)).status, 200);
  assert.equal((await callAs('admin', ['staff.view'], options)).status, 403);
  assert.equal((await callAs('staff', ['staff.manage'], options)).status, 403);
  assert.equal((await callAs('member', ['staff.manage'], options)).status, 403);
});

test('Staff directory requires staff.view and is not exposed to Staff or Member', async () => {
  const path = '/api/center/admin/staff-directory';
  assert.equal((await callAs('owner', [], { path })).status, 200);
  assert.equal((await callAs('admin', ['staff.view'], { path })).status, 200);
  assert.equal((await callAs('admin', [], { path })).status, 403);
  assert.equal((await callAs('staff', ['staff.view'], { path })).status, 403);
  assert.equal((await callAs('member', ['staff.view'], { path })).status, 403);
});

test('Nexus Admin Center exposes team management controls', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  for (const marker of ['Quản lý nhóm nhân viên', 'data-team-add', 'data-team-remove', 'data-team-toggle', 'data-team-delete', '/api/center/admin/staff-teams']) {
    assert.ok(html.includes(marker), 'Missing UI marker: ' + marker);
  }
});
