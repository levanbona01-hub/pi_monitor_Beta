import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../PiMonitor_API_v2_5_0_dev.js';

class FakeD1 {
  constructor(historyRowsCount) {
    this.historyRowsCount = historyRowsCount;
    this.historyArgs = null;
    this.requestedLimit = null;
  }
  prepare(sql) {
    const db = this;
    let values = [];
    return {
      bind(...args) { values = args; return this; },
      async first() {
        if (sql.includes('FROM pi_auth_sessions')) return { uid: 'owner-1', username: 'owner', role: 'owner', status: 'active' };
        if (sql.includes('FROM wallets WHERE id=?')) return { id: 1, wallet_name: 'History Wallet', address: 'G' + 'A'.repeat(55), history_mode: 'all', history_limit: 400, enabled: 1 };
        return null;
      },
      async all() {
        if (sql.includes('FROM wallet_history WHERE wallet_id=?')) {
          db.historyArgs = values;
          db.requestedLimit = values[values.length - 1];
          return { results: Array.from({ length: db.historyRowsCount }, (_, i) => ({
            id: i + 1, time_utc: '2026-12-12T10:00:0' + i + 'Z', time_vn: '12/12/2026 17:00:0' + i,
            effect_type: 'account_credited', change_type: 'Nhận tài sản', asset_code: 'PI', asset_amount: 1
          })) };
        }
        return { results: [] };
      },
      async run() { return { success: true, meta: { changes: 0 } }; }
    };
  }
}

async function getHistory(count, query = 'limit=2') {
  const DB = new FakeD1(count);
  const request = new Request('https://worker.test/api/center/wallets/1?' + query, {
    method: 'GET',
    headers: { Authorization: 'Bearer owner-session' }
  });
  const response = await worker.fetch(request, { PI_AUTH_ENABLED: 'true', DB });
  return { response, DB };
}

test('History cursor fetches one extra row and returns only the requested page', async () => {
  const { response, DB } = await getHistory(3);
  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(DB.requestedLimit, 3);
  assert.equal(data.history.length, 2);
  assert.equal(data.history_page.has_more, true);
  assert.deepEqual(data.history_page.next_cursor, { time_utc: '2026-12-12T10:00:01Z', id: 2 });
});

test('History page at exact boundary does not advertise a false next page', async () => {
  const { response } = await getHistory(2);
  const data = await response.json();
  assert.equal(data.history.length, 2);
  assert.equal(data.history_page.has_more, false);
  assert.equal(data.history_page.next_cursor, null);
});

test('History filters and cursor parameters are bound to the SQL query', async () => {
  const query = 'limit=2&type=account_credited&asset=PI&before_time=2026-12-12T09%3A00%3A00Z&before_id=9';
  const { response, DB } = await getHistory(0, query);
  assert.equal(response.status, 200);
  assert.equal(DB.historyArgs[1], 'account_credited');
  assert.equal(DB.historyArgs[4], 'PI');
  assert.equal(DB.historyArgs[8], '2026-12-12T09:00:00Z');
  assert.equal(DB.historyArgs[11], 9);
  assert.equal(DB.historyArgs[12], 3);
});
