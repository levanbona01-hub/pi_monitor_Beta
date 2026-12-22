import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const migrations=[
  'migrations/0000_wallet_core.sql',
  'migrations/0001_pi_auth.sql',
  'migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql',
  'migrations/0004_wallet_sync_progress.sql',
  'migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql',
  'migrations/0007_telegram_delivery.sql','migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql',
  'migrations/0011_support_tickets.sql','migrations/0012_support_ticket_message_idempotency.sql',
  'migrations/0013_support_ticket_sla.sql','migrations/0014_wallet_sync_account_control.sql',
  'migrations/0015_support_ticket_sla_pause_resume.sql','migrations/0016_pi_auth_login_rate_limit.sql',
  'migrations/0017_enforce_member_plan_wallet_limits.sql'
];
function splitSqlStatements(sql){
  const statements=[];let current='',inTrigger=false;
  for(const line of sql.split(/\\r?\\n/)){
    const trimmed=line.trim();
    if(!inTrigger&&/^CREATE\\s+(?:TEMP(?:ORARY)?\\s+)?TRIGGER\\b/i.test(trimmed))inTrigger=true;
    current+=line+'\\n';
    if(trimmed.endsWith(';')&&(!inTrigger||/\\bEND;\\s*$/i.test(trimmed))){
      const statement=current.trim().replace(/;\\s*$/,'');if(statement)statements.push(statement);
      current='';inTrigger=false;
    }
  }
  if(current.trim())statements.push(current.trim());
  return statements;
}

test('Legacy ADMIN_KEY settings, plan and wallet mutations roll back when their audit insert fails',async()=>{
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'legacy-admin-audit-atomic'},
    bindings:{ADMIN_KEY:'legacy-audit-test-key',PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  try{
    const db=await mf.getD1Database('DB');
    for(const migration of migrations){
      const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^\s*--.*$/gm,'').trim();
      for(const statement of splitSqlStatements(sql))await db.prepare(statement).run();
    }
    async function api(path,method,body){
      return mf.dispatchFetch('https://pi-monitor-test.local'+path,{
        method,
        headers:{Authorization:'Bearer legacy-audit-test-key',...(body===undefined?{}:{'Content-Type':'application/json'})},
        body:body===undefined?undefined:JSON.stringify(body)
      });
    }
    async function failAudit(action){
      const trigger='fail_audit_'+action.replace(/[^a-z0-9]/gi,'_');
      await db.prepare(`CREATE TRIGGER ${trigger} BEFORE INSERT ON pi_auth_audit_log
        WHEN NEW.action='${action}' BEGIN SELECT RAISE(ABORT,'injected audit failure'); END`).run();
      return trigger;
    }
    async function dropTrigger(name){await db.prepare(`DROP TRIGGER ${name}`).run()}

    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('default_history_limit','400')").run();
    let trigger=await failAudit('settings.update');
    let response=await api('/api/admin/settings','PATCH',{settings:{default_history_limit:777}});
    assert.equal(response.status,500);
    assert.equal((await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key='default_history_limit'").first()).setting_value,'400');
    await dropTrigger(trigger);

    trigger=await failAudit('plan.create');
    response=await api('/api/admin/plans','POST',{plan_code:'ATOMIC-PLAN',plan_name:'Atomic Plan'});
    assert.equal(response.status,500);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS total FROM plans WHERE plan_code='ATOMIC-PLAN'").first()).total),0);
    await dropTrigger(trigger);

    await db.prepare("INSERT INTO plans(plan_code,plan_name) VALUES('BASE-PLAN','Original Plan')").run();
    trigger=await failAudit('plan.update');
    response=await api('/api/admin/plans/1','PATCH',{plan_name:'Changed Plan'});
    assert.equal(response.status,500);
    assert.equal((await db.prepare("SELECT plan_name FROM plans WHERE id=1").first()).plan_name,'Original Plan');
    await dropTrigger(trigger);

    trigger=await failAudit('wallet.create');
    response=await api('/api/wallets','POST',{wallet_name:'Atomic Wallet',address:'G'+'A'.repeat(55),history_mode:'all',history_limit:400});
    assert.equal(response.status,500);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS total FROM wallets WHERE address=?").bind('G'+'A'.repeat(55)).first()).total),0);
    assert.equal(Number((await db.prepare('SELECT COUNT(*) AS total FROM wallet_sync_state').first()).total),0);
    await dropTrigger(trigger);

    await db.prepare("INSERT INTO wallets(wallet_name,address,history_mode,history_limit,enabled) VALUES('Original Wallet',?,'all',400,1)").bind('G'+'B'.repeat(55)).run();
    await db.prepare("INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status) VALUES(1,'all',400,'success')").run();
    const createdAddress='G'+'C'.repeat(55);
    response=await api('/api/wallets','POST',{wallet_name:'Snapshot Wallet',address:createdAddress,history_mode:'all',history_limit:400});
    assert.equal(response.status,201);
    const createAudit=await db.prepare("SELECT after_json FROM pi_auth_audit_log WHERE action='wallet.create' ORDER BY id DESC LIMIT 1").first();
    assert.equal(JSON.parse(createAudit.after_json).address,createdAddress,'wallet.create audit snapshot must include the immutable address');
    trigger=await failAudit('wallet.update');
    response=await api('/api/wallets/1','PATCH',{wallet_name:'Changed Wallet',history_mode:'partial',history_limit:100,enabled:false});
    assert.equal(response.status,500);
    const wallet=await db.prepare('SELECT wallet_name,history_mode,history_limit,enabled FROM wallets WHERE id=1').first();
    assert.deepEqual(wallet,{wallet_name:'Original Wallet',history_mode:'all',history_limit:400,enabled:1});
    const sync=await db.prepare('SELECT history_mode,history_limit FROM wallet_sync_state WHERE wallet_id=1').first();
    assert.deepEqual(sync,{history_mode:'all',history_limit:400});
    await dropTrigger(trigger);

    response=await api('/api/admin/settings','PATCH',{settings:{default_history_limit:500}});
    assert.equal(response.status,200);
    let audit=await db.prepare("SELECT before_json,after_json FROM pi_auth_audit_log WHERE action='settings.update' ORDER BY id DESC LIMIT 1").first();
    assert.equal(JSON.parse(audit.before_json).default_history_limit,'400');
    assert.equal(JSON.parse(audit.after_json).default_history_limit,'500');

    response=await api('/api/admin/plans/1','PATCH',{plan_name:'Updated Plan'});
    assert.equal(response.status,200);
    audit=await db.prepare("SELECT before_json,after_json FROM pi_auth_audit_log WHERE action='plan.update' ORDER BY id DESC LIMIT 1").first();
    assert.equal(JSON.parse(audit.before_json).plan_name,'Original Plan');
    assert.equal(JSON.parse(audit.after_json).plan_name,'Updated Plan');

    response=await api('/api/wallets/1','PATCH',{wallet_name:'Updated Wallet',history_mode:'partial',history_limit:100,enabled:false});
    assert.equal(response.status,200);
    audit=await db.prepare("SELECT before_json,after_json FROM pi_auth_audit_log WHERE action='wallet.update' ORDER BY id DESC LIMIT 1").first();
    assert.equal(JSON.parse(audit.before_json).wallet_name,'Original Wallet');
    assert.equal(JSON.parse(audit.after_json).wallet_name,'Updated Wallet');
  }finally{await mf.dispose()}
});
