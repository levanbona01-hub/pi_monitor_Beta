import { getPublicBillingSettings } from './owner-admin.mjs';
function addCalendarMonths(timestamp,months=1){const d=new Date(timestamp),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+months);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString();}
const apiBase=env=>env.PI_SANDBOX==='true'?'https://api.testnet.minepi.com/v2':'https://api.minepi.com/v2';
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization'}});
const fail=(message,status=400)=>json({success:false,error:message},status);
async function readBody(request){try{return await request.json()}catch{return {}}}
async function piRequest(env,path,method='GET',payload){
 if(!env.PI_API_KEY)throw new Error('Thiếu secret PI_API_KEY trên Cloudflare Worker.');
 const response=await fetch(apiBase(env)+path,{method,headers:{Authorization:'Key '+env.PI_API_KEY,Accept:'application/json',...(payload?{'Content-Type':'application/json'}:{})},...(payload?{body:JSON.stringify(payload)}:{})});
 const data=await response.json().catch(()=>null);
 if(!response.ok){const e=new Error(data?.error||data?.message||('Pi Platform API HTTP '+response.status));e.status=response.status;throw e;}
 return data;
}
function validId(v){return typeof v==='string'&&/^[a-zA-Z0-9_-]{8,160}$/.test(v)}
function validBasicPayment(p,uid,cfg){const m=p?.metadata||{};const addressOk=!cfg.app_wallet_address||String(p?.to_address||'')===cfg.app_wallet_address;return String(p?.user_uid||p?.uid||'')===uid&&Number(p?.amount)===Number(cfg.basic_price_pi)&&addressOk&&m.product==='NEXUS_BASIC_MONTHLY'&&m.plan_code==='BASIC'&&Number(m.billing_period_months||1)===Number(cfg.basic_duration_months)}
async function subscription(env,uid,cfg){
 const r=await env.DB.prepare('SELECT plan_code,expires_at FROM pi_subscriptions WHERE uid=?').bind(uid).first();
 const active=r?.plan_code==='BASIC'&&r.expires_at&&Date.parse(r.expires_at)>Date.now();
 return {plan_code:active?'BASIC':'FREE',plan_name:active?cfg.basic_plan_name:cfg.free_plan_name,expires_at:active?r.expires_at:null,price_pi:cfg.basic_price_pi,billing_period_months:cfg.basic_duration_months,basic_enabled:cfg.basic_enabled,packages:{FREE:{name:cfg.free_plan_name,wallet_limit:cfg.free_wallet_limit,history_limit:cfg.free_history_limit},BASIC:{name:cfg.basic_plan_name,price_pi:cfg.basic_price_pi,duration_months:cfg.basic_duration_months,enabled:cfg.basic_enabled,wallet_limit:cfg.basic_wallet_limit,history_limit:cfg.basic_history_limit}}};
}
export async function handlePiBillingRequest(request,env,actor){
 const u=new URL(request.url),method=request.method.toUpperCase(),cfg=await getPublicBillingSettings(env.DB);
 if(u.pathname==='/api/billing/status'&&method==='GET')return json({success:true,subscription:await subscription(env,actor.uid,cfg)});
 if(u.pathname==='/api/billing/approve'&&method==='POST'){
  const {paymentId}=await readBody(request);if(!validId(paymentId))return fail('Payment ID không hợp lệ.');if(!cfg.basic_enabled)return fail('Gói BASIC hiện đang tạm ngừng đăng ký.',403);if(!cfg.app_wallet_address)return fail('Owner chưa cấu hình public address ví nhận Pi.',503);
  const prior=await env.DB.prepare('SELECT uid,status,amount,to_address,billing_period_months FROM pi_billing_payments WHERE payment_id=?').bind(paymentId).first();
  if(prior&&prior.uid!==actor.uid)return fail('Payment thuộc tài khoản khác.',403);
  if(prior?.status==='completed')return json({success:true,already_completed:true});
  try{
   const p=await piRequest(env,'/payments/'+encodeURIComponent(paymentId));
   if(!validBasicPayment(p,actor.uid,cfg))return fail('Giao dịch không khớp tài khoản, giá BASIC hoặc ví nhận Pi đã cấu hình.',403);
   if(p?.status?.developer_approved!==true)await piRequest(env,'/payments/'+encodeURIComponent(paymentId)+'/approve','POST');
   await env.DB.prepare("INSERT INTO pi_billing_payments(payment_id,uid,plan_code,amount,currency,to_address,billing_period_months,status) VALUES(?,?,'BASIC',?,'PI',?,?, 'approved') ON CONFLICT(payment_id) DO UPDATE SET status='approved',amount=excluded.amount,to_address=excluded.to_address,billing_period_months=excluded.billing_period_months,updated_at=CURRENT_TIMESTAMP").bind(paymentId,actor.uid,String(cfg.basic_price_pi),String(p?.to_address||''),cfg.basic_duration_months).run();
   return json({success:true,approved:true});
  }catch(e){return fail(e.message,e.status||502)}
 }
 if(u.pathname==='/api/billing/recover'&&method==='POST'){
  const {paymentId,txid}=await readBody(request);
  if(!validId(paymentId)||typeof txid!=='string'||!/^[a-fA-F0-9]{32,128}$/.test(txid))return fail('Payment ID hoặc TxID không hợp lệ.');
  const prior=await env.DB.prepare('SELECT uid,status,amount,to_address,billing_period_months FROM pi_billing_payments WHERE payment_id=?').bind(paymentId).first();
  if(prior&&prior.uid!==actor.uid)return fail('Payment thuộc tài khoản khác.',403);
  if(prior?.status==='completed')return json({success:true,subscription:await subscription(env,actor.uid,cfg)});
  const paidCfg=prior?{...cfg,basic_price_pi:Number(prior.amount||cfg.basic_price_pi),app_wallet_address:prior.to_address||cfg.app_wallet_address,basic_duration_months:Number(prior.billing_period_months||cfg.basic_duration_months)}:cfg;
  try{
   const payment=await piRequest(env,'/payments/'+encodeURIComponent(paymentId));
   if(!validBasicPayment(payment,actor.uid,paidCfg)||payment?.status?.transaction_verified!==true||String(payment?.transaction?.txid||'')!==txid)return fail('Thanh toán chưa được Pi xác minh hoặc không khớp.',409);
   await piRequest(env,'/payments/'+encodeURIComponent(paymentId)+'/complete','POST',{txid});
   const verified=await piRequest(env,'/payments/'+encodeURIComponent(paymentId));
   if(verified?.status?.developer_completed!==true||!validBasicPayment(verified,actor.uid,paidCfg))return fail('Pi chưa xác nhận hoàn tất giao dịch.',409);
   await env.DB.prepare("INSERT INTO pi_billing_payments(payment_id,uid,plan_code,amount,currency,to_address,billing_period_months,status,txid,completed_at) VALUES(?,?,'BASIC',?,'PI',?,?,'completed',?,CURRENT_TIMESTAMP) ON CONFLICT(payment_id) DO UPDATE SET status='completed',txid=excluded.txid,to_address=excluded.to_address,billing_period_months=excluded.billing_period_months,completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP").bind(paymentId,actor.uid,String(paidCfg.basic_price_pi),String(paidCfg.app_wallet_address||''),paidCfg.basic_duration_months,txid).run();
   const current=await subscription(env,actor.uid,cfg),base=current.plan_code==='BASIC'&&current.expires_at?Math.max(Date.now(),Date.parse(current.expires_at)):Date.now(),expires=addCalendarMonths(base,paidCfg.basic_duration_months);
   await env.DB.prepare("INSERT INTO pi_subscriptions(uid,plan_code,expires_at,last_payment_id) VALUES(?,'BASIC',?,?) ON CONFLICT(uid) DO UPDATE SET plan_code='BASIC',expires_at=excluded.expires_at,last_payment_id=excluded.last_payment_id,updated_at=CURRENT_TIMESTAMP").bind(actor.uid,expires,paymentId).run();
   return json({success:true,subscription:await subscription(env,actor.uid,cfg)});
  }catch(e){return fail(e.message,e.status||502)}
 }
 if(u.pathname==='/api/billing/complete'&&method==='POST'){
  const {paymentId,txid}=await readBody(request);
  if(!validId(paymentId)||typeof txid!=='string'||!/^[a-fA-F0-9]{32,128}$/.test(txid))return fail('Payment ID hoặc TxID không hợp lệ.');
  const prior=await env.DB.prepare('SELECT uid,status,amount,to_address,billing_period_months FROM pi_billing_payments WHERE payment_id=?').bind(paymentId).first();
  if(!prior||prior.uid!==actor.uid)return fail('Không tìm thấy giao dịch đã được phê duyệt cho tài khoản này.',403);
  if(prior.status==='completed')return json({success:true,already_completed:true,subscription:await subscription(env,actor.uid,cfg)});
  try{
   const p=await piRequest(env,'/payments/'+encodeURIComponent(paymentId)+'/complete','POST',{txid});
   const paidCfg={...cfg,basic_price_pi:Number(prior.amount||cfg.basic_price_pi),app_wallet_address:prior.to_address||cfg.app_wallet_address,basic_duration_months:Number(prior.billing_period_months||cfg.basic_duration_months)};
   if(p?.status?.developer_completed!==true||String(p?.transaction?.txid||p?.txid||'')!==txid||!validBasicPayment(p,actor.uid,paidCfg))return fail('Pi chưa xác nhận hoàn tất; BASIC chưa được kích hoạt.',409);
   const current=await subscription(env,actor.uid,cfg),base=current.plan_code==='BASIC'&&current.expires_at?Math.max(Date.now(),Date.parse(current.expires_at)):Date.now(),expires=addCalendarMonths(base,paidCfg.basic_duration_months);
   await env.DB.prepare("UPDATE pi_billing_payments SET status='completed',txid=?,completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE payment_id=? AND uid=?").bind(txid,paymentId,actor.uid).run();
   await env.DB.prepare("INSERT INTO pi_subscriptions(uid,plan_code,expires_at,last_payment_id) VALUES(?,'BASIC',?,?) ON CONFLICT(uid) DO UPDATE SET plan_code='BASIC',expires_at=excluded.expires_at,last_payment_id=excluded.last_payment_id,updated_at=CURRENT_TIMESTAMP").bind(actor.uid,expires,paymentId).run();
   return json({success:true,subscription:await subscription(env,actor.uid,cfg)});
  }catch(e){return fail(e.message,e.status||502)}
 }
 return null;
}
