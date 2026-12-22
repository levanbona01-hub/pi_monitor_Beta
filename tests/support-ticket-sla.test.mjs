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
  'migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql','migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql'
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
async function fixture(){
  const mf=new Miniflare({modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),d1Databases:{DB:'support-ticket-sla-runtime'},bindings:{PI_AUTH_ENABLED:'true'},compatibilityDate:'2026-12-12'});
  const db=await mf.getD1Database('DB');
  for(const path of migrations){
    const sql=(await readFile(new URL('../'+path,import.meta.url),'utf8')).replace(/^[ \t]*--.*$/gm,'').trim();
    for(const statement of splitSqlStatements(sql))await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-1','owner','owner','active'),('member-1','member','member','active'),('member-2','member-two','member','active')").run();
  async function token(uid){
    const value='sla-token-'+uid,hash=createHash('sha256').update(value).digest('hex');
    await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?,'2099-01-01T00:00:00.000Z')").bind(hash,uid).run();
    return value;
  }
  const owner=await token('owner-1'),member=await token('member-1'),member2=await token('member-2');
  const api=(path,who='owner',options={})=>mf.dispatchFetch('https://pi-monitor-sla.local'+path,{...options,headers:{Authorization:'Bearer '+(who==='owner'?owner:who==='member2'?member2:member),...(options.headers||{})}});
  return {mf,db,api};
}

test('Owner manages SLA policies, tickets receive deadlines, waiting-member pauses and resumes SLA',async()=>{
  const {mf,db,api}=await fixture();
  try{
    const denied=await api('/api/center/admin/ticket-sla-policies','member');
    assert.equal(denied.status,403);
    const createdPolicy=await api('/api/center/admin/ticket-sla-policies','owner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      category:'technical',priority:'normal',first_response_target_minutes:60,resolution_target_minutes:1440,pause_on_waiting_member:true,is_active:true
    })});
    assert.equal(createdPolicy.status,201);
    const policyBody=await createdPolicy.json();
    assert.equal(policyBody.policy.category,'technical');
    assert.equal(Number(policyBody.policy.pause_on_waiting_member),1);
    const invalid=await api('/api/center/admin/ticket-sla-policies','owner',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      category:'technical',priority:'high',first_response_target_minutes:0,resolution_target_minutes:30,pause_on_waiting_member:true,is_active:true
    })});
    assert.equal(invalid.status,400);

    const ticketResponse=await api('/api/center/tickets','member',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'sla-create-001'},body:JSON.stringify({
      title:'Wallet sync issue',category:'technical',body:'Wallet history is not refreshing.'
    })});
    assert.equal(ticketResponse.status,201);
    const ticket=(await ticketResponse.json()).ticket;
    assert.ok(ticket.sla_policy_id);
    assert.ok(ticket.first_response_due_at);
    assert.ok(ticket.resolution_due_at);
    assert.equal(ticket.sla_state,'on_track');
    const original=await db.prepare('SELECT first_response_due_at,resolution_due_at FROM pi_support_tickets WHERE id=?').bind(ticket.id).first();

    const pause=await api('/api/center/tickets/'+ticket.id,'owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'waiting_member'})});
    assert.equal(pause.status,200);
    let row=await db.prepare('SELECT sla_paused_at FROM pi_support_tickets WHERE id=?').bind(ticket.id).first();
    assert.ok(row.sla_paused_at);
    await db.prepare("UPDATE pi_support_tickets SET sla_paused_at=datetime(CURRENT_TIMESTAMP,'-20 minutes') WHERE id=?").bind(ticket.id).run();
    const policyUpdate=await api('/api/center/admin/ticket-sla-policies/'+policyBody.policy.id,'owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({category:'technical',priority:'normal',first_response_target_minutes:60,resolution_target_minutes:1440,pause_on_waiting_member:false,is_active:true})});
    assert.equal(policyUpdate.status,200);

    const resume=await api('/api/center/tickets/'+ticket.id,'owner',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'waiting_staff'})});
    assert.equal(resume.status,200);
    row=await db.prepare('SELECT first_response_due_at,resolution_due_at,sla_paused_at FROM pi_support_tickets WHERE id=?').bind(ticket.id).first();
    assert.equal(row.sla_paused_at,null);
    const delta=await db.prepare("SELECT (julianday(?) - julianday(?))*1440 AS minutes").bind(row.resolution_due_at,original.resolution_due_at).first();
    assert.ok(Number(delta.minutes)>=19, 'resume must extend the deadline by the paused interval');

    await db.prepare("UPDATE pi_support_tickets SET resolution_due_at=datetime(CURRENT_TIMESTAMP,'-1 minute') WHERE id=?").bind(ticket.id).run();
    const list=await api('/api/center/tickets','member');
    assert.equal(list.status,200);
    const listed=(await list.json()).tickets.find(item=>Number(item.id)===Number(ticket.id));
    assert.equal(listed.sla_state,'breached');
    const persisted=await db.prepare('SELECT sla_breached_at FROM pi_support_tickets WHERE id=?').bind(ticket.id).first();
    assert.ok(persisted.sla_breached_at);

    const disabled=await api('/api/center/admin/ticket-sla-policies/'+policyBody.policy.id,'owner',{method:'DELETE'});
    assert.equal(disabled.status,200);
    const policies=(await (await api('/api/center/admin/ticket-sla-policies')).json()).policies;
    assert.equal(Number(policies.find(p=>Number(p.id)===Number(policyBody.policy.id)).is_active),0);
  }finally{await mf.dispose()}
});

test('Public ticket detail exposes SLA state only within the existing ticket authorization scope',async()=>{
  const {mf,api}=await fixture();
  try{
    const created=await api('/api/center/tickets','member',{method:'POST',headers:{'Content-Type':'application/json','Idempotency-Key':'scope-check-001'},body:JSON.stringify({title:'Private account ticket',category:'other',body:'Only the requester can view this ticket.'})});
    assert.equal(created.status,201);
    const ticket=(await created.json()).ticket;
    const foreign=await api('/api/center/tickets/'+ticket.id,'member2');
    assert.equal(foreign.status,403);
    const missing=await api('/api/center/tickets/999','member');
    assert.equal(missing.status,404);
    const policies=await api('/api/center/admin/ticket-sla-policies','member');
    assert.equal(policies.status,403);
  }finally{await mf.dispose()}
});
