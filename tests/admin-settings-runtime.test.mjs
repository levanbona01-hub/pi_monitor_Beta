import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const migrations=[
  'migrations/0000_wallet_core.sql','migrations/0001_pi_auth.sql','migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql','migrations/0004_wallet_sync_progress.sql','migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql','migrations/0007_telegram_delivery.sql','migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql','migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql','migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql','migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql'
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

async function fixture(){
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-admin-settings-runtime'},
    bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8'))
      .replace(/^[ \t]*--.*$/gm,'').trim();
    const statements=sql.split(/;\s*(?=(?:CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|PRAGMA|WITH|SELECT)\b)/i)
      .map(statement=>statement.trim().replace(/;\s*$/,'')).filter(Boolean);
    for(const statement of statements)await db.prepare(statement).run();
  }
  return {mf,db};
}

async function addSession(db,uid){
  const token='settings-session-'+uid;
  const hash=createHash('sha256').update(token).digest('hex');
  await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?, '2099-01-01T00:00:00.000Z')")
    .bind(hash,uid).run();
  return token;
}

test('Admin defaults are consumed by wallet creation and Telegram notification cadence',async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-settings','owner-settings','owner','active'),('member-settings','member-settings','member','active')").run();
    const ownerToken=await addSession(db,'owner-settings');
    const memberToken=await addSession(db,'member-settings');
    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('default_history_limit','37'),('notification_digest_minutes','45')").run();
    await db.prepare("UPDATE app_settings SET setting_value='12' WHERE setting_key='notification_batch_minutes_default'").run();

    async function api(token,path,method='GET',body){
      return mf.dispatchFetch('https://pi-monitor-test.local'+path,{
        method,
        headers:{Authorization:'Bearer '+token,...(body?{'Content-Type':'application/json'}:{})},
        body:body?JSON.stringify(body):undefined
      });
    }

    let response=await api(ownerToken,'/api/center/admin/wallets','POST',{
      wallet_name:'Runtime default wallet',
      address:'G'+'A'.repeat(55),
      history_mode:'partial'
    });
    assert.equal(response.status,201);
    const wallet=await db.prepare("SELECT history_limit FROM wallets WHERE address=?").bind('G'+'A'.repeat(55)).first();
    assert.equal(Number(wallet.history_limit),37);
    const sync=await db.prepare('SELECT history_limit FROM wallet_sync_state WHERE wallet_id=(SELECT id FROM wallets WHERE address=?)').bind('G'+'A'.repeat(55)).first();
    assert.equal(Number(sync.history_limit),37);

    response=await api(ownerToken,'/api/center/admin/wallets','POST',{
      wallet_name:'Explicit history override',
      address:'G'+'B'.repeat(55),
      history_mode:'partial',
      history_limit:9
    });
    assert.equal(response.status,201);
    const override=await db.prepare("SELECT history_limit FROM wallets WHERE address=?").bind('G'+'B'.repeat(55)).first();
    assert.equal(Number(override.history_limit),9);

    response=await api(memberToken,'/api/center/notification-settings');
    assert.equal(response.status,200);
    let payload=await response.json();
    assert.equal(Number(payload.batch_minutes),12);

    response=await api(ownerToken,'/api/center/admin/settings','PATCH',{
      settings:{notification_batch_minutes_default:18}
    });
    assert.equal(response.status,200);
    const canonical=await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key='notification_batch_minutes_default'").first();
    assert.equal(canonical.setting_value,'18');
    const legacy=await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key='notification_digest_minutes'").first();
    assert.equal(legacy.setting_value,'45');
    const audit=await db.prepare("SELECT COUNT(*) AS total FROM pi_auth_audit_log WHERE action='settings.update'").first();
    assert.equal(Number(audit.total),1);

    response=await api(memberToken,'/api/center/notification-settings');
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(Number(payload.batch_minutes),18);

    response=await api(ownerToken,'/api/center/admin/settings','PATCH',{settings:{default_history_limit:100001}});
    assert.equal(response.status,400);

    for(const value of [0,61]){
      response=await api(ownerToken,'/api/center/admin/settings','PATCH',{
        settings:{notification_batch_minutes_default:value}
      });
      assert.equal(response.status,400);
    }
  }finally{
    await mf.dispose();
  }
});
