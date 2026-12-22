import test from 'node:test';
import assert from 'node:assert/strict';
import { webcrypto, randomBytes } from 'node:crypto';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {
  getWebPushConfig,getWebPushStatus,saveWebPushSubscription,removeWebPushSubscription,
  enqueuePushForNotification,processWebPushOutbox,isAllowedPushEndpoint,validatePushSubscription
} from '../web-push.mjs';
import { enqueueTelegramForNotification,processTelegramOutbox,createDailyDigests } from '../notification-center.mjs';

const migrations=[
  'migrations/0000_wallet_core.sql',
  'migrations/0001_pi_auth.sql',
  'migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql',
  'migrations/0004_wallet_sync_progress.sql',
  'migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql',
  'migrations/0007_telegram_delivery.sql',
  'migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql',
  'migrations/0010_web_push_delivery.sql',
  'migrations/0011_support_tickets.sql'
];
const b64u=value=>Buffer.from(value).toString('base64url');
async function makeKeys(){
  const vapid=await webcrypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
  const vapidPublic=new Uint8Array(await webcrypto.subtle.exportKey('raw',vapid.publicKey));
  const vapidPrivate=await webcrypto.subtle.exportKey('jwk',vapid.privateKey);
  const client=await webcrypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
  const clientPublic=new Uint8Array(await webcrypto.subtle.exportKey('raw',client.publicKey));
  return {
    VAPID_PUBLIC_KEY:b64u(vapidPublic),
    VAPID_PRIVATE_KEY:vapidPrivate.d,
    VAPID_SUBJECT:'mailto:ops@example.test',
    clientPrivateKey:client.privateKey,
    subscription:{endpoint:'https://fcm.googleapis.com/fcm/send/test-endpoint',keys:{p256dh:b64u(clientPublic),auth:b64u(randomBytes(16))}}
  };
}
const unb64u=value=>new Uint8Array(Buffer.from(value,'base64url'));
const encoder=new TextEncoder(),decoder=new TextDecoder();
const concat=(...parts)=>{const all=parts.map(x=>new Uint8Array(x));const out=new Uint8Array(all.reduce((n,x)=>n+x.length,0));let p=0;for(const x of all){out.set(x,p);p+=x.length}return out};
async function hmac(keyBytes,data){const key=await webcrypto.subtle.importKey('raw',keyBytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);return new Uint8Array(await webcrypto.subtle.sign('HMAC',key,data))}
async function expand(prk,info,length){let prev=new Uint8Array(0),out=new Uint8Array(0),counter=1;while(out.length<length){prev=await hmac(prk,concat(prev,info,new Uint8Array([counter++])));out=concat(out,prev)}return out.slice(0,length)}
async function decryptRecord(record,keys){
 const bytes=new Uint8Array(record),salt=bytes.slice(0,16),serverPublic=bytes.slice(21,21+bytes[20]),ciphertext=bytes.slice(21+bytes[20]);
 const uaPublic=unb64u(keys.subscription.keys.p256dh),auth=unb64u(keys.subscription.keys.auth);
 const peer=await webcrypto.subtle.importKey('raw',serverPublic,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=new Uint8Array(await webcrypto.subtle.deriveBits({name:'ECDH',public:peer},keys.clientPrivateKey,256));
 const prkKey=await hmac(auth,shared),info=concat(encoder.encode('WebPush: info\0'),uaPublic,serverPublic);
 const ikm=await expand(prkKey,info,32),prk=await hmac(salt,ikm);
 const cek=await expand(prk,encoder.encode('Content-Encoding: aes128gcm\0'),16);
 const nonce=await expand(prk,encoder.encode('Content-Encoding: nonce\0'),12);
 const aes=await webcrypto.subtle.importKey('raw',cek,{name:'AES-GCM'},false,['decrypt']);
 const plain=new Uint8Array(await webcrypto.subtle.decrypt({name:'AES-GCM',iv:nonce,tagLength:128},aes,ciphertext));
 assert.equal(plain.at(-1),2);
 return JSON.parse(decoder.decode(plain.slice(0,-1)));
}
async function createDb(name){
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:name},
    bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
    for(const statement of sql.split(/;\s*(?=(?:CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|PRAGMA|WITH|SELECT)\b)/i).map(part=>part.trim().replace(/;\s*$/,'')).filter(Boolean)) await db.prepare(statement).run();
  }
  return {mf,db};
}

