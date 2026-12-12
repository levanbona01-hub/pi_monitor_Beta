const TEMPLATE_VARIABLES = new Set(['wallet_name','effects_inserted','notification_title','notification_body','created_at']);
const ALLOWED_TAGS = /<\/?(?:b|strong|i|em|u|ins|s|strike|del|code|pre)>/gi;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

async function sha256(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(x => x.toString(16).padStart(2,'0')).join('');
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function cleanText(value, max=500) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
}
function validateTemplate(value) {
  const body = String(value ?? '');
  if (!body.trim() || body.length > 3500) throw new Error('Nội dung mẫu phải có 1–3.500 ký tự.');
  const placeholders = [...body.matchAll(/{{\\s*([a-z_]+)\\s*}}/g)].map(x=>x[1]);
  if (placeholders.some(x=>!TEMPLATE_VARIABLES.has(x))) throw new Error('Mẫu chứa biến không nằm trong allowlist.');
  if (/[{}]/.test(body.replace(/{{\\s*[a-z_]+\\s*}}/g,''))) throw new Error('Cú pháp biến trong mẫu không hợp lệ.');
  const stripped = body.replace(ALLOWED_TAGS,'');
  if (/[<>]/.test(stripped)) throw new Error('Mẫu chỉ được dùng các thẻ định dạng Telegram được hỗ trợ: b, i, u, s, code, pre.');
  const stack=[];
  for (const tag of body.match(/<\/?(?:b|strong|i|em|u|ins|s|strike|del|code|pre)>/gi)||[]) {
    const name=tag.replace(/[<>/]/g,'').toLowerCase();
    if (tag.startsWith('</')) {
      if (stack.pop()!==name) throw new Error('Thẻ định dạng trong mẫu chưa được đóng đúng.');
    } else stack.push(name);
  }
  if (stack.length) throw new Error('Thẻ định dạng trong mẫu chưa được đóng đúng.');
  return {body, placeholders:[...new Set(placeholders)]};
}
function renderTemplate(template, data, notification) {
  const values = {
    wallet_name: escapeHtml(data.wallet_name || 'Wallet'),
    effects_inserted: String(Math.max(0,Math.floor(Number(data.effects_inserted)||0))),
    notification_title: escapeHtml(notification.title || ''),
    notification_body: escapeHtml(notification.body || ''),
    created_at: escapeHtml(notification.created_at || '')
  };
  return String(template || '').replace(/{{\s*([a-z_]+)\s*}}/g,(_,key)=>values[key] ?? '');
}
function randomCode() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map(x=>CODE_ALPHABET[x % CODE_ALPHABET.length]).join('');
}
function json(data,status=200) {
  return new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8'}});
}
function isEnabled(value) {
  return ['1','true','yes','on'].includes(String(value ?? '').trim().toLowerCase());
}

export async function createTelegramLinkCode(env, uid) {
  const rate = await env.DB.prepare(`SELECT COUNT(*) AS total FROM pi_telegram_link_codes
    WHERE uid=? AND created_at>=datetime('now','-10 minutes')`).bind(uid).first();
  if (Number(rate?.total||0) >= 3) return {error:'Bạn đã yêu cầu quá nhiều mã. Vui lòng thử lại sau 10 phút.',status:429};
  const code = randomCode();
  const codeHash = await sha256(code);
  const expiresAt = new Date(Date.now()+10*60*1000).toISOString().slice(0,19).replace('T',' ');
  await env.DB.prepare('UPDATE pi_telegram_link_codes SET invalidated_at=CURRENT_TIMESTAMP WHERE uid=? AND consumed_at IS NULL AND invalidated_at IS NULL').bind(uid).run();
  await env.DB.prepare('INSERT INTO pi_telegram_link_codes(uid,code_hash,expires_at) VALUES(?,?,?)').bind(uid,codeHash,expiresAt).run();
  return {code,expires_at:expiresAt};
}

export async function getTelegramLinkStatus(env, uid) {
  const link = await env.DB.prepare('SELECT telegram_username,linked_at,updated_at FROM pi_telegram_links WHERE uid=?').bind(uid).first();
  const pending = await env.DB.prepare(`SELECT expires_at FROM pi_telegram_link_codes
    WHERE uid=? AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at>CURRENT_TIMESTAMP
    ORDER BY id DESC LIMIT 1`).bind(uid).first();
  return {linked:!!link,telegram_username:link?.telegram_username||'',linked_at:link?.linked_at||null,pending_expires_at:pending?.expires_at||null};
}

export async function unlinkTelegram(env, uid) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM pi_telegram_links WHERE uid=?').bind(uid),
    env.DB.prepare('UPDATE pi_telegram_link_codes SET invalidated_at=CURRENT_TIMESTAMP WHERE uid=? AND consumed_at IS NULL AND invalidated_at IS NULL').bind(uid),
    env.DB.prepare("UPDATE pi_telegram_outbox SET status='dead',chat_id='',locked_until=NULL,last_error='Telegram link removed by account owner' WHERE uid=? AND status IN ('pending','retry')").bind(uid)
  ]);
  return {success:true};
}

