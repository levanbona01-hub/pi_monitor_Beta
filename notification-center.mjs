import { enqueuePushForNotification } from './web-push.mjs';
const TEMPLATE_VARIABLES = new Set(['wallet_name','effects_inserted','notification_title','notification_body','created_at','total_events','total_effects','wallet_summary']);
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

export async function createSystemAnnouncement(env, actor, input={}) {
  const title=cleanText(input.title,120);
  const body=cleanText(input.body,2000);
  if(!title||!body)return {error:'Tiêu đề và nội dung thông báo hệ thống là bắt buộc.',status:400};
  const announcementId=crypto.randomUUID();
  const sourceKey='system.announcement:'+announcementId;
  const data={event:'system.announcement',announcement_id:announcementId,created_by_uid:String(actor?.uid||'')};
  const result=await env.DB.prepare(`INSERT INTO pi_member_notifications
    (uid,notification_type,title,body,severity,data_json,source_key)
    SELECT uid,'system.announcement',?,?,'info',?,?
    FROM pi_auth_members WHERE status='active' AND role IN ('owner','admin','staff','member')`)
    .bind(title,body,JSON.stringify(data),sourceKey).run();
  const recipients=Number(result.meta?.changes||0);
  if(recipients>0){await enqueueTelegramForNotification(env,sourceKey);await enqueuePushForNotification(env,sourceKey);}
  return {success:true,announcement_id:announcementId,recipients};
}

export async function createSecurityAlert(env, uid, input={}) {
  const target=cleanText(uid,200);
  const sourceKey=cleanText(input.sourceKey,200);
  const title=cleanText(input.title||'Cảnh báo bảo mật',120);
  const body=cleanText(input.body,1000);
  const severity=['info','success','warning','critical'].includes(input.severity)?input.severity:'warning';
  if(!target||!sourceKey||!body)return {created:false,error:'Security notification payload is incomplete.'};
  const data=input.data&&typeof input.data==='object'&&!Array.isArray(input.data)?input.data:{};
  const result=await env.DB.prepare(`INSERT OR IGNORE INTO pi_member_notifications
    (uid,notification_type,title,body,severity,data_json,source_key)
    VALUES(?,'security.alert',?,?,?,?,?)`)
    .bind(target,title,body,severity,JSON.stringify(data),sourceKey).run();
  const created=Number(result.meta?.changes||0)===1;
  if(created){await enqueueTelegramForNotification(env,sourceKey);await enqueuePushForNotification(env,sourceKey);}
  return {created,notification_id:created?Number(result.meta?.last_row_id||0):null};
}
function validateTemplate(value) {
  const body = String(value ?? '');
  if (!body.trim() || body.length > 3000) throw new Error('Nội dung mẫu phải có 1–3.000 ký tự.');
  const placeholders = [...body.matchAll(/{{\s*([a-z_]+)\s*}}/g)].map(x=>x[1]);
  if (placeholders.some(x=>!TEMPLATE_VARIABLES.has(x))) throw new Error('Mẫu chứa biến không nằm trong allowlist.');
  if (/[{}]/.test(body.replace(/{{\s*[a-z_]+\s*}}/g,''))) throw new Error('Cú pháp biến trong mẫu không hợp lệ.');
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
    wallet_name: escapeHtml(String(data.wallet_name || 'Wallet').slice(0,120)),
    effects_inserted: String(Math.max(0,Math.floor(Number(data.effects_inserted)||0))),
    notification_title: escapeHtml(notification.title || ''),
    notification_body: escapeHtml(String(notification.body || '').slice(0,500)),
    created_at: escapeHtml(notification.created_at || ''),
    total_events: String(Math.max(0,Math.floor(Number(data.total_events)||0))),
    total_effects: String(Math.max(0,Math.floor(Number(data.total_effects)||0))),
    wallet_summary: String(data.wallet_summary || '')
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

function sqliteTimestamp(ms=Date.now()) {
  return new Date(ms).toISOString().slice(0,19).replace('T',' ');
}
function localDateParts(ms,timeZone) {
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).formatToParts(new Date(ms));
  return Object.fromEntries(parts.filter(p=>p.type!=='literal').map(p=>[p.type,Number(p.value)]));
}
function utcForLocalDate(year,month,day,hour,timeZone) {
  const target=Date.UTC(year,month-1,day,hour,0,0);
  let guess=target;
  for(let i=0;i<3;i++){
    const p=localDateParts(guess,timeZone);
    const represented=Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute,p.second);
    guess+=target-represented;
  }
  return guess;
}
function nextDailyAt(timeZone,hour) {
  const now=Date.now();
  const p=localDateParts(now,timeZone);
  let target=utcForLocalDate(p.year,p.month,p.day,hour,timeZone);
  if(target<=now){
    const next=new Date(Date.UTC(p.year,p.month-1,p.day+1));
    target=utcForLocalDate(next.getUTCFullYear(),next.getUTCMonth()+1,next.getUTCDate(),hour,timeZone);
  }
  return sqliteTimestamp(target);
}
function validTimeZone(value) {
  try { new Intl.DateTimeFormat('en-US',{timeZone:value}).format(new Date()); return true; }
  catch { return false; }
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
    env.DB.prepare("UPDATE pi_telegram_outbox SET status='dead',chat_id='',locked_until=NULL,last_error='Telegram link removed by account owner' WHERE uid=? AND status IN ('pending','retry','sending')").bind(uid)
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
  if (message?.chat?.type !== 'private') return json({ok:true});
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
        .bind(code.uid,String(chatId),cleanText(message?.from?.username,64)),
      env.DB.prepare(`UPDATE pi_telegram_outbox SET status='dead',chat_id='',locked_until=NULL,
        last_error='Telegram Chat ID changed; pending message suppressed'
        WHERE uid=? AND chat_id<>? AND status IN ('pending','retry','sending')
          AND EXISTS (SELECT 1 FROM pi_telegram_links WHERE uid=? AND chat_id=?)`)
        .bind(code.uid,String(chatId),code.uid,String(chatId))
    ]);
    if (Number(results[0]?.meta?.changes||0)!==1) return json({ok:true});
  } catch (error) {
    await env.DB.prepare('UPDATE pi_telegram_link_codes SET attempts=MIN(5,attempts+1) WHERE id=? AND consumed_at IS NULL').bind(code.id).run();
    console.warn('[PiMonitor Telegram] link attempt rejected',String(error?.message||error).slice(0,160));
  }
  return json({ok:true});
}

