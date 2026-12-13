const TICKET_STATUSES=new Set(['open','assigned','in_progress','waiting_member','waiting_staff','resolved','closed','escalated']);
const TICKET_CATEGORIES=new Set(['account','wallet','transaction','technical','other']);
const TICKET_PRIORITIES=new Set(['low','normal','high','urgent']);
const ACTIVE_STATUSES=['open','assigned','in_progress','waiting_member','waiting_staff','escalated'];
const TRANSITIONS={
  open:new Set(['assigned','in_progress','waiting_member','waiting_staff','resolved','closed','escalated']),
  assigned:new Set(['in_progress','waiting_member','waiting_staff','resolved','closed','escalated','open']),
  in_progress:new Set(['waiting_member','waiting_staff','resolved','closed','escalated','open']),
  waiting_member:new Set(['in_progress','waiting_staff','resolved','closed','escalated','open']),
  waiting_staff:new Set(['in_progress','waiting_member','resolved','closed','escalated','open']),
  resolved:new Set(['open','closed']),
  escalated:new Set(['in_progress','waiting_member','waiting_staff','resolved','closed','open']),
  closed:new Set()
};
const cleanText=(value,max)=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').trim().slice(0,max);
async function appendEvent(env,ticketId,actorUid,action,fromStatus,toStatus,details={}){
  await env.DB.prepare(`INSERT INTO pi_support_ticket_events(ticket_id,actor_uid,action,from_status,to_status,details_json)
    VALUES(?,?,?,?,?,?)`).bind(ticketId,actorUid||null,action,fromStatus||null,toStatus||null,JSON.stringify(details)).run();
}
export async function getSupportTicket(env,ticketId,{includeInternal=false,includeEvents=false}={}){
  const ticket=await env.DB.prepare('SELECT * FROM pi_support_tickets WHERE id=?').bind(ticketId).first();
  if(!ticket)return null;
  const messages=await env.DB.prepare(`SELECT id,ticket_id,author_uid,author_role,message_type,body,created_at
    FROM pi_support_ticket_messages WHERE ticket_id=? ${includeInternal?'':'AND message_type<>\'internal_note\''}
    ORDER BY created_at ASC,id ASC`).bind(ticketId).all();
  const events=includeEvents?await env.DB.prepare(`SELECT id,actor_uid,action,from_status,to_status,details_json,created_at
    FROM pi_support_ticket_events WHERE ticket_id=? ORDER BY created_at ASC,id ASC`).bind(ticketId).all():{results:[]};
  return {...ticket,messages:messages.results||[],events:events.results||[]};
}
export async function createSupportTicket(env,actor,input,idempotencyKey=''){
  const title=cleanText(input?.title,121),body=cleanText(input?.body,5001),category=String(input?.category||'other');
  if(title.length<3||title.length>120)return {error:'Tiêu đề phiếu hỗ trợ phải từ 3 đến 120 ký tự.',status:400};
  if(!body||body.length>5000)return {error:'Nội dung phiếu hỗ trợ phải từ 1 đến 5.000 ký tự.',status:400};
  if(!TICKET_CATEGORIES.has(category))return {error:'Nhóm phiếu hỗ trợ không hợp lệ.',status:400};
  const key=cleanText(idempotencyKey,129);
  if(key.length>128)return {error:'Idempotency-Key không được vượt quá 128 ký tự.',status:400};
  if(key&&!/^[A-Za-z0-9._:-]+$/.test(key))return {error:'Idempotency-Key không hợp lệ.',status:400};
  if(key){
    const existing=await env.DB.prepare('SELECT id FROM pi_support_tickets WHERE requester_uid=? AND idempotency_key=?').bind(actor.uid,key).first();
    if(existing)return {success:true,duplicate:true,ticket:await getSupportTicket(env,existing.id)};
  }
  const active=await env.DB.prepare(`SELECT COUNT(*) AS total FROM pi_support_tickets
    WHERE requester_uid=? AND status IN ('open','assigned','in_progress','waiting_member','waiting_staff','escalated')`).bind(actor.uid).first();
  if(Number(active?.total||0)>=5)return {error:'Bạn đã có tối đa 5 phiếu hỗ trợ đang mở. Hãy cập nhật phiếu hiện có trước.',status:429};
  const now=new Date(),month=now.toISOString().slice(0,7).replace('-','');
  let insert;
  try{
    insert=await env.DB.prepare(`INSERT INTO pi_support_tickets(requester_uid,title,category,priority,status,idempotency_key,source)
      VALUES(?,?,?,'normal','open',?,'dashboard')`).bind(actor.uid,title,category,key||null).run();
  }catch(error){
    if(key){
      const existing=await env.DB.prepare('SELECT id FROM pi_support_tickets WHERE requester_uid=? AND idempotency_key=?').bind(actor.uid,key).first();
      if(existing)return {success:true,duplicate:true,ticket:await getSupportTicket(env,existing.id)};
    }
    throw error;
  }
  const id=Number(insert.meta?.last_row_id||0);
  if(!id)return {error:'Không lấy được mã phiếu hỗ trợ mới.',status:500};
  const ticketNumber='PM-'+month+'-'+String(id).padStart(6,'0');
  await env.DB.batch([
    env.DB.prepare('UPDATE pi_support_tickets SET ticket_number=? WHERE id=?').bind(ticketNumber,id),
    env.DB.prepare(`INSERT INTO pi_support_ticket_messages(ticket_id,author_uid,author_role,message_type,body)
      VALUES(?,?,?,'reply',?)`).bind(id,actor.uid,actor.role,body),
    env.DB.prepare(`UPDATE pi_support_tickets SET last_message_at=CURRENT_TIMESTAMP,last_message_by_uid=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(actor.uid,id),
    env.DB.prepare(`INSERT INTO pi_support_ticket_events(ticket_id,actor_uid,action,from_status,to_status,details_json)
      VALUES(?,?,'created',NULL,'open',?)`).bind(id,actor.uid,JSON.stringify({category,title}))
  ]);
  return {success:true,duplicate:false,ticket:await getSupportTicket(env,id)};
}
export async function addSupportTicketMessage(env,actor,ticketId,input,{internal=false}={}){
  const body=cleanText(input?.body,5001);
  if(!body)return {error:'Nội dung phản hồi không được để trống.',status:400};
  if(body.length>5000)return {error:'Phản hồi vượt quá 5.000 ký tự.',status:400};
  const ticket=await env.DB.prepare('SELECT * FROM pi_support_tickets WHERE id=?').bind(ticketId).first();
  if(!ticket)return {error:'Không tìm thấy phiếu hỗ trợ.',status:404};
  if(ticket.status==='closed')return {error:'Phiếu đã đóng; không thể thêm phản hồi.',status:409};
  const recent=await env.DB.prepare(`SELECT COUNT(*) AS total FROM pi_support_ticket_messages
    WHERE author_uid=? AND created_at>=datetime('now','-1 hour')`).bind(actor.uid).first();
  if(Number(recent?.total||0)>=20)return {error:'Bạn đã đạt giới hạn 20 phản hồi mỗi giờ.',status:429};
  const messageType=internal?'internal_note':'reply';
  const result=await env.DB.prepare(`INSERT INTO pi_support_ticket_messages(ticket_id,author_uid,author_role,message_type,body)
    VALUES(?,?,?,?,?)`).bind(ticketId,actor.uid,actor.role,messageType,body).run();
  const from=ticket.status;
  let next=from;
  if(!internal){
    if(actor.role==='member')next=from==='resolved'?'open':'waiting_staff';
    else next='waiting_member';
  }
  const firstResponse=actor.role!=='member'&&!internal&&!ticket.first_response_at;
  await env.DB.prepare(`UPDATE pi_support_tickets SET status=?,first_response_at=CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE first_response_at END,
    resolved_at=CASE WHEN ?='open' THEN NULL ELSE resolved_at END,
    last_message_at=CURRENT_TIMESTAMP,last_message_by_uid=?,updated_at=CURRENT_TIMESTAMP,version=version+1
    WHERE id=?`).bind(next,firstResponse?1:0,next,actor.uid,ticketId).run();
  await appendEvent(env,ticketId,actor.uid,internal?'internal_note_added':'message_added',from,next,{message_id:result.meta?.last_row_id||null});
  return {success:true,ticket:await getSupportTicket(env,ticketId,{includeInternal:actor.role!=='member',includeEvents:actor.role!=='member'})};
}
export async function updateSupportTicket(env,actor,ticketId,changes){
  const ticket=await env.DB.prepare('SELECT * FROM pi_support_tickets WHERE id=?').bind(ticketId).first();
  if(!ticket)return {error:'Không tìm thấy phiếu hỗ trợ.',status:404};
  const nextStatus=changes?.status===undefined?ticket.status:String(changes.status);
  const nextPriority=changes?.priority===undefined?ticket.priority:String(changes.priority);
  const nextStaff=changes&&Object.prototype.hasOwnProperty.call(changes,'assigned_staff_uid')?(changes.assigned_staff_uid||null):ticket.assigned_staff_uid;
  const nextTeam=changes&&Object.prototype.hasOwnProperty.call(changes,'assigned_team_id')?(changes.assigned_team_id?Number(changes.assigned_team_id):null):ticket.assigned_team_id;
  if(!TICKET_STATUSES.has(nextStatus))return {error:'Trạng thái phiếu hỗ trợ không hợp lệ.',status:400};
  if(!TICKET_PRIORITIES.has(nextPriority))return {error:'Mức ưu tiên không hợp lệ.',status:400};
  if(nextStatus!==ticket.status&&!TRANSITIONS[ticket.status]?.has(nextStatus))return {error:'Chuyển trạng thái phiếu hỗ trợ không hợp lệ.',status:409};
  if(nextStaff){
    const staff=await env.DB.prepare("SELECT uid FROM pi_auth_members WHERE uid=? AND role='staff' AND status='active'").bind(nextStaff).first();
    if(!staff)return {error:'Nhân viên được phân công không hợp lệ hoặc không hoạt động.',status:400};
  }
  if(nextTeam){
    const team=await env.DB.prepare('SELECT id FROM pi_auth_staff_teams WHERE id=? AND is_active=1').bind(nextTeam).first();
    if(!team)return {error:'Nhóm được phân công không hợp lệ hoặc không hoạt động.',status:400};
  }
  const assignmentChanged=nextStaff!==ticket.assigned_staff_uid||nextTeam!==ticket.assigned_team_id;
  const resolvedAt=nextStatus==='resolved'?(ticket.resolved_at||new Date().toISOString()):(nextStatus==='open'?null:ticket.resolved_at);
  const closedAt=nextStatus==='closed'?(ticket.closed_at||new Date().toISOString()):ticket.closed_at;
  await env.DB.prepare(`UPDATE pi_support_tickets SET status=?,priority=?,assigned_staff_uid=?,assigned_team_id=?,
    assigned_by_uid=CASE WHEN ?=1 THEN ? ELSE assigned_by_uid END,
    resolved_at=?,closed_at=?,updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=?`)
    .bind(nextStatus,nextPriority,nextStaff,nextTeam,assignmentChanged?1:0,actor.uid,resolvedAt,closedAt,ticketId).run();
  await appendEvent(env,ticketId,actor.uid,'ticket_updated',ticket.status,nextStatus,{
    priority_before:ticket.priority,priority_after:nextPriority,
    assigned_staff_before:ticket.assigned_staff_uid,assigned_staff_after:nextStaff,
    assigned_team_before:ticket.assigned_team_id,assigned_team_after:nextTeam
  });
  return {success:true,ticket:await getSupportTicket(env,ticketId,{includeInternal:true,includeEvents:true})};
}
export async function appendSupportTicketAudit(env,actor,action,ticketId,details={}){
  await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
    VALUES(?,?,?,'support_ticket',?,'success',?)`).bind(actor.uid,actor.role,action,String(ticketId),JSON.stringify(details)).run();
}
export function ticketIsActive(status){return ACTIVE_STATUSES.includes(status)}
