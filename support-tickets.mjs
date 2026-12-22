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
const SLA_CATEGORIES=new Set(['account','wallet','transaction','technical','other']);
const SLA_MAX_TARGET_MINUTES=525600;
export async function listSupportTicketSlaPolicies(env){
  const rows=await env.DB.prepare("SELECT p.*,m.username AS updated_by_username FROM pi_support_ticket_sla_policies p LEFT JOIN pi_auth_members m ON m.uid=p.updated_by_uid ORDER BY p.category,p.priority").all();
  return rows.results||[];
}
export async function saveSupportTicketSlaPolicy(env,actor,input,policyId=null){
  const category=String(input?.category||''),priority=String(input?.priority||'');
  const first=Number(input?.first_response_target_minutes),resolution=Number(input?.resolution_target_minutes);
  const pause=input?.pause_on_waiting_member===false?0:input?.pause_on_waiting_member===true?1:null;
  const active=input?.is_active===false?0:1;
  if(!SLA_CATEGORIES.has(category)||!TICKET_PRIORITIES.has(priority)||!Number.isSafeInteger(first)||first<1||first>SLA_MAX_TARGET_MINUTES||!Number.isSafeInteger(resolution)||resolution<1||resolution>SLA_MAX_TARGET_MINUTES||pause===null)return {error:'Cấu hình SLA không hợp lệ. Thời hạn phải từ 1 đến 525.600 phút.',status:400};
  let policyIdValue=policyId;
  if(policyIdValue){
    const old=await env.DB.prepare('SELECT * FROM pi_support_ticket_sla_policies WHERE id=?').bind(policyIdValue).first();
    if(!old)return {error:'Không tìm thấy chính sách SLA.',status:404};
    if(old.category!==category||old.priority!==priority)return {error:'Không thể đổi nhóm hoặc mức ưu tiên của chính sách đã tạo.',status:409};
    await env.DB.prepare('UPDATE pi_support_ticket_sla_policies SET first_response_target_minutes=?,resolution_target_minutes=?,pause_on_waiting_member=?,is_active=?,updated_by_uid=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(first,resolution,pause,active,actor.uid,policyIdValue).run();
  }else{
    try{const ins=await env.DB.prepare('INSERT INTO pi_support_ticket_sla_policies(category,priority,first_response_target_minutes,resolution_target_minutes,pause_on_waiting_member,is_active,created_by_uid,updated_by_uid) VALUES(?,?,?,?,?,?,?,?)').bind(category,priority,first,resolution,pause,active,actor.uid,actor.uid).run();policyIdValue=Number(ins.meta?.last_row_id||0);}
    catch(error){if(String(error?.message||error).includes('UNIQUE'))return {error:'Đã có chính sách cho nhóm và mức ưu tiên này.',status:409};throw error;}
  }
  await env.DB.prepare("INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json) VALUES(?,?,'ticket.sla_policy.save','ticket_sla_policy',?,'success',?)").bind(actor.uid,actor.role,String(policyIdValue),JSON.stringify({category,priority,first_response_target_minutes:first,resolution_target_minutes:resolution,pause_on_waiting_member:pause,is_active:active})).run();
  return {success:true,policy:await env.DB.prepare('SELECT * FROM pi_support_ticket_sla_policies WHERE id=?').bind(policyIdValue).first()};
}
export async function deactivateSupportTicketSlaPolicy(env,actor,policyId){
  const old=await env.DB.prepare('SELECT * FROM pi_support_ticket_sla_policies WHERE id=?').bind(policyId).first();if(!old)return {error:'Không tìm thấy chính sách SLA.',status:404};
  await env.DB.prepare('UPDATE pi_support_ticket_sla_policies SET is_active=0,updated_by_uid=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(actor.uid,policyId).run();
  await env.DB.prepare("INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json) VALUES(?,?,'ticket.sla_policy.deactivate','ticket_sla_policy',?,'success',?,?)").bind(actor.uid,actor.role,String(policyId),JSON.stringify(old),JSON.stringify({is_active:0})).run();return {success:true};
}
async function syncTicketSlaPause(env,ticketId,fromStatus,toStatus,policyId){
  if(!policyId||fromStatus===toStatus)return;
  const policy=await env.DB.prepare('SELECT pause_on_waiting_member FROM pi_support_ticket_sla_policies WHERE id=?').bind(policyId).first();
  if(!policy)return;
  if(toStatus==='waiting_member'&&fromStatus!=='waiting_member'&&Number(policy.pause_on_waiting_member||0)===1){
    await env.DB.prepare('UPDATE pi_support_tickets SET sla_paused_at=COALESCE(sla_paused_at,CURRENT_TIMESTAMP) WHERE id=?').bind(ticketId).run();
  }else if(fromStatus==='waiting_member'&&toStatus!=='waiting_member'){
    await env.DB.prepare("UPDATE pi_support_tickets SET first_response_due_at=CASE WHEN first_response_due_at IS NULL THEN NULL ELSE datetime(first_response_due_at,'+'||MAX(0,CAST((julianday(CURRENT_TIMESTAMP)-julianday(sla_paused_at))*86400 AS INTEGER))||' seconds') END,resolution_due_at=CASE WHEN resolution_due_at IS NULL THEN NULL ELSE datetime(resolution_due_at,'+'||MAX(0,CAST((julianday(CURRENT_TIMESTAMP)-julianday(sla_paused_at))*86400 AS INTEGER))||' seconds') END,sla_paused_at=NULL WHERE id=? AND sla_paused_at IS NOT NULL").bind(ticketId).run();
  }
}
async function applyTicketSlaPolicy(env,ticketId,category,priority,paused=false){
  const policy=await env.DB.prepare('SELECT * FROM pi_support_ticket_sla_policies WHERE category=? AND priority=? AND is_active=1').bind(category,priority).first();
  if(!policy){await env.DB.prepare('UPDATE pi_support_tickets SET sla_policy_id=NULL,first_response_due_at=NULL,resolution_due_at=NULL,sla_paused_at=NULL,sla_breached_at=NULL WHERE id=?').bind(ticketId).run();return null;}
  await env.DB.prepare("UPDATE pi_support_tickets SET sla_policy_id=?,first_response_due_at=CASE WHEN first_response_at IS NULL THEN datetime(CURRENT_TIMESTAMP,'+'||?||' minutes') ELSE NULL END,resolution_due_at=datetime(CURRENT_TIMESTAMP,'+'||?||' minutes'),sla_breached_at=NULL,sla_paused_at=CASE WHEN ?=1 AND status='waiting_member' THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?").bind(policy.id,policy.first_response_target_minutes,policy.resolution_target_minutes,paused?1:0,ticketId).run();return policy;
}
export async function evaluateSupportTicketSla(env){
  const result=await env.DB.prepare("UPDATE pi_support_tickets SET sla_breached_at=COALESCE(sla_breached_at,CURRENT_TIMESTAMP) WHERE status IN ('open','assigned','in_progress','waiting_member','waiting_staff','escalated') AND sla_policy_id IS NOT NULL AND sla_paused_at IS NULL AND ((first_response_at IS NULL AND first_response_due_at IS NOT NULL AND first_response_due_at<=CURRENT_TIMESTAMP) OR (resolution_due_at IS NOT NULL AND resolution_due_at<=CURRENT_TIMESTAMP))").run();
  return {evaluated:true,breached:Number(result.meta?.changes||0)};
}
const cleanText=(value,max)=>String(value??'').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'').trim().slice(0,max);
async function getIdempotentTicket(env,uid,key){
  return await env.DB.prepare('SELECT t.id,t.title,t.category,m.body AS initial_body FROM pi_support_tickets t LEFT JOIN pi_support_ticket_messages m ON m.ticket_id=t.id AND m.author_uid=t.requester_uid AND m.idempotency_key=t.idempotency_key WHERE t.requester_uid=? AND t.idempotency_key=?').bind(uid,key).first();
}
export async function getSupportTicket(env,ticketId,{includeInternal=false,includeEvents=false}={}){
  const ticket=await env.DB.prepare("SELECT *,CASE WHEN sla_policy_id IS NULL THEN 'not_configured' WHEN sla_paused_at IS NOT NULL THEN 'paused' WHEN sla_breached_at IS NOT NULL THEN 'breached' WHEN (first_response_at IS NULL AND first_response_due_at<=CURRENT_TIMESTAMP AND status IN ('open','assigned','in_progress','waiting_member','waiting_staff','escalated')) OR (resolution_due_at<=CURRENT_TIMESTAMP AND status IN ('open','assigned','in_progress','waiting_member','waiting_staff','escalated')) THEN 'overdue' ELSE 'on_track' END AS sla_state FROM pi_support_tickets WHERE id=?").bind(ticketId).first();
  if(!ticket)return null;
  const messages=await env.DB.prepare('SELECT id,ticket_id,author_uid,author_role,message_type,body,created_at FROM pi_support_ticket_messages WHERE ticket_id=? '+(includeInternal?'':"AND message_type<>'internal_note'")+' ORDER BY created_at ASC,id ASC').bind(ticketId).all();
  const events=includeEvents?await env.DB.prepare('SELECT id,actor_uid,action,from_status,to_status,details_json,created_at FROM pi_support_ticket_events WHERE ticket_id=? ORDER BY created_at ASC,id ASC').bind(ticketId).all():{results:[]};
  return {...ticket,messages:messages.results||[],events:events.results||[]};
}
export async function createSupportTicket(env,actor,input,idempotencyKey=''){
  const title=cleanText(input?.title,121),body=cleanText(input?.body,5001),category=String(input?.category||'other');
  if(title.length<3||title.length>120)return {error:'Tiêu đề phiếu hỗ trợ phải từ 3 đến 120 ký tự.',status:400};
  if(!body||body.length>5000)return {error:'Nội dung phiếu hỗ trợ phải từ 1 đến 5.000 ký tự.',status:400};
  if(!TICKET_CATEGORIES.has(category))return {error:'Nhóm phiếu hỗ trợ không hợp lệ.',status:400};
  const key=cleanText(idempotencyKey,129);
  if(!key)return {error:'Thiếu Idempotency-Key; vui lòng gửi lại yêu cầu với mã chống trùng.',status:400};
  if(key.length>128||!/^[A-Za-z0-9._:-]+$/.test(key))return {error:'Idempotency-Key không hợp lệ hoặc vượt quá 128 ký tự.',status:400};
  const prior=await getIdempotentTicket(env,actor.uid,key);
  if(prior){
    if(prior.title!==title||prior.category!==category||prior.initial_body!==body)return {error:'Idempotency-Key đã được dùng cho nội dung khác.',status:409};
    return {success:true,duplicate:true,ticket:await getSupportTicket(env,prior.id)};
  }
  const nowMonth=new Date().toISOString().slice(0,7).replace('-','');
  const batch=await env.DB.batch([
    env.DB.prepare('INSERT INTO pi_support_tickets(requester_uid,title,category,priority,status,idempotency_key,source)\n      SELECT ?,?,?,\'normal\',\'open\',?,\'dashboard\'\n      WHERE (SELECT COUNT(*) FROM pi_support_tickets WHERE requester_uid=? AND status IN (\'open\',\'assigned\',\'in_progress\',\'waiting_member\',\'waiting_staff\',\'escalated\'))<5\n      ON CONFLICT(requester_uid,idempotency_key) DO NOTHING').bind(actor.uid,title,category,key,actor.uid),
    env.DB.prepare('UPDATE pi_support_tickets SET ticket_number=\'PM-\'||?||\'-\'||printf(\'%06d\',id) WHERE requester_uid=? AND idempotency_key=? AND ticket_number IS NULL').bind(nowMonth,actor.uid,key),
    env.DB.prepare('INSERT INTO pi_support_ticket_messages(ticket_id,author_uid,author_role,message_type,body,idempotency_key)\n      SELECT id,?,?,\'reply\',?,? FROM pi_support_tickets WHERE requester_uid=? AND idempotency_key=?\n        AND NOT EXISTS(SELECT 1 FROM pi_support_ticket_messages WHERE ticket_id=pi_support_tickets.id AND author_uid=? AND idempotency_key=?)')
      .bind(actor.uid,actor.role,body,key,actor.uid,key,actor.uid,key),
    env.DB.prepare('UPDATE pi_support_tickets SET last_message_at=CURRENT_TIMESTAMP,last_message_by_uid=?,updated_at=CURRENT_TIMESTAMP WHERE requester_uid=? AND idempotency_key=? AND last_message_at IS NULL AND changes()=1').bind(actor.uid,actor.uid,key),
    env.DB.prepare('INSERT INTO pi_support_ticket_events(ticket_id,actor_uid,action,from_status,to_status,details_json)\n      SELECT id,?,\'created\',NULL,\'open\',? FROM pi_support_tickets WHERE requester_uid=? AND idempotency_key=? AND changes()=1')
      .bind(actor.uid,JSON.stringify({category,title}),actor.uid,key),
    env.DB.prepare('INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)\n      SELECT ?,?,\'ticket.create\',\'support_ticket\',CAST(id AS TEXT),\'success\',? FROM pi_support_tickets WHERE requester_uid=? AND idempotency_key=? AND changes()=1')
      .bind(actor.uid,actor.role,JSON.stringify({category,title}),actor.uid,key)
  ]);
  const ticket=await getIdempotentTicket(env,actor.uid,key);
  if(!ticket)return {error:'Bạn đã có tối đa 5 phiếu hỗ trợ đang mở. Hãy cập nhật phiếu hiện có trước.',status:429};
  if(ticket.title!==title||ticket.category!==category||ticket.initial_body!==body)return {error:'Idempotency-Key đã được dùng cho nội dung khác.',status:409};
  if(Number(batch[0]?.meta?.changes||0)>0)await applyTicketSlaPolicy(env,ticket.id,category,'normal');
  return {success:true,duplicate:Number(batch[0]?.meta?.changes||0)===0,ticket:await getSupportTicket(env,ticket.id)};
}
export async function addSupportTicketMessage(env,actor,ticketId,input,{internal=false,idempotencyKey=''}={}){
  await evaluateSupportTicketSla(env);
  const body=cleanText(input?.body,5001);
  if(!body)return {error:'Nội dung phản hồi không được để trống.',status:400};
  if(body.length>5000)return {error:'Phản hồi vượt quá 5.000 ký tự.',status:400};
  const key=cleanText(idempotencyKey,129);
  if(!key)return {error:'Thiếu Idempotency-Key; vui lòng gửi lại yêu cầu với mã chống trùng.',status:400};
  if(key.length>128||!/^[A-Za-z0-9._:-]+$/.test(key))return {error:'Idempotency-Key không hợp lệ hoặc vượt quá 128 ký tự.',status:400};
  const ticket=await env.DB.prepare('SELECT * FROM pi_support_tickets WHERE id=?').bind(ticketId).first();
  if(!ticket)return {error:'Không tìm thấy phiếu hỗ trợ.',status:404};
  const prior=await env.DB.prepare('SELECT id,body,message_type FROM pi_support_ticket_messages WHERE ticket_id=? AND author_uid=? AND idempotency_key=?').bind(ticketId,actor.uid,key).first();
  const messageType=internal?'internal_note':'reply';
  if(prior){
    if(prior.body!==body||prior.message_type!==messageType)return {error:'Idempotency-Key đã được dùng cho nội dung khác.',status:409};
    return {success:true,duplicate:true,ticket:await getSupportTicket(env,ticketId,{includeInternal:actor.role!=='member',includeEvents:actor.role!=='member'})};
  }
  if(ticket.status==='closed')return {error:'Phiếu đã đóng; không thể thêm phản hồi.',status:409};
  const from=ticket.status;
  let next=from;
  if(!internal){
    if(actor.role==='member')next=from==='resolved'?'open':'waiting_staff';
    else next='waiting_member';
  }
  const firstResponse=actor.role!=='member'&&!internal&&!ticket.first_response_at;
  if(firstResponse)await env.DB.prepare('UPDATE pi_support_tickets SET sla_breached_at=COALESCE(sla_breached_at,CURRENT_TIMESTAMP) WHERE id=? AND first_response_due_at IS NOT NULL AND first_response_due_at<=CURRENT_TIMESTAMP').bind(ticketId).run();
  // Keep the hourly quota predicate inside this INSERT ... SELECT. A pre-read count is not safe:
  // concurrent replies across different tickets must serialize against the same atomic message write.
  const batch=await env.DB.batch([
    env.DB.prepare('INSERT INTO pi_support_ticket_messages(ticket_id,author_uid,author_role,message_type,body,idempotency_key)\n      SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM pi_support_tickets WHERE id=? AND version=? AND status<>\'closed\')\n        AND (SELECT COUNT(*) FROM pi_support_ticket_messages WHERE author_uid=? AND created_at>=datetime(\'now\',\'-1 hour\'))<20\n      ON CONFLICT(ticket_id,author_uid,idempotency_key) DO NOTHING')
      .bind(ticketId,actor.uid,actor.role,messageType,body,key,ticketId,ticket.version,actor.uid),
    env.DB.prepare('UPDATE pi_support_tickets SET status=?,first_response_at=CASE WHEN ?=1 THEN CURRENT_TIMESTAMP ELSE first_response_at END,\n      resolved_at=CASE WHEN ? IN (\'open\',\'assigned\',\'in_progress\',\'waiting_member\',\'waiting_staff\',\'escalated\') THEN NULL ELSE resolved_at END,\n      last_message_at=CURRENT_TIMESTAMP,last_message_by_uid=?,updated_at=CURRENT_TIMESTAMP,version=version+1\n      WHERE id=? AND version=? AND changes()=1')
      .bind(next,firstResponse?1:0,next,actor.uid,ticketId,ticket.version),
    env.DB.prepare('INSERT INTO pi_support_ticket_events(ticket_id,actor_uid,action,from_status,to_status,details_json)\n      SELECT ?,?,?,?, ?,json_object(\'message_id\',(SELECT id FROM pi_support_ticket_messages WHERE ticket_id=? AND author_uid=? AND idempotency_key=?)) WHERE changes()=1')
      .bind(ticketId,actor.uid,internal?'internal_note_added':'message_added',from,next,ticketId,actor.uid,key),
    env.DB.prepare('INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)\n      SELECT ?,?,?,\'support_ticket\',?,\'success\',json_object(\'message_id\',(SELECT id FROM pi_support_ticket_messages WHERE ticket_id=? AND author_uid=? AND idempotency_key=?)) WHERE changes()=1')
      .bind(actor.uid,actor.role,internal?'ticket.internal_note':'ticket.reply',String(ticketId),ticketId,actor.uid,key)
  ]);
  if(Number(batch[0]?.meta?.changes||0)===0){
    const duplicate=await env.DB.prepare('SELECT id,body,message_type FROM pi_support_ticket_messages WHERE ticket_id=? AND author_uid=? AND idempotency_key=?').bind(ticketId,actor.uid,key).first();
    if(duplicate){
      if(duplicate.body!==body||duplicate.message_type!==messageType)return {error:'Idempotency-Key đã được dùng cho nội dung khác.',status:409};
      return {success:true,duplicate:true,ticket:await getSupportTicket(env,ticketId,{includeInternal:actor.role!=='member',includeEvents:actor.role!=='member'})};
    }
    const quota=await env.DB.prepare('SELECT COUNT(*) AS total FROM pi_support_ticket_messages WHERE author_uid=? AND created_at>=datetime(\'now\',\'-1 hour\')').bind(actor.uid).first();
    if(Number(quota?.total||0)>=20)return {error:'Bạn đã đạt giới hạn 20 phản hồi mỗi giờ.',status:429};
    return {error:'Phiếu đã được thay đổi đồng thời; vui lòng tải lại trước khi phản hồi.',status:409};
  }
  await syncTicketSlaPause(env,ticketId,from,next,ticket.sla_policy_id);
  if(from==='resolved'&&next==='open')await applyTicketSlaPolicy(env,ticketId,ticket.category,ticket.priority);
  return {success:true,duplicate:false,ticket:await getSupportTicket(env,ticketId,{includeInternal:actor.role!=='member',includeEvents:actor.role!=='member'})};
}
export async function updateSupportTicket(env,actor,ticketId,changes){
  await evaluateSupportTicketSla(env);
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
  const closedAt=nextStatus==='closed'?(ticket.closed_at||new Date().toISOString()):(nextStatus==='open'?null:ticket.closed_at);
  const details={priority_before:ticket.priority,priority_after:nextPriority,assigned_staff_before:ticket.assigned_staff_uid,assigned_staff_after:nextStaff,assigned_team_before:ticket.assigned_team_id,assigned_team_after:nextTeam};
  const batch=await env.DB.batch([
    env.DB.prepare('UPDATE pi_support_tickets SET status=?,priority=?,assigned_staff_uid=?,assigned_team_id=?,\n      assigned_by_uid=CASE WHEN ?=1 THEN ? ELSE assigned_by_uid END,\n      resolved_at=?,closed_at=?,updated_at=CURRENT_TIMESTAMP,version=version+1 WHERE id=? AND version=?')
      .bind(nextStatus,nextPriority,nextStaff,nextTeam,assignmentChanged?1:0,actor.uid,resolvedAt,closedAt,ticketId,ticket.version),
    env.DB.prepare('INSERT INTO pi_support_ticket_events(ticket_id,actor_uid,action,from_status,to_status,details_json)\n      SELECT ?,? ,\'ticket_updated\',?,?,? WHERE changes()=1')
      .bind(ticketId,actor.uid,ticket.status,nextStatus,JSON.stringify(details)),
    env.DB.prepare('INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)\n      SELECT ?,?,\'ticket.update\',\'support_ticket\',?,\'success\',? WHERE changes()=1')
      .bind(actor.uid,actor.role,String(ticketId),JSON.stringify({status:nextStatus,priority:nextPriority,assigned_staff_uid:nextStaff,assigned_team_id:nextTeam}))
  ]);
  if(Number(batch[0]?.meta?.changes||0)===0)return {error:'Phiếu đã được thay đổi đồng thời; vui lòng tải lại trước khi cập nhật.',status:409};
  await syncTicketSlaPause(env,ticketId,ticket.status,nextStatus,ticket.sla_policy_id);
  if(nextPriority!==ticket.priority)await applyTicketSlaPolicy(env,ticketId,ticket.category,nextPriority,nextStatus==='waiting_member');
  else if(['resolved','closed'].includes(ticket.status)&&nextStatus==='open')await applyTicketSlaPolicy(env,ticketId,ticket.category,nextPriority);
  return {success:true,ticket:await getSupportTicket(env,ticketId,{includeInternal:true,includeEvents:true})};
}
export function ticketIsActive(status){return ACTIVE_STATUSES.includes(status)}
