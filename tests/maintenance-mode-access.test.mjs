import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare } from 'miniflare';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const migrations=[
  'migrations/0000_wallet_core.sql','migrations/0001_pi_auth.sql','migrations/0002_rbac_audit.sql',
  'migrations/0003_notification_center.sql','migrations/0004_wallet_sync_progress.sql','migrations/0005_owner_transfer.sql',
  'migrations/0006_plans_settings.sql','migrations/0007_telegram_delivery.sql','migrations/0008_notification_delivery_settings.sql',
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql','migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql','migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql','migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql'
];
const roles=['owner','admin','member','staff'];
const piTokens=Object.fromEntries(roles.map(role=>['pi-token-'+role,role+'-1']));

async function fixture(){
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-maintenance-mode'},
    bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12',
    outboundService:async request=>{
      const url=new URL(request.url);
      if(url.origin!=='https://api.minepi.com'||url.pathname!=='/v2/me')return new Response('Not found',{status:404});
      const token=(request.headers.get('Authorization')||'').replace(/^Bearer /,'');
      const uid=piTokens[token];
      if(!uid)return new Response('Unauthorized',{status:401});
      return Response.json({uid,username:uid.replace('-1','')});
    }
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8'))
      .replace(/^[ \\t]*--.*$/gm,'').trim();
    const statements=sql.split(/;\\s*(?=(?:CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|PRAGMA|WITH|SELECT)\\b)/i)
      .map(statement=>statement.trim().replace(/;\\s*$/,'')).filter(Boolean);
    for(const statement of statements)await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-1','owner','owner','active'),('admin-1','admin','admin','active'),('member-1','member','member','active'),('staff-1','staff','staff','active')").run();
  // Admin remains subject to ordinary RBAC. Give this test Admin the explicit
  // global permissions needed to view and change system settings.
  await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,reason) VALUES('admin-1','system.view','allow','global','*','maintenance access test'),('admin-1','system.configure','allow','global','*','maintenance access test')").run();
  return {mf,db};
}

async function piLogin(mf,role){
  return mf.dispatchFetch('https://pi-monitor-maintenance.local/api/auth/pi',{
    method:'POST',
    headers:{'Content-Type':'application/json'},
    body:JSON.stringify({access_token:'pi-token-'+role})
  });
}
async function centerApi(mf,role,token,path,options={}){
  return mf.dispatchFetch('https://pi-monitor-maintenance.local'+path,{
    ...options,
    headers:{Authorization:'Bearer '+token,...(options.headers||{})}
  });
}

test('Pi login during maintenance permits Owner/Admin and blocks Member/Staff',async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('maintenance_mode','true')").run();
    const sessions={};
    for(const role of roles){
      const response=await piLogin(mf,role);
      const payload=await response.json();
      if(['owner','admin'].includes(role)){
        assert.equal(response.status,200,role+' must be able to complete Pi login during maintenance');
        assert.equal(payload.success,true);
        assert.equal(payload.user.role,role);
        sessions[role]=payload.session_token;
      }else{
        assert.equal(response.status,503,role+' must be denied at Pi login during maintenance');
        assert.equal(payload.code,'MAINTENANCE_MODE');
      }
    }

    // Owner and Admin can reach settings and disable maintenance. Admin's
    // normal system.configure permission is still required by the API.
    for(const role of ['owner','admin']){
      const settings=await centerApi(mf,role,sessions[role],'/api/center/admin/settings');
      assert.equal(settings.status,200,role+' must be able to view settings when authorized');
      const update=await centerApi(mf,role,sessions[role],'/api/center/admin/settings',{
        method:'PATCH',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({settings:{maintenance_mode:false}})
      });
      assert.equal(update.status,200,role+' must be able to disable maintenance when authorized');
      await db.prepare("UPDATE app_settings SET setting_value='true' WHERE setting_key='maintenance_mode'").run();
    }
  }finally{
    await mf.dispose();
  }
});

test('Disabling maintenance restores Member and Staff Pi login and Center API access',async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('maintenance_mode','false')").run();
    for(const role of roles){
      const response=await piLogin(mf,role);
      const payload=await response.json();
      assert.equal(response.status,200,role+' must be able to complete Pi login after maintenance ends');
      assert.equal(payload.success,true);
      const center=await centerApi(mf,role,payload.session_token,'/api/center/notifications');
      assert.equal(center.status,200,role+' must regain Center API access after maintenance ends');
    }
  }finally{
    await mf.dispose();
  }
});