export async function handleTelegramWebhook(request, env) {
  const secret = String(env.TELEGRAM_WEBHOOK_SECRET || '');
  if (!secret || request.headers.get('X-Telegram-Bot-Api-Secret-Token') !== secret) return json({ok:false},401);
  const botToken = String(env.TELEGRAM_BOT_TOKEN || '');
  if (!botToken) return json({ok:false},503);
  let update;
  try { update = await request.json(); } catch { return json({ok:true}); }
  const message = update?.message;
  const chatId = message?.chat?.id;
  const text = String(message?.text || '').trim();
  const match = text.match(/^\/start\s+([A-Z2-9]{12})$/i);
  if (!chatId || !match) return json({ok:true});
  const codeHash = await sha256(match[1].toUpperCase());
  const code = await env.DB.prepare(`SELECT id,uid FROM pi_telegram_link_codes
    WHERE code_hash=? AND consumed_at IS NULL AND invalidated_at IS NULL
      AND expires_at>CURRENT_TIMESTAMP AND attempts<5 ORDER BY id DESC LIMIT 1`).bind(codeHash).first();
  if (!code) return json({ok:true});
  try {
    const results=await env.DB.batch([
      env.DB.prepare(`UPDATE pi_telegram_link_codes SET consumed_at=CURRENT_TIMESTAMP
        WHERE id=? AND consumed_at IS NULL AND invalidated_at IS NULL AND expires_at>CURRENT_TIMESTAMP AND attempts<5`).bind(code.id),
      env.DB.prepare(`INSERT INTO pi_telegram_links(uid,chat_id,telegram_username,linked_at,updated_at)
        SELECT ?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP WHERE changes()=1
        ON CONFLICT(uid) DO UPDATE SET chat_id=excluded.chat_id,telegram_username=excluded.telegram_username,
          linked_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP`)
        .bind(code.uid,String(chatId),cleanText(message?.from?.username,64))
    ]);
    if (Number(results[0]?.meta?.changes||0)!==1) return json({ok:true});
  } catch (error) {
    await env.DB.prepare('UPDATE pi_telegram_link_codes SET attempts=MIN(5,attempts+1) WHERE id=? AND consumed_at IS NULL').bind(code.id).run();
    console.warn('[PiMonitor Telegram] link attempt rejected',String(error?.message||error).slice(0,160));
  }
  return json({ok:true});
}

export async function enqueueTelegramForNotification(env, sourceKey) {
  const setting = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='telegram_enabled'").first();
  if (!isEnabled(setting?.setting_value)) return {queued:0};
  const result = await env.DB.prepare(`INSERT OR IGNORE INTO pi_telegram_outbox(uid,notification_id,chat_id,template_id,status,next_attempt_at)
    SELECT n.uid,n.id,l.chat_id,t.id,'pending',CURRENT_TIMESTAMP
    FROM pi_member_notifications n
    INNER JOIN pi_telegram_links l ON l.uid=n.uid
    INNER JOIN pi_member_notification_preferences p ON p.uid=n.uid AND p.channel='telegram' AND p.enabled=1
    INNER JOIN pi_auth_members m ON m.uid=n.uid AND m.status='active'
    INNER JOIN pi_notification_templates t ON t.template_key=n.notification_type AND t.channel='telegram' AND t.is_active=1
    WHERE n.source_key=?`).bind(sourceKey).run();
  return {queued:Number(result.meta?.changes||0)};
}

