import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Miniflare, createFetchMock } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import worker from '../PiMonitor_API_v2_5_0_dev.js';

const migrations=[
  'migrations/0000_wallet_core.sql','migrations/0001_pi_auth.sql','migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql','migrations/0004_wallet_sync_progress.sql','migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql','migrations/0007_telegram_delivery.sql','migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql',
  'migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql','migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql','migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql'
];

function splitSqlStatements(sql){
  const statements=[];let current='',inTrigger=false;
  for(const line of sql.split(/\r?\n/)){
    const trimmed=line.trim();
    if(!inTrigger&&/^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i.test(trimmed))inTrigger=true;
    current+=line+'\n';
    if(trimmed.endsWith(';')&&(!inTrigger||/\bEND;\s*$/i.test(trimmed))){
      const statement=current.trim().replace(/;\s*$/,'');if(statement)statements.push(statement);
      current='';inTrigger=false;
    }
  }
  if(current.trim())statements.push(current.trim());
  return statements;
}

async function fixture({planCode='FREE',automatic=false}={}){
  const fetchMock=createFetchMock();fetchMock.disableNetConnect();
  const mf=new Miniflare({
    modules:true,fetchMock,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-wallet-sync-account-control'},
    bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \t]*--.*$/gm,'').trim();
    for(const statement of splitSqlStatements(sql))await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status,plan_code) VALUES('member-1','member','member','active',?)").bind(planCode).run();
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-1','owner','owner','active')").run();
  await db.prepare("INSERT INTO plans(plan_code,plan_name,wallet_limit,history_limit,is_active,is_public) VALUES(?,'Test plan',3,400,1,1)").bind(planCode).run();
  await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('maintenance_mode','false') ON CONFLICT(setting_key) DO UPDATE SET setting_value='false'").run();
  await db.prepare("UPDATE app_settings SET setting_value=? WHERE setting_key='wallet_sync_auto_enabled'").bind(String(automatic)).run();
  const token='wallet-sync-account-token',ownerToken='wallet-sync-owner-token';
  const hash=createHash('sha256').update(token).digest('hex'),ownerHash=createHash('sha256').update(ownerToken).digest('hex');
  await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?,'2099-01-01T00:00:00.000Z'),(?,?,'2099-01-01T00:00:00.000Z')").bind(hash,'member-1',ownerHash,'owner-1').run();
  const addresses=['G'+'A'.repeat(55),'G'+'B'.repeat(55),'G'+'C'.repeat(55)];
  for(let i=0;i<addresses.length;i++){
    await db.prepare("INSERT INTO wallets(wallet_name,address,enabled) VALUES(?,?,?)").bind('Wallet '+(i+1),addresses[i],i===2?0:1).run();
    const row=await db.prepare('SELECT id FROM wallets WHERE address=?').bind(addresses[i]).first();
    await db.prepare('INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES(?,?)').bind('member-1',row.id).run();
  }
  async function apiWithToken(path,{method='GET',body,authToken=token}={}){
    return mf.dispatchFetch('https://pi-monitor-wallet-sync.local'+path,{
      method,headers:{Authorization:'Bearer '+authToken,...(body===undefined?{}:{'Content-Type':'application/json'})},
      body:body===undefined?undefined:JSON.stringify(body)
    });
  }
  async function api(path,options={}){return apiWithToken(path,options)}
  async function ownerApi(path,options={}){return apiWithToken(path,{...options,authToken:ownerToken})}
  return {mf,db,api,ownerApi};
}

test('Account Sync queues all enabled Wallets once and rejects per-Wallet sync',async()=>{
  const {mf,db,api}=await fixture();
  try{
    const maintenance=await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key='maintenance_mode'").first();
    assert.equal(maintenance?.setting_value,'false');
    const status=await api('/api/center/wallet-sync/status');
    const statusBody=await status.clone().json();
    assert.equal(status.status,200,JSON.stringify(statusBody));
    const initial=await status.json();
    assert.equal(initial.plan_code,'FREE');
    assert.equal(initial.cooldown_seconds,60);
    assert.equal(initial.can_sync,true);
    assert.equal(initial.enabled_wallet_count,2);

    const jobsBefore=await db.prepare('SELECT COUNT(*) AS n FROM wallet_sync_jobs').first();
    const refresh=await api('/api/center/wallets');
    assert.equal(refresh.status,200);
    const jobsAfter=await db.prepare('SELECT COUNT(*) AS n FROM wallet_sync_jobs').first();
    const cooldownBefore=await db.prepare("SELECT last_manual_sync_at FROM wallet_sync_account_state WHERE uid='member-1'").first();
    assert.equal(jobsAfter.n,jobsBefore.n);
    assert.equal(cooldownBefore,null);

    const response=await api('/api/center/wallet-sync',{method:'POST'});
    assert.equal(response.status,202);
    const payload=await response.json();
    assert.equal(payload.wallet_count,2);
    assert.equal(payload.queued_wallet_count,2);
    const items=await db.prepare("SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE job_id=? AND status='queued'").bind(payload.job_id).first();
    assert.equal(items.n,2);
    const second=await api('/api/center/wallet-sync',{method:'POST'});
    assert.equal(second.status,409);

    const wallet=await db.prepare('SELECT id FROM wallets WHERE enabled=1 ORDER BY id LIMIT 1').first();
    const individual=await api('/api/center/wallets/'+wallet.id+'/sync',{method:'POST'});
    assert.equal(individual.status,410);
  }finally{await mf.dispose()}
});

