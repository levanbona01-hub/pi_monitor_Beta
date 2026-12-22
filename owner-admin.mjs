const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization'}});
const fail=(message,status=400)=>json({success:false,error:message},status);
const enc=new TextEncoder();
async function hash(value){const b=await crypto.subtle.digest('SHA-256',enc.encode(String(value)));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');}
function equal(a,b){if(a.length!==b.length)return false;let n=0;for(let i=0;i<a.length;i++)n|=a.charCodeAt(i)^b.charCodeAt(i);return n===0;}
function token(){const b=new Uint8Array(32);crypto.getRandomValues(b);return Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');}
async function getSetting(db,key,fallback=''){const r=await db.prepare('SELECT setting_value FROM app_settings WHERE setting_key=?').bind(key).first();return r?String(r.setting_value??''):fallback;}
async function setSetting(db,key,value){const old=await db.prepare('SELECT setting_key FROM app_settings WHERE setting_key=?').bind(key).first();if(old)await db.prepare('UPDATE app_settings SET setting_value=? WHERE setting_key=?').bind(String(value),key).run();else await db.prepare('INSERT INTO app_settings(setting_key,setting_value) VALUES(?,?)').bind(key,String(value)).run();}
async function readOwner(request,env){const h=request.headers.get('Authorization')||'',t=h.startsWith('Bearer ')?h.slice(7).trim():'';if(!t)return false;const row=await env.DB.prepare("SELECT token_hash FROM pi_owner_sessions WHERE token_hash=? AND revoked_at IS NULL AND julianday(expires_at)>julianday('now')").bind(await hash(t)).first();return !!row;}
const DEFAULTS={app_wallet_address:'',free_plan_name:'FREE',free_wallet_limit:10,free_history_limit:50,basic_plan_name:'BASIC',basic_price_pi:2,basic_duration_months:1,basic_enabled:true,basic_wallet_limit:10,basic_history_limit:50};
async function readSettings(db){const out={...DEFAULTS};for(const k of Object.keys(DEFAULTS)){const v=await getSetting(db,'billing_'+k, String(DEFAULTS[k]));if(typeof DEFAULTS[k]==='boolean')out[k]=['true','1','yes'].includes(v.toLowerCase());else if(typeof DEFAULTS[k]==='number')out[k]=Number(v);else out[k]=v;}return out;}
export async function handleOwnerAdminRequest(request,env){
 const u=new URL(request.url),method=request.method.toUpperCase();
 if(u.pathname==='/api/owner/login'&&method==='POST'){
  if(!env.OWNER_ADMIN_KEY||String(env.OWNER_ADMIN_KEY).length<32)return fail('Cần cấu hình secret OWNER_ADMIN_KEY tối thiểu 32 ký tự trên Cloudflare Worker.',503);
  let body={};try{body=await request.json()}catch{}
  const supplied=String(body.key||'');if(supplied.length<24||supplied.length>512)return fail('Khóa Owner không hợp lệ.',401);
  const [expected,actual]=await Promise.all([hash(env.OWNER_ADMIN_KEY),hash(supplied)]);
  if(!equal(expected,actual))return fail('Khóa Owner không chính xác.',401);
  const t=token(),expires=new Date(Date.now()+8*60*60*1000).toISOString();
  await env.DB.prepare('INSERT INTO pi_owner_sessions(token_hash,expires_at,created_at) VALUES(?,?,CURRENT_TIMESTAMP)').bind(await hash(t),expires).run();
  return json({success:true,token:t,expires_at:expires});
 }
 if(u.pathname==='/api/owner/settings'&&method==='GET'){
  if(!await readOwner(request,env))return fail('Cần đăng nhập Owner.',401);
  return json({success:true,settings:await readSettings(env.DB)});
 }
 if(u.pathname==='/api/owner/settings'&&method==='POST'){
  if(!await readOwner(request,env))return fail('Cần đăng nhập Owner.',401);
  let body={};try{body=await request.json()}catch{}
  const s=body.settings||{},address=String(s.app_wallet_address||'').trim();
  if(!/^G[A-Z2-7]{55}$/.test(address))return fail('Bắt buộc nhập public address ví Pi hợp lệ: bắt đầu bằng G và có 56 ký tự.');
  const price=Number(s.basic_price_pi),months=Number(s.basic_duration_months);
  if(!Number.isFinite(price)||price<=0||price>1000000||!Number.isInteger(months)||months<1||months>12)return fail('Giá BASIC hoặc thời hạn gói không hợp lệ.');
  const intFields=['free_wallet_limit','free_history_limit','basic_wallet_limit','basic_history_limit'];
  const clean={app_wallet_address:address,free_plan_name:String(s.free_plan_name||'FREE').trim().slice(0,32)||'FREE',basic_plan_name:String(s.basic_plan_name||'BASIC').trim().slice(0,32)||'BASIC',basic_price_pi:price,basic_duration_months:months,basic_enabled:s.basic_enabled===true};
  for(const k of intFields){const n=Number(s[k]);if(!Number.isInteger(n)||n<1||n>100000)return fail('Giới hạn '+k+' phải là số nguyên từ 1 đến 100000.');clean[k]=n;}
  for(const [k,v] of Object.entries(clean))await setSetting(env.DB,'billing_'+k,v);
  const planRows=[
   {code:'FREE',name:clean.free_plan_name,price:'0',wallets:clean.free_wallet_limit,history:clean.free_history_limit,active:1,sort:0,features:{duration_months:0}},
   {code:'BASIC',name:clean.basic_plan_name,price:String(clean.basic_price_pi),wallets:clean.basic_wallet_limit,history:clean.basic_history_limit,active:clean.basic_enabled?1:0,sort:1,features:{duration_months:clean.basic_duration_months}}
  ];
  for(const p of planRows)await env.DB.prepare(`INSERT INTO plans(plan_code,plan_name,description,price_amount,price_currency,billing_period,wallet_limit,node_limit,history_limit,features_json,is_active,is_public,sort_order,updated_at) VALUES(?,?,?,?,'PI','monthly',?,0,?,?,?,1,?,CURRENT_TIMESTAMP) ON CONFLICT(plan_code) DO UPDATE SET plan_name=excluded.plan_name,price_amount=excluded.price_amount,price_currency='PI',billing_period='monthly',wallet_limit=excluded.wallet_limit,history_limit=excluded.history_limit,features_json=excluded.features_json,is_active=excluded.is_active,is_public=1,sort_order=excluded.sort_order,updated_at=CURRENT_TIMESTAMP`).bind(p.code,p.name,'Nexus Monitor '+p.name+' subscription',p.price,p.wallets,p.history,JSON.stringify(p.features),p.active,p.sort).run();
  return json({success:true,settings:await readSettings(env.DB)});
 }
 if(u.pathname==='/api/owner/logout'&&method==='POST'){
  const h=request.headers.get('Authorization')||'',t=h.startsWith('Bearer ')?h.slice(7).trim():'';
  if(t)await env.DB.prepare('UPDATE pi_owner_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE token_hash=? AND revoked_at IS NULL').bind(await hash(t)).run();
  return json({success:true});
 }
 return null;
}
export async function getPublicBillingSettings(db){return readSettings(db);}