export async function getNotificationSettings(env,uid) {
  const row=await env.DB.prepare('SELECT delivery_mode,batch_minutes,daily_report_hour,timezone,report_format,updated_at FROM pi_member_notification_settings WHERE uid=?').bind(uid).first();
  const global=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='notification_batch_minutes_default'").first();
  const defaultBatch=Math.max(1,Math.min(60,Number(global?.setting_value)||5));
  return row||{delivery_mode:'batch',batch_minutes:defaultBatch,daily_report_hour:9,timezone:'Asia/Ho_Chi_Minh',report_format:'compact',updated_at:null};
}
export async function saveNotificationSettings(env,uid,input) {
  const current=await getNotificationSettings(env,uid);
  const mode=input.delivery_mode===undefined?current.delivery_mode:String(input.delivery_mode);
  const batch= input.batch_minutes===undefined?Number(current.batch_minutes):Number(input.batch_minutes);
  const hour= input.daily_report_hour===undefined?Number(current.daily_report_hour):Number(input.daily_report_hour);
  const timezone=input.timezone===undefined?String(current.timezone):String(input.timezone);
  const format=input.report_format===undefined?String(current.report_format):String(input.report_format);
  if(!['instant','batch','daily'].includes(mode))return {error:'Kiểu lịch gửi không hợp lệ.',status:400};
  if(!Number.isInteger(batch)||batch<1||batch>60)return {error:'Khoảng gom nhóm phải từ 1 đến 60 phút.',status:400};
  if(!Number.isInteger(hour)||hour<0||hour>23)return {error:'Giờ báo cáo phải từ 0 đến 23.',status:400};
  if(!validTimeZone(timezone))return {error:'Múi giờ IANA không hợp lệ.',status:400};
  if(!['compact','detailed'].includes(format))return {error:'Định dạng báo cáo không hợp lệ.',status:400};
  await env.DB.prepare(`INSERT INTO pi_member_notification_settings(uid,delivery_mode,batch_minutes,daily_report_hour,timezone,report_format,updated_at)
    VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(uid) DO UPDATE SET delivery_mode=excluded.delivery_mode,batch_minutes=excluded.batch_minutes,
      daily_report_hour=excluded.daily_report_hour,timezone=excluded.timezone,report_format=excluded.report_format,updated_at=CURRENT_TIMESTAMP`)
    .bind(uid,mode,batch,hour,timezone,format).run();
  return {success:true,...await getNotificationSettings(env,uid)};
}

