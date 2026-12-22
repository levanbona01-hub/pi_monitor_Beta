import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const migrations=[
  'migrations/0000_wallet_core.sql','migrations/0001_pi_auth.sql','migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql','migrations/0004_wallet_sync_progress.sql','migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql','migrations/0007_telegram_delivery.sql','migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql',
  'migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql',
  'migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql',
  'migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql'
];
function splitSqlStatements(sql){
  const statements=[];let current='',inTrigger=false;
  for(const line of sql.split(/\r?\n/)){
    const trimmed=line.trim();
    if(!inTrigger&&/^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i.test(trimmed))inTrigger=true;
    current+=line+'\n';
    if(trimmed.endsWith(';')&&(!inTrigger||/\bEND;\s*$/i.test(trimmed))){
      const statement=current.trim().replace(/;\s*$/,'');if(statement)statements.push(statement);
      current='';inTrigger=false;
    }
  }
  if(current.trim())statements.push(current.trim());
  return statements;
}
async function fixture(){
  const mf=new Miniflare({modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),d1Databases:{DB:'pi-auth-rate-limit'},bindings:{PI_AUTH_ENABLED:'true'},compatibilityDate:'2026-12-12'});
  const db=await mf.getD1Database('DB');
  for(const path of migrations){
    const sql=(await readFile(new URL('../'+path,import.meta.url),'utf8')).replace(/^[ \t]*--.*$/gm,'').trim();
    for(const statement of splitSqlStatements(sql))await db.prepare(statement).run();
  }
  return {mf,db};
}
test('Pi login attempts are throttled per trusted Cloudflare client IP and reset after ten minutes',async()=>{
  const {mf,db}=await fixture();
  try{
    const ip='203.0.113.42';
    for(let i=0;i<10;i++){
      const response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/auth/pi',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:'{}'});
      assert.equal(response.status,400);
    }
    const row=await db.prepare('SELECT ip_hash,attempt_count FROM pi_auth_login_rate_limits').first();
    assert.equal(Number(row.attempt_count),10);
    assert.equal(row.ip_hash.length,64);
    assert.notEqual(row.ip_hash,ip);
    let response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/auth/pi',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:'{}'});
    assert.equal(response.status,429);
    const limited=await response.json();
    assert.ok(Number(limited.retry_after_seconds)>0);

    response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/auth/pi',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'203.0.113.43'},body:'{}'});
    assert.equal(response.status,400);

    await db.prepare("UPDATE pi_auth_login_rate_limits SET window_started_at=datetime(CURRENT_TIMESTAMP,'-11 minutes') WHERE ip_hash=?").bind(row.ip_hash).run();
    response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/auth/pi',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':ip},body:'{}'});
    assert.equal(response.status,400);
    const reset=await db.prepare('SELECT attempt_count FROM pi_auth_login_rate_limits WHERE ip_hash=?').bind(row.ip_hash).first();
    assert.equal(Number(reset.attempt_count),1);
  }finally{await mf.dispose()}
});

test('Pi login limiter ignores caller-supplied X-Forwarded-For and uses the trusted edge IP',async()=>{
  const {mf,db}=await fixture();
  try{
    for(const forwarded of ['198.51.100.9','203.0.113.88']){
      const response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/auth/pi',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-For':forwarded},body:'{}'});
      assert.equal(response.status,400);
    }
    const rows=await db.prepare('SELECT COUNT(*) AS count,MAX(attempt_count) AS attempts FROM pi_auth_login_rate_limits').first();
    assert.equal(Number(rows.count),1);
    assert.equal(Number(rows.attempts),2);
  }finally{await mf.dispose()}
});

test('Public health endpoint confirms availability without exposing database table names',async()=>{
  const {mf}=await fixture();
  try{
    const response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/health');
    assert.equal(response.status,200);
    assert.equal(response.headers.get('Cache-Control'),'no-store');
    const body=await response.json();
    assert.equal(body.database_status,'connected');
    assert.equal(Object.prototype.hasOwnProperty.call(body,'tables'),false);
  }finally{await mf.dispose()}
});

test('Malformed JSON is reported as a client error',async()=>{
  const {mf}=await fixture();
  try{
    const response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/auth/pi',{method:'POST',headers:{'Content-Type':'application/json','CF-Connecting-IP':'192.0.2.88'},body:'{'});
    assert.equal(response.status,400);
  }finally{await mf.dispose()}
});

test('Unexpected server errors do not expose internal database details to API clients',async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare('DROP TABLE app_settings').run();
    const response=await mf.dispatchFetch('https://pi-monitor-auth.local/api/public/config');
    assert.equal(response.status,500);
    const body=await response.json();
    assert.equal(body.error,'Lỗi máy chủ. Vui lòng thử lại sau.');
    assert.equal(JSON.stringify(body).includes('no such table'),false);
  }finally{await mf.dispose()}
});
