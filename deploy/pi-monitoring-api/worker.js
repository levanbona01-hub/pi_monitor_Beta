/**
 * Pi Wallet Basic — clean Cloudflare Worker
 * Required binding: DB (D1)
 * Variables: PI_SANDBOX=true|false, PI_APP_ID
 * Secrets: PI_API_KEY, OWNER_ADMIN_KEY
 * Apply ONLY migrations/0000_pi_wallet_basic.sql before deploying.
 */
const COOKIE = "pw_session";
const DAY = 86400;
const json = (data, status=200, headers={}) => new Response(JSON.stringify(data), {status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"no-store",...headers}});
const fail = (error,status=400) => json({success:false,error},status);
const now = () => new Date().toISOString();
const hex = b => [...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,"0")).join("");
const digest = async s => hex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)));
const token = (n=32) => { const b=crypto.getRandomValues(new Uint8Array(n)); return btoa(String.fromCharCode(...b)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,""); };
const safeEq = (a,b) => {a=String(a||"");b=String(b||"");let d=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)d|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return d===0;};
const body = async req => {try{return await req.json()}catch{return null}};
// Pi Platform API uses api.minepi.com for /v2 endpoints in both app environments.
const envBase = env => env.PI_SANDBOX==="false" ? "https://api.minepi.com" : "https://api.testnet.minepi.com";
const platform = async (env,path,options={}) => {
  if(!env.PI_API_KEY) throw new Error("PI_API_KEY chưa được cấu hình.");
  const r=await fetch(envBase(env)+path,{...options,headers:{"Authorization":"Key "+env.PI_API_KEY,"Content-Type":"application/json",...(options.headers||{})}});
  const d=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error(d.message||d.error||"Pi Platform API từ chối yêu cầu ("+r.status+").");
  return d;
};
const setting = async (db,key,fallback="") => (await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key=?").bind(key).first())?.setting_value ?? fallback;
const planFor = async (db,uid) => {
  let s=await db.prepare("SELECT plan_code,starts_at,expires_at FROM subscriptions WHERE uid=?").bind(uid).first();
  if(!s) {await db.prepare("INSERT OR IGNORE INTO subscriptions(uid,plan_code) VALUES(?,'FREE')").bind(uid).run();s={plan_code:"FREE"};}
  if(s.plan_code==="BASIC" && s.expires_at && Date.parse(s.expires_at)<=Date.now()){
    await db.prepare("UPDATE subscriptions SET plan_code='FREE',starts_at=NULL,expires_at=NULL,updated_at=CURRENT_TIMESTAMP WHERE uid=?").bind(uid).run();s.plan_code="FREE";
  }
  const p=await db.prepare("SELECT * FROM plans WHERE plan_code=?").bind(s.plan_code).first();
  return p || await db.prepare("SELECT * FROM plans WHERE plan_code='FREE'").first();
};
const authMember = async (req,env) => {
  const raw=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
  if(!raw) return null;
  const row=await env.DB.prepare("SELECT s.uid,m.username,m.status FROM member_sessions s JOIN members m ON m.uid=s.uid WHERE s.session_hash=? AND s.revoked_at IS NULL AND s.expires_at>?").bind(await digest(raw),now()).first();
  if(!row || row.status!=="active") return null;
  return row;
};
const authOwner = async (req,env) => {
  const raw=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();
  if(!raw) return null;
  return await env.DB.prepare("SELECT token_hash FROM owner_sessions WHERE token_hash=? AND revoked_at IS NULL AND expires_at>?").bind(await digest(raw),now()).first();
};
const requireMember = async (req,env) => {const u=await authMember(req,env);if(!u)throw Object.assign(new Error("Phiên đăng nhập không hợp lệ hoặc đã hết hạn."),{status:401});return u;};
const requireOwner = async (req,env) => {const u=await authOwner(req,env);if(!u)throw Object.assign(new Error("Cần đăng nhập Owner."),{status:401});return u;};
const expectedPiNetwork = env => env.PI_SANDBOX==="false" ? "Pi Network" : "Pi Testnet";
const validateBasicPayment = (pay,env,uid,basic,{requireTransaction=false}={}) => {
 if(!pay || pay.direction!=="user_to_app") throw new Error("Payment không phải giao dịch từ người dùng đến ứng dụng.");
 if(pay.user_uid!==uid) throw new Error("Payment không thuộc tài khoản Pi đang đăng nhập.");
 if(pay.network!==expectedPiNetwork(env)) throw new Error("Payment thuộc sai mạng Pi.");
 if(Number(pay.amount)!==Number(basic.price_pi)) throw new Error("Số Pi thanh toán không khớp giá gói BASIC.");
 if(pay.metadata?.plan_code!=="BASIC" || pay.metadata?.uid!==uid) throw new Error("Thông tin gói trong Payment không hợp lệ.");
 if(pay.status?.cancelled || pay.status?.user_cancelled) throw new Error("Payment đã bị hủy.");
 if(requireTransaction && (!pay.transaction?.txid || pay.transaction.txid!==requireTransaction || pay.transaction.verified!==true || pay.status?.transaction_verified!==true)) throw new Error("Giao dịch blockchain chưa được Pi xác minh hoặc TxID không khớp.");
};
const completeBasicPayment = async (db,env,pay,txid,basic,uid) => {
 validateBasicPayment(pay,env,uid,basic,{requireTransaction:txid});
 const existing=await db.prepare("SELECT uid,status FROM pi_payments WHERE payment_id=?").bind(pay.identifier).first();
 if(existing && existing.uid!==uid) throw new Error("Payment đã được liên kết với tài khoản khác.");
 await db.prepare("INSERT OR IGNORE INTO pi_payments(payment_id,uid,plan_code,amount_pi,destination_address,billing_period_months,status) VALUES(?,?,'BASIC',?,?,?,'approved')").bind(pay.identifier,uid,String(pay.amount),String(pay.to_address||""),Number(basic.duration_months||1)).run();
 if(!pay.status?.developer_completed){
  await platform(env,"/v2/payments/"+encodeURIComponent(pay.identifier)+"/complete",{method:"POST",body:JSON.stringify({txid})});
 }
 const row=await db.prepare("SELECT uid FROM pi_payments WHERE payment_id=?").bind(pay.identifier).first();
 if(!row || row.uid!==uid) throw new Error("Không thể xác nhận bản ghi thanh toán.");
 const start=now(),months=Number(basic.duration_months||1),end=new Date();end.setMonth(end.getMonth()+months);
 await db.batch([
  db.prepare("UPDATE pi_payments SET status='completed',txid=?,completed_at=COALESCE(completed_at,?),updated_at=CURRENT_TIMESTAMP WHERE payment_id=? AND uid=?").bind(txid,start,pay.identifier,uid),
  db.prepare("INSERT INTO subscriptions(uid,plan_code,starts_at,expires_at,last_payment_id,updated_at) VALUES(?,'BASIC',?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(uid) DO UPDATE SET plan_code='BASIC',starts_at=excluded.starts_at,expires_at=excluded.expires_at,last_payment_id=excluded.last_payment_id,updated_at=CURRENT_TIMESTAMP").bind(uid,start,end.toISOString(),pay.identifier)
 ]);
 return {success:true,status:"completed"};
};
const publicPlans = async db => {
 const rows=await db.prepare("SELECT plan_code,plan_name,price_pi,billing_period,duration_months,wallet_limit,transaction_limit,is_enabled FROM plans ORDER BY CASE plan_code WHEN 'FREE' THEN 0 ELSE 1 END").all();
 return rows.results||[];
};
const memberInfo = async (db,u) => {
 const p=await planFor(db,u.uid);
 const sub=await db.prepare("SELECT plan_code,starts_at,expires_at FROM subscriptions WHERE uid=?").bind(u.uid).first();
 const count=await db.prepare("SELECT COUNT(*) n FROM wallets WHERE uid=?").bind(u.uid).first();
 return {uid:u.uid,username:u.username,plan:{code:p.plan_code,name:p.plan_name,expires_at:sub?.expires_at||null,wallet_limit:p.wallet_limit,transaction_limit:p.transaction_limit},wallet_count:count?.n||0};
};
const cors = (req,env) => {
 const origin=req.headers.get("Origin")||"*";
 const allowed=(env.ALLOWED_ORIGIN||"").split(",").map(x=>x.trim()).filter(Boolean);
 const ok=origin==="null"||origin==="*"||!allowed.length||allowed.includes(origin);
 return {"access-control-allow-origin":ok?origin:"null","access-control-allow-methods":"GET,POST,PATCH,DELETE,OPTIONS","access-control-allow-headers":"Content-Type,Authorization","access-control-max-age":"86400","vary":"Origin"};
};
async function route(req,env){
 const url=new URL(req.url), path=url.pathname.replace(/\/$/,"")||"/", method=req.method;
 if(method==="OPTIONS") return new Response(null,{status:204,headers:cors(req,env)});
 if(path==="/health"||path==="/api/health"){
  const db=!!env.DB; let dbOk=false;try{if(db){await env.DB.prepare("SELECT 1").first();dbOk=true;}}catch{}
  return json({success:true,app:"Nexus Monitor",version:"2026-12-23-mainnet-wallet-testnet-billing",environment:"TESTNET",data_network:"MAINNET",payment_network:"TESTNET",ready:{database:dbOk,pi_api_key:!!env.PI_API_KEY,owner_key:!!env.OWNER_ADMIN_KEY},optional:{oauth_client_id_configured:!!env.PI_APP_ID}},200);
 }
 if(path==="/api/public-config"&&method==="GET") return json({success:true,app_id:env.PI_APP_ID||"",testnet:env.PI_SANDBOX!=="false",data_network:"MAINNET",payment_network:"TESTNET",plans:await publicPlans(env.DB)});
 if(path==="/api/auth/pi"&&method==="POST"){
  const b=await body(req);if(!b?.accessToken)return fail("Thiếu Pi access token.");
  const me=await fetch(envBase(env)+"/v2/me",{headers:{Authorization:"Bearer "+b.accessToken}});
  const meData=await me.json().catch(()=>({}));
  // Pi Platform API may wrap the verified Pioneer DTO in { user: {...} }.
  const profile=meData.user||meData;
  if(!me.ok||!profile.uid||!profile.username){
   const detail=meData.message||meData.error||meData.error_message||("Pi API HTTP "+me.status);
   return fail("Pi không xác minh được Access Token: "+String(detail).slice(0,240),me.status===401?401:502);
  }
  await env.DB.prepare("INSERT INTO members(uid,username,last_login_at) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET username=excluded.username,last_login_at=excluded.last_login_at,updated_at=CURRENT_TIMESTAMP").bind(profile.uid,profile.username,now()).run();
  await env.DB.prepare("INSERT OR IGNORE INTO subscriptions(uid,plan_code) VALUES(?,'FREE')").bind(profile.uid).run();
  const session=token(32),expires=new Date(Date.now()+7*DAY*1000).toISOString();
  await env.DB.prepare("INSERT INTO member_sessions(session_hash,uid,expires_at) VALUES(?,?,?)").bind(await digest(session),profile.uid,expires).run();
  const info=await memberInfo(env.DB,{uid:profile.uid,username:profile.username});
  return json({success:true,token:session,expires_at:expires,user:info});
 }
 if(path==="/api/logout"&&method==="POST"){
  const raw=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();if(raw)await env.DB.prepare("UPDATE member_sessions SET revoked_at=? WHERE session_hash=?").bind(now(),await digest(raw)).run();
  return json({success:true});
 }
 if(path==="/api/me"&&method==="GET"){const u=await requireMember(req,env);return json({success:true,user:await memberInfo(env.DB,u)});}
 if(path==="/api/wallets"&&method==="GET"){
  const u=await requireMember(req,env),p=await planFor(env.DB,u.uid);
  const r=await env.DB.prepare("SELECT w.id,w.label,w.address,w.is_enabled,w.created_at,s.available_pi,s.locked_pi,s.total_pi,s.account_json,s.synced_at FROM wallets w LEFT JOIN wallet_snapshots s ON s.wallet_id=w.id WHERE w.uid=? ORDER BY w.id DESC").bind(u.uid).all();
  const wallets=(r.results||[]).map(w=>{let snap={};try{snap=JSON.parse(w.account_json||"{}")}catch{};return {...w,token_count:(snap.account?.balances||[]).length,claimable_count:(snap.claimables||[]).length,data_network:"MAINNET"};});
  const totals=wallets.reduce((a,w)=>({available_pi:a.available_pi+Number(w.available_pi||0),locked_pi:a.locked_pi+Number(w.locked_pi||0),total_pi:a.total_pi+Number(w.total_pi||0)}),{available_pi:0,locked_pi:0,total_pi:0});
  return json({success:true,wallets,totals,limit:p.wallet_limit,data_network:"MAINNET",payment_network:"TESTNET"});
 }
 if(path==="/api/wallets"&&method==="POST"){
  const u=await requireMember(req,env),b=await body(req);const address=String(b?.address||"").trim(),label=String(b?.label||"").trim().slice(0,80);
  if(!/^G[A-Z2-7]{55}$/.test(address))return fail("Địa chỉ ví Pi công khai không hợp lệ.");
  const p=await planFor(env.DB,u.uid),count=await env.DB.prepare("SELECT COUNT(*) n FROM wallets WHERE uid=?").bind(u.uid).first();
  if(count.n>=p.wallet_limit)return fail("Đã đạt giới hạn "+p.wallet_limit+" ví của gói "+p.plan_name+".",409);
  try{const r=await env.DB.prepare("INSERT INTO wallets(uid,label,address) VALUES(?,?,?)").bind(u.uid,label,address).run();return json({success:true,id:r.meta.last_row_id});}catch(e){return fail("Ví đã tồn tại hoặc không thể thêm.");}
 }
 const walletMatch=path.match(/^\/api\/wallets\/(\d+)$/);
 if(walletMatch&&(method==="PATCH"||method==="DELETE")){
  const u=await requireMember(req,env),id=Number(walletMatch[1]),owned=await env.DB.prepare("SELECT id FROM wallets WHERE id=? AND uid=?").bind(id,u.uid).first();if(!owned)return fail("Không tìm thấy ví.",404);
  if(method==="DELETE"){await env.DB.prepare("DELETE FROM wallets WHERE id=? AND uid=?").bind(id,u.uid).run();return json({success:true});}
  const b=await body(req);await env.DB.prepare("UPDATE wallets SET label=COALESCE(?,label),is_enabled=COALESCE(?,is_enabled),updated_at=CURRENT_TIMESTAMP WHERE id=? AND uid=?").bind(b?.label===undefined?null:String(b.label).slice(0,80),b?.enabled===undefined?null:(b.enabled?1:0),id,u.uid).run();return json({success:true});
 }
 if(path==="/api/wallets/sync"&&method==="POST"){
  const u=await requireMember(req,env),r=await env.DB.prepare("SELECT * FROM wallets WHERE uid=? AND is_enabled=1 ORDER BY id").bind(u.uid).all();
  const results=[];for(const w of r.results||[]){try{results.push(await syncWallet(env.DB,env,w));}catch(e){results.push({id:w.id,address:w.address,success:false,error:e.message});}}
  return json({success:true,results});
 }
 const syncMatch=path.match(/^\/api\/wallets\/(\d+)\/sync$/);
 if(syncMatch&&method==="POST"){
  const u=await requireMember(req,env),w=await env.DB.prepare("SELECT * FROM wallets WHERE id=? AND uid=?").bind(Number(syncMatch[1]),u.uid).first();if(!w)return fail("Không tìm thấy ví.",404);
  return json({success:true,result:await syncWallet(env.DB,env,w)});
 }
 const detailMatch=path.match(/^\/api\/wallets\/(\d+)$/);
 if(detailMatch&&method==="GET"){
  const u=await requireMember(req,env),id=Number(detailMatch[1]),w=await env.DB.prepare("SELECT * FROM wallets WHERE id=? AND uid=?").bind(id,u.uid).first();if(!w)return fail("Không tìm thấy ví.",404);
  const snap=await env.DB.prepare("SELECT * FROM wallet_snapshots WHERE wallet_id=?").bind(id).first();
  const tx=await env.DB.prepare("SELECT effect_id,tx_hash,occurred_at,transaction_type,amount,fee,from_address,to_address,memo,ledger_sequence FROM wallet_transactions WHERE wallet_id=? ORDER BY occurred_at DESC,id DESC LIMIT 50").bind(id).all();
  let saved={};try{saved=JSON.parse(snap?.account_json||"{}")}catch{}
  const tokens=(saved.account?.balances||[]).map(b=>{const native=b.asset_type==="native",amount=Number(b.balance||0),selling=Number(b.selling_liabilities||0);return {display_name:native?"Pi Network (PI)":String(b.asset_code||"Token"),asset_type:b.asset_type||"",asset_code:native?"PI":String(b.asset_code||""),asset_issuer:b.asset_issuer||"",total_balance:amount,available_balance:amount-selling,selling_liabilities:selling,buying_liabilities:Number(b.buying_liabilities||0),updated_at:snap?.synced_at||null};});
  const claimables=(saved.claimables||[]).map(c=>({balance_id:c.id||"",amount:Number(c.amount||0),unlock_at:JSON.stringify(c.claimants||[]),last_modified_ledger:c.last_modified_ledger||null,asset_type:c.asset_type||"",asset_code:c.asset_code||"PI",asset_issuer:c.asset_issuer||""}));
  return json({success:true,wallet:w,snapshot:snap,account:{available_pi:snap?.available_pi||"0",locked_pi:snap?.locked_pi||"0",total_pi_assets:snap?.total_pi||"0"},tokens,claimables,transactions:tx.results||[],data_network:"MAINNET"});
 }
 if(path==="/api/billing/status"&&method==="GET"){const u=await requireMember(req,env),p=await planFor(env.DB,u.uid),s=await env.DB.prepare("SELECT * FROM subscriptions WHERE uid=?").bind(u.uid).first(),payments=await env.DB.prepare("SELECT payment_id,status,amount_pi,created_at,completed_at FROM pi_payments WHERE uid=? ORDER BY created_at DESC LIMIT 10").bind(u.uid).all();return json({success:true,plan:p,subscription:s,payments:payments.results||[]});}
 if(path==="/api/billing/approve"&&method==="POST"){
  const u=await requireMember(req,env),b=await body(req),id=String(b?.paymentId||"");if(!id)return fail("Thiếu paymentId.");
  const basic=await env.DB.prepare("SELECT * FROM plans WHERE plan_code='BASIC'").first();
  if(!basic||!basic.is_enabled)return fail("Gói BASIC hiện không mở đăng ký.",409);
  const pay=await platform(env,"/v2/payments/"+encodeURIComponent(id));
  validateBasicPayment(pay,env,u.uid,basic);
  if(pay.status?.developer_completed)return json({success:true,status:"completed"});
  if(!pay.status?.developer_approved)await platform(env,"/v2/payments/"+encodeURIComponent(id)+"/approve",{method:"POST",body:"{}"});
  await env.DB.prepare("INSERT INTO pi_payments(payment_id,uid,plan_code,amount_pi,destination_address,billing_period_months,status) VALUES(?,?,'BASIC',?,?,?,'approved') ON CONFLICT(payment_id) DO UPDATE SET status=CASE WHEN pi_payments.status='completed' THEN 'completed' ELSE 'approved' END,updated_at=CURRENT_TIMESTAMP WHERE pi_payments.uid=excluded.uid").bind(id,u.uid,String(pay.amount),String(pay.to_address||""),Number(basic.duration_months||1)).run();
  const saved=await env.DB.prepare("SELECT uid FROM pi_payments WHERE payment_id=?").bind(id).first();
  if(!saved||saved.uid!==u.uid)return fail("Payment đã được liên kết với tài khoản khác.",409);
  return json({success:true,status:"approved"});
 }
 if(path==="/api/billing/complete"&&method==="POST"){
  const u=await requireMember(req,env),b=await body(req),id=String(b?.paymentId||""),txid=String(b?.txid||"");if(!id||!txid)return fail("Thiếu paymentId hoặc txid.");
  const basic=await env.DB.prepare("SELECT * FROM plans WHERE plan_code='BASIC'").first();
  if(!basic)return fail("Không tìm thấy gói BASIC.",404);
  const pay=await platform(env,"/v2/payments/"+encodeURIComponent(id));
  return json(await completeBasicPayment(env.DB,env,pay,txid,basic,u.uid));
 }
 if(path==="/api/billing/recover"&&method==="POST"){
  const u=await requireMember(req,env),b=await body(req),id=String(b?.paymentId||"");if(!id)return fail("Thiếu paymentId.");
  const basic=await env.DB.prepare("SELECT * FROM plans WHERE plan_code='BASIC'").first();
  if(!basic)return fail("Không tìm thấy gói BASIC.",404);
  const pay=await platform(env,"/v2/payments/"+encodeURIComponent(id));
  const txid=String(pay.transaction?.txid||"");
  if(!txid)return fail("Payment chưa có giao dịch blockchain để khôi phục.",409);
  return json(await completeBasicPayment(env.DB,env,pay,txid,basic,u.uid));
 }
 if(path==="/api/owner/login"&&method==="POST"){
  const b=await body(req);if(!env.OWNER_ADMIN_KEY||!safeEq(b?.key,env.OWNER_ADMIN_KEY))return fail("Owner key không hợp lệ.",401);
  const t=token(32),exp=new Date(Date.now()+12*3600000).toISOString();await env.DB.prepare("INSERT INTO owner_sessions(token_hash,expires_at) VALUES(?,?)").bind(await digest(t),exp).run();return json({success:true,token:t,expires_at:exp});
 }
 if(path==="/api/owner/logout"&&method==="POST"){const raw=(req.headers.get("authorization")||"").replace(/^Bearer\s+/i,"").trim();if(raw)await env.DB.prepare("UPDATE owner_sessions SET revoked_at=? WHERE token_hash=?").bind(now(),await digest(raw)).run();return json({success:true});}
 if(path==="/api/owner/settings"&&(method==="GET"||method==="POST")){
  await requireOwner(req,env);
  const keys=["billing_app_wallet_address","billing_free_plan_name","billing_free_wallet_limit","billing_free_transaction_limit","billing_basic_plan_name","billing_basic_price_pi","billing_basic_duration_months","billing_basic_enabled","billing_basic_wallet_limit","billing_basic_transaction_limit"];
  if(method==="POST"){
   const b=await body(req),s=b?.settings||{};
   const vals={
    billing_app_wallet_address:String(s.app_wallet_address||"").trim(),
    billing_free_plan_name:String(s.free_plan_name||"FREE").slice(0,40),
    billing_free_wallet_limit:String(clampInt(s.free_wallet_limit,1,10000,10)),
    billing_free_transaction_limit:String(clampInt(s.free_transaction_limit,1,50,50)),
    billing_basic_plan_name:String(s.basic_plan_name||"BASIC").slice(0,40),
    billing_basic_price_pi:String(Number(s.basic_price_pi)||2),
    billing_basic_duration_months:String(clampInt(s.basic_duration_months,1,12,1)),
    billing_basic_enabled:s.basic_enabled?"true":"false",
    billing_basic_wallet_limit:String(clampInt(s.basic_wallet_limit,1,10000,10)),
    billing_basic_transaction_limit:String(clampInt(s.basic_transaction_limit,1,50,50))
   };
   const stmts=keys.map(k=>env.DB.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES(?,?) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP").bind(k,vals[k]));
   stmts.push(env.DB.prepare("UPDATE plans SET plan_name=?,wallet_limit=?,transaction_limit=?,updated_at=CURRENT_TIMESTAMP WHERE plan_code='FREE'").bind(vals.billing_free_plan_name,Number(vals.billing_free_wallet_limit),Number(vals.billing_free_transaction_limit)));
   stmts.push(env.DB.prepare("UPDATE plans SET plan_name=?,price_pi=?,duration_months=?,wallet_limit=?,transaction_limit=?,is_enabled=?,updated_at=CURRENT_TIMESTAMP WHERE plan_code='BASIC'").bind(vals.billing_basic_plan_name,vals.billing_basic_price_pi,Number(vals.billing_basic_duration_months),Number(vals.billing_basic_wallet_limit),Number(vals.billing_basic_transaction_limit),vals.billing_basic_enabled==="true"?1:0));
   await env.DB.batch(stmts);
  }
  const s={};for(const k of keys)s[k]=await setting(env.DB,k);
  return json({success:true,settings:{app_wallet_address:s.billing_app_wallet_address,free_plan_name:s.billing_free_plan_name,free_wallet_limit:Number(s.billing_free_wallet_limit),free_transaction_limit:Number(s.billing_free_transaction_limit),basic_plan_name:s.billing_basic_plan_name,basic_price_pi:Number(s.billing_basic_price_pi),basic_duration_months:Number(s.billing_basic_duration_months),basic_enabled:s.billing_basic_enabled==="true",basic_wallet_limit:Number(s.billing_basic_wallet_limit),basic_transaction_limit:Number(s.billing_basic_transaction_limit)}});
 }
 return fail("Không tìm thấy endpoint.",404);
}
function clampInt(v,min,max,fallback){const n=Number(v);return Number.isInteger(n)?Math.max(min,Math.min(max,n)):fallback;}
async function syncWallet(db,env,w){
 // Wallet balances/tokens/claimables always come from Pi MAINNET.
 const base="https://api.mainnet.minepi.com";
 const ar=await fetch(base+"/accounts/"+encodeURIComponent(w.address),{headers:{Accept:"application/json"}});
 const account=await ar.json().catch(()=>{});
 if(!ar.ok)throw new Error(account.detail||"Không đọc được tài khoản từ Pi Mainnet Horizon (HTTP "+ar.status+").");
 if(!Array.isArray(account.balances))throw new Error("Pi Mainnet không trả về danh sách số dư hợp lệ.");
 const claimUrl=base+"/claimable_balances?claimant="+encodeURIComponent(w.address)+"&limit=200&order=desc";
 const cr=await fetch(claimUrl,{headers:{Accept:"application/json"}});
 const cd=await cr.json().catch(()=>{});
 if(!cr.ok)throw new Error(cd.detail||"Không đọc được Pi khóa/Claimable từ Mainnet (HTTP "+cr.status+").");
 let claimables=cd._embedded?.records||[],next=cd._links?.next?.href||"",pages=1;
 while(next&&pages<10){
  const nr=await fetch(next,{headers:{Accept:"application/json"}}),nd=await nr.json().catch(()=>{});
  if(!nr.ok)throw new Error("Không tải hết danh sách Pi khóa trên Mainnet.");
  const batch=nd._embedded?.records||[];claimables.push(...batch);next=nd._links?.next?.href||"";pages++;
  if(!batch.length)break;
 }
 const native=account.balances.find(x=>x.asset_type==="native");
 const available=String(native?.balance||"0");
 const locked=String(claimables.filter(x=>x.asset_type==="native").reduce((sum,x)=>sum+Number(x.amount||0),0));
 const total=String(Number(available)+Number(locked));
 const page=await fetch(base+"/accounts/"+encodeURIComponent(w.address)+"/payments?limit=50&order=desc",{headers:{Accept:"application/json"}});
 const pd=await page.json().catch(()=>({}));if(!page.ok)throw new Error(pd.detail||"Không đọc được lịch sử giao dịch Mainnet.");
 const effects=pd._embedded?.records||[];
 const snapshot={account_id:account.id,sequence:account.sequence,account,claimables};
 await db.prepare("INSERT INTO wallet_snapshots(wallet_id,available_pi,locked_pi,total_pi,ledger_sequence,account_json,synced_at) VALUES(?,?,?,?,?,?,?) ON CONFLICT(wallet_id) DO UPDATE SET available_pi=excluded.available_pi,locked_pi=excluded.locked_pi,total_pi=excluded.total_pi,ledger_sequence=excluded.ledger_sequence,account_json=excluded.account_json,synced_at=excluded.synced_at").bind(w.id,available,locked,total,String(account.sequence||""),JSON.stringify(snapshot),now()).run();
 for(const e of effects){
  const id=String(e.id||e.paging_token||e.transaction_hash||"");if(!id)continue;
  await db.prepare("INSERT OR IGNORE INTO wallet_transactions(wallet_id,effect_id,tx_hash,occurred_at,transaction_type,amount,fee,asset_code,from_address,to_address,memo,ledger_sequence,raw_json) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)").bind(w.id,id,e.transaction_hash||"",e.created_at||"",e.type||e.type_i||"payment",e.amount||"0",e.fee_charged||"0",e.asset_code||"PI",e.from||"",e.to||"",e.memo||"",String(e.ledger||""),JSON.stringify(e)).run();
 }
 const owner=await db.prepare("SELECT uid FROM wallets WHERE id=?").bind(w.id).first();const plan=owner?await planFor(db,owner.uid):null;const keep=Number(plan?.transaction_limit||50);await db.prepare("DELETE FROM wallet_transactions WHERE wallet_id=? AND id NOT IN(SELECT id FROM wallet_transactions WHERE wallet_id=? ORDER BY occurred_at DESC,id DESC LIMIT ?)").bind(w.id,w.id,keep).run();
 return {id:w.id,address:w.address,success:true,available_pi:available,locked_pi:locked,total_pi:total,token_count:account.balances.length,claimable_count:claimables.length,transactions_received:effects.length,synced_at:now(),data_network:"MAINNET"};
}
export default {async fetch(req,env){
 const headers=cors(req,env);
 try{const response=await route(req,env);const h=new Headers(response.headers);for(const [k,v] of Object.entries(headers))h.set(k,v);return new Response(response.body,{status:response.status,headers:h});}
 catch(e){return json({success:false,error:e.message||"Lỗi máy chủ."},e.status||500,headers);}
}};
