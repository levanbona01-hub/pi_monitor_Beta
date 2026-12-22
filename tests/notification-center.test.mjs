import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { enqueueTelegramForNotification, processTelegramOutbox, previewNotificationTemplate, sendTelegramTemplateTest, createDailyDigests, getDailyReportSnapshots, createSecurityAlert, createSystemAnnouncement } from '../notification-center.mjs';

const migrations = [
  'migrations/0000_wallet_core.sql',
  'migrations/0001_pi_auth.sql',
  'migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql',
  'migrations/0004_wallet_sync_progress.sql',
  'migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql',
  'migrations/0007_telegram_delivery.sql',
  'migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql',
  'migrations/0010_web_push_delivery.sql',
  'migrations/0011_support_tickets.sql'
];

function splitSqlStatements(sql) {
  const statements = [];
  let current = '', inTrigger = false;
  for (const line of sql.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!inTrigger && /^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i.test(trimmed)) inTrigger = true;
    current += line + '\n';
    if (trimmed.endsWith(';') && (!inTrigger || /\bEND;\s*$/i.test(trimmed))) {
      const statement = current.trim().replace(/;\s*$/, '');
      if (statement) statements.push(statement);
      current = '';
      inTrigger = false;
    }
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}


test('Telegram link codes are one-time, private to the Pi session and webhook-secret protected', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-telegram-link'},
    bindings:{PI_AUTH_ENABLED:'true',PI_NETWORK:'testnet',TELEGRAM_BOT_TOKEN:'test-bot-token',TELEGRAM_WEBHOOK_SECRET:'test-webhook-secret'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of splitSqlStatements(sql)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-1','member-one','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Accessible Wallet','GTEST-WALLET-1')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('member-1',1)").run();
    const token='telegram-member-session';
    const hash=createHash('sha256').update(token).digest('hex');
    await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?,'2099-01-01T00:00:00.000Z')").bind(hash,'member-1').run();
    async function api(path,{method='GET',body,headers={}}={}) {
      return mf.dispatchFetch('https://pi-monitor-test.local'+path,{method,headers:{
        Authorization:'Bearer '+token,...(body===undefined?{}:{'Content-Type':'application/json'}),...headers
      },body:body===undefined?undefined:JSON.stringify(body)});
    }
    let response=await api('/api/center/telegram/link-code',{method:'POST'});
    assert.equal(response.status,201);
    const code=(await response.json()).code;
    assert.match(code,/^[A-HJ-NP-Z2-9]{12}$/);
    response=await api('/api/telegram/webhook',{method:'POST',body:{update_id:1,message:{text:'/start '+code,chat:{id:123456},from:{username:'pi_user'}}}});
    assert.equal(response.status,401);
    response=await api('/api/telegram/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test-webhook-secret'},body:{update_id:2,message:{text:'/start '+code,chat:{id:-100123456,type:'supergroup'},from:{username:'pi_user'}}}});
    assert.equal(response.status,200);
    const groupLink=await db.prepare('SELECT chat_id FROM pi_telegram_links WHERE uid=?').bind('member-1').first();
    assert.equal(groupLink,null);
    response=await api('/api/telegram/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test-webhook-secret'},body:{update_id:3,message:{text:'/start '+code,chat:{id:123456,type:'private'},from:{username:'pi_user'}}}});
    assert.equal(response.status,200);
    response=await api('/api/center/telegram/link-status');
    const status=await response.json();
    assert.equal(status.linked,true);
    assert.equal(status.telegram_username,'pi_user');
    response=await api('/api/center/notification-settings');
    const defaults=await response.json();
    assert.equal(defaults.delivery_mode,'batch');
    assert.equal(defaults.batch_minutes,5);
    response=await api('/api/center/notification-settings',{method:'PATCH',body:{delivery_mode:'daily',batch_minutes:10,daily_report_hour:8,timezone:'Asia/Ho_Chi_Minh',report_format:'detailed'}});
    assert.equal(response.status,200);
    const schedule=await response.json();
    assert.equal(schedule.delivery_mode,'daily');
    assert.equal(schedule.daily_report_hour,8);
    response=await api('/api/center/notification-preferences');
    const memberPrefs=await response.json();
    assert.equal(memberPrefs.wallet_scope,'all');
    response=await api('/api/center/notification-preferences',{method:'PATCH',body:{event_preferences:{'wallet.activity':false}}});
    assert.equal(response.status,200);
    response=await api('/api/center/notification-preferences',{method:'PATCH',body:{wallet_scope:'selected',wallet_ids:[1]}});
    assert.equal(response.status,200);
    const selectedPrefs=await response.json();
    assert.deepEqual(selectedPrefs.wallet_ids,[1]);
    response=await api('/api/center/notification-preferences',{method:'PATCH',body:{wallet_scope:'selected',wallet_ids:[999]}});
    assert.equal(response.status,403);
    response=await api('/api/center/admin/notification-templates');
    assert.equal(response.status,403);
    response=await api('/api/telegram/webhook',{method:'POST',headers:{'X-Telegram-Bot-Api-Secret-Token':'test-webhook-secret'},body:{update_id:4,message:{text:'/start '+code,chat:{id:999999,type:'private'},from:{username:'attacker'}}}});
    assert.equal(response.status,200);
    const linked=await db.prepare('SELECT chat_id FROM pi_telegram_links WHERE uid=?').bind('member-1').first();
    assert.equal(linked.chat_id,'123456');
    response=await api('/api/center/telegram/link',{method:'DELETE'});
    assert.equal(response.status,200);
    response=await api('/api/center/telegram/link-status');
    assert.equal((await response.json()).linked,false);
  } finally { await mf.dispose(); }
});

