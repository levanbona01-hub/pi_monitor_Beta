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
    modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-support-tickets'},bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
    for(const statement of splitSqlStatements(sql)) await db.prepare(statement).run();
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
test('Support Ticket Center enforces member ownership, staff scopes, internal notes and lifecycle',{timeout:120000},async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare(`INSERT INTO pi_auth_members(uid,username,role,status) VALUES
      ('owner-t','owner-t','owner','active'),('admin-t','admin-t','admin','active'),
      ('staff-t','staff-t','staff','active'),('staff-team','staff-team','staff','active'),
      ('staff-manage-only','staff-manage-only','staff','active'),
      ('member-t','member-t','member','active'),('member-other','member-other','member','active')`).run();
    const teamInsert=await db.prepare("INSERT INTO pi_auth_staff_teams(team_code,team_name,created_by_uid) VALUES('SUPPORT-A','Support A','admin-t')").run();
    const teamId=Number(teamInsert.meta.last_row_id);
    await db.prepare("INSERT INTO pi_auth_staff_team_members(team_id,uid,added_by_uid) VALUES(?,'staff-team','admin-t')").bind(teamId).run();
    await db.prepare("INSERT INTO pi_auth_staff_member_assignments(staff_uid,member_uid,assigned_by_uid) VALUES('staff-t','member-t','admin-t')").run();
    for(const permission of ['tickets.view','tickets.manage'])await grant(db,'staff-t',permission,'member','member-t');
    
    for(const permission of ['tickets.view','tickets.manage'])await grant(db,'admin-t',permission,'global','*');
    const tokens={};
    for(const uid of ['owner-t','admin-t','staff-t','staff-team','staff-manage-only','member-t','member-other'])tokens[uid]=await addSession(db,uid);
    async function api(uid,path,method='GET',body,headers={}){
      return mf.dispatchFetch('https://pi-monitor-test.local'+path,{
        method,headers:{Authorization:'Bearer '+tokens[uid],...(body?{'Content-Type':'application/json'}:{}),...headers},
        body:body?JSON.stringify(body):undefined
      });
    }
    let response=await api('owner-t','/api/center/admin/permission-grants');
    assert.equal(response.status,200);
    let payload=await response.json();
    const ticketPermissionCodes=(payload.permissions||[]).filter(p=>p.resource==='tickets').map(p=>p.permission_code).sort();
    assert.deepEqual(ticketPermissionCodes,['tickets.manage','tickets.view'],'Owner permission catalog must expose ticket permissions');
    response=await api('owner-t','/api/center/admin/permission-grants','POST',{uid:'staff-team',permission_code:'tickets.view',effect:'allow',scope_type:'team',scope_id:String(teamId),reason:'Support team read access'});
    assert.equal(response.status,201);
    let ticketList=await api('owner-t','/api/center/tickets?limit=50');
    assert.equal(ticketList.status,200,'Owner must be able to populate the ticket-scope grant selector');
    response=await api('member-t','/api/center/tickets','POST',{title:'Wallet sync issue',category:'wallet',body:'My wallet history is not updating.'},{'Idempotency-Key':'ticket-create-001'});
    assert.equal(response.status,201);
    payload=await response.json();
    const ticket1=payload.ticket;
    assert.match(ticket1.ticket_number,/^PM-\d{6}-\d{6}$/);
    response=await api('owner-t','/api/center/admin/permission-grants','POST',{uid:'staff-team',permission_code:'tickets.view',effect:'allow',scope_type:'ticket',scope_id:String(ticket1.id),reason:'Single ticket read access'});
    assert.equal(response.status,201);
    response=await api('owner-t','/api/center/admin/permission-grants','POST',{uid:'staff-team',permission_code:'tickets.manage',effect:'allow',scope_type:'ticket',scope_id:String(ticket1.id),reason:'Single ticket management access'});
    assert.equal(response.status,201);
    await grant(db,'staff-manage-only','tickets.manage','ticket',String(ticket1.id));
    response=await api('staff-manage-only','/api/center/tickets/'+ticket1.id);
    assert.equal(response.status,403,'manage-only Staff must not read ticket details');
    response=await api('staff-manage-only','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'This must not be written or returned.'},{'Idempotency-Key':'manage-only-reply-001'});
    assert.equal(response.status,403,'manage-only Staff must not receive a ticket write response without tickets.view');
    response=await api('staff-manage-only','/api/center/tickets/'+ticket1.id,'PATCH',{status:'resolved'});
    assert.equal(response.status,403,'manage-only Staff must not update a ticket without tickets.view');
    const hiddenWrite=await db.prepare("SELECT COUNT(*) AS n FROM pi_support_ticket_messages WHERE author_uid='staff-manage-only'").first();
    assert.equal(Number(hiddenWrite.n),0,'manage-only Staff must not persist a message without ticket view access');
    response=await api('staff-team','/api/center/tickets/'+ticket1.id);
    assert.equal(response.status,200,'Staff with a ticket-scoped view grant must be able to open the ticket');
    response=await api('staff-team','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'Team ticket-scope internal note',internal_note:true},{'Idempotency-Key':'team-ticket-note-001'});
    assert.equal(response.status,200,'Staff with a ticket-scoped manage grant must be able to add an internal note');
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
    response=await api('staff-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'Internal diagnostic note',internal_note:true},{'Idempotency-Key':'staff-note-001'});
    assert.equal(response.status,200);
    response=await api('member-t','/api/center/tickets/'+ticket1.id);
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.messages.some(m=>m.body==='Internal diagnostic note'),false);
    assert.equal(payload.ticket.messages.some(m=>m.body==='Team ticket-scope internal note'),false);
    assert.equal(payload.ticket.events.length,0);

    response=await api('staff-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'We are investigating your wallet sync.'},{'Idempotency-Key':'staff-reply-001'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'waiting_member');
    assert.ok(payload.ticket.first_response_at);
    response=await api('member-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'Thank you, I will check again.'},{'Idempotency-Key':'member-reply-001'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'waiting_staff');

    response=await api('admin-t','/api/center/tickets/'+ticket1.id,'PATCH',{status:'resolved',priority:'urgent',assigned_staff_uid:'staff-t'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'resolved');
    assert.equal(payload.ticket.priority,'urgent');
    assert.ok(payload.ticket.resolved_at);

    response=await api('staff-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'Additional follow-up after resolution.'},{'Idempotency-Key':'staff-reply-after-resolve-001'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'waiting_member');
    assert.equal(payload.ticket.resolved_at,null,'public Staff reply reopening a resolved ticket must clear resolved_at');

    response=await api('member-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'It is working now, thanks.'},{'Idempotency-Key':'member-reply-002'});
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.ticket.status,'waiting_staff');
    assert.equal(payload.ticket.resolved_at,null);

    response=await api('admin-t','/api/center/tickets/'+ticket2.id,'PATCH',{status:'assigned',assigned_team_id:teamId});
    assert.equal(response.status,200);
    const assignedTeam=await db.prepare('SELECT assigned_team_id FROM pi_support_tickets WHERE id=?').bind(ticket2.id).first();
    assert.equal(Number(assignedTeam.assigned_team_id),teamId);
    const teamRow=await db.prepare('SELECT id,is_active FROM pi_auth_staff_teams WHERE id=?').bind(teamId).first();
    const teamMember=await db.prepare('SELECT 1 AS ok FROM pi_auth_staff_team_members WHERE uid=? AND team_id=?').bind('staff-team',teamId).first();
    const teamGrant=await db.prepare("SELECT 1 AS ok FROM pi_auth_permission_grants WHERE uid='staff-team' AND permission_code='tickets.view' AND effect='allow' AND scope_type='team' AND scope_id=?").bind(String(teamId)).first();
    const teamJoin=await db.prepare(`SELECT g.scope_id,tm.team_id,CAST(tm.team_id AS TEXT) AS team_text,st.is_active,g.expires_at
      FROM pi_auth_permission_grants g JOIN pi_auth_staff_team_members tm ON tm.uid=g.uid
      JOIN pi_auth_staff_teams st ON st.id=tm.team_id
      WHERE g.uid='staff-team' AND g.permission_code='tickets.view' AND g.effect='allow' AND g.scope_type='team'`).first();
    const teamBranch=await db.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants g
      WHERE g.uid='staff-team' AND g.permission_code='tickets.view' AND g.effect='allow'
        AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
        AND g.scope_type='team' AND g.scope_id=?
        AND EXISTS(SELECT 1 FROM pi_auth_staff_team_members tm JOIN pi_auth_staff_teams st ON st.id=tm.team_id
          WHERE tm.uid='staff-team' AND tm.team_id=? AND st.is_active=1) LIMIT 1`).bind(String(teamId),teamId).first();
    const denyCount=await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_permission_grants WHERE uid='staff-team' AND permission_code='tickets.view' AND effect='deny'").first();
    assert.equal(Number(teamRow.is_active),1);
    assert.ok(teamMember);
    assert.ok(teamGrant);
    assert.ok(teamJoin,JSON.stringify({teamId,teamRow,teamMember,teamGrant}));
    assert.ok(teamBranch,JSON.stringify({teamId,teamJoin,teamRow,teamMember,teamGrant}));
    assert.equal(Number(denyCount.n),0,'no explicit deny grant should shadow the team allow');
    // The authenticated API read below exercises the Worker’s actual scoped permission helper.
    response=await api('admin-t','/api/center/tickets/'+ticket2.id+'/messages','POST',{body:'Private triage note',internal_note:true},{'Idempotency-Key':'admin-note-002'});
    assert.equal(response.status,200);
    response=await api('staff-team','/api/center/tickets/'+ticket2.id);
    assert.equal(response.status,200);
    payload=await response.json();
    assert.equal(payload.can_manage,false);
    assert.equal(payload.ticket.messages.some(m=>m.body==='Private triage note'),false);
    response=await api('staff-team','/api/center/tickets/'+ticket2.id+'/messages','POST',{body:'I can see but cannot manage.'},{'Idempotency-Key':'staff-view-001'});
    assert.equal(response.status,403);
    response=await api('staff-team','/api/center/tickets/'+ticket2.id,'PATCH',{status:'in_progress'});
    assert.equal(response.status,403);

    response=await api('staff-t','/api/center/tickets/'+ticket1.id,'PATCH',{assigned_staff_uid:'staff-team'});
    assert.equal(response.status,403);
    response=await api('admin-t','/api/center/tickets/'+ticket1.id,'PATCH',{status:'closed'});
    assert.equal(response.status,200);
    response=await api('member-t','/api/center/tickets/'+ticket1.id+'/messages','POST',{body:'One more reply'},{'Idempotency-Key':'member-reply-003'});
    assert.equal(response.status,409);

    response=await api('staff-t','/api/center/tickets');
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).tickets.map(t=>t.id),[ticket1.id]);
    response=await api('staff-team','/api/center/tickets');
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).tickets.map(t=>t.id),[ticket2.id,ticket1.id]);
    response=await api('admin-t','/api/center/tickets');
    assert.equal(response.status,200);
    assert.equal((await response.json()).total,2);

    await assert.rejects(db.prepare("UPDATE pi_support_ticket_messages SET body='tampered' WHERE ticket_id=?").bind(ticket1.id).run(),/append-only/);
    await assert.rejects(db.prepare("DELETE FROM pi_support_ticket_events WHERE ticket_id=?").bind(ticket1.id).run(),/append-only/);
    const audit=await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE target_type='support_ticket'").first();
    assert.ok(Number(audit.n)>=8);
  }finally{await mf.dispose()}
});


test('Support Ticket create, reply and update commit with their event and audit atomically',{timeout:120000},async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-a','owner-a','owner','active'),('admin-a','admin-a','admin','active'),('member-a','member-a','member','active')").run();
    for(const permission of ['tickets.view','tickets.manage'])await grant(db,'admin-a',permission,'global','*');
    const tokens={member:await addSession(db,'member-a'),admin:await addSession(db,'admin-a')};
    const preflight=await mf.dispatchFetch('https://pi-monitor-test.local/api/center/tickets',{method:'OPTIONS',headers:{Origin:'https://dashboard.example','Access-Control-Request-Headers':'content-type,idempotency-key'}});
    assert.match(preflight.headers.get('Access-Control-Allow-Headers')||'',/Idempotency-Key/i);
    async function api(role,path,method='GET',body,headers={}){
      return mf.dispatchFetch('https://pi-monitor-test.local'+path,{method,headers:{Authorization:'Bearer '+tokens[role],...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined});
    }

    await db.prepare("CREATE TRIGGER fail_ticket_create_audit BEFORE INSERT ON pi_auth_audit_log WHEN NEW.target_type='support_ticket' AND NEW.action='ticket.create' BEGIN SELECT RAISE(ABORT,'injected create audit failure'); END").run();
    let response=await api('member','/api/center/tickets','POST',{title:'Atomic create',category:'technical',body:'Create rollback check.'},{'Idempotency-Key':'atomic-create-001'});
    assert.equal(response.status,500);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_tickets').first().then(x=>x.n),0);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_messages').first().then(x=>x.n),0);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE target_type='support_ticket'").first().then(x=>x.n),0);
    await db.prepare('DROP TRIGGER fail_ticket_create_audit').run();

    response=await api('member','/api/center/tickets','POST',{title:'Atomic create',category:'technical',body:'Create rollback check.'},{'Idempotency-Key':'atomic-create-001'});
    assert.equal(response.status,201);
    const ticket=(await response.json()).ticket;

    await db.prepare("CREATE TRIGGER fail_ticket_reply_audit BEFORE INSERT ON pi_auth_audit_log WHEN NEW.action='ticket.reply' BEGIN SELECT RAISE(ABORT,'injected reply audit failure'); END").run();
    response=await api('member','/api/center/tickets/'+ticket.id+'/messages','POST',{body:'Atomic reply check.'},{'Idempotency-Key':'atomic-reply-001'});
    assert.equal(response.status,500);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_messages WHERE ticket_id=?').bind(ticket.id).first().then(x=>x.n),1);
    assert.equal(await db.prepare('SELECT status FROM pi_support_tickets WHERE id=?').bind(ticket.id).first().then(x=>x.status),'open');
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_events WHERE ticket_id=?').bind(ticket.id).first().then(x=>x.n),1);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE target_type='support_ticket' AND target_id=?").bind(String(ticket.id)).first().then(x=>x.n),1);
    await db.prepare('DROP TRIGGER fail_ticket_reply_audit').run();

    response=await api('member','/api/center/tickets/'+ticket.id+'/messages','POST',{body:'Atomic reply check.'},{'Idempotency-Key':'atomic-reply-001'});
    assert.equal(response.status,200);
    assert.equal((await response.json()).duplicate,false);
    response=await api('member','/api/center/tickets/'+ticket.id+'/messages','POST',{body:'Atomic reply check.'},{'Idempotency-Key':'atomic-reply-001'});
    assert.equal(response.status,200);
    assert.equal((await response.json()).duplicate,true);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_messages WHERE ticket_id=?').bind(ticket.id).first().then(x=>x.n),2);

    await db.prepare("CREATE TRIGGER fail_ticket_update_audit BEFORE INSERT ON pi_auth_audit_log WHEN NEW.action='ticket.update' BEGIN SELECT RAISE(ABORT,'injected update audit failure'); END").run();
    response=await api('admin','/api/center/tickets/'+ticket.id,'PATCH',{status:'resolved',priority:'high'});
    assert.equal(response.status,500);
    assert.equal(await db.prepare('SELECT status FROM pi_support_tickets WHERE id=?').bind(ticket.id).first().then(x=>x.status),'waiting_staff');
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_events WHERE ticket_id=?').bind(ticket.id).first().then(x=>x.n),2);
    await db.prepare('DROP TRIGGER fail_ticket_update_audit').run();

    response=await api('admin','/api/center/tickets/'+ticket.id,'PATCH',{status:'resolved',priority:'high'});
    assert.equal(response.status,200);
    assert.equal((await response.json()).ticket.status,'resolved');
  }finally{await mf.dispose()}
});

test('Support Ticket active-ticket cap and create idempotency are enforced across retries',{timeout:120000},async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-race','member-race','member','active')").run();
    const token=await addSession(db,'member-race');
    async function create(key){
      return mf.dispatchFetch('https://pi-monitor-test.local/api/center/tickets',{method:'POST',
        headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':key},
        body:JSON.stringify({title:'Retry-stable ticket',category:'other',body:'Retry-stable create test.'})});
    }
    const first=await create('same-key-001');
    const duplicate=await create('same-key-001');
    assert.deepEqual([first.status,duplicate.status],[201,200]);
    assert.equal((await duplicate.json()).duplicate,true);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_tickets').first().then(x=>x.n),1);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_messages').first().then(x=>x.n),1);
    const statuses=[];
    for(const key of ['cap-002','cap-003','cap-004','cap-005','cap-006']){
      const response=await create(key);
      statuses.push(response.status);
    }
    assert.deepEqual(statuses,[201,201,201,201,429]);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pi_support_tickets WHERE status IN ('open','assigned','in_progress','waiting_member','waiting_staff','escalated')").first().then(x=>x.n),5);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_messages').first().then(x=>x.n),5);
    assert.equal(await db.prepare('SELECT COUNT(*) AS n FROM pi_support_ticket_events').first().then(x=>x.n),5);
    assert.equal(await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE target_type='support_ticket' AND action='ticket.create'").first().then(x=>x.n),5);
  }finally{await mf.dispose()}
});

test('Support Ticket scoped SQL pagination finds tickets older than 500 and uses stable cursors',{timeout:120000},async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-pages','member-pages','member','active'),('staff-pages','staff-pages','staff','active')").run();
    const memberToken=await addSession(db,'member-pages'),staffToken=await addSession(db,'staff-pages');
    for(const offset of [0,260]){
      const values=Array.from({length:260},(_,i)=>`('member-pages','Pagination ticket ${offset+i}','other','normal','open')`).join(',');
      await db.prepare(`INSERT INTO pi_support_tickets(requester_uid,title,category,priority,status) VALUES ${values}`).run();
    }
    const seededCount=await db.prepare("SELECT COUNT(*) AS n FROM pi_support_tickets WHERE requester_uid='member-pages'").first();
    assert.equal(Number(seededCount.n),520,'pagination fixture must contain all 520 rows before API filtering');
    const oldest=await db.prepare('SELECT MIN(id) AS id FROM pi_support_tickets').first();
    const secondOldest=await db.prepare('SELECT MIN(id) AS id FROM pi_support_tickets WHERE id>?').bind(oldest.id).first();
    await grant(db,'staff-pages','tickets.view','ticket',String(oldest.id));
    await grant(db,'staff-pages','tickets.view','ticket',String(secondOldest.id));
    await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,reason) VALUES('staff-pages','tickets.view','deny','ticket',?,'pagination deny precedence')").bind(String(secondOldest.id)).run();
    const staffResponse=await mf.dispatchFetch('https://pi-monitor-test.local/api/center/tickets?limit=1',{headers:{Authorization:'Bearer '+staffToken}});
    assert.equal(staffResponse.status,200);
    const staffPayload=await staffResponse.json();
    assert.equal(staffPayload.total,1);
    assert.deepEqual(staffPayload.tickets.map(t=>t.id),[oldest.id]);
    assert.equal(staffPayload.has_more,false);

    const directCount=await db.prepare("SELECT COUNT(*) AS total FROM pi_support_tickets t WHERE (?='' OR t.status=?) AND t.requester_uid=?").bind('','','member-pages').first();
    assert.equal(Number(directCount.total),520,'direct count must match the seeded member rows');
    const first=await mf.dispatchFetch('https://pi-monitor-test.local/api/center/tickets?limit=20',{headers:{Authorization:'Bearer '+memberToken}});
    assert.equal(first.status,200);
    const firstPage=await first.json();
    assert.equal(firstPage.total,520);
    assert.equal(firstPage.tickets.length,20);
    assert.equal(firstPage.has_more,true);
    assert.ok(firstPage.next_cursor);
    const second=await mf.dispatchFetch('https://pi-monitor-test.local/api/center/tickets?limit=20&cursor='+firstPage.next_cursor,{headers:{Authorization:'Bearer '+memberToken}});
    assert.equal(second.status,200);
    const secondPage=await second.json();
    assert.equal(secondPage.total,520);
    assert.equal(secondPage.tickets.length,20);
    assert.equal(secondPage.has_more,true);
    assert.equal(new Set([...firstPage.tickets,...secondPage.tickets].map(t=>t.id)).size,40);
    const invalid=await mf.dispatchFetch('https://pi-monitor-test.local/api/center/tickets?cursor=not-a-number',{headers:{Authorization:'Bearer '+memberToken}});
    assert.equal(invalid.status,400);
  }finally{await mf.dispose()}
});


test('Support Ticket hourly reply quota is atomic across concurrent tickets',{timeout:120000},async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('member-quota','member-quota','member','active')").run();
    const token=await addSession(db,'member-quota');
    const ticketIds=[];
    for(let i=0;i<21;i++){
      const inserted=await db.prepare("INSERT INTO pi_support_tickets(requester_uid,title,category,priority,status) VALUES(? ,?,'other','normal','open')")
        .bind('member-quota','Quota ticket '+i).run();
      ticketIds.push(Number(inserted.meta.last_row_id));
    }
    const responses=await Promise.all(ticketIds.map((ticketId,i)=>mf.dispatchFetch(
      'https://pi-monitor-test.local/api/center/tickets/'+ticketId+'/messages',
      {method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','Idempotency-Key':'quota-reply-'+i},
       body:JSON.stringify({body:'Concurrent quota reply '+i})}
    )));
    const statuses=responses.map(response=>response.status);
    assert.equal(statuses.filter(status=>status===200).length,20);
    assert.equal(statuses.filter(status=>status===429).length,1);
    assert.equal(statuses.filter(status=>status!==200&&status!==429).length,0);
    const stored=await db.prepare("SELECT COUNT(*) AS total FROM pi_support_ticket_messages WHERE author_uid='member-quota'").first();
    assert.equal(Number(stored.total),20,'the database must never persist more than 20 replies in the hourly window');
  }finally{await mf.dispose()}
});


test('Owner ticket-scope selector paginates beyond the first 50 tickets',async()=>{
  const html=await readFile(new URL('../Nexus_Monitor_Centers_v1.html',import.meta.url),'utf8');
  assert.match(html,/async function loadAllGrantTicketOptions\(\)[\s\S]*?params\.set\('cursor',cursor\)/);
  assert.match(html,/grantTicketOptions=await loadAllGrantTicketOptions\(\)/);
  assert.doesNotMatch(html,/grantTicketOptions=\(\(await req\('\/api\/center\/tickets\?limit=50'\)\)\.tickets\|\|\[\]\)/);
});


test('Ticket pagination can be retried after a failed next-page request',async()=>{
  const html=await readFile(new URL('../Nexus_Monitor_Centers_v1.html',import.meta.url),'utf8');
  assert.match(html,/if\(more\)\{more\.disabled=true;try\{await loadTicketPage\(true\);renderPage\('tickets'\)\}catch\(x\)\{more\.disabled=false;toast\(x\.message\)\}return\}/);
});


test('Support Ticket SLA migration exposes configurable policy and due-date schema',{timeout:120000},async()=>{
  const {mf,db}=await fixture();
  try{
    const columns=await db.prepare("SELECT name FROM pragma_table_info('pi_support_tickets') WHERE name IN ('first_response_due_at','resolution_due_at','sla_policy_id','sla_breached_at') ORDER BY name").all();
    assert.deepEqual((columns.results||[]).map(row=>row.name),['first_response_due_at','resolution_due_at','sla_breached_at','sla_policy_id']);
    const policy=await db.prepare("INSERT INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('wallet','normal',30,480)").run();
    assert.ok(Number(policy.meta.last_row_id)>0);
    await assert.rejects(()=>db.prepare("INSERT INTO pi_support_tickets(title,category,priority,sla_policy_id) VALUES('Mismatch','wallet','high',?)").bind(Number(policy.meta.last_row_id)).run());
    await assert.rejects(()=>db.prepare("INSERT INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('wallet','normal',60,600)").run());
    await assert.rejects(()=>db.prepare("INSERT INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('other','urgent',0,60)").run());
    await assert.rejects(()=>db.prepare("INSERT INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('account','low','nonsense',60)").run());
    await assert.rejects(()=>db.prepare("INSERT INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('technical','high',1.5,60)").run());
    await db.prepare("INSERT INTO pi_support_tickets(title,category,priority,sla_policy_id) VALUES('SLA referenced ticket','wallet','normal',?)").bind(Number(policy.meta.last_row_id)).run();
    await assert.rejects(()=>db.prepare("UPDATE pi_support_ticket_sla_policies SET id=id+100 WHERE id=?").bind(Number(policy.meta.last_row_id)).run());
    await assert.rejects(()=>db.prepare("INSERT OR REPLACE INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes) VALUES('wallet','normal',60,600)").run());
    const preserved=await db.prepare("SELECT p.id,t.sla_policy_id FROM pi_support_ticket_sla_policies p JOIN pi_support_tickets t ON t.sla_policy_id=p.id WHERE p.category='wallet' AND p.priority='normal'").first();
    assert.equal(Number(preserved.id),Number(policy.meta.last_row_id));
    assert.equal(Number(preserved.sla_policy_id),Number(policy.meta.last_row_id));
    const indexes=await db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name IN ('idx_pi_support_tickets_sla_due','idx_pi_support_ticket_sla_policies_active') ORDER BY name").all();
    assert.deepEqual((indexes.results||[]).map(row=>row.name),['idx_pi_support_ticket_sla_policies_active','idx_pi_support_tickets_sla_due']);
    const guards=await db.prepare("SELECT name FROM sqlite_master WHERE type='trigger' AND name LIKE 'trg_pi_support_ticket_sla_policy_%' ORDER BY name").all();
    assert.equal((guards.results||[]).length,6);
  } finally { await mf.dispose(); }
});
