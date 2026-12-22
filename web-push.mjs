const encoder=new TextEncoder();
const ALLOWED_PUSH_HOSTS=new Set(['fcm.googleapis.com','web.push.apple.com']);

function b64urlToBytes(value) {
  const text=String(value||'').replace(/-/g,'+').replace(/_/g,'/');
  if(!text||!/^[A-Za-z0-9+/]*={0,2}$/.test(text))throw new Error('Base64URL value is invalid.');
  const binary=atob(text.padEnd(Math.ceil(text.length/4)*4,'='));
  return Uint8Array.from(binary,c=>c.charCodeAt(0));
}
function bytesToB64url(bytes) {
  let binary='';
  for(const byte of new Uint8Array(bytes))binary+=String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function concatBytes(...parts) {
  const arrays=parts.map(x=>x instanceof Uint8Array?x:new Uint8Array(x));
  const out=new Uint8Array(arrays.reduce((n,x)=>n+x.length,0));
  let offset=0;
  for(const part of arrays){out.set(part,offset);offset+=part.length;}
  return out;
}
function clean(value,max=500) {
  return String(value??'').replace(/[\u0000-\u001f\u007f]/g,' ').trim().slice(0,max);
}
function isEnabled(value) {
  return ['1','true','yes','on'].includes(String(value??'').trim().toLowerCase());
}
export function isAllowedPushEndpoint(value) {
  try{
    const url=new URL(String(value||''));
    if(url.protocol!=='https:'||url.username||url.password||url.port)return false;
    const host=url.hostname.toLowerCase();
    return ALLOWED_PUSH_HOSTS.has(host)||host.endsWith('.push.services.mozilla.com')||
      /^wns\d+-[a-z0-9-]+\.notify\.windows\.com$/i.test(host);
  }catch{return false}
}
export function validatePushSubscription(input) {
  const endpoint=String(input?.endpoint||'').trim();
  if(endpoint.length>2048||!isAllowedPushEndpoint(endpoint))throw new Error('Push endpoint HTTPS không được hỗ trợ.');
  const p256dh=String(input?.keys?.p256dh||''),auth=String(input?.keys?.auth||'');
  if(p256dh.length>128||auth.length>64)throw new Error('Push subscription keys vượt quá kích thước cho phép.');
  const publicKey=b64urlToBytes(p256dh),authSecret=b64urlToBytes(auth);
  if(publicKey.length!==65||publicKey[0]!==4||authSecret.length!==16)throw new Error('Push subscription keys không hợp lệ.');
  return {endpoint,endpoint_origin:new URL(endpoint).origin,p256dh,auth_secret:auth};
}
async function hmacSha256(keyBytes,data) {
  const key=await crypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC',key,data));
}
async function hkdfExpand(prk,info,length) {
  let previous=new Uint8Array(0),output=new Uint8Array(0),counter=1;
  while(output.length<length){
    previous=await hmacSha256(prk,concatBytes(previous,info,new Uint8Array([counter++])));
    output=concatBytes(output,previous);
  }
  return output.slice(0,length);
}
async function encryptWebPushPayload(subscription,payload) {
  const uaPublic=b64urlToBytes(subscription.p256dh);
  const authSecret=b64urlToBytes(subscription.auth_secret);
  const peer=await crypto.subtle.importKey('raw',uaPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
  const generatedPair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  /** @type {CryptoKeyPair} */
  const serverPair=/** @type {unknown} */ (generatedPair);
  const exportedPublic=await crypto.subtle.exportKey('raw',serverPair.publicKey);
  /** @type {ArrayBuffer} */
  const publicBuffer=/** @type {unknown} */ (exportedPublic);
  const serverPublic=new Uint8Array(publicBuffer);
  /** @type {Algorithm} */
  const deriveParams={name:'ECDH',public:peer};
  const shared=new Uint8Array(await crypto.subtle.deriveBits(deriveParams,serverPair.privateKey,256));
  const prkKey=await hmacSha256(authSecret,shared);
  const keyInfo=concatBytes(encoder.encode('WebPush: info\0'),uaPublic,serverPublic);
  const ikm=await hkdfExpand(prkKey,keyInfo,32);
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const prk=await hmacSha256(salt,ikm);
  const cek=await hkdfExpand(prk,encoder.encode('Content-Encoding: aes128gcm\0'),16);
  const nonce=await hkdfExpand(prk,encoder.encode('Content-Encoding: nonce\0'),12);
  const plain=encoder.encode(JSON.stringify(payload));
  if(plain.length>3800)throw new Error('Push payload exceeds the safe record size.');
  const padded=concatBytes(plain,new Uint8Array([2]));
  const key=await crypto.subtle.importKey('raw',cek,{name:'AES-GCM'},false,['encrypt']);
  const ciphertext=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce,tagLength:128},key,padded));
  const header=new Uint8Array(21);
  header.set(salt,0);
  new DataView(header.buffer).setUint32(16,4096,false);
  header[20]=serverPublic.length;
  return concatBytes(header,serverPublic,ciphertext);
}
async function createVapidAuthorization(endpoint,env) {
  const publicKey=String(env.VAPID_PUBLIC_KEY||'');
  const privateKey=String(env.VAPID_PRIVATE_KEY||'');
  const subject=String(env.VAPID_SUBJECT||'');
  const publicBytes=b64urlToBytes(publicKey),privateBytes=b64urlToBytes(privateKey);
  if(publicBytes.length!==65||publicBytes[0]!==4||privateBytes.length!==32||!subject.startsWith('mailto:')&&!subject.startsWith('https://'))
    throw new Error('VAPID configuration is incomplete or invalid.');
  const jwk={kty:'EC',crv:'P-256',x:bytesToB64url(publicBytes.slice(1,33)),y:bytesToB64url(publicBytes.slice(33,65)),d:bytesToB64url(privateBytes),ext:true};
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const audience=new URL(endpoint).origin;
  const header=bytesToB64url(encoder.encode(JSON.stringify({typ:'JWT',alg:'ES256'})));
  const claims=bytesToB64url(encoder.encode(JSON.stringify({aud:audience,exp:Math.floor(Date.now()/1000)+12*60*60,sub:subject})));
  const signingInput=header+'.'+claims;
  const signature=new Uint8Array(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,encoder.encode(signingInput)));
  return 'vapid t='+signingInput+'.'+bytesToB64url(signature)+', k='+publicKey;
}
async function sendWebPush(env,subscription,payload,fetcher=fetch) {
  const body=await encryptWebPushPayload(subscription,payload);
  const authorization=await createVapidAuthorization(subscription.endpoint,env);
  return fetcher(subscription.endpoint,{
    method:'POST',
    // Never follow a provider redirect: it could forward the authenticated Push request off the allowlisted origin.
    redirect:'manual',
    headers:{
      Authorization:authorization,
      'Content-Encoding':'aes128gcm',
      'Content-Type':'application/octet-stream',
      TTL:'60',
      Urgency:'normal'
    },
    body
  });
}

