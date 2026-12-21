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
  'migrations/0009_security_notification_templates.sql','migrations/0010_web_push_delivery.sql','migrations/0011_support_tickets.sql'
];
async function fixture(){
  const mf=new Miniflare({
    modules:true,scriptPath:fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js',import.meta.url)),
    d1Databases:{DB:'pi-monitor-report-export'},bindings:{PI_AUTH_ENABLED:'true'},
    compatibilityDate:'2026-12-12'
  });
  const db=await mf.getD1Database('DB');
  for(const migration of migrations){
    const sql=(await readFile(new URL('../'+migration,import.meta.url),'utf8')).replace(/^[ \\t]*--.*$/gm,'').trim();
    for(const statement of sql.split(/;\s*(?=(?:CREATE|INSERT|UPDATE|DELETE|ALTER|DROP|PRAGMA|WITH|SELECT)\b)/i).map(part=>part.trim().replace(/;\s*$/,'')).filter(Boolean)) await db.prepare(statement).run();
  }
  return {mf,db};
}
const tokenFor=uid=>'report-session-'+uid;
async function addSession(db,uid){
  const token=tokenFor(uid);
  await db.prepare("INSERT INTO pi_auth_sessions(session_hash,uid,expires_at) VALUES(?,?, '2099-01-01T00:00:00.000Z')")
    .bind(createHash('sha256').update(token).digest('hex'),uid).run();
  return token;
}
async function addGrant(db,uid,permission,scope,scopeId,effect='allow'){
  await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,reason) VALUES(?,?,?,?,?,'report export test')")
    .bind(uid,permission,effect,scope,scopeId).run();
}
test('Wallet CSV export enforces role, permission, wallet scope, timezone filters and audit',async()=>{
  const {mf,db}=await fixture();
  try{
    await db.prepare(`INSERT INTO pi_auth_members(uid,username,role,status) VALUES
      ('owner-r','owner-r','owner','active'),('admin-denied','admin-denied','admin','active'),
      ('admin-r','admin-r','admin','active'),('admin-wallet-denied','admin-wallet-denied','admin','active'),('staff-r','staff-r','staff','active'),
      ('member-r','member-r','member','active'),('other-member','other-member','member','active')`).run();
    await db.prepare("INSERT INTO wallets(wallet_name,address) VALUES('=HYPERLINK(\"https://bad.example\")','GREPORTWALLETONE'),('Wallet B','GREPORTWALLETTWO')").run();
    await db.prepare("INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES('member-r',1),('other-member',2)").run();
    await db.prepare("INSERT INTO pi_auth_staff_member_assignments(staff_uid,member_uid,assigned_by_uid) VALUES('staff-r','member-r','owner-r')").run();
    await db.prepare(`INSERT INTO wallet_history(wallet_id,time_vn,time_utc,change_type,effect_type,asset_amount,asset_type,asset_code,fee_stroops,from_address,to_address,source_account,ledger,memo_type,memo,tx_hash,effect_id)
      VALUES(1,'2026-12-13 09:00:00','2026-12-13T02:00:00.000Z','in','payment',12.5,'credit_alphanum4','PI',100,'GFROM','GTO','GSOURCE',123,'text','hello, "world"','TX1','EFFECT1'),
            (1,'2026-12-14 01:00:00','2026-12-13T18:00:00.000Z','out','payment',-1,'credit_alphanum4','PI',100,'GFROM','GTO','GSOURCE',124,'text','outside range','TX2','EFFECT2'),
            (2,'2026-12-13 09:00:00','2026-12-13T02:00:00.000Z','in','payment',99,'credit_alphanum4','PI',100,'GFROM2','GTO2','GSOURCE2',125,'text','private wallet','TX3','EFFECT3')`).run();

    await addGrant(db,'admin-r','reports.view','global','*');
    await addGrant(db,'admin-r','reports.export','global','*');
    await addGrant(db,'admin-r','wallets.view','global','*');
    for(const permission of ['reports.view','reports.export'])await addGrant(db,'admin-wallet-denied',permission,'global','*');
    await addGrant(db,'admin-wallet-denied','wallets.view','global','*');
    await addGrant(db,'admin-wallet-denied','reports.export','wallet','2','deny');
    for(const permission of ['reports.view','reports.export'])await addGrant(db,'member-r',permission,'global','*');
    for(const permission of ['wallets.view','reports.view','reports.export'])await addGrant(db,'staff-r',permission,'member','member-r');

    const tokens={};
    for(const uid of ['owner-r','admin-denied','admin-r','admin-wallet-denied','staff-r','member-r'])tokens[uid]=await addSession(db,uid);
    async function api(uid,path,method='GET'){
      return mf.dispatchFetch('https://pi-monitor-test.local'+path,{method,headers:{Authorization:'Bearer '+tokens[uid]}});
    }
    let response=await api('admin-denied','/api/center/reports/export-options');
    assert.equal(response.status,403);

    const query='?from=2026-12-13&to=2026-12-13&timezone=Asia%2FHo_Chi_Minh';
    response=await api('admin-wallet-denied','/api/center/reports/export-options');
    assert.equal(response.status,200);
    const deniedOptions=await response.json();
    assert.deepEqual(deniedOptions.wallets.map(w=>Number(w.id)),[1]);
    response=await api('admin-wallet-denied','/api/center/reports/wallet-history.csv'+query);
    assert.equal(response.status,200);
    const deniedAdminCsv=await response.text();
    assert.match(deniedAdminCsv,/TX1/);
    assert.doesNotMatch(deniedAdminCsv,/TX3/);

    for(const uid of ['member-r','staff-r','admin-r']){
      response=await api(uid,'/api/center/reports/export-options');
      assert.equal(response.status,200,uid+' '+await response.clone().text());
      const options=await response.json();
      assert.deepEqual(options.wallets.map(w=>Number(w.id)),uid==='admin-r'?[1,2]:[1],uid);
      assert.equal(options.timezone,'Asia/Ho_Chi_Minh');
    }


    response=await api('member-r','/api/center/reports/wallet-history.csv'+query+'&wallet_id=2');
    assert.equal(response.status,403);
    response=await api('member-r','/api/center/reports/wallet-history.csv'+query);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/text\/csv/);
    const csvBytes=new Uint8Array(await response.arrayBuffer());
    assert.deepEqual([...csvBytes.slice(0,3)],[0xef,0xbb,0xbf]);
    const csv=new TextDecoder('utf-8',{ignoreBOM:true}).decode(csvBytes);
    assert.match(csv,/'=HYPERLINK/);
    assert.match(csv,/"2026-12-13 09:00:00"/);
    assert.match(csv,/"hello, ""world"""/);
    assert.doesNotMatch(csv,/outside range|private wallet|TX2|TX3/);
    assert.match(csv,/TX1/);

    response=await api('staff-r','/api/center/reports/wallet-history.csv'+query);
    assert.equal(response.status,200);
    const staffCsv=await response.text();
    assert.match(staffCsv,/TX1/);
    assert.doesNotMatch(staffCsv,/TX3/);

    response=await api('admin-r','/api/center/reports/wallet-history.csv'+query);
    assert.equal(response.status,200);
    const adminCsv=await response.text();
    assert.match(adminCsv,/TX1/);
    assert.match(adminCsv,/TX3/);

    response=await api('owner-r','/api/center/reports/export-options');
    assert.equal(response.status,200);
    assert.deepEqual((await response.json()).wallets.map(w=>Number(w.id)),[1,2]);
    response=await api('owner-r','/api/center/reports/wallet-history.csv'+query);
    assert.equal(response.status,200);
    const ownerCsv=await response.text();
    assert.match(ownerCsv,/TX1/);
    assert.match(ownerCsv,/TX3/);

    response=await api('owner-r','/api/center/reports/wallet-history.xlsx'+query);
    assert.equal(response.status,200);
    assert.match(response.headers.get('content-type'),/spreadsheetml/);
    const xlsxBytes=new Uint8Array(await response.arrayBuffer());
    assert.deepEqual([...xlsxBytes.slice(0,4)],[0x50,0x4b,0x03,0x04]);

    response=await api('owner-r','/api/center/reports/wallet-history.csv?from=2025-01-01&to=2026-01-02&timezone=UTC');
    assert.equal(response.status,400);
    const audit=await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE action IN ('report.export.csv','report.export.xlsx')").first();
    assert.equal(Number(audit.n),6);
  }finally{await mf.dispose()}
});