export async function createDailyDigests(env, now=Date.now()) {
  const telegramSetting=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='telegram_enabled'").first();
  const telegramEnabled=isEnabled(telegramSetting?.setting_value);
  const users=await env.DB.prepare(`SELECT s.uid,s.daily_report_hour,s.timezone,s.report_format,
      CASE WHEN p.uid IS NOT NULL THEN l.chat_id ELSE NULL END AS chat_id,
      CASE WHEN p.uid IS NOT NULL THEN t.id ELSE NULL END AS template_id
    FROM pi_member_notification_settings s
    INNER JOIN pi_auth_members m ON m.uid=s.uid AND m.status='active'
    LEFT JOIN pi_telegram_links l ON l.uid=s.uid
    LEFT JOIN pi_member_notification_preferences p ON p.uid=s.uid AND p.channel='telegram' AND p.enabled=1
    LEFT JOIN pi_notification_templates t ON t.template_key='wallet.digest' AND t.channel='telegram' AND t.is_active=1
    WHERE s.delivery_mode='daily'
      AND COALESCE((SELECT enabled FROM pi_member_notification_event_preferences ep WHERE ep.uid=s.uid AND ep.event_type='wallet.digest'),1)=1
      AND (COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=s.uid),'all')='all'
        OR EXISTS (SELECT 1 FROM pi_member_notification_wallets nw WHERE nw.uid=s.uid
          AND nw.wallet_id IN (SELECT CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER)
            FROM pi_member_notifications n WHERE n.uid=s.uid AND n.notification_type='wallet.activity') AND nw.enabled=1))`).all();
  let created=0;
  const pushSources=new Set();
  for(const user of users.results||[]){
    const timezone=validTimeZone(user.timezone)?user.timezone:'Asia/Ho_Chi_Minh';
    const local=localDateParts(now,timezone);
    if(local.hour<Number(user.daily_report_hour||0))continue;
    const reportDate=[local.year,String(local.month).padStart(2,'0'),String(local.day).padStart(2,'0')].join('-');
    const exists=await env.DB.prepare('SELECT id,notification_id FROM pi_notification_report_snapshots WHERE uid=? AND report_date=?').bind(user.uid,reportDate).first();
    if(exists){
      if(exists.notification_id&&telegramEnabled&&user.chat_id&&user.template_id){
        await env.DB.prepare(`INSERT OR IGNORE INTO pi_telegram_outbox(uid,notification_id,chat_id,template_id,status,next_attempt_at)
          VALUES(?,?,?,?,'pending',CURRENT_TIMESTAMP)`).bind(user.uid,exists.notification_id,user.chat_id,user.template_id).run();
      }
      pushSources.add('wallet-digest:'+reportDate);
      continue;
    }
    const previous=await env.DB.prepare('SELECT MAX(last_notification_id) AS last_id FROM pi_notification_report_snapshots WHERE uid=?').bind(user.uid).first();
    const events=await env.DB.prepare(`SELECT id,title,body,data_json,created_at FROM pi_member_notifications
      WHERE uid=? AND notification_type='wallet.activity' AND id>COALESCE(?,0)
        AND created_at>=datetime('now','-48 hours')
        AND EXISTS (SELECT 1 FROM pi_member_wallet_access ma
          WHERE ma.uid=pi_member_notifications.uid
            AND ma.wallet_id=CAST(json_extract(pi_member_notifications.data_json,'$.wallet_id') AS INTEGER))
        AND (COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=pi_member_notifications.uid),'all')='all'
          OR EXISTS (SELECT 1 FROM pi_member_notification_wallets nw WHERE nw.uid=pi_member_notifications.uid
            AND nw.wallet_id=CAST(json_extract(pi_member_notifications.data_json,'$.wallet_id') AS INTEGER) AND nw.enabled=1))
      ORDER BY id ASC LIMIT 500`).bind(user.uid,previous?.last_id||0).all();
    if(!(events.results||[]).length)continue;
    const wallets=new Map(),walletIds=new Set();let totalEffects=0;
    for(const event of events.results){
      let data={};try{data=JSON.parse(event.data_json||'{}')}catch{}
      const walletId=Number(data.wallet_id);
      if(Number.isSafeInteger(walletId)&&walletId>0)walletIds.add(walletId);
      const name=cleanText(data.wallet_name||'Wallet',120);
      const effects=Math.max(0,Math.floor(Number(data.effects_inserted)||0));
      totalEffects+=effects;
      const item=wallets.get(name)||{events:0,effects:0};
      item.events++;item.effects+=effects;wallets.set(name,item);
    }
    const walletSummary=[...wallets.entries()].map(([name,item])=>{
      const safe=escapeHtml(name);
      return user.report_format==='detailed'
        ? '• <b>'+safe+'</b>: '+item.events+' sự kiện, '+item.effects+' biến động'
        : '• <b>'+safe+'</b>: '+item.effects+' biến động';
    }).join('\n');
    if(!walletIds.size)continue;
    const snapshot={report_date:reportDate,total_events:events.results.length,total_effects:totalEffects,
      report_format:user.report_format,wallet_ids:[...walletIds].sort((a,b)=>a-b),
      wallets:[...wallets.entries()].map(([wallet_name,stats])=>({wallet_name,...stats})),wallet_summary:walletSummary};
    const sourceKey='wallet-digest:'+reportDate;
    const body='Báo cáo ngày '+reportDate+': '+events.results.length+' sự kiện, '+totalEffects+' biến động.';
    await env.DB.prepare(`INSERT OR IGNORE INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES(?,'wallet.digest','Báo cáo Wallet hằng ngày',?,'info',?,?)`)
      .bind(user.uid,body,JSON.stringify(snapshot),sourceKey).run();
    const notification=await env.DB.prepare('SELECT id FROM pi_member_notifications WHERE uid=? AND source_key=?').bind(user.uid,sourceKey).first();
    if(!notification)continue;
    await env.DB.prepare(`INSERT OR IGNORE INTO pi_notification_report_snapshots(uid,report_date,notification_id,first_notification_id,last_notification_id,total_events,total_effects,report_format,snapshot_json)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .bind(user.uid,reportDate,notification.id,events.results[0].id,events.results[events.results.length-1].id,
        events.results.length,totalEffects,user.report_format,JSON.stringify(snapshot)).run();
    if(telegramEnabled&&user.chat_id&&user.template_id){
      await env.DB.prepare(`INSERT OR IGNORE INTO pi_telegram_outbox(uid,notification_id,chat_id,template_id,status,next_attempt_at)
        VALUES(?,?,?,?,'pending',CURRENT_TIMESTAMP)`).bind(user.uid,notification.id,user.chat_id,user.template_id).run();
    }
    pushSources.add(sourceKey);
    created++;
  }
  for(const sourceKey of pushSources) await enqueuePushForNotification(env,sourceKey);
  return {created};
}
export async function getDailyReportSnapshots(env,uid,limit=30) {
  const result=await env.DB.prepare(`SELECT report_date,total_events,total_effects,report_format,created_at,delivered_at,snapshot_json
    FROM pi_notification_report_snapshots r WHERE uid=?
      AND COALESCE((SELECT ep.enabled FROM pi_member_notification_event_preferences ep
        WHERE ep.uid=r.uid AND ep.event_type='wallet.digest'),1)=1
      AND COALESCE((SELECT p.enabled FROM pi_member_notification_preferences p
        WHERE p.uid=r.uid AND p.channel='in_app'),1)=1
      AND json_type(r.snapshot_json,'$.wallet_ids')='array'
      AND json_array_length(r.snapshot_json,'$.wallet_ids')>0
      AND NOT EXISTS (SELECT 1 FROM json_each(r.snapshot_json,'$.wallet_ids') dw
        WHERE NOT EXISTS (SELECT 1 FROM pi_member_wallet_access ma
          WHERE ma.uid=r.uid AND ma.wallet_id=CAST(dw.value AS INTEGER))
          OR (COALESCE((SELECT ws.wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=r.uid),'all')='selected'
            AND NOT EXISTS (SELECT 1 FROM pi_member_notification_wallets nw
              WHERE nw.uid=r.uid AND nw.wallet_id=CAST(dw.value AS INTEGER) AND nw.enabled=1)))
    ORDER BY report_date DESC LIMIT ?`)
    .bind(uid,Math.max(1,Math.min(100,Number(limit)||30))).all();
  return result.results||[];
}

export async function enqueueTelegramForNotification(env, sourceKey) {
  const setting = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='telegram_enabled'").first();
  if (!isEnabled(setting?.setting_value)) return {queued:0};
  const candidates=await env.DB.prepare(`SELECT n.uid,n.id AS notification_id,n.notification_type,l.chat_id,t.id AS template_id,
      COALESCE(s.delivery_mode,'batch') AS delivery_mode,
      COALESCE(s.batch_minutes,CAST((SELECT setting_value FROM app_settings WHERE setting_key='notification_batch_minutes_default') AS INTEGER),5) AS batch_minutes,
      COALESCE(s.daily_report_hour,9) AS daily_report_hour,
      COALESCE(s.timezone,'Asia/Ho_Chi_Minh') AS timezone
    FROM pi_member_notifications n
    INNER JOIN pi_telegram_links l ON l.uid=n.uid
    INNER JOIN pi_member_notification_preferences p ON p.uid=n.uid AND p.channel='telegram' AND p.enabled=1
    INNER JOIN pi_auth_members m ON m.uid=n.uid AND (m.status='active' OR n.notification_type='security.alert')
    INNER JOIN pi_notification_templates t ON t.template_key=n.notification_type AND t.channel='telegram' AND t.is_active=1
    LEFT JOIN pi_member_notification_settings s ON s.uid=n.uid
    LEFT JOIN pi_member_notification_event_preferences ep ON ep.uid=n.uid AND ep.event_type=n.notification_type
    WHERE n.source_key=? AND COALESCE(ep.enabled,1)=1
      AND (n.notification_type IN ('wallet.digest','security.alert','system.announcement')
        OR COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=n.uid),'all')='all'
        OR EXISTS (SELECT 1 FROM pi_member_notification_wallets nw WHERE nw.uid=n.uid
          AND nw.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER) AND nw.enabled=1))`).bind(sourceKey).all();
  let queued=0;
  for(const row of candidates.results||[]){
    let due=sqliteTimestamp();
    if(row.delivery_mode==='batch'){const interval=Math.max(1,Math.min(60,Number(row.batch_minutes)||5))*60000;due=sqliteTimestamp(Math.ceil((Date.now()+1)/interval)*interval);}
    // Security alerts and system announcements must not disappear for daily-mode users.
    // Daily mode aggregates wallet.activity only; these urgent events are delivered immediately.
    if(row.delivery_mode==='daily'&&!['security.alert','system.announcement'].includes(row.notification_type))continue;
    const result=await env.DB.prepare(`INSERT OR IGNORE INTO pi_telegram_outbox(uid,notification_id,chat_id,template_id,status,next_attempt_at)
      VALUES(?,?,?,?,'pending',?)`).bind(row.uid,row.notification_id,row.chat_id,row.template_id,due).run();
    queued+=Number(result.meta?.changes||0);
  }
  return {queued};
}

export async function processTelegramOutbox(env, fetcher=fetch, limit=20) {
  // Daily digests are channel-independent: create in-app/Push reports even when Telegram is OFF.
  const daily=await createDailyDigests(env);
  const token=String(env.TELEGRAM_BOT_TOKEN||'');
  if(!token)return {processed:0,skipped:'TELEGRAM_BOT_TOKEN is not configured',daily_digests_created:daily.created};
  const setting=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='telegram_enabled'").first();
  if(!isEnabled(setting?.setting_value))return {processed:0,skipped:'Telegram delivery is disabled',daily_digests_created:daily.created};
  await env.DB.prepare(`UPDATE pi_telegram_outbox SET status='dead',locked_until=NULL,last_error='Expired after 48 hours; suppressed to prevent recovery burst'
    WHERE status IN ('pending','retry','sending') AND created_at<datetime('now','-48 hours')`).run();
  const rows=await env.DB.prepare(`SELECT q.id,q.uid,q.chat_id,q.template_id,q.attempts,n.title,n.body,n.data_json,n.created_at,
      n.notification_type,m.status AS member_status,t.title_template,t.body_template
    FROM pi_telegram_outbox q
    JOIN pi_member_notifications n ON n.id=q.notification_id AND n.uid=q.uid
    LEFT JOIN pi_auth_members m ON m.uid=q.uid
    JOIN pi_notification_templates t ON t.id=q.template_id
    WHERE ((q.status IN ('pending','retry') AND q.next_attempt_at<=CURRENT_TIMESTAMP)
       OR (q.status='sending' AND q.locked_until<=CURRENT_TIMESTAMP))
      AND q.created_at>=datetime('now','-48 hours')
    ORDER BY q.chat_id,q.template_id,q.id LIMIT ?`).bind(Math.max(1,Math.min(50,Number(limit)||20))).all();
  const deliveryPolicy=`EXISTS (SELECT 1 FROM pi_auth_members m
    JOIN pi_member_notifications n ON n.id=pi_telegram_outbox.notification_id AND n.uid=m.uid
    WHERE m.uid=pi_telegram_outbox.uid
      AND EXISTS (SELECT 1 FROM app_settings gs WHERE gs.setting_key='telegram_enabled' AND lower(trim(coalesce(gs.setting_value,''))) IN ('1','true','yes','on'))
      AND (m.status='active' OR (m.status='suspended' AND n.notification_type='security.alert'))
      AND EXISTS (SELECT 1 FROM pi_telegram_links l WHERE l.uid=m.uid AND l.chat_id=pi_telegram_outbox.chat_id)
      AND EXISTS (SELECT 1 FROM pi_member_notification_preferences p
        WHERE p.uid=m.uid AND p.channel='telegram' AND p.enabled=1)
      AND COALESCE((SELECT ep.enabled FROM pi_member_notification_event_preferences ep
        WHERE ep.uid=m.uid AND ep.event_type=n.notification_type),1)=1
      AND (n.notification_type<>'wallet.activity' OR (
        CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER)>0
        AND EXISTS (SELECT 1 FROM pi_member_wallet_access ma
          WHERE ma.uid=m.uid AND ma.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER))
        AND (COALESCE((SELECT ws.wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=m.uid),'all')='all'
          OR EXISTS (SELECT 1 FROM pi_member_notification_wallets nw WHERE nw.uid=m.uid
            AND nw.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER) AND nw.enabled=1))
      ))
      AND (n.notification_type<>'wallet.digest' OR (
        json_type(n.data_json,'$.wallet_ids')='array'
        AND json_array_length(n.data_json,'$.wallet_ids')>0
        AND NOT EXISTS (SELECT 1 FROM json_each(n.data_json,'$.wallet_ids') dw
          WHERE NOT EXISTS (SELECT 1 FROM pi_member_wallet_access ma
            WHERE ma.uid=m.uid AND ma.wallet_id=CAST(dw.value AS INTEGER))
            OR (COALESCE((SELECT ws.wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=m.uid),'all')='selected'
              AND NOT EXISTS (SELECT 1 FROM pi_member_notification_wallets nw
                WHERE nw.uid=m.uid AND nw.wallet_id=CAST(dw.value AS INTEGER) AND nw.enabled=1)))
      )))`;
  const groups=new Map();
  for(const row of rows.results||[]){
    const eligible=row.member_status==='active'||(row.member_status==='suspended'&&row.notification_type==='security.alert');
    if(!eligible){
      await env.DB.prepare(`UPDATE pi_telegram_outbox SET status='dead',locked_until=NULL,
        last_error='Recipient account is not eligible for notification delivery'
        WHERE id=? AND status IN ('pending','retry','sending')`).bind(row.id).run();
      continue;
    }
    const key=row.chat_id+'|'+row.template_id+'|'+row.attempts;
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(row);
  }
  let processed=0;
  for(const group of groups.values()){
    const claimed=[];
    let combined='';
    for(const row of group.slice(0,10)){
      const data=(()=>{try{return JSON.parse(row.data_json||'{}')}catch{return {}}})();
      const title=escapeHtml(row.title_template||'');
      const body=renderTemplate(row.body_template,data,row);
      let message=(title?'<b>'+title+'</b>\n':'')+body;
      // Telegram rejects messages over 4096 characters. A template may expand far beyond
      // its stored length (for example, a daily digest with many Wallets), so fall back
      // to bounded, escaped notification content instead of repeatedly dead-lettering it.
      if(message.length>3900){
        const fallbackTitle=escapeHtml(cleanText(row.title,120));
        const fallbackBody=escapeHtml(cleanText(row.body,450));
        message=(fallbackTitle?'<b>'+fallbackTitle+'</b>\n':'')+fallbackBody;
      }
      const next=combined?(combined+'\n\n'+message):message;
      if(claimed.length&&next.length>3900)break;
      const claim=await env.DB.prepare(`UPDATE pi_telegram_outbox SET status='sending',attempts=attempts+1,
        locked_until=datetime('now','+2 minutes'),last_error=NULL
        WHERE id=? AND ((status IN ('pending','retry') AND next_attempt_at<=CURRENT_TIMESTAMP)
          OR (status='sending' AND locked_until<=CURRENT_TIMESTAMP))
        AND EXISTS (SELECT 1 FROM pi_auth_members m JOIN pi_member_notifications n
          ON n.id=pi_telegram_outbox.notification_id AND n.uid=m.uid
          WHERE m.uid=pi_telegram_outbox.uid
            AND (m.status='active' OR (m.status='suspended' AND n.notification_type='security.alert')))
        AND ${deliveryPolicy}`).bind(row.id).run();
      if(Number(claim.meta?.changes||0)===1){claimed.push(row);combined=next;}
      else {
        await env.DB.prepare(`UPDATE pi_telegram_outbox SET status='dead',locked_until=NULL,
          last_error='Recipient preferences, Telegram link, or wallet access changed before delivery'
          WHERE id=? AND ((status IN ('pending','retry') AND next_attempt_at<=CURRENT_TIMESTAMP)
            OR (status='sending' AND locked_until<=CURRENT_TIMESTAMP)) AND NOT ${deliveryPolicy}`).bind(row.id).run();
      }
    }
    if(!claimed.length)continue;
    processed+=claimed.length;
    const ids=claimed.map(x=>x.id),marks=ids.map(()=>'?').join(',');
    try{
      const response=await fetcher('https://api.telegram.org/bot'+token+'/sendMessage',{
        method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({chat_id:claimed[0].chat_id,text:combined,parse_mode:'HTML',disable_web_page_preview:true})
      });
      let payload={};try{payload=await response.json()}catch{}
      if(response.ok&&payload.ok){
        await env.DB.prepare(`UPDATE pi_telegram_outbox SET status='sent',sent_at=CURRENT_TIMESTAMP,
          telegram_message_id=?,locked_until=NULL,last_error=NULL WHERE status='sending' AND id IN (${marks})`)
          .bind(String(payload.result?.message_id||''),...ids).run();
        await env.DB.prepare(`UPDATE pi_notification_report_snapshots SET delivered_at=COALESCE(delivered_at,CURRENT_TIMESTAMP)
          WHERE notification_id IN (SELECT notification_id FROM pi_telegram_outbox WHERE id IN (${marks}) AND status='sent')`).bind(...ids).run();
      }else{
        const code=Number(payload.error_code||response.status||0);
        const retryAfter=Number(payload.parameters?.retry_after)||0;
        const attempts=Math.max(...claimed.map(x=>Number(x.attempts||0)+1));
        const dead=[400,401,403,404].includes(code)||attempts>=8;
        const delay=retryAfter>0?Math.max(1,Math.min(3600,retryAfter)):Math.min(21600,30*Math.pow(2,Math.min(10,attempts-1)));
        await env.DB.prepare(`UPDATE pi_telegram_outbox SET status=?,next_attempt_at=datetime('now',?),locked_until=NULL,last_error=?
          WHERE status='sending' AND id IN (${marks})`)
          .bind(dead?'dead':'retry','+'+delay+' seconds',cleanText(payload.description||('Telegram HTTP '+code),500),...ids).run();
      }
    }catch(error){
      const attempts=Math.max(...claimed.map(x=>Number(x.attempts||0)+1));
      const dead=attempts>=8,delay=Math.min(21600,30*Math.pow(2,Math.min(10,attempts-1)));
      await env.DB.prepare(`UPDATE pi_telegram_outbox SET status=?,next_attempt_at=datetime('now',?),locked_until=NULL,last_error=?
        WHERE status='sending' AND id IN (${marks})`)
        .bind(dead?'dead':'retry','+'+delay+' seconds',cleanText(error?.message||error,500),...ids).run();
    }
  }
  return {processed,groups:groups.size,daily_digests_created:daily.created};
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
  const title=cleanText(input.title_template,100);
  if(/[{}<>]/.test(title))throw new Error('Tiêu đề mẫu chỉ nhận văn bản thuần.');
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

export function previewNotificationTemplate(input) {
  const validated=validateTemplate(input.body_template);
  const title=cleanText(input.title_template,100);
  if(/[{}<>]/.test(title))throw new Error('Tiêu đề mẫu chỉ nhận văn bản thuần.');
  const sample={wallet_name:'Ví thử nghiệm',effects_inserted:3,total_events:4,total_effects:12,wallet_summary:'• <b>Ví thử nghiệm</b>: 12 biến động'};
  const notification={title:'Thông báo mẫu',body:'Nội dung mẫu',created_at:sqliteTimestamp()};
  const rendered=(title?'<b>'+escapeHtml(title)+'</b>\n':'')+renderTemplate(validated.body,sample,notification);
  return {preview:rendered,variables:validated.placeholders};
}
export async function sendTelegramTemplateTest(env,uid,templateId,fetcher=fetch) {
  const token=String(env.TELEGRAM_BOT_TOKEN||'');
  if(!token)return {error:'Telegram Bot chưa được cấu hình.',status:503};
  const link=await env.DB.prepare('SELECT chat_id FROM pi_telegram_links WHERE uid=?').bind(uid).first();
  if(!link)return {error:'Bạn cần liên kết Telegram của chính tài khoản quản trị trước khi gửi thử.',status:409};
  const template=await env.DB.prepare("SELECT title_template,body_template FROM pi_notification_templates WHERE id=? AND channel='telegram'").bind(templateId).first();
  if(!template)return {error:'Không tìm thấy phiên bản mẫu.',status:404};
  let validated;
  try{validated=validateTemplate(template.body_template)}catch(e){return {error:e.message,status:400}}
  const data={wallet_name:'Ví thử nghiệm',effects_inserted:2,total_events:3,total_effects:8,wallet_summary:'• <b>Ví thử nghiệm</b>: 8 biến động'};
  const notification={title:'Thông báo thử',body:'Đây là tin nhắn kiểm tra mẫu Telegram.',created_at:sqliteTimestamp()};
  const title=escapeHtml(template.title_template||'');
  const message=(title?'<b>'+title+'</b>\n':'')+renderTemplate(validated.body,data,notification);
  try{
    const response=await fetcher('https://api.telegram.org/bot'+token+'/sendMessage',{
      method:'POST',redirect:'manual',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({chat_id:link.chat_id,text:message,parse_mode:'HTML',disable_web_page_preview:true})
    });
    const payload=await response.json().catch(()=>({}));
    if(!response.ok||!payload.ok)return {error:cleanText(payload.description||'Telegram từ chối tin nhắn thử.',300),status:502};
    return {success:true,message_id:String(payload.result?.message_id||'')};
  }catch(e){return {error:cleanText(e?.message||e,300),status:502}}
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
