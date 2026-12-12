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