test('Web Push validates endpoints, encrypts and sends a deduplicated outbox event',async()=>{
  const {mf,db}=await createDb('pi-monitor-web-push');
  try{
    const keys=await makeKeys();
    const env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-user','push-user','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Push wallet','GTEST-PUSH-USER')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('push-user',1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    assert.equal((await getWebPushConfig(env)).enabled,true);
    assert.equal(isAllowedPushEndpoint(keys.subscription.endpoint),true);
    assert.equal(isAllowedPushEndpoint('https://evil.example.test/push'),false);
    assert.equal(isAllowedPushEndpoint('http://fcm.googleapis.com/push'),false);
    assert.throws(()=>validatePushSubscription({endpoint:keys.subscription.endpoint,keys:{p256dh:'A'.repeat(129),auth:'A'.repeat(22)}}),/kích thước/);
    const saved=await saveWebPushSubscription(env,'push-user',keys.subscription,'Pi Browser test');
    assert.equal(saved.success,true);
    assert.equal(saved.enabled,true);
    assert.equal(saved.subscriptions,1);
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-user','wallet.activity','Wallet activity','New wallet activity','info',?,'push-source-1')`).bind(JSON.stringify({wallet_id:1})).run();
    const first=await enqueuePushForNotification(env,'push-source-1');
    const duplicate=await enqueuePushForNotification(env,'push-source-1');
    assert.equal(first.queued,1);
    assert.equal(duplicate.queued,0);
    let sentRequest=null;
    const processed=await processWebPushOutbox(env,async(url,options)=>{
      sentRequest={url,options};
      return new Response(null,{status:201});
    },10);
    assert.equal(processed.processed,1);
    assert.equal(sentRequest.url,keys.subscription.endpoint);
    assert.match(sentRequest.options.headers.Authorization,/^vapid t=/);
    assert.equal(sentRequest.options.headers['Content-Encoding'],'aes128gcm');
    assert.ok(sentRequest.options.body instanceof Uint8Array);
    assert.ok(sentRequest.options.body.length>100);
    const authorization=sentRequest.options.headers.Authorization;
    const token=authorization.match(/^vapid t=([^,]+), k=/)?.[1];
    assert.ok(token);
    const [jwtHeader,jwtClaims,jwtSignature]=token.split('.');
    const claims=JSON.parse(Buffer.from(jwtClaims,'base64url').toString('utf8'));
    assert.equal(claims.aud,'https://fcm.googleapis.com');
    assert.equal(claims.sub,keys.VAPID_SUBJECT);
    const vapidPublic=await webcrypto.subtle.importKey('raw',unb64u(keys.VAPID_PUBLIC_KEY),{name:'ECDSA',namedCurve:'P-256'},false,['verify']);
    assert.equal(await webcrypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},vapidPublic,unb64u(jwtSignature),encoder.encode(jwtHeader+'.'+jwtClaims)),true);
    const decrypted=await decryptRecord(sentRequest.options.body,keys);
    assert.equal(decrypted.title,'Wallet activity');
    assert.equal(decrypted.body,'New wallet activity');
    const savedOutbox=await db.prepare("SELECT status,attempts,sent_at FROM pi_web_push_outbox WHERE uid='push-user'").first();
    assert.equal(savedOutbox.status,'sent');
    assert.equal(Number(savedOutbox.attempts),1);
    assert.ok(savedOutbox.sent_at);
    const removed=await removeWebPushSubscription(env,'push-user',keys.subscription.endpoint);
    assert.equal(removed.enabled,false);
    assert.equal(removed.subscriptions,0);
    assert.equal((await getWebPushStatus(env,'push-user')).enabled,false);
  }finally{await mf.dispose()}
});