test('Global automatic mode blocks Free Sync and permits active paid plans with their own cooldown',async()=>{
  const free=await fixture({automatic:true});
  try{
    const status=await free.api('/api/center/wallet-sync/status');
    const payload=await status.json();
    assert.equal(payload.automatic_sync_enabled,true);
    assert.equal(payload.can_sync,false);
    const denied=await free.api('/api/center/wallet-sync',{method:'POST'});
    assert.equal(denied.status,403);
  }finally{await free.mf.dispose()}

  const paid=await fixture({planCode:'BASIC',automatic:true});
  try{
    const status=await paid.api('/api/center/wallet-sync/status');
    const payload=await status.json();
    assert.equal(payload.plan_code,'BASIC');
    assert.equal(payload.can_sync,true);
    assert.equal(payload.cooldown_seconds,30);

    await paid.db.prepare("INSERT INTO wallet_sync_account_state(uid,last_manual_sync_at) VALUES('member-1',CURRENT_TIMESTAMP)").run();
    const globalJob=await paid.db.prepare("INSERT INTO wallet_sync_jobs(uid,job_type,idempotency_key,status,wallet_count) VALUES(NULL,'global_automatic','test-global-job','queued',2) RETURNING id").first();
    await paid.db.prepare("INSERT INTO wallet_sync_job_items(job_id,wallet_id) SELECT ?,id FROM wallets WHERE enabled=1").bind(globalJob.id).run();
    const limited=await paid.api('/api/center/wallet-sync',{method:'POST'});
    assert.equal(limited.status,429);
    const retained=await paid.db.prepare("SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE job_id=? AND status='queued'").bind(globalJob.id).first();
    assert.equal(retained.n,2);
    await paid.db.prepare("UPDATE wallet_sync_account_state SET last_manual_sync_at=datetime('now','-31 seconds') WHERE uid='member-1'").run();
    const accepted=await paid.api('/api/center/wallet-sync',{method:'POST'});
    assert.equal(accepted.status,202);
    const items=await paid.db.prepare("SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE job_id=(SELECT id FROM wallet_sync_jobs WHERE uid='member-1' AND job_type='manual_account' ORDER BY id DESC LIMIT 1) AND status='queued'").first();
    assert.equal(items.n,2);
    const superseded=await paid.db.prepare("SELECT status,completed_count FROM wallet_sync_jobs WHERE id=?").bind(globalJob.id).first();
    assert.equal(superseded.status,'success');
    assert.equal(superseded.completed_count,2);
  }finally{await paid.mf.dispose()}
});

test('Concurrent account Sync requests cannot bypass the per-account cooldown',async()=>{
  const {mf,db,api}=await fixture();
  try{
    const responses=await Promise.all([
      api('/api/center/wallet-sync',{method:'POST'}),
      api('/api/center/wallet-sync',{method:'POST'})
    ]);
    const statuses=responses.map(x=>x.status);
    assert.equal(statuses.filter(x=>x===202).length,1);
    assert.equal(statuses.filter(x=>x===409||x===429).length,1);
    const jobs=await db.prepare("SELECT COUNT(*) AS n FROM wallet_sync_jobs WHERE uid='member-1' AND job_type='manual_account'").first();
    assert.equal(jobs.n,1);
  }finally{await mf.dispose()}
});

test('Member Center inline JavaScript remains syntactically valid',async()=>{
  const html=await readFile(new URL('../Nexus_Monitor_Centers_v1.html',import.meta.url),'utf8');
  const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)];
  assert.ok(scripts.length>0,'expected an inline application script');
  const applicationScript=scripts.at(-1)[1];
  assert.ok(applicationScript.includes('data-wallet-refresh'));
  assert.ok(applicationScript.includes('data-account-sync'));
  assert.ok(!applicationScript.includes('setInterval('),'Member Center must not poll Wallet state in the browser');
  assert.doesNotThrow(()=>new Script(applicationScript));
});

