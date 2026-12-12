import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../PiMonitor_API_v2_5_0_dev.js';
import { readFile } from 'node:fs/promises';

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
        if (sql.includes('FROM pi_auth_members WHERE uid=?')) {
          return { uid: values[0], username: 'target-member', role: 'member', status: 'active' };
        }
        return null;
      },
      async all() {
        if (sql.includes('FROM wallets w LEFT JOIN wallet_accounts')) {
          return { results: [{ id: 1, wallet_name: 'Wallet One', address: 'G' + 'A'.repeat(55), enabled: 1 }] };
        }
        if (sql.includes('SELECT wallet_id FROM pi_member_wallet_access')) {
          return { results: [{ wallet_id: 1 }] };
        }
        if (sql.includes('SELECT id FROM wallets WHERE id IN')) {
          return { results: values.filter(id => Number(id) === 1).map(id => ({ id })) };
        }
        return { results: [] };
      },
      async run() { return { success: true, meta: { last_row_id: 1, changes: 1 } }; }
    };
  }
  async batch(statements) { return Promise.all(statements.map(statement => statement.run())); }
}

async function callAs(role, grants, { method = 'GET', path = '/api/center/admin/members/member-1/wallets', body, validSession = true } = {}) {
  const request = new Request('https://worker.test' + path, {
    method,
    headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB: new FakeD1(role, grants, validSession) });
}

test('Owner can inspect a Member wallet access list', async () => {
  const response = await callAs('owner', []);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.deepEqual(data.wallet_ids, [1]);
  assert.equal(data.wallets.length, 1);
  assert.equal(data.can_manage, true);
});

test('Owner can replace wallet access links without deleting wallet data', async () => {
  const response = await callAs('owner', [], { method: 'PUT', body: { wallet_ids: [1] } });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).wallet_ids, [1]);
});

test('Admin requires both member and wallet management permissions to update links', async () => {
  assert.equal((await callAs('admin', ['members.manage', 'wallets.manage'], { method: 'PUT', body: { wallet_ids: [1] } })).status, 200);
  assert.equal((await callAs('admin', ['members.manage'], { method: 'PUT', body: { wallet_ids: [1] } })).status, 403);
  assert.equal((await callAs('admin', ['wallets.manage'], { method: 'PUT', body: { wallet_ids: [1] } })).status, 403);
});

test('Staff and Member cannot change another Member wallet links', async () => {
  assert.equal((await callAs('staff', ['members.manage', 'wallets.manage'], { method: 'PUT', body: { wallet_ids: [1] } })).status, 403);
  assert.equal((await callAs('member', ['members.manage', 'wallets.manage'], { method: 'PUT', body: { wallet_ids: [1] } })).status, 403);
});

test('Wallet assignment validates IDs and rejects duplicates', async () => {
  assert.equal((await callAs('owner', [], { method: 'PUT', body: { wallet_ids: [999] } })).status, 400);
  assert.equal((await callAs('owner', [], { method: 'PUT', body: { wallet_ids: [1, 1] } })).status, 400);
});

test('Wallet assignment requires a valid active Pi session', async () => {
  assert.equal((await callAs('owner', [], { method: 'PUT', body: { wallet_ids: [] }, validSession: false })).status, 401);
});

test('Nexus member editor exposes explicit wallet access checkboxes', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  for (const marker of ['/api/center/admin/members/', 'data-member-wallet=', 'wallet_ids', 'Quyền truy cập Wallet']) {
    assert.ok(html.includes(marker), 'Missing member wallet access UI marker: ' + marker);
  }
});