test('Web Push rejects endpoint ownership collisions, blocks redirects and retries temporary provider failures',async()=>{
  const {mf,db}=await createDb('pi-monitor-web-push-retry');
  try{
    const keys=await makeKeys(),env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-a','push-a','member','active'),('push-b','push-b','member','active')").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await saveWebPushSubscription(env,'push-a',keys.subscription);
    const collision=await saveWebPushSubscription(env,'push-b',keys.subscription);
    assert.equal(collision.status,409);
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-a','security.alert','Security','Account changed','warning','{}','push-source-2')`).run();
    await enqueuePushForNotification(env,'push-source-2');
    let redirectMode;
    await processWebPushOutbox(env,async(url,options)=>{
      redirectMode=options.redirect;
      return new Response(null,{status:503});
    },10);
    assert.equal(redirectMode,'manual');
    const retry=await db.prepare("SELECT status,attempts,last_error FROM pi_web_push_outbox WHERE uid='push-a'").first();
    assert.equal(retry.status,'retry');
    assert.equal(Number(retry.attempts),1);
    assert.match(retry.last_error,/503/);

    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-a','security.alert','Redirect check','No redirects','warning','{}','push-source-redirect')`).run();
    await enqueuePushForNotification(env,'push-source-redirect');
    let redirectRequest;
    await processWebPushOutbox(env,async(url,options)=>{
      redirectRequest={url,options};
      return new Response(null,{status:302,headers:{Location:'https://attacker.example.test/collect'}});
    },10);
    assert.equal(redirectRequest.url,keys.subscription.endpoint);
    assert.equal(redirectRequest.options.redirect,'manual');
    const redirected=await db.prepare("SELECT status,attempts,last_error FROM pi_web_push_outbox WHERE uid='push-a' AND notification_id=(SELECT id FROM pi_member_notifications WHERE source_key='push-source-redirect')").first();
    assert.equal(redirected.status,'retry');
    assert.equal(Number(redirected.attempts),1);
    assert.match(redirected.last_error,/302/);
  }finally{await mf.dispose()}
});


test('daily digest is created for Push-only members without a Telegram link',async()=>{
  const {mf,db}=await createDb('pi-monitor-push-only-digest');
  try{
    const keys=await makeKeys(),env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('digest-push-only','digest-push-only','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Wallet A','GTEST-PUSH-ONLY-DIGEST')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('digest-push-only',1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await saveWebPushSubscription(env,'digest-push-only',keys.subscription);
    await db.prepare(`INSERT INTO pi_member_notification_settings(uid,delivery_mode,daily_report_hour,timezone,report_format)
      VALUES('digest-push-only','daily',0,'Asia/Ho_Chi_Minh','compact')`).run();
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('digest-push-only','wallet.activity','Wallet activity','Two effects','info',
        '{"wallet_id":1,"wallet_name":"Wallet A","effects_inserted":2}','digest-source-activity')`).run();
    const result=await processTelegramOutbox(env,async()=>{throw new Error('Telegram send must not run when Bot Token is absent');});
    assert.equal(result.processed,0);
    assert.equal(result.daily_digests_created,1);
    const digest=await db.prepare("SELECT id,notification_type FROM pi_member_notifications WHERE uid='digest-push-only' AND notification_type='wallet.digest'").first();
    assert.ok(digest);
    const outbox=await db.prepare("SELECT COUNT(*) AS n FROM pi_web_push_outbox WHERE uid='digest-push-only' AND notification_id=?").bind(digest.id).first();
    assert.equal(Number(outbox.n),1);
    const telegram=await db.prepare("SELECT COUNT(*) AS n FROM pi_telegram_outbox WHERE uid='digest-push-only'").first();
    assert.equal(Number(telegram.n),0);
    const pushDelivery=await processWebPushOutbox(env,async()=>new Response(null,{status:201}),10);
    assert.equal(pushDelivery.processed,1);
    const delivered=await db.prepare("SELECT delivered_at FROM pi_notification_report_snapshots WHERE uid='digest-push-only' AND notification_id=?").bind(digest.id).first();
    assert.ok(delivered.delivered_at);
    await db.prepare("DELETE FROM pi_web_push_outbox WHERE uid='digest-push-only'").run();
    const recovered=await processTelegramOutbox(env,async()=>{throw new Error('Telegram send must not run when Bot Token is absent');});
    assert.equal(recovered.daily_digests_created,0);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM pi_member_notifications WHERE uid='digest-push-only' AND notification_type='wallet.digest'").first()).n),1);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM pi_notification_report_snapshots WHERE uid='digest-push-only'").first()).n),1);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM pi_web_push_outbox WHERE uid='digest-push-only'").first()).n),1);
  }finally{await mf.dispose()}
});



test('security alerts can reach an opted-in suspended member through Push',async()=>{
  const {mf,db}=await createDb('pi-monitor-suspended-security-push');
  try{
    const keys=await makeKeys(),env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-suspended','push-suspended','member','active')").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await saveWebPushSubscription(env,'push-suspended',keys.subscription);
    await db.prepare("UPDATE pi_auth_members SET status='suspended' WHERE uid='push-suspended'").run();
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-suspended','security.alert','Account suspended','Your account access was suspended.','critical','{}','push-suspended-security')`).run();
    const queued=await enqueuePushForNotification(env,'push-suspended-security');
    assert.equal(queued.queued,1);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM pi_web_push_outbox WHERE uid='push-suspended'").first()).n),1);
  }finally{await mf.dispose()}
});