export async function getWebPushConfig(env) {
  const setting=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='push_enabled'").first();
  const enabled=isEnabled(setting?.setting_value)&&!!env.VAPID_PUBLIC_KEY&&!!env.VAPID_PRIVATE_KEY&&!!env.VAPID_SUBJECT;
  return {enabled,public_key:String(env.VAPID_PUBLIC_KEY||'')};
}
export async function getWebPushStatus(env,uid) {
  const [setting,count]=await Promise.all([
    env.DB.prepare('SELECT enabled FROM pi_member_push_settings WHERE uid=?').bind(uid).first(),
    env.DB.prepare('SELECT COUNT(*) AS total FROM pi_web_push_subscriptions WHERE uid=?').bind(uid).first()
  ]);
  return {enabled:Number(setting?.enabled||0)===1&&Number(count?.total||0)>0,subscriptions:Number(count?.total||0)};
}
export async function saveWebPushSubscription(env,uid,input,userAgent='') {
  const config=await getWebPushConfig(env);
  if(!config.enabled)return {error:'Web Push chưa được bật hoặc VAPID chưa cấu hình đầy đủ.',status:503};
  let sub;
  try{sub=validatePushSubscription(input)}catch(e){return {error:e.message,status:400}}
  const existing=await env.DB.prepare('SELECT uid FROM pi_web_push_subscriptions WHERE endpoint=?').bind(sub.endpoint).first();
  if(existing&&existing.uid!==uid)return {error:'Push subscription đã được liên kết với tài khoản khác.',status:409};
  const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM pi_web_push_subscriptions WHERE uid=?').bind(uid).first();
  if(!existing&&Number(count?.total||0)>=5)return {error:'Mỗi tài khoản chỉ được liên kết tối đa 5 thiết bị Push.',status:429};
  await env.DB.prepare(`INSERT INTO pi_web_push_subscriptions(uid,endpoint,endpoint_origin,p256dh,auth_secret,user_agent,updated_at)
    VALUES(?,?,?,?,?,?,CURRENT_TIMESTAMP)
    ON CONFLICT(endpoint) DO UPDATE SET p256dh=excluded.p256dh,auth_secret=excluded.auth_secret,
      user_agent=excluded.user_agent,updated_at=CURRENT_TIMESTAMP WHERE uid=excluded.uid`)
    .bind(uid,sub.endpoint,sub.endpoint_origin,sub.p256dh,sub.auth_secret,clean(userAgent,300)).run();
  await env.DB.prepare(`INSERT INTO pi_member_push_settings(uid,enabled,updated_at) VALUES(?,1,CURRENT_TIMESTAMP)
    ON CONFLICT(uid) DO UPDATE SET enabled=1,updated_at=CURRENT_TIMESTAMP`).bind(uid).run();
  return {success:true,...await getWebPushStatus(env,uid)};
}
export async function removeWebPushSubscription(env,uid,endpoint='') {
  const target=String(endpoint||'').trim();
  if(!target)return {error:'Cần endpoint của thiết bị hiện tại để ngắt liên kết an toàn.',status:400};
  if(!isAllowedPushEndpoint(target))return {error:'Push endpoint không hợp lệ.',status:400};
  const existing=await env.DB.prepare('SELECT id FROM pi_web_push_subscriptions WHERE uid=? AND endpoint=?').bind(uid,target).first();
  if(existing){
    await env.DB.batch([
      env.DB.prepare(`UPDATE pi_web_push_outbox SET status='dead',locked_until=NULL,last_error='Subscription removed by member'
        WHERE uid=? AND subscription_id=? AND status IN ('pending','retry','sending')`).bind(uid,existing.id),
      env.DB.prepare('DELETE FROM pi_web_push_subscriptions WHERE uid=? AND id=?').bind(uid,existing.id)
    ]);
  }
  const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM pi_web_push_subscriptions WHERE uid=?').bind(uid).first();
  await env.DB.prepare('INSERT INTO pi_member_push_settings(uid,enabled,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(uid) DO UPDATE SET enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP')
    .bind(uid,Number(count?.total||0)>0?1:0).run();
  return {success:true,...await getWebPushStatus(env,uid)};
}
export async function enqueuePushForNotification(env,sourceKey) {
  const setting=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='push_enabled'").first();
  if(!isEnabled(setting?.setting_value))return {queued:0};
  const rows=await env.DB.prepare(`SELECT n.uid,n.id AS notification_id,s.id AS subscription_id
    FROM pi_member_notifications n
    INNER JOIN pi_member_push_settings p ON p.uid=n.uid AND p.enabled=1
    INNER JOIN pi_web_push_subscriptions s ON s.uid=n.uid
    INNER JOIN pi_auth_members m ON m.uid=n.uid AND (m.status='active' OR n.notification_type='security.alert')
    LEFT JOIN pi_member_notification_event_preferences ep ON ep.uid=n.uid AND ep.event_type=n.notification_type
    WHERE n.source_key=? AND COALESCE(ep.enabled,1)=1
      AND (n.notification_type IN ('wallet.digest','security.alert','system.announcement')
        OR COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=n.uid),'all')='all'
        OR EXISTS (SELECT 1 FROM pi_member_notification_wallets nw WHERE nw.uid=n.uid
          AND nw.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER) AND nw.enabled=1))`).bind(sourceKey).all();
  let queued=0;
  for(const row of rows.results||[]){
    const result=await env.DB.prepare(`INSERT OR IGNORE INTO pi_web_push_outbox(uid,notification_id,subscription_id,status,next_attempt_at)
      VALUES(?,?,?,'pending',CURRENT_TIMESTAMP)`).bind(row.uid,row.notification_id,row.subscription_id).run();
    queued+=Number(result.meta?.changes||0);
  }
  return {queued};
}
export async function processWebPushOutbox(env,fetcher=fetch,limit=20) {
  const config=await getWebPushConfig(env);
  if(!config.enabled)return {processed:0,skipped:'Web Push is disabled or VAPID is not configured'};
  await env.DB.prepare(`UPDATE pi_web_push_outbox SET status='dead',locked_until=NULL,last_error='Expired after 48 hours; suppressed to prevent recovery burst'
    WHERE status IN ('pending','retry','sending') AND created_at<datetime('now','-48 hours')`).run();
  const rows=await env.DB.prepare(`SELECT q.id,q.uid,q.notification_id,q.subscription_id,q.attempts,
      s.endpoint,s.p256dh,s.auth_secret,n.title,n.body,n.severity,n.notification_type,m.status AS member_status
    FROM pi_web_push_outbox q
    JOIN pi_web_push_subscriptions s ON s.id=q.subscription_id AND s.uid=q.uid
    JOIN pi_member_notifications n ON n.id=q.notification_id AND n.uid=q.uid
    LEFT JOIN pi_auth_members m ON m.uid=q.uid
    WHERE ((q.status IN ('pending','retry') AND q.next_attempt_at<=CURRENT_TIMESTAMP)
      OR (q.status='sending' AND q.locked_until<=CURRENT_TIMESTAMP))
      AND q.created_at>=datetime('now','-48 hours')
    ORDER BY q.id LIMIT ?`).bind(Math.max(1,Math.min(50,Number(limit)||20))).all();
  const deliveryPolicy=`EXISTS (SELECT 1 FROM pi_auth_members m
    JOIN pi_member_notifications n ON n.id=pi_web_push_outbox.notification_id AND n.uid=m.uid
    WHERE m.uid=pi_web_push_outbox.uid
      AND EXISTS (SELECT 1 FROM app_settings gs WHERE gs.setting_key='push_enabled' AND lower(trim(coalesce(gs.setting_value,''))) IN ('1','true','yes','on'))
      AND (m.status='active' OR (m.status='suspended' AND n.notification_type='security.alert'))
      AND EXISTS (SELECT 1 FROM pi_member_push_settings ps WHERE ps.uid=m.uid AND ps.enabled=1)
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
  let processed=0;
  for(const row of rows.results||[]){
    const eligible=row.member_status==='active'||(row.member_status==='suspended'&&row.notification_type==='security.alert');
    if(!eligible){
      await env.DB.prepare(`UPDATE pi_web_push_outbox SET status='dead',locked_until=NULL,
        last_error='Recipient account is not eligible for notification delivery'
        WHERE id=? AND status IN ('pending','retry','sending')`).bind(row.id).run();
      continue;
    }
    const claim=await env.DB.prepare(`UPDATE pi_web_push_outbox SET status='sending',attempts=attempts+1,
      locked_until=datetime('now','+2 minutes'),last_error=NULL
      WHERE id=? AND ((status IN ('pending','retry') AND next_attempt_at<=CURRENT_TIMESTAMP)
        OR (status='sending' AND locked_until<=CURRENT_TIMESTAMP))
        AND EXISTS (SELECT 1 FROM pi_auth_members m JOIN pi_member_notifications n
          ON n.id=pi_web_push_outbox.notification_id AND n.uid=m.uid
          WHERE m.uid=pi_web_push_outbox.uid
            AND (m.status='active' OR (m.status='suspended' AND n.notification_type='security.alert')))
        AND ${deliveryPolicy}`).bind(row.id).run();
    if(Number(claim.meta?.changes||0)!==1){
      await env.DB.prepare(`UPDATE pi_web_push_outbox SET status='dead',locked_until=NULL,
        last_error='Recipient preferences or wallet access changed before delivery'
        WHERE id=? AND ((status IN ('pending','retry') AND next_attempt_at<=CURRENT_TIMESTAMP)
          OR (status='sending' AND locked_until<=CURRENT_TIMESTAMP)) AND NOT ${deliveryPolicy}`).bind(row.id).run();
      continue;
    }
    processed++;
    try{
      const response=await sendWebPush(env,{endpoint:row.endpoint,p256dh:row.p256dh,auth_secret:row.auth_secret},{
        title:clean(row.title||'Pi Monitor',100),
        body:clean(row.body,500),
        tag:'pi-monitor-'+row.notification_id,
        url:'/Nexus_Monitor_Centers_v1.html'
      },fetcher);
      if(response.status>=200&&response.status<300){
        await env.DB.prepare('UPDATE pi_web_push_outbox SET status=\'sent\',sent_at=CURRENT_TIMESTAMP,locked_until=NULL,last_error=NULL WHERE id=? AND status=\'sending\'').bind(row.id).run();
        await env.DB.prepare('UPDATE pi_web_push_subscriptions SET last_used_at=CURRENT_TIMESTAMP WHERE id=?').bind(row.subscription_id).run();
        await env.DB.prepare('UPDATE pi_notification_report_snapshots SET delivered_at=CURRENT_TIMESTAMP WHERE notification_id=? AND delivered_at IS NULL').bind(row.notification_id).run();
      }else if(response.status===404||response.status===410){
        await env.DB.batch([
          env.DB.prepare(`UPDATE pi_web_push_outbox SET status='dead',locked_until=NULL,last_error='Push subscription expired or was removed'
            WHERE uid=? AND subscription_id=? AND status IN ('pending','retry','sending')`).bind(row.uid,row.subscription_id),
          env.DB.prepare('DELETE FROM pi_web_push_subscriptions WHERE id=? AND uid=?').bind(row.subscription_id,row.uid)
        ]);
      }else{
        const attempts=Number(row.attempts||0)+1;
        const dead=(response.status>=400&&response.status<500&&response.status!==429)||attempts>=8;
        const retryAfter=Math.max(0,Math.min(3600,Number(response.headers.get('Retry-After'))||0));
        const delay=retryAfter||Math.min(21600,30*Math.pow(2,Math.min(10,attempts-1)));
        await env.DB.prepare(`UPDATE pi_web_push_outbox SET status=?,next_attempt_at=datetime('now',?),locked_until=NULL,last_error=?
          WHERE id=? AND status='sending'`).bind(dead?'dead':'retry','+'+delay+' seconds','Push service HTTP '+response.status,row.id).run();
      }
    }catch(error){
      const attempts=Number(row.attempts||0)+1,dead=attempts>=8,delay=Math.min(21600,30*Math.pow(2,Math.min(10,attempts-1)));
      await env.DB.prepare(`UPDATE pi_web_push_outbox SET status=?,next_attempt_at=datetime('now',?),locked_until=NULL,last_error=?
        WHERE id=? AND status='sending'`).bind(dead?'dead':'retry','+'+delay+' seconds','Push provider request failed',row.id).run();
    }
  }
  return {processed};
}
