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
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql','migrations/0012_support_ticket_message_idempotency.sql'
];
async function fixture(){
  const mf=new Miniflare({
    modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-support-tickets'},bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
    // Split only where the next statement starts; keep semicolons inside CREATE TRIGGER ... BEGIN ... END intact.
    const statements=sql.split(/;\s*(?=(?:CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|PRAGMA|WITH|SELECT)\b)/i)
      .map(statement=>statement.trim().replace(/;\s*$/,'')).filter(Boolean);
    for(const statement of statements)await db.prepare(statement).run();
  }
  return {mf,db};
}
const tokenFor=uid=>'ticket-session-'+uid;
async function addSession(db,uid){
  const token=tokenFor(uid);
  await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?, '2099-01-01T00:00:00.000Z')")
    .bind(createHash('sha256').update(token).digest('hex'),uid).run();
  return token;
}
async function grant(db,uid,permission,scope,scopeId){
  await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,reason) VALUES(?,?,'allow',?,?,'support ticket test')")
    .bind(uid,permission,scope,scopeId).run();
}
test('Support Ticket Center enforces member ownership, staff scopes, internal notes and lifecycle',async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare(`INSERT INTO pi_auth_members(uid,username,role,status) VALUES
      ('owner-t','owner-t','owner','active'),('admin-t','admin-t','admin','active'),
      ('staff-t','staff-t','staff','active'),('staff-team','staff-team','staff','active'),
      ('member-t','member-t','member','active'),('member-other','member-other','member','active')`).run();
    await db.prepare("INSERT INTO pi_auth_staff_teams(team_code,team_name,created_by_uid) VALUES('SUPPORT-A','Support A','admin-t')").run();
    await db.prepare("INSERT INTO pi_auth_staff_team_members(team_id,uid,added_by_uid) VALUES(1,'staff-team','admin-t')").run();
    await db.prepare("INSERT INTO pi_auth_staff_member_assignments(staff_uid,member_uid,assigned_by_uid) VALUES('staff-t','member-t','admin-t')").run();
    for(const permission of ['tickets.view','tickets.manage'])await grant(db,'staff-t',permission,'member','member-t');
    await grant(db,'staff-team','tickets.view','team','1');
    for(const permission of ['tickets.view','tickets.manage'])await grant(db,'admin-t',permission,'global','*');
    const tokens={};
    for(const uid of ['admin-t','staff-t','staff-team','member-t','member-other'])tokens[uid]=await addSession(db,uid);
    async function api(uid,path,method='GET',body,headers={}){
      return mf.dispatchFetch('https://pi-monitor-test.local'+path,{
        method,headers:{Authorization:'Bearer '+tokens[uid],...(body?{'Content-Type':'application/json'}:{}),...headers},
        body:body?JSON.stringify(body):undefined
      });
    }
    let response=await api('member-t','/api/center/tickets','POST',{title:'Wallet sync issue',category:'wallet',body:'My wallet history is not updating.'},{'Idempotency-Key':'ticket-create-001'});
    assert.equal(response.status,201);
    let payload=await response.json();
    const ticket1=payload.ticket;
    assert.match(ticket1.ticket_number,/^PM-\d{6}-\d{6}$/);
    assert.equal(ticket1.status,'open');
    assert.equal(ticket1.messages.length,1);
    response=await api('member-t','/api/center/tickets','POST',{title:'Wallet sync issue',category:'wallet',body:'My wallet history is not updating.'},{'Idempotency-Key':'ticket-create-001'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.duplicate,true);
    assert.equal(payload.ticket.id,ticket1.id);

    response=await api('member-other','/api/center/tickets','POST',{title:'Other member issue',category:'account',body:'I cannot sign in.'},{'Idempotency-Key':'ticket-create-002'});
    assert.equal(response.status,201);
    const ticket2=(await response.json()).ticket;
    response=await api('member-t','/api/center/tickets/'+ticket2.id);
    assert.equal(response.status,403);

    response=await api('staff-t','/api/center/tickets/'+ticket1.id);
    assert.equal(response.status,200);
    response=await api('staff-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'Internal diagnostic note',internal_note:true});
    assert.equal(response.status,200);
    response=await api('member-t','/api/center/tickets/'+ticket1.id);
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.messages.some(m=>m.body==='Internal diagnostic note'),false);
    assert.equal(payload.ticket.events.length,0);

    response=await api('staff-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'We are investigating your wallet sync.'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'waiting_member');
    assert.ok(payload.ticket.first_response_at);
    response=await api('member-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'Thank you, I will check again.'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'waiting_staff');

    response=await api('admin-t','/api/center/tickets/'+ticket1.id,'PATCH',{status:'resolved',priority:'urgent',assigned_staff_uid:'staff-t'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'resolved');
    assert.equal(payload.ticket.priority,'urgent');
    assert.ok(payload.ticket.resolved_at);

    response=await api('member-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'It is working now, thanks.'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'open');
    assert.equal(payload.ticket.resolved_at,null);

    response=await api('admin-t','/api/center/tickets/'+ticket2.id,'PATCH',{status:'assigned',assigned_team_id:1});
    assert.equal(response.status,200);
    response=await api('admin-t','/api/center/tickets/'+ticket2.id+'/messages','POST',{body:'Private triage note',internal_note:true});
    assert.equal(response.status,200);
    response=await api('staff-team','/api/center/tickets/'+ticket2.id);
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.can_manage,false);
    assert.equal(payload.ticket.messages.some(m=>m.body==='Private triage note'),false);
    response=await api('staff-team','/api/center/tickets/'+ticket2.id+'/messages','POST',{body:'I can see but cannot manage.'});
    assert.equal(response.status,403);
    response=await api('staff-team','/api/center/tickets/'+ticket2.id,'PATCH',{status:'in_progress'});
    assert.equal(response.status,403);

    response=await api('staff-t','/api/center/tickets/'+ticket1.id,'PATCH',{assigned_staff_uid:'staff-team'});
    assert.equal(response.status,403);
    response=await api('admin-t','/api/center/tickets/'+ticket1.id,'PATCH',{status:'closed'});
    assert.equal(response.status,200);
    response=await api('member-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'One more reply'});
    assert.equal(response.status,409);

    response=await api('staff-t','/api/center/tickets');
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).tickets.map(t=>t.id),[ticket1.id]);
    response=await api('staff-team','/api/center/tickets');
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).tickets.map(t=>t.id),[ticket2.id]);
    response=await api('admin-t','/api/center/tickets');
    assert.equal(response.status,200);
    assert.equal((await response.json()).total,2);

    await assert.rejects(db.prepare("UPDATE pi_support_ticket_messages SET body='tampered' WHERE ticket_id=?").bind(ticket1.id).run(),/append-only/);
    await assert.rejects(db.prepare("DELETE FROM pi_support_ticket_events WHERE ticket_id=?").bind(ticket1.id).run(),/append-only/);
    const audit=await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE target_type='support_ticket'").first();
    assert.ok(Number(audit.n)>=8);
  }finally{await mf.dispose()}
});