test('expired Push subscriptions are retired while dead-letter history is preserved',async()=>{
  const {mf,db}=await createDb('pi-monitor-web-push-expired');
  try{
    const keys=await makeKeys(),env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-expired','push-expired','member','active')").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await saveWebPushSubscription(env,'push-expired',keys.subscription);
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-expired','security.alert','Security','Session revoked','warning','{}','push-source-expired-1'),
            ('push-expired','security.alert','Security','New device signed in','warning','{}','push-source-expired-2')`).run();
    await enqueuePushForNotification(env,'push-source-expired-1');
    await enqueuePushForNotification(env,'push-source-expired-2');
    let sendCount=0;
    const result=await processWebPushOutbox(env,async()=>{sendCount++;return new Response(null,{status:410})},10);
    assert.equal(result.processed,1);
    assert.equal(sendCount,1);
    const rows=await db.prepare("SELECT status,subscription_id,last_error FROM pi_web_push_outbox WHERE uid='push-expired' ORDER BY id").all();
    assert.equal(rows.results.length,2);
    for(const row of rows.results){
      assert.equal(row.status,'dead');
      assert.equal(row.subscription_id,null);
      assert.match(row.last_error,/expired/i);
    }
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM pi_web_push_subscriptions WHERE uid='push-expired'").first()).n),0);
  }finally{await mf.dispose()}
});

 
test('Web Push outbox revalidates channel, event, wallet scope and wallet access before delivery',async()=>{
  const {mf,db}=await createDb('pi-monitor-push-policy-drain');
  try{
    const keys=await makeKeys(),env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-policy','push-policy','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Policy wallet','GTEST-PUSH-POLICY')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('push-policy',1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await saveWebPushSubscription(env,'push-policy',keys.subscription);
    await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('push-policy','wallet.activity',1)").run();
    let sends=0;
    const cases=[
      ['channel',async()=>db.prepare("UPDATE pi_member_push_settings SET enabled=0 WHERE uid='push-policy'").run()],
      ['event',async()=>db.prepare("UPDATE pi_member_notification_event_preferences SET enabled=0 WHERE uid='push-policy' AND event_type='wallet.activity'").run()],
      ['scope',async()=>db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('push-policy','selected') ON CONFLICT(uid) DO UPDATE SET wallet_scope='selected'").run()],
      ['wallet-access',async()=>db.prepare("DELETE FROM pi_member_wallet_access WHERE uid='push-policy' AND wallet_id=1").run()]
    ];
    for(const [name,change] of cases){
      const source='push-policy-'+name;
      await db.prepare("UPDATE pi_member_push_settings SET enabled=1 WHERE uid='push-policy'").run();
      await db.prepare("INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled) VALUES('push-policy','wallet.activity',1) ON CONFLICT(uid,event_type) DO UPDATE SET enabled=1").run();
      await db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('push-policy','all') ON CONFLICT(uid) DO UPDATE SET wallet_scope='all'").run();
      await db.prepare("INSERT OR IGNORE INTO pi_member_wallet_access(uid,wallet_id) VALUES('push-policy',1)").run();
      await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('push-policy','wallet.activity','Wallet activity','Wallet changed','info',?,?)").bind(JSON.stringify({wallet_id:1}),source).run();
      assert.equal((await enqueuePushForNotification(env,source)).queued,1,name+' should queue before the policy changes');
      await change();
      const result=await processWebPushOutbox(env,async()=>{sends++;return new Response(null,{status:201})},10);
      assert.equal(result.processed,0,name+' must not be sent');
      const row=await db.prepare("SELECT status,last_error FROM pi_web_push_outbox WHERE uid='push-policy' AND notification_id=(SELECT id FROM pi_member_notifications WHERE source_key=?)").bind(source).first();
      assert.equal(row.status,'dead',name+' should be dead-lettered');
      assert.match(row.last_error,/changed before delivery/i);
    }
    assert.equal(sends,0);
  }finally{await mf.dispose()}
});

test('Web Push outbox rechecks account status at delivery time while allowing suspended security alerts',async()=>{
  const {mf,db}=await createDb('pi-monitor-push-suspended-drain');
  try{
    const keys=await makeKeys(),env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-drain','push-drain','member','active')").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await saveWebPushSubscription(env,'push-drain',keys.subscription);
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-drain','wallet.activity','Wallet activity','Wallet changed','info','{}','push-drain-wallet')`).run();
    assert.equal((await enqueuePushForNotification(env,'push-drain-wallet')).queued,1);
    await db.prepare("UPDATE pi_auth_members SET status='suspended' WHERE uid='push-drain'").run();

    let sends=0;
    const suppressed=await processWebPushOutbox(env,async()=>{sends++;return new Response(null,{status:201})},10);
    assert.equal(suppressed.processed,0);
    assert.equal(sends,0);
    const suppressedRow=await db.prepare("SELECT status,last_error FROM pi_web_push_outbox WHERE uid='push-drain'").first();
    assert.equal(suppressedRow.status,'dead');
    assert.match(suppressedRow.last_error,/not eligible/i);

    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-drain','security.alert','Security alert','Account access was suspended','critical','{}','push-drain-security')`).run();
    assert.equal((await enqueuePushForNotification(env,'push-drain-security')).queued,1);
    const allowed=await processWebPushOutbox(env,async()=>{sends++;return new Response(null,{status:201})},10);
    assert.equal(allowed.processed,1);
    assert.equal(sends,1);
    const delivered=await db.prepare("SELECT status FROM pi_web_push_outbox WHERE uid='push-drain' AND notification_id=(SELECT id FROM pi_member_notifications WHERE source_key='push-drain-security')").first();
    assert.equal(delivered.status,'sent');
  }finally{await mf.dispose()}
});