test('Telegram outbox is idempotent, escapes template variables, and retries transient failures', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-telegram-outbox'},
    bindings:{PI_AUTH_ENABLED:'true',TELEGRAM_BOT_TOKEN:'test-bot-token'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \t]*--.*$/gm,'').trim();
      for(const statement of splitSqlStatements(sql)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-1','member-one','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Selected Wallet','GTEST-WALLET-1'),('Excluded Wallet','GTEST-WALLET-2')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('member-1',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('member-1','selected')").run();
    await db.prepare("INSERT INTO pi_member_notification_wallets(uid,wallet_id,enabled) VALUES('member-1',1,1)").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id,telegram_username) VALUES('member-1','123456','pi_user')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('member-1','telegram',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('member-1','wallet.activity',0)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('member-1','wallet.activity','Wallet update','Wallet body','info',?, 'event-1')")
      .bind(JSON.stringify({wallet_id:1,wallet_name:'<Wallet & One>',effects_inserted:3})).run();
    const suppressed=await enqueueTelegramForNotification({DB:db},'event-1');
    assert.equal(suppressed.queued,0);
    await db.prepare("UPDATE pi_member_notification_event_preferences SET enabled=1 WHERE uid='member-1' AND event_type='wallet.activity'").run();
    const first=await enqueueTelegramForNotification({DB:db},'event-1');
    const duplicate=await enqueueTelegramForNotification({DB:db},'event-1');
    assert.equal(first.queued,1);
    assert.equal(duplicate.queued,0);
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('member-1','wallet.activity','Wallet update 2','Wallet body 2','info',?, 'event-1b')")
      .bind(JSON.stringify({wallet_id:2,wallet_name:'Wallet Two',effects_inserted:1})).run();
    assert.equal((await enqueueTelegramForNotification({DB:db},'event-1b')).queued,0);
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('member-1','wallet.activity','Wallet update selected','Wallet body selected','info',?, 'event-1c')")
      .bind(JSON.stringify({wallet_id:1,wallet_name:'Wallet Selected Two',effects_inserted:1})).run();
    assert.equal((await enqueueTelegramForNotification({DB:db},'event-1c')).queued,1);
    await db.prepare("UPDATE pi_telegram_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE status='pending'").run();

    const preview=previewNotificationTemplate({title_template:'Test title',body_template:'Ví: <b>{{wallet_name}}</b> — {{effects_inserted}}'});
    assert.match(preview.preview,/Ví thử nghiệm/);
    assert.throws(()=>previewNotificationTemplate({body_template:'{{private_key}}'}),/allowlist/);
    let testBody,testRedirect;
    const testSend=await sendTelegramTemplateTest({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},'member-1',1,async(url,options)=>{
      testBody=JSON.parse(options.body);testRedirect=options.redirect;
      return new Response(JSON.stringify({ok:true,result:{message_id:776}}),{status:200,headers:{'Content-Type':'application/json'}});
    });
    assert.equal(testSend.success,true);
    assert.equal(testBody.chat_id,'123456');
    assert.equal(testRedirect,'manual');

    let sentBody,sendCalls=0,sendRedirect;
    const successFetch=async(url,options)=>{
      sentBody=JSON.parse(options.body);sendCalls++;sendRedirect=options.redirect;
      return new Response(JSON.stringify({ok:true,result:{message_id:777}}),{status:200,headers:{'Content-Type':'application/json'}});
    };
    const sent=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},successFetch,10);
    assert.equal(sent.processed,2);
    assert.equal(sendCalls,1);
    assert.equal(sentBody.chat_id,'123456');
    assert.equal(sendRedirect,'manual');
    assert.match(sentBody.text,/Ví: <b>&lt;Wallet &amp; One&gt;<\/b>/);
    assert.match(sentBody.text,/Wallet Selected Two/);
    const delivered=await db.prepare("SELECT status,telegram_message_id FROM pi_telegram_outbox WHERE uid='member-1' ORDER BY id LIMIT 1").first();
    assert.equal(delivered.status,'sent');
    assert.equal(delivered.telegram_message_id,'777');

    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('member-1','wallet.activity','Retry','Retry','info',?,'event-2')")
      .bind(JSON.stringify({wallet_id:1,wallet_name:'Selected Wallet',effects_inserted:0})).run();
    await enqueueTelegramForNotification({DB:db},'event-2');
    await db.prepare("UPDATE pi_telegram_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE status='pending'").run();
    const failed=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async()=>new Response(
      JSON.stringify({ok:false,error_code:429,description:'Too Many Requests',parameters:{retry_after:30}}),
      {status:429,headers:{'Content-Type':'application/json'}}),10);
    assert.equal(failed.processed,1);
    const retry=await db.prepare("SELECT status,attempts,last_error FROM pi_telegram_outbox WHERE uid='member-1' AND notification_id=(SELECT id FROM pi_member_notifications WHERE source_key='event-2')").first();
    assert.equal(retry.status,'retry');
    assert.equal(retry.attempts,1);
    assert.match(retry.last_error,/Too Many Requests/);

    await db.prepare(`INSERT INTO pi_member_notification_settings(uid,delivery_mode,batch_minutes,daily_report_hour,timezone,report_format)
      VALUES('member-1','daily',5,0,'UTC','detailed')`).run();
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('member-1','wallet.activity','Daily event','Daily body','info',?,'event-3')")
      .bind(JSON.stringify({wallet_id:1,wallet_name:'Daily Wallet',effects_inserted:4})).run();
    const digest=await createDailyDigests({DB:db});
    assert.equal(digest.created,1);
    const reports=await getDailyReportSnapshots({DB:db},'member-1');
    assert.equal(reports.length,1);
    assert.equal(reports[0].total_events,4);
    assert.equal(reports[0].total_effects,8);
    const digestSend=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async()=>new Response(
      JSON.stringify({ok:true,result:{message_id:778}}),{status:200,headers:{'Content-Type':'application/json'}}),10);
    assert.equal(digestSend.processed,1);
    const saved=await db.prepare("SELECT delivered_at FROM pi_notification_report_snapshots WHERE uid='member-1'").first();
    assert.ok(saved.delivered_at);
  } finally { await mf.dispose(); }
});



