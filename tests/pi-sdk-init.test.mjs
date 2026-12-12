import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('Pi SDK initialization promise is awaited before authentication', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  const loginStart = html.indexOf('async function piLogin');
  const loginEnd = html.indexOf('async function adminLogin', loginStart);
  const login = html.slice(loginStart, loginEnd);
  assert.ok(html.includes('Promise.resolve(window.Pi.init({version:\'2.0\',sandbox:PI_SANDBOX}))'));
  assert.ok(login.includes('await piInitPromise'));
  assert.ok(login.indexOf('await piInitPromise') < login.indexOf('window.Pi.authenticate'));
});
