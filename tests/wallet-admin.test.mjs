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
        if (sql.includes('SELECT * FROM wallets WHERE id=?')) {
          return { id: Number(values[0]), wallet_name: 'Existing Wallet', address: 'G' + 'B'.repeat(55), history_mode: 'partial', history_limit: 400, enabled: 1 };
        }
        return null;
      },
      async all() { return { results: [] }; },
      async run() { return { success: true, meta: { last_row_id: 73, changes: 1 } }; }
    };
  }
}

async function updateWallet(role, grants = [], { body, validSession = true, method = 'PATCH' } = {}) {
  const request = new Request('https://worker.test/api/center/admin/wallets/1', {
    method,
    headers: { Authorization: 'Bearer test-session', 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB: new FakeD1(role, grants, validSession) });
}

async function createWallet(role, grants = [], { body, validSession = true } = {}) {
  const request = new Request('https://worker.test/api/center/admin/wallets', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer test-session',
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  return worker.fetch(request, {
    PI_AUTH_ENABLED: 'true',
    DB: new FakeD1(role, grants, validSession)
  });
}

const validAddress = 'G' + 'A'.repeat(55);
const wallet = { wallet_name: 'Beta wallet', address: validAddress, history_mode: 'all', history_limit: 400 };

test('Owner can add a wallet through Pi-authenticated Admin Center', async () => {
  const response = await createWallet('owner', [], { body: wallet });
  assert.equal(response.status, 201);
  const result = await response.json();
  assert.equal(result.wallet_id, 73);
  assert.equal(result.success, true);
});

test('Admin needs global wallets.manage permission to add a wallet', async () => {
  assert.equal((await createWallet('admin', ['wallets.manage'], { body: wallet })).status, 201);
  assert.equal((await createWallet('admin', ['wallets.view'], { body: wallet })).status, 403);
  assert.equal((await createWallet('admin', [], { body: wallet })).status, 403);
});

test('Staff and Member cannot create global wallets', async () => {
  assert.equal((await createWallet('staff', ['wallets.manage'], { body: wallet })).status, 403);
  assert.equal((await createWallet('member', ['wallets.manage'], { body: wallet })).status, 403);
});

test('Owner can update wallet settings without changing its address', async () => {
  const response = await updateWallet('owner', [], { body: { wallet_name: 'Renamed Wallet', history_mode: 'all', history_limit: 900, enabled: false } });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).success, true);
});

test('Wallet address is immutable to protect historical records', async () => {
  const response = await updateWallet('owner', [], { body: { address: validAddress } });
  assert.equal(response.status, 400);
});

test('Admin needs global wallets.manage permission to update a wallet', async () => {
  assert.equal((await updateWallet('admin', ['wallets.manage'], { body: { wallet_name: 'Admin Update' } })).status, 200);
  assert.equal((await updateWallet('admin', ['wallets.view'], { body: { wallet_name: 'Denied Update' } })).status, 403);
});

test('Staff and Member cannot update global wallet settings', async () => {
  assert.equal((await updateWallet('staff', ['wallets.manage'], { body: { wallet_name: 'Denied' } })).status, 403);
  assert.equal((await updateWallet('member', ['wallets.manage'], { body: { wallet_name: 'Denied' } })).status, 403);
});

test('Wallet creation rejects invalid public addresses', async () => {
  const response = await createWallet('owner', [], { body: { ...wallet, address: 'not-a-pi-address' } });
  assert.equal(response.status, 400);
});

test('Wallet creation requires an authenticated active Pi session', async () => {
  const response = await createWallet('owner', [], { body: wallet, validSession: false });
  assert.equal(response.status, 401);
});

test('Legacy ADMIN_KEY hard-delete endpoint is disabled and preserves wallet records', async () => {
  const request = new Request('https://worker.test/api/wallets/1', {
    method: 'DELETE',
    headers: { Authorization: 'Bearer test-admin' }
  });
  const response = await worker.fetch(request, { ADMIN_KEY: 'test-admin', DB: new FakeD1('owner') });
  assert.equal(response.status, 405);
  const data = await response.json();
  assert.match(data.error, /vô hiệu hóa/i);
});