test('daily digest preference remains independent when wallet activity notifications are disabled', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-digest-independent-preferences'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of splitSqlStatements(sql)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('digest-independent','digest-independent','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Wallet A','GTEST-DIGEST-INDEPENDENT')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('digest-independent',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_settings(uid,delivery_mode,daily_report_hour,timezone,report_format) VALUES('digest-independent','daily',0,'UTC','compact')").run();
    await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('digest-independent','wallet.activity',0),('digest-independent','wallet.digest',1)").run();
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('digest-independent','wallet.activity','Wallet activity','Daily summary source','info',
        '{"wallet_id":1,"wallet_name":"Wallet A","effects_inserted":2}','digest-independent-source')`).run();

    const result=await createDailyDigests({DB:db});
    assert.equal(result.created,1);
    const digest=await db.prepare("SELECT notification_type FROM pi_member_notifications WHERE uid='digest-independent' AND notification_type='wallet.digest'").first();
    assert.equal(digest.notification_type,'wallet.digest');
  } finally { await mf.dispose(); }
});


test('oversized Telegram template expansion falls back to bounded notification content', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-telegram-message-size'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of splitSqlStatements(sql)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('message-size','message-size','member','active')").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id) VALUES('message-size','123456')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('message-size','telegram',1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    await db.prepare("INSERT INTO pi_notification_templates(template_key,channel,version,title_template,body_template,variables_json,is_active) VALUES('test.long','telegram',1,'Long template','{{wallet_summary}}','[\"wallet_summary\"]',1)").run();
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('message-size','test.long','Fallback title','Fallback body remains readable','info',?,'message-size-source')`)
      .bind(JSON.stringify({wallet_summary:'<b>'+'x'.repeat(5000)+'</b>'})).run();

    assert.equal((await enqueueTelegramForNotification({DB:db},'message-size-source')).queued,1);
    await db.prepare("UPDATE pi_telegram_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE uid='message-size'").run();
    let sent;
    const result=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async(url,options)=>{
      sent=JSON.parse(options.body);
      return new Response(JSON.stringify({ok:true,result:{message_id:900}}),{status:200,headers:{'Content-Type':'application/json'}});
    },10);
    assert.equal(result.processed,1);
    assert.ok(sent.text.length<=3900);
    assert.match(sent.text,/Fallback title/);
    assert.match(sent.text,/Fallback body remains readable/);
    assert.doesNotMatch(sent.text,/xxxxx{100}/);
  } finally { await mf.dispose(); }
});

