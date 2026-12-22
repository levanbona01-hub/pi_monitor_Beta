import test from 'node:test';
import assert from 'node:assert/strict';
import { Miniflare, createFetchMock } from 'miniflare';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { acquireWalletSyncLock } from '../PiMonitor_API_v2_5_0_dev.js';

const root = new URL('../', import.meta.url);
function splitSqlStatements(sql) {
  const statements = [];
  let current = '', inTrigger = false;
  for (const line of sql.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!inTrigger && /^CREATE\s+(?:TEMP(?:ORARY)?\s+)?TRIGGER\b/i.test(trimmed)) inTrigger = true;
    current += line + '\n';
    if (trimmed.endsWith(';') && (!inTrigger || /\bEND;\s*$/i.test(trimmed))) {
      const statement = current.trim().replace(/;\s*$/, '');
      if (statement) statements.push(statement);
      current = '';
      inTrigger = false;
    }
  }
  if (current.trim()) statements.push(current.trim());
  return statements;
}
const migrations = [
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
  'migrations/0011_support_tickets.sql','migrations/0012_support_ticket_message_idempotency.sql','migrations/0013_support_ticket_sla.sql','migrations/0014_wallet_sync_account_control.sql','migrations/0015_support_ticket_sla_pause_resume.sql','migrations/0016_pi_auth_login_rate_limit.sql','migrations/0017_enforce_member_plan_wallet_limits.sql','migrations/0018_wallet_history_enrichment_index.sql'
];

