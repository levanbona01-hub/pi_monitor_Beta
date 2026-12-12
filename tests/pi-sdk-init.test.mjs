import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import worker from '../PiMonitor_API_v2_5_0_dev.js';

test('Pi SDK initialization promise is awaited before authentication', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  const loginStart = html.indexOf('async function piLogin');
  const loginEnd = html.indexOf('async function adminLogin', loginStart);
  const login = html.slice(loginStart, loginEnd);
  assert.ok(html.includes('Promise.resolve(window.Pi.init({version:\'2.0\',sandbox:PI_SANDBOX}))'));
  assert.ok(login.includes('await piInitPromise'));
  assert.ok(login.indexOf('await piInitPromise') < login.indexOf('window.Pi.authenticate'));
});

test('Nexus logout revokes the server Pi session before clearing the local session', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.ok(html.includes("async function logout(){if(sessionToken){try{await req('/api/auth/logout',{method:'POST'})}catch{}}"));
  assert.ok(html.includes("$('logout').onclick=logout;"));
});

class LogoutD1 {
  constructor() { this.revokedHash = null; this.updates = 0; }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async run() {
        if (sql.includes('UPDATE pi_auth_sessions SET revoked_at')) {
          db.revokedHash = values[0];
          db.updates++;
        }
        return { success: true, meta: { changes: 1 } };
      }
    };
  }
}

test('Pi logout revokes only the SHA-256 hash of the presented session token', async () => {
  const token = 'pi-session-token-for-logout-test';
  const DB = new LogoutD1();
  const request = new Request('https://worker.test/api/auth/logout', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token }
  });
  const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB });
  assert.equal(response.status, 200);
  assert.equal(DB.updates, 1);
  assert.equal(DB.revokedHash, createHash('sha256').update(token).digest('hex'));
});

test('Pi logout without a bearer token does not update any session', async () => {
  const DB = new LogoutD1();
  const request = new Request('https://worker.test/api/auth/logout', { method: 'POST' });
  const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB });
  assert.equal(response.status, 200);
  assert.equal(DB.updates, 0);
  assert.equal(DB.revokedHash, null);
});

class PiLoginD1 {
  constructor() { this.member = null; this.memberWrites = 0; this.sessionWrites = 0; }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async run() {
        if (sql.includes('INSERT INTO pi_auth_members')) {
          db.member = { uid: values[0], username: values[1], role: 'member', status: 'pending' };
          db.memberWrites++;
        }
        if (sql.includes('INSERT INTO pi_auth_sessions')) db.sessionWrites++;
        return { success: true, meta: { changes: 1 } };
      },
      async first() {
        if (sql.includes('SELECT uid,username,role,status FROM pi_auth_members')) return db.member;
        return null;
      }
    };
  }
}

test('Pi login trusts UID and username only from the Pi Platform verification response', async () => {
  const originalFetch = globalThis.fetch;
  const DB = new PiLoginD1();
  globalThis.fetch = async (url, options) => {
    assert.equal(String(url), 'https://api.minepi.com/v2/me');
    assert.equal(options.headers.Authorization, 'Bearer valid-pi-access-token');
    return new Response(JSON.stringify({ uid: 'verified-pi-uid', username: 'verified-pi-user' }), {
      status: 200, headers: { 'Content-Type': 'application/json' }
    });
  };
  try {
    const request = new Request('https://worker.test/api/auth/pi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: 'valid-pi-access-token', uid: 'attacker-uid', username: 'attacker-name' })
    });
    const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).account_status, 'pending');
    assert.deepEqual(DB.member, { uid: 'verified-pi-uid', username: 'verified-pi-user', role: 'member', status: 'pending' });
    assert.equal(DB.memberWrites, 1);
    assert.equal(DB.sessionWrites, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('Pi login rejects an access token that Pi Platform does not verify', async () => {
  const originalFetch = globalThis.fetch;
  const DB = new PiLoginD1();
  globalThis.fetch = async () => new Response('unauthorized', { status: 401 });
  try {
    const request = new Request('https://worker.test/api/auth/pi', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ access_token: 'invalid-pi-access-token', uid: 'attacker-uid', username: 'attacker-name' })
    });
    const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB });
    assert.equal(response.status, 401);
    assert.equal(DB.memberWrites, 0);
    assert.equal(DB.sessionWrites, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