test('security alerts are private, deduplicated and eligible for opted-in Telegram delivery', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-security-notifications'},
    bindings:{PI_AUTH_ENABLED:'true',TELEGRAM_BOT_TOKEN:'test-bot-token'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of splitSqlStatements(sql)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-security','member','member','active')").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id) VALUES('member-security','123456')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('member-security','telegram',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_settings(uid,delivery_mode) VALUES('member-security','daily')").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    const input={
      sourceKey:'security.member.update:member-security:test-event',
      title:'Thông tin tài khoản đã thay đổi',
      body:'Trạng thái tài khoản đã thay đổi thành suspended.',
      severity:'critical',
      data:{event:'member.update',status:'suspended'}
    };
    const first=await createSecurityAlert({DB:db},'member-security',input);
    const duplicate=await createSecurityAlert({DB:db},'member-security',input);
    assert.equal(first.created,true);
    assert.equal(duplicate.created,false);
    const saved=await db.prepare("SELECT notification_type,severity,body FROM pi_member_notifications WHERE uid='member-security' AND source_key=?").bind(input.sourceKey).first();
    assert.equal(saved.notification_type,'security.alert');
    assert.equal(saved.severity,'critical');
    assert.equal(saved.body,input.body);
    const queued=await db.prepare("SELECT COUNT(*) AS n FROM pi_telegram_outbox WHERE uid='member-security' AND notification_id=?").bind(first.notification_id).first();
    assert.equal(Number(queued.n),1);
    const template=await db.prepare("SELECT body_template FROM pi_notification_templates WHERE template_key='security.alert' AND channel='telegram' AND is_active=1").first();
    assert.equal(template.body_template,'{{notification_body}}');
    await db.prepare("UPDATE pi_auth_members SET status='suspended' WHERE uid='member-security'").run();
    const suspendedAlert=await createSecurityAlert({DB:db},'member-security',{
      sourceKey:'security.member.suspend:member-security:test-event',
      title:'Tài khoản đã bị tạm ngưng',
      body:'Quyền truy cập tài khoản đã bị tạm ngưng.',
      severity:'critical',
      data:{event:'member.update',status:'suspended'}
    });
    assert.equal(suspendedAlert.created,true);
    const suspendedOutbox=await db.prepare("SELECT COUNT(*) AS n FROM pi_telegram_outbox WHERE uid='member-security' AND notification_id=?").bind(suspendedAlert.notification_id).first();
    assert.equal(Number(suspendedOutbox.n),1);
  } finally { await mf.dispose(); }
});


