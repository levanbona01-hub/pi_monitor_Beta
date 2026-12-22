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
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql','migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql','migrations/0014_wallet_sync_account_control.sql'
];

async function fixture(){
  const mf=new Miniflare({
    modules:true,
    scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-maintenance-mode'},
    bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8'))
      .replace(/^[ \t]*--.*$/gm,'').trim();
    const statements=sql.split(/;\s*(?=(?:CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|PRAGMA|WITH|SELECT)\b)/i)
      .map(statement=>statement.trim().replace(/;\s*$/,'')).filter(Boolean);
    for(const statement of statements)await db.prepare(statement).run();
  }
  await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES('owner-1','owner','owner','active'),('admin-1','admin','admin','active'),('member-1','member','member','active'),('staff-1','staff','staff','active')").run();
  const tokens={};
  for(const role of ['owner','admin','member','staff']){
    const token='maintenance-session-'+role;
    const hash=createHash('sha256').update(token).digest('hex');
    await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?, '2099-01-01T00:00:00.000Z')")
      .bind(hash,role+'-1').run();
    tokens[role]=token;
  }
  return {mf,db,tokens};
}

test('Maintenance mode keeps Owner and Admin access while blocking Member and Staff APIs',async()=>{
  const {mf,db,tokens}=await fixture();
  try{
    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('maintenance_mode','true')").run();
    async function api(role,path){
      return mf.dispatchFetch('https://pi-monitor-maintenance.local'+path,{
        headers:{Authorization:'Bearer '+tokens[role]}
      });
    }

    for(const role of ['owner','admin']){
      const response=await api(role,'/api/center/notifications');
      assert.equal(response.status,200,role+' must retain Center access during maintenance');
      const me=await api(role,'/api/auth/me');
      assert.equal(me.status,200,role+' must retain session access during maintenance');
    }

    for(const role of ['member','staff']){
      const response=await api(role,'/api/center/notifications');
      assert.equal(response.status,503,role+' must be blocked during maintenance');
      const payload=await response.json();
      assert.equal(payload.code,'MAINTENANCE_MODE');
      const me=await api(role,'/api/auth/me');
      assert.equal(me.status,200,'session identity remains readable so the client can show maintenance status');
    }
  }finally{
    await mf.dispose();
  }
});

test('Disabling maintenance mode restores Member and Staff Center API access',async()=>{
  const {mf,db,tokens}=await fixture();
  try{
    await db.prepare("INSERT INTO app_settings(setting_key,setting_value) VALUES('maintenance_mode','false')").run();
    for(const role of ['owner','admin','member','staff']){
      const response=await mf.dispatchFetch('https://pi-monitor-maintenance.local/api/center/notifications',{
        headers:{Authorization:'Bearer '+tokens[role]}
      });
      assert.equal(response.status,200,role+' must regain Center access when maintenance is disabled');
    }
  }finally{
    await mf.dispose();
  }
});
