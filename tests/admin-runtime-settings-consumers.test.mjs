import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const migrations=[
  'migrations/0000_wallet_core.sql','migrations/0001_pi_auth.sql','migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql','migrations/0004_wallet_sync_progress.sql','migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql','migrations/0007_telegram_delivery.sql','migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql',
  'migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql','migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql','migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql'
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
  const mf=new Miniflare({modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),d1Databases:{DB:'admin-runtime-settings-consumers'},bindings:{PI_AUTH_ENABLED:'true'},compatibilityDate:'2026-12-12'});
  const db=await mf.getD1Database('DB');
  for(const path of migrations){
    const sql=(await readFile(new URL('../'+path,import.meta.url),'utf8')).replace(/^[ \t]*--.*$/gm,'').trim();
    for(const statement of splitSqlStatements(sql))await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-1','owner','owner','active')").run();
  const token='admin-runtime-settings-owner-token';
  const hash=createHash('sha256').update(token).digest('hex');
  await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?,'2099-01-01T00:00:00.000Z')").bind(hash,'owner-1').run();
  const api=(path,options={})=>mf.dispatchFetch('https://pi-monitor-settings.local'+path,{...options,headers:{Authorization:'Bearer '+token,...(options.headers||{})}});
  return {mf,db,api};
}

test('Public config exposes only app branding, validated HTTPS support URL and safe feature flags',async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('ADMIN_KEY','do-not-expose'),('private_setting','secret-value')").run();
    const response=await mf.dispatchFetch('https://pi-monitor-settings.local/api/public/config');
    assert.equal(response.status,200);
    const body=await response.json();
    assert.deepEqual(Object.keys(body).sort(),['app_name','feature_flags','success','support_url']);
    assert.deepEqual(Object.keys(body.feature_flags).sort(),['scheduled_wallet_sync','staff_team_management','support_tickets','telegram_delivery','wallet_reports','web_push_delivery']);
    assert.equal(body.feature_flags.support_tickets,true);
    assert.equal(body.feature_flags.wallet_reports,true);
    assert.equal(body.feature_flags.web_push_delivery,false);
    assert.equal(body.app_name,'Nexus Monitor');
    assert.equal(body.support_url,'');
    assert.equal(JSON.stringify(body).includes('secret-value'),false);
    assert.equal(JSON.stringify(body).includes('do-not-expose'),false);
  }finally{await mf.dispose()}
});

test('Owner-managed app_name and support_url are consumed by public config',async()=>{
  const {mf,api}=await fixture();
  try{
    const saved=await api('/api/center/admin/settings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({settings:{app_name:'Nexus Beta',support_url:'https://support.example.test/help'}})});
    assert.equal(saved.status,200);
    const response=await mf.dispatchFetch('https://pi-monitor-settings.local/api/public/config');
    const body=await response.json();
    assert.equal(body.app_name,'Nexus Beta');
    assert.equal(body.support_url,'https://support.example.test/help');
  }finally{await mf.dispose()}
});

test('Deprecated settings without runtime consumers are no longer writable',async()=>{
  const {mf,api,db}=await fixture();
  try{
    for(const key of ['default_sync_interval','notification_digest_minutes']){
      const response=await api('/api/center/admin/settings',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({settings:{[key]:300}})});
      assert.equal(response.status,400,key+' must be rejected until it has a defined runtime consumer');
      const stored=await db.prepare('SELECT setting_value FROM app_settings WHERE setting_key=?').bind(key).first();
      assert.equal(stored,null);
    }
  }finally{await mf.dispose()}
});

test('Center UI applies app_name to the browser title and displays support_url in tickets',async()=>{
  const html=await readFile(new URL('../Nexus_Monitor_Centers_v1.html',import.meta.url),'utf8');
  assert.ok(html.includes("req('/api/public/config')"));
  assert.ok(html.includes("document.title=appName"));
  assert.ok(html.includes('id="appName"'));
  assert.ok(html.includes('id="appNameHeader"'));
  assert.ok(html.includes("$('appNameHeader').textContent=appName"));
  assert.ok(html.includes('publicConfig.support_url'));
});