test('system announcements fan out to active accounts and respect Telegram opt-in and event preferences', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-system-announcements'},
    bindings:{PI_AUTH_ENABLED:'true',TELEGRAM_BOT_TOKEN:'test-bot-token'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of sql.split(';').map(part=>part.trim()).filter(Boolean)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-a','owner','owner','active'),('member-a','member-a','member','active'),('member-b','member-b','member','active'),('disabled-a','disabled','member','suspended')").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id) VALUES('member-a','123456'),('member-b','654321')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('member-a','telegram',1),('member-b','telegram',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_settings(uid,delivery_mode) VALUES('member-a','daily')").run();
    await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('member-b','system.announcement',0)").run();
    await db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('member-a','selected')").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    const result=await createSystemAnnouncement({DB:db},{uid:'owner-a'},{title:'Bảo trì định kỳ',body:'Hệ thống sẽ bảo trì theo lịch đã thông báo.'});
    assert.equal(result.success,true);
    assert.equal(result.recipients,3);
    const rows=await db.prepare("SELECT uid,notification_type,title,source_key FROM pi_member_notifications WHERE source_key LIKE 'system.announcement:%' ORDER BY uid").all();
    assert.equal(rows.results.length,3);
    assert.deepEqual(rows.results.map(x=>x.uid),['member-a','member-b','owner-a']);
    assert.ok(rows.results.every(x=>x.notification_type==='system.announcement'&&x.title==='Bảo trì định kỳ'));
    const outbox=await db.prepare("SELECT uid FROM pi_telegram_outbox ORDER BY uid").all();
    assert.deepEqual(outbox.results.map(x=>x.uid),['member-a']);
    const auditData=await db.prepare("SELECT data_json FROM pi_member_notifications WHERE uid='member-a' AND source_key=?").bind(rows.results.find(x=>x.uid==='member-a').source_key).first();
    assert.match(auditData.data_json,/owner-a/);
  } finally { await mf.dispose(); }
});


