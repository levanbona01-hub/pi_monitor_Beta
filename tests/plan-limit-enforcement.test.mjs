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
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql',
  'migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql',
  'migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql',
  'migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql'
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
async function fixture({planCode='BASIC',walletLimit=3,historyLimit=3,walletCount=3,historyRows=0}={}){
  const mf=new Miniflare({modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),d1Databases:{DB:'member-plan-limit-enforcement'},bindings:{PI_AUTH_ENABLED:'true'},compatibilityDate:'2026-12-12'});
  const db=await mf.getD1Database('DB');
  for(const path of migrations){
    const sql=(await readFile(new URL('../'+path,import.meta.url),'utf8')).replace(/^[ \t]*--.*$/gm,'').trim();
    for(const statement of splitSqlStatements(sql))await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO plans(plan_code,plan_name,wallet_limit,history_limit,is_active,is_public) VALUES('FREE','Free',2,2,1,1),('BASIC','Basic',?,?,1,1)").bind(walletLimit,historyLimit).run();
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status,plan_code) VALUES('member-1','member','member','active',?),('owner-1','owner','owner','active','FREE')").bind(planCode).run();
  const tokens={owner:'owner-plan-token',member:'member-plan-token'};
  for(const [role,uid] of [['owner','owner-1'],['member','member-1']]){
    const hash=createHash('sha256').update(tokens[role]).digest('hex');
    await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?,'2099-01-01T00:00:00.000Z')").bind(hash,uid).run();
  }
  const ids=[];
  for(let i=0;i<walletCount;i++){
    const address='G'+String.fromCharCode(65+i).repeat(55);
    await db.prepare('INSERT INTO wallets(wallet_name,address) VALUES(?,?)').bind('Wallet '+(i+1),address).run();
    const row=await db.prepare('SELECT id FROM wallets WHERE address=?').bind(address).first();
    ids.push(Number(row.id));
    await db.prepare('INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES(?,?)').bind('member-1',row.id).run();
  }
  for(let i=0;i<historyRows;i++){
    const time=new Date(Date.UTC(2026,0,1,0,i)).toISOString();
    await db.prepare('INSERT INTO wallet_history(wallet_id,time_utc,effect_id,asset_amount) VALUES(?,?,?,?)').bind(ids[0],time,'effect-'+i,i+1).run();
  }
  const api=(path,role='owner',options={})=>mf.dispatchFetch('https://plan-limit.local'+path,{...options,headers:{Authorization:'Bearer '+tokens[role],...(options.headers||{})}});
  return {mf,db,api,ids};
}

test('Member Wallet assignments cannot exceed plan wallet_limit',async()=>{
  const {mf,db,api,ids}=await fixture({walletLimit:2,walletCount:2});
  try{
    const get=await api('/api/center/admin/members/member-1/wallets');
    assert.equal(get.status,200);
    const data=await get.json();
    assert.equal(data.plan_limits.wallet_limit,2);
    assert.equal(data.assigned_wallet_count,2);
    const extra=await db.prepare('INSERT INTO wallets(wallet_name,address) VALUES(?,?)').bind('Wallet 3','G'+'Z'.repeat(55)).run();
    const wallet=await db.prepare("SELECT id FROM wallets WHERE address=?").bind('G'+'Z'.repeat(55)).first();
    const rejected=await api('/api/center/admin/members/member-1/wallets','owner',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet_ids:[...ids,Number(wallet.id)]})});
    assert.equal(rejected.status,409);
    await assert.rejects(db.prepare('INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES(?,?)').bind('member-1',Number(wallet.id)).run(),/MEMBER_WALLET_LIMIT_EXCEEDED/);
    const links=await db.prepare('SELECT COUNT(*) AS n FROM pi_member_wallet_access WHERE uid=?').bind('member-1').first();
    assert.equal(Number(links.n),2);
  }finally{await mf.dispose()}
});

test('Plan downgrade and plan-limit reduction are blocked until excess Wallet access is removed',async()=>{
  const {mf,db,api,ids}=await fixture({planCode:'BASIC',walletLimit:3,walletCount:3});
  try{
    const downgrade=await api('/api/center/admin/members/member-1','owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan_code:'FREE'})});
    assert.equal(downgrade.status,409);
    let member=await db.prepare('SELECT plan_code FROM pi_auth_members WHERE uid=?').bind('member-1').first();
    assert.equal(member.plan_code,'BASIC');

    const plan=await db.prepare("SELECT id FROM plans WHERE plan_code='BASIC'").first();
    const reduce=await api('/api/center/admin/plans/'+plan.id,'owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet_limit:2})});
    assert.equal(reduce.status,409);
    await assert.rejects(db.prepare('UPDATE plans SET wallet_limit=2 WHERE id=?').bind(plan.id).run(),/PLAN_WALLET_LIMIT_BELOW_EXISTING_ASSIGNMENTS/);
    await assert.rejects(db.prepare("UPDATE pi_auth_members SET plan_code='FREE' WHERE uid='member-1'").run(),/MEMBER_PLAN_WALLET_LIMIT_EXCEEDED/);

    const access=await api('/api/center/admin/members/member-1/wallets','owner',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet_ids:ids.slice(0,2)})});
    assert.equal(access.status,200);
    const allowedDowngrade=await api('/api/center/admin/members/member-1','owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({plan_code:'FREE'})});
    assert.equal(allowedDowngrade.status,200);
    const allowedReduce=await api('/api/center/admin/plans/'+plan.id,'owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({wallet_limit:2})});
    assert.equal(allowedReduce.status,200);
    member=await db.prepare('SELECT plan_code FROM pi_auth_members WHERE uid=?').bind('member-1').first();
    assert.equal(member.plan_code,'FREE');
  }finally{await mf.dispose()}
});

test('Member history visibility is capped by plan history_limit without deleting stored history',async()=>{
  const {mf,db,api,ids}=await fixture({planCode:'BASIC',walletLimit:3,historyLimit:3,walletCount:1,historyRows:5});
  try{
    let response=await api('/api/center/wallets/'+ids[0]+'?limit=50','member');
    assert.equal(response.status,200);
    let body=await response.json();
    assert.equal(body.history.length,3);
    assert.equal(body.history_page.total_cap,3);
    assert.equal(body.plan_limits.history_limit,3);

    response=await api('/api/center/wallets/'+ids[0]+'?limit=2','member');
    body=await response.json();
    assert.equal(body.history.length,2);
    assert.equal(body.history_page.has_more,true);
    const cursor=body.history_page.next_cursor;
    response=await api('/api/center/wallets/'+ids[0]+'?limit=2&before_time='+encodeURIComponent(cursor.time_utc)+'&before_id='+cursor.id,'member');
    body=await response.json();
    assert.equal(body.history.length,1);
    assert.equal(body.history_page.has_more,false);

    const plan=await db.prepare("SELECT id FROM plans WHERE plan_code='BASIC'").first();
    const lowerHistory=await api('/api/center/admin/plans/'+plan.id,'owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({history_limit:2})});
    assert.equal(lowerHistory.status,200);
    response=await api('/api/center/wallets/'+ids[0],'member');
    body=await response.json();
    assert.equal(body.history.length,2);
    const stored=await db.prepare('SELECT COUNT(*) AS n FROM wallet_history WHERE wallet_id=?').bind(ids[0]).first();
    assert.equal(Number(stored.n),5);
  }finally{await mf.dispose()}
});