export async function processTelegramOutbox(env, fetcher=fetch, limit=20) {
  const token = String(env.TELEGRAM_BOT_TOKEN || '');
  if (!token) return {processed:0,skipped:'TELEGRAM_BOT_TOKEN is not configured'};
  const setting = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='telegram_enabled'").first();
  if (!isEnabled(setting?.setting_value)) return {processed:0,skipped:'Telegram delivery is disabled'};
  const rows = await env.DB.prepare(`SELECT q.id,q.uid,q.chat_id,q.template_id,q.attempts,n.title,n.body,n.data_json,n.created_at,
      t.title_template,t.body_template
    FROM pi_telegram_outbox q
    JOIN pi_member_notifications n ON n.id=q.notification_id AND n.uid=q.uid
    JOIN pi_notification_templates t ON t.id=q.template_id
    WHERE (q.status IN ('pending','retry') AND q.next_attempt_at<=CURRENT_TIMESTAMP)
       OR (q.status='sending' AND q.locked_until<=CURRENT_TIMESTAMP)
    ORDER BY q.id ASC LIMIT ?`).bind(Math.max(1,Math.min(50,Number(limit)||20))).all();
  let processed=0;
  for (const row of rows.results||[]) {
    const claim = await env.DB.prepare(`UPDATE pi_telegram_outbox SET status='sending',attempts=attempts+1,
      locked_until=datetime('now','+2 minutes'),last_error=NULL
      WHERE id=? AND ((status IN ('pending','retry') AND next_attempt_at<=CURRENT_TIMESTAMP)
        OR (status='sending' AND locked_until<=CURRENT_TIMESTAMP))`).bind(row.id).run();
    if (Number(claim.meta?.changes||0)!==1) continue;
    processed++;
    const data = (()=>{try{return JSON.parse(row.data_json||'{}')}catch{return {}}})();
    const title = renderTemplate(row.title_template,data,row);
    const body = renderTemplate(row.body_template,data,row);
    const message = (title ? '<b>'+title+'</b>\n' : '') + body;
    try {
      const response = await fetcher('https://api.telegram.org/bot'+token+'/sendMessage',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({chat_id:row.chat_id,text:message,parse_mode:'HTML',disable_web_page_preview:true})
      });
      let payload={}; try{payload=await response.json()}catch{}
      if (response.ok && payload.ok) {
        await env.DB.prepare(`UPDATE pi_telegram_outbox SET status='sent',sent_at=CURRENT_TIMESTAMP,
          telegram_message_id=?,locked_until=NULL,last_error=NULL WHERE id=? AND status='sending'`)
          .bind(String(payload.result?.message_id||''),row.id).run();
      } else {
        const code=Number(payload.error_code||response.status||0);
        const retryAfterRaw=Number(payload.parameters?.retry_after)||0;
        const attempts=Number(row.attempts||0)+1;
        const permanent=[400,401,403,404].includes(code);
        const dead=permanent||attempts>=8;
        const delay=retryAfterRaw>0?Math.max(1,Math.min(3600,retryAfterRaw)):Math.min(21600,30*Math.pow(2,Math.min(10,attempts-1)));
        await env.DB.prepare(`UPDATE pi_telegram_outbox SET status=?,next_attempt_at=datetime('now',?),locked_until=NULL,last_error=?
          WHERE id=? AND status='sending'`)
          .bind(dead?'dead':'retry','+'+delay+' seconds',cleanText(payload.description||('Telegram HTTP '+code),500),row.id).run();
      }
    } catch (error) {
      const attempts=Number(row.attempts||0)+1, dead=attempts>=8;
      const delay=Math.min(21600,30*Math.pow(2,Math.min(10,attempts-1)));
      await env.DB.prepare(`UPDATE pi_telegram_outbox SET status=?,next_attempt_at=datetime('now',?),locked_until=NULL,last_error=?
        WHERE id=? AND status='sending'`)
        .bind(dead?'dead':'retry','+'+delay+' seconds',cleanText(error?.message||error,500),row.id).run();
    }
  }
  return {processed};
}

export async function listNotificationTemplates(env) {
  const result=await env.DB.prepare(`SELECT id,template_key,channel,version,title_template,body_template,variables_json,
    is_active,created_by_uid,created_at FROM pi_notification_templates ORDER BY template_key,version DESC`).all();
  return result.results||[];
}
export async function saveNotificationTemplate(env, actor, input) {
  const key=cleanText(input.template_key,80);
  if (!/^[a-z][a-z0-9_.-]{2,79}$/i.test(key)) return {error:'Mã mẫu không hợp lệ.',status:400};
  const validated=validateTemplate(input.body_template);
  const title=cleanText(input.title_template,200);
  const latest=await env.DB.prepare("SELECT MAX(version) AS version FROM pi_notification_templates WHERE template_key=? AND channel='telegram'").bind(key).first();
  const version=Number(latest?.version||0)+1;
  const results=await env.DB.batch([
    env.DB.prepare("UPDATE pi_notification_templates SET is_active=0 WHERE template_key=? AND channel='telegram'").bind(key),
    env.DB.prepare(`INSERT INTO pi_notification_templates(template_key,channel,version,title_template,body_template,variables_json,is_active,created_by_uid)
      VALUES(?,'telegram',?,?,?,?,1,?)`)
      .bind(key,version,title,validated.body,JSON.stringify(validated.placeholders),actor.uid)
  ]);
  return {template_id:Number(results[1]?.meta?.last_row_id||0),version};
}

export async function activateNotificationTemplate(env, id) {
  const row=await env.DB.prepare("SELECT id,template_key FROM pi_notification_templates WHERE id=? AND channel='telegram'").bind(id).first();
  if(!row) return {error:'Không tìm thấy phiên bản mẫu.',status:404};
  await env.DB.batch([
    env.DB.prepare("UPDATE pi_notification_templates SET is_active=0 WHERE template_key=? AND channel='telegram'").bind(row.template_key),
    env.DB.prepare('UPDATE pi_notification_templates SET is_active=1 WHERE id=?').bind(id)
  ]);
  return {success:true,template_id:Number(id)};
}
export async function notificationDeliveryReport(env, limit=100) {
  const rows=await env.DB.prepare(`SELECT q.id,q.uid,q.notification_id,q.status,q.attempts,q.next_attempt_at,
    q.last_error,q.telegram_message_id,q.created_at,q.sent_at,n.title
    FROM pi_telegram_outbox q JOIN pi_member_notifications n ON n.id=q.notification_id
    ORDER BY q.id DESC LIMIT ?`).bind(Math.max(1,Math.min(200,Number(limit)||100))).all();
  const counts=await env.DB.prepare("SELECT status,COUNT(*) AS total FROM pi_telegram_outbox GROUP BY status").all();
  return {deliveries:rows.results||[],counts:counts.results||[]};
}