test('system announcement API requires notifications.manage and records an audit entry', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-system-announcement-api'},
    bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of sql.split(';').map(part=>part.trim()).filter(Boolean)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-api','owner','owner','active'),('member-api','member','member','active')").run();
    const ownerToken='announcement-owner-session',memberToken='announcement-member-session';
    for(const [token,uid] of [[ownerToken,'owner-api'],[memberToken,'member-api']]) {
      await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?, '2099-01-01T00:00:00.000Z')")
        .bind(createHash('sha256').update(token).digest('hex'),uid).run();
    }
    async function api(token,body) {
      return mf.dispatchFetch('https://pi-monitor-test.local/api/center/admin/notifications/announcements',{
        method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)
      });
    }
    let response=await api(memberToken,{title:'Thông báo',body:'Nội dung'});
    assert.equal(response.status,403);
    response=await api(ownerToken,{title:'Thông báo bảo trì',body:'Dịch vụ sẽ bảo trì ngắn hạn.'});
    assert.equal(response.status,201);
    const payload=await response.json();
    assert.equal(payload.recipients,2);
    const audit=await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE action='notification.announcement.publish' AND actor_uid='owner-api'").first();
    assert.equal(Number(audit.n),1);
    response=await api(ownerToken,{title:'',body:'Nội dung'});
    assert.equal(response.status,400);
  } finally { await mf.dispose(); }
});

 
test('Telegram outbox revalidates channel, event, wallet scope and wallet access before delivery', async () => {
  const mf=new Miniflare({modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-telegram-policy-drain'},bindings:{TELEGRAM_BOT_TOKEN:'test-bot-token'},compatibilityDate:'2026-12-12'});
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations){
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of sql.split(';').map(part=>part.trim()).filter(Boolean))await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('policy-user','policy-user','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Policy wallet','GTEST-WALLET-POLICY')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('policy-user',1)").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id) VALUES('policy-user','123456')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('policy-user','telegram',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('policy-user','wallet.activity',1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    let sends=0;
    const cases=[
      ['channel',async()=>db.prepare("UPDATE pi_member_notification_preferences SET enabled=0 WHERE uid='policy-user' AND channel='telegram'").run()],
      ['event',async()=>db.prepare("UPDATE pi_member_notification_event_preferences SET enabled=0 WHERE uid='policy-user' AND event_type='wallet.activity'").run()],
      ['scope',async()=>db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('policy-user','selected') ON CONFLICT(uid) DO UPDATE SET wallet_scope='selected'").run()],
      ['wallet-access',async()=>db.prepare("DELETE FROM pi_member_wallet_access WHERE uid='policy-user' AND wallet_id=1").run()]
    ];
    for(const [name,change] of cases){
      const source='policy-wallet-'+name;
      await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('policy-user','telegram',1) ON CONFLICT(uid,channel) DO UPDATE SET enabled=1").run();
      await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('policy-user','wallet.activity',1) ON CONFLICT(uid,event_type) DO UPDATE SET enabled=1").run();
      await db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('policy-user','all') ON CONFLICT(uid) DO UPDATE SET wallet_scope='all'").run();
      await db.prepare("INSERT OR IGNORE INTO pi_member_wallet_access(uid,wallet_id) VALUES('policy-user',1)").run();
      await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('policy-user','wallet.activity','Wallet activity','Wallet changed','info',?,?)").bind(JSON.stringify({wallet_id:1}),source).run();
      assert.equal((await enqueueTelegramForNotification({DB:db},source)).queued,1,name+' should queue before the policy changes');
      await db.prepare("UPDATE pi_telegram_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE uid='policy-user' AND notification_id=(SELECT id FROM pi_member_notifications WHERE source_key=?)").bind(source).run();
      await change();
      const result=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async()=>{sends++;return new Response(JSON.stringify({ok:true,result:{message_id:1}}),{status:200})},10);
      assert.equal(result.processed,0,name+' must not be sent');
      const row=await db.prepare("SELECT status,last_error FROM pi_telegram_outbox WHERE uid='policy-user' AND notification_id=(SELECT id FROM pi_member_notifications WHERE source_key=?)").bind(source).first();
      assert.equal(row.status,'dead',name+' should be dead-lettered');
      assert.match(row.last_error,/changed before delivery/i);
    }
    assert.equal(sends,0);
  } finally {await mf.dispose()}
});