test('Worker wallet/auth/RBAC routes run against an isolated Miniflare D1 database', async () => {
  const fetchMock = createFetchMock();
  fetchMock.disableNetConnect();
  const mf = new Miniflare({
    modules: true,
    fetchMock,
    scriptPath: fileURLToPath(new URL('../PiMonitor_API_v2_5_0_dev.js', import.meta.url)),
    d1Databases: { DB: 'pi-monitor-beta-integration' },
    bindings: { PI_AUTH_ENABLED: 'true', PI_NETWORK: 'testnet', ADMIN_KEY: 'integration-admin-key' },
    compatibilityDate: '2026-12-12'
  });

  try {
    const db = await mf.getD1Database('DB');
    for (const migration of migrations) {
      const sql = (await readFile(new URL('../' + migration, import.meta.url), 'utf8')).replace(/^\s*--.*$/gm, '').trim();
      for (const statement of splitSqlStatements(sql)) await db.prepare(statement).run();
    }
    // Upgrade path: databases may have applied RBAC 0002 before ticket permission codes existed.
    await db.prepare("DELETE FROM pi_auth_permissions WHERE resource='tickets'").run();
    const ticketMigrationSql=(await readFile(new URL('../migrations/0011_support_tickets.sql',import.meta.url),'utf8')).replace(/^[ \t]*--.*$/gm,'').trim();
    for(const statement of splitSqlStatements(ticketMigrationSql)) await db.prepare(statement).run();
    const ticketPermissions=await db.prepare("SELECT permission_code FROM pi_auth_permissions WHERE resource='tickets' ORDER BY permission_code").all();
    assert.deepEqual((ticketPermissions.results||[]).map(row=>row.permission_code),['tickets.manage','tickets.view']);

    async function addMember(uid, username, role) {
      await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES(?,?,?,'active')")
        .bind(uid, username, role).run();
    }
    async function addSession(uid, token) {
      const hash = createHash('sha256').update(token).digest('hex');
      const expires = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      await db.prepare('INSERT INTO pi_auth_sessions(session_hash,uid,expires_at,created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)')
        .bind(hash, uid, expires).run();
      return token;
    }
    async function api(path, { method = 'GET', token = ownerToken, body, adminKey = false, extraHeaders = {} } = {}) {
      const headers = {};
      if (token) headers.Authorization = 'Bearer ' + token;
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (adminKey) headers.Authorization = 'Bearer integration-admin-key';
      Object.assign(headers,extraHeaders);
      return mf.dispatchFetch('https://pi-monitor-test.local' + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body)
      });
    }

    await addMember('owner-1', 'owner', 'owner');
    await addMember('member-1', 'member-one', 'member');
    await addMember('member-2', 'member-two', 'member');
    await addMember('staff-1', 'staff-one', 'staff');
    await addMember('admin-1', 'admin-one', 'admin');

    const ownerToken = await addSession('owner-1', 'owner-integration-token');
    const memberToken = await addSession('member-1', 'member-integration-token');
    const unlinkedToken = await addSession('member-2', 'unlinked-integration-token');
    const staffToken = await addSession('staff-1', 'staff-integration-token');
    const adminToken = await addSession('admin-1', 'admin-integration-token');

    // Invalid credentials are throttled independently from valid Pi sessions and the Pi-login bucket.
    const invalidAdminIp='198.51.100.77';
    for(let attempt=0;attempt<10;attempt++){
      const invalid=await api('/api/center/admin/plans',{token:'wrong-admin-secret',extraHeaders:{'CF-Connecting-IP':invalidAdminIp,'X-Forwarded-For':'203.0.113.'+attempt}});
      assert.equal(invalid.status,401);
    }
    const blockedAdmin=await api('/api/center/admin/plans',{token:'wrong-admin-secret',extraHeaders:{'CF-Connecting-IP':invalidAdminIp}});
    assert.equal(blockedAdmin.status,429);
    const invalidAdminHash=createHash('sha256').update('admin-auth:'+invalidAdminIp).digest('hex');
    const invalidAdminRate=await db.prepare('SELECT attempt_count FROM pi_auth_login_rate_limits WHERE ip_hash=?').bind(invalidAdminHash).first();
    assert.equal(Number(invalidAdminRate.attempt_count),11);
    // A valid shared key remains usable from the same IP after invalid attempts.
    assert.equal((await api('/api/center/admin/plans',{adminKey:true,extraHeaders:{'CF-Connecting-IP':invalidAdminIp}})).status,200);
    // Legacy ADMIN_KEY endpoints share the same invalid-credential protection.
    const legacyInvalid=await api('/api/admin/plans',{token:'wrong-admin-secret',extraHeaders:{'CF-Connecting-IP':'198.51.100.78'}});
    assert.equal(legacyInvalid.status,401);
    for(let attempt=0;attempt<9;attempt++){
      const invalid=await api('/api/admin/plans',{token:'wrong-admin-secret',extraHeaders:{'CF-Connecting-IP':'198.51.100.78'}});
      assert.equal(invalid.status,401);
    }
    const blockedLegacy=await api('/api/admin/plans',{token:'wrong-admin-secret',extraHeaders:{'CF-Connecting-IP':'198.51.100.78'}});
    assert.equal(blockedLegacy.status,429);
    const legacyHash=createHash('sha256').update('admin-auth:198.51.100.78').digest('hex');
    const legacyRate=await db.prepare('SELECT attempt_count FROM pi_auth_login_rate_limits WHERE ip_hash=?').bind(legacyHash).first();
    assert.equal(Number(legacyRate.attempt_count),11);

    const walletAddress = 'G' + 'A'.repeat(55);
    await db.prepare("INSERT INTO wallets(wallet_name,address,history_mode,history_limit,enabled) VALUES(?,?,'all',400,1)")
      .bind('Integration Wallet', walletAddress).run();
    const wallet = await db.prepare('SELECT id FROM wallets WHERE address=?').bind(walletAddress).first();
    const walletId = Number(wallet.id);

    await db.prepare('INSERT INTO wallet_accounts(wallet_id,public_key,available_pi,locked_pi,total_pi_assets) VALUES(?,?,?,?,?)')
      .bind(walletId, walletAddress, 125.5, 10, 135.5).run();
    await db.prepare("INSERT INTO wallet_tokens(wallet_id,display_name,asset_type,asset_code,asset_issuer,total_balance,available_balance) VALUES(?,?,?,?,?,?,?)")
      .bind(walletId, 'Demo Token', 'credit_alphanum4', 'DEMO', 'G' + 'B'.repeat(55), 42, 42).run();
    await db.prepare("INSERT INTO wallet_claimables(wallet_id,balance_id,amount,unlock_at,asset_type,asset_code) VALUES(?,?,?,?,?,?)")
      .bind(walletId, 'claimable-1', 5, '2030-01-01T00:00:00Z', 'native', 'PI').run();
    await db.prepare("INSERT INTO wallet_history(wallet_id,time_vn,time_utc,change_type,effect_type,asset_amount,from_address,to_address,ledger,tx_hash,effect_id,asset_type,asset_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(walletId, '12/12/2026 17:00:00', '2026-12-12T10:00:00Z', 'Nhận tài sản', 'account_credited', 2, 'G' + 'C'.repeat(55), walletAddress, 100, 'hash-1', 'effect-1', 'native', 'PI').run();
    await db.prepare("INSERT INTO wallet_history(wallet_id,time_vn,time_utc,change_type,effect_type,asset_amount,from_address,to_address,ledger,tx_hash,effect_id,asset_type,asset_code) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .bind(walletId, '12/12/2026 17:01:00', '2026-12-12T10:01:00Z', 'Nhận tài sản', 'account_credited', 3, 'G' + 'D'.repeat(55), walletAddress, 101, 'hash-2', 'effect-2', 'native', 'PI').run();
    await db.prepare("INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status,history_complete,total_effects,scanned_effects) VALUES(?,'all',400,'success',1,2,2)")
      .bind(walletId).run();
    await db.prepare("INSERT INTO wallet_sync_progress(wallet_id,progress,stage,message,started_at) VALUES(?,100,'completed','Đồng bộ hoàn tất.',CURRENT_TIMESTAMP)")
      .bind(walletId).run();

    // Sync acquisition is an atomic D1 compare-and-set: only one concurrent caller wins.
    const syncLocks = await Promise.all([
      acquireWalletSyncLock({ DB: db }, { id: walletId, history_mode: 'all', history_limit: 400 }),
      acquireWalletSyncLock({ DB: db }, { id: walletId, history_mode: 'all', history_limit: 400 })
    ]);
    assert.equal(syncLocks.filter(Boolean).length, 1);
    await db.prepare("UPDATE wallet_sync_state SET sync_status='success',last_sync_at=CURRENT_TIMESTAMP WHERE wallet_id=?").bind(walletId).run();

    // A lock left behind by a crashed Worker can be reclaimed after the stale threshold.
    await db.prepare("UPDATE wallet_sync_state SET sync_status='running',last_sync_at=datetime('now','-31 minutes') WHERE wallet_id=?").bind(walletId).run();
    assert.equal(await acquireWalletSyncLock({ DB: db }, { id: walletId, history_mode: 'all', history_limit: 400 }), true);
    await db.prepare("UPDATE wallet_sync_state SET sync_status='success',last_sync_at=CURRENT_TIMESTAMP WHERE wallet_id=?").bind(walletId).run();
    await db.prepare('INSERT INTO pi_member_wallet_access(uid,wallet_id) VALUES(?,?)').bind('member-1', walletId).run();

    // Owner list, wallet detail, history paging and sync progress use real D1 SQL.
    let response = await api('/api/center/wallets');
    assert.equal(response.status, 200);
    const ownerWalletList = await response.json();
    assert.equal(ownerWalletList.wallets.length, 1);
    assert.equal(ownerWalletList.wallets[0].history_mode, 'all');
    assert.equal(ownerWalletList.wallets[0].history_limit, 400);

    response = await api('/api/center/wallets/' + walletId + '?limit=1&type=account_credited&asset=PI');
    assert.equal(response.status, 200);
    let detail = await response.json();
    assert.equal(detail.account.available_pi, 125.5);
    assert.equal(detail.tokens.length, 1);
    assert.equal(detail.claimables.length, 1);
    assert.equal(detail.history.length, 1);
    assert.equal(detail.history[0].effect_id, 'effect-2');
    assert.equal(detail.history_page.has_more, true);
    assert.equal(detail.history_page.next_cursor.id, 2);
    assert.equal(detail.sync_progress.progress, 100);

    response = await api('/api/center/wallets/' + walletId + '/sync-status');
    assert.equal(response.status, 200);
    assert.equal((await response.json()).progress.stage, 'completed');

    // Member access is enforced by SQL scope, not by client-side filtering.
    response = await api('/api/center/wallets', { token: memberToken });
    assert.equal((await response.json()).wallets.length, 1);
    assert.equal((await api('/api/center/wallets/' + walletId, { token: unlinkedToken })).status, 403);
    assert.equal((await api('/api/center/wallets/' + walletId + '/sync-status', { token: unlinkedToken })).status, 403);

    // Owner can update Member wallet links without deleting any wallet data.
    response = await api('/api/center/admin/members/member-2/wallets', { method: 'PUT', body: { wallet_ids: [walletId] } });
    assert.equal(response.status, 200);
    response = await api('/api/center/wallets', { token: unlinkedToken });
    assert.equal((await response.json()).wallets.length, 1);

    // Manual enrichment processes a bounded batch and writes a sync log.
    response = await api('/api/center/wallets/' + walletId + '/enrich-history', { method: 'POST', body: { limit: 99 } });
    assert.equal(response.status, 200);
    const enrichment = await response.json();
    assert.equal(enrichment.result.processed, 0);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM wallet_sync_logs WHERE wallet_id=?').bind(walletId).first()).n, 1);

    // Staff requires both an active assignment and a Member-scoped allow grant.
    response = await api('/api/center/admin/staff-assignments', {
      method: 'POST', body: { staff_uid: 'staff-1', member_uid: 'member-1', expires_at: '2099-01-01T00:00:00.000Z' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/admin/permission-grants', {
      method: 'POST', body: { uid: 'staff-1', permission_code: 'wallets.view', effect: 'allow', scope_type: 'member', scope_id: 'member-1', reason: 'Integration test' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/wallets', { token: staffToken });
    assert.equal((await response.json()).wallets.length, 1);

    // A scoped deny overrides the allow grant for that Member's wallets.
    response = await api('/api/center/admin/permission-grants', {
      method: 'POST', body: { uid: 'staff-1', permission_code: 'wallets.view', effect: 'deny', scope_type: 'member', scope_id: 'member-1', reason: 'Deny precedence test' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/wallets', { token: staffToken });
    assert.equal((await response.json()).wallets.length, 0);
    assert.equal((await api('/api/center/wallets/' + walletId, { token: staffToken })).status, 403);
    const walletScopeDenial=await db.prepare(`SELECT actor_uid,actor_role,target_id,scope_type,scope_id,outcome
      FROM pi_auth_audit_log WHERE actor_uid='staff-1' AND action='permission.denied'
        AND target_id='wallets.view' AND scope_type='wallet' AND scope_id=? ORDER BY id DESC LIMIT 1`).bind(String(walletId)).first();
    assert.ok(walletScopeDenial,'wallet-scope denial must be audited');
    assert.equal(walletScopeDenial.actor_role,'staff');
    assert.equal(walletScopeDenial.outcome,'denied');

    // Admin remains default-deny until Owner grants global permissions.
    response = await api('/api/center/wallets', { token: adminToken });
    assert.equal((await response.json()).wallets.length, 0);
    response = await api('/api/center/admin/permission-grants', {
      method: 'POST', body: { uid: 'admin-1', permission_code: 'wallets.view', effect: 'allow', scope_type: 'global', scope_id: '*', reason: 'Admin view' }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/wallets', { token: adminToken });
    assert.equal((await response.json()).wallets.length, 1);

    await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason) VALUES(?,'wallets.view','deny','global','*',?,'Global deny overrides Admin allow')")
      .bind('admin-1', 'owner-1').run();
    response = await api('/api/center/wallets', { token: adminToken });
    assert.equal((await response.json()).wallets.length, 0);
    await db.prepare("DELETE FROM pi_auth_permission_grants WHERE uid='admin-1' AND effect='deny' AND scope_type='global'").run();
    response = await api('/api/center/wallets', { token: adminToken });
    assert.equal((await response.json()).wallets.length, 1);

    // Wallet create/edit must reject duplicates and preserve the original history.
    const newAddress = 'G' + 'E'.repeat(55);
    response = await api('/api/center/admin/wallets', {
      method: 'POST', body: { wallet_name: 'Second Wallet', address: newAddress, history_mode: 'all', history_limit: 200 }
    });
    assert.equal(response.status, 201);
    response = await api('/api/center/admin/wallets', {
      method: 'POST', body: { wallet_name: 'Duplicate Wallet', address: newAddress, history_mode: 'all', history_limit: 200 }
    });
    assert.equal(response.status, 409);
    response = await api('/api/center/admin/wallets/' + walletId, {
      method: 'PATCH', body: { wallet_name: 'Renamed Wallet', enabled: false }
    });
    assert.equal(response.status, 200);
    const preservedWallet = await db.prepare('SELECT wallet_name,enabled,address FROM wallets WHERE id=?').bind(walletId).first();
    assert.equal(preservedWallet.wallet_name, 'Renamed Wallet');
    assert.equal(preservedWallet.enabled, 0);
    assert.equal(preservedWallet.address, walletAddress);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM wallet_history WHERE wallet_id=?').bind(walletId).first()).n, 2);

    response = await api('/api/center/admin/wallets/' + walletId, {
      method: 'PATCH', body: { address: 'G' + 'F'.repeat(55) }
    });
    assert.equal(response.status, 400);

    // Owner-only grant directory and legacy hard-delete protection.
    response = await api('/api/center/admin/permission-grants');
    assert.equal(response.status, 200);
    assert.ok((await response.json()).grants.length >= 3);
    response = await api('/api/wallets/' + walletId, { method: 'DELETE', adminKey: true });
    assert.equal(response.status, 405);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM wallet_history WHERE wallet_id=?').bind(walletId).first()).n, 2);

    // Legacy ADMIN_KEY mutation routes also append searchable audit records.
    response=await api('/api/admin/settings',{method:'PATCH',adminKey:true,body:{settings:{app_name:'Legacy audit test'}}});
    assert.equal(response.status,200,await response.clone().text());
    const legacySettingsAudit=await db.prepare("SELECT before_json,after_json FROM pi_auth_audit_log WHERE actor_role='legacy_admin_key' AND action='settings.update' ORDER BY id DESC LIMIT 1").first();
    assert.equal(JSON.parse(legacySettingsAudit.after_json).app_name,'Legacy audit test');
    response=await api('/api/admin/plans',{method:'POST',adminKey:true,body:{plan_code:'LEGACY',plan_name:'Legacy plan',description:'Legacy description',features:{wallet_history:'all'},sort_order:7,price_amount:'1',wallet_limit:2,history_limit:300,is_active:false,is_public:false}});
    assert.equal(response.status,201);
    const legacyPlanId=(await response.json()).plan_id;
    response=await api('/api/admin/plans/'+legacyPlanId,{method:'PATCH',adminKey:true,body:{plan_name:'Legacy plan updated'}});
    assert.equal(response.status,200);
    const legacyPlanAudit=await db.prepare("SELECT before_json,after_json FROM pi_auth_audit_log WHERE actor_role='legacy_admin_key' AND action='plan.update' ORDER BY id DESC LIMIT 1").first();
    assert.equal(JSON.parse(legacyPlanAudit.before_json).description,'Legacy description');
    assert.equal(JSON.parse(legacyPlanAudit.after_json).plan_name,'Legacy plan updated');
    assert.equal(JSON.parse(legacyPlanAudit.after_json).features_json,JSON.stringify({wallet_history:'all'}));
    assert.equal(JSON.parse(legacyPlanAudit.after_json).sort_order,7);
    response=await api('/api/wallets',{method:'POST',adminKey:true,body:{wallet_name:'Legacy audit wallet',address:'G'+'F'.repeat(55),history_mode:'all',history_limit:400}});
    assert.equal(response.status,201);
    const legacyWalletId=(await response.json()).wallet_id;
    response=await api('/api/wallets/'+legacyWalletId,{method:'PATCH',adminKey:true,body:{wallet_name:'Legacy audit wallet updated',enabled:false}});
    assert.equal(response.status,200);
    const legacyActions=['settings.update','plan.create','plan.update','wallet.create','wallet.update'];
    for(const action of legacyActions){
      const audit=await db.prepare("SELECT actor_uid,actor_role,action,after_json FROM pi_auth_audit_log WHERE actor_role='legacy_admin_key' AND action=? ORDER BY id DESC LIMIT 1").bind(action).first();
      assert.ok(audit, 'missing legacy audit event: '+action);
      assert.equal(audit.actor_uid,null);
    }
    response=await api('/api/center/admin/audit?actor_role=legacy_admin_key&action=wallet.update');
    assert.equal(response.status,200);
    const legacyAuditSearch=await response.json();
    assert.equal(legacyAuditSearch.logs.length,1);
    assert.equal(legacyAuditSearch.logs[0].target_id,String(legacyWalletId));
    assert.ok(legacyAuditSearch.logs[0].before_json);
    assert.ok(legacyAuditSearch.logs[0].after_json);

    // Staff team grants are scoped to team assignments and all applicable deny scopes override them.
    await addMember('staff-2', 'staff-two', 'staff');
    const staffTwoToken = await addSession('staff-2', 'staff-two-integration-token');
    await db.prepare('INSERT INTO pi_auth_staff_member_assignments(staff_uid,member_uid,assigned_by_uid,expires_at) VALUES(?,?,?,?)')
      .bind('staff-2', 'member-1', 'owner-1', '2099-01-01T00:00:00.000Z').run();
    await db.prepare('INSERT INTO pi_auth_staff_teams(team_code,team_name,is_active,created_by_uid) VALUES(?,?,1,?)')
      .bind('ops', 'Operations', 'owner-1').run();
    const team = await db.prepare('SELECT id FROM pi_auth_staff_teams WHERE team_code=?').bind('ops').first();
    const teamId = String(team.id);
    await db.prepare('INSERT INTO pi_auth_staff_team_members(team_id,uid,added_by_uid) VALUES(?,?,?)')
      .bind(team.id, 'staff-2', 'owner-1').run();

    // Owner can provision ticket permissions through the same RBAC grant API and UI catalog.
    const ticketInsert=await db.prepare("INSERT INTO pi_support_tickets(requester_uid,title,category,priority,status,assigned_team_id) VALUES(?,'RBAC ticket grant test','other','normal','open',?)")
      .bind('member-1',team.id).run();
    const ticketId=Number(ticketInsert.meta.last_row_id);
    const grantDirectory=await api('/api/center/admin/permission-grants');
    const grantCatalog=(await grantDirectory.json()).permissions;
    assert.ok(grantCatalog.some(permission=>permission.permission_code==='tickets.view'));
    assert.ok(grantCatalog.some(permission=>permission.permission_code==='tickets.manage'));
    response=await api('/api/center/admin/permission-grants',{method:'POST',body:{uid:'staff-2',permission_code:'tickets.view',effect:'allow',scope_type:'team',scope_id:String(team.id),reason:'Ticket team operator'}});
    assert.equal(response.status,201);
    response=await api('/api/center/admin/permission-grants',{method:'POST',body:{uid:'staff-2',permission_code:'tickets.manage',effect:'allow',scope_type:'ticket',scope_id:String(ticketId),reason:'Ticket-specific operator'}});
    assert.equal(response.status,201);
    response=await api('/api/center/tickets/'+ticketId,{token:staffTwoToken});
    assert.equal(response.status,200);
    assert.equal((await response.json()).can_manage,true);
    response=await api('/api/center/admin/permission-grants',{method:'POST',body:{uid:'admin-1',permission_code:'tickets.view',effect:'allow',scope_type:'global',scope_id:'*',reason:'Admin ticket operator'}});
    assert.equal(response.status,201);
    response=await api('/api/center/tickets',{token:adminToken});
    assert.equal(response.status,200);
    response=await api('/api/center/admin/permission-grants',{method:'POST',body:{uid:'admin-1',permission_code:'tickets.view',effect:'allow',scope_type:'ticket',scope_id:String(ticketId),reason:'Invalid Admin ticket scope'}});
    assert.equal(response.status,400);

    await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason,expires_at) VALUES(?,'wallets.view','allow','team',?,?,?,?)")
      .bind('staff-2', teamId, 'owner-1', 'Team access integration test', '2099-01-01T00:00:00.000Z').run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 1);
    response = await api('/api/center/wallets/' + walletId, { token: staffTwoToken });
    assert.equal(response.status, 200);

    await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason) VALUES(?,'wallets.view','deny','member','member-1',?,'Member-scope deny overrides team allow')")
      .bind('staff-2', 'owner-1').run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 0);
    assert.equal((await api('/api/center/wallets/' + walletId, { token: staffTwoToken })).status, 403);
    await db.prepare("DELETE FROM pi_auth_permission_grants WHERE uid='staff-2' AND effect='deny' AND scope_type='member'").run();

    await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason) VALUES(?,'wallets.view','deny','wallet',?,?,'Wallet-scope deny overrides team allow')")
      .bind('staff-2', String(walletId), 'owner-1').run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 0);
    await db.prepare("DELETE FROM pi_auth_permission_grants WHERE uid='staff-2' AND effect='deny' AND scope_type='wallet'").run();

    await db.prepare("UPDATE pi_auth_permission_grants SET expires_at='2020-01-01T00:00:00.000Z' WHERE uid='staff-2' AND scope_type='team' AND effect='allow'").run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 0);
    await db.prepare("UPDATE pi_auth_permission_grants SET expires_at='2099-01-01T00:00:00.000Z' WHERE uid='staff-2' AND scope_type='team' AND effect='allow'").run();

    await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason) VALUES(?,'wallets.view','deny','team',?,?,'Team-scope deny overrides team allow')")
      .bind('staff-2', teamId, 'owner-1').run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 0);
    await db.prepare("DELETE FROM pi_auth_permission_grants WHERE uid='staff-2' AND effect='deny' AND scope_type='team'").run();

    // Global deny, expired assignment, and inactive team all revoke team-derived access.
    await db.prepare("INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason) VALUES(?,'wallets.view','deny','global','*',?,'Global deny overrides team allow')")
      .bind('staff-2', 'owner-1').run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 0);
    await db.prepare("DELETE FROM pi_auth_permission_grants WHERE uid='staff-2' AND effect='deny' AND scope_type='global'").run();

    await db.prepare("UPDATE pi_auth_staff_member_assignments SET expires_at='2020-01-01T00:00:00.000Z' WHERE staff_uid='staff-2' AND member_uid='member-1'").run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 0);
    await db.prepare("UPDATE pi_auth_staff_member_assignments SET expires_at='2099-01-01T00:00:00.000Z' WHERE staff_uid='staff-2' AND member_uid='member-1'").run();

    await db.prepare('UPDATE pi_auth_staff_teams SET is_active=0 WHERE id=?').bind(team.id).run();
    response = await api('/api/center/wallets', { token: staffTwoToken });
    assert.equal((await response.json()).wallets.length, 0);
    await db.prepare('UPDATE pi_auth_staff_teams SET is_active=1 WHERE id=?').bind(team.id).run();

    // Notifications are private to each Pi UID; read/read-all and preferences cannot cross accounts.
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES(?,'system.announcement','Member one notice','Private to member one','info','{}','integration-member-one')")
      .bind('member-1').run();
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES(?,'system.announcement','Member two notice','Private to member two','info','{}','integration-member-two')")
      .bind('member-2').run();
    response = await api('/api/center/notifications', { token: memberToken });
    let memberOneNotices = await response.json();
    assert.equal(memberOneNotices.notifications.length, 1);
    assert.equal(memberOneNotices.unread, 1);
    const memberOneNoticeId = memberOneNotices.notifications[0].id;
    response = await api('/api/center/notifications/' + memberOneNoticeId + '/read', { method: 'POST', token: unlinkedToken });
    assert.equal((await response.json()).updated, 0);
    response = await api('/api/center/notifications', { token: unlinkedToken });
    const memberTwoNotices = await response.json();
    assert.equal(memberTwoNotices.notifications.length, 1);
    assert.equal(memberTwoNotices.unread, 1);
    response = await api('/api/center/notifications/' + memberOneNoticeId + '/read', { method: 'POST', token: memberToken });
    assert.equal((await response.json()).updated, 1);
    await db.prepare("INSERT INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key) VALUES(?,'security.notice','Second notice','Read-all check','info','{}','integration-member-one-second')")
      .bind('member-1').run();
    response = await api('/api/center/notifications/read-all', { method: 'POST', token: memberToken });
    assert.equal((await response.json()).updated, 1);
    response = await api('/api/center/notifications', { token: memberToken });
    assert.equal((await response.json()).unread, 0);
    response = await api('/api/center/notification-preferences', { method: 'PATCH', token: memberToken, body: { in_app: false, telegram: true } });
    assert.equal(response.status, 200);
    response = await api('/api/center/notification-preferences', { token: memberToken });
    const preferences = await response.json();
    assert.equal(preferences.preferences.find(x => x.channel === 'in_app').enabled, 0);
    assert.equal(preferences.preferences.find(x => x.channel === 'telegram').enabled, 1);

    // Expired sessions are rejected even when the Member account remains active.
    const expiredSessionHash = createHash('sha256').update('unlinked-integration-token').digest('hex');
    await db.prepare("UPDATE pi_auth_sessions SET expires_at='2020-01-01T00:00:00.000Z' WHERE session_hash=?")
      .bind(expiredSessionHash).run();
    assert.equal((await api('/api/auth/me', { token: unlinkedToken })).status, 401);

    // Pending/suspended accounts cannot use an otherwise valid session; Owner controls activation.
    await db.prepare("INSERT INTO pi_auth_members(uid,username,role,status) VALUES(? ,?,'member','pending')")
      .bind('pending-1', 'pending-one').run();
    const pendingToken = await addSession('pending-1', 'pending-integration-token');
    assert.equal((await api('/api/auth/me', { token: pendingToken })).status, 401);
    response = await api('/api/center/admin/members/pending-1', { method: 'PATCH', body: { status: 'active' } });
    assert.equal(response.status, 200);
    assert.equal((await api('/api/auth/me', { token: pendingToken })).status, 200);
    response = await api('/api/center/admin/members/pending-1', { method: 'PATCH', body: { status: 'suspended' } });
    assert.equal(response.status, 200);
    assert.equal((await api('/api/auth/me', { token: pendingToken })).status, 401);

    // Owner cannot be demoted/suspended, and bootstrap cannot be repeated.
    response = await api('/api/center/admin/members/owner-1', { method: 'PATCH', body: { role: 'admin', status: 'suspended' } });
    assert.equal(response.status, 403);
    response = await api('/api/admin/pi-owner/bootstrap', { method: 'POST', adminKey: true, body: { access_token: 'not-needed-after-first-owner' } });
    assert.equal(response.status, 409);
    const ownerRecord = await db.prepare('SELECT role,status FROM pi_auth_members WHERE uid=?').bind('owner-1').first();
    assert.equal(ownerRecord.role, 'owner');
    assert.equal(ownerRecord.status, 'active');

    // Owner-only routes must record denials for authenticated non-Owner actors.
    response = await api('/api/center/admin/permission-grants', { token: adminToken });
    assert.equal(response.status,403);
    response = await api('/api/center/admin/permission-grants', {
      method:'POST', token:adminToken,
      body:{uid:'member-1',permission_code:'wallets.view',effect:'allow',scope_type:'global',scope_id:'*'}
    });
    assert.equal(response.status,403);
    response = await api('/api/center/admin/permission-grants/999', { method:'DELETE', token:adminToken });
    assert.equal(response.status,403);
    response = await api('/api/center/admin/owner-transfer', { method:'POST', token:adminToken, body:{target_uid:'member-1'} });
    assert.equal(response.status,403);
    const ownerOnlyDenials = await db.prepare(`SELECT target_id,scope_id,actor_role,outcome FROM pi_auth_audit_log
      WHERE actor_uid='admin-1' AND action='permission.denied' AND target_id IN
      ('permission_grants.view','permission_grants.manage','permission_grants.revoke','owner_transfer.create')
      ORDER BY target_id`).all();
    assert.equal(ownerOnlyDenials.results.length,4);
    assert.ok(ownerOnlyDenials.results.every(row=>row.actor_role==='admin' && row.outcome==='denied'));
    assert.ok(ownerOnlyDenials.results.every(row=>row.scope_id.startsWith('/api/center/admin/')));

    // Audit records are readable by Owner and remain default-deny for Admin without audit.view.
    response = await api('/api/center/admin/audit');
    assert.equal(response.status, 200);
    response = await api('/api/center/admin/audit', { token: adminToken });
    assert.equal(response.status, 403);
    response = await api('/api/center/admin/audit', { token: adminToken });
    assert.equal(response.status, 403);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE actor_uid='admin-1' AND action='permission.denied' AND target_id='audit.view' AND scope_id='/api/center/admin/audit'").first()).n),1,
      'repeated permission denials for the same actor/permission/route are deduplicated within the cooldown window');
    const deniedAudit=await db.prepare("SELECT actor_uid,actor_role,target_id,scope_id,outcome FROM pi_auth_audit_log WHERE actor_uid='admin-1' AND action='permission.denied' AND target_id='audit.view' ORDER BY id DESC LIMIT 1").first();
    assert.ok(deniedAudit);
    assert.equal(deniedAudit.actor_role,'admin');
    assert.equal(deniedAudit.scope_id,'/api/center/admin/audit');
    assert.equal(deniedAudit.outcome,'denied');
    response=await api('/api/center/admin/permission-grants',{method:'POST',body:{uid:'admin-1',permission_code:'audit.view',effect:'allow',scope_type:'global',scope_id:'*',reason:'Audit view integration test'}});
    assert.equal(response.status,201);
    const auditViewGrantId=(await response.json()).grant_id;
    response=await api('/api/center/admin/audit',{token:adminToken});
    assert.equal(response.status,200);
    response=await api('/api/center/admin/permission-grants/'+auditViewGrantId,{method:'DELETE'});
    assert.equal(response.status,200);
    response=await api('/api/center/admin/audit',{token:adminToken});
    assert.equal(response.status,403);
    assert.equal(Number((await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE actor_uid='admin-1' AND action='permission.denied' AND target_id='audit.view' AND scope_id='/api/center/admin/audit'").first()).n),1);
    await db.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,reason,created_at)
      VALUES('owner-1','owner','audit.filter.alpha','member','member-1','member','member-1','success','needle-alpha','2026-12-12 10:00:00'),
            ('owner-1','owner','audit.filter.beta','wallet','2','wallet','2','denied','needle-beta','2026-12-13 10:00:00')`).run();
    response=await api('/api/center/admin/audit?action=audit.filter.alpha&actor_uid=owner-1&outcome=success');
    assert.equal(response.status,200);
    let filtered=await response.json();
    assert.equal(filtered.logs.length,1);
    assert.equal(filtered.logs[0].action,'audit.filter.alpha');
    response=await api('/api/center/admin/audit?q=needle-beta');
    filtered=await response.json();
    assert.equal(filtered.logs.length,1);
    assert.equal(filtered.logs[0].target_id,'2');
    response=await api('/api/center/admin/audit?from=2026-12-13&to=2026-12-13&target_type=wallet&action=audit.filter.beta');
    filtered=await response.json();
    assert.equal(filtered.logs.length,1);
    assert.equal(filtered.logs[0].action,'audit.filter.beta');
    response=await api('/api/center/admin/audit?actor_role=owner&target_type=wallet&target_id=2&scope_type=wallet&scope_id=2&outcome=denied');
    filtered=await response.json();
    assert.equal(response.status,200);
    assert.equal(filtered.logs.length,1);
    assert.equal(filtered.logs[0].action,'audit.filter.beta');
    await db.prepare("INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,created_at) VALUES('owner-1','owner','audit.maximum_date','test','max-date','success','9999-12-31 23:59:59')").run();
    response=await api('/api/center/admin/audit?from=9999-12-31&to=9999-12-31');
    assert.equal(response.status,200);
    const maximumDateAudit=await response.json();
    assert.equal(maximumDateAudit.success,true);
    assert.equal(maximumDateAudit.logs.length,1);
    assert.equal(maximumDateAudit.logs[0].action,'audit.maximum_date');
    response=await api('/api/center/admin/audit?from=2026-02-30');
    assert.equal(response.status,400);
    response=await api('/api/center/admin/audit?limit=201');
    assert.equal(response.status,400);
    response=await api('/api/center/admin/audit?before_id=0');
    assert.equal(response.status,400);
    response=await api('/api/center/admin/audit?outcome=invalid');
    assert.equal(response.status,400);
    response=await api('/api/center/admin/audit?from=2026-12-14&to=2026-12-13');
    assert.equal(response.status,400);
    response=await api('/api/center/admin/audit?limit=1');
    const firstAuditPage=await response.json();
    assert.equal(firstAuditPage.logs.length,1);
    assert.equal(firstAuditPage.has_more,true);
    response=await api('/api/center/admin/audit?limit=1&before_id='+firstAuditPage.next_before_id);
    const secondAuditPage=await response.json();
    assert.equal(secondAuditPage.logs.length,1);
    assert.ok(Number(secondAuditPage.logs[0].id)<Number(firstAuditPage.logs[0].id));

    // Removing a Member wallet assignment revokes access without deleting wallet/history data.
    response = await api('/api/center/admin/members/member-1/wallets', { method: 'PUT', body: { wallet_ids: [] } });
    assert.equal(response.status, 200);
    response = await api('/api/center/wallets', { token: memberToken });
    assert.equal((await response.json()).wallets.length, 0);
    assert.equal((await api('/api/center/wallets/' + walletId, { token: memberToken })).status, 403);
    assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM wallet_history WHERE wallet_id=?').bind(walletId).first()).n, 2);

    // Plans and non-secret system settings are Pi-authenticated and permission-scoped.
    response = await api('/api/center/admin/plans', { token: memberToken });
    assert.equal(response.status, 403);
    response = await api('/api/center/admin/settings', { token: memberToken });
    assert.equal(response.status, 403);
    response = await api('/api/center/plans', { token: memberToken });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).purchase_enabled, false);
    response = await api('/api/center/admin/plans', { method: 'POST', token: memberToken, body: { plan_code: 'BASIC', plan_name: 'BASIC' } });
    assert.equal(response.status, 403);
    response = await api('/api/center/admin/plans', { token: adminToken });
    assert.equal(response.status, 403);
    response = await api('/api/center/admin/settings', { token: adminToken });
    assert.equal(response.status, 403);
    // ADMIN_KEY authenticates as a full Admin actor across the Pi Admin Center APIs.
    response = await api('/api/center/admin/plans', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/settings', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/plans', { method: 'POST', adminKey: true, body: {
      plan_code: 'KEYADMIN', plan_name: 'ADMIN_KEY plan', price_amount: '2', wallet_limit: 5, history_limit: 900,
      features: { wallet_history: 'full' }, is_active: false, is_public: false
    }});
    assert.equal(response.status, 201, await response.clone().text());
    const keyAdminPlanId = (await response.json()).plan_id;
    response = await api('/api/center/admin/plans/' + keyAdminPlanId, { method: 'PATCH', adminKey: true, body: { is_active: true, is_public: true } });
    assert.equal(response.status, 200, await response.clone().text());
    const keyAdminPlan = await db.prepare('SELECT is_active,is_public FROM plans WHERE id=?').bind(keyAdminPlanId).first();
    assert.equal(Number(keyAdminPlan.is_active), 1);
    assert.equal(Number(keyAdminPlan.is_public), 1);
    response = await api('/api/center/admin/members/member-1', {
      method: 'PATCH', adminKey: true, body: { plan_code: 'KEYADMIN' }
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await db.prepare('SELECT plan_code FROM pi_auth_members WHERE uid=?').bind('member-1').first()).plan_code, 'KEYADMIN');
    response = await api('/api/center/admin/members/member-1', {
      method: 'PATCH', adminKey: true, body: { plan_code: 'FREE' }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/members/member-1', {
      method: 'PATCH', adminKey: true, body: { role: 'admin' }
    });
    assert.equal(response.status, 403, 'ADMIN_KEY must not promote a Member to Admin');
    assert.equal((await db.prepare('SELECT role FROM pi_auth_members WHERE uid=?').bind('member-1').first()).role, 'member');
    response = await api('/api/center/admin/members/admin-1', {
      method: 'PATCH', adminKey: true, body: { status: 'suspended' }
    });
    assert.equal(response.status, 403, 'ADMIN_KEY must not modify another Admin account');
    response = await api('/api/center/wallets', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    const keyWalletList = await response.json();
    assert.equal(keyWalletList.can_manage, true);
    assert.ok(keyWalletList.wallets.some(wallet => Number(wallet.id) === walletId));
    response = await api('/api/center/wallets/' + walletId, { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).wallet.id, walletId);
    response = await api('/api/center/wallets/' + walletId + '/sync-status', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/wallets/' + walletId, {
      method: 'PATCH', adminKey: true, body: { wallet_name: 'Integration Wallet' }
    });
    assert.equal(response.status, 200, await response.clone().text());
    const adminCreatedAddress='G'+'C'.repeat(55);
    response = await api('/api/center/admin/wallets', {
      method: 'POST', adminKey: true, body: {
        wallet_name: 'ADMIN_KEY Created Wallet', address: adminCreatedAddress, history_mode: 'all', history_limit: 400
      }
    });
    assert.equal(response.status, 201, await response.clone().text());
    const adminCreatedWallet = await db.prepare('SELECT id FROM wallets WHERE address=?').bind(adminCreatedAddress).first();
    assert.ok(Number(adminCreatedWallet?.id)>0, 'ADMIN_KEY must create a Wallet through the Admin API');
    response = await api('/api/center/admin/members/member-1/wallets', {
      method: 'PUT', adminKey: true, body: { wallet_ids: [walletId] }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/members/member-1/wallets', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    assert.ok((await response.json()).wallet_ids.includes(walletId));
    response = await api('/api/center/admin/plans/' + keyAdminPlanId, { method: 'PATCH', adminKey: true, body: { is_active: false, is_public: false } });
    assert.equal(response.status, 200, await response.clone().text());
    // Exercise the complete Admin Center surface with the ADMIN_KEY actor (uid=null).
    response = await api('/api/center/admin/members', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    assert.ok((await response.json()).members.some(member => member.uid === 'member-1'));
    response = await api('/api/center/admin/staff-directory', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/staff-assignments', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());

    response = await api('/api/center/admin/staff-teams', {
      method: 'POST', adminKey: true, body: { team_code: 'KEYOPS', team_name: 'ADMIN_KEY Operations' }
    });
    assert.equal(response.status, 201, await response.clone().text());
    const keyTeamId = (await response.json()).team_id;
    const keyTeam = await db.prepare('SELECT created_by_uid FROM pi_auth_staff_teams WHERE id=?').bind(keyTeamId).first();
    assert.equal(keyTeam.created_by_uid, null);
    response = await api('/api/center/admin/staff-teams/' + keyTeamId + '/members', {
      method: 'POST', adminKey: true, body: { uid: 'staff-1' }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/staff-teams/' + keyTeamId + '/members', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await response.json()).members.some(member => member.uid === 'staff-1'), true);
    response = await api('/api/center/admin/staff-teams/' + keyTeamId, {
      method: 'PATCH', adminKey: true, body: { team_name: 'ADMIN_KEY Operations Updated', is_active: false }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/staff-teams/' + keyTeamId + '/members', {
      method: 'DELETE', adminKey: true, body: { uid: 'staff-1' }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/staff-teams/' + keyTeamId, { method: 'DELETE', adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());

    response = await api('/api/center/admin/staff-assignments', {
      method: 'POST', adminKey: true, body: { staff_uid: 'staff-1', member_uid: 'member-1' }
    });
    assert.equal(response.status, 201, await response.clone().text());
    const keyAssignment = await db.prepare('SELECT assigned_by_uid FROM pi_auth_staff_member_assignments WHERE staff_uid=? AND member_uid=?')
      .bind('staff-1', 'member-1').first();
    assert.equal(keyAssignment.assigned_by_uid, null);
    response = await api('/api/center/admin/staff-assignments/staff-1/member-1', { method: 'DELETE', adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());

    response = await api('/api/center/admin/members/member-1', {
      method: 'PATCH', adminKey: true, body: { status: 'suspended' }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/members/member-1', {
      method: 'PATCH', adminKey: true, body: { status: 'active' }
    });
    assert.equal(response.status, 200, await response.clone().text());

    response = await api('/api/center/admin/ticket-sla-policies', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/ticket-sla-policies', {
      method: 'POST', adminKey: true, body: {
        category: 'technical', priority: 'normal', first_response_target_minutes: 60,
        resolution_target_minutes: 480, pause_on_waiting_member: true, is_active: true
      }
    });
    assert.equal(response.status, 201, await response.clone().text());
    const keySlaId = (await response.json()).policy.id;
    response = await api('/api/center/admin/ticket-sla-policies/' + keySlaId, {
      method: 'PATCH', adminKey: true, body: {
        category: 'technical', priority: 'normal', first_response_target_minutes: 90,
        resolution_target_minutes: 600, pause_on_waiting_member: true, is_active: true
      }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/ticket-sla-policies/' + keySlaId, { method: 'DELETE', adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());

    response = await api('/api/center/admin/notification-templates', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/notification-templates', {
      method: 'POST', adminKey: true, body: {
        template_key: 'admin_key_test', channel: 'telegram', title_template: 'Test',
        body_template: 'Wallet {{wallet_name}}', variables: ['wallet_name']
      }
    });
    assert.equal(response.status, 201, await response.clone().text());
    const keyTemplateId = (await response.json()).template_id;
    response = await api('/api/center/admin/notification-templates/' + keyTemplateId + '/activate', {
      method: 'POST', adminKey: true
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await api('/api/center/admin/notification-templates/' + keyTemplateId + '/test', { method: 'POST', adminKey: true })).status, 403);
    response = await api('/api/center/admin/notification-deliveries', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/notifications/announcements', {
      method: 'POST', adminKey: true, body: { title: 'Admin key test announcement', body: 'Admin key announcement delivery test.' }
    });
    assert.equal(response.status, 201, await response.clone().text());
    response = await api('/api/center/admin/audit', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/tickets/options', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/tickets', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/reports/export-options', { adminKey: true });
    assert.equal(response.status, 200, await response.clone().text());
    assert.ok((await response.json()).wallets.some(wallet => Number(wallet.id) === walletId));
    const betaFlags = (await (await api('/api/public/config')).json()).feature_flags;
    assert.equal(betaFlags.support_tickets, true);
    assert.equal(betaFlags.wallet_reports, true);
    assert.equal(betaFlags.staff_team_management, true);
    assert.equal(betaFlags.web_push_delivery, false);
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_support_tickets: false } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await api('/api/center/tickets', { adminKey: true })).status, 404);
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_support_tickets: true } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_wallet_reports: false } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await api('/api/center/reports/export-options', { adminKey: true })).status, 404);
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_wallet_reports: true } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_staff_team_management: false } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    const disabledTeams = await (await api('/api/center/admin/staff-teams', { adminKey: true })).json();
    assert.equal(disabledTeams.permissions.enabled, false);
    assert.equal(disabledTeams.teams.length, 0);
    assert.equal((await api('/api/center/admin/staff-teams', {
      method: 'POST', adminKey: true, body: { team_code: 'DISABLED', team_name: 'Disabled Team' }
    })).status, 404);
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_staff_team_management: true } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_telegram_delivery: false } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await api('/api/center/telegram/link-code', { method: 'POST', adminKey: true })).status, 404);
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_telegram_delivery: true } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await api('/api/center/telegram/link-code', { method: 'POST', adminKey: true })).status, 403);
    assert.equal((await api('/api/center/notification-preferences', { method: 'PATCH', adminKey: true, body: { telegram: true } })).status, 403);
    assert.equal((await api('/api/center/notification-settings', { method: 'PATCH', adminKey: true, body: { delivery_mode: 'instant' } })).status, 403);
    assert.equal((await api('/api/center/notifications', { adminKey: true })).status, 403);
    assert.equal((await api('/api/center/notifications/read-all', { method: 'POST', adminKey: true })).status, 403);
    assert.equal((await api('/api/center/notifications/1/read', { method: 'POST', adminKey: true })).status, 403);
    assert.equal((await api('/api/center/notification-preferences', { adminKey: true })).status, 403);
    assert.equal((await api('/api/center/notification-settings', { adminKey: true })).status, 403);
    assert.equal((await api('/api/center/reports/daily', { adminKey: true })).status, 403);
    assert.equal((await api('/api/center/telegram/link-status', { adminKey: true })).status, 403);
    assert.equal((await api('/api/center/push/status', { adminKey: true })).status, 403);
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_web_push_delivery: true } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    assert.equal((await api('/api/center/push/subscription', { method: 'POST', adminKey: true, body: {} })).status, 403);
    response = await api('/api/center/admin/settings', {
      method: 'PATCH', adminKey: true, body: { settings: { feature_flag_web_push_delivery: false } }
    });
    assert.equal(response.status, 200, await response.clone().text());
    const pushConfig = await (await api('/api/center/push/config', { adminKey: true })).json();
    assert.equal(pushConfig.feature_enabled, false);
    assert.equal((await api('/api/center/push/subscription', { method: 'POST', adminKey: true, body: {} })).status, 404);

    // Owner-only permission administration remains unavailable to ADMIN_KEY.
    response = await api('/api/center/admin/permission-grants', { adminKey: true });
    assert.equal(response.status, 403);

    // Owner-only ownership transfer remains protected from ADMIN_KEY.
    response = await api('/api/center/admin/owner-transfer', { method: 'POST', adminKey: true, body: { target_uid: 'member-2' } });
    assert.equal(response.status, 403);
    response = await api('/api/center/admin/owner-transfer', { method: 'POST', adminKey: true, body: { target_uid: 'member-2' } });
    assert.equal(response.status, 403);
    const keyOwnerDenials = await db.prepare(`SELECT COUNT(*) AS n FROM pi_auth_audit_log
      WHERE actor_uid IS NULL AND actor_role='admin' AND action='permission.denied'
        AND target_id='owner_transfer.create' AND scope_id='/api/center/admin/owner-transfer'
        AND created_at>=datetime('now','-5 minutes')`).first();
    assert.equal(Number(keyOwnerDenials.n), 1, 'ADMIN_KEY Owner-only denials must be deduplicated even when actor_uid is NULL');

    response = await api('/api/center/admin/plans', { method: 'POST', body: {
      plan_code: 'BASIC', plan_name: 'BASIC', description: 'Wallet Beta package',
      price_amount: '0.5', price_currency: 'PI', billing_period: 'monthly',
      wallet_limit: 5, history_limit: 1000, node_limit: 500,
      features: { wallet_history: 'partial' }, is_active: false, is_public: false
    } });
    assert.equal(response.status, 201);
    const planId = (await response.json()).plan_id;
    let planRow = await db.prepare('SELECT * FROM plans WHERE id=?').bind(planId).first();
    assert.equal(planRow.node_limit, 0); // Node remains deferred and cannot be enabled by the Beta UI/API.
    assert.equal(planRow.is_active, 0);
    assert.equal(planRow.is_public, 0);
    response = await api('/api/center/admin/plans', { method: 'POST', body: { plan_code: 'BASIC', plan_name: 'Duplicate' } });
    assert.equal(response.status, 409);
    response = await api('/api/center/admin/plans', { method: 'POST', body: { plan_code: 'BADPRICE', plan_name: 'Bad price', price_amount: '1e6' } });
    assert.equal(response.status, 400);

    for (const permission of ['plans.view','plans.manage','system.view','system.configure']) {
      await db.prepare(`INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason)
        VALUES('admin-1',?,'allow','global','*','owner-1','Beta configuration test')`).bind(permission).run();
    }
    response = await api('/api/center/admin/plans', { token: adminToken });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).can_manage, true);
    response = await api('/api/center/admin/plans/' + planId, { method: 'PATCH', token: adminToken, body: {
      wallet_limit: 6, history_limit: 2000, is_active: true, is_public: true, node_limit: 999
    } });
    assert.equal(response.status, 200);
    planRow = await db.prepare('SELECT * FROM plans WHERE id=?').bind(planId).first();
    assert.equal(planRow.wallet_limit, 6);
    assert.equal(planRow.history_limit, 2000);
    assert.equal(planRow.node_limit, 0);
    assert.equal(planRow.is_active, 1);
    assert.equal(planRow.is_public, 1);
    response = await api('/api/center/plans', { token: memberToken });
    const publicPlans = await response.json();
    assert.equal(publicPlans.plans.length, 1);
    assert.equal(publicPlans.plans[0].plan_code, 'BASIC');
    assert.equal(publicPlans.purchase_enabled, false);
    response = await api('/api/center/admin/plans/' + planId, { method: 'DELETE' });
    assert.equal(response.status, 405); // Plans are archived/hidden, never physically deleted.

    response = await api('/api/center/admin/settings', { token: adminToken });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).can_manage, true);
    response = await api('/api/center/admin/settings', { method: 'PATCH', token: adminToken, body: { settings: {
      app_name: 'Nexus Monitor Beta', maintenance_mode: false, default_history_limit: 500,
      telegram_enabled: false, support_url: 'https://example.com/support'
    } } });
    assert.equal(response.status, 200);
    const appName = await db.prepare("SELECT setting_value FROM app_settings WHERE setting_key='app_name'").first();
    assert.equal(appName.setting_value, 'Nexus Monitor Beta');
    const publicConfig = await (await api('/api/public/config')).json();
    assert.equal(publicConfig.app_name, 'Nexus Monitor Beta');
    assert.equal(publicConfig.support_url, 'https://example.com/support');
    response = await api('/api/center/admin/settings', { method: 'PATCH', token: adminToken, body: { settings: { default_sync_interval: 3600 } } });
    assert.equal(response.status, 400);
    response = await api('/api/center/admin/settings', { method: 'PATCH', token: adminToken, body: { settings: { notification_digest_minutes: 5 } } });
    assert.equal(response.status, 400);
    response = await api('/api/center/admin/settings', { method: 'PATCH', token: adminToken, body: { settings: { ADMIN_KEY: 'must-not-be-stored' } } });
    assert.equal(response.status, 400);
    response = await api('/api/center/admin/settings', { method: 'PATCH', token: adminToken, body: { settings: { default_history_limit: 0 } } });
    assert.equal(response.status, 400);
    assert.equal((await api('/api/center/admin/settings', { token: memberToken })).status, 403);
    const configAudit = await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE action IN ('plan.create','plan.update','settings.update')").first();
    assert.ok(Number(configAudit.n) >= 3);
    // Owner transfer requires a two-party confirmation, expires safely, and preserves exactly one Owner.
    response = await api('/api/center/admin/owner-transfer', { method: 'POST', body: { target_uid: 'owner-1' } });
    assert.equal(response.status, 400);
    response = await api('/api/center/admin/owner-transfer', { method: 'POST', body: { target_uid: 'pending-1' } });
    assert.equal(response.status, 400); // Suspended accounts cannot receive ownership.
    const targetOwnerToken = await addSession('member-2', 'member-two-owner-transfer-token');

    response = await api('/api/center/admin/owner-transfer', { method: 'POST', body: { target_uid: 'member-2' } });
    assert.equal(response.status, 201);
    let transfer = await response.json();
    const rejectedTransferId = transfer.request.id;
    response = await api('/api/center/admin/owner-transfer', { method: 'POST', body: { target_uid: 'member-1' } });
    assert.equal(response.status, 409);
    response = await api('/api/center/admin/owner-transfer/' + rejectedTransferId + '/accept', { method: 'POST', token: targetOwnerToken });
    assert.equal(response.status, 400); // Fresh Pi authentication is mandatory.
    fetchMock.get('https://api.minepi.com')
      .intercept({ method: 'GET', path: '/v2/me' })
      .reply(401, { error: 'invalid_token' });
    response = await api('/api/center/admin/owner-transfer/' + rejectedTransferId + '/accept', {
      method: 'POST', token: targetOwnerToken, body: { access_token: 'invalid-pi-token' }
    });
    assert.equal(response.status, 401);
    fetchMock.get('https://api.minepi.com')
      .intercept({ method: 'GET', path: '/v2/me' })
      .reply(200, { uid: 'member-1', username: 'member-one' });
    response = await api('/api/center/admin/owner-transfer/' + rejectedTransferId + '/accept', {
      method: 'POST', token: targetOwnerToken, body: { access_token: 'wrong-pi-identity-token' }
    });
    assert.equal(response.status, 403);
    response = await api('/api/center/admin/owner-transfer/' + rejectedTransferId + '/reject', { method: 'POST', token: targetOwnerToken });
    assert.equal(response.status, 200);
    assert.equal((await db.prepare('SELECT status FROM pi_owner_transfer_requests WHERE id=?').bind(rejectedTransferId).first()).status, 'rejected');

    response = await api('/api/center/admin/owner-transfer', { method: 'POST', body: { target_uid: 'member-2' } });
    assert.equal(response.status, 201);
    transfer = await response.json();
    const cancelledTransferId = transfer.request.id;
    response = await api('/api/center/admin/owner-transfer/' + cancelledTransferId + '/cancel', { method: 'POST', token: targetOwnerToken });
    assert.equal(response.status, 403);
    const cancelDenial=await db.prepare(`SELECT actor_uid,actor_role,target_id,scope_id,outcome FROM pi_auth_audit_log
      WHERE actor_uid='member-2' AND action='permission.denied' AND target_id='owner_transfer.cancel'
      ORDER BY id DESC LIMIT 1`).first();
    assert.ok(cancelDenial,'non-Owner cancellation attempt must be audited');
    assert.equal(cancelDenial.scope_id,'/api/center/admin/owner-transfer/'+cancelledTransferId+'/cancel');
    assert.equal(cancelDenial.outcome,'denied');
    response = await api('/api/center/admin/owner-transfer/' + cancelledTransferId + '/cancel', { method: 'POST' });
    assert.equal(response.status, 200);
    assert.equal((await db.prepare('SELECT status FROM pi_owner_transfer_requests WHERE id=?').bind(cancelledTransferId).first()).status, 'cancelled');

    response = await api('/api/center/admin/owner-transfer', { method: 'POST', body: { target_uid: 'member-2' } });
    assert.equal(response.status, 201);
    transfer = await response.json();
    const expiredTransferId = transfer.request.id;
    await db.prepare("UPDATE pi_owner_transfer_requests SET expires_at='2000-01-01T00:00:00.000Z' WHERE id=?").bind(expiredTransferId).run();
    response = await api('/api/center/admin/owner-transfer/' + expiredTransferId + '/accept', { method: 'POST', token: targetOwnerToken });
    assert.equal(response.status, 410);
    assert.equal((await db.prepare('SELECT role FROM pi_auth_members WHERE uid=?').bind('owner-1').first()).role, 'owner');

    response = await api('/api/center/admin/owner-transfer', { method: 'POST', body: { target_uid: 'member-2' } });
    assert.equal(response.status, 201);
    transfer = await response.json();
    const acceptedTransferId = transfer.request.id;
    response = await api('/api/center/admin/owner-transfer', { token: targetOwnerToken });
    assert.equal((await response.json()).requests.some(x => x.id === acceptedTransferId), true);
    fetchMock.get('https://api.minepi.com')
      .intercept({ method: 'GET', path: '/v2/me' })
      .reply(200, { uid: 'member-2', username: 'member-two' });
    response = await api('/api/center/admin/owner-transfer/' + acceptedTransferId + '/accept', {
      method: 'POST', token: targetOwnerToken, body: { access_token: 'fresh-member-two-pi-token' }
    });
    assert.equal(response.status, 200);
    const previousOwner = await db.prepare('SELECT role,status FROM pi_auth_members WHERE uid=?').bind('owner-1').first();
    const newOwner = await db.prepare('SELECT role,status FROM pi_auth_members WHERE uid=?').bind('member-2').first();
    assert.equal(previousOwner.role, 'admin');
    assert.equal(previousOwner.status, 'active');
    assert.equal(newOwner.role, 'owner');
    assert.equal(newOwner.status, 'active');
    assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_members WHERE role='owner' AND status='active'").first()).n, 1);
    assert.equal((await api('/api/center/admin/audit', { token: targetOwnerToken })).status, 200);
    assert.equal((await api('/api/center/admin/audit', { token: ownerToken })).status, 403);
    response = await api('/api/center/admin/owner-transfer', { method: 'POST', token: ownerToken, body: { target_uid: 'member-1' } });
    assert.equal(response.status, 403);
    const transferAudit = await db.prepare("SELECT COUNT(*) AS n FROM pi_auth_audit_log WHERE action LIKE 'owner.transfer.%'").first();
    assert.ok(Number(transferAudit.n) >= 5);
  } finally {
    await mf.dispose();
  }
});


test('Nexus Center inline JavaScript parses without syntax errors', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)]
    .map(match => match[1]).filter(source => source.trim());
  assert.ok(scripts.length > 0, 'expected an inline application script');
  for (const source of scripts) assert.doesNotThrow(() => new Function(source));
});

test('Admin audit log UI exposes all filters, cursor actions and escaped record details', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  for (const field of ['q','actor_uid','actor_role','action','target_type','target_id','scope_type','scope_id','outcome','from','to']) {
    assert.ok(html.includes('name="'+field+'"'), 'missing audit filter control: '+field);
  }
  assert.ok(html.includes('data-audit-reset'));
  assert.ok(html.includes('data-audit-more'));
  assert.ok(html.includes('loadAuditLogs(true)'));
  assert.ok(html.includes('Chi tiết thay đổi'));
  assert.ok(html.includes("esc('Request ID: "));
  assert.ok(html.includes("if(user?.role==='owner')items.push(['owner-transfer','Chuyển nhượng Owner'])"), 'Owner transfer navigation must be limited to a real Pi Owner');
  assert.ok(html.includes('const personalChannelPanels=adminKey?'), 'ADMIN_KEY must not show personal Telegram/Web Push subscription controls');
  assert.ok(html.includes("function showLogin(){sessionToken='';adminKey='';user=null;legacyAdmin=false;$('adminKey').value=''"), 'ADMIN_KEY must be cleared from the input on logout');
  assert.ok(html.includes("await enterApp();$('adminKey').value=''}catch(e){showLogin();toast(e.message)}"), 'ADMIN_KEY must not remain in the input after login success or failure and failed login must reset the UI');
  assert.ok(html.includes('async function loadNotifications(){if(legacyAdmin||adminKey){notifications=[];return}'), 'ADMIN_KEY must not request personal in-app notifications');
  assert.ok(html.includes("if(adminKey){telegramLinkStatus={linked:false};"), 'ADMIN_KEY must not request personal Telegram, Push, or notification-preference records');
  assert.ok(html.includes("req('/api/center/admin/notification-templates'),req('/api/center/admin/notification-deliveries')"), 'ADMIN_KEY must retain Admin notification template and delivery access');
});


test('Wallet Beta UI groups role navigation and reports live Worker/D1 health without inventing Cron status', async () => {
  const html = await readFile(new URL('../Nexus_Monitor_Centers_v1.html', import.meta.url), 'utf8');
  assert.ok(html.includes('function buildNav(){'), 'expected grouped role-based navigation');
  for (const group of ['Tổng quan','Con người & phân quyền','Vận hành','Quản trị hệ thống','Tài khoản']) {
    assert.ok(html.includes(group), 'missing navigation group: '+group);
  }
  assert.ok(html.includes('async function loadServiceHealth(){'), 'overview must request actual Worker health');
  assert.ok(html.includes("fetch(API+'/api/health',{cache:'no-store'})"), 'health check must call the configured Worker API');
  assert.ok(html.includes("serviceHealth.database_status==='connected'"), 'D1 status must use the real health response');
  assert.ok(html.includes('Trạng thái Cron Trigger và WAF cần xác minh trong Cloudflare Dashboard.'), 'UI must not claim Cron/WAF status from the health endpoint');
  assert.ok(html.includes('WALLET MONITOR · ACCOUNT · NOTIFICATIONS'), 'Wallet Beta login must not advertise deferred Node functionality');
  assert.ok(html.includes('<span class="pill warn">BETA</span>'), 'application header must identify the Beta environment');
});