test('Web Push daily digest is not delivered after access to a summarized wallet is revoked',async()=>{
  const {mf,db}=await createDb('pi-monitor-push-digest-wallet-revoked');
  try{
    const keys=await makeKeys(),env={DB:db,...keys};
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-digest','push-digest','member','active')").run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('Digest wallet','GTEST-PUSH-DIGEST')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('push-digest',1)").run();
    await db.prepare("INSERT INTO pi_member_notification_settings(uid,delivery_mode,daily_report_hour,timezone,report_format) VALUES('push-digest','daily',0,'UTC','compact')").run();
    await db.prepare("INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope) VALUES('push-digest','selected')").run();
    await db.prepare("INSERT INTO pi_member_notification_wallets(uid,wallet_id,enabled) VALUES('push-digest',1,1)").run();
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await saveWebPushSubscription(env,'push-digest',keys.subscription);
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES('push-digest','wallet.activity','Wallet activity','Activity','info',?,'push-digest-source')")
      .bind(JSON.stringify({wallet_id:1,wallet_name:'Digest wallet',effects_inserted:5})).run();
    const created=await createDailyDigests(env);
    assert.equal(created.created,1);
    const digest=await db.prepare("SELECT id,data_json FROM pi_member_notifications WHERE uid='push-digest' AND notification_type='wallet.digest'").first();
    assert.deepEqual(JSON.parse(digest.data_json).wallet_ids,[1]);
    await db.prepare("DELETE FROM pi_member_wallet_access WHERE uid='push-digest' AND wallet_id=1").run();
    let sends=0;
    const result=await processWebPushOutbox(env,async()=>{sends++;return new Response(null,{status:201})},10);
    assert.equal(result.processed,0);
    assert.equal(sends,0);
    const row=await db.prepare("SELECT status,last_error FROM pi_web_push_outbox WHERE uid='push-digest' AND notification_id=?").bind(digest.id).first();
    assert.equal(row.status,'dead');
    assert.match(row.last_error,/preferences or wallet access changed/i);
  }finally{await mf.dispose()}
});