test('Telegram outbox rechecks account status at delivery time while allowing suspended security alerts', async () => {
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-telegram-suspended-drain'},
    bindings:{TELEGRAM_BOT_TOKEN:'test-bot-token'},
    compatibilityDate:'2026-12-12'
  });
  try {
    const db=await mf.getD1Database('DB');
    for(const migration of migrations) {
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of sql.split(';').map(part=>part.trim()).filter(Boolean)) await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('drain-user','drain-user','member','active')").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id) VALUES('drain-user','123456')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('drain-user','telegram',1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('drain-user','wallet.activity','Wallet activity','Wallet changed','info','{}','drain-wallet-event')`).run();
    assert.equal((await enqueueTelegramForNotification({DB:db},'drain-wallet-event')).queued,1);
    await db.prepare("UPDATE pi_telegram_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE uid='drain-user' AND status='pending'").run();
    await db.prepare("UPDATE pi_auth_members SET status='suspended' WHERE uid='drain-user'").run();

    let sends=0;
    const suppressed=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async()=> {
      sends++;
      return new Response(JSON.stringify({ok:true,result:{message_id:901}}),{status:200});
    },10);
    assert.equal(suppressed.processed,0);
    assert.equal(sends,0);
    const suppressedRow=await db.prepare("SELECT status,last_error FROM pi_telegram_outbox WHERE uid='drain-user'").first();
    assert.equal(suppressedRow.status,'dead');
    assert.match(suppressedRow.last_error,/not eligible/i);

    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('drain-user','security.alert','Security alert','Account access was suspended','critical','{}','drain-security-event')`).run();
    assert.equal((await enqueueTelegramForNotification({DB:db},'drain-security-event')).queued,1);
    await db.prepare("UPDATE pi_telegram_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE uid='drain-user' AND status='pending'").run();
    const allowed=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async()=> {
      sends++;
      return new Response(JSON.stringify({ok:true,result:{message_id:902}}),{status:200});
    },10);
    assert.equal(allowed.processed,1);
    assert.equal(sends,1);
    const delivered=await db.prepare("SELECT status FROM pi_telegram_outbox WHERE uid='drain-user' AND notification_id=(SELECT id FROM pi_member_notifications WHERE source_key='drain-security-event')").first();
    assert.equal(delivered.status,'sent');
  } finally { await mf.dispose(); }
});

test('wallet feed, daily digest creation and saved reports recheck current wallet access',async()=>{
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-wallet-access-digest'},
    bindings:{PI_AUTH_ENABLED:'true',TELEGRAM_BOT_TOKEN:'test-bot-token'},
    compatibilityDate:'2026-12-12'
  });
  try{
    const db=await mf.getD1Database('DB');
    for(const migration of migrations){
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
      for(const statement of sql.split(';').map(part=>part.trim()).filter(Boolean))await db.prepare(statement).run();
    }
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('digest-after','digest-after','member','active'),('digest-before','digest-before','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Private Wallet','GTEST-DIGEST-PRIVATE')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('digest-after',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_settings(uid,delivery_mode,daily_report_hour,timezone,report_format) VALUES('digest-after','daily',0,'UTC','compact'),('digest-before','daily',0,'UTC','compact')").run();
    await db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('digest-after','selected'),('digest-before','all')").run();
    await db.prepare("INSERT INTO pi_member_notification_wallets(uid,wallet_id,enabled) VALUES('digest-after',1,1)").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id) VALUES('digest-after','123456')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('digest-after','telegram',1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('digest-after','wallet.activity','Wallet activity','Activity','info',?, 'digest-after-source'),('digest-before','wallet.activity','Wallet activity','Activity','info',?,'digest-before-source')")
      .bind(JSON.stringify({wallet_id:1,wallet_name:'Private Wallet',effects_inserted:3}),JSON.stringify({wallet_id:1,wallet_name:'Private Wallet',effects_inserted:4})).run();

    const created=await createDailyDigests({DB:db});
    assert.equal(created.created,1,'only the member who still has wallet access should receive a digest');
    const beforeCount=await db.prepare("SELECT COUNT(*) AS n FROM pi_member_notifications WHERE uid='digest-before' AND notification_type='wallet.digest'").first();
    assert.equal(Number(beforeCount.n),0,'revoked wallet activity must not be aggregated into a new digest');
    const digest=await db.prepare("SELECT id,data_json FROM pi_member_notifications WHERE uid='digest-after' AND notification_type='wallet.digest'").first();
    assert.deepEqual(JSON.parse(digest.data_json).wallet_ids,[1]);
    assert.equal((await getDailyReportSnapshots({DB:db},'digest-after')).length,1);
    await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('digest-after','wallet.digest',0) ON CONFLICT(uid,event_type) DO UPDATE SET enabled=0").run();
    assert.equal((await getDailyReportSnapshots({DB:db},'digest-after')).length,0,'disabling wallet.digest must hide saved reports');
    await db.prepare("UPDATE pi_member_notification_event_preferences SET enabled=1 WHERE uid='digest-after' AND event_type='wallet.digest'").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('digest-after','in_app',0) ON CONFLICT(uid,channel) DO UPDATE SET enabled=0").run();
    assert.equal((await getDailyReportSnapshots({DB:db},'digest-after')).length,0,'disabling the in-app channel must hide saved reports');
    await db.prepare("UPDATE pi_member_notification_preferences SET enabled=1 WHERE uid='digest-after' AND channel='in_app'").run();

    const token='digest-after-session',hash=createHash('sha256').update(token).digest('hex');
    await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?,'2099-01-01T00:00:00.000Z')").bind(hash,'digest-after').run();
    await db.prepare("DELETE FROM pi_member_wallet_access WHERE uid='digest-after' AND wallet_id=1").run();

    const reports=await getDailyReportSnapshots({DB:db},'digest-after');
    assert.equal(reports.length,0,'saved report snapshots must be hidden after wallet access is revoked');
    const feedResponse=await mf.dispatchFetch('https://pi-monitor-test.local/api/center/notifications',{
      headers:{Authorization:'Bearer '+token}
    });
    assert.equal(feedResponse.status,200);
    const feed=await feedResponse.json();
    assert.equal(feed.total,0,'both old activity and digest notifications must be filtered from the feed');

    let sends=0;
    const delivery=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async()=>{
      sends++;
      return new Response(JSON.stringify({ok:true,result:{message_id:900}}),{status:200});
    },10);
    assert.equal(delivery.processed,0,'a digest containing a revoked wallet must not be delivered');
    assert.equal(sends,0);
    const outbox=await db.prepare("SELECT status,last_error FROM pi_telegram_outbox WHERE uid='digest-after' AND notification_id=?").bind(digest.id).first();
    assert.equal(outbox.status,'dead');
    assert.match(outbox.last_error,/wallet access changed before delivery/i);
  }finally{await mf.dispose()}
});

test('Web Push panel chooses its action from this browser subscription, not account-wide status', async () => {
  const html=await readFile(new URL('../Nexus_Monitor_Centers_v1.html',import.meta.url),'utf8');
  assert.match(html,/pushDeviceSubscribed=!!localSubscription/);
  assert.match(html,/\(pushDeviceSubscribed\?'<button class="danger" data-action="push-disable"/);
  assert.doesNotMatch(html,/\(pushStatus\.enabled\?'<button class="danger" data-action="push-disable"/);
});

test('Telegram and Web Push recheck global delivery switches inside every outbox claim predicate', async () => {
  const telegram=await readFile(new URL('../notification-center.mjs',import.meta.url),'utf8');
  const push=await readFile(new URL('../web-push.mjs',import.meta.url),'utf8');
  const policyFrom=source=>{const start=source.indexOf('const deliveryPolicy=`');if(start<0)return '';const end=source.indexOf('`;',start);return end<0?'':source.slice(start,end);};
  const telegramPolicy=policyFrom(telegram);
  const pushPolicy=policyFrom(push);
  assert.ok(telegramPolicy.includes("setting_key='telegram_enabled'"));
  assert.ok(telegramPolicy.includes("lower(trim(coalesce(gs.setting_value,''))) IN ('1','true','yes','on')"));
  assert.ok(pushPolicy.includes("setting_key='push_enabled'"));
  assert.ok(pushPolicy.includes("lower(trim(coalesce(gs.setting_value,''))) IN ('1','true','yes','on')"));
});