test('Owner can customize per-plan cooldowns and assign an active plan to a Member',async()=>{
  const {mf,db,api,ownerApi}=await fixture();
  try{
    await db.prepare("INSERT INTO plans(plan_code,plan_name,wallet_limit,history_limit,is_active,is_public) VALUES('BASIC','Basic',3,400,1,1),('VIP','VIP',3,400,1,1)").run();
    const saved=await ownerApi('/api/center/admin/settings',{method:'PATCH',body:{settings:{
      wallet_sync_auto_enabled:true,
      wallet_sync_global_interval_minutes:10,
      wallet_sync_cooldown_free_seconds:75,
      wallet_sync_cooldown_basic_seconds:25,
      wallet_sync_cooldown_premium_seconds:12,
      wallet_sync_cooldown_vip_seconds:8
    }}});
    assert.equal(saved.status,200);
    const settings=await ownerApi('/api/center/admin/settings');
    const data=await settings.json();
    const cooldowns=Object.fromEntries((data.wallet_sync_plan_settings||[]).map(x=>[x.plan_code,Number(x.cooldown_seconds)]));
    assert.equal(cooldowns.FREE,75);
    assert.equal(cooldowns.BASIC,25);
    assert.equal(cooldowns.PREMIUM,12);
    assert.equal(cooldowns.VIP,8);

    const assigned=await ownerApi('/api/center/admin/members/member-1',{method:'PATCH',body:{plan_code:'BASIC'}});
    assert.equal(assigned.status,200);
    const status=await api('/api/center/wallet-sync/status');
    const memberStatus=await status.json();
    assert.equal(memberStatus.plan_code,'BASIC');
    assert.equal(memberStatus.cooldown_seconds,25);
    assert.equal(memberStatus.automatic_sync_enabled,true);
    assert.equal(memberStatus.can_sync,true);
    await db.prepare("UPDATE plans SET is_active=0 WHERE plan_code='BASIC'").run();
    const retainedPlan=await (await api('/api/center/wallet-sync/status')).json();
    assert.equal(retainedPlan.plan_code,'BASIC'); // Deactivation stops new assignments, not existing Member entitlements.
    assert.equal(retainedPlan.plan_limits.wallet_limit,3);
  }finally{await mf.dispose()}
});

test('The scheduled Wallet Sync feature flag pauses global automatic jobs without deleting queued work',async()=>{
  const {mf,db}=await fixture({automatic:true});
  try{
    const globalJob=await db.prepare("INSERT INTO wallet_sync_jobs(uid,job_type,idempotency_key,status,wallet_count) VALUES(NULL,'global_automatic','feature-flag-paused-job','queued',2) RETURNING id").first();
    await db.prepare("INSERT INTO wallet_sync_job_items(job_id,wallet_id) SELECT ?,id FROM wallets WHERE enabled=1").bind(globalJob.id).run();
    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('feature_flag_scheduled_wallet_sync','false') ON CONFLICT(setting_key) DO UPDATE SET setting_value='false'").run();
    const waits=[];
    worker.scheduled({scheduledTime:Date.now(),cron:'* * * * *'},{DB:db},{waitUntil(p){waits.push(p)}});
    await Promise.all(waits);
    const job=await db.prepare("SELECT status,completed_count FROM wallet_sync_jobs WHERE id=?").bind(globalJob.id).first();
    assert.equal(job.status,'queued');
    assert.equal(job.completed_count,0);
    const items=await db.prepare("SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE job_id=? AND status='queued'").bind(globalJob.id).first();
    assert.equal(items.n,2);
  }finally{await mf.dispose()}
});

test('Turning global automatic Sync off skips queued global Wallets but leaves manual jobs intact',async()=>{
  const {mf,db}=await fixture();
  try{
    const globalJob=await db.prepare("INSERT INTO wallet_sync_jobs(uid,job_type,idempotency_key,status,wallet_count) VALUES(NULL,'global_automatic','queued-global-off-test','queued',2) RETURNING id").first();
    await db.prepare("INSERT INTO wallet_sync_job_items(job_id,wallet_id) SELECT ?,id FROM wallets WHERE enabled=1").bind(globalJob.id).run();
    await db.prepare("UPDATE wallets SET enabled=0").run();
    const waits=[];
    worker.scheduled({scheduledTime:Date.now(),cron:'* * * * *'},{DB:db},{waitUntil(p){waits.push(p)}});
    await Promise.all(waits);
    const job=await db.prepare("SELECT status,completed_count FROM wallet_sync_jobs WHERE id=?").bind(globalJob.id).first();
    assert.equal(job.status,'success');
    assert.equal(job.completed_count,2);
    const items=await db.prepare("SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE job_id=? AND status='skipped'").bind(globalJob.id).first();
    assert.equal(items.n,2);
  }finally{await mf.dispose()}
});