test('Telegram and Web Push stop claiming remaining outbox rows when a global switch is disabled mid-drain',async()=>{
  const {mf,db}=await createDb('pi-monitor-global-switch-mid-drain');
  try{
    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='telegram_enabled'").run();
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('tg-a','tg-a','member','active'),('tg-b','tg-b','member','active')").run();
    await db.prepare("INSERT INTO pi_telegram_links(uid,chat_id) VALUES('tg-a','1001'),('tg-b','1002')").run();
    await db.prepare("INSERT INTO pi_member_notification_preferences(uid,channel,enabled) VALUES('tg-a','telegram',1),('tg-b','telegram',1)").run();
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('tg-a','security.alert','Security alert','First alert','critical','{}','tg-a-event'),
            ('tg-b','security.alert','Security alert','Second alert','critical','{}','tg-b-event')`).run();
    assert.equal((await enqueueTelegramForNotification({DB:db},'tg-a-event')).queued,1);
    assert.equal((await enqueueTelegramForNotification({DB:db},'tg-b-event')).queued,1);
    await db.prepare("UPDATE pi_telegram_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE status='pending'").run();

    let telegramSends=0;
    const telegram=await processTelegramOutbox({DB:db,TELEGRAM_BOT_TOKEN:'test-bot-token'},async()=>{
      telegramSends++;
      await db.prepare("UPDATE app_settings SET setting_value='false' WHERE setting_key='telegram_enabled'").run();
      return new Response(JSON.stringify({ok:true,result:{message_id:1001}}),{status:200,headers:{'Content-Type':'application/json'}});
    },10);
    assert.equal(telegram.processed,1);
    assert.equal(telegramSends,1);
    const telegramRows=await db.prepare("SELECT uid,status FROM pi_telegram_outbox WHERE uid IN ('tg-a','tg-b') ORDER BY uid").all();
    assert.deepEqual(telegramRows.results.map(row=>[row.uid,row.status]),[['tg-a','sent'],['tg-b','dead']]);

    await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='push_enabled'").run();
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('push-a','push-a','member','active'),('push-b','push-b','member','active')").run();
    const keysA=await makeKeys(),keysB=await makeKeys();
    keysA.subscription.endpoint='https://fcm.googleapis.com/fcm/send/global-switch-a';
    keysB.subscription.endpoint='https://fcm.googleapis.com/fcm/send/global-switch-b';
    const env={DB:db,...keysA};
    await saveWebPushSubscription(env,'push-a',keysA.subscription);
    await saveWebPushSubscription(env,'push-b',keysB.subscription);
    await db.prepare(`INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
      VALUES('push-a','system.announcement','System notice','First notice','info','{}','push-a-event'),
            ('push-b','system.announcement','System notice','Second notice','info','{}','push-b-event')`).run();
    assert.equal((await enqueuePushForNotification(env,'push-a-event')).queued,1);
    assert.equal((await enqueuePushForNotification(env,'push-b-event')).queued,1);
    await db.prepare("UPDATE pi_web_push_outbox SET next_attempt_at=CURRENT_TIMESTAMP WHERE status='pending'").run();

    let pushSends=0;
    const push=await processWebPushOutbox(env,async()=>{
      pushSends++;
      await db.prepare("UPDATE app_settings SET setting_value='false' WHERE setting_key='push_enabled'").run();
      return new Response(null,{status:201});
    },10);
    assert.equal(push.processed,1);
    assert.equal(pushSends,1);
    const pushRows=await db.prepare("SELECT uid,status FROM pi_web_push_outbox WHERE uid IN ('push-a','push-b') ORDER BY uid").all();
    assert.deepEqual(pushRows.results.map(row=>[row.uid,row.status]),[['push-a','sent'],['push-b','dead']]);
  }finally{await mf.dispose()}
});
