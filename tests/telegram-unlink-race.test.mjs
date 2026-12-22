import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { handleTelegramWebhook, processTelegramOutbox, unlinkTelegram } from '../notification-center.mjs';

const migrations = [
  'migrations/0000_wallet_core.sql',
  'migrations/0001_pi_auth.sql',
  'migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql',
  'migrations/0004_wallet_sync_progress.sql',
  'migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql',
  'migrations/0007_telegram_delivery.sql',
  'migrations/0008_notification_delivery_settings.sql'
];

async function createFixture() {
  const mf = new Miniflare({
    modules: true,
    scriptPath: fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url)),
    d1Databases: { DB: 'telegram-unlink-race-test' },
    bindings: {
      PI_AUTH_ENABLED: 'true',
      PI_NETWORK: 'testnet',
      TELEGRAM_BOT_TOKEN: 'test-bot-token',
      TELEGRAM_WEBHOOK_SECRET: 'test-webhook-secret'
    },
    compatibilityDate: '2026-12-12'
  });
  const db = await mf.getD1Database('DB');
  for (const migration of migrations) {
    const sql = (await readFile(new URL('../' + migration, import.meta.url), 'utf8'))
      .replace(/^[ \t]*--.*$/gm, '').trim();
    for (const statement of sql.split(';').map(part => part.trim()).filter(Boolean)) {
      await db.prepare(statement).run();
    }
  }
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-1','member-one','member','active')").run();
  await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Race Wallet','GTEST-TELEGRAM-RACE')").run();
  await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('member-1',1)").run();
  await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('member-1','telegram',1)").run();
  await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id,telegram_username) VALUES('member-1','123456','old_chat')").run();
  await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
  const template = await db.prepare("SELECT id FROM pi_notification_templates WHERE template_key='wallet.activity' AND channel='telegram' AND is_active=1").first();
  return { mf, db, env: { DB: db, TELEGRAM_BOT_TOKEN: 'test-bot-token', TELEGRAM_WEBHOOK_SECRET: 'test-webhook-secret' }, templateId: Number(template.id) };
}

async function addOutbox(db, templateId, sourceKey, status = 'pending') {
  await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
    VALUES('member-1','wallet.activity','Wallet changed','Wallet event','info','{"wallet_id":1,"wallet_name":"Race Wallet","effects_inserted":1}',?)`)
    .bind(sourceKey).run();
  const notification = await db.prepare('SELECT id FROM pi_member_notifications WHERE uid=? AND source_key=?')
    .bind('member-1', sourceKey).first();
  await db.prepare(`INSERT INTO pi_telegram_outbox(uid,notification_id,chat_id,template_id,status,next_attempt_at)
    VALUES('member-1',?,'123456',?,?,CURRENT_TIMESTAMP)`)
    .bind(notification.id, templateId, status).run();
  return Number(notification.id);
}

test('unlink during an in-flight Telegram send prevents a failed send from becoming retryable', async () => {
  const fixture = await createFixture();
  try {
    const { db, env, templateId } = fixture;
    await addOutbox(db, templateId, 'unlink-race-event');
    let fetchCalls = 0;

    const result = await processTelegramOutbox(env, async () => {
      fetchCalls++;
      // Simulate the user unlinking after the sender has claimed the row as sending,
      // while the provider request is still in flight.
      await unlinkTelegram(env, 'member-1');
      return new Response(JSON.stringify({
        ok: false, error_code: 429, description: 'Too Many Requests',
        parameters: { retry_after: 1 }
      }), { status: 429, headers: { 'Content-Type': 'application/json' } });
    }, 10);

    assert.equal(result.processed, 1);
    assert.equal(fetchCalls, 1);
    const row = await db.prepare('SELECT status,chat_id,locked_until,last_error FROM pi_telegram_outbox WHERE uid=?')
      .bind('member-1').first();
    assert.equal(row.status, 'dead');
    assert.equal(row.chat_id, '');
    assert.equal(row.locked_until, null);
    assert.equal(row.last_error, 'Telegram link removed by account owner');
    assert.equal(await db.prepare('SELECT COUNT(*) AS count FROM pi_telegram_links WHERE uid=?').bind('member-1').first().then(x => x.count), 0);
  } finally {
    await fixture.mf.dispose();
  }
});

test('changing Telegram Chat ID suppresses pending, retry and sending rows in the same D1 batch', async () => {
  const fixture = await createFixture();
  try {
    const { db, env, templateId } = fixture;
    await addOutbox(db, templateId, 'chat-change-pending', 'pending');
    await addOutbox(db, templateId, 'chat-change-retry', 'retry');
    await addOutbox(db, templateId, 'chat-change-sending', 'sending');
    await db.prepare("UPDATE pi_telegram_outbox SET locked_until=datetime('now','+2 minutes') WHERE status='sending'").run();

    const code = 'ABCDEF234567';
    const codeHash = createHash('sha256').update(code).digest('hex');
    await db.prepare('INSERT INTO pi_telegram_link_codes(uid,code_hash,expires_at) VALUES(?,?,?)')
      .bind('member-1', codeHash, '2099-01-01T00:00:00.000Z').run();

    const request = new Request('https://worker.test/api/telegram/webhook', {
      method: 'POST',
      headers: {
        'X-Telegram-Bot-Api-Secret-Token': 'test-webhook-secret',
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        update_id: 100,
        message: { text: '/start ' + code, chat: { id: 987654, type: 'private' }, from: { username: 'new_chat' } }
      })
    });
    const response = await handleTelegramWebhook(request, env);
    assert.equal(response.status, 200);

    const link = await db.prepare('SELECT chat_id FROM pi_telegram_links WHERE uid=?').bind('member-1').first();
    assert.equal(link.chat_id, '987654');
    const rows = await db.prepare('SELECT status,chat_id,locked_until FROM pi_telegram_outbox WHERE uid=? ORDER BY id')
      .bind('member-1').all();
    assert.equal(rows.results.length, 3);
    for (const row of rows.results) {
      assert.equal(row.status, 'dead');
      assert.equal(row.chat_id, '');
      assert.equal(row.locked_until, null);
    }
  } finally {
    await fixture.mf.dispose();
  }
});