test('Wallet center exposes create, edit, detail, history, and sync-log controls', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  for (const marker of [
    'data-action="create-wallet"', 'data-wallet-open=', 'data-wallet-edit=',
    'data-wallet-toggle=', 'data-wallet-tab=', 'data-wallet-history-more', 'data-wallet-page=', 'walletListBody', 'walletSort',
    '/api/center/admin/wallets', '/api/center/wallets/'
  ]) {
    assert.ok(html.includes(marker), 'Missing wallet UI marker: ' + marker);
  }
});

test('Root index opens authenticated Nexus Center and legacy UI is preserved', async () => {
  const root = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const legacy = await readFile(new URL('../legacy-wallet-first.html', import.meta.url), 'utf8');
  assert.ok(root.includes('Nexus_Monitor_Centers_v1.html'));
  assert.ok(legacy.includes('wallet'));
});

test('Wallet detail includes Effect ID and wallet table markup has balanced cell boundaries', async () => {
  const api = await readFile(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url), 'utf8');
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.ok(api.includes('tx_hash,effect_id,asset_type'), 'Wallet history API must return Effect ID for transaction details');
  assert.ok(html.includes('Effect ID: '), 'Transaction detail should show the Effect ID field');
  assert.ok(!html.includes('</td></td><td>'), 'Wallet list must not contain a duplicate table-cell closing tag');
});

test('Partial history mode enforces the 1,000-effect bounded initial scan limit', async () => {
  const create = await createWallet('owner', [], { body: { ...wallet, history_mode: 'partial', history_limit: 1001 } });
  assert.equal(create.status, 400);
  const update = await updateWallet('owner', [], { body: { history_mode: 'partial', history_limit: 1001 } });
  assert.equal(update.status, 400);
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.ok(html.includes("history_mode==='partial'&&history_limit!==null&&history_limit>1000"));
  assert.ok(html.includes("legacyAdmin?400:null"), 'new authenticated Wallets should leave the limit blank for the server default');
  assert.ok(html.includes("notification_batch_minutes_default"), 'Admin settings must use the canonical Telegram batch key');
  assert.ok(html.includes("limit.max=e.target.value==='partial'?'1000':'100000'"));
});

test('Partial history completion respects the Horizon next-page link when the limit is reached exactly', async () => {
  const api = await readFile(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url), 'utf8');
  assert.ok(api.includes('complete=collected.length<limit || !pageUrl;'));
});

test('Legacy ADMIN_KEY wallet endpoints also reject oversized partial history scans', async () => {
  const create = new Request('https://worker.test/api/wallets', {
    method: 'POST',
    headers: { Authorization: 'Bearer test-admin', 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...wallet, history_mode: 'partial', history_limit: 1001 })
  });
  const createResponse = await worker.fetch(create, { ADMIN_KEY: 'test-admin', DB: new FakeD1('owner') });
  assert.equal(createResponse.status, 400);

  const update = new Request('https://worker.test/api/wallets/1', {
    method: 'PATCH',
    headers: { Authorization: 'Bearer test-admin', 'Content-Type': 'application/json' },
    body: JSON.stringify({ history_mode: 'partial', history_limit: 1001 })
  });
  const updateResponse = await worker.fetch(update, { ADMIN_KEY: 'test-admin', DB: new FakeD1('owner') });
  assert.equal(updateResponse.status, 400);
});

test('Nexus inline JavaScript parses without syntax errors', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  const scripts = html.split('<script').slice(1).map(part => part.slice(part.indexOf('>') + 1, part.indexOf('</script>'))).filter(source => source.trim());
  assert.ok(scripts.length > 0, 'Expected inline application script');
  for (const source of scripts) assert.doesNotThrow(() => new Function(source));
});

 
test('Nexus Owner transfer UI exposes the two-party request lifecycle', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.match(html, /owner-transfer/);
  assert.match(html, /data-owner-transfer="create"/);
  assert.match(html, /data-owner-transfer="accept"/);
  assert.match(html, /data-owner-transfer="reject"/);
  assert.match(html, /data-owner-transfer="cancel"/);
  assert.match(html, /api\/center\/admin\/owner-transfer/);
  assert.match(html, /24 giờ/);
});

 
test('Nexus exposes the plans catalog and non-secret Admin configuration controls', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.match(html, /ADMIN CONFIGURATION/);
  assert.match(html, /data-plan-edit/);
  assert.match(html, /api\/center\/admin\/settings/);
  assert.match(html, /api\/center\/admin\/plans/);
  assert.match(html, /api\/center\/plans/);
  assert.match(html, /Chưa có thao tác mua/);
  assert.doesNotMatch(html, /node_limit/);
});
