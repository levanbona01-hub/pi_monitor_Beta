const PI_PRICE=2;
function addOneCalendarMonth(timestamp){const d=new Date(timestamp),day=d.getUTCDate();d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()+1);const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();d.setUTCDate(Math.min(day,last));return d.toISOString();}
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
function validBasicPayment(p,uid){const m=p?.metadata||{};return String(p?.user_uid||p?.uid||'')===uid&&Number(p?.amount)===PI_PRICE&&m.product==='NEXUS_BASIC_MONTHLY'&&m.plan_code==='BASIC'}
async function subscription(env,uid){
 const r=await env.DB.prepare('SELECT plan_code,expires_at FROM pi_subscriptions WHERE uid=?').bind(uid).first();
 const active=r?.plan_code==='BASIC'&&r.expires_at&&Date.parse(r.expires_at)>Date.now();
 return {plan_code:active?'BASIC':'FREE',plan_name:active?'BASIC':'FREE',expires_at:active?r.expires_at:null,price_pi:2,billing_period:'monthly'};
}
export async function handlePiBillingRequest(request,env,actor){
 const u=new URL(request.url),method=request.method.toUpperCase();
 if(u.pathname==='/api/billing/status'&&method==='GET')return json({success:true,subscription:await subscription(env,actor.uid)});
 if(u.pathname==='/api/billing/approve'&&method==='POST'){
  const {paymentId}=await readBody(request);if(!validId(paymentId))return fail('Payment ID không hợp lệ.');
  const prior=await env.DB.prepare('SELECT uid,status FROM pi_billing_payments WHERE payment_id=?').bind(paymentId).first();
  if(prior&&prior.uid!==actor.uid)return fail('Payment thuộc tài khoản khác.',403);
  if(prior?.status==='completed')return json({success:true,already_completed:true});
  try{
   const p=await piRequest(env,'/payments/'+encodeURIComponent(paymentId));
   if(!validBasicPayment(p,actor.uid))return fail('Giao dịch không khớp tài khoản hoặc gói BASIC 2 Pi.',403);
   if(p?.status?.developer_approved!==true)await piRequest(env,'/payments/'+encodeURIComponent(paymentId)+'/approve','POST');
   await env.DB.prepare("INSERT INTO pi_billing_payments(payment_id,uid,plan_code,amount,currency,status) VALUES(?,?,'BASIC','2','PI','approved') ON CONFLICT(payment_id) DO UPDATE SET status='approved',updated_at=CURRENT_TIMESTAMP").bind(paymentId,actor.uid).run();
   return json({success:true,approved:true});
  }catch(e){return fail(e.message,e.status||502)}
 }
 if(u.pathname==='/api/billing/recover'&&method==='POST'){
  const {paymentId,txid}=await readBody(request);
  if(!validId(paymentId)||typeof txid!=='string'||!/^[a-fA-F0-9]{32,128}$/.test(txid))return fail('Payment ID hoặc TxID không hợp lệ.');
  const prior=await env.DB.prepare('SELECT uid,status FROM pi_billing_payments WHERE payment_id=?').bind(paymentId).first();
  if(prior&&prior.uid!==actor.uid)return fail('Payment thuộc tài khoản khác.',403);
  if(prior?.status==='completed')return json({success:true,subscription:await subscription(env,actor.uid)});
  try{
   const payment=await piRequest(env,'/payments/'+encodeURIComponent(paymentId));
   if(!validBasicPayment(payment,actor.uid)||payment?.status?.transaction_verified!==true||String(payment?.transaction?.txid||'')!==txid)return fail('Thanh toán chưa được Pi xác minh hoặc không khớp.',409);
   await piRequest(env,'/payments/'+encodeURIComponent(paymentId)+'/complete','POST',{txid});
   const verified=await piRequest(env,'/payments/'+encodeURIComponent(paymentId));
   if(verified?.status?.developer_completed!==true||!validBasicPayment(verified,actor.uid))return fail('Pi chưa xác nhận hoàn tất giao dịch.',409);
   await env.DB.prepare("INSERT INTO pi_billing_payments(payment_id,uid,plan_code,amount,currency,status,txid,completed_at) VALUES(?,?,'BASIC','2','PI','completed',?,CURRENT_TIMESTAMP) ON CONFLICT(payment_id) DO UPDATE SET status='completed',txid=excluded.txid,completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP").bind(paymentId,actor.uid,txid).run();
   const current=await subscription(env,actor.uid),base=current.plan_code==='BASIC'&&current.expires_at?Math.max(Date.now(),Date.parse(current.expires_at)):Date.now(),expires=addOneCalendarMonth(base);
   await env.DB.prepare("INSERT INTO pi_subscriptions(uid,plan_code,expires_at,last_payment_id) VALUES(?,'BASIC',?,?) ON CONFLICT(uid) DO UPDATE SET plan_code='BASIC',expires_at=excluded.expires_at,last_payment_id=excluded.last_payment_id,updated_at=CURRENT_TIMESTAMP").bind(actor.uid,expires,paymentId).run();
   return json({success:true,subscription:await subscription(env,actor.uid)});
  }catch(e){return fail(e.message,e.status||502)}
 }
 if(u.pathname==='/api/billing/complete'&&method==='POST'){
  const {paymentId,txid}=await readBody(request);
  if(!validId(paymentId)||typeof txid!=='string'||!/^[a-fA-F0-9]{32,128}$/.test(txid))return fail('Payment ID hoặc TxID không hợp lệ.');
  const prior=await env.DB.prepare('SELECT uid,status FROM pi_billing_payments WHERE payment_id=?').bind(paymentId).first();
  if(!prior||prior.uid!==actor.uid)return fail('Không tìm thấy giao dịch đã được phê duyệt cho tài khoản này.',403);
  if(prior.status==='completed')return json({success:true,already_completed:true,subscription:await subscription(env,actor.uid)});
  try{
   const p=await piRequest(env,'/payments/'+encodeURIComponent(paymentId)+'/complete','POST',{txid});
   if(p?.status?.developer_completed!==true||String(p?.transaction?.txid||p?.txid||'')!==txid||!validBasicPayment(p,actor.uid))return fail('Pi chưa xác nhận hoàn tất; BASIC chưa được kích hoạt.',409);
   const current=await subscription(env,actor.uid),base=current.plan_code==='BASIC'&&current.expires_at?Math.max(Date.now(),Date.parse(current.expires_at)):Date.now(),expires=new Date(base+MONTH_MS).toISOString();
   await env.DB.prepare("UPDATE pi_billing_payments SET status='completed',txid=?,completed_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP WHERE payment_id=? AND uid=?").bind(txid,paymentId,actor.uid).run();
   await env.DB.prepare("INSERT INTO pi_subscriptions(uid,plan_code,expires_at,last_payment_id) VALUES(?,'BASIC',?,?) ON CONFLICT(uid) DO UPDATE SET plan_code='BASIC',expires_at=excluded.expires_at,last_payment_id=excluded.last_payment_id,updated_at=CURRENT_TIMESTAMP").bind(actor.uid,expires,paymentId).run();
   return json({success:true,subscription:await subscription(env,actor.uid)});
  }catch(e){return fail(e.message,e.status||502)}
 }
 return null;
}
