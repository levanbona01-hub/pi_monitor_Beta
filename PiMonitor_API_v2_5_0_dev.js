/**
 * Nexus Monitor API v2.5.0 - Pi Authentication, RBAC, Audit & Notification Center
 * Bindings required: DB (D1 database pi-monitoring-db), ADMIN_KEY (Secret)
 * Existing wallet/history data is preserved. A small additive table stores history-enrichment progress.
 */
import {
  createTelegramLinkCode, getTelegramLinkStatus, unlinkTelegram,
  getNotificationSettings, saveNotificationSettings, getDailyReportSnapshots,
  handleTelegramWebhook, enqueueTelegramForNotification, processTelegramOutbox,
  listNotificationTemplates, saveNotificationTemplate, previewNotificationTemplate,
  sendTelegramTemplateTest, activateNotificationTemplate, notificationDeliveryReport, createSecurityAlert, createSystemAnnouncement
} from './notification-center.mjs';
import {
  getWebPushConfig, getWebPushStatus, saveWebPushSubscription, removeWebPushSubscription,
  enqueuePushForNotification, processWebPushOutbox
} from './web-push.mjs';
import { reportDateRangeToUtc, defaultReportDateRange, buildWalletHistoryCsv, buildWalletHistoryXlsx, validReportTimeZone } from './report-export.mjs';
import { createSupportTicket, getSupportTicket, addSupportTicketMessage, updateSupportTicket, listSupportTicketSlaPolicies, saveSupportTicketSlaPolicy, deactivateSupportTicketSlaPolicy, evaluateSupportTicketSla } from './support-tickets.mjs';
import { handlePiBillingRequest } from './pi-billing.mjs';
import { handleOwnerAdminRequest, getPublicBillingSettings } from './owner-admin.mjs';

const HORIZON_MAINNET = 'https://api.mainnet.minepi.com';
const HORIZON_TESTNET = 'https://api.testnet.minepi.com';
const PAGE_SIZE = 200;
const DEFAULT_LIMIT = 400;
const MAX_LIMIT = 100000;
const MAX_PAGES_PER_SYNC = 5;
const MAX_BATCH = 80;
const MAX_PARTIAL_HISTORY_LIMIT = PAGE_SIZE * MAX_PAGES_PER_SYNC;
// Retry transient Horizon failures with increasing delays so one bad old row
// cannot monopolize every Cron batch. Retries continue indefinitely, but back off.
const ENRICH_RETRY_SQL = `COALESCE(enrich_attempts,0)=0 OR enrich_last_attempt_at IS NULL OR
  (COALESCE(enrich_attempts,0)=1 AND enrich_last_attempt_at <= datetime('now','-1 minute')) OR
  (COALESCE(enrich_attempts,0)=2 AND enrich_last_attempt_at <= datetime('now','-5 minutes')) OR
  (COALESCE(enrich_attempts,0)=3 AND enrich_last_attempt_at <= datetime('now','-15 minutes')) OR
  (COALESCE(enrich_attempts,0)>=4 AND enrich_last_attempt_at <= datetime('now','-60 minutes'))`;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const method = request.method.toUpperCase();
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() });
    try {
      if (url.pathname.startsWith('/api/owner/')) {
        const ownerResponse = await handleOwnerAdminRequest(request, env);
        if (ownerResponse) return ownerResponse;
      }
      if (url.pathname === '/api/billing/config' && method === 'GET') {
        const settings = await getPublicBillingSettings(env.DB);
        return json({success:true,packages:{FREE:{name:settings.free_plan_name,wallet_limit:settings.free_wallet_limit,history_limit:settings.free_history_limit},BASIC:{name:settings.basic_plan_name,price_pi:settings.basic_price_pi,duration_months:settings.basic_duration_months,enabled:settings.basic_enabled,wallet_limit:settings.basic_wallet_limit,history_limit:settings.basic_history_limit}},app_wallet_address:settings.app_wallet_address});
      }
    } catch (e) { return error(e.message || 'Owner API error', 500); }
    try {
      if (url.pathname === '/api/telegram/webhook' && method === 'POST') return handleTelegramWebhook(request,env);
      if (url.pathname === '/' && method === 'GET') return json({ success: true, service: 'Nexus Monitor API', version: '2.5.0', message: 'Worker is running. Use /api/health.' });
      if (url.pathname === '/api/health' && method === 'GET') {
        await env.DB.prepare('SELECT 1 AS connected').first();
        return json({ success: true, version: '2.5.0', database: 'pi-monitoring-db', database_status: 'connected' });
      }
      // Public branding/help settings only; never expose arbitrary app_settings or secrets.
      if (url.pathname === '/api/public/config' && method === 'GET') {
        const rows = await env.DB.prepare("SELECT setting_key,setting_value FROM app_settings WHERE setting_key IN ('app_name','support_url','feature_flag_support_tickets','feature_flag_wallet_reports','feature_flag_staff_team_management','feature_flag_scheduled_wallet_sync','feature_flag_telegram_delivery','feature_flag_web_push_delivery')").all();
        const values = Object.fromEntries((rows.results || []).map(row => [row.setting_key, String(row.setting_value || '')]));
        const feature_flags={};
        for(const [key,fallback] of Object.entries(FEATURE_FLAG_DEFAULTS))feature_flags[key]=values['feature_flag_'+key]===undefined?fallback:['true','1','yes'].includes(values['feature_flag_'+key].trim().toLowerCase());
        return json({success:true,app_name:values.app_name || 'Nexus Monitor',support_url:/^https:\/\/[^\s]+$/i.test(values.support_url || '') ? values.support_url : '',feature_flags});
      }
      // Pi Auth endpoints are feature-gated and independent of legacy ADMIN_KEY routes.
      if (url.pathname === '/api/auth/pi' && method === 'POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.', 404);
        const loginLimit=await consumePiLoginAttempt(env,request);
        if(!loginLimit.allowed)return json({success:false,error:'Quá nhiều lần thử đăng nhập. Vui lòng chờ trước khi thử lại.',retry_after_seconds:loginLimit.retryAfterSeconds},429);
        const b = await readJson(request);
        const accessToken = String(b.access_token || '').trim();
        if (!accessToken || accessToken.length > 4096) return error('Pi access token không hợp lệ.', 400);
        const verified = await verifyPiAccessToken(accessToken);
        if (!verified) return error('Không xác minh được tài khoản Pi. Vui lòng đăng nhập lại.', 401);
        await env.DB.prepare(`INSERT INTO pi_auth_members(uid,username,role,status,created_at,updated_at,last_login_at)
          VALUES(?,?,'member','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,NULL)
          ON CONFLICT(uid) DO UPDATE SET username=excluded.username,updated_at=CURRENT_TIMESTAMP`)
          .bind(verified.uid, verified.username).run();
        const member = await env.DB.prepare('SELECT uid,username,role,status FROM pi_auth_members WHERE uid=?').bind(verified.uid).first();
        if (!member || member.status !== 'active') return error('Tài khoản Pi hiện không được phép truy cập.',403);
        if (await isMaintenanceModeEnabled(env) && !['owner','admin'].includes(String(member.role||'').toLowerCase())) {
          return json({success:false,code:'MAINTENANCE_MODE',message:'Hệ thống đang bảo trì. Chỉ Owner và Admin được phép truy cập trong thời gian này.'},503);
        }
        const sessionToken = await createPiSession(env, member.uid);
        await env.DB.prepare('UPDATE pi_auth_members SET last_login_at=CURRENT_TIMESTAMP WHERE uid=?').bind(member.uid).run();
        return json({success:true,session_token:sessionToken,token_type:'Bearer',user:member});
      }
      if (url.pathname === '/api/auth/me' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.', 404);
        const session = await readPiSession(request, env);
        if (!session) return error('Phiên đăng nhập không hợp lệ hoặc đã hết hạn.', 401);
        return json({success:true,user:{uid:session.uid,username:session.username,role:session.role,status:session.status}});
      }
      if (url.pathname === '/api/auth/logout' && method === 'POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.', 404);
        const token = bearerToken(request);
        if (token) await env.DB.prepare('UPDATE pi_auth_sessions SET revoked_at=CURRENT_TIMESTAMP WHERE session_hash=? AND revoked_at IS NULL')
          .bind(await sha256Hex(token)).run();
        return json({success:true,message:'Đã đăng xuất phiên hiện tại.'});
      }
      if (url.pathname.startsWith('/api/billing/')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const billingActor = await readPiSession(request,env);
        if (!billingActor || billingActor.is_legacy_admin_key) return error('Cần đăng nhập bằng tài khoản Pi.',401);
        const billingResponse = await handlePiBillingRequest(request,env,billingActor);
        if (billingResponse) return billingResponse;
      }
      // Maintenance mode is enforced server-side for every authenticated Center API.
      // Owner and Admin retain access; Member and Staff sessions are denied.
      if (url.pathname.startsWith('/api/center/') && await isMaintenanceModeEnabled(env)) {
        const actor = await readPiSession(request, env);
        if (actor && !['owner','admin'].includes(String(actor.role||'').toLowerCase())) {
          return json({success:false,code:'MAINTENANCE_MODE',message:'Hệ thống đang bảo trì. Chỉ Owner và Admin được phép truy cập trong thời gian này.'},503);
        }
      }
      // Personal in-app Notification Center. Each query is strictly bound to the authenticated UID.
      if (url.pathname === '/api/center/notifications' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor = await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hộp thư thông báo cá nhân.',403);
        const limit = Math.max(1,Math.min(100,Math.floor(Number(url.searchParams.get('limit')||30))));
        const rows = await env.DB.prepare(`SELECT id,notification_type,title,body,severity,data_json,created_at,read_at
          FROM pi_member_notifications n WHERE uid=? AND NOT EXISTS (
            SELECT 1 FROM pi_member_notification_preferences p WHERE p.uid=n.uid AND p.channel='in_app' AND p.enabled=0
          ) AND COALESCE((SELECT ep.enabled FROM pi_member_notification_event_preferences ep WHERE ep.uid=n.uid AND ep.event_type=n.notification_type),1)=1
          AND (n.notification_type<>'wallet.activity' OR EXISTS (
            SELECT 1 FROM pi_member_wallet_access ma WHERE ma.uid=n.uid
              AND ma.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER)))
          AND (n.notification_type<>'wallet.activity'
            OR COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=n.uid),'all')='all'
            OR EXISTS (SELECT 1 FROM pi_member_notification_wallets nw WHERE nw.uid=n.uid
              AND nw.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER) AND nw.enabled=1))
          AND (n.notification_type<>'wallet.digest' OR (
            json_type(n.data_json,'$.wallet_ids')='array'
            AND json_array_length(n.data_json,'$.wallet_ids')>0
            AND NOT EXISTS (SELECT 1 FROM json_each(n.data_json,'$.wallet_ids') dw
              WHERE NOT EXISTS (SELECT 1 FROM pi_member_wallet_access ma
                WHERE ma.uid=n.uid AND ma.wallet_id=CAST(dw.value AS INTEGER))
                OR (COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=n.uid),'all')='selected'
                  AND NOT EXISTS (SELECT 1 FROM pi_member_notification_wallets nw
                    WHERE nw.uid=n.uid AND nw.wallet_id=CAST(dw.value AS INTEGER) AND nw.enabled=1)))
          ))
          ORDER BY created_at DESC,id DESC LIMIT ?`).bind(actor.uid,limit).all();
        const counts = await env.DB.prepare(`SELECT COUNT(*) AS total,SUM(CASE WHEN read_at IS NULL THEN 1 ELSE 0 END) AS unread
          FROM pi_member_notifications n WHERE uid=? AND NOT EXISTS (
            SELECT 1 FROM pi_member_notification_preferences p WHERE p.uid=n.uid AND p.channel='in_app' AND p.enabled=0
          ) AND COALESCE((SELECT ep.enabled FROM pi_member_notification_event_preferences ep WHERE ep.uid=n.uid AND ep.event_type=n.notification_type),1)=1
          AND (n.notification_type<>'wallet.activity' OR EXISTS (
            SELECT 1 FROM pi_member_wallet_access ma WHERE ma.uid=n.uid
              AND ma.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER)))
          AND (n.notification_type<>'wallet.activity'
            OR COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=n.uid),'all')='all'
            OR EXISTS (SELECT 1 FROM pi_member_notification_wallets nw WHERE nw.uid=n.uid
              AND nw.wallet_id=CAST(json_extract(n.data_json,'$.wallet_id') AS INTEGER) AND nw.enabled=1))
          AND (n.notification_type<>'wallet.digest' OR (
            json_type(n.data_json,'$.wallet_ids')='array'
            AND json_array_length(n.data_json,'$.wallet_ids')>0
            AND NOT EXISTS (SELECT 1 FROM json_each(n.data_json,'$.wallet_ids') dw
              WHERE NOT EXISTS (SELECT 1 FROM pi_member_wallet_access ma
                WHERE ma.uid=n.uid AND ma.wallet_id=CAST(dw.value AS INTEGER))
                OR (COALESCE((SELECT wallet_scope FROM pi_member_notification_wallet_scope ws WHERE ws.uid=n.uid),'all')='selected'
                  AND NOT EXISTS (SELECT 1 FROM pi_member_notification_wallets nw
                    WHERE nw.uid=n.uid AND nw.wallet_id=CAST(dw.value AS INTEGER) AND nw.enabled=1)))
          ))`).bind(actor.uid).first();
        return json({success:true,notifications:rows.results||[],total:Number(counts?.total||0),unread:Number(counts?.unread||0)});
      }
      const notificationReadMatch = url.pathname.match(/^\/api\/center\/notifications\/(\d+)\/read$/);
      if (notificationReadMatch && method === 'POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor = await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hộp thư thông báo cá nhân.',403);
        const id=Number(notificationReadMatch[1]);
        const result=await env.DB.prepare('UPDATE pi_member_notifications SET read_at=CURRENT_TIMESTAMP WHERE id=? AND uid=? AND read_at IS NULL').bind(id,actor.uid).run();
        return json({success:true,updated:Number(result.meta?.changes||0)});
      }
      if (url.pathname === '/api/center/notifications/read-all' && method === 'POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor = await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hộp thư thông báo cá nhân.',403);
        const result=await env.DB.prepare('UPDATE pi_member_notifications SET read_at=CURRENT_TIMESTAMP WHERE uid=? AND read_at IS NULL').bind(actor.uid).run();
        return json({success:true,updated:Number(result.meta?.changes||0)});
      }
      if (url.pathname === '/api/center/notification-preferences' && (method === 'GET' || method === 'PATCH')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor = await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (actor.is_legacy_admin_key) return error('ADMIN_KEY không có hồ sơ Pi cá nhân để đọc hoặc thay đổi tùy chọn thông báo.',403);
        if (method === 'PATCH') {
          const body=await readJson(request);
          for (const channel of ['in_app','telegram']) if (body[channel] !== undefined) {
            if (typeof body[channel] !== 'boolean') return error('Tùy chọn thông báo phải là true hoặc false.',400);
            await env.DB.prepare(`INSERT INTO pi_member_notification_preferences(uid,channel,enabled,updated_at)
              VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(uid,channel) DO UPDATE SET enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP`)
              .bind(actor.uid,channel,body[channel]?1:0).run();
          }
          if (body.event_preferences !== undefined) {
            if (!body.event_preferences || typeof body.event_preferences !== 'object' || Array.isArray(body.event_preferences)) return error('Danh sách loại sự kiện không hợp lệ.',400);
            const allowedEvents=['wallet.activity','wallet.digest','security.alert','system.announcement'];
            for (const [eventType,enabled] of Object.entries(body.event_preferences)) {
              if (!allowedEvents.includes(eventType) || typeof enabled !== 'boolean') return error('Loại sự kiện hoặc trạng thái không hợp lệ.',400);
              await env.DB.prepare(`INSERT INTO pi_member_notification_event_preferences(uid,event_type,enabled,updated_at)
                VALUES(?,?,?,CURRENT_TIMESTAMP) ON CONFLICT(uid,event_type) DO UPDATE SET enabled=excluded.enabled,updated_at=CURRENT_TIMESTAMP`)
                .bind(actor.uid,eventType,enabled?1:0).run();
            }
          }
          if (body.wallet_scope !== undefined || body.wallet_ids !== undefined) {
            const scope=body.wallet_scope===undefined?'selected':String(body.wallet_scope);
            if (!['all','selected'].includes(scope)) return error('Phạm vi Wallet thông báo không hợp lệ.',400);
            let ids=body.wallet_ids;
            if (ids!==undefined && (!Array.isArray(ids)||ids.length>200)) return error('Danh sách Wallet không hợp lệ.',400);
            if (ids!==undefined) {
              ids=[...new Set(ids.map(Number))];
              if (ids.some(id=>!Number.isSafeInteger(id)||id<=0)) return error('Wallet ID không hợp lệ.',400);
              for (const id of ids) if (!await centerWalletViewAllowed(actor,id)) { await centerScopedPermissionDenied(actor,'wallets.view','wallet',id); return error('Bạn không có quyền chọn một Wallet trong danh sách.',403); }
            }
            await env.DB.prepare(`INSERT INTO pi_member_notification_wallet_scope(uid,wallet_scope,updated_at)
              VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(uid) DO UPDATE SET wallet_scope=excluded.wallet_scope,updated_at=CURRENT_TIMESTAMP`)
              .bind(actor.uid,scope).run();
            if (scope==='all') await env.DB.prepare('DELETE FROM pi_member_notification_wallets WHERE uid=?').bind(actor.uid).run();
            else if (ids!==undefined) {
              await env.DB.prepare('DELETE FROM pi_member_notification_wallets WHERE uid=?').bind(actor.uid).run();
              for (const id of ids) await env.DB.prepare(`INSERT INTO pi_member_notification_wallets(uid,wallet_id,enabled,updated_at)
                VALUES(?,?,1,CURRENT_TIMESTAMP)`).bind(actor.uid,id).run();
            }
          }
        }
        const [prefs,events,scope,selected,allWallets]=await Promise.all([
          env.DB.prepare('SELECT channel,enabled,updated_at FROM pi_member_notification_preferences WHERE uid=?').bind(actor.uid).all(),
          env.DB.prepare('SELECT event_type,enabled,updated_at FROM pi_member_notification_event_preferences WHERE uid=?').bind(actor.uid).all(),
          env.DB.prepare('SELECT wallet_scope FROM pi_member_notification_wallet_scope WHERE uid=?').bind(actor.uid).first(),
          env.DB.prepare('SELECT wallet_id FROM pi_member_notification_wallets WHERE uid=? AND enabled=1 ORDER BY wallet_id').bind(actor.uid).all(),
          env.DB.prepare('SELECT id,wallet_name FROM wallets ORDER BY wallet_name,id').all()
        ]);
        const visibleWallets=[];
        for (const wallet of allWallets.results||[]) if (await centerWalletViewAllowed(actor,wallet.id)) visibleWallets.push(wallet);
        return json({success:true,preferences:prefs.results||[],event_preferences:events.results||[],
          wallet_scope:scope?.wallet_scope||'all',wallet_ids:(selected.results||[]).map(x=>Number(x.wallet_id)),wallets:visibleWallets});
      }
      if (url.pathname === '/api/center/push/config' && method==='GET') {
        const config=await getWebPushConfig(env),flag=await isFeatureFlagEnabled(env,'web_push_delivery');
        return json({success:true,...config,enabled:config.enabled&&flag,feature_enabled:flag});
      }
      if (url.pathname.startsWith('/api/center/push/')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (url.pathname === '/api/center/push/status' && method==='GET') {
          if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hồ sơ Pi cá nhân để xem trạng thái Push.',403);
          return json({success:true,...await getWebPushStatus(env,actor.uid)});
        }
        if (url.pathname === '/api/center/push/subscription' && method==='POST') {
          if(!await isFeatureFlagEnabled(env,'web_push_delivery'))return error('Tính năng gửi Web Push đang tắt.',404);
          if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hồ sơ Pi cá nhân để liên kết Web Push.',403);
          const body=await readJson(request);
          const result=await saveWebPushSubscription(env,actor.uid,body,request.headers.get('User-Agent')||'');
          if (result.error) return error(result.error,result.status||400);
          return json(result,201);
        }
        if (url.pathname === '/api/center/push/subscription' && method==='DELETE') {
          if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hồ sơ Pi cá nhân để quản lý Web Push.',403);
          let body={};try{body=await readJson(request)}catch{}
          const result=await removeWebPushSubscription(env,actor.uid,body.endpoint||'');
          if (result.error) return error(result.error,result.status||400);
          return json(result);
        }
      }
      if(url.pathname==='/api/center/admin/ticket-sla-policies'){
        if(!await isFeatureFlagEnabled(env,'support_tickets'))return error('Tính năng Phiếu hỗ trợ đang tắt.',404);
        if(env.PI_AUTH_ENABLED!=='true')return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);if(!actor)return error('Phiên đăng nhập không hợp lệ.',401);
        if(!['owner','admin'].includes(actor.role))return error('Chỉ Owner/Admin được quản lý chính sách SLA.',403);
        if(actor.role==='admin'&&!await centerAdminAllowed(actor,'tickets.manage'))return error('Thiếu quyền tickets.manage.',403);
        if(method==='GET')return json({success:true,policies:await listSupportTicketSlaPolicies(env)});
        if(method==='POST'){const body=await readJson(request),result=await saveSupportTicketSlaPolicy(env,actor,body);if(result.error)return error(result.error,result.status||400);return json(result,201);}
        return error('Phương thức không được hỗ trợ cho chính sách SLA.',405);
      }
      const slaPolicyRoute=url.pathname.match(/^\/api\/center\/admin\/ticket-sla-policies\/(\d+)$/);
      if(slaPolicyRoute){
        if(!await isFeatureFlagEnabled(env,'support_tickets'))return error('Tính năng Phiếu hỗ trợ đang tắt.',404);
        if(env.PI_AUTH_ENABLED!=='true')return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);if(!actor)return error('Phiên đăng nhập không hợp lệ.',401);
        if(!['owner','admin'].includes(actor.role))return error('Chỉ Owner/Admin được quản lý chính sách SLA.',403);
        if(actor.role==='admin'&&!await centerAdminAllowed(actor,'tickets.manage'))return error('Thiếu quyền tickets.manage.',403);
        const id=Number(slaPolicyRoute[1]);
        if(method==='PATCH'){const body=await readJson(request),result=await saveSupportTicketSlaPolicy(env,actor,body,id);if(result.error)return error(result.error,result.status||400);return json(result);}
        if(method==='DELETE'){const result=await deactivateSupportTicketSlaPolicy(env,actor,id);if(result.error)return error(result.error,result.status||400);return json(result);}
        return error('Phương thức không được hỗ trợ cho chính sách SLA.',405);
      }
      if (url.pathname === '/api/center/tickets/options' && method==='GET') {
        if(!await isFeatureFlagEnabled(env,'support_tickets'))return error('Tính năng Phiếu hỗ trợ đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.role==='member')return error('Member không có quyền quản lý phân công phiếu hỗ trợ.',403);
        if(actor.role==='admin'&&!await centerAdminAllowed(actor,'tickets.manage'))return error('Thiếu quyền tickets.manage.',403);
        let staffRows=[],teamRows=[];
        if(actor.role==='staff'){
          staffRows=await env.DB.prepare("SELECT uid,username FROM pi_auth_members WHERE uid=? AND role='staff' AND status='active'").bind(actor.uid).all();
          teamRows=await env.DB.prepare(`SELECT t.id,t.team_name FROM pi_auth_staff_teams t
            INNER JOIN pi_auth_staff_team_members m ON m.team_id=t.id
            WHERE m.uid=? AND t.is_active=1 ORDER BY t.team_name`).bind(actor.uid).all();
        }else{
          staffRows=await env.DB.prepare("SELECT uid,username FROM pi_auth_members WHERE role='staff' AND status='active' ORDER BY username").all();
          teamRows=await env.DB.prepare("SELECT id,team_name FROM pi_auth_staff_teams WHERE is_active=1 ORDER BY team_name").all();
        }
        return json({success:true,staff:staffRows.results||[],teams:teamRows.results||[]});
      }
      if (url.pathname === '/api/center/tickets' && method==='GET') {
        if(!await isFeatureFlagEnabled(env,'support_tickets'))return error('Tính năng Phiếu hỗ trợ đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.role==='admin'&&!await centerAdminAllowed(actor,'tickets.view'))return error('Thiếu quyền tickets.view.',403);
        if(!['owner','admin','staff','member'].includes(actor.role))return error('Không có quyền xem phiếu hỗ trợ.',403);
        await evaluateSupportTicketSla(env);
        const statusFilter=url.searchParams.get('status')||'';
        const limit=Math.max(1,Math.min(50,Number(url.searchParams.get('limit'))||20));
        const cursorRaw=url.searchParams.get('cursor');
        const cursor=cursorRaw===null?null:Number(cursorRaw);
        if(cursorRaw!==null&&(!Number.isSafeInteger(cursor)||cursor<1))return error('Cursor phân trang không hợp lệ.',400);
        const allowedStatuses=['open','assigned','in_progress','waiting_member','waiting_staff','resolved','closed','escalated'];
        if(statusFilter&&!allowedStatuses.includes(statusFilter))return error('Bộ lọc trạng thái không hợp lệ.',400);
        const filters=["(?='' OR t.status=?)"];
        const params=[statusFilter,statusFilter];
        if(actor.role==='member'){
          filters.push('t.requester_uid=?');
          params.push(actor.uid);
        }else if(actor.role==='staff'){
          filters.push("EXISTS(\n"+
            " SELECT 1 FROM pi_auth_permission_grants g\n"+
            " WHERE g.uid=? AND g.permission_code='tickets.view' AND g.effect='allow'\n"+
            "   AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)\n"+
            "   AND (\n"+
            "     (g.scope_type='global' AND g.scope_id='*')\n"+
            "     OR (g.scope_type='ticket' AND g.scope_id=CAST(t.id AS TEXT))\n"+
            "     OR (g.scope_type='member' AND g.scope_id=t.requester_uid AND EXISTS(\n"+
            "       SELECT 1 FROM pi_auth_staff_member_assignments a\n"+
            "       WHERE a.staff_uid=? AND a.member_uid=t.requester_uid\n"+
            "         AND (a.expires_at IS NULL OR a.expires_at>CURRENT_TIMESTAMP)))\n"+
            "     OR (g.scope_type='team' AND g.scope_id=CAST(t.assigned_team_id AS TEXT) AND EXISTS(\n"+
            "       SELECT 1 FROM pi_auth_staff_team_members tm\n"+
            "       JOIN pi_auth_staff_teams st ON st.id=tm.team_id\n"+
            "       WHERE tm.uid=? AND tm.team_id=t.assigned_team_id AND st.is_active=1))\n"+
            "   )\n"+
            "   AND NOT EXISTS(\n"+
            "     SELECT 1 FROM pi_auth_permission_grants d\n"+
            "     WHERE d.uid=g.uid AND d.permission_code=g.permission_code AND d.effect='deny'\n"+
            "       AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)\n"+
            "       AND (\n"+
            "         (d.scope_type='global' AND d.scope_id='*')\n"+
            "         OR (d.scope_type='ticket' AND d.scope_id=CAST(t.id AS TEXT))\n"+
            "         OR (d.scope_type='member' AND d.scope_id=t.requester_uid)\n"+
            "         OR (d.scope_type='team' AND d.scope_id=CAST(t.assigned_team_id AS TEXT))\n"+
            "       )\n"+
            "   )\n"+
            ")");
          params.push(actor.uid,actor.uid,actor.uid);
        }
        const countWhereSql=filters.join(' AND ');
        const count=await env.DB.prepare('SELECT COUNT(*) AS total FROM pi_support_tickets t WHERE '+countWhereSql).bind(...params).first();
        if(cursor!==null){
          filters.push('t.id<?');
          params.push(String(cursor));
        }
        const whereSql=filters.join(' AND ');
        const rows=await env.DB.prepare("SELECT t.*,CASE WHEN t.sla_policy_id IS NULL THEN 'not_configured' WHEN t.sla_paused_at IS NOT NULL THEN 'paused' WHEN t.sla_breached_at IS NOT NULL THEN 'breached' WHEN (t.first_response_at IS NULL AND t.first_response_due_at<=CURRENT_TIMESTAMP AND t.status IN ('open','assigned','in_progress','waiting_member','waiting_staff','escalated')) OR (t.resolution_due_at<=CURRENT_TIMESTAMP AND t.status IN ('open','assigned','in_progress','waiting_member','waiting_staff','escalated')) THEN 'overdue' ELSE 'on_track' END AS sla_state,m.username AS requester_username,s.username AS assigned_staff_username,tm.team_name AS assigned_team_name FROM pi_support_tickets t LEFT JOIN pi_auth_members m ON m.uid=t.requester_uid LEFT JOIN pi_auth_members s ON s.uid=t.assigned_staff_uid LEFT JOIN pi_auth_staff_teams tm ON tm.id=t.assigned_team_id WHERE "+whereSql+" ORDER BY t.id DESC LIMIT ?")
          .bind(...params,limit+1).all();
        const hasMore=(rows.results||[]).length>limit;
        const tickets=(rows.results||[]).slice(0,limit);
        return json({success:true,total:Number(count?.total||0),tickets,has_more:hasMore,
          next_cursor:hasMore?String(tickets[tickets.length-1].id):null});
      }
      if (url.pathname === '/api/center/tickets' && method==='POST') {
        if(!await isFeatureFlagEnabled(env,'support_tickets'))return error('Tính năng Phiếu hỗ trợ đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.role!=='member')return error('Chỉ Member được tạo phiếu hỗ trợ từ tài khoản của mình.',403);
        const body=await readJson(request);
        const result=await createSupportTicket(env,actor,body,request.headers.get('Idempotency-Key')||'');
        if(result.error)return error(result.error,result.status||400);
        
        return json(result,result.duplicate?200:201);
      }
      const ticketRoute=url.pathname.match(/^\/api\/center\/tickets\/(\d+)(?:\/(messages))?$/);
      if(ticketRoute){
        if(!await isFeatureFlagEnabled(env,'support_tickets'))return error('Tính năng Phiếu hỗ trợ đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const ticketId=Number(ticketRoute[1]),subroute=ticketRoute[2]||'';
        const ticket=await env.DB.prepare('SELECT * FROM pi_support_tickets WHERE id=?').bind(ticketId).first();
        if(!ticket)return error('Không tìm thấy phiếu hỗ trợ.',404);
        if(method==='GET'&&!subroute){
          await evaluateSupportTicketSla(env);
          if(!await canViewSupportTicket(actor,ticket))return error('Bạn không có quyền xem phiếu hỗ trợ này.',403);
          const canManage=await canManageSupportTicket(actor,ticket);
          return json({success:true,can_manage:canManage,ticket:await getSupportTicket(env,ticketId,{includeInternal:canManage,includeEvents:actor.role!=='member'})});
        }
        if(method==='POST'&&subroute==='messages'){
          const isMember=actor.role==='member'&&ticket.requester_uid===actor.uid;
          if(!await canViewSupportTicket(actor,ticket))return error('Bạn không có quyền xem phiếu hỗ trợ này.',403);
          const canManage=await canManageSupportTicket(actor,ticket);
          if(!isMember&&!canManage)return error('Bạn không có quyền phản hồi phiếu hỗ trợ này.',403);
          const body=await readJson(request),internal=body.internal_note===true;
          if(internal&&(!canManage||actor.role==='member'))return error('Ghi chú nội bộ chỉ dành cho Staff/Admin/Owner có quyền tickets.manage.',403);
          const result=await addSupportTicketMessage(env,actor,ticketId,body,{internal,idempotencyKey:request.headers.get('Idempotency-Key')||''});
          if(result.error)return error(result.error,result.status||400);
          return json(result);
        }
        if(method==='PATCH'&&!subroute){
          if(!await canViewSupportTicket(actor,ticket))return error('Bạn không có quyền xem phiếu hỗ trợ này.',403);
          if(!await canManageSupportTicket(actor,ticket))return error('Bạn không có quyền quản lý phiếu hỗ trợ này.',403);
          const body=await readJson(request);
          if(actor.role==='staff'){
            if(Object.prototype.hasOwnProperty.call(body,'assigned_staff_uid')&&body.assigned_staff_uid&&body.assigned_staff_uid!==actor.uid)
              return error('Staff chỉ được tự nhận phiếu cho chính mình.',403);
            if(body.assigned_team_id){
              const teamMember=await env.DB.prepare('SELECT 1 AS ok FROM pi_auth_staff_team_members WHERE uid=? AND team_id=?').bind(actor.uid,Number(body.assigned_team_id)).first();
              if(!teamMember)return error('Staff chỉ được phân công vào team mà mình là thành viên.',403);
            }
          }
          const result=await updateSupportTicket(env,actor,ticketId,body);
          if(result.error)return error(result.error,result.status||400);
          return json(result);
        }
      }
      if (url.pathname === '/api/center/reports/export-options' && method==='GET') {
        if(!await isFeatureFlagEnabled(env,'wallet_reports'))return error('Tính năng xuất báo cáo Wallet đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const allowed=await getReportExportableWallets(actor);
        if (!allowed.length) { await centerScopedPermissionDenied(actor,'reports.export','global','*'); return error('Bạn chưa được cấp đồng thời quyền reports.view, reports.export và wallets.view cho Wallet nào.',403); }
        const settings=await getNotificationSettings(env,actor.uid);
        const timezone=validReportTimeZone(settings.timezone)?settings.timezone:'Asia/Ho_Chi_Minh';
        return json({success:true,wallets:allowed.map(w=>({id:w.id,wallet_name:w.wallet_name})),
          ...defaultReportDateRange(timezone),max_days:366,max_rows:10000});
      }
      if ((url.pathname === '/api/center/reports/wallet-history.csv' || url.pathname === '/api/center/reports/wallet-history.xlsx') && method==='GET') {
        if(!await isFeatureFlagEnabled(env,'wallet_reports'))return error('Tính năng xuất báo cáo Wallet đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const report=await getWalletHistoryExportData(actor,url);
        if(report.error)return error(report.error,report.status||400);
        const isXlsx=url.pathname.endsWith('.xlsx');
        const action=isXlsx?'report.export.xlsx':'report.export.csv';
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
          VALUES(?,?,?,'wallet_report',?,'success',?)`)
          .bind(actor.uid,actor.role,action,report.requestedWallet||'all',JSON.stringify({
            wallet_ids:report.ids,from:report.from,to:report.to,timezone:report.timezone,row_count:report.rows.length
          })).run();
        if(isXlsx){
          const xlsx=buildWalletHistoryXlsx(report.rows,report.timezone);
          return new Response(xlsx,{status:200,headers:{
            ...cors(),'Content-Type':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'Content-Disposition':'attachment; filename="pi-monitor-wallet-report-'+report.from+'-'+report.to+'.xlsx"',
            'Cache-Control':'no-store'
          }});
        }
        const csv=buildWalletHistoryCsv(report.rows,report.timezone);
        return new Response(csv,{status:200,headers:{
          ...cors(),'Content-Type':'text/csv; charset=utf-8',
          'Content-Disposition':'attachment; filename="pi-monitor-wallet-report-'+report.from+'-'+report.to+'.csv"',
          'Cache-Control':'no-store'
        }});
      }
      if (url.pathname === '/api/center/reports/daily' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có báo cáo cá nhân.',403);
        return json({success:true,reports:await getDailyReportSnapshots(env,actor.uid,Number(url.searchParams.get('limit'))||30)});
      }
      if (url.pathname === '/api/center/notification-settings' && (method === 'GET' || method === 'PATCH')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (method==='GET') { if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có lịch nhận thông báo cá nhân.',403); return json({success:true,...await getNotificationSettings(env,actor.uid)}); }
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hồ sơ Pi cá nhân để thay đổi lịch nhận thông báo.',403);
        const body=await readJson(request);
        const result=await saveNotificationSettings(env,actor.uid,body);
        if (result.error) return error(result.error,result.status||400);
        return json(result);
      }
      if (url.pathname === '/api/center/telegram/link-code' && method === 'POST') {
        if(!await isFeatureFlagEnabled(env,'telegram_delivery'))return error('Tính năng gửi Telegram đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hồ sơ Pi cá nhân để liên kết Telegram.',403);
        if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_WEBHOOK_SECRET) return error('Telegram Bot chưa được cấu hình đầy đủ ở phía máy chủ.',503);
        const result=await createTelegramLinkCode(env,actor.uid);
        if (result.error) return error(result.error,result.status||400);
        return json({success:true,code:result.code,expires_at:result.expires_at,
          bot_username:String(env.TELEGRAM_BOT_USERNAME||'').replace(/^@/,'').slice(0,64),
          instructions:'Mở Telegram Bot của Pi Monitor và gửi /start cùng mã liên kết này. Mã chỉ dùng một lần và hết hạn sau 10 phút.'},201);
      }
      if (url.pathname === '/api/center/telegram/link-status' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có liên kết Telegram cá nhân.',403);
        return json({success:true,...await getTelegramLinkStatus(env,actor.uid)});
      }
      if (url.pathname === '/api/center/telegram/link' && method === 'DELETE') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('ADMIN_KEY không có hồ sơ Pi cá nhân để quản lý liên kết Telegram.',403);
        return json(await unlinkTelegram(env,actor.uid));
      }
      if (url.pathname === '/api/center/admin/notification-templates/preview' && method==='POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'notifications.manage')) return error('Bạn không có quyền xem trước mẫu thông báo.',403);
        try { return json({success:true,...previewNotificationTemplate(await readJson(request))}); }
        catch(e) { return error(e.message||'Mẫu thông báo không hợp lệ.',400); }
      }
      const notificationTemplateTest=url.pathname.match(/^\/api\/center\/admin\/notification-templates\/(\d+)\/test$/);
      if (notificationTemplateTest && method==='POST') {
        if(!await isFeatureFlagEnabled(env,'telegram_delivery'))return error('Tính năng gửi Telegram đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if(actor.is_legacy_admin_key)return error('Gửi thử Telegram cần tài khoản Pi cá nhân đã liên kết Telegram.',403);
        if (!await centerAdminAllowed(actor,'notifications.manage')) return error('Bạn không có quyền gửi thử mẫu thông báo.',403);
        const result=await sendTelegramTemplateTest(env,actor.uid,Number(notificationTemplateTest[1]));
        if (result.error) return error(result.error,result.status||400);
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,reason)
          VALUES(?,?,?,'notification_template',?,'success','Sent test message to the actor linked Telegram Chat ID')`)
          .bind(actor.uid,actor.role,'notification.template.test',String(notificationTemplateTest[1])).run();
        return json(result);
      }
      if (url.pathname === '/api/center/admin/notification-templates' && (method === 'GET' || method === 'POST')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'notifications.manage')) return error('Bạn không có quyền quản lý mẫu thông báo.',403);
        if (method === 'GET') return json({success:true,templates:await listNotificationTemplates(env)});
        const body=await readJson(request);
        try {
          const result=await saveNotificationTemplate(env,actor,body);
          if (result.error) return error(result.error,result.status||400);
          await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,reason)
            VALUES(?,?,?,'notification_template',?,'success',?)`).bind(actor.uid,actor.role,'notification.template.create',String(result.template_id),'Created template version '+result.version).run();
          return json({success:true,...result,message:'Đã lưu phiên bản mẫu mới.'},201);
        } catch(e) { return error(e.message||'Mẫu thông báo không hợp lệ.',400); }
      }
      const notificationTemplateActivate=url.pathname.match(/^\/api\/center\/admin\/notification-templates\/(\d+)\/activate$/);
      if (notificationTemplateActivate && method==='POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'notifications.manage')) return error('Bạn không có quyền quản lý mẫu thông báo.',403);
        const result=await activateNotificationTemplate(env,Number(notificationTemplateActivate[1]));
        if (result.error) return error(result.error,result.status||400);
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,reason)
          VALUES(?,?,?,'notification_template',?,'success','Activated template version')`).bind(actor.uid,actor.role,'notification.template.activate',String(result.template_id)).run();
        return json(result);
      }
      if (url.pathname === '/api/center/admin/notification-deliveries' && method==='GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'notifications.view')) return error('Bạn không có quyền xem lịch sử gửi thông báo.',403);
        const report=await notificationDeliveryReport(env,Number(url.searchParams.get('limit'))||100);
        return json({success:true,...report});
      }
      if (url.pathname === '/api/center/admin/notifications/announcements' && method==='POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'notifications.manage')) return error('Bạn không có quyền phát hành thông báo hệ thống.',403);
        const body=await readJson(request);
        const result=await createSystemAnnouncement(env,actor,body);
        if (result.error) return error(result.error,result.status||400);
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,reason,after_json)
          VALUES(?,?,?,'system_announcement',?,'success','Published system announcement',?)`)
          .bind(actor.uid,actor.role,'notification.announcement.publish',result.announcement_id,
            JSON.stringify({recipients:result.recipients})).run();
        return json({success:true,...result,message:'Đã phát hành thông báo hệ thống.'},201);
      }
      if ((url.pathname === '/api/center/wallet-sync/status' && method==='GET') || (url.pathname === '/api/center/wallet-sync' && method==='POST')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (actor.role!=='member') return error('Đồng bộ cấp tài khoản hiện chỉ dành cho thành viên.',403);
        const member=await env.DB.prepare("SELECT plan_code FROM pi_auth_members WHERE uid=? AND status='active'").bind(actor.uid).first();
        if (!member) return error('Tài khoản thành viên không hoạt động.',403);
        const requestedPlanCode=String(member.plan_code||'FREE').trim().toUpperCase()||'FREE';
        const memberPlanLimits=await getMemberPlanLimits(env,actor.uid),assignedWalletCount=await getMemberWalletAssignmentCount(env,actor.uid);
        const configuredPlan=requestedPlanCode==='FREE'?null:await env.DB.prepare('SELECT plan_code FROM plans WHERE plan_code=?').bind(requestedPlanCode).first();
        // is_active controls whether a plan can be newly assigned; existing assigned Members retain their current entitlement.
        const planCode=requestedPlanCode==='FREE'||configuredPlan?requestedPlanCode:'FREE';
        const planSetting=await env.DB.prepare('SELECT cooldown_seconds FROM wallet_sync_plan_settings WHERE plan_code=?').bind(planCode).first();
        const fallbackCooldown={FREE:60,BASIC:30,PREMIUM:15};
        const cooldownSeconds=Math.max(1,Math.min(86400,Number(planSetting?.cooldown_seconds)||fallbackCooldown[planCode]||60));
        const settings=await env.DB.prepare("SELECT setting_key,setting_value FROM app_settings WHERE setting_key='wallet_sync_auto_enabled'").all();
        const settingMap=Object.fromEntries((settings.results||[]).map(x=>[x.setting_key,String(x.setting_value)]));
        const autoEnabled=['true','1','yes'].includes(String(settingMap.wallet_sync_auto_enabled||'false').toLowerCase());
        const canSync=!autoEnabled||planCode!=='FREE';
        if (method==='GET') {
          const [state,job,walletCount]=await Promise.all([
            env.DB.prepare("SELECT last_manual_sync_at,MAX(0,unixepoch(last_manual_sync_at)+? - unixepoch('now')) AS cooldown_remaining_seconds FROM wallet_sync_account_state WHERE uid=?").bind(cooldownSeconds,actor.uid).first(),
            env.DB.prepare("SELECT id,status,wallet_count,completed_count,failed_count,created_at,started_at,finished_at,detail FROM wallet_sync_jobs WHERE uid=? AND job_type='manual_account' ORDER BY id DESC LIMIT 1").bind(actor.uid).first(),
            env.DB.prepare("SELECT COUNT(*) AS count FROM pi_member_wallet_access x JOIN wallets w ON w.id=x.wallet_id WHERE x.uid=? AND w.enabled=1").bind(actor.uid).first()
          ]);
          return json({success:true,plan_code:planCode,plan_limits:memberPlanLimits,assigned_wallet_count:assignedWalletCount,over_limit_count:Math.max(0,assignedWalletCount-Number(memberPlanLimits?.wallet_limit||0)),automatic_sync_enabled:autoEnabled,can_sync:canSync,cooldown_seconds:cooldownSeconds,cooldown_remaining_seconds:Number(state?.cooldown_remaining_seconds||0),last_manual_sync_at:state?.last_manual_sync_at||null,enabled_wallet_count:Number(walletCount?.count||0),job:job||null});
        }
        if (!canSync) return error('Gói FREE chỉ được làm mới dữ liệu đã lưu khi đồng bộ tự động toàn hệ thống đang bật.',403);
        if(assignedWalletCount>Number(memberPlanLimits?.wallet_limit||0))return json({success:false,error:'Tài khoản đang có '+assignedWalletCount+' Wallet, vượt giới hạn '+Number(memberPlanLimits?.wallet_limit||0)+' của gói '+planCode+'. Hãy liên hệ Admin để điều chỉnh quyền truy cập trước khi đồng bộ.',plan_limits:memberPlanLimits,assigned_wallet_count:assignedWalletCount},409);
        const wallets=await env.DB.prepare("SELECT w.id FROM pi_member_wallet_access x JOIN wallets w ON w.id=x.wallet_id WHERE x.uid=? AND w.enabled=1 ORDER BY w.id").bind(actor.uid).all();
        const walletIds=(wallets.results||[]).map(x=>Number(x.id)).filter(Number.isSafeInteger);
        if (!walletIds.length) return error('Tài khoản chưa có Wallet nào đang bật theo dõi để đồng bộ.',400);
        const active=await env.DB.prepare("SELECT id,status FROM wallet_sync_jobs WHERE uid=? AND job_type='manual_account' AND status IN ('queued','running') ORDER BY id DESC LIMIT 1").bind(actor.uid).first();
        if (active) return error('Yêu cầu đồng bộ của tài khoản đang ở hàng đợi hoặc đang xử lý.',409);
        const queueLockToken=crypto.randomUUID();
        const queueLease=await env.DB.prepare(`UPDATE wallet_sync_worker_lock SET lock_token=?,locked_until=datetime('now','+2 minutes')
          WHERE id=1 AND (lock_token IS NULL OR locked_until<=CURRENT_TIMESTAMP) RETURNING lock_token`).bind(queueLockToken).first();
        if(!queueLease) return error('Máy chủ đang xử lý hàng đợi đồng bộ. Hãy thử lại sau ít phút.',409);
        try {
        const walletMarks=walletIds.map(()=>'?').join(',');
        const runningItems=await env.DB.prepare("SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE wallet_id IN ("+walletMarks+") AND status='running'").bind(...walletIds).first();
        if(Number(runningItems?.n||0)>0) return error('Một hoặc nhiều Wallet đang được đồng bộ. Hãy thử lại sau khi tác vụ hiện tại kết thúc.',409);
        const otherAccountQueue=await env.DB.prepare(`SELECT COUNT(*) AS n FROM wallet_sync_job_items i JOIN wallet_sync_jobs j ON j.id=i.job_id
          WHERE i.wallet_id IN (${walletMarks}) AND i.status='queued' AND j.job_type='manual_account' AND j.uid<>?`).bind(...walletIds,actor.uid).first();
        if(Number(otherAccountQueue?.n||0)>0) return error('Một hoặc nhiều Wallet đang nằm trong yêu cầu đồng bộ của tài khoản khác.',409);
        const cooldownClaim=await env.DB.prepare(`INSERT INTO wallet_sync_account_state(uid,last_manual_sync_at,updated_at)
          VALUES(?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
          ON CONFLICT(uid) DO UPDATE SET last_manual_sync_at=CURRENT_TIMESTAMP,updated_at=CURRENT_TIMESTAMP
          WHERE wallet_sync_account_state.last_manual_sync_at IS NULL
             OR wallet_sync_account_state.last_manual_sync_at<=datetime('now','-' || ? || ' seconds')
          RETURNING last_manual_sync_at`).bind(actor.uid,cooldownSeconds).first();
        if (!cooldownClaim) {
          const remaining=await env.DB.prepare("SELECT MAX(0,unixepoch(last_manual_sync_at)+? - unixepoch('now')) AS seconds FROM wallet_sync_account_state WHERE uid=?").bind(cooldownSeconds,actor.uid).first();
          return json({success:false,error:'Tài khoản chưa hết thời gian chờ đồng bộ.',cooldown_remaining_seconds:Number(remaining?.seconds||0),cooldown_seconds:cooldownSeconds},429);
        }
        await env.DB.prepare(`UPDATE wallet_sync_job_items SET status='skipped',finished_at=CURRENT_TIMESTAMP,
          detail='Được thay thế bởi yêu cầu Sync thủ công cấp tài khoản.'
          WHERE wallet_id IN (${walletMarks}) AND status='queued'
            AND job_id IN (SELECT id FROM wallet_sync_jobs WHERE job_type='global_automatic' AND status IN ('queued','running'))`).bind(...walletIds).run();
        await env.DB.prepare(`UPDATE wallet_sync_jobs SET
          completed_count=(SELECT COUNT(*) FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status IN ('success','skipped')),
          failed_count=(SELECT COUNT(*) FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status='failed'),
          status=CASE WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status IN ('queued','running')) THEN 'running'
            WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status='failed') THEN 'partial' ELSE 'success' END,
          finished_at=CASE WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status IN ('queued','running')) THEN NULL ELSE CURRENT_TIMESTAMP END
          WHERE job_type='global_automatic' AND status IN ('queued','running')`).run();
        const idempotencyKey='manual-account:'+actor.uid+':'+crypto.randomUUID();
        const created=await env.DB.prepare("INSERT INTO wallet_sync_jobs(uid,job_type,idempotency_key,status,wallet_count,detail) VALUES(?,'manual_account',?,'queued',?,'Yêu cầu đồng bộ toàn bộ Wallet đang bật của tài khoản.') RETURNING id").bind(actor.uid,idempotencyKey,walletIds.length).first();
        const jobId=Number(created?.id||0);
        if (!jobId) return error('Không thể tạo yêu cầu đồng bộ.',500);
        await env.DB.prepare("INSERT OR IGNORE INTO wallet_sync_job_items(job_id,wallet_id) SELECT ?,w.id FROM pi_member_wallet_access x JOIN wallets w ON w.id=x.wallet_id WHERE x.uid=? AND w.enabled=1 AND NOT EXISTS (SELECT 1 FROM wallet_sync_job_items i WHERE i.wallet_id=w.id AND i.status IN ('queued','running'))").bind(jobId,actor.uid).run();
        const queuedCount=await env.DB.prepare('SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE job_id=?').bind(jobId).first();
        const actualQueued=Number(queuedCount?.n||0);
        await env.DB.prepare("UPDATE wallet_sync_jobs SET wallet_count=?,status=CASE WHEN ?=0 THEN 'success' ELSE 'queued' END,finished_at=CASE WHEN ?=0 THEN CURRENT_TIMESTAMP ELSE NULL END,detail=CASE WHEN ?=0 THEN 'Wallet của tài khoản đã có yêu cầu đồng bộ khác trong hàng đợi.' ELSE detail END WHERE id=?").bind(actualQueued,actualQueued,actualQueued,actualQueued,jobId).run();
        await env.DB.prepare("INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json) VALUES(?,?,'wallet.sync.request','wallet_account',?,'success',?)").bind(actor.uid,actor.role,actor.uid,JSON.stringify({job_id:jobId,wallet_count:walletIds.length,plan_code:planCode,cooldown_seconds:cooldownSeconds})).run();
        return json({success:true,job_id:jobId,status:actualQueued?'queued':'success',wallet_count:walletIds.length,queued_wallet_count:actualQueued,cooldown_seconds:cooldownSeconds,message:actualQueued?'Đã đưa toàn bộ Wallet chưa có tác vụ khác vào hàng đợi đồng bộ.':'Các Wallet đã có yêu cầu đồng bộ đang chờ xử lý.'},202);
        } finally {
          await env.DB.prepare('UPDATE wallet_sync_worker_lock SET lock_token=NULL,locked_until=NULL WHERE id=1 AND lock_token=?').bind(queueLockToken).run();
        }
      }
      const centerWalletSyncMatch=url.pathname.match(/^\/api\/center\/wallets\/(\d+)\/sync$/);
      if (centerWalletSyncMatch && method === 'POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (actor.role==='member') return error('Thành viên phải dùng nút Đồng bộ cấp tài khoản; không hỗ trợ đồng bộ riêng từng ví.',410);
        const walletId=Number(centerWalletSyncMatch[1]);
        const wallet=await env.DB.prepare('SELECT * FROM wallets WHERE id=?').bind(walletId).first();
        if (!wallet) return error('Không tìm thấy ví.',404);
        if (!wallet.enabled) return error('Ví đang tắt theo dõi.',400);
        let allowed=false;
        if (actor.role==='owner'||actor.is_legacy_admin_key) allowed=true;
        else if (actor.role==='member') {
          const link=await env.DB.prepare('SELECT 1 AS ok FROM pi_member_wallet_access WHERE uid=? AND wallet_id=?').bind(actor.uid,walletId).first();
          allowed=!!link;
        } else if (actor.role==='staff') {
          allowed=await staffDirectWalletAllowed(actor.uid,'wallets.manage',walletId);
        } else {
          const permission=await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants g
            WHERE g.uid=? AND g.permission_code='wallets.manage' AND g.effect='allow'
              AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
              AND ((g.scope_type='global' AND g.scope_id='*') OR (g.scope_type='wallet' AND g.scope_id=CAST(? AS TEXT)))
              AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=g.uid AND d.permission_code=g.permission_code
                AND d.effect='deny' AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
                AND ((d.scope_type='global' AND d.scope_id='*') OR (d.scope_type='wallet' AND d.scope_id=CAST(? AS TEXT)))) LIMIT 1`)
            .bind(actor.uid,walletId,walletId).first();
          allowed=!!permission;
        }
        if (actor.role==='staff' && !allowed) {
          allowed=await staffTeamWalletAllowed(actor.uid,'wallets.manage',walletId);
        }
        if (!allowed) { await centerScopedPermissionDenied(actor,'wallets.manage','wallet',walletId); return error('Bạn không có quyền đồng bộ ví này.',403); }
        const state=await env.DB.prepare("SELECT sync_status,CASE WHEN last_sync_at IS NULL OR last_sync_at<=datetime('now','-30 minutes') THEN 1 ELSE 0 END AS stale FROM wallet_sync_state WHERE wallet_id=?").bind(walletId).first();
        if (state?.sync_status==='running'&&!Number(state.stale)) return error('Ví đang được đồng bộ. Vui lòng chờ lượt hiện tại hoàn tất.',409);
        const result=await syncWallet(env,wallet);
        return json({success:true,message:'Đã hoàn thành lượt đồng bộ.',result});
      }
      const centerWalletEnrichMatch=url.pathname.match(/^\/api\/center\/wallets\/(\d+)\/enrich-history$/);
      if (centerWalletEnrichMatch && method==='POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const walletId=Number(centerWalletEnrichMatch[1]);
        const wallet=await env.DB.prepare('SELECT * FROM wallets WHERE id=?').bind(walletId).first();
        if (!wallet) return error('Không tìm thấy ví.',404);
        let allowed=false;
        if (actor.role==='owner'||actor.is_legacy_admin_key) allowed=true;
        else if (actor.role==='member') {
          const link=await env.DB.prepare('SELECT 1 AS ok FROM pi_member_wallet_access WHERE uid=? AND wallet_id=?').bind(actor.uid,walletId).first();
          allowed=!!link;
        } else if (actor.role==='staff') {
          allowed=await staffDirectWalletAllowed(actor.uid,'wallets.manage',walletId);
        } else {
          const permission=await env.DB.prepare("SELECT 1 AS ok FROM pi_auth_permission_grants g WHERE g.uid=? AND g.permission_code='wallets.manage' AND g.effect='allow' AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP) AND ((g.scope_type='global' AND g.scope_id='*') OR (g.scope_type='wallet' AND g.scope_id=CAST(? AS TEXT))) AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=g.uid AND d.permission_code=g.permission_code AND d.effect='deny' AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP) AND ((d.scope_type='global' AND d.scope_id='*') OR (d.scope_type='wallet' AND d.scope_id=CAST(? AS TEXT)))) LIMIT 1").bind(actor.uid,walletId,walletId).first();
          allowed=!!permission;
        }
        if (actor.role==='staff' && !allowed) allowed=await staffTeamWalletAllowed(actor.uid,'wallets.manage',walletId);
        if (!allowed) { await centerScopedPermissionDenied(actor,'wallets.manage','wallet',walletId); return error('Bạn không có quyền bổ sung lịch sử của ví này.',403); }
        const state=await env.DB.prepare("SELECT sync_status,CASE WHEN last_sync_at IS NULL OR last_sync_at<=datetime('now','-30 minutes') THEN 1 ELSE 0 END AS stale FROM wallet_sync_state WHERE wallet_id=?").bind(walletId).first();
        if (state?.sync_status==='running'&&!Number(state.stale)) return error('Ví đang đồng bộ. Hãy bổ sung lịch sử sau khi lượt đồng bộ hoàn tất.',409);
        const body=await readJson(request);
        const limit=Math.max(1,Math.min(10,Math.floor(Number(body.limit)||5)));
        const afterId=body.after_id===undefined?null:Math.max(0,Math.floor(Number(body.after_id)||0));
        const result=await enrichHistoryRows(env,wallet,limit,afterId,'oldest');
        const detail='Bổ sung lịch sử thủ công: xử lý '+result.processed+', cập nhật '+result.updated+', lỗi '+result.failed+'.';
        await env.DB.prepare("INSERT INTO wallet_sync_logs(run_id,wallet_id,wallet_name,wallet_address,history_mode,history_limit,status,duration_ms,detail) VALUES(?,?,?,?,?,?,?,0,?)").bind(crypto.randomUUID(),wallet.id,wallet.wallet_name,wallet.address,wallet.history_mode,wallet.history_limit,result.failed?'failed':'success',detail).run();
        return json({success:true,message:'Đã xử lý một nhóm dữ liệu lịch sử.',result});
      }
      // Member/Staff wallet APIs: all records are scoped in SQL, never filtered in the browser.
      if (url.pathname === '/api/center/wallets' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor = await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (actor.role === 'owner' || actor.is_legacy_admin_key) {
          const all = await env.DB.prepare(`SELECT w.id,w.wallet_name,w.address,w.history_mode,w.history_limit,w.enabled,a.available_pi,a.locked_pi,a.total_pi_assets,s.last_sync_at,s.sync_status,p.progress AS sync_progress,p.stage AS sync_stage,p.message AS sync_message,p.started_at AS sync_started_at
            FROM wallets w LEFT JOIN wallet_accounts a ON a.wallet_id=w.id LEFT JOIN wallet_sync_state s ON s.wallet_id=w.id LEFT JOIN wallet_sync_progress p ON p.wallet_id=w.id ORDER BY w.id DESC`).all();
          return json({success:true,wallets:all.results||[],can_manage:actor.role==='owner'||await centerAdminAllowed(actor,'wallets.manage')});
        }
        let rows;
        if (actor.role === 'member') {
          rows = await env.DB.prepare(`SELECT w.id,w.wallet_name,w.address,w.history_mode,w.history_limit,w.enabled,a.available_pi,a.locked_pi,a.total_pi_assets,s.last_sync_at,s.sync_status,p.progress AS sync_progress,p.stage AS sync_stage,p.message AS sync_message,p.started_at AS sync_started_at
            FROM pi_member_wallet_access x JOIN wallets w ON w.id=x.wallet_id
            LEFT JOIN wallet_accounts a ON a.wallet_id=w.id LEFT JOIN wallet_sync_state s ON s.wallet_id=w.id LEFT JOIN wallet_sync_progress p ON p.wallet_id=w.id
            WHERE x.uid=? ORDER BY w.id DESC`).bind(actor.uid).all();
        } else if (actor.role === 'staff') {
          rows = await env.DB.prepare(`SELECT DISTINCT w.id,w.wallet_name,w.address,w.history_mode,w.history_limit,w.enabled,a.available_pi,a.locked_pi,a.total_pi_assets,s.last_sync_at,s.sync_status,p.progress AS sync_progress,p.stage AS sync_stage,p.message AS sync_message,p.started_at AS sync_started_at
            FROM pi_auth_staff_member_assignments x
            JOIN pi_auth_members mb ON mb.uid=x.member_uid AND mb.role='member' AND mb.status='active'
            JOIN pi_member_wallet_access ma ON ma.uid=x.member_uid
            JOIN wallets w ON w.id=ma.wallet_id
            LEFT JOIN wallet_accounts a ON a.wallet_id=w.id LEFT JOIN wallet_sync_state s ON s.wallet_id=w.id LEFT JOIN wallet_sync_progress p ON p.wallet_id=w.id
            WHERE x.staff_uid=? AND (x.expires_at IS NULL OR x.expires_at>CURRENT_TIMESTAMP)
              AND EXISTS (SELECT 1 FROM pi_auth_permission_grants g WHERE g.uid=? AND g.permission_code='wallets.view'
                AND g.effect='allow' AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
                AND ((g.scope_type='global' AND g.scope_id='*') OR (g.scope_type='wallet' AND g.scope_id=CAST(w.id AS TEXT)) OR (g.scope_type='member' AND g.scope_id=x.member_uid)))
              AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=? AND d.permission_code='wallets.view'
                AND d.effect='deny' AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
                AND ((d.scope_type='global' AND d.scope_id='*') OR (d.scope_type='wallet' AND d.scope_id=CAST(w.id AS TEXT)) OR (d.scope_type='member' AND d.scope_id=x.member_uid)))
            ORDER BY w.id DESC`).bind(actor.uid,actor.uid,actor.uid).all();
          const teamRows=await env.DB.prepare(`SELECT DISTINCT w.id,w.wallet_name,w.address,w.history_mode,w.history_limit,w.enabled,a.available_pi,a.locked_pi,a.total_pi_assets,s.last_sync_at,s.sync_status,p.progress AS sync_progress,p.stage AS sync_stage,p.message AS sync_message,p.started_at AS sync_started_at
            FROM pi_auth_staff_team_members mine
            JOIN pi_auth_staff_teams t ON t.id=mine.team_id AND t.is_active=1
            JOIN pi_auth_staff_team_members peers ON peers.team_id=t.id
            JOIN pi_auth_members peer ON peer.uid=peers.uid AND peer.role='staff' AND peer.status='active'
            JOIN pi_auth_staff_member_assignments x ON x.staff_uid=peers.uid
            JOIN pi_auth_members member ON member.uid=x.member_uid AND member.role='member' AND member.status='active'
            JOIN pi_member_wallet_access ma ON ma.uid=x.member_uid
            JOIN wallets w ON w.id=ma.wallet_id
            LEFT JOIN wallet_accounts a ON a.wallet_id=w.id LEFT JOIN wallet_sync_state s ON s.wallet_id=w.id LEFT JOIN wallet_sync_progress p ON p.wallet_id=w.id
            JOIN pi_auth_permission_grants g ON g.uid=mine.uid AND g.permission_code='wallets.view' AND g.effect='allow'
              AND g.scope_type='team' AND g.scope_id=CAST(t.id AS TEXT)
              AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
            WHERE mine.uid=? AND (x.expires_at IS NULL OR x.expires_at>CURRENT_TIMESTAMP)
              AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=mine.uid
                AND d.permission_code='wallets.view' AND d.effect='deny'
                AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
                AND ((d.scope_type='global' AND d.scope_id='*')
                  OR (d.scope_type='wallet' AND d.scope_id=CAST(w.id AS TEXT))
                  OR (d.scope_type='member' AND d.scope_id=x.member_uid)
                  OR (d.scope_type='team' AND d.scope_id=CAST(t.id AS TEXT))))
            ORDER BY w.id DESC`).bind(actor.uid).all();
          const seen=new Set((rows.results||[]).map(x=>x.id));
          rows.results=[...(rows.results||[]),...(teamRows.results||[]).filter(x=>!seen.has(x.id))];
        } else {
          rows = await env.DB.prepare(`SELECT w.id,w.wallet_name,w.address,w.history_mode,w.history_limit,w.enabled,a.available_pi,a.locked_pi,a.total_pi_assets,s.last_sync_at,s.sync_status,p.progress AS sync_progress,p.stage AS sync_stage,p.message AS sync_message,p.started_at AS sync_started_at
            FROM wallets w LEFT JOIN wallet_accounts a ON a.wallet_id=w.id LEFT JOIN wallet_sync_state s ON s.wallet_id=w.id LEFT JOIN wallet_sync_progress p ON p.wallet_id=w.id
            WHERE EXISTS (SELECT 1 FROM pi_auth_permission_grants g WHERE g.uid=? AND g.permission_code='wallets.view'
              AND g.effect='allow' AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
              AND ((g.scope_type='global' AND g.scope_id='*') OR (g.scope_type='wallet' AND g.scope_id=CAST(w.id AS TEXT))))
            AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=? AND d.permission_code='wallets.view'
              AND d.effect='deny' AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
              AND ((d.scope_type='global' AND d.scope_id='*') OR (d.scope_type='wallet' AND d.scope_id=CAST(w.id AS TEXT))))
            ORDER BY w.id DESC`).bind(actor.uid,actor.uid).all();
        }
        const canManage=await centerAdminAllowed(actor,'wallets.manage');
        const planLimits=actor.role==='member'?await getMemberPlanLimits(env,actor.uid):null;
        const assignedWalletCount=actor.role==='member'?Number((await getMemberWalletAssignmentCount(env,actor.uid))||0):null;
        return json({success:true,wallets:rows.results||[],can_manage:canManage,plan_limits:planLimits,assigned_wallet_count:assignedWalletCount,over_limit_count:planLimits?Math.max(0,assignedWalletCount-Number(planLimits.wallet_limit)):0});
      }
      const centerWalletStatusMatch=url.pathname.match(/^\/api\/center\/wallets\/(\d+)\/sync-status$/);
      if (centerWalletStatusMatch && method==='GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const walletId=Number(centerWalletStatusMatch[1]);
        const wallet=await env.DB.prepare('SELECT id FROM wallets WHERE id=?').bind(walletId).first();
        if (!wallet) return error('Không tìm thấy ví.',404);
        if (!await centerWalletViewAllowed(actor,walletId)) { await centerScopedPermissionDenied(actor,'wallets.view','wallet',walletId); return error('Bạn không có quyền xem trạng thái đồng bộ của ví này.',403); }
        const [state,progress]=await Promise.all([
          env.DB.prepare('SELECT sync_status,last_sync_at,last_success_at,last_error,history_complete,total_effects,scanned_effects FROM wallet_sync_state WHERE wallet_id=?').bind(walletId).first(),
          env.DB.prepare('SELECT progress,stage,message,started_at,updated_at FROM wallet_sync_progress WHERE wallet_id=?').bind(walletId).first()
        ]);
        return json({success:true,sync_state:state||null,progress:progress||{progress:0,stage:'idle',message:'Chưa có trạng thái đồng bộ.'}});
      }
      const centerWalletMatch = url.pathname.match(/^\/api\/center\/wallets\/(\d+)$/);
      if (centerWalletMatch && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor = await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const walletId = Number(centerWalletMatch[1]);
        let allowed = false;
        if (actor.role === 'owner' || actor.is_legacy_admin_key) allowed = true;
        else if (actor.role === 'member') {
          const link = await env.DB.prepare('SELECT 1 AS ok FROM pi_member_wallet_access WHERE uid=? AND wallet_id=?').bind(actor.uid,walletId).first();
          allowed = !!link;
        } else if (actor.role === 'staff') {
          const link = await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_staff_member_assignments x
            JOIN pi_auth_members mb ON mb.uid=x.member_uid AND mb.role='member' AND mb.status='active'
            JOIN pi_member_wallet_access ma ON ma.uid=x.member_uid
            WHERE x.staff_uid=? AND ma.wallet_id=? AND (x.expires_at IS NULL OR x.expires_at>CURRENT_TIMESTAMP)
            AND EXISTS (SELECT 1 FROM pi_auth_permission_grants g WHERE g.uid=? AND g.permission_code='wallets.view' AND g.effect='allow'
              AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
              AND ((g.scope_type='global' AND g.scope_id='*') OR (g.scope_type='wallet' AND g.scope_id=CAST(ma.wallet_id AS TEXT)) OR (g.scope_type='member' AND g.scope_id=x.member_uid)))
            AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=? AND d.permission_code='wallets.view' AND d.effect='deny'
              AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
              AND ((d.scope_type='global' AND d.scope_id='*') OR (d.scope_type='wallet' AND d.scope_id=CAST(ma.wallet_id AS TEXT)) OR (d.scope_type='member' AND d.scope_id=x.member_uid)))
            LIMIT 1`).bind(actor.uid,walletId,actor.uid,actor.uid).first();
          allowed = !!link || await staffTeamWalletAllowed(actor.uid,'wallets.view',walletId);
        } else {
          const grant = await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants g WHERE g.uid=? AND g.permission_code='wallets.view'
            AND g.effect='allow' AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
            AND ((g.scope_type='global' AND g.scope_id='*') OR (g.scope_type='wallet' AND g.scope_id=CAST(? AS TEXT)))
            AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=g.uid AND d.permission_code=g.permission_code
              AND d.effect='deny' AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
              AND ((d.scope_type='global' AND d.scope_id='*') OR (d.scope_type='wallet' AND d.scope_id=CAST(? AS TEXT))))`).bind(actor.uid,walletId,walletId).first();
          allowed = !!grant;
        }
        if (!allowed) { await centerScopedPermissionDenied(actor,'wallets.view','wallet',walletId); return error('Bạn không có quyền truy cập ví này.',403); }
        const wallet = await env.DB.prepare('SELECT id,wallet_name,address,history_mode,history_limit,enabled,created_at,updated_at FROM wallets WHERE id=?').bind(walletId).first();
        if (!wallet) return error('Không tìm thấy ví.',404);
        const memberPlanLimits=actor.role==='member'?await getMemberPlanLimits(env,actor.uid):null;
        const historyCap=memberPlanLimits?Math.max(1,Number(memberPlanLimits.history_limit||400)):null;
        const limit = Math.max(1,Math.min(100,memberPlanLimits?historyCap:100,Math.floor(Number(url.searchParams.get('limit')||50))));
        const beforeTime=clean(url.searchParams.get('before_time'),64);
        const beforeId=Math.max(0,Math.floor(Number(url.searchParams.get('before_id')||0)));
        const typeFilter=clean(url.searchParams.get('type'),80);
        const assetFilter=clean(url.searchParams.get('asset'),20);
        const historySql=memberPlanLimits
          ? `SELECT id,time_vn,time_utc,change_type,effect_type,asset_amount,fee_stroops,from_address,to_address,source_account,ledger,memo_type,memo,tx_hash,effect_id,asset_type,asset_code,asset_issuer,enrich_status,enrich_attempts
             FROM (SELECT * FROM wallet_history WHERE wallet_id=? ORDER BY time_utc DESC,id DESC LIMIT ?) h
             WHERE (?='' OR change_type=? OR effect_type=?)
               AND (?='' OR asset_code=? OR asset_type=? OR (?='PI' AND asset_type='native'))
               AND (?='' OR time_utc<? OR (time_utc=? AND id<?))
             ORDER BY time_utc DESC,id DESC LIMIT ?`
          : `SELECT id,time_vn,time_utc,change_type,effect_type,asset_amount,fee_stroops,from_address,to_address,source_account,ledger,memo_type,memo,tx_hash,effect_id,asset_type,asset_code,asset_issuer,enrich_status,enrich_attempts
             FROM wallet_history WHERE wallet_id=?
               AND (?='' OR change_type=? OR effect_type=?)
               AND (?='' OR asset_code=? OR asset_type=? OR (?='PI' AND asset_type='native'))
               AND (?='' OR time_utc<? OR (time_utc=? AND id<?))
             ORDER BY time_utc DESC,id DESC LIMIT ?`;
        const historyParams=memberPlanLimits
          ? [walletId,historyCap,typeFilter,typeFilter,typeFilter,assetFilter,assetFilter,assetFilter,assetFilter,beforeTime,beforeTime,beforeTime,beforeId,limit+1]
          : [walletId,typeFilter,typeFilter,typeFilter,assetFilter,assetFilter,assetFilter,assetFilter,beforeTime,beforeTime,beforeTime,beforeId,limit+1];
        const [account,tokens,claimables,history,logs,state,progress] = await Promise.all([
          env.DB.prepare('SELECT * FROM wallet_accounts WHERE wallet_id=?').bind(walletId).first(),
          env.DB.prepare('SELECT * FROM wallet_tokens WHERE wallet_id=? ORDER BY asset_type,asset_code').bind(walletId).all(),
          env.DB.prepare('SELECT * FROM wallet_claimables WHERE wallet_id=? ORDER BY unlock_at LIMIT 100').bind(walletId).all(),
          env.DB.prepare(historySql).bind(...historyParams).all(),
          env.DB.prepare('SELECT id,run_id,history_mode,history_limit,status,duration_ms,detail,created_at FROM wallet_sync_logs WHERE wallet_id=? ORDER BY id DESC LIMIT 20').bind(walletId).all(),
          env.DB.prepare('SELECT last_sync_at,last_success_at,last_error,sync_status,history_complete,total_effects,scanned_effects FROM wallet_sync_state WHERE wallet_id=?').bind(walletId).first(),
          env.DB.prepare('SELECT progress,stage,message,started_at,updated_at FROM wallet_sync_progress WHERE wallet_id=?').bind(walletId).first()
        ]);
        const historyRows=(history.results||[]).slice(0,limit);
        const hasMore=(history.results||[]).length>limit;
        const last=historyRows[historyRows.length-1];
        return json({success:true,wallet,account:account||null,tokens:tokens.results||[],claimables:claimables.results||[],
          history:historyRows,logs:logs.results||[],sync_state:state||null,sync_progress:progress||null,plan_limits:memberPlanLimits,history_page:{limit,total_cap:historyCap,has_more:hasMore,
            next_cursor:hasMore&&last?{time_utc:last.time_utc,id:last.id}:null}});
      }
      async function centerWalletViewAllowed(actor,walletId) {
        if (actor.is_legacy_admin_key || actor.role==='owner') return true;
        if (actor.role==='member') {
          const link=await env.DB.prepare('SELECT 1 AS ok FROM pi_member_wallet_access WHERE uid=? AND wallet_id=?').bind(actor.uid,walletId).first();
          return !!link;
        }
        if (actor.role==='staff') {
          return await staffDirectWalletAllowed(actor.uid,'wallets.view',walletId) ||
            await staffTeamWalletAllowed(actor.uid,'wallets.view',walletId);
        }
        if (actor.role==='admin') {
          const grant=await env.DB.prepare("SELECT 1 AS ok FROM pi_auth_permission_grants g WHERE g.uid=? AND g.permission_code='wallets.view' AND g.effect='allow' AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP) AND ((g.scope_type='global' AND g.scope_id='*') OR (g.scope_type='wallet' AND g.scope_id=CAST(? AS TEXT))) AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=g.uid AND d.permission_code=g.permission_code AND d.effect='deny' AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP) AND ((d.scope_type='global' AND d.scope_id='*') OR (d.scope_type='wallet' AND d.scope_id=CAST(? AS TEXT)))) LIMIT 1").bind(actor.uid,walletId,walletId).first();
          return !!grant;
        }
        return false;
      }
      // Staff direct grants can be global, wallet-scoped, or scoped to the assigned Member.
      async function staffDirectWalletAllowed(uid, permission, walletId) {
        const assigned=await env.DB.prepare(`SELECT a.member_uid FROM pi_auth_staff_member_assignments a
          JOIN pi_auth_members mb ON mb.uid=a.member_uid AND mb.role='member' AND mb.status='active'
          JOIN pi_member_wallet_access ma ON ma.uid=a.member_uid
          WHERE a.staff_uid=? AND ma.wallet_id=? AND (a.expires_at IS NULL OR a.expires_at>CURRENT_TIMESTAMP) LIMIT 1`)
          .bind(uid,walletId).first();
        if(!assigned)return false;
        const grant=await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants g
          WHERE g.uid=? AND g.permission_code=? AND g.effect='allow'
            AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
            AND ((g.scope_type='global' AND g.scope_id='*')
              OR (g.scope_type='wallet' AND g.scope_id=CAST(? AS TEXT))
              OR (g.scope_type='member' AND g.scope_id=?))
            AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d
              WHERE d.uid=g.uid AND d.permission_code=g.permission_code AND d.effect='deny'
                AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
                AND ((d.scope_type='global' AND d.scope_id='*')
                  OR (d.scope_type='wallet' AND d.scope_id=CAST(? AS TEXT))
                  OR (d.scope_type='member' AND d.scope_id=?))) LIMIT 1`)
          .bind(uid,permission,walletId,assigned.member_uid,walletId,assigned.member_uid).first();
        return !!grant;
      }
      // Staff-team scoped wallet authorization. Team grants apply only to active staff in that team,
      // and only to wallets belonging to members assigned to at least one staff member of that team.
      async function staffTeamWalletAllowed(uid, permission, walletId) {
        const row = await env.DB.prepare(`SELECT 1 AS ok
          FROM pi_auth_staff_team_members mine
          JOIN pi_auth_staff_teams t ON t.id=mine.team_id AND t.is_active=1
          JOIN pi_auth_staff_team_members peers ON peers.team_id=t.id
          JOIN pi_auth_members peer ON peer.uid=peers.uid AND peer.role='staff' AND peer.status='active'
          JOIN pi_auth_staff_member_assignments a ON a.staff_uid=peers.uid
          JOIN pi_auth_members member ON member.uid=a.member_uid AND member.role='member' AND member.status='active'
          JOIN pi_member_wallet_access ma ON ma.uid=a.member_uid
          JOIN pi_auth_permission_grants g ON g.uid=mine.uid AND g.permission_code=? AND g.scope_type='team'
            AND g.scope_id=CAST(t.id AS TEXT) AND g.effect='allow'
            AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
          WHERE mine.uid=? AND ma.wallet_id=?
            AND (a.expires_at IS NULL OR a.expires_at>CURRENT_TIMESTAMP)
            AND NOT EXISTS (
              SELECT 1 FROM pi_auth_permission_grants d
              WHERE d.uid=mine.uid AND d.permission_code=? AND d.effect='deny'
                AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
                AND ((d.scope_type='global' AND d.scope_id='*')
                  OR (d.scope_type='wallet' AND d.scope_id=CAST(ma.wallet_id AS TEXT))
                  OR (d.scope_type='member' AND d.scope_id=a.member_uid)
                  OR (d.scope_type='team' AND d.scope_id=CAST(t.id AS TEXT)))
            ) LIMIT 1`).bind(permission,uid,walletId,permission).first();
        return !!row;
      }
      async function memberScopedPermissionAllowed(actor,permission,walletId) {
        const link=await env.DB.prepare('SELECT 1 AS ok FROM pi_member_wallet_access WHERE uid=? AND wallet_id=?').bind(actor.uid,walletId).first();
        if(!link)return false;
        const grant=await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants g
          WHERE g.uid=? AND g.permission_code=? AND g.effect='allow'
            AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
            AND ((g.scope_type='global' AND g.scope_id='*')
              OR (g.scope_type='wallet' AND g.scope_id=CAST(? AS TEXT))
              OR (g.scope_type='member' AND g.scope_id=?))
            AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d
              WHERE d.uid=g.uid AND d.permission_code=g.permission_code AND d.effect='deny'
                AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
                AND ((d.scope_type='global' AND d.scope_id='*')
                  OR (d.scope_type='wallet' AND d.scope_id=CAST(? AS TEXT))
                  OR (d.scope_type='member' AND d.scope_id=?))) LIMIT 1`)
          .bind(actor.uid,permission,walletId,actor.uid,walletId,actor.uid).first();
        return !!grant;
      }
      async function centerAdminReportPermissionAllowed(actor,permission,walletId) {
        if(actor.is_legacy_admin_key)return true;
        if(actor.role!=='admin')return false;
        const deny=await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants
          WHERE uid=? AND permission_code=? AND effect='deny'
            AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)
            AND ((scope_type='global' AND scope_id='*')
              OR (scope_type='wallet' AND scope_id=?)) LIMIT 1`)
          .bind(actor.uid,permission,String(walletId)).first();
        if(deny)return false;
        const allow=await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants
          WHERE uid=? AND permission_code=? AND effect='allow'
            AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP)
            AND scope_type='global' AND scope_id='*' LIMIT 1`)
          .bind(actor.uid,permission).first();
        return !!allow;
      }
      async function centerReportPermissionAllowed(actor,permission,walletId) {
        if(actor.role==='owner')return true;
        if(actor.role==='admin')return await centerAdminReportPermissionAllowed(actor,permission,walletId)&&await centerWalletViewAllowed(actor,walletId);
        if(actor.role==='staff'){
          const scoped=await staffDirectWalletAllowed(actor.uid,permission,walletId)||await staffTeamWalletAllowed(actor.uid,permission,walletId);
          return scoped&&await centerWalletViewAllowed(actor,walletId);
        }
        if(actor.role==='member')return await memberScopedPermissionAllowed(actor,permission,walletId);
        return false;
      }
      async function staffTicketPermissionAllowed(actor,permission,ticket) {
        const grant=await env.DB.prepare(`SELECT 1 AS ok FROM pi_auth_permission_grants g
          WHERE g.uid=? AND g.permission_code=? AND g.effect='allow'
            AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP)
            AND ((g.scope_type='global' AND g.scope_id='*')
              OR (g.scope_type='ticket' AND g.scope_id=?)
              OR (g.scope_type='member' AND g.scope_id=? AND EXISTS(
                SELECT 1 FROM pi_auth_staff_member_assignments a WHERE a.staff_uid=? AND a.member_uid=?
                  AND (a.expires_at IS NULL OR a.expires_at>CURRENT_TIMESTAMP)))
              OR (g.scope_type='team' AND g.scope_id=? AND EXISTS(
                SELECT 1 FROM pi_auth_staff_team_members tm JOIN pi_auth_staff_teams st ON st.id=tm.team_id
                WHERE tm.uid=? AND tm.team_id=? AND st.is_active=1)))
            AND NOT EXISTS(SELECT 1 FROM pi_auth_permission_grants d
              WHERE d.uid=g.uid AND d.permission_code=g.permission_code AND d.effect='deny'
                AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP)
                AND ((d.scope_type='global' AND d.scope_id='*')
                  OR (d.scope_type='ticket' AND d.scope_id=?)
                  OR (d.scope_type='member' AND d.scope_id=?)
                  OR (d.scope_type='team' AND d.scope_id=?))) LIMIT 1`)
          .bind(actor.uid,permission,String(ticket.id),ticket.requester_uid,actor.uid,ticket.requester_uid,
            String(ticket.assigned_team_id??''),actor.uid,ticket.assigned_team_id,String(ticket.id),ticket.requester_uid,String(ticket.assigned_team_id??'')).first();
        return !!grant;
      }
      async function canViewSupportTicket(actor,ticket) {
        if(actor.role==='owner')return true;
        if(actor.role==='admin')return await centerAdminAllowed(actor,'tickets.view');
        if(actor.role==='member')return ticket.requester_uid===actor.uid;
        if(actor.role==='staff')return await staffTicketPermissionAllowed(actor,'tickets.view',ticket);
        return false;
      }
      async function canManageSupportTicket(actor,ticket) {
        if(actor.role==='owner')return true;
        if(actor.role==='admin')return await centerAdminAllowed(actor,'tickets.manage');
        if(actor.role==='staff')return await staffTicketPermissionAllowed(actor,'tickets.manage',ticket);
        return false;
      }
      async function getWalletHistoryExportData(actor,url) {
        const timezone=url.searchParams.get('timezone')||'Asia/Ho_Chi_Minh';
        const from=url.searchParams.get('from')||'',to=url.searchParams.get('to')||'';
        let range;
        try{range=reportDateRangeToUtc(from,to,timezone)}catch(e){return {error:e.message,status:400}}
        const allowed=await getReportExportableWallets(actor);
        if(!allowed.length)return {error:'Bạn chưa được cấp quyền xuất báo cáo Wallet.',status:403};
        const requestedWallet=url.searchParams.get('wallet_id')||'';
        let selected=allowed;
        if(requestedWallet){
          if(!/^\d+$/.test(requestedWallet)||!Number.isSafeInteger(Number(requestedWallet)))return {error:'Wallet ID không hợp lệ.',status:400};
          selected=allowed.filter(w=>Number(w.id)===Number(requestedWallet));
          if(!selected.length)return {error:'Bạn không có quyền xuất dữ liệu Wallet này.',status:403};
        }
        if(selected.length>500)return {error:'Phạm vi có hơn 500 Wallet; hãy chọn một Wallet hoặc thu hẹp phạm vi được cấp quyền.',status:413};
        const ids=selected.map(w=>Number(w.id)),placeholders=ids.map(()=>'?').join(',');
        const result=await env.DB.prepare(`SELECT h.wallet_id,w.wallet_name,w.address AS wallet_address,
          h.time_vn,h.time_utc,h.change_type,h.effect_type,h.asset_amount,h.asset_type,h.asset_code,h.asset_issuer,
          h.fee_stroops,h.from_address,h.to_address,h.source_account,h.ledger,h.memo_type,h.memo,h.tx_hash,h.effect_id
          FROM wallet_history h INNER JOIN wallets w ON w.id=h.wallet_id
          WHERE h.wallet_id IN (${placeholders}) AND h.time_utc>=? AND h.time_utc<?
          ORDER BY h.time_utc ASC,h.id ASC LIMIT 10001`).bind(...ids,range.fromUtc,range.toUtc).all();
        const rows=result.results||[];
        if(rows.length>10000)return {error:'Báo cáo vượt quá 10.000 dòng. Hãy chọn khoảng thời gian ngắn hơn hoặc một Wallet.',status:413};
        return {rows,ids,requestedWallet,from,to,timezone};
      }
      async function getReportExportableWallets(actor) {
        const all=await env.DB.prepare('SELECT id,wallet_name,address,enabled FROM wallets ORDER BY id').all();
        const allowed=[];
        for(const wallet of all.results||[]){
          const view=await centerReportPermissionAllowed(actor,'reports.view',wallet.id);
          if(!view)continue;
          const exportAllowed=await centerReportPermissionAllowed(actor,'reports.export',wallet.id);
          if(exportAllowed)allowed.push(wallet);
        }
        return allowed;
      }
      // Pi-session Admin Center APIs. Admin actions require explicit permission grants; Owner is the sole global authority.
      async function centerAdminAllowed(actor, permission, auditDenial=false) {
        const deny=async()=>{
          if(auditDenial){
            const path=new URL(request.url).pathname;
            try {
              await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,reason,request_id)
                SELECT ?,?,'permission.denied','permission',?,'route',?,'denied',?,?
                WHERE NOT EXISTS (
                  SELECT 1 FROM pi_auth_audit_log
                  WHERE actor_uid IS ? AND action='permission.denied' AND target_type='permission'
                    AND target_id=? AND scope_type='route' AND scope_id=? AND outcome='denied'
                    AND created_at>=datetime('now','-5 minutes')
                )`)
                .bind(actor.uid,actor.role,permission,path,'Required permission was not granted.',
                  request.headers.get('CF-Ray')||request.headers.get('X-Request-ID')||null,
                  actor.uid,permission,path).run();
            } catch(e) {
              console.error('[PiMonitor Audit] permission denial log failed',{permission,path,message:String(e?.message||e)});
            }
          }
          return false;
        };
        if (actor.is_legacy_admin_key || actor.role === 'owner') return true;
        if (actor.role !== 'admin') return deny();
        const grant = await env.DB.prepare("SELECT 1 AS ok FROM pi_auth_permission_grants g WHERE g.uid=? AND g.permission_code=? AND g.effect='allow' AND (g.expires_at IS NULL OR g.expires_at>CURRENT_TIMESTAMP) AND g.scope_type='global' AND g.scope_id='*' AND NOT EXISTS (SELECT 1 FROM pi_auth_permission_grants d WHERE d.uid=g.uid AND d.permission_code=g.permission_code AND d.effect='deny' AND (d.expires_at IS NULL OR d.expires_at>CURRENT_TIMESTAMP) AND d.scope_type='global' AND d.scope_id='*') LIMIT 1").bind(actor.uid,permission).first();
        return grant ? true : deny();
      }
      async function centerOwnerAllowed(actor, action) {
        if (actor.role === 'owner') return true;
        const path = new URL(request.url).pathname;
        try {
          await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,reason,request_id)
            SELECT ?,?,'permission.denied','permission',?,'route',?,'denied','Owner role is required.',?
            WHERE NOT EXISTS (
              SELECT 1 FROM pi_auth_audit_log
              WHERE actor_uid IS ? AND action='permission.denied' AND target_type='permission'
                AND target_id=? AND scope_type='route' AND scope_id=? AND outcome='denied'
                AND created_at>=datetime('now','-5 minutes')
            )`)
            .bind(actor.uid,actor.role,action,path,request.headers.get('CF-Ray')||request.headers.get('X-Request-ID')||null,
              actor.uid,action,path).run();
        } catch(e) {
          console.error('[PiMonitor Audit] Owner-only denial log failed',{action,path,message:String(e?.message||e)});
        }
        return false;
      }
      async function centerScopedPermissionDenied(actor, permission, scopeType, scopeId) {
        const path = new URL(request.url).pathname;
        const normalizedScope = String(scopeId ?? '*');
        try {
          await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,reason,request_id)
            SELECT ?,?,'permission.denied','permission',?,?,?,'denied','Permission scope did not include the requested resource.',?
            WHERE NOT EXISTS (
              SELECT 1 FROM pi_auth_audit_log
              WHERE actor_uid IS ? AND action='permission.denied' AND target_type='permission'
                AND target_id=? AND scope_type=? AND scope_id=? AND outcome='denied'
                AND created_at>=datetime('now','-5 minutes')
            )`)
            .bind(actor.uid,actor.role,permission,scopeType,normalizedScope,
              request.headers.get('CF-Ray')||request.headers.get('X-Request-ID')||null,
              actor.uid,permission,scopeType,normalizedScope).run();
        } catch(e) {
          console.error('[PiMonitor Audit] scoped denial log failed',{permission,scopeType,scopeId:normalizedScope,path,message:String(e?.message||e)});
        }
      }
      // Pi-session wallet administration. Owner is global; Admin requires wallets.manage.
      if (url.pathname === '/api/center/admin/wallets' && (method === 'POST')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'wallets.manage')) return error('Bạn không có quyền quản lý Wallet.',403);
        const body=await readJson(request),name=clean(body.wallet_name,100),address=String(body.address||'').trim().toUpperCase();
        const mode=historyMode(body.history_mode),limit=body.history_limit===undefined||body.history_limit===null?await configuredDefaultHistoryLimit(env):historyLimit(body.history_limit);
        if(mode==='partial'&&limit>MAX_PARTIAL_HISTORY_LIMIT)return error('Chế độ quét theo giới hạn chỉ hỗ trợ tối đa 1.000 biến động ban đầu. Hãy giảm giới hạn hoặc chọn Toàn bộ lịch sử.',400);
        if (!name) return error('Vui lòng nhập tên ví.',400);
        if (!validAddress(address)) return error('Địa chỉ ví Pi không hợp lệ. Cần địa chỉ công khai bắt đầu bằng G và có 56 ký tự.',400);
        try {
          const result=await env.DB.prepare(`INSERT INTO wallets(wallet_name,address,history_mode,history_limit,enabled,updated_at)
            VALUES(?,?,?,?,1,CURRENT_TIMESTAMP)`).bind(name,address,mode,limit).run();
          const walletId=Number(result.meta.last_row_id);
          await env.DB.prepare(`INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status,updated_at)
            VALUES(?,?,?,'pending',CURRENT_TIMESTAMP)
            ON CONFLICT(wallet_id) DO UPDATE SET history_mode=excluded.history_mode,history_limit=excluded.history_limit,updated_at=CURRENT_TIMESTAMP`)
            .bind(walletId,mode,limit).run();
          await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
            VALUES(?,?,'wallet.create','wallet',?,'success',?)`).bind(actor.uid,actor.role,String(walletId),JSON.stringify({wallet_name:name,address,history_mode:mode,history_limit:limit})).run();
          return json({success:true,wallet_id:walletId,message:'Đã thêm ví.'},201);
        } catch(e) { if (/unique/i.test(String(e.message||e))) return error('Địa chỉ ví này đã có trong danh sách.',409); throw e; }
      }
      const centerAdminWalletMatch=url.pathname.match(/^\/api\/center\/admin\/wallets\/(\d+)$/);
      if (centerAdminWalletMatch && method==='PATCH') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'wallets.manage',true)) return error('Bạn không có quyền quản lý Wallet.',403);
        const walletId=Number(centerAdminWalletMatch[1]);
        const current=await env.DB.prepare('SELECT * FROM wallets WHERE id=?').bind(walletId).first();
        if (!current) return error('Không tìm thấy ví.',404);
        const body=await readJson(request),name=body.wallet_name===undefined?current.wallet_name:clean(body.wallet_name,100);
        if (!name) return error('Tên ví không được để trống.',400);
        if (body.address!==undefined&&String(body.address).trim().toUpperCase()!==current.address)
          return error('Không hỗ trợ sửa địa chỉ ví hiện có để bảo toàn lịch sử. Hãy thêm ví mới nếu cần.',400);
        const mode=body.history_mode===undefined?historyMode(current.history_mode):historyMode(body.history_mode);
        const limit=body.history_limit===undefined?historyLimit(current.history_limit):historyLimit(body.history_limit);
        if(mode==='partial'&&limit>MAX_PARTIAL_HISTORY_LIMIT&&(body.history_mode!==undefined||body.history_limit!==undefined))return error('Chế độ quét theo giới hạn chỉ hỗ trợ tối đa 1.000 biến động ban đầu. Hãy giảm giới hạn hoặc chọn Toàn bộ lịch sử.',400);
        const enabled=body.enabled===undefined?Number(current.enabled):(body.enabled?1:0);
        await env.DB.prepare('UPDATE wallets SET wallet_name=?,history_mode=?,history_limit=?,enabled=?,updated_at=CURRENT_TIMESTAMP WHERE id=?')
          .bind(name,mode,limit,enabled,walletId).run();
        await env.DB.prepare(`INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status,updated_at)
          VALUES(?,?,?,'pending',CURRENT_TIMESTAMP)
          ON CONFLICT(wallet_id) DO UPDATE SET history_mode=excluded.history_mode,history_limit=excluded.history_limit,updated_at=CURRENT_TIMESTAMP`)
          .bind(walletId,mode,limit).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
          VALUES(?,?,'wallet.update','wallet',?,'success',?,?)`).bind(actor.uid,actor.role,String(walletId),
            JSON.stringify({wallet_name:current.wallet_name,history_mode:current.history_mode,history_limit:current.history_limit,enabled:current.enabled}),
            JSON.stringify({wallet_name:name,history_mode:mode,history_limit:limit,enabled})).run();
        return json({success:true,message:'Đã cập nhật thông tin ví.'});
      }
      // Staff team management. Only Owner or an Admin with the matching global permission may manage teams.
      if (url.pathname === '/api/center/admin/staff-teams' && (method === 'GET' || method === 'POST')) {
        if(!await isFeatureFlagEnabled(env,'staff_team_management')){
          if(method==='GET'){const actor=await readPiSession(request,env);if(!actor)return error('Phiên đăng nhập không hợp lệ.',401);return json({success:true,teams:[],permissions:{manage:false,enabled:false}});}
          return error('Tính năng quản lý nhóm nhân viên đang tắt.',404);
        }
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const permission=method==='GET'?'staff.view':'staff.manage';
        if (!await centerAdminAllowed(actor,permission,true)) return error('Bạn không có quyền quản lý nhóm nhân viên.',403);
        if (method==='GET') {
          const rows=await env.DB.prepare(`SELECT t.id,t.team_code,t.team_name,t.is_active,t.created_by_uid,t.created_at,t.updated_at,
            COUNT(m.uid) AS staff_count
            FROM pi_auth_staff_teams t LEFT JOIN pi_auth_staff_team_members m ON m.team_id=t.id
            GROUP BY t.id ORDER BY t.id DESC`).all();
          const canManage=await centerAdminAllowed(actor,'staff.manage');
          return json({success:true,teams:rows.results||[],permissions:{manage:canManage}});
        }
        const body=await readJson(request), code=String(body.team_code||'').trim().toUpperCase();
        const name=clean(body.team_name,120);
        if (!/^[A-Z0-9_-]{2,40}$/.test(code) || !name) return error('Mã nhóm hoặc tên nhóm không hợp lệ.',400);
        try {
          const result=await env.DB.prepare(`INSERT INTO pi_auth_staff_teams(team_code,team_name,is_active,created_by_uid)
            VALUES(?,?,1,?)`).bind(code,name,actor.uid).run();
          await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
            VALUES(?,?,'staff_team.create','staff_team',?,'success',?)`).bind(actor.uid,actor.role,String(result.meta.last_row_id),JSON.stringify({team_code:code,team_name:name})).run();
          return json({success:true,team_id:result.meta.last_row_id,team_code:code,team_name:name},201);
        } catch(e) { if (String(e.message||e).toLowerCase().includes('unique')) return error('Mã nhóm đã tồn tại.',409); throw e; }
      }
      const staffTeamMatch=url.pathname.match(/^\/api\/center\/admin\/staff-teams\/(\d+)$/);
      if (staffTeamMatch && (method==='PATCH' || method==='DELETE')) {
        if(!await isFeatureFlagEnabled(env,'staff_team_management'))return error('Tính năng quản lý nhóm nhân viên đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'staff.manage',true)) return error('Bạn không có quyền quản lý nhóm nhân viên.',403);
        const teamId=Number(staffTeamMatch[1]);
        const current=await env.DB.prepare('SELECT * FROM pi_auth_staff_teams WHERE id=?').bind(teamId).first();
        if (!current) return error('Không tìm thấy nhóm nhân viên.',404);
        if (method==='DELETE') {
          await env.DB.prepare("DELETE FROM pi_auth_permission_grants WHERE scope_type='team' AND scope_id=?").bind(String(teamId)).run();
          await env.DB.prepare('DELETE FROM pi_auth_staff_teams WHERE id=?').bind(teamId).run();
          await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json)
            VALUES(?,?,'staff_team.delete','staff_team',?,'success',?)`).bind(actor.uid,actor.role,String(teamId),JSON.stringify(current)).run();
          return json({success:true,message:'Đã xóa nhóm nhân viên.'});
        }
        const body=await readJson(request);
        const name=body.team_name===undefined?current.team_name:clean(body.team_name,120);
        const active=body.is_active===undefined?Number(current.is_active):(body.is_active?1:0);
        if (!name || ![0,1].includes(active)) return error('Tên nhóm hoặc trạng thái không hợp lệ.',400);
        await env.DB.prepare('UPDATE pi_auth_staff_teams SET team_name=?,is_active=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(name,active,teamId).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
          VALUES(?,?,'staff_team.update','staff_team',?,'success',?,?)`).bind(actor.uid,actor.role,String(teamId),JSON.stringify(current),JSON.stringify({team_name:name,is_active:active})).run();
        return json({success:true,team:{id:teamId,team_name:name,is_active:active}});
      }
      const staffTeamMembersMatch=url.pathname.match(/^\/api\/center\/admin\/staff-teams\/(\d+)\/members$/);
      if (staffTeamMembersMatch && (method==='GET' || method==='POST' || method==='DELETE')) {
        if(!await isFeatureFlagEnabled(env,'staff_team_management'))return error('Tính năng quản lý nhóm nhân viên đang tắt.',404);
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const permission=method==='GET'?'staff.view':'staff.manage';
        if (!await centerAdminAllowed(actor,permission,true)) return error('Bạn không có quyền quản lý thành viên nhóm.',403);
        const teamId=Number(staffTeamMembersMatch[1]);
        const team=await env.DB.prepare('SELECT id FROM pi_auth_staff_teams WHERE id=?').bind(teamId).first();
        if (!team) return error('Không tìm thấy nhóm nhân viên.',404);
        if (method==='GET') {
          const rows=await env.DB.prepare(`SELECT m.uid,m.username,m.status,t.created_at AS added_at
            FROM pi_auth_staff_team_members t JOIN pi_auth_members m ON m.uid=t.uid
            WHERE t.team_id=? ORDER BY m.username`).bind(teamId).all();
          return json({success:true,members:rows.results||[]});
        }
        const body=await readJson(request), uid=String(body.uid||'').trim();
        if (!uid || uid.length>200) return error('UID nhân viên không hợp lệ.',400);
        if (method==='POST') {
          const staff=await env.DB.prepare(`SELECT uid FROM pi_auth_members WHERE uid=? AND role='staff' AND status='active'`).bind(uid).first();
          if (!staff) return error('Chỉ thêm được tài khoản nhân viên đang hoạt động.',400);
          await env.DB.prepare('INSERT OR IGNORE INTO pi_auth_staff_team_members(team_id,uid,added_by_uid) VALUES(?,?,?)').bind(teamId,uid,actor.uid).run();
        } else {
          await env.DB.prepare('DELETE FROM pi_auth_staff_team_members WHERE team_id=? AND uid=?').bind(teamId,uid).run();
        }
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,after_json)
          VALUES(?,?,'staff_team.member_'||?,'staff',?,'team',?,'success',?)`).bind(actor.uid,actor.role,method==='POST'?'add':'remove',uid,String(teamId),JSON.stringify({uid})).run();
        return json({success:true,message:method==='POST'?'Đã thêm nhân viên vào nhóm.':'Đã xóa nhân viên khỏi nhóm.'});
      }
      if (url.pathname === '/api/center/admin/members' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'members.view',true)) return error('Bạn không có quyền xem danh sách thành viên.',403);
        const rows=await env.DB.prepare(`SELECT uid,username,role,status,plan_code,created_at,updated_at,last_login_at
          FROM pi_auth_members ORDER BY created_at DESC LIMIT 500`).all();
        return json({success:true,members:rows.results||[]});
      }
      const centerMemberMatch=url.pathname.match(/^\/api\/center\/admin\/members\/([^/]+)$/);
      if (centerMemberMatch && method === 'PATCH') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'members.manage',true)) return error('Bạn không có quyền quản lý thành viên.',403);
        const uid=decodeURIComponent(centerMemberMatch[1]), body=await readJson(request);
        const current=await env.DB.prepare('SELECT uid,username,role,status,plan_code FROM pi_auth_members WHERE uid=?').bind(uid).first();
        if (!current) return error('Không tìm thấy thành viên.',404);
        if (current.role==='owner' || uid===actor.uid) return error('Không thể thay đổi Owner hoặc tự thay đổi tài khoản qua API này.',403);
        const role=body.role===undefined?current.role:String(body.role), status=body.status===undefined?current.status:String(body.status),planCode=body.plan_code===undefined?String(current.plan_code||'FREE').toUpperCase():String(body.plan_code).trim().toUpperCase();
        if (!['member','staff','admin'].includes(role) || !['pending','active','suspended'].includes(status) || !/^[A-Z0-9_-]{2,24}$/.test(planCode)) return error('Vai trò, trạng thái hoặc mã gói không hợp lệ.',400);
        if (body.plan_code!==undefined) { if (current.role!=='member'||role!=='member') return error('Chỉ có thể gán gói dịch vụ cho tài khoản Member.',400); if (!await centerAdminAllowed(actor,'plans.manage',true)) return error('Bạn không có quyền thay đổi gói thành viên.',403); if (planCode!=='FREE') { const activePlan=await env.DB.prepare('SELECT 1 AS ok FROM plans WHERE plan_code=? AND is_active=1').bind(planCode).first(); if (!activePlan) return error('Gói được chọn không tồn tại hoặc chưa được kích hoạt.',400); } const targetPlan=await env.DB.prepare('SELECT wallet_limit,history_limit FROM plans WHERE plan_code=?').bind(planCode).first(); const walletLimit=Math.max(0,Number(targetPlan?.wallet_limit??1)); const assignedCount=await getMemberWalletAssignmentCount(env,uid); if(assignedCount>walletLimit)return json({success:false,error:'Không thể đổi gói: thành viên đang có '+assignedCount+' Wallet, vượt giới hạn '+walletLimit+' của gói '+planCode+'. Hãy gỡ bớt quyền truy cập Wallet trước.',plan_limits:{plan_code:planCode,wallet_limit:walletLimit,history_limit:Number(targetPlan?.history_limit??400),assigned_wallet_count:assignedCount}},409); }
        if (actor.role!=='owner' && (current.role==='admin' || role==='admin')) { await centerOwnerAllowed(actor,'members.admin_role'); return error('Chỉ Owner được thay đổi vai trò Admin.',403); }
        await env.DB.prepare('UPDATE pi_auth_members SET role=?,status=?,plan_code=?,updated_at=CURRENT_TIMESTAMP WHERE uid=?').bind(role,status,planCode,uid).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
          VALUES(?,?,'member.update','member',?,'success',?,?)`).bind(actor.uid,actor.role,uid,JSON.stringify(current),JSON.stringify({role,status,plan_code:planCode})).run();
        if(role!==current.role||status!==current.status){
          const details=[];
          if(role!==current.role)details.push('Vai trò đã thay đổi thành '+role+'.');
          if(status!==current.status)details.push('Trạng thái tài khoản đã thay đổi thành '+status+'.');
          await createSecurityAlert(env,uid,{
            sourceKey:'security.member.update:'+uid+':'+Date.now()+':'+crypto.randomUUID(),
            title:'Thông tin tài khoản đã thay đổi',
            body:details.join(' '),
            severity:status==='suspended'?'critical':'warning',
            data:{event:'member.update',role,status}
          });
        }
        return json({success:true,member:{uid,role,status,plan_code:planCode}});
      }
      if (url.pathname === '/api/center/admin/staff-directory' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'staff.view',true)) return error('Bạn không có quyền xem danh sách nhân viên.',403);
        const rows=await env.DB.prepare(`SELECT uid,username,status FROM pi_auth_members WHERE role='staff' ORDER BY username LIMIT 500`).all();
        return json({success:true,staff:rows.results||[]});
      }
      if (url.pathname === '/api/center/admin/staff-assignments' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'staff.view',true)) return error('Bạn không có quyền xem phân công nhân viên.',403);
        const rows=await env.DB.prepare(`SELECT a.staff_uid,a.member_uid,a.created_at,a.expires_at,
          st.username AS staff_username,mb.username AS member_username FROM pi_auth_staff_member_assignments a
          JOIN pi_auth_members st ON st.uid=a.staff_uid JOIN pi_auth_members mb ON mb.uid=a.member_uid
          ORDER BY a.created_at DESC LIMIT 1000`).all();
        return json({success:true,assignments:rows.results||[]});
      }
      if (url.pathname === '/api/center/admin/staff-assignments' && method === 'POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'staff.manage',true)) return error('Bạn không có quyền phân công nhân viên.',403);
        const body=await readJson(request), staffUid=String(body.staff_uid||''), memberUid=String(body.member_uid||'');
        if (!staffUid || !memberUid || staffUid===memberUid) return error('Thông tin phân công không hợp lệ.',400);
        const [staff,member]=await Promise.all([
          env.DB.prepare("SELECT uid,role FROM pi_auth_members WHERE uid=? AND status='active'").bind(staffUid).first(),
          env.DB.prepare("SELECT uid,role FROM pi_auth_members WHERE uid=? AND status='active'").bind(memberUid).first()
        ]);
        if (!staff || staff.role!=='staff' || !member || member.role!=='member') return error('Nhân viên hoặc thành viên chưa hợp lệ/đang hoạt động.',400);
        let expiresAt=null;
        if (body.expires_at) {
          const expiry=new Date(body.expires_at);
          if (!Number.isFinite(expiry.getTime()) || expiry.getTime()<=Date.now()) return error('Thời điểm hết hạn phải là thời gian hợp lệ trong tương lai.',400);
          expiresAt=expiry.toISOString();
        }
        await env.DB.prepare('INSERT OR REPLACE INTO pi_auth_staff_member_assignments(staff_uid,member_uid,assigned_by_uid,expires_at) VALUES(?,?,?,?)').bind(staffUid,memberUid,actor.uid,expiresAt).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
          VALUES(?,?,'staff.assign_member','member',?,'success',?)`).bind(actor.uid,actor.role,memberUid,JSON.stringify({staff_uid:staffUid,expires_at:expiresAt})).run();
        return json({success:true,message:'Đã phân công thành viên cho nhân viên.',expires_at:expiresAt},201);
      }
      const staffAssignmentDeleteMatch=url.pathname.match(/^\/api\/center\/admin\/staff-assignments\/([^/]+)\/([^/]+)$/);
      if (staffAssignmentDeleteMatch && method==='DELETE') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'staff.manage',true)) return error('Bạn không có quyền gỡ phân công nhân viên.',403);
        const staffUid=decodeURIComponent(staffAssignmentDeleteMatch[1]),memberUid=decodeURIComponent(staffAssignmentDeleteMatch[2]);
        const assignment=await env.DB.prepare('SELECT staff_uid,member_uid,expires_at FROM pi_auth_staff_member_assignments WHERE staff_uid=? AND member_uid=?').bind(staffUid,memberUid).first();
        if (!assignment) return error('Không tìm thấy phân công.',404);
        await env.DB.prepare('DELETE FROM pi_auth_staff_member_assignments WHERE staff_uid=? AND member_uid=?').bind(staffUid,memberUid).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json)
          VALUES(?,?,'staff.unassign_member','member',?,'success',?)`).bind(actor.uid,actor.role,memberUid,JSON.stringify({staff_uid:staffUid,expires_at:assignment.expires_at})).run();
        return json({success:true,message:'Đã gỡ phân công.'});
      }
      if (url.pathname === '/api/center/admin/permission-grants' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerOwnerAllowed(actor,'permission_grants.view')) return error('Chỉ Owner được xem danh sách quyền quản trị.',403);
        const [grants,permissions]=await Promise.all([
          env.DB.prepare("SELECT g.id,g.uid,m.username,m.role,g.permission_code,p.description,g.effect,g.scope_type,g.scope_id,g.reason,g.created_at,g.expires_at FROM pi_auth_permission_grants g JOIN pi_auth_members m ON m.uid=g.uid LEFT JOIN pi_auth_permissions p ON p.permission_code=g.permission_code ORDER BY g.created_at DESC,g.id DESC LIMIT 500").all(),
          env.DB.prepare('SELECT permission_code,resource,action,description FROM pi_auth_permissions ORDER BY resource,action').all()
        ]);
        return json({success:true,grants:grants.results||[],permissions:permissions.results||[]});
      }
      const permissionGrantDeleteMatch=url.pathname.match(/^\/api\/center\/admin\/permission-grants\/(\d+)$/);
      if (permissionGrantDeleteMatch && method==='DELETE') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerOwnerAllowed(actor,'permission_grants.revoke')) return error('Chỉ Owner được thu hồi quyền quản trị.',403);
        const grantId=Number(permissionGrantDeleteMatch[1]);
        const grant=await env.DB.prepare('SELECT id,uid,permission_code,effect,scope_type,scope_id FROM pi_auth_permission_grants WHERE id=?').bind(grantId).first();
        if (!grant) return error('Không tìm thấy quyền cần thu hồi.',404);
        await env.DB.prepare('DELETE FROM pi_auth_permission_grants WHERE id=?').bind(grantId).run();
        await env.DB.prepare("INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,before_json) VALUES(?,'owner','permission.revoke','member',?,?,?,'success',?)")
          .bind(actor.uid,grant.uid,grant.scope_type,grant.scope_id,JSON.stringify({permission:grant.permission_code,effect:grant.effect,grant_id:grantId})).run();
        return json({success:true,message:'Đã thu hồi quyền.',grant_id:grantId});
      }
      if (url.pathname === '/api/center/admin/permission-grants' && method === 'POST') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerOwnerAllowed(actor,'permission_grants.manage')) return error('Chỉ Owner được cấp hoặc thu hồi quyền quản trị.',403);
        const body=await readJson(request), uid=String(body.uid||''), permission=String(body.permission_code||'');
        const effect=String(body.effect||'allow'), scopeType=String(body.scope_type||'global'), scopeId=String(body.scope_id||'*');
        if (!uid || uid===actor.uid || !['allow','deny'].includes(effect) || !['global','team','member','wallet','ticket'].includes(scopeType)) return error('Thông tin cấp quyền không hợp lệ hoặc phạm vi chưa được hỗ trợ trong Beta.',400);
        const [target,perm]=await Promise.all([
          env.DB.prepare('SELECT uid,role FROM pi_auth_members WHERE uid=?').bind(uid).first(),
          env.DB.prepare('SELECT permission_code FROM pi_auth_permissions WHERE permission_code=?').bind(permission).first()
        ]);
        if (!target || target.role==='owner' || !perm || !scopeId || scopeId.length>200) return error('Tài khoản, mã quyền hoặc phạm vi không hợp lệ.',400);
        if (!['system','members','staff','wallets','notifications','audit','reports','tickets'].includes(permission.split('.')[0])) return error('Nhóm quyền này chưa được triển khai trong Wallet Beta.',400);
        if (scopeType==='global' && scopeId!=='*') return error('Quyền toàn cục phải dùng scope_id là *.',400);
        if (target.role==='admin' && permission.startsWith('tickets.') && scopeType!=='global') return error('Quyền Ticket cho Admin phải được cấp ở phạm vi toàn cục.',400);
        if (scopeType==='team') {
          if (target.role!=='staff' || !/^\d+$/.test(scopeId)) return error('Quyền theo nhóm chỉ được cấp cho nhân viên và phải dùng ID nhóm hợp lệ.',400);
          const teamScope=await env.DB.prepare('SELECT id FROM pi_auth_staff_teams WHERE id=?').bind(Number(scopeId)).first();
          if (!teamScope) return error('Không tìm thấy nhóm được cấp quyền.',404);
        } else if (scopeType==='member') {
          const memberScope=await env.DB.prepare("SELECT uid FROM pi_auth_members WHERE uid=? AND role='member'").bind(scopeId).first();
          if (!memberScope) return error('Phạm vi Member không hợp lệ.',404);
        } else if (scopeType==='wallet') {
          if (!/^\d+$/.test(scopeId)) return error('Phạm vi Wallet phải là ID số.',400);
          const walletScope=await env.DB.prepare('SELECT id FROM wallets WHERE id=?').bind(Number(scopeId)).first();
          if (!walletScope) return error('Không tìm thấy Wallet trong phạm vi cấp quyền.',404);
        } else if (scopeType==='ticket') {
          if (target.role!=='staff' || !permission.startsWith('tickets.') || !/^\d+$/.test(scopeId))
            return error('Quyền theo Ticket chỉ được cấp cho Staff với mã quyền tickets.* và ID phiếu hợp lệ.',400);
          const ticketScope=await env.DB.prepare('SELECT id FROM pi_support_tickets WHERE id=?').bind(Number(scopeId)).first();
          if (!ticketScope) return error('Không tìm thấy Ticket trong phạm vi cấp quyền.',404);
        }
        let expiresAt=null;
        if (body.expires_at) {
          const expiry=new Date(body.expires_at);
          if (!Number.isFinite(expiry.getTime()) || expiry.getTime()<=Date.now()) return error('Thời điểm hết hạn phải là thời gian hợp lệ trong tương lai.',400);
          expiresAt=expiry.toISOString();
        }
        const duplicate=await env.DB.prepare("SELECT id FROM pi_auth_permission_grants WHERE uid=? AND permission_code=? AND effect=? AND scope_type=? AND scope_id=? AND (expires_at IS NULL OR expires_at>CURRENT_TIMESTAMP) LIMIT 1")
          .bind(uid,permission,effect,scopeType,scopeId).first();
        if (duplicate) return error('Quyền cùng phạm vi và hiệu lực đã tồn tại.',409);
        const result=await env.DB.prepare(`INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,granted_by_uid,reason,expires_at)
          VALUES(?,?,?,?,?,?,?,?)`).bind(uid,permission,effect,scopeType,scopeId,actor.uid,clean(body.reason,500),expiresAt).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,after_json)
          VALUES(?,'owner','permission.grant','member',?,?,?,'success',?)`).bind(actor.uid,uid,scopeType,scopeId,JSON.stringify({permission,effect})).run();
        return json({success:true,grant_id:result.meta.last_row_id},201);
      }
      if (url.pathname === '/api/center/admin/audit' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (!await centerAdminAllowed(actor,'audit.view',true)) return error('Bạn không có quyền xem nhật ký kiểm toán.',403);
        const params=url.searchParams,filters=[],values=[];
        /** @type {Array<[string,string,number]>} */
        const exactFilters=[
          ['actor_uid','actor_uid',200],['actor_role','actor_role',32],['action','action',120],
          ['target_type','target_type',80],['target_id','target_id',200],
          ['scope_type','scope_type',32],['scope_id','scope_id',200],['outcome','outcome',16]
        ];
        for(const [key,column,max] of exactFilters){
          const raw=params.get(key);
          if(raw===null||raw.trim()==='')continue;
          const value=raw.trim();
          if(value.length>max)return error('Bộ lọc '+key+' vượt quá độ dài cho phép.',400);
          if(key==='outcome'&&!['success','denied','failed'].includes(value))return error('Outcome không hợp lệ.',400);
          filters.push(column+'=?');values.push(value);
        }
        const q=String(params.get('q')||'').trim();
        if(q){
          if(q.length>120)return error('Từ khóa tìm kiếm tối đa 120 ký tự.',400);
          filters.push("(actor_uid LIKE ? OR actor_role LIKE ? OR action LIKE ? OR target_type LIKE ? OR target_id LIKE ? OR scope_type LIKE ? OR scope_id LIKE ? OR reason LIKE ?)");
          const term='%'+q+'%';values.push(term,term,term,term,term,term,term,term);
        }
        const from=params.get('from'),to=params.get('to');
        const validDate=value=>{
          if(!/^\d{4}-\d{2}-\d{2}$/.test(String(value||'')))return false;
          const date=new Date(String(value)+'T00:00:00.000Z');
          return Number.isFinite(date.getTime())&&date.toISOString().slice(0,10)===value;
        };
        if(from&&!validDate(from))return error('Ngày bắt đầu phải theo định dạng YYYY-MM-DD.',400);
        if(to&&!validDate(to))return error('Ngày kết thúc phải theo định dạng YYYY-MM-DD.',400);
        if(from&&to&&from>to)return error('Khoảng ngày kiểm toán không hợp lệ.',400);
        if(from){filters.push('created_at>=?');values.push(from+' 00:00:00')}
        if(to){
          // The maximum supported ISO date has no representable next calendar day in Date#toISOString.
          // Use an exclusive lexical boundary after every conventional timestamp on that date.
          const nextDay=to==='9999-12-31'
            ? '9999-12-31 24:00:00'
            : new Date(Date.parse(to+'T00:00:00.000Z')+86400000).toISOString().slice(0,19).replace('T',' ');
          filters.push('created_at<?');values.push(nextDay);
        }
        const rawBefore=params.get('before_id');
        let beforeId=null;
        if(rawBefore!==null){
          beforeId=Number(rawBefore);
          if(!Number.isSafeInteger(beforeId)||beforeId<1)return error('before_id không hợp lệ.',400);
          filters.push('id<?');values.push(beforeId);
        }
        const rawLimit=params.get('limit');
        const limit=rawLimit===null?50:Number(rawLimit);
        if(!Number.isSafeInteger(limit)||limit<1||limit>200)return error('limit phải từ 1 đến 200.',400);
        const where=filters.length?' WHERE '+filters.join(' AND '):'';
        const rows=await env.DB.prepare('SELECT id,actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,outcome,reason,request_id,before_json,after_json,created_at FROM pi_auth_audit_log'+where+' ORDER BY id DESC LIMIT ?')
          .bind(...values,limit+1).all();
        const all=rows.results||[],hasMore=all.length>limit,logs=hasMore?all.slice(0,limit):all;
        return json({success:true,logs,has_more:hasMore,next_before_id:hasMore?Number(logs[logs.length-1].id):null});
      }
            // Owner transfer is a two-party Pi-authenticated workflow. The old Owner becomes Admin.
            // Pi-authenticated package catalog and non-secret system configuration.
      if (url.pathname === '/api/center/plans' && method === 'GET') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const rows=await env.DB.prepare(`SELECT id,plan_code,plan_name,description,price_amount,price_currency,
          billing_period,wallet_limit,history_limit,features_json
          FROM plans WHERE is_active=1 AND is_public=1 ORDER BY sort_order,id`).all();
        return json({success:true,plans:rows.results||[],purchase_enabled:false});
      }

      const planAdminMatch=url.pathname.match(/^\/api\/center\/admin\/plans(?:\/(\d+))?$/);
      if (planAdminMatch) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const planId=planAdminMatch[1]?Number(planAdminMatch[1]):null;
        if (!planId && method==='GET') {
          if (!await centerAdminAllowed(actor,'plans.view',true)) return error('Bạn không có quyền xem gói dịch vụ.',403);
          const rows=await env.DB.prepare(`SELECT id,plan_code,plan_name,description,price_amount,price_currency,
            billing_period,wallet_limit,history_limit,features_json,is_active,is_public,sort_order,updated_at
            FROM plans ORDER BY sort_order,id`).all();
          return json({success:true,plans:rows.results||[],can_manage:await centerAdminAllowed(actor,'plans.manage')});
        }
        if (!planId && method==='POST') {
          if (!await centerAdminAllowed(actor,'plans.manage',true)) return error('Bạn không có quyền quản lý gói dịch vụ.',403);
          const b=await readJson(request),code=clean(b.plan_code,24).toUpperCase(),name=clean(b.plan_name,80);
          const price=String(b.price_amount??'0').trim(),currency=clean(b.price_currency||'PI',8).toUpperCase();
          const period=b.billing_period||'monthly',walletLimit=Number(b.wallet_limit??1),historyLimit=Number(b.history_limit??400);
          const sortOrder=Number(b.sort_order??0),features=b.features??{};
          if (!/^[A-Z0-9_-]{2,24}$/.test(code)||!name) return error('Mã gói hoặc tên gói không hợp lệ.',400);
          if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,8})?$/.test(price)||!['PI','POINTS'].includes(currency)) return error('Giá phải là số hợp lệ theo PI hoặc POINTS.',400);
          if (!['monthly','yearly','lifetime'].includes(period)) return error('Chu kỳ gói không hợp lệ.',400);
          if (!Number.isSafeInteger(walletLimit)||walletLimit<0||walletLimit>10000||
              !Number.isSafeInteger(historyLimit)||historyLimit<1||historyLimit>1000000||
              !Number.isSafeInteger(sortOrder)||sortOrder<0||sortOrder>100000) return error('Giới hạn hoặc thứ tự gói không hợp lệ.',400);
          if (!features||typeof features!=='object'||Array.isArray(features)||JSON.stringify(features).length>8000) return error('Quyền lợi gói phải là object JSON hợp lệ và tối đa 8 KB.',400);
          const overLimitMembers=await getPlanWalletOverLimitMembers(env,code,walletLimit);
          if(overLimitMembers.length)return json({success:false,error:'Không thể tạo gói với giới hạn Wallet thấp hơn số Wallet đang gán cho Member thuộc mã gói này.',over_limit_members:overLimitMembers},409);
          const after={plan_code:code,plan_name:name,price_amount:price,price_currency:currency,billing_period:period,wallet_limit:walletLimit,node_limit:0,history_limit:historyLimit,is_active:b.is_active===true,is_public:b.is_public===true,sort_order:sortOrder};
          try {
            const created=await env.DB.batch([
              env.DB.prepare(`INSERT INTO plans(plan_code,plan_name,description,price_amount,price_currency,billing_period,wallet_limit,node_limit,history_limit,features_json,is_active,is_public,sort_order,updated_at)
                VALUES(?,?,?,?,?,?,?,0,?,?,?,?,?,CURRENT_TIMESTAMP)`)
                .bind(code,name,clean(b.description,500),price,currency,period,walletLimit,historyLimit,JSON.stringify(features),after.is_active?1:0,after.is_public?1:0,sortOrder),
              env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
                SELECT ?,?,'plan.create','plan',CAST(last_insert_rowid() AS TEXT),'success',? WHERE (SELECT changes())=1`)
                .bind(actor.uid,actor.role,JSON.stringify(after))
            ]);
            const id=Number(created[0]?.meta?.last_row_id||0);
            return json({success:true,plan_id:id,message:'Đã tạo gói dịch vụ ở trạng thái cấu hình.'},201);
          } catch(e) {
            if (/unique/i.test(String(e.message))) return error('Mã gói đã tồn tại.',409);
            throw e;
          }
        }
        if (planId && method==='PATCH') {
          if (!await centerAdminAllowed(actor,'plans.manage',true)) return error('Bạn không có quyền quản lý gói dịch vụ.',403);
          const old=await env.DB.prepare('SELECT * FROM plans WHERE id=?').bind(planId).first();
          if (!old) return error('Không tìm thấy gói dịch vụ.',404);
          const b=await readJson(request),name=clean(b.plan_name??old.plan_name,80);
          const price=String(b.price_amount??old.price_amount).trim(),currency=clean(b.price_currency??old.price_currency,8).toUpperCase();
          const period=b.billing_period??old.billing_period;
          const walletLimit=b.wallet_limit===undefined?Number(old.wallet_limit):Number(b.wallet_limit);
          const historyLimit=b.history_limit===undefined?Number(old.history_limit):Number(b.history_limit);
          const sortOrder=b.sort_order===undefined?Number(old.sort_order):Number(b.sort_order);
          const featuresJson=b.features===undefined?String(old.features_json||'{}'):JSON.stringify(b.features);
          if (!name) return error('Tên gói không được để trống.',400);
          if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,8})?$/.test(price)||!['PI','POINTS'].includes(currency)) return error('Giá phải là số hợp lệ theo PI hoặc POINTS.',400);
          if (!['monthly','yearly','lifetime'].includes(period)) return error('Chu kỳ gói không hợp lệ.',400);
          if (!Number.isSafeInteger(walletLimit)||walletLimit<0||walletLimit>10000||
              !Number.isSafeInteger(historyLimit)||historyLimit<1||historyLimit>1000000||
              !Number.isSafeInteger(sortOrder)||sortOrder<0||sortOrder>100000) return error('Giới hạn hoặc thứ tự gói không hợp lệ.',400);
          if (b.features!==undefined&&(!b.features||typeof b.features!=='object'||Array.isArray(b.features)||featuresJson.length>8000)) return error('Quyền lợi gói phải là object JSON hợp lệ và tối đa 8 KB.',400);
          const overLimitMembers=walletLimit<Number(old.wallet_limit)?await getPlanWalletOverLimitMembers(env,old.plan_code,walletLimit):[];
          if(overLimitMembers.length)return json({success:false,error:'Không thể giảm wallet_limit thấp hơn số Wallet đang gán cho Member của gói này. Hãy gỡ bớt quyền truy cập Wallet trước.',over_limit_members:overLimitMembers},409);
          const isActive=b.is_active===undefined?Number(old.is_active):b.is_active===true?1:0;
          const isPublic=b.is_public===undefined?Number(old.is_public):b.is_public===true?1:0;
          const after={plan_code:old.plan_code,plan_name:name,price_amount:price,price_currency:currency,billing_period:period,wallet_limit:walletLimit,node_limit:Number(old.node_limit||0),history_limit:historyLimit,is_active:isActive===1,is_public:isPublic===1,sort_order:sortOrder};
          const updated=await env.DB.batch([
            env.DB.prepare(`UPDATE plans SET plan_name=?,description=?,price_amount=?,price_currency=?,billing_period=?,wallet_limit=?,history_limit=?,features_json=?,is_active=?,is_public=?,sort_order=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`)
              .bind(name,clean(b.description??old.description,500),price,currency,period,walletLimit,historyLimit,featuresJson,isActive,isPublic,sortOrder,planId),
            env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
              SELECT ?,?,'plan.update','plan',?,'success',?,? WHERE (SELECT changes())=1`)
              .bind(actor.uid,actor.role,String(planId),JSON.stringify(old),JSON.stringify(after))
          ]);
          if (Number(updated[0]?.meta?.changes||0)!==1) return error('Gói dịch vụ vừa thay đổi hoặc không còn tồn tại.',409);
          return json({success:true,message:'Đã cập nhật cấu hình gói dịch vụ.'});
        }
        return error('Phương thức không được hỗ trợ cho gói dịch vụ.',405);
      }

      if (url.pathname === '/api/center/admin/settings') {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        if (method==='GET') {
          if (!await centerAdminAllowed(actor,'system.view',true)) return error('Bạn không có quyền xem cấu hình hệ thống.',403);
          const [rows,cooldowns]=await Promise.all([
            env.DB.prepare('SELECT setting_key,setting_value,updated_at FROM app_settings ORDER BY setting_key').all(),
            env.DB.prepare('SELECT plan_code,cooldown_seconds,updated_at FROM wallet_sync_plan_settings ORDER BY CASE plan_code WHEN \'FREE\' THEN 1 WHEN \'BASIC\' THEN 2 WHEN \'PREMIUM\' THEN 3 ELSE 4 END,plan_code').all()
          ]);
          return json({success:true,settings:rows.results||[],wallet_sync_plan_settings:cooldowns.results||[],can_manage:await centerAdminAllowed(actor,'system.configure')});
        }
        if (method==='PATCH') {
          if (!await centerAdminAllowed(actor,'system.configure',true)) return error('Bạn không có quyền thay đổi cấu hình hệ thống.',403);
          const b=await readJson(request),entries=Object.entries(b.settings||{});
          if (!entries.length||entries.length>50) return error('Cần từ 1 đến 50 khóa cấu hình trong mỗi lần cập nhật.',400);
          const rules={
            app_name:v=>typeof v==='string'&&v.trim().length>0&&v.trim().length<=100,
            maintenance_mode:v=>typeof v==='boolean',
            default_history_limit:v=>Number.isSafeInteger(v)&&v>=1&&v<=MAX_LIMIT,
            wallet_sync_global_interval_minutes:v=>Number.isSafeInteger(v)&&v>=1&&v<=1440,
            wallet_sync_auto_enabled:v=>typeof v==='boolean',
            telegram_enabled:v=>typeof v==='boolean',
            push_enabled:v=>typeof v==='boolean',
            notification_batch_minutes_default:v=>Number.isSafeInteger(v)&&v>=1&&v<=60,
            support_url:v=>typeof v==='string'&&v.length<=500&&(!v||/^https:\/\/[^\s]+$/i.test(v)),
            feature_flag_support_tickets:v=>typeof v==='boolean',
            feature_flag_wallet_reports:v=>typeof v==='boolean',
            feature_flag_staff_team_management:v=>typeof v==='boolean',
            feature_flag_scheduled_wallet_sync:v=>typeof v==='boolean',
            feature_flag_telegram_delivery:v=>typeof v==='boolean',
            feature_flag_web_push_delivery:v=>typeof v==='boolean'
          };
          for (const [key,value] of entries) { const cooldownMatch=key.match(/^wallet_sync_cooldown_([A-Z0-9_-]{2,24})_seconds$/i); const valid=cooldownMatch?(Number.isSafeInteger(value)&&value>=1&&value<=86400):(!!rules[key]&&rules[key](value)); if(!valid) return error('Giá trị cấu hình không hợp lệ hoặc khóa không được phép: '+key,400); }
          const keys=entries.map(([key])=>key),placeholders=keys.map(()=>'?').join(',');
          const previous=await env.DB.prepare('SELECT setting_key,setting_value FROM app_settings WHERE setting_key IN ('+placeholders+')').bind(...keys).all();
          const before=Object.fromEntries((previous.results||[]).map(x=>[x.setting_key,x.setting_value]));
          const cooldownCodes=entries.map(([key])=>key.match(/^wallet_sync_cooldown_([a-z0-9_-]{2,24})_seconds$/i)?.[1].toUpperCase()).filter(Boolean);
          if(cooldownCodes.length){const marks=cooldownCodes.map(()=>'?').join(',');const prior=await env.DB.prepare('SELECT plan_code,cooldown_seconds FROM wallet_sync_plan_settings WHERE plan_code IN ('+marks+')').bind(...cooldownCodes).all();for(const row of prior.results||[])before['wallet_sync_cooldown_'+row.plan_code.toLowerCase()+'_seconds']=String(row.cooldown_seconds)}
          const after=Object.fromEntries(entries.map(([key,value])=>[key,String(value)]));
          const statements=entries.map(([key,value])=>{
            const cooldownMatch=key.match(/^wallet_sync_cooldown_([a-z0-9_-]{2,24})_seconds$/i);
            if(cooldownMatch){
              const planCode=cooldownMatch[1].toUpperCase();
              return env.DB.prepare(`INSERT INTO wallet_sync_plan_settings(plan_code,cooldown_seconds,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
                ON CONFLICT(plan_code) DO UPDATE SET cooldown_seconds=excluded.cooldown_seconds,updated_at=CURRENT_TIMESTAMP`).bind(planCode,value);
            }
            return env.DB.prepare(`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
              ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP`).bind(key,String(value));
          });
          statements.push(env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
            VALUES(?,?,'settings.update','system_settings','global','success',?,?)`).bind(actor.uid,actor.role,JSON.stringify(before),JSON.stringify(after)));
          await env.DB.batch(statements);
          return json({success:true,message:'Đã lưu cấu hình hệ thống và ghi nhật ký kiểm toán.'});
        }
        return error('Phương thức không được hỗ trợ cho cấu hình hệ thống.',405);
      }
      const ownerTransferMatch=url.pathname.match(/^\/api\/center\/admin\/owner-transfer(?:\/(\d+)\/(accept|reject|cancel))?$/);
      if (ownerTransferMatch) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const transferId=ownerTransferMatch[1]?Number(ownerTransferMatch[1]):null;
        const transferAction=ownerTransferMatch[2]||'';

        if (!transferId && method==='GET') {
          const rows=await env.DB.prepare(`SELECT r.id,r.current_owner_uid,old.username AS current_owner_username,
            r.target_uid,target.username AS target_username,
            CASE WHEN r.status='pending' AND r.expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now') THEN 'expired' ELSE r.status END AS status,
            r.created_at,r.expires_at,r.responded_at
            FROM pi_owner_transfer_requests r
            LEFT JOIN pi_auth_members old ON old.uid=r.current_owner_uid
            LEFT JOIN pi_auth_members target ON target.uid=r.target_uid
            WHERE r.current_owner_uid=? OR r.target_uid=?
            ORDER BY r.id DESC LIMIT 20`).bind(actor.uid,actor.uid).all();
          return json({success:true,requests:rows.results||[]});
        }

        if (!transferId && method==='POST') {
          if (!await centerOwnerAllowed(actor,'owner_transfer.create')) return error('Chỉ Owner hiện tại mới được khởi tạo chuyển nhượng.',403);
          const body=await readJson(request),targetUid=clean(body.target_uid,200);
          if (!targetUid || targetUid===actor.uid) return error('UID người nhận không hợp lệ.',400);
          const target=await env.DB.prepare("SELECT uid,username,role,status FROM pi_auth_members WHERE uid=?").bind(targetUid).first();
          if (!target || target.status!=='active' || target.role==='owner') return error('Người nhận phải có tài khoản Pi đang hoạt động và chưa là Owner.',400);

          const expired=await env.DB.prepare("SELECT id,current_owner_uid,target_uid FROM pi_owner_transfer_requests WHERE status='pending' AND expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')").all();
          for (const oldRequest of expired.results||[]) {
            await env.DB.batch([
              env.DB.prepare("UPDATE pi_owner_transfer_requests SET status='expired',responded_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(oldRequest.id),
              env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,reason,after_json)
                SELECT NULL,'system','owner.transfer.expire','owner_transfer',CAST(id AS TEXT),'success','Transfer request expired',?
                FROM pi_owner_transfer_requests WHERE id=? AND status='expired' AND (SELECT changes())=1`).bind(JSON.stringify(oldRequest),oldRequest.id)
            ]);
          }
          const pending=await env.DB.prepare("SELECT id FROM pi_owner_transfer_requests WHERE current_owner_uid=? AND status='pending' LIMIT 1").bind(actor.uid).first();
          if (pending) return error('Đang có một yêu cầu chuyển nhượng Owner chờ xử lý. Hãy chờ người nhận phản hồi hoặc hủy yêu cầu hiện tại.',409);
          const expiresAt=new Date(Date.now()+24*60*60*1000).toISOString();
          try {
            const created=await env.DB.prepare("INSERT INTO pi_owner_transfer_requests(current_owner_uid,target_uid,status,expires_at) VALUES(?,?,'pending',?)")
              .bind(actor.uid,targetUid,expiresAt).run();
            const id=Number(created.meta?.last_row_id||0);
            await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
              VALUES(?,'owner','owner.transfer.request','owner_transfer',?,'success',?)`)
              .bind(actor.uid,String(id),JSON.stringify({target_uid:targetUid,expires_at:expiresAt})).run();
            await createSecurityAlert(env,targetUid,{
              sourceKey:'security.owner-transfer.request:'+id+':'+targetUid,
              title:'Bạn nhận được yêu cầu chuyển nhượng Owner',
              body:'Một Owner đã gửi yêu cầu chuyển nhượng quyền sở hữu cho tài khoản của bạn. Hãy kiểm tra yêu cầu trong Pi Monitor.',
              severity:'warning',
              data:{event:'owner.transfer.request',request_id:id}
            });
            return json({success:true,message:'Đã gửi yêu cầu chuyển nhượng. Người nhận cần đăng nhập Pi và chấp thuận trong 24 giờ.',request:{id,target_uid:targetUid,target_username:target.username,status:'pending',expires_at:expiresAt}},201);
          } catch(e) {
            if (/unique/i.test(String(e.message))) return error('Đã có một yêu cầu chuyển nhượng Owner đang chờ xử lý.',409);
            throw e;
          }
        }

        if (transferId && method==='POST' && ['accept','reject','cancel'].includes(transferAction)) {
          const transfer=await env.DB.prepare('SELECT * FROM pi_owner_transfer_requests WHERE id=?').bind(transferId).first();
          if (!transfer) return error('Không tìm thấy yêu cầu chuyển nhượng.',404);
          if (transfer.status!=='pending') return error('Yêu cầu chuyển nhượng không còn ở trạng thái chờ xử lý.',409);

          if (transfer.expires_at<=new Date().toISOString()) {
            await env.DB.batch([
              env.DB.prepare("UPDATE pi_owner_transfer_requests SET status='expired',responded_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND expires_at<=strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(transferId),
              env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,reason,before_json)
                SELECT NULL,'system','owner.transfer.expire','owner_transfer',CAST(id AS TEXT),'success','Transfer request expired',?
                FROM pi_owner_transfer_requests WHERE id=? AND status='expired' AND (SELECT changes())=1`).bind(JSON.stringify({current_owner_uid:transfer.current_owner_uid,target_uid:transfer.target_uid}),transferId)
            ]);
            return error('Yêu cầu chuyển nhượng đã hết hạn.',410);
          }

          if (transferAction==='accept') {
            let body;
            try { body=await readJson(request); }
            catch { return error('Cần xác thực lại bằng Pi trước khi chấp thuận chuyển nhượng.',400); }
            const accessToken=String(body.access_token||'').trim();
            if (!accessToken || accessToken.length>4096) return error('Cần xác thực lại bằng Pi trước khi chấp thuận chuyển nhượng.',400);
            const verified=await verifyPiAccessToken(accessToken);
            if (!verified) return error('Không xác minh được phiên xác thực Pi mới. Vui lòng đăng nhập Pi lại.',401);
            if (verified.uid!==actor.uid || actor.uid!==transfer.target_uid)
              return error('Chỉ đúng tài khoản Pi được chỉ định mới có thể chấp thuận.',403);
            const owner=await env.DB.prepare("SELECT uid FROM pi_auth_members WHERE uid=? AND role='owner' AND status='active'").bind(transfer.current_owner_uid).first();
            const recipient=await env.DB.prepare("SELECT uid FROM pi_auth_members WHERE uid=? AND status='active' AND role IN ('member','staff','admin')").bind(actor.uid).first();
            if (!owner || !recipient) return error('Owner hiện tại hoặc người nhận không còn đủ điều kiện chuyển nhượng.',409);
            let result;
            try {
              result=await env.DB.batch([
                env.DB.prepare(`UPDATE pi_auth_members SET role='admin',updated_at=CURRENT_TIMESTAMP
                  WHERE uid=(SELECT current_owner_uid FROM pi_owner_transfer_requests
                    WHERE id=? AND target_uid=? AND status='pending'
                    AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now'))
                  AND role='owner' AND status='active'`).bind(transferId,actor.uid),
                env.DB.prepare(`UPDATE pi_auth_members SET role='owner',updated_at=CURRENT_TIMESTAMP
                  WHERE uid=? AND role IN ('member','staff','admin') AND status='active'
                    AND (SELECT changes())=1
                    AND EXISTS (SELECT 1 FROM pi_owner_transfer_requests
                      WHERE id=? AND target_uid=? AND status='pending'
                        AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
                        AND current_owner_uid IN (SELECT uid FROM pi_auth_members WHERE role='admin' AND status='active'))`).bind(actor.uid,transferId,actor.uid),
                env.DB.prepare(`UPDATE pi_owner_transfer_requests
                  SET status='accepted',accepted_by_uid=CASE WHEN (SELECT changes())=1 THEN ? ELSE NULL END,responded_at=CURRENT_TIMESTAMP
                  WHERE id=? AND target_uid=? AND status='pending'
                    AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')
                    AND current_owner_uid IN (SELECT uid FROM pi_auth_members WHERE role='admin' AND status='active')
                    AND EXISTS (SELECT 1 FROM pi_auth_members WHERE uid=? AND role='owner' AND status='active')`).bind(actor.uid,transferId,actor.uid,actor.uid),
                env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
                  SELECT ?,'owner','owner.transfer.accept','owner_transfer',CAST(id AS TEXT),'success',?,?
                  FROM pi_owner_transfer_requests WHERE id=? AND status='accepted' AND accepted_by_uid=?`)
                  .bind(actor.uid,JSON.stringify({current_owner_uid:transfer.current_owner_uid,target_uid:transfer.target_uid}),
                    JSON.stringify({new_owner_uid:actor.uid,previous_owner_role:'admin'}),transferId,actor.uid)
              ]);
            } catch(e) {
              if (/constraint|unique/i.test(String(e.message))) return error('Không thể hoàn tất chuyển nhượng an toàn. Không có thay đổi quyền sở hữu nào được lưu.',409);
              throw e;
            }
            if (Number(result[2]?.meta?.changes||0)!==1) return error('Yêu cầu đã được xử lý hoặc trạng thái Owner đã thay đổi. Hãy tải lại.',409);
            await Promise.all([
              createSecurityAlert(env,actor.uid,{
                sourceKey:'security.owner-transfer.accepted:'+transferId+':recipient',
                title:'Bạn đã trở thành Owner',
                body:'Yêu cầu chuyển nhượng đã hoàn tất. Tài khoản của bạn hiện có vai trò Owner.',
                severity:'success',
                data:{event:'owner.transfer.accepted',request_id:transferId}
              }),
              createSecurityAlert(env,transfer.current_owner_uid,{
                sourceKey:'security.owner-transfer.accepted:'+transferId+':previous-owner',
                title:'Quyền Owner đã được chuyển giao',
                body:'Yêu cầu chuyển nhượng đã hoàn tất. Vai trò tài khoản của bạn hiện là Admin.',
                severity:'warning',
                data:{event:'owner.transfer.accepted',request_id:transferId}
              })
            ]);
            return json({success:true,message:'Chuyển nhượng Owner thành công. Owner cũ đã chuyển thành Admin.',owner:{uid:actor.uid,role:'owner'},previous_owner:{uid:transfer.current_owner_uid,role:'admin'}});
          }

          if (transferAction==='reject') {
            if (actor.uid!==transfer.target_uid) return error('Chỉ người nhận được chỉ định mới có thể từ chối yêu cầu.',403);
          } else {
            const ownerRoleAllowed=await centerOwnerAllowed(actor,'owner_transfer.cancel');
            if (actor.uid!==transfer.current_owner_uid || !ownerRoleAllowed) return error('Chỉ Owner hiện tại mới có thể hủy yêu cầu.',403);
          }
          const nextStatus=transferAction==='reject'?'rejected':'cancelled';
          const auditAction=transferAction==='reject'?'owner.transfer.reject':'owner.transfer.cancel';
          const result=await env.DB.batch([
            env.DB.prepare("UPDATE pi_owner_transfer_requests SET status=?,responded_at=CURRENT_TIMESTAMP WHERE id=? AND status='pending' AND expires_at>strftime('%Y-%m-%dT%H:%M:%fZ','now')").bind(nextStatus,transferId),
            env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
              SELECT ?,?,?, 'owner_transfer',CAST(id AS TEXT),'success',?,?
              FROM pi_owner_transfer_requests WHERE id=? AND status=? AND (SELECT changes())=1`)
              .bind(actor.uid,actor.role,auditAction,JSON.stringify({status:'pending'}),JSON.stringify({status:nextStatus}),transferId,nextStatus)
          ]);
          if (Number(result[0]?.meta?.changes||0)!==1) return error('Yêu cầu đã hết hạn hoặc vừa được xử lý ở phiên khác.',409);
          return json({success:true,message:nextStatus==='rejected'?'Đã từ chối yêu cầu chuyển nhượng.':'Đã hủy yêu cầu chuyển nhượng.',status:nextStatus});
        }
      }
      // Explicit Member-to-Wallet linking. Wallet access is managed independently of wallet/history records.
      const centerMemberWalletMatch=url.pathname.match(/^\/api\/center\/admin\/members\/([^/]+)\/wallets$/);
      if (centerMemberWalletMatch && (method==='GET' || method==='PUT')) {
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật.',404);
        const actor=await readPiSession(request,env);
        if (!actor) return error('Phiên đăng nhập không hợp lệ.',401);
        const memberUid=decodeURIComponent(centerMemberWalletMatch[1]);
        const member=await env.DB.prepare("SELECT uid,username,role,status FROM pi_auth_members WHERE uid=?").bind(memberUid).first();
        if (!member || member.role!=='member') return error('Không tìm thấy tài khoản Member.',404);
        if (method==='GET') {
          if (!await centerAdminAllowed(actor,'members.view',true) || !await centerAdminAllowed(actor,'wallets.view',true))
            return error('Bạn không có quyền xem phân quyền Wallet của thành viên.',403);
          const [walletRows,accessRows]=await Promise.all([
            env.DB.prepare('SELECT w.id,w.wallet_name,w.address,w.history_mode,w.history_limit,w.enabled,a.available_pi,a.locked_pi FROM wallets w LEFT JOIN wallet_accounts a ON a.wallet_id=w.id ORDER BY w.wallet_name,w.id').all(),
            env.DB.prepare('SELECT wallet_id FROM pi_member_wallet_access WHERE uid=? ORDER BY wallet_id').bind(memberUid).all()
          ]);
          const canManage=await centerAdminAllowed(actor,'members.manage') && await centerAdminAllowed(actor,'wallets.manage');
          const planLimits=await getMemberPlanLimits(env,memberUid),assignedCount=(accessRows.results||[]).length;
          return json({success:true,member,plan_limits:planLimits,assigned_wallet_count:assignedCount,over_limit_count:Math.max(0,assignedCount-Number(planLimits?.wallet_limit||0)),wallets:walletRows.results||[],wallet_ids:(accessRows.results||[]).map(x=>Number(x.wallet_id)),can_manage:canManage});
        }
        if (!await centerAdminAllowed(actor,'members.manage',true) || !await centerAdminAllowed(actor,'wallets.manage',true))
          return error('Cần đồng thời quyền members.manage và wallets.manage để thay đổi quyền truy cập ví.',403);
        const body=await readJson(request);
        if (!Array.isArray(body.wallet_ids) || body.wallet_ids.length>500)
          return error('Danh sách wallet_ids phải là mảng và tối đa 500 ví.',400);
        const walletIds=[...new Set(body.wallet_ids.map(x=>Number(x)).filter(x=>Number.isSafeInteger(x)&&x>0))];
        if (walletIds.length!==body.wallet_ids.length) return error('Danh sách ID ví không hợp lệ hoặc bị trùng.',400);
        if (walletIds.length) {
          const placeholders=walletIds.map(()=>'?').join(',');
          const existing=await env.DB.prepare('SELECT id FROM wallets WHERE id IN ('+placeholders+')').bind(...walletIds).all();
          const found=new Set((existing.results||[]).map(x=>Number(x.id)));
          if (walletIds.some(id=>!found.has(id))) return error('Có ví không tồn tại trong hệ thống.',400);
        }
        const planLimits=await getMemberPlanLimits(env,memberUid);
        if(walletIds.length>Number(planLimits?.wallet_limit||0))return json({success:false,error:'Số Wallet vượt giới hạn của gói '+String(planLimits?.plan_code||'FREE')+'. Gói này cho phép tối đa '+Number(planLimits?.wallet_limit||0)+' Wallet.',plan_limits:planLimits,requested_wallet_count:walletIds.length},409);
        const currentLinks=await env.DB.prepare('SELECT wallet_id FROM pi_member_wallet_access WHERE uid=? ORDER BY wallet_id').bind(memberUid).all();
        const previousWalletIds=(currentLinks.results||[]).map(x=>Number(x.wallet_id));
        const statements=[
          env.DB.prepare('DELETE FROM pi_member_wallet_access WHERE uid=?').bind(memberUid),
          ...walletIds.map(id=>env.DB.prepare('INSERT OR IGNORE INTO pi_member_wallet_access(uid,wallet_id) VALUES(?,?)').bind(memberUid,id))
        ];
        await env.DB.batch(statements);
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
          VALUES(?,?,'member.wallet_access.update','member',?,'success',?,?)`)
          .bind(actor.uid,actor.role,memberUid,JSON.stringify({wallet_ids:previousWalletIds}),
            JSON.stringify({wallet_ids:walletIds})).run();
        return json({success:true,message:'Đã cập nhật quyền truy cập Wallet cho thành viên.',wallet_ids:walletIds,plan_limits:planLimits,assigned_wallet_count:walletIds.length});
      }
      const auth = await authorize(request, env); if (auth) return auth;
      // Beta foundation admin APIs. These remain ADMIN_KEY-only until Pi Auth + member authorization is enabled.
      if (url.pathname === '/api/admin/settings' && method === 'GET') {
        const r = await env.DB.prepare('SELECT setting_key,setting_value,updated_at FROM app_settings ORDER BY setting_key').all();
        return json({success:true,settings:r.results||[]});
      }
      if (url.pathname === '/api/admin/settings' && method === 'PATCH') {
        const b=await readJson(request), entries=Object.entries(b.settings||{});
        if(!entries.length) return error('Không có cài đặt nào để cập nhật.',400);
        if(entries.length>50) return error('Mỗi lần chỉ cập nhật tối đa 50 cài đặt.',400);
        const allowed=/^(app_name|maintenance_mode|default_history_limit|default_sync_interval|telegram_enabled|push_enabled|notification_digest_minutes|notification_batch_minutes_default|support_url)$/;
        const stmts=[];
        for(const [key,value] of entries){
          if(!allowed.test(key)) return error(`Không cho phép cập nhật khóa: ${key}`,400);
          const val=typeof value==='string'?value.slice(0,2000):JSON.stringify(value);
          stmts.push(env.DB.prepare(`INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP) ON CONFLICT(setting_key) DO UPDATE SET setting_value=excluded.setting_value,updated_at=CURRENT_TIMESTAMP`).bind(key,String(val)));
        }
        const keys=entries.map(([key])=>key),placeholders=keys.map(()=>'?').join(',');
        const after=Object.fromEntries(entries.map(([key,value])=>[key,typeof value==='string'?value.slice(0,2000):JSON.stringify(value)]));
        const audit=env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
          SELECT NULL,'legacy_admin_key','settings.update','system_settings','global','success',
            COALESCE((SELECT json_group_object(setting_key,setting_value) FROM app_settings WHERE setting_key IN (${placeholders})),'{}'),?`)
          .bind(...keys,JSON.stringify(after));
        await env.DB.batch([audit,...stmts]);
        return json({success:true,message:'Đã cập nhật cấu hình nền tảng.'});
      }
      if (url.pathname === '/api/admin/plans' && method === 'GET') {
        const r=await env.DB.prepare('SELECT * FROM plans ORDER BY sort_order,id').all();
        return json({success:true,plans:r.results||[]});
      }
      if (url.pathname === '/api/admin/plans' && method === 'POST') {
        const b=await readJson(request), code=clean(b.plan_code,24).toUpperCase(), name=clean(b.plan_name,80);
        if(!/^[A-Z0-9_-]{2,24}$/.test(code)||!name) return error('Mã gói hoặc tên gói không hợp lệ.',400);
        const walletLimit=Math.max(0,Math.min(10000,Math.floor(Number(b.wallet_limit??1))));
        const nodeLimit=Math.max(0,Math.min(10000,Math.floor(Number(b.node_limit??0))));
        const historyLimitValue=Math.max(1,Math.min(1000000,Math.floor(Number(b.history_limit??400))));
        const overLimitMembers=await getPlanWalletOverLimitMembers(env,code,walletLimit);
        if(overLimitMembers.length)return json({success:false,error:'Không thể tạo gói với giới hạn Wallet thấp hơn số Wallet đang gán cho Member thuộc mã gói này.',over_limit_members:overLimitMembers},409);
        try{
          const after={plan_code:code,plan_name:name,description:clean(b.description,500),price_amount:String(b.price_amount??'0'),price_currency:clean(b.price_currency||'PI',8).toUpperCase(),billing_period:['monthly','yearly','lifetime'].includes(b.billing_period)?b.billing_period:'monthly',wallet_limit:walletLimit,node_limit:nodeLimit,history_limit:historyLimitValue,features:b.features||{},is_active:b.is_active===false?0:1,is_public:b.is_public===false?0:1,sort_order:Math.floor(Number(b.sort_order||0))};
          const batch=await env.DB.batch([
            env.DB.prepare(`INSERT INTO plans(plan_code,plan_name,description,price_amount,price_currency,billing_period,wallet_limit,node_limit,history_limit,features_json,is_active,is_public,sort_order,updated_at)
              VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)`).bind(code,name,clean(b.description,500),String(b.price_amount??'0'),clean(b.price_currency||'PI',8).toUpperCase(),['monthly','yearly','lifetime'].includes(b.billing_period)?b.billing_period:'monthly',walletLimit,nodeLimit,historyLimitValue,JSON.stringify(b.features||{}),b.is_active===false?0:1,b.is_public===false?0:1,Math.floor(Number(b.sort_order||0))),
            env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
              SELECT NULL,'legacy_admin_key','plan.create','plan',CAST(id AS TEXT),'success',? FROM plans WHERE plan_code=?`).bind(JSON.stringify(after),code)
          ]);
          const planId=Number(batch[0]?.meta?.last_row_id||0);
          return json({success:true,plan_id:planId,message:'Đã tạo gói dịch vụ.'},201);
        }catch(e){if(/unique/i.test(String(e.message)))return error('Mã gói đã tồn tại.',409);throw e;}
      }
      const planMatch=url.pathname.match(/^\/api\/admin\/plans\/(\d+)$/);
      if(planMatch && method==='PATCH'){
        const id=Number(planMatch[1]), old=await env.DB.prepare('SELECT * FROM plans WHERE id=?').bind(id).first();
        if(!old)return error('Không tìm thấy gói dịch vụ.',404);
        const b=await readJson(request);
        const n={plan_name:clean(b.plan_name??old.plan_name,80),description:clean(b.description??old.description,500),price_amount:String(b.price_amount??old.price_amount),price_currency:clean(b.price_currency??old.price_currency,8).toUpperCase(),billing_period:['monthly','yearly','lifetime'].includes(b.billing_period)?b.billing_period:old.billing_period,wallet_limit:b.wallet_limit===undefined?old.wallet_limit:Math.max(0,Math.min(10000,Math.floor(Number(b.wallet_limit)))),node_limit:b.node_limit===undefined?old.node_limit:Math.max(0,Math.min(10000,Math.floor(Number(b.node_limit)))),history_limit:b.history_limit===undefined?old.history_limit:Math.max(1,Math.min(1000000,Math.floor(Number(b.history_limit)))),features_json:b.features===undefined?old.features_json:JSON.stringify(b.features),is_active:b.is_active===undefined?old.is_active:(b.is_active?1:0),is_public:b.is_public===undefined?old.is_public:(b.is_public?1:0),sort_order:b.sort_order===undefined?old.sort_order:Math.floor(Number(b.sort_order))};
        const overLimitMembers=Number(n.wallet_limit)<Number(old.wallet_limit)?await getPlanWalletOverLimitMembers(env,old.plan_code,Number(n.wallet_limit)):[];
        if(overLimitMembers.length)return json({success:false,error:'Không thể giảm wallet_limit thấp hơn số Wallet đang gán cho Member của gói này. Hãy gỡ bớt quyền truy cập Wallet trước.',over_limit_members:overLimitMembers},409);
        const beforeExpr=`json_object('plan_code',plan_code,'plan_name',plan_name,'description',description,'price_amount',price_amount,
          'price_currency',price_currency,'billing_period',billing_period,'wallet_limit',wallet_limit,'node_limit',node_limit,
          'history_limit',history_limit,'features_json',features_json,'is_active',is_active,'is_public',is_public,'sort_order',sort_order)`;
        const after={plan_code:old.plan_code,plan_name:n.plan_name,description:n.description,price_amount:n.price_amount,price_currency:n.price_currency,
          billing_period:n.billing_period,wallet_limit:n.wallet_limit,node_limit:n.node_limit,history_limit:n.history_limit,
          features_json:n.features_json,is_active:n.is_active,is_public:n.is_public,sort_order:n.sort_order};
        await env.DB.batch([
          env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
            SELECT NULL,'legacy_admin_key','plan.update','plan',CAST(id AS TEXT),'success',${beforeExpr},? FROM plans WHERE id=?`).bind(JSON.stringify(after),id),
          env.DB.prepare(`UPDATE plans SET plan_name=?,description=?,price_amount=?,price_currency=?,billing_period=?,wallet_limit=?,node_limit=?,history_limit=?,features_json=?,is_active=?,is_public=?,sort_order=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`).bind(n.plan_name,n.description,n.price_amount,n.price_currency,n.billing_period,n.wallet_limit,n.node_limit,n.history_limit,n.features_json,n.is_active,n.is_public,n.sort_order,id)
        ]);
        return json({success:true,message:'Đã cập nhật gói dịch vụ.'});
      }
      if (url.pathname === '/api/admin/servers' && method === 'GET') {
        const r=await env.DB.prepare('SELECT * FROM servers ORDER BY server_type,priority,id').all();
        return json({success:true,servers:r.results||[]});
      }
      if (url.pathname === '/api/admin/servers' && method === 'POST') {
        const b=await readJson(request), code=clean(b.server_code,40), name=clean(b.server_name,100);
        if(!/^[A-Za-z0-9_-]{2,40}$/.test(code)||!name)return error('Mã máy chủ hoặc tên máy chủ không hợp lệ.',400);
        const type=['wallet','node','ledger','hybrid'].includes(b.server_type)?b.server_type:'wallet';
        try{
          const r=await env.DB.prepare(`INSERT INTO servers(server_code,server_name,server_type,endpoint_url,priority,status,config_json,updated_at)
            VALUES(?,?,?,?,?,'standby',?,CURRENT_TIMESTAMP)`).bind(code,name,type,clean(b.endpoint_url,500)||null,Math.floor(Number(b.priority||100)),JSON.stringify(b.config||{})).run();
          return json({success:true,server_id:r.meta.last_row_id,message:'Đã đăng ký máy chủ ở trạng thái chờ.'},201);
        }catch(e){if(/unique/i.test(String(e.message)))return error('Mã máy chủ đã tồn tại.',409);throw e;}
      }
      const serverMatch=url.pathname.match(/^\/api\/admin\/servers\/(\d+)$/);
      if(serverMatch && method==='PATCH'){
        const id=Number(serverMatch[1]), old=await env.DB.prepare('SELECT * FROM servers WHERE id=?').bind(id).first();
        if(!old)return error('Không tìm thấy máy chủ.',404);
        const b=await readJson(request), status=['active','standby','maintenance','disabled'].includes(b.status)?b.status:old.status;
        const priority=b.priority===undefined?old.priority:Math.floor(Number(b.priority));
        const name=clean(b.server_name??old.server_name,100);
        await env.DB.prepare('UPDATE servers SET server_name=?,priority=?,status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(name,priority,status,id).run();
        return json({success:true,message:'Đã cập nhật cấu hình máy chủ.'});
      }
      if (url.pathname === '/api/admin/notification-templates' && method === 'GET') {
        const r=await env.DB.prepare('SELECT * FROM notification_templates ORDER BY template_key,channel,version DESC').all();
        return json({success:true,templates:r.results||[]});
      }
      if (url.pathname === '/api/admin/notification-templates' && method === 'POST') {
        const b=await readJson(request), key=clean(b.template_key,80), channel=['telegram','in_app','push'].includes(b.channel)?b.channel:'telegram', body=String(b.body_template||'').slice(0,10000);
        if(!key||!body)return error('Cần có mã mẫu và nội dung mẫu.',400);
        const latest=await env.DB.prepare('SELECT MAX(version) AS v FROM notification_templates WHERE template_key=? AND channel=?').bind(key,channel).first();
        const version=Number(latest?.v||0)+1;
        const r=await env.DB.prepare(`INSERT INTO notification_templates(template_key,channel,version,title_template,body_template,variables_json,is_active)
          VALUES(?,?,?,?,?,?,1)`).bind(key,channel,clean(b.title_template,300),body,JSON.stringify(Array.isArray(b.variables)?b.variables:[])).run();
        await env.DB.prepare('UPDATE notification_templates SET is_active=0 WHERE template_key=? AND channel=? AND id<>?').bind(key,channel,r.meta.last_row_id).run();
        return json({success:true,template_id:r.meta.last_row_id,version,message:'Đã lưu phiên bản mẫu mới.'},201);
      }
      if (url.pathname === '/api/wallets' && method === 'GET') {
        const r = await env.DB.prepare(`SELECT w.id,w.wallet_name,w.address,w.history_mode,w.history_limit,w.enabled,w.created_at,w.updated_at,
          a.available_pi,a.locked_pi,a.lock_count,a.total_pi_assets,a.updated_at AS balance_updated_at,
          s.last_sync_at,s.last_success_at,s.last_error,s.sync_status,s.total_effects,s.scanned_effects,s.history_complete
          FROM wallets w LEFT JOIN wallet_accounts a ON a.wallet_id=w.id LEFT JOIN wallet_sync_state s ON s.wallet_id=w.id LEFT JOIN wallet_sync_progress p ON p.wallet_id=w.id ORDER BY w.id DESC`).all();
        return json({ success: true, wallets: r.results || [] });
      }
      if (url.pathname === '/api/wallets' && method === 'POST') {
        const b = await readJson(request), name = clean(b.wallet_name, 100), address = String(b.address || '').trim().toUpperCase();
        const mode = historyMode(b.history_mode), limit = historyLimit(b.history_limit);
        if(mode==='partial'&&limit>MAX_PARTIAL_HISTORY_LIMIT)return error('Chế độ quét theo giới hạn chỉ hỗ trợ tối đa 1.000 biến động ban đầu. Hãy giảm giới hạn hoặc chọn Toàn bộ lịch sử.',400);
        if (!name) return error('Vui lòng nhập tên ví.', 400);
        if (!validAddress(address)) return error('Địa chỉ ví Pi không hợp lệ. Cần địa chỉ công khai bắt đầu bằng G và có 56 ký tự.', 400);
        try {
          const after=JSON.stringify({wallet_name:name,address,history_mode:mode,history_limit:limit,enabled:1});
          const batch=await env.DB.batch([
            env.DB.prepare(`INSERT INTO wallets(wallet_name,address,history_mode,history_limit,enabled,updated_at) VALUES(?,?,?,?,1,CURRENT_TIMESTAMP)`).bind(name,address,mode,limit),
            env.DB.prepare(`INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status,updated_at)
              SELECT id,?,?, 'pending',CURRENT_TIMESTAMP FROM wallets WHERE address=?
              ON CONFLICT(wallet_id) DO UPDATE SET history_mode=excluded.history_mode,history_limit=excluded.history_limit,updated_at=CURRENT_TIMESTAMP`).bind(mode,limit,address),
            env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
              SELECT NULL,'legacy_admin_key','wallet.create','wallet',CAST(id AS TEXT),'success',? FROM wallets WHERE address=?`).bind(after,address)
          ]);
          const id=Number(batch[0]?.meta?.last_row_id||0);
          return json({ success: true, message: 'Đã thêm ví.', wallet_id: id }, 201);
        } catch (e) { if (/unique/i.test(String(e.message))) return error('Địa chỉ ví này đã có trong danh sách.',409); throw e; }
      }
      const m = url.pathname.match(/^\/api\/wallets\/(\d+)(?:\/(sync|enrich-history))?$/);
      if (m) {
        const id = Number(m[1]), action = m[2] || '';
        const wallet = await env.DB.prepare('SELECT * FROM wallets WHERE id=?').bind(id).first();
        if (!wallet) return error('Không tìm thấy ví.',404);
        if (action === 'enrich-history' && method === 'POST') {
          const b = await readJson(request);
          const afterId = Math.max(0, Math.floor(Number(b.after_id || 0)));
          const limit = Math.max(1, Math.min(10, Math.floor(Number(b.limit || 5))));
          const result = await enrichHistoryRows(env, wallet, limit, afterId, 'newest');
          return json({ success:true, message:'Đã xử lý một nhóm lịch sử cũ; dữ liệu gốc được giữ nguyên.', result });
        }
        if (action === 'sync' && method === 'POST') {
          if (!wallet.enabled) return error('Ví đang tắt theo dõi. Hãy bật lại trước khi đồng bộ.',400);
          const result = await syncWallet(env,wallet);
          return json({ success:true,message:'Đã hoàn thành một lượt đồng bộ. Lịch sử có thể cần nhiều lượt để quét hết.',result });
        }
        if (!action && method === 'GET') {
          const requested = Math.floor(Number(url.searchParams.get('limit') || 100));
          const limit = Math.max(1, Math.min(200, Number.isFinite(requested) ? requested : 100));
          const [account,tokens,claimables,history,logs,syncState] = await Promise.all([
            env.DB.prepare('SELECT * FROM wallet_accounts WHERE wallet_id=?').bind(id).first(),
            env.DB.prepare('SELECT * FROM wallet_tokens WHERE wallet_id=? ORDER BY asset_type,asset_code').bind(id).all(),
            env.DB.prepare('SELECT * FROM wallet_claimables WHERE wallet_id=? ORDER BY unlock_at LIMIT 200').bind(id).all(),
            env.DB.prepare('SELECT id,time_vn,time_utc,change_type,effect_type,asset_amount,fee_stroops,from_address,to_address,source_account,ledger,memo_type,memo,tx_hash,effect_id,asset_type,asset_code,asset_issuer,paging_token,enrich_status,enrich_attempts FROM wallet_history WHERE wallet_id=? ORDER BY time_utc DESC,id DESC LIMIT ?').bind(id,limit).all(),
            env.DB.prepare('SELECT id,run_id,history_mode,history_limit,status,duration_ms,detail,created_at FROM wallet_sync_logs WHERE wallet_id=? ORDER BY id DESC LIMIT 20').bind(id).all(),
            env.DB.prepare('SELECT * FROM wallet_sync_state WHERE wallet_id=?').bind(id).first()
          ]);
          return json({success:true,wallet,account:account||null,sync_state:syncState||null,tokens:tokens.results||[],claimables:claimables.results||[],history:history.results||[],logs:logs.results||[],history_limit:limit});
        }
        if (!action && method === 'PATCH') {
          const b = await readJson(request), name = b.wallet_name === undefined ? wallet.wallet_name : clean(b.wallet_name,100);
          if (!name) return error('Tên ví không được để trống.',400);
          if (b.address !== undefined && String(b.address).trim().toUpperCase() !== wallet.address) return error('Không hỗ trợ sửa địa chỉ ví hiện có để tránh làm lệch dữ liệu lịch sử. Hãy thêm ví mới nếu cần.',400);
          const mode = b.history_mode === undefined ? wallet.history_mode : historyMode(b.history_mode);
          const limit = b.history_limit === undefined ? wallet.history_limit : historyLimit(b.history_limit);
          if(mode==='partial'&&limit>MAX_PARTIAL_HISTORY_LIMIT&&(b.history_mode!==undefined||b.history_limit!==undefined))return error('Chế độ quét theo giới hạn chỉ hỗ trợ tối đa 1.000 biến động ban đầu. Hãy giảm giới hạn hoặc chọn Toàn bộ lịch sử.',400);
          const enabled = b.enabled === undefined ? wallet.enabled : (b.enabled ? 1 : 0);
          const beforeExpr=`json_object('wallet_name',wallet_name,'history_mode',history_mode,'history_limit',history_limit,'enabled',enabled)`;
          const after=JSON.stringify({wallet_name:name,history_mode:mode,history_limit:limit,enabled});
          await env.DB.batch([
            env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
              SELECT NULL,'legacy_admin_key','wallet.update','wallet',CAST(id AS TEXT),'success',${beforeExpr},? FROM wallets WHERE id=?`).bind(after,id),
            env.DB.prepare('UPDATE wallets SET wallet_name=?,history_mode=?,history_limit=?,enabled=?,updated_at=CURRENT_TIMESTAMP WHERE id=?').bind(name,mode,limit,enabled,id),
            env.DB.prepare(`INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status,updated_at) VALUES(?,?,?,'pending',CURRENT_TIMESTAMP) ON CONFLICT(wallet_id) DO UPDATE SET history_mode=excluded.history_mode,history_limit=excluded.history_limit,updated_at=CURRENT_TIMESTAMP`).bind(id,mode,limit)
          ]);
          return json({success:true,message:'Đã cập nhật thông tin ví.'});
        }
        if (!action && method === 'DELETE') {
          return error('Xóa ví vĩnh viễn đã bị vô hiệu hóa để bảo vệ lịch sử và dữ liệu liên quan. Hãy tắt theo dõi ví thay thế.',405);
        }
      }
      if (url.pathname === '/api/admin/pi-owner/bootstrap' && method === 'POST') {
        const bootstrapAuth = await authorize(request, env);
        if (bootstrapAuth) return bootstrapAuth;
        if (env.PI_AUTH_ENABLED !== 'true') return error('Pi Authentication chưa được bật. Hãy bật PI_AUTH_ENABLED=true trước khi khởi tạo Owner.', 503);
        const existing=await env.DB.prepare("SELECT uid FROM pi_auth_members WHERE role='owner' LIMIT 1").first();
        if (existing) return error('Owner đã được khởi tạo. Không thể chạy lại quy trình bootstrap.',409);
        const body=await readJson(request), accessToken=String(body.access_token||'').trim();
        if (!accessToken || accessToken.length>4096) return error('Pi access token không hợp lệ.',400);
        const verified=await verifyPiAccessToken(accessToken);
        if (!verified) return error('Không xác minh được tài khoản Pi.',401);
        try {
          await env.DB.prepare(`INSERT INTO pi_auth_members(uid,username,role,status,created_at,updated_at,last_login_at)
            VALUES(?,?,'owner','active',CURRENT_TIMESTAMP,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
            ON CONFLICT(uid) DO UPDATE SET username=excluded.username,role='owner',status='active',
              updated_at=CURRENT_TIMESTAMP,last_login_at=CURRENT_TIMESTAMP`).bind(verified.uid,verified.username).run();
        } catch(e) {
          return error('Không thể khởi tạo Owner. Có thể Owner đã được tạo đồng thời; hãy tải lại trạng thái.',409);
        }
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,reason)
          VALUES(?,'owner','owner.bootstrap','member',?,'success','One-time bootstrap protected by ADMIN_KEY')`).bind(verified.uid,verified.uid).run();
        return json({success:true,message:'Đã khởi tạo Owner. Hãy đăng xuất ADMIN_KEY và đăng nhập lại bằng Pi.',owner:{uid:verified.uid,username:verified.username,role:'owner',status:'active'}},201);
      }
      // Legacy ADMIN_KEY protected administration APIs for staged account onboarding.
      if (url.pathname === '/api/admin/pi-members' && method === 'GET') {
        const r = await env.DB.prepare(`SELECT uid,username,role,status,created_at,updated_at,last_login_at
          FROM pi_auth_members ORDER BY created_at DESC LIMIT 500`).all();
        return json({success:true,members:r.results||[]});
      }
      const piMemberMatch = url.pathname.match(/^\/api\/admin\/pi-members\/([^/]+)$/);
      if (piMemberMatch && method === 'PATCH') {
        const uid = decodeURIComponent(piMemberMatch[1]);
        if (!uid || uid.length > 200) return error('UID không hợp lệ.',400);
        const body = await readJson(request);
        const current = await env.DB.prepare('SELECT uid,username,role,status FROM pi_auth_members WHERE uid=?').bind(uid).first();
        if (!current) return error('Không tìm thấy thành viên.',404);
        if (current.role === 'owner') return error('Không thể thay đổi Owner qua API quản trị thông thường.',403);
        const status = body.status === undefined ? current.status : String(body.status);
        const role = body.role === undefined ? current.role : String(body.role);
        if (!['pending','active','suspended'].includes(status)) return error('Trạng thái không hợp lệ.',400);
        if (!['admin','staff','member'].includes(role)) return error('Vai trò không hợp lệ. Owner chỉ được thiết lập bằng quy trình bootstrap riêng.',400);
        await env.DB.prepare('UPDATE pi_auth_members SET status=?,role=?,updated_at=CURRENT_TIMESTAMP WHERE uid=?').bind(status,role,uid).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,before_json,after_json)
          VALUES(NULL,'legacy_admin_key','member.update','member',?,'success',?,?)`)
          .bind(uid,JSON.stringify(current),JSON.stringify({role,status})).run();
        return json({success:true,message:'Đã cập nhật tài khoản Pi.',member:{uid,role,status}});
      }
      const piWalletAccess = url.pathname.match(/^\/api\/admin\/pi-members\/([^/]+)\/wallets$/);
      if (piWalletAccess && (method === 'POST' || method === 'DELETE')) {
        const uid = decodeURIComponent(piWalletAccess[1]);
        const body = method === 'POST' ? await readJson(request) : {};
        const walletId = Math.floor(Number(body.wallet_id || url.searchParams.get('wallet_id')));
        if (!uid || uid.length > 200 || !Number.isSafeInteger(walletId) || walletId < 1) return error('UID hoặc wallet_id không hợp lệ.',400);
        const member = await env.DB.prepare('SELECT uid,role FROM pi_auth_members WHERE uid=?').bind(uid).first();
        if (!member || member.role === 'owner') return error('Không tìm thấy thành viên hoặc không thể gán ví cho Owner.',404);
        const wallet = await env.DB.prepare('SELECT id FROM wallets WHERE id=?').bind(walletId).first();
        if (!wallet) return error('Không tìm thấy ví.',404);
        if (method === 'POST') {
          await env.DB.prepare('INSERT OR IGNORE INTO pi_member_wallet_access(uid,wallet_id) VALUES(?,?)').bind(uid,walletId).run();
        } else {
          await env.DB.prepare('DELETE FROM pi_member_wallet_access WHERE uid=? AND wallet_id=?').bind(uid,walletId).run();
        }
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_uid,actor_role,action,target_type,target_id,outcome,after_json)
          VALUES(NULL,'legacy_admin_key',?,'wallet_assignment',?,'success',?)`)
          .bind(method === 'POST' ? 'wallet.assign' : 'wallet.unassign',uid,JSON.stringify({wallet_id:walletId})).run();
        return json({success:true,message:method === 'POST' ? 'Đã gán ví cho thành viên.' : 'Đã bỏ gán ví.'});
      }
      if (url.pathname === '/api/admin/pi-staff-assignments' && method === 'POST') {
        const body = await readJson(request);
        const staffUid = String(body.staff_uid||''), memberUid = String(body.member_uid||'');
        if (!staffUid || !memberUid || staffUid===memberUid) return error('staff_uid hoặc member_uid không hợp lệ.',400);
        const [staff,member] = await Promise.all([
          env.DB.prepare("SELECT uid,role FROM pi_auth_members WHERE uid=?").bind(staffUid).first(),
          env.DB.prepare("SELECT uid,role FROM pi_auth_members WHERE uid=?").bind(memberUid).first()
        ]);
        if (!staff || staff.role!=='staff' || !member || !['member','admin'].includes(member.role)) return error('Tài khoản nhân viên hoặc thành viên không hợp lệ.',400);
        await env.DB.prepare('INSERT OR REPLACE INTO pi_auth_staff_member_assignments(staff_uid,member_uid,assigned_by_uid) VALUES(?,?,NULL)').bind(staffUid,memberUid).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_role,action,target_type,target_id,outcome,after_json)
          VALUES('legacy_admin_key','staff.assign_member','member',?,'success',?)`).bind(memberUid,JSON.stringify({staff_uid:staffUid})).run();
        return json({success:true,message:'Đã phân công thành viên cho nhân viên.'},201);
      }
      if (url.pathname === '/api/admin/pi-permission-grants' && method === 'POST') {
        const body = await readJson(request);
        const uid=String(body.uid||''), permission=String(body.permission_code||''), effect=String(body.effect||'allow');
        const scopeType=String(body.scope_type||''), scopeId=String(body.scope_id||'*');
        if (!uid || !['allow','deny'].includes(effect) || !['global','team','member','wallet','node','ticket'].includes(scopeType)) return error('Thông tin quyền hoặc phạm vi không hợp lệ.',400);
        const [member,perm] = await Promise.all([
          env.DB.prepare('SELECT uid,role FROM pi_auth_members WHERE uid=?').bind(uid).first(),
          env.DB.prepare('SELECT permission_code FROM pi_auth_permissions WHERE permission_code=?').bind(permission).first()
        ]);
        if (!member || member.role==='owner' || !perm) return error('Tài khoản hoặc mã quyền không hợp lệ.',400);
        const result=await env.DB.prepare(`INSERT INTO pi_auth_permission_grants(uid,permission_code,effect,scope_type,scope_id,reason,expires_at)
          VALUES(?,?,?,?,?,?,?)`).bind(uid,permission,effect,scopeType,scopeId,clean(body.reason,500),body.expires_at||null).run();
        await env.DB.prepare(`INSERT INTO pi_auth_audit_log(actor_role,action,target_type,target_id,outcome,after_json)
          VALUES('legacy_admin_key','permission.grant','member',?,'success',?)`).bind(uid,JSON.stringify({permission,effect,scopeType,scopeId})).run();
        return json({success:true,grant_id:result.meta.last_row_id},201);
      }
      if (url.pathname === '/api/admin/pi-staff-assignments' && method === 'GET') {
        const rows=await env.DB.prepare(`SELECT a.staff_uid,a.member_uid,a.created_at,a.expires_at,
          st.username AS staff_username,mb.username AS member_username
          FROM pi_auth_staff_member_assignments a
          JOIN pi_auth_members st ON st.uid=a.staff_uid
          JOIN pi_auth_members mb ON mb.uid=a.member_uid
          ORDER BY a.created_at DESC LIMIT 1000`).all();
        return json({success:true,assignments:rows.results||[]});
      }
      if (url.pathname === '/api/admin/pi-audit' && method === 'GET') {
        const limit=Math.max(1,Math.min(200,Math.floor(Number(url.searchParams.get('limit')||100))));
        const rows=await env.DB.prepare(`SELECT id,actor_uid,actor_role,action,target_type,target_id,scope_type,scope_id,
          outcome,reason,created_at FROM pi_auth_audit_log ORDER BY id DESC LIMIT ?`).bind(limit).all();
        return json({success:true,logs:rows.results||[]});
      }
      return error('Không tìm thấy API endpoint.',404);
    } catch(e) {
      const message=String(e?.message||e||'Unknown error');
      if(/MEMBER_WALLET_LIMIT_EXCEEDED|PLAN_WALLET_LIMIT_BELOW_EXISTING_ASSIGNMENTS|MEMBER_PLAN_WALLET_LIMIT_EXCEEDED/.test(message))return error('Thay đổi vượt giới hạn Wallet của gói dịch vụ. Hãy tải lại danh sách và gỡ bớt quyền truy cập trước khi thử lại.',409);
      const status=Number(e?.status)||500;
      if(status>=500){console.error('[PiMonitor API] request failed',{method,path:url.pathname,message:message.slice(0,500)});return error('Lỗi máy chủ. Vui lòng thử lại sau.',500);}
      return error(message||'Yêu cầu không hợp lệ.',status);
    }
  },
  // Cron Trigger: process one bounded batch per invocation. Errors are surfaced
  // to Cloudflare instead of being silently swallowed by waitUntil().
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(env.DB.prepare("DELETE FROM pi_auth_login_rate_limits WHERE updated_at < datetime('now','-1 day')").run());
    ctx.waitUntil(evaluateSupportTicketSla(env).catch(error => { console.error('[PiMonitor Cron] support ticket SLA evaluation failed', String(error?.message||error)); throw error; }));
    ctx.waitUntil(runScheduledWalletSyncControl(env).catch(error => {
      console.error('[PiMonitor Cron] wallet sync control failed', {
        message: String(error?.message || error || 'Unknown error').slice(0,300)
      });
      throw error;
    }));
    ctx.waitUntil(runScheduledEnrichment(env).catch(error => {
      console.error('[PiMonitor Cron] scheduled enrichment failed', {
        message: String(error?.message || error || 'Unknown error')
      });
      throw error;
    }));
    if(await isFeatureFlagEnabled(env,'telegram_delivery'))ctx.waitUntil(processTelegramOutbox(env).catch(error => {
      console.error('[PiMonitor Cron] Telegram delivery batch failed', {
        message: String(error?.message || error || 'Unknown error').slice(0,300)
      });
      throw error;
    }));
    if(await isFeatureFlagEnabled(env,'web_push_delivery'))ctx.waitUntil(processWebPushOutbox(env).catch(error => {
      console.error('[PiMonitor Cron] Web Push delivery batch failed', {
        message: String(error?.message || error || 'Unknown error').slice(0,300)
      });
      throw error;
    }));
  }
};

async function runScheduledEnrichment(env) {
  const started = Date.now();
  let wallet = null;
  try {
    await ensureEnrichState(env);

    // Count all incomplete rows separately from rows that still have the
    // original Effect payload needed to query Horizon. This makes a no-op run
    // explainable and prevents missing source payloads from being invisible.
    const stats = await env.DB.prepare(`SELECT
        COUNT(*) AS incomplete_total,
        SUM(CASE WHEN COALESCE(h.effect_operation_transaction_json,'')<>'' AND (${ENRICH_RETRY_SQL.replaceAll('enrich_attempts','h.enrich_attempts').replaceAll('enrich_last_attempt_at','h.enrich_last_attempt_at')}) THEN 1 ELSE 0 END) AS eligible_total,
        SUM(CASE WHEN COALESCE(h.effect_operation_transaction_json,'')='' THEN 1 ELSE 0 END) AS missing_source_total
      FROM wallet_history h
      INNER JOIN wallets w ON w.id=h.wallet_id
      WHERE w.enabled=1 AND (
        COALESCE(h.tx_hash,'')='' OR COALESCE(h.ledger,0)<=0 OR
        ((COALESCE(h.from_address,'')='' OR COALESCE(h.to_address,'')='')
          AND COALESCE(h.enrich_status,'')<>'address_unavailable')
      )`).first();

    const incompleteTotal = Number(stats?.incomplete_total || 0);
    const eligibleTotal = Number(stats?.eligible_total || 0);
    const missingSourceTotal = Number(stats?.missing_source_total || 0);

    if (eligibleTotal === 0) {
      const outcome = {
        outcome: incompleteTotal === 0 ? 'nothing_to_enrich' : (missingSourceTotal >= incompleteTotal ? 'missing_source_payload' : 'waiting_for_retry'),
        incomplete_total: incompleteTotal,
        eligible_total: eligibleTotal,
        missing_source_total: missingSourceTotal,
        duration_ms: Date.now() - started
      };
      console.info('[PiMonitor Cron] no history batch required', outcome);
      return outcome;
    }

    // Rotate fairly: the wallet least recently processed gets the next batch.
    wallet = await env.DB.prepare(`SELECT w.* FROM wallets w
      WHERE w.enabled=1 AND EXISTS (
        SELECT 1 FROM wallet_history h WHERE h.wallet_id=w.id
        AND COALESCE(h.effect_operation_transaction_json,'')<>''
        AND (
          COALESCE(h.tx_hash,'')='' OR COALESCE(h.ledger,0)<=0 OR
        ((COALESCE(h.from_address,'')='' OR COALESCE(h.to_address,'')='')
          AND COALESCE(h.enrich_status,'')<>'address_unavailable')
        ) AND (${ENRICH_RETRY_SQL.replaceAll('enrich_attempts','h.enrich_attempts').replaceAll('enrich_last_attempt_at','h.enrich_last_attempt_at')})
      )
      ORDER BY COALESCE((SELECT s.updated_at FROM wallet_history_enrich_state s WHERE s.wallet_id=w.id),'') ASC, w.id ASC
      LIMIT 1`).first();

    if (!wallet) {
      // Defensive consistency check: eligibleTotal was positive, so this
      // branch should be unreachable unless the wallet changed concurrently.
      console.warn('[PiMonitor Cron] eligible rows disappeared before selection', {
        eligible_total: eligibleTotal,
        duration_ms: Date.now() - started
      });
      return { outcome: 'eligible_rows_changed', eligible_total: eligibleTotal };
    }

    const result = await enrichHistoryRows(env, wallet, 10, null);
    const duration = Date.now() - started;
    const status = Number(result.failed || 0) > 0 ? 'failed' : 'success';
    const detail = `Tự động bổ sung lịch sử (v2.4.4 - oldest-first): cập nhật ${result.updated}/${result.processed}; lỗi ${result.failed}; bản ghi bổ sung một phần ${Math.max(0,(result.errors||[]).length-result.failed)}; còn thiếu nguồn ${missingSourceTotal}. ${result.errors?.length ? JSON.stringify(result.errors.slice(0,5)) : ''}`;
    await env.DB.prepare(`INSERT INTO wallet_sync_logs(run_id,wallet_id,wallet_name,wallet_address,history_mode,history_limit,status,duration_ms,detail)
      VALUES(?,?,?,?,?,?,?,?,?)`)
      .bind(crypto.randomUUID(), wallet.id, wallet.wallet_name, wallet.address, wallet.history_mode, wallet.history_limit, status, duration, detail).run();

    const outcome = {
      outcome: status === 'success' ? 'batch_processed' : 'batch_has_errors',
      wallet_id: wallet.id,
      processed: result.processed,
      updated: result.updated,
      failed: result.failed,
      incomplete_total: incompleteTotal,
      eligible_total: eligibleTotal,
      missing_source_total: missingSourceTotal,
      duration_ms: duration
    };
    console.info('[PiMonitor Cron] enrichment result', outcome);
    return { ...outcome, errors: result.errors };
  } catch (error) {
    const message = String(error?.message || error || 'Unknown error').slice(0, 1500);
    if (wallet) {
      try {
        await env.DB.prepare(`INSERT INTO wallet_sync_logs(run_id,wallet_id,wallet_name,wallet_address,history_mode,history_limit,status,duration_ms,detail)
          VALUES(?,?,?,?,?,?,'failed',?,?)`)
          .bind(crypto.randomUUID(), wallet.id, wallet.wallet_name, wallet.address, wallet.history_mode, wallet.history_limit, Date.now() - started, `Cron bổ sung lịch sử thất bại: ${message}`).run();
      } catch (logError) {
        console.error('[PiMonitor Cron] could not persist failure log', String(logError?.message || logError));
      }
    }
    console.error('[PiMonitor Cron] execution error', { message, duration_ms: Date.now() - started });
    throw error;
  }
}

async function setWalletSyncProgress(env,walletId,progress,stage,message) {
  const value=Math.max(0,Math.min(100,Math.floor(Number(progress)||0)));
  await env.DB.prepare(`INSERT INTO wallet_sync_progress(wallet_id,progress,stage,message,started_at,updated_at)
    VALUES(?,?,?,?,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP)
    ON CONFLICT(wallet_id) DO UPDATE SET progress=excluded.progress,stage=excluded.stage,message=excluded.message,started_at=CASE WHEN excluded.stage='starting' THEN CURRENT_TIMESTAMP ELSE wallet_sync_progress.started_at END,updated_at=CURRENT_TIMESTAMP`)
    .bind(walletId,value,String(stage||''),String(message||'')).run();
}
export async function acquireWalletSyncLock(env,wallet) {
  const result=await env.DB.prepare(`INSERT INTO wallet_sync_state(wallet_id,history_mode,history_limit,sync_status,last_sync_at,last_error,updated_at)
    VALUES(?,?,?,'running',CURRENT_TIMESTAMP,NULL,CURRENT_TIMESTAMP)
    ON CONFLICT(wallet_id) DO UPDATE SET
      history_mode=excluded.history_mode,
      history_limit=excluded.history_limit,
      sync_status='running',
      last_sync_at=CURRENT_TIMESTAMP,
      last_error=NULL,
      updated_at=CURRENT_TIMESTAMP
    WHERE wallet_sync_state.sync_status<>'running'
      OR wallet_sync_state.last_sync_at IS NULL
      OR wallet_sync_state.last_sync_at<=datetime('now','-30 minutes')`)
    .bind(wallet.id,wallet.history_mode,wallet.history_limit).run();
  return Number(result.meta?.changes||0)>0;
}

const SNAPSHOT_INSERT_CHUNK_SIZE = 200;

// Replaces the current account/token/claimable snapshot in one D1 batch.
// D1 batch is transactional: if any insert fails, all deletes/upserts in this
// batch are rolled back and the previous complete snapshot remains available.
function snapshotInsertStatements(env, table, columns, walletId, rows) {
  const statements = [];
  for (let offset = 0; offset < rows.length; offset += SNAPSHOT_INSERT_CHUNK_SIZE) {
    const chunk = rows.slice(offset, offset + SNAPSHOT_INSERT_CHUNK_SIZE);
    const expressions = columns.map(column => "json_extract(value, '$." + column + "')").join(',');
    statements.push(env.DB.prepare(
      `INSERT INTO ${table}(wallet_id,${columns.join(',')})
       SELECT ?,${expressions} FROM json_each(?)`
    ).bind(walletId, JSON.stringify(chunk)));
  }
  return statements;
}

export async function replaceWalletSnapshots(env, { id, address, account, claimables, available, locked, total, now }) {
  if (!Number.isSafeInteger(Number(id)) || Number(id) <= 0 || !Array.isArray(account?.balances) || !Array.isArray(claimables)) {
    throw new Error('Dữ liệu snapshot Wallet không hợp lệ; giữ nguyên snapshot hiện tại.');
  }

  const tokenRows = account.balances.map(balance => {
    const type = String(balance.asset_type || '');
    const code = type === 'native' ? 'PI' : String(balance.asset_code || '');
    const issuer = type === 'native' ? '' : String(balance.asset_issuer || '');
    const amount = Number(balance.balance || 0);
    const selling = Number(balance.selling_liabilities || 0);
    const buying = Number(balance.buying_liabilities || 0);
    return {
      display_name: type === 'native' ? 'Pi Network (PI)' : code,
      asset_type: type,
      asset_code: code,
      asset_issuer: issuer,
      total_balance: amount,
      selling_liabilities: selling,
      available_balance: amount - selling,
      buying_liabilities: buying,
      updated_at: now
    };
  });

  const claimableRows = claimables.map(claimable => {
    const predicates = (claimable.claimants || []).map(item => item.predicate).filter(Boolean);
    return {
      balance_id: String(claimable.id || ''),
      amount: Number(claimable.amount || 0),
      sponsor: String(claimable.sponsor || ''),
      predicate_json: j(predicates),
      unlock_at: unlockAt(predicates),
      last_modified_ledger: Number(claimable.last_modified_ledger || 0),
      last_modified_at: String(claimable.last_modified_time || ''),
      asset_type: String(claimable.asset_type || ''),
      asset_code: String(claimable.asset_code || ''),
      asset_issuer: String(claimable.asset_issuer || ''),
      claimable_json: j(claimable),
      updated_at: now
    };
  });

  const statements = [
    env.DB.prepare(`INSERT INTO wallet_accounts(wallet_id,public_key,available_pi,locked_pi,lock_count,total_pi_assets,sequence,subentry_count,thresholds_json,signers_json,flags_json,updated_at,account_json)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(wallet_id) DO UPDATE SET public_key=excluded.public_key,available_pi=excluded.available_pi,locked_pi=excluded.locked_pi,lock_count=excluded.lock_count,total_pi_assets=excluded.total_pi_assets,sequence=excluded.sequence,subentry_count=excluded.subentry_count,thresholds_json=excluded.thresholds_json,signers_json=excluded.signers_json,flags_json=excluded.flags_json,updated_at=excluded.updated_at,account_json=excluded.account_json`)
      .bind(id,address,available,locked,claimables.length,total,String(account.sequence||''),Number(account.subentry_count||0),j(account.thresholds),j(account.signers),j(account.flags||{}),now,j(account)),
    env.DB.prepare('DELETE FROM wallet_tokens WHERE wallet_id=?').bind(id),
    ...snapshotInsertStatements(env,'wallet_tokens',[
      'display_name','asset_type','asset_code','asset_issuer','total_balance',
      'selling_liabilities','available_balance','buying_liabilities','updated_at'
    ],id,tokenRows),
    env.DB.prepare('DELETE FROM wallet_claimables WHERE wallet_id=?').bind(id),
    ...snapshotInsertStatements(env,'wallet_claimables',[
      'balance_id','amount','sponsor','predicate_json','unlock_at','last_modified_ledger',
      'last_modified_at','asset_type','asset_code','asset_issuer','claimable_json','updated_at'
    ],id,claimableRows),
    env.DB.prepare(`INSERT INTO wallet_balance_history(wallet_id,available_pi,locked_pi,total_pi_assets,token_balances_json,recorded_at) VALUES(?,?,?,?,?,?)`)
      .bind(id,available,locked,total,j(account.balances),now)
  ];

  // Keep within the existing conservative D1 batch ceiling. If an unusually
  // large snapshot exceeds it, fail before executing any destructive statement.
  if (statements.length > MAX_BATCH) {
    throw new Error('Snapshot Wallet vượt giới hạn batch an toàn; snapshot cũ được giữ nguyên.');
  }

  await env.DB.batch(statements);
  return { token_count: tokenRows.length, claimable_count: claimableRows.length };
}

async function syncWallet(env,wallet) {
  const id=wallet.id, started=Date.now(), runId=crypto.randomUUID();
  if(!await acquireWalletSyncLock(env,wallet)) {
    const conflict=new Error('Ví đang được đồng bộ. Vui lòng chờ lượt hiện tại hoàn tất.');
    Object.assign(conflict,{status:409});
    throw conflict;
  }
  await setWalletSyncProgress(env,id,0,'starting','Đang kết nối Pi Horizon.');
  try {
    if(historyMode(wallet.history_mode)==='partial'&&historyLimit(wallet.history_limit)>MAX_PARTIAL_HISTORY_LIMIT)throw new Error('Giới hạn lịch sử của ví đang vượt mức an toàn 1.000 biến động cho chế độ quét giới hạn. Hãy chỉnh cấu hình ví hoặc chọn Toàn bộ lịch sử.');
    const account=await horizon(`/accounts/${encodeURIComponent(wallet.address)}`,5,env);
    await setWalletSyncProgress(env,id,15,'account','Đã tải dữ liệu tài khoản Pi.');
    if (!Array.isArray(account?.balances)) throw new Error('Pi Horizon không trả về account/balances hợp lệ.');
    const claimables=await horizonRecords(`/claimable_balances?claimant=${encodeURIComponent(wallet.address)}&limit=${PAGE_SIZE}&order=asc`, 20, env);
    await setWalletSyncProgress(env,id,28,'claimables','Đã tải số dư và các khoản Pi khóa.');
    const native=account.balances.find(x=>x.asset_type==='native');
    const available=Number(native?.balance||0);
    const locked=claimables.filter(x=>x.asset_type==='native').reduce((s,x)=>s+Number(x.amount||0),0);
    const total=available+locked;
    const now=new Date().toISOString();

    await setWalletSyncProgress(env,id,42,'tokens','Đang chuẩn bị snapshot số dư PI và Token.');
    await setWalletSyncProgress(env,id,58,'claimables_save','Đang lưu snapshot PI, Token và khoản khóa trong một giao dịch D1 nguyên tử.');
    await replaceWalletSnapshots(env,{id,address:wallet.address,account,claimables,available,locked,total,now});

    await setWalletSyncProgress(env,id,68,'history','Đang quét lịch sử giao dịch.');
    const hist=await syncEffectsPage(env,wallet);
    await setWalletSyncProgress(env,id,82,'enrichment','Đang bổ sung mã giao dịch và địa chỉ liên quan.');
    const backfill=await enrichHistoryRows(env,wallet,10,0,'newest');
    await setWalletSyncProgress(env,id,95,'finalizing','Đang hoàn tất và ghi nhật ký đồng bộ.');
    const duration=Date.now()-started;
    await env.DB.prepare(`UPDATE wallet_sync_state SET sync_status='success',last_success_at=CURRENT_TIMESTAMP,last_error=NULL,total_effects=total_effects+?,scanned_effects=scanned_effects+?,history_complete=?,updated_at=CURRENT_TIMESTAMP WHERE wallet_id=?`)
      .bind(hist.inserted,hist.scanned,hist.complete?1:0,id).run();
    await setWalletSyncProgress(env,id,100,'completed','Đồng bộ hoàn tất thành công.');
    await env.DB.prepare(`INSERT INTO wallet_sync_logs(run_id,wallet_id,wallet_name,wallet_address,history_mode,history_limit,status,duration_ms,detail) VALUES(?,?,?,?,?,?,'success',?,?)`)
      .bind(runId,id,wallet.wallet_name,wallet.address,wallet.history_mode,wallet.history_limit,duration,`Số dư/token/claimable đã cập nhật. Lịch sử: quét ${hist.scanned}, thêm ${hist.inserted}. Bổ sung lịch sử cũ: ${backfill.updated}/${backfill.processed}; lỗi ${backfill.failed}. ${backfill.errors?.length?JSON.stringify(backfill.errors.slice(0,5)):''} ${hist.note}`).run();
    if (env.PI_AUTH_ENABLED === 'true' && hist.inserted > 0) {
      try {
        const newest=await env.DB.prepare('SELECT MAX(id) AS id FROM wallet_history WHERE wallet_id=?').bind(id).first();
        const sourceKey='wallet-activity:'+id+':'+String(newest?.id||runId);
        await env.DB.prepare(`INSERT OR IGNORE INTO pi_member_notifications(uid,notification_type,title,body,severity,data_json,source_key)
          SELECT a.uid,'wallet.activity','Ví có biến động mới',?,'info',?,?
          FROM pi_member_wallet_access a
          INNER JOIN pi_auth_members m ON m.uid=a.uid AND m.status='active'
          WHERE a.wallet_id=?`).bind(`Ví ${wallet.wallet_name} vừa ghi nhận ${hist.inserted} biến động mới.`,
            JSON.stringify({wallet_id:id,wallet_name:wallet.wallet_name,effects_inserted:hist.inserted}),
            sourceKey,id).run();
        await enqueueTelegramForNotification(env,sourceKey);
        await enqueuePushForNotification(env,sourceKey);
      } catch (notificationError) {
        console.error('[PiMonitor] Could not enqueue wallet notification',String(notificationError?.message||notificationError).slice(0,300));
      }
    }
    return {wallet_id:id,wallet_name:wallet.wallet_name,available_pi:available,locked_pi:locked,total_pi_assets:total,token_count:account.balances.length,claimable_count:claimables.length,effects_scanned:hist.scanned,effects_inserted:hist.inserted,history_complete:hist.complete,history_note:hist.note,history_backfill:backfill,duration_ms:duration};
  } catch(e) {
    const msg=String(e?.message||e).slice(0,1800);
    const duration=Date.now()-started;
    await env.DB.prepare("UPDATE wallet_sync_state SET sync_status='failed',last_error=?,updated_at=CURRENT_TIMESTAMP WHERE wallet_id=?").bind(msg,id).run();
    await env.DB.prepare("UPDATE wallet_sync_progress SET stage='failed',message=?,updated_at=CURRENT_TIMESTAMP WHERE wallet_id=?").bind(msg,id).run();
    await env.DB.prepare(`INSERT INTO wallet_sync_logs(run_id,wallet_id,wallet_name,wallet_address,history_mode,history_limit,status,duration_ms,detail) VALUES(?,?,?,?,?,?,'failed',?,?)`).bind(runId,id,wallet.wallet_name,wallet.address,wallet.history_mode,wallet.history_limit,duration,msg).run();
    throw e;
  }
}
async function runScheduledWalletSyncControl(env) {
  if(!await isFeatureFlagEnabled(env,'scheduled_wallet_sync'))return;
  const lockToken=crypto.randomUUID();
  const lease=await env.DB.prepare(`UPDATE wallet_sync_worker_lock SET lock_token=?,locked_until=datetime('now','+20 minutes')
    WHERE id=1 AND (lock_token IS NULL OR locked_until<=CURRENT_TIMESTAMP) RETURNING lock_token`).bind(lockToken).first();
  if(!lease)return;
  try {
  await env.DB.prepare("UPDATE wallet_sync_job_items SET status='queued',started_at=NULL,detail='Đưa lại vào hàng đợi sau khi worker lease hết hạn.' WHERE status='running' AND started_at<=datetime('now','-20 minutes')").run();
  await env.DB.prepare("UPDATE wallet_sync_jobs SET status='queued' WHERE status='running' AND EXISTS (SELECT 1 FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status='queued')").run();
  const rows=await env.DB.prepare("SELECT setting_key,setting_value FROM app_settings WHERE setting_key IN ('wallet_sync_auto_enabled','wallet_sync_global_interval_minutes')").all();
  const settings=Object.fromEntries((rows.results||[]).map(x=>[x.setting_key,String(x.setting_value)]));
  const enabled=['true','1','yes'].includes(String(settings.wallet_sync_auto_enabled||'false').toLowerCase());
  if (enabled) {
    const intervalMinutes=Math.max(1,Math.min(1440,Math.floor(Number(settings.wallet_sync_global_interval_minutes)||5)));
    const interval=intervalMinutes*60;
    const due=await env.DB.prepare(`UPDATE wallet_sync_scheduler_state
      SET next_run_at=datetime('now','+' || ? || ' seconds'),last_enqueued_at=CURRENT_TIMESTAMP
      WHERE id=1 AND next_run_at<=CURRENT_TIMESTAMP
        AND NOT EXISTS (SELECT 1 FROM wallet_sync_jobs WHERE status IN ('queued','running'))
      RETURNING last_enqueued_at`).bind(interval).first();
    if (due) {
      const created=await env.DB.prepare("INSERT INTO wallet_sync_jobs(uid,job_type,idempotency_key,status,detail) VALUES(NULL,'global_automatic',?,'queued','Đồng bộ tự động toàn bộ Wallet đang bật.') RETURNING id").bind('global:'+String(due.last_enqueued_at)).first();
      const jobId=Number(created?.id||0);
      if (jobId) {
        await env.DB.prepare("INSERT OR IGNORE INTO wallet_sync_job_items(job_id,wallet_id) SELECT ?,w.id FROM wallets w WHERE w.enabled=1 AND NOT EXISTS (SELECT 1 FROM wallet_sync_job_items i WHERE i.wallet_id=w.id AND i.status IN ('queued','running'))").bind(jobId).run();
        const count=await env.DB.prepare("SELECT COUNT(*) AS n FROM wallet_sync_job_items WHERE job_id=?").bind(jobId).first();
        const n=Number(count?.n||0);
        await env.DB.prepare("UPDATE wallet_sync_jobs SET wallet_count=?,status=CASE WHEN ?=0 THEN 'success' ELSE 'queued' END,finished_at=CASE WHEN ?=0 THEN CURRENT_TIMESTAMP ELSE NULL END WHERE id=?").bind(n,n,n,jobId).run();
      }
    }
  } else {
    await env.DB.prepare(`UPDATE wallet_sync_job_items SET status='skipped',finished_at=CURRENT_TIMESTAMP,
      detail='Bỏ qua vì Owner/Admin đã tắt đồng bộ tự động toàn hệ thống.'
      WHERE status='queued' AND job_id IN (SELECT id FROM wallet_sync_jobs WHERE job_type='global_automatic' AND status IN ('queued','running'))`).run();
    await env.DB.prepare(`UPDATE wallet_sync_jobs SET
      completed_count=(SELECT COUNT(*) FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status IN ('success','skipped')),
      failed_count=(SELECT COUNT(*) FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status='failed'),
      status=CASE WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status IN ('queued','running')) THEN 'running'
        WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status='failed') THEN 'partial' ELSE 'success' END,
      finished_at=CASE WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=wallet_sync_jobs.id AND status IN ('queued','running')) THEN NULL ELSE CURRENT_TIMESTAMP END,
      detail='Đồng bộ tự động đã tắt; các Wallet chưa bắt đầu đã được bỏ qua.'
      WHERE job_type='global_automatic' AND status IN ('queued','running')`).run();
  }
  await processWalletSyncQueue(env,3);
  } finally {
    await env.DB.prepare("UPDATE wallet_sync_worker_lock SET lock_token=NULL,locked_until=NULL WHERE id=1 AND lock_token=?").bind(lockToken).run();
  }
}

async function processWalletSyncQueue(env, maxItems=1) {
  const limit=Math.max(1,Math.min(3,Math.floor(Number(maxItems)||1)));
  for (let i=0;i<limit;i++) {
    const item=await env.DB.prepare(`UPDATE wallet_sync_job_items
      SET status='running',started_at=CURRENT_TIMESTAMP
      WHERE id=(SELECT i.id FROM wallet_sync_job_items i JOIN wallet_sync_jobs j ON j.id=i.job_id WHERE i.status='queued' ORDER BY CASE j.job_type WHEN 'manual_account' THEN 0 ELSE 1 END,i.created_at,i.id LIMIT 1)
        AND status='queued'
      RETURNING id,job_id,wallet_id`).first();
    if (!item) break;
    await env.DB.prepare("UPDATE wallet_sync_jobs SET status='running',started_at=COALESCE(started_at,CURRENT_TIMESTAMP) WHERE id=? AND status IN ('queued','running')").bind(item.job_id).run();
    try {
      const wallet=await env.DB.prepare("SELECT * FROM wallets WHERE id=?").bind(item.wallet_id).first();
      if (!wallet || !Number(wallet.enabled)) {
        await env.DB.prepare("UPDATE wallet_sync_job_items SET status='skipped',finished_at=CURRENT_TIMESTAMP,detail='Wallet đã tắt hoặc không còn tồn tại.' WHERE id=?").bind(item.id).run();
      } else {
        await syncWallet(env,wallet);
        await env.DB.prepare("UPDATE wallet_sync_job_items SET status='success',finished_at=CURRENT_TIMESTAMP,detail='Đồng bộ thành công.' WHERE id=?").bind(item.id).run();
      }
    } catch (e) {
      if (Number(e?.status)===409) {
        await env.DB.prepare("UPDATE wallet_sync_job_items SET status='queued',started_at=NULL,detail='Đang chờ Wallet kết thúc tác vụ đồng bộ hiện tại.' WHERE id=?").bind(item.id).run();
        await env.DB.prepare("UPDATE wallet_sync_jobs SET status='queued' WHERE id=? AND NOT EXISTS (SELECT 1 FROM wallet_sync_job_items WHERE job_id=? AND status='running')").bind(item.job_id,item.job_id).run();
        break;
      }
      const message=String(e?.message||e||'Wallet sync failed').slice(0,500);
      await env.DB.prepare("UPDATE wallet_sync_job_items SET status='failed',finished_at=CURRENT_TIMESTAMP,detail=? WHERE id=?").bind(message,item.id).run();
    }
    await env.DB.prepare(`UPDATE wallet_sync_jobs SET
      completed_count=(SELECT COUNT(*) FROM wallet_sync_job_items WHERE job_id=? AND status IN ('success','skipped')),
      failed_count=(SELECT COUNT(*) FROM wallet_sync_job_items WHERE job_id=? AND status='failed'),
      status=CASE
        WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=? AND status IN ('queued','running')) THEN 'running'
        WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=? AND status='failed') THEN 'partial'
        ELSE 'success' END,
      finished_at=CASE WHEN EXISTS(SELECT 1 FROM wallet_sync_job_items WHERE job_id=? AND status IN ('queued','running')) THEN NULL ELSE CURRENT_TIMESTAMP END
      WHERE id=?`).bind(item.job_id,item.job_id,item.job_id,item.job_id,item.job_id,item.job_id).run();
  }
}

async function syncEffectsPage(env,wallet) {
  const id=wallet.id, mode=historyMode(wallet.history_mode), limit=historyLimit(wallet.history_limit);
  if(mode==='partial'&&limit>MAX_PARTIAL_HISTORY_LIMIT)throw new Error('Giới hạn lịch sử của ví đang vượt mức an toàn 1.000 biến động cho chế độ quét giới hạn. Hãy chỉnh cấu hình ví hoặc chọn Toàn bộ lịch sử.');
  const state=await env.DB.prepare('SELECT * FROM wallet_sync_state WHERE wallet_id=?').bind(id).first();
  let path, records=[], complete=false, nextCursor=null, note='';
  if(mode==='all') {
    const cursor=state?.oldest_paging_token||'';
    path=`/accounts/${encodeURIComponent(wallet.address)}/effects?limit=${PAGE_SIZE}&order=asc${cursor?'&cursor='+encodeURIComponent(cursor):''}`;
    const page=await horizon(path,5,env); records=page?._embedded?.records;
    if(!Array.isArray(records)) throw new Error('Pi Horizon effects trả về dữ liệu không hợp lệ.');
    await setWalletSyncProgress(env,id,78,'history',`Đã tải ${records.length} biến động từ Pi Horizon.`);
    const last=records.length?String(records[records.length-1].paging_token||''):cursor;
    nextCursor=last||cursor;
    complete=records.length<PAGE_SIZE || !page?._links?.next?.href;
    note=complete?'Đã quét hết lịch sử hiện có.':'Còn trang lịch sử; nhấn đồng bộ ở lượt sau để tiếp tục.';
    if(nextCursor) await env.DB.prepare('UPDATE wallet_sync_state SET oldest_paging_token=?,updated_at=CURRENT_TIMESTAMP WHERE wallet_id=?').bind(nextCursor,id).run();
  } else {
    const cursor=state?.newest_paging_token||'';
    if(!cursor) {
      let pageUrl=`/accounts/${encodeURIComponent(wallet.address)}/effects?limit=${PAGE_SIZE}&order=desc`;
      const collected=[]; let pages=0, newest='';
      while(pageUrl && collected.length<limit && pages<Math.min(MAX_PAGES_PER_SYNC,Math.ceil(limit/PAGE_SIZE))) {
        const page=await horizon(pageUrl,5,env), arr=page?._embedded?.records;
        if(!Array.isArray(arr)) throw new Error('Pi Horizon effects trả về dữ liệu không hợp lệ.');
        if(!arr.length) break;
        for(const e of arr){collected.push(e);const t=String(e.paging_token||'');if(t&&(!newest||compareToken(t,newest)>0))newest=t;}
        pageUrl=page?._links?.next?.href||''; pages++;
        const maxPages=Math.max(1,Math.min(MAX_PAGES_PER_SYNC,Math.ceil(limit/PAGE_SIZE)));
        const progress=Math.min(78,68+Math.floor((pages/maxPages)*10));
        await setWalletSyncProgress(env,id,progress,'history',`Đã tải ${collected.length}/${limit} biến động lịch sử.`);
        if(arr.length<PAGE_SIZE) break;
      }
      records=collected.slice(0,limit).reverse(); nextCursor=newest;
      complete=collected.length<limit || !pageUrl;
      note=complete?'Đã tải hết lịch sử trong phạm vi yêu cầu.':'Đã tải một phần lịch sử ban đầu; phạm vi được giới hạn theo cài đặt ví.';
    } else {
      path=`/accounts/${encodeURIComponent(wallet.address)}/effects?limit=${PAGE_SIZE}&order=asc&cursor=${encodeURIComponent(cursor)}`;
      const page=await horizon(path,5,env); records=page?._embedded?.records;
      if(!Array.isArray(records)) throw new Error('Pi Horizon effects trả về dữ liệu không hợp lệ.');
      await setWalletSyncProgress(env,id,78,'history',`Đã tải ${records.length} biến động mới.`);
      nextCursor=records.length?String(records[records.length-1].paging_token||cursor):cursor;
      complete=records.length<PAGE_SIZE;
      note=records.length>=PAGE_SIZE?'Đã lấy một trang giao dịch mới; sẽ tiếp tục ở lượt đồng bộ kế tiếp.':'Đã cập nhật đến giao dịch mới nhất.';
    }
    if(nextCursor) await env.DB.prepare('UPDATE wallet_sync_state SET newest_paging_token=?,updated_at=CURRENT_TIMESTAMP WHERE wallet_id=?').bind(nextCursor,id).run();
  }
  const inserted=await storeEffects(env,wallet,records);
  await setWalletSyncProgress(env,id,80,'history_saved',`Đã lưu ${inserted} biến động mới; tổng số đã quét ${records.length}.`);
  // Preserve all existing history rows. history_limit controls initial fetch/display scope, never deletes stored history.
  return {inserted,scanned:records.length,complete,note};
}
async function ensureEnrichState(env) {
  // Additive helper table: does not alter or delete any existing wallet/history data.
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS wallet_history_enrich_state (
    wallet_id INTEGER PRIMARY KEY,
    last_id INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )`).run();

  // Version the scan algorithm; v2.4.4 uses oldest-first selection and ignores the saved cursor for automatic runs.
  const columns = await env.DB.prepare('PRAGMA table_info(wallet_history_enrich_state)').all();
  if (!(columns.results || []).some(column => column.name === 'scan_version')) {
    await env.DB.prepare('ALTER TABLE wallet_history_enrich_state ADD COLUMN scan_version INTEGER NOT NULL DEFAULT 0').run();
  }

  // Per-row retry tracking prevents permanently unavailable counterparties from
  // monopolizing every enrichment cycle. All changes are additive and preserve history.
  const historyColumns = await env.DB.prepare('PRAGMA table_info(wallet_history)').all();
  const existing = new Set((historyColumns.results || []).map(column => column.name));
  if (!existing.has('enrich_attempts')) {
    await env.DB.prepare('ALTER TABLE wallet_history ADD COLUMN enrich_attempts INTEGER NOT NULL DEFAULT 0').run();
  }
  if (!existing.has('enrich_last_attempt_at')) {
    await env.DB.prepare('ALTER TABLE wallet_history ADD COLUMN enrich_last_attempt_at TEXT').run();
  }
  if (!existing.has('enrich_status')) {
    await env.DB.prepare("ALTER TABLE wallet_history ADD COLUMN enrich_status TEXT NOT NULL DEFAULT ''").run();
  }
}

async function enrichHistoryRows(env,wallet,limit=5,afterId=null,priority='oldest') {
  const batchLimit=Math.max(1,Math.min(10,Math.floor(Number(limit)||5)));
  const automatic=afterId===null || afterId===undefined;
  await ensureEnrichState(env);
  // Automatic Cron processing always starts at the oldest eligible row.
  // last_id is retained only as telemetry/backward compatibility, never as a
  // filter. Explicit afterId remains available for manual paginated requests.
  const cursor=automatic?0:Math.max(0,Math.floor(Number(afterId)||0));
  const newest=priority==='newest';
  const cursorOperator=newest && cursor>0?'<':'>';
  const cursorEnabled=cursor>0;
  const stmt=env.DB.prepare(`SELECT id,effect_id,effect_type,effect_operation_transaction_json FROM wallet_history
    WHERE wallet_id=? AND (${cursorEnabled?`id ${cursorOperator} ?`:'1=1'}) AND (
      COALESCE(tx_hash,'')='' OR COALESCE(ledger,0)<=0 OR
      ((COALESCE(from_address,'')='' OR COALESCE(to_address,'' )='')
        AND COALESCE(enrich_status,'')<>'address_unavailable')
    ) AND (${ENRICH_RETRY_SQL})
      AND COALESCE(effect_operation_transaction_json,'')<>''
    ORDER BY id ${newest?'DESC':'ASC'} LIMIT ?`);
  const rows=cursorEnabled?await stmt.bind(wallet.id,cursor,batchLimit).all():await stmt.bind(wallet.id,batchLimit).all();
  const items=rows.results||[];
  const wrapped=false;

  let updated=0,failed=0,lastId=cursor;
  const errors=[];
  for(const row of items) {
    lastId=Number(row.id)||lastId;
    let stage='parse';
    try {
      let raw;
      try {
        raw=JSON.parse(row.effect_operation_transaction_json||'{}');
      } catch {
        throw new Error('JSON Effect lưu trong cơ sở dữ liệu không hợp lệ.');
      }
      if(!raw || typeof raw!=='object' || Array.isArray(raw)) {
        throw new Error('Cấu trúc Effect lưu trong cơ sở dữ liệu không hợp lệ.');
      }

      const effect=raw.effect||{};
      let op=raw.operation||null, tx=raw.transaction||null;
      const fetchWarnings=[];
      const opHref=effect?._links?.operation?.href;
      const effectTxHref=effect?._links?.transaction?.href;
      stage='fetch_operation';
      if(!op && opHref) {
        try { op=await horizonAbsolute(horizonHref(opHref,env),2,env); }
        catch(err) { fetchWarnings.push('Operation: '+String(err?.message||err).slice(0,180)); }
      }
      // Some Horizon deployments expose the transaction link on the Effect itself,
      // while others expose it only through the Operation.
      const txHref=op?._links?.transaction?.href||effectTxHref;
      let hash=String(op?.transaction_hash||tx?.hash||tx?.id||effect?.transaction_hash||'');
      if(!hash && txHref) {
        try { const u=new URL(horizonHref(txHref,env)); hash=decodeURIComponent(u.pathname.split('/').filter(Boolean).pop()||''); }
        catch {}
      }
      stage='fetch_transaction';
      if(!tx && txHref) {
        try { tx=await horizonAbsolute(horizonHref(txHref,env),2,env); }
        catch(err) { fetchWarnings.push('Transaction link: '+String(err?.message||err).slice(0,180)); }
      }
      // Fallback to the canonical transaction endpoint when the link was absent
      // or did not return a transaction object.
      if(!tx && hash) {
        try { tx=await horizon(`/transactions/${encodeURIComponent(hash)}`,2,env); }
        catch(err) { fetchWarnings.push('Transaction lookup: '+String(err?.message||err).slice(0,180)); }
      }

      // Use the strongest fields available across Effect, Operation and Transaction.
      // For account_credited/account_debited, Effect.account is the monitored wallet,
      // not the counterparty. The counterparty comes from Operation/Transaction.
      const finalHash=String(tx?.hash||tx?.id||op?.transaction_hash||effect?.transaction_hash||hash||'');
      const operationType=String(op?.type||'');
      const effectType=String(row.effect_type||'');
      let from=String(op?.from||op?.funder||op?.source_account||tx?.source_account||effect?.from||'');
      let to=String(op?.to||op?.destination||op?.into||effect?.to||'');
      // Horizon uses different field names for account creation and account merge.
      if(operationType==='create_account') {
        from=from||String(op?.funder||op?.source_account||'');
        to=to||String(op?.account||'');
      } else if(operationType==='account_merge') {
        from=from||String(op?.account||op?.source_account||'');
        to=to||String(op?.into||'');
      }
      const effectAccount=String(effect?.account||'');
      if(effectType==='account_credited') to=to||effectAccount;
      if(effectType==='account_debited') from=from||effectAccount;
      const ledger=Number(tx?.ledger||op?.ledger||effect?.ledger||0);
      const fee=Number.parseInt(tx?.fee_charged||op?.fee_charged||'',10);
      const memoType=String(tx?.memo_type||'');
      const memo=tx?.memo===undefined?'':String(tx.memo);
      const source=String(op?.source_account||tx?.source_account||effect?.account||wallet.address);
      const assetType=String(effect?.asset_type||op?.asset_type||'');
      const assetCode=String(effect?.asset_code||op?.asset_code||(assetType==='native'?'PI':''));
      const assetIssuer=String(effect?.asset_issuer||op?.asset_issuer||'');

      // Persist every field that is available. Some Horizon effects do not
      // expose a counterparty or even an Operation link; that must not block
      // saving a known ledger/hash/address or stop later rows in the batch.
      const missing=[];
      if(!finalHash) missing.push('transaction_hash');
      if(!(ledger>0)) missing.push('ledger');
      if(!from || !to) missing.push('counterparty_address');
      const addressUnavailable = missing.includes('counterparty_address') && fetchWarnings.length===0 && !['account_credited','account_debited'].includes(effectType);
      const merged=j({effect,operation:op,transaction:tx});
      stage='update_wallet_history';
      await env.DB.prepare(`UPDATE wallet_history SET
        asset_type=CASE WHEN ?<>'' THEN ? ELSE asset_type END,
        asset_code=CASE WHEN ?<>'' THEN ? ELSE asset_code END,
        asset_issuer=CASE WHEN ?<>'' THEN ? ELSE asset_issuer END,
        from_address=CASE WHEN ?<>'' THEN ? ELSE from_address END,
        to_address=CASE WHEN ?<>'' THEN ? ELSE to_address END,
        source_account=CASE WHEN ?<>'' THEN ? ELSE source_account END,
        ledger=CASE WHEN ?>0 THEN ? ELSE ledger END,
        fee_stroops=CASE WHEN ?>=0 THEN ? ELSE fee_stroops END,
        memo_type=CASE WHEN ?<>'' THEN ? ELSE memo_type END,
        memo=CASE WHEN ?<>'' THEN ? ELSE memo END,
        tx_hash=CASE WHEN ?<>'' THEN ? ELSE tx_hash END,
        effect_operation_transaction_json=?,
        enrich_attempts=COALESCE(enrich_attempts,0)+1,
        enrich_last_attempt_at=CURRENT_TIMESTAMP,
        enrich_status=?
        WHERE id=? AND wallet_id=?`).bind(
          assetType,assetType,assetCode,assetCode,assetIssuer,assetIssuer,
          from,from,to,to,source,source,ledger,ledger,Number.isFinite(fee)?fee:-1,Number.isFinite(fee)?fee:-1,
          memoType,memoType,memo,memo,finalHash,finalHash,merged,missing.length?(addressUnavailable?'address_unavailable':'partial'):'complete',row.id,wallet.id).run();

      // Update only an existing companion row; do not create duplicate effects.
      stage='update_wallet_effects';
      await env.DB.prepare(`UPDATE wallet_effects SET
        asset_type=CASE WHEN ?<>'' THEN ? ELSE asset_type END,
        asset_code=CASE WHEN ?<>'' THEN ? ELSE asset_code END,
        asset_issuer=CASE WHEN ?<>'' THEN ? ELSE asset_issuer END,
        from_address=CASE WHEN ?<>'' THEN ? ELSE from_address END,
        to_address=CASE WHEN ?<>'' THEN ? ELSE to_address END,
        source_account=CASE WHEN ?<>'' THEN ? ELSE source_account END,
        ledger=CASE WHEN ?>0 THEN ? ELSE ledger END,
        fee_charged=CASE WHEN ?<>'' THEN ? ELSE fee_charged END,
        memo_type=CASE WHEN ?<>'' THEN ? ELSE memo_type END,
        memo=CASE WHEN ?<>'' THEN ? ELSE memo END,
        tx_hash=CASE WHEN ?<>'' THEN ? ELSE tx_hash END,
        operation_json=CASE WHEN ?<>'' THEN ? ELSE operation_json END,
        transaction_json=CASE WHEN ?<>'' THEN ? ELSE transaction_json END
        WHERE wallet_id=? AND effect_id=?`).bind(
          assetType,assetType,assetCode,assetCode,assetIssuer,assetIssuer,
          from,from,to,to,source,source,ledger,ledger,
          Number.isFinite(fee)?String(fee):'',Number.isFinite(fee)?String(fee):'',
          memoType,memoType,memo,memo,finalHash,finalHash,j(op),j(op),j(tx),j(tx),wallet.id,row.effect_id||'').run();
      updated++;
      if(missing.length || fetchWarnings.length) {
        errors.push({id:Number(row.id)||0,effect_id:String(row.effect_id||''),stage:addressUnavailable?'address_unavailable':'partial',missing,warnings:fetchWarnings});
      }
    } catch(e) {
      failed++;
      try {
        await env.DB.prepare(`UPDATE wallet_history SET
          enrich_attempts=COALESCE(enrich_attempts,0)+1,
          enrich_last_attempt_at=CURRENT_TIMESTAMP,
          enrich_status='error'
          WHERE id=? AND wallet_id=?`).bind(row.id,wallet.id).run();
      } catch (trackingError) {
        console.warn('[PiMonitor] Could not record enrichment retry state', String(trackingError?.message||trackingError));
      }
      errors.push({id:Number(row.id)||0,effect_id:String(row.effect_id||''),stage,error:String(e?.message||e||'Unknown error').slice(0,300)});
    }
  }

  if(automatic) {
    // Keep the last processed ID for diagnostics only. It is not used to skip
    // older pending rows; every Cron run selects oldest-first with retry backoff.
    await env.DB.prepare(`INSERT INTO wallet_history_enrich_state(wallet_id,last_id,updated_at,scan_version)
      VALUES(?,?,CURRENT_TIMESTAMP,6)
      ON CONFLICT(wallet_id) DO UPDATE SET
        last_id=excluded.last_id,
        scan_version=6,
        updated_at=CURRENT_TIMESTAMP`)
      .bind(wallet.id,lastId).run();
  }
  return {processed:items.length,updated,failed,errors,next_after_id:items.length?lastId:null,has_more:items.length===batchLimit,wrapped};
}

async function storeEffects(env,wallet,effects) {
  if(!effects.length) return 0;
  const pending=[];
  for(const e of effects) {
    const eid=String(e.id||e.paging_token||''); if(!eid) continue;
    const exists=await env.DB.prepare('SELECT 1 AS ok FROM wallet_history WHERE wallet_id=? AND effect_id=?').bind(wallet.id,eid).first();
    if(!exists) pending.push(e);
  }
  if(!pending.length) return 0;
  // IMPORTANT: Do not fetch Operation/Transaction for every new Effect here.
  // That created hundreds of outbound subrequests in one Worker invocation and
  // exhausted Cloudflare's subrequest quota. Store the Effect payload first;
  // enrichHistoryRows() will fetch details in a small, bounded batch afterward.
  let inserted=0, batch=[];
  for(const e of pending) {
    const eid=String(e.id||e.paging_token||''), type=String(e.type||''), amount=signedAmount(e);
    const created=String(e.created_at||''), local=created?vnTime(created):'';
    const fee=Number.parseInt(e.fee_charged||'',10);
    const memoType=String(e.memo_type||''), memo=e.memo===undefined?'':String(e.memo);
    const assetType=String(e.asset_type||''), code=String(e.asset_code||''), issuer=String(e.asset_issuer||'');
    const hash=String(e.transaction_hash||'');
    const raw=j({effect:e,operation:null,transaction:null});
    batch.push(env.DB.prepare(`INSERT OR IGNORE INTO wallet_history(wallet_id,time_vn,time_utc,change_type,effect_type,asset_amount,fee_stroops,from_address,to_address,source_account,ledger,memo_type,memo,tx_hash,effect_id,effect_operation_transaction_json,asset_type,asset_code,asset_issuer,paging_token) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(wallet.id,local,created,effectLabel(type),type,amount,Number.isFinite(fee)?fee:null,'','',String(e.account||wallet.address),Number(e.ledger||0),memoType,memo,hash,eid,raw,assetType,code,issuer,String(e.paging_token||'')));
    batch.push(env.DB.prepare(`INSERT OR IGNORE INTO wallet_effects(wallet_id,effect_id,paging_token,created_at,effect_type,effect_label,amount,asset_type,asset_code,asset_issuer,fee_charged,from_address,to_address,source_account,ledger,memo_type,memo,tx_hash,operation_json,transaction_json,created_at_local) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(wallet.id,eid,String(e.paging_token||''),created,type,effectLabel(type),amount,assetType,code,issuer,Number.isFinite(fee)?String(fee):'', '', '',String(e.account||wallet.address),Number(e.ledger||0),memoType,memo,hash,'','',local));
    if(batch.length>=MAX_BATCH) {
      const r=await env.DB.batch(batch);
      inserted+=r.filter(z=>Number(z.meta?.changes||0)>0).length;
      batch=[];
    }
  }
  if(batch.length) {
    const r=await env.DB.batch(batch);
    inserted+=r.filter(z=>Number(z.meta?.changes||0)>0).length;
  }
  return Math.floor(inserted/2);
}

export function horizonBase(env={}) {
  const network=String(env.PI_NETWORK||'mainnet').trim().toLowerCase();
  if(network==='mainnet')return HORIZON_MAINNET;
  if(network==='testnet')return HORIZON_TESTNET;
  throw new Error('PI_NETWORK chỉ chấp nhận mainnet hoặc testnet.');
}
export function horizonHref(href,env={}) {
  const base=new URL(horizonBase(env));
  const u=new URL(String(href||''),base);
  if(u.origin!==base.origin) throw new Error('Liên kết Horizon không thuộc mạng Pi đã cấu hình.');
  return u.toString();
}
async function horizon(path,maxAttempts=5,env={}) {
  const base=horizonBase(env);
  return horizonAbsolute(path.startsWith('http')?path:base+path,maxAttempts,env);
}
async function horizonAbsolute(url,maxAttempts=5,env={}) {
  const base=new URL(horizonBase(env));
  const target=new URL(String(url||''),base);
  if(target.origin!==base.origin)throw new Error('Yêu cầu Horizon không thuộc mạng Pi đã cấu hình.');
  let last;
  const attempts=Math.max(1,Math.min(5,Math.floor(Number(maxAttempts)||5)));
  for(let attempt=0;attempt<attempts;attempt++) {
    try {
      const r=await fetch(target.toString(),{headers:{Accept:'application/json'}});
      if(r.status===404) throw new Error('Không tìm thấy dữ liệu trên Pi Mainnet (HTTP 404).');
      if(r.ok){try{return await r.json();}catch{throw new Error('Pi Horizon trả về JSON không hợp lệ.');}}
      const body=(await r.text()).slice(0,350); last=new Error(`Pi Horizon HTTP ${r.status}: ${body}`);
      if(r.status!==429&&r.status<500) throw last;
    } catch(e){last=e;if(!/HTTP 429|HTTP 5\d\d|fetch failed|network/i.test(String(e.message||e))) throw e;}
    if(attempt<attempts-1) await new Promise(resolve=>setTimeout(resolve,Math.min(5000,400*2**attempt)));
  }
  throw last||new Error('Không thể kết nối Pi Horizon.');
}
async function horizonRecords(path,maxPages=20,env={}){let url=path,out=[],seen=new Set(),n=0;while(url&&n<maxPages&&!seen.has(url)){seen.add(url);const p=await horizon(url,5,env),a=p?._embedded?.records;if(!Array.isArray(a))throw new Error('Dữ liệu phân trang Pi Horizon không hợp lệ.');out.push(...a);n++;url=p?._links?.next?.href||'';if(a.length<PAGE_SIZE)break;}return out;}
async function verifyPiAccessToken(accessToken) {
  // Pi Platform verifies the token; never trust UID/username sent by the browser.
  const response = await fetch((env.PI_SANDBOX === 'true' ? 'https://api.testnet.minepi.com/v2/me' : 'https://api.minepi.com/v2/me'), {
    method: 'GET',
    headers: { Authorization: 'Bearer ' + accessToken, Accept: 'application/json' }
  });
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  const uid = String(data?.uid || '').trim();
  const username = String(data?.username || '').trim();
  if (!uid || uid.length > 200 || !username || username.length > 100) return null;
  return { uid, username };
}
function bearerToken(request) {
  const header = request.headers.get('Authorization') || '';
  return header.startsWith('Bearer ') ? header.slice(7).trim() : '';
}
async function sha256Hex(value) {
  const bytes = new TextEncoder().encode(String(value));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
}
async function createPiSession(env, uid) {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  const token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
  const hash = await sha256Hex(token);
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  await env.DB.prepare('INSERT INTO pi_auth_sessions(session_hash,uid,expires_at,created_at) VALUES(?,?,?,CURRENT_TIMESTAMP)')
    .bind(hash, uid, expiresAt).run();
  return token;
}
async function consumeAdminAuthFailure(env,request){
  const ip=String(request.headers.get('CF-Connecting-IP')||'').trim();
  // Rate-limit invalid bearer credentials on protected Center/legacy Admin routes.
  // Use a separate hashed namespace so invalid credentials cannot consume the Pi-login bucket.
  if(!ip||ip.length>128)return {allowed:true,skipped:true,retryAfterSeconds:0};
  const ipHash=await sha256Hex('admin-auth:'+ip);
  const row=await env.DB.prepare(`INSERT INTO pi_auth_login_rate_limits(ip_hash,window_started_at,attempt_count,updated_at)
    VALUES(?,CURRENT_TIMESTAMP,1,CURRENT_TIMESTAMP)
    ON CONFLICT(ip_hash) DO UPDATE SET
      window_started_at=CASE WHEN pi_auth_login_rate_limits.window_started_at<=datetime('now','-10 minutes') THEN CURRENT_TIMESTAMP ELSE pi_auth_login_rate_limits.window_started_at END,
      attempt_count=CASE WHEN pi_auth_login_rate_limits.window_started_at<=datetime('now','-10 minutes') THEN 1 ELSE pi_auth_login_rate_limits.attempt_count+1 END,
      updated_at=CURRENT_TIMESTAMP
    RETURNING attempt_count,window_started_at`).bind(ipHash).first();
  const attempts=Number(row?.attempt_count||0);
  const wait=await env.DB.prepare("SELECT MAX(1,600-(unixepoch('now')-unixepoch(?))) AS seconds").bind(row?.window_started_at||new Date().toISOString()).first();
  return {allowed:attempts<=10,retryAfterSeconds:Math.max(1,Number(wait?.seconds||600))};
}
async function consumePiLoginAttempt(env,request){
  const ip=String(request.headers.get('CF-Connecting-IP')||'').trim();
  // Cloudflare always supplies CF-Connecting-IP in production. Skip only in local runtimes
  // where no trusted edge address is available; never trust X-Forwarded-For from clients.
  if(!ip||ip.length>128)return {allowed:true,skipped:true,retryAfterSeconds:0};
  const ipHash=await sha256Hex(ip);
  const row=await env.DB.prepare(`INSERT INTO pi_auth_login_rate_limits(ip_hash,window_started_at,attempt_count,updated_at)
    VALUES(?,CURRENT_TIMESTAMP,1,CURRENT_TIMESTAMP)
    ON CONFLICT(ip_hash) DO UPDATE SET
      window_started_at=CASE WHEN pi_auth_login_rate_limits.window_started_at<=datetime('now','-10 minutes') THEN CURRENT_TIMESTAMP ELSE pi_auth_login_rate_limits.window_started_at END,
      attempt_count=CASE WHEN pi_auth_login_rate_limits.window_started_at<=datetime('now','-10 minutes') THEN 1 ELSE pi_auth_login_rate_limits.attempt_count+1 END,
      updated_at=CURRENT_TIMESTAMP
    RETURNING attempt_count,window_started_at`).bind(ipHash).first();
  const attempts=Number(row?.attempt_count||0);
  const wait=await env.DB.prepare("SELECT MAX(1,600-(unixepoch('now')-unixepoch(?))) AS seconds").bind(row?.window_started_at||new Date().toISOString()).first();
  return {allowed:attempts<=10,retryAfterSeconds:Math.max(1,Number(wait?.seconds||600))};
}
async function getMemberPlanLimits(env,uid){
  const member=await env.DB.prepare("SELECT plan_code FROM pi_auth_members WHERE uid=? AND role='member'").bind(uid).first();
  if(!member)return null;
  const billing=await env.DB.prepare('SELECT plan_code,expires_at FROM pi_subscriptions WHERE uid=?').bind(uid).first();
  const billingManaged=!!billing;
  const billingActive=billingManaged&&billing.plan_code==='BASIC'&&billing.expires_at&&Date.parse(billing.expires_at)>Date.now();
  const planCode=billingManaged?(billingActive?'BASIC':'FREE'):(String(member.plan_code||'FREE').trim().toUpperCase()||'FREE');
  const plan=await env.DB.prepare('SELECT wallet_limit,history_limit FROM plans WHERE plan_code=?').bind(planCode).first();
  // Billing subscriptions override the legacy manual plan assignment; an expired BASIC returns to FREE.
  return {plan_code:planCode,wallet_limit:Math.max(0,Number(plan?.wallet_limit??1)),history_limit:Math.max(1,Number(plan?.history_limit??400)),configured:!!plan};
}
async function getMemberWalletAssignmentCount(env,uid){
  const row=await env.DB.prepare('SELECT COUNT(*) AS count FROM pi_member_wallet_access WHERE uid=?').bind(uid).first();
  return Number(row?.count||0);
}
async function getPlanWalletOverLimitMembers(env,planCode,walletLimit){
  const rows=await env.DB.prepare(`SELECT m.uid,m.username,COUNT(a.wallet_id) AS assigned_wallet_count
    FROM pi_auth_members m LEFT JOIN pi_member_wallet_access a ON a.uid=m.uid
    WHERE m.role='member' AND UPPER(COALESCE(m.plan_code,'FREE'))=?
    GROUP BY m.uid,m.username HAVING COUNT(a.wallet_id)>?
    ORDER BY assigned_wallet_count DESC,m.username LIMIT 25`).bind(planCode,walletLimit).all();
  return rows.results||[];
}
async function readPiSession(request, env) {
  const token = bearerToken(request);
  if (!token || token.length > 256) return null;
  if (isValidAdminKeyToken(token,env)) return {uid:null,username:'Quản trị ADMIN_KEY',role:'admin',status:'active',is_legacy_admin_key:true};
  const hash = await sha256Hex(token);
  const session = await env.DB.prepare(`SELECT s.uid,s.expires_at,m.username,m.role,m.status
    FROM pi_auth_sessions s INNER JOIN pi_auth_members m ON m.uid=s.uid
    WHERE s.session_hash=? AND s.revoked_at IS NULL
      AND s.expires_at > strftime('%Y-%m-%dT%H:%M:%fZ','now')
      AND m.status='active'`).bind(hash).first();
  if (session) return session;
  const limit=await consumeAdminAuthFailure(env,request);
  if(!limit.allowed){const e=new Error('Quá nhiều lần thử thông tin xác thực. Vui lòng chờ trước khi thử lại.');Object.assign(e,{status:429});throw e;}
  return null;
}
const FEATURE_FLAG_DEFAULTS={support_tickets:true,wallet_reports:true,staff_team_management:true,scheduled_wallet_sync:true,telegram_delivery:true,web_push_delivery:false};
async function isFeatureFlagEnabled(env,key){
  if(!Object.prototype.hasOwnProperty.call(FEATURE_FLAG_DEFAULTS,key))return false;
  const row=await env.DB.prepare('SELECT setting_value FROM app_settings WHERE setting_key=?').bind('feature_flag_'+key).first();
  return row?['true','1','yes'].includes(String(row.setting_value||'').trim().toLowerCase()):FEATURE_FLAG_DEFAULTS[key];
}
async function isMaintenanceModeEnabled(env) {
  const row = await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='maintenance_mode'").first();
  return ['true','1','yes'].includes(String(row?.setting_value||'').trim().toLowerCase());
}
function isValidAdminKeyToken(token,env){if(!env.ADMIN_KEY||token.length!==env.ADMIN_KEY.length)return false;let diff=0;for(let i=0;i<token.length;i++)diff|=token.charCodeAt(i)^env.ADMIN_KEY.charCodeAt(i);return diff===0;}
async function authorize(req,env){if(!env.ADMIN_KEY)return error('Worker chưa cấu hình Secret ADMIN_KEY.',503);const h=req.headers.get('Authorization')||'',v=h.startsWith('Bearer ')?h.slice(7).trim():'';if(isValidAdminKeyToken(v,env))return null;if(v){const limit=await consumeAdminAuthFailure(env,req);if(!limit.allowed){const e=new Error('Quá nhiều lần thử thông tin xác thực. Vui lòng chờ trước khi thử lại.');Object.assign(e,{status:429});throw e;}}return error('Không có quyền truy cập. ADMIN_KEY không hợp lệ.',401);}
async function readJson(req){try{const x=await req.json();if(!x||typeof x!=='object'||Array.isArray(x))throw 0;return x;}catch{const e=new Error('Nội dung yêu cầu phải là JSON hợp lệ.');Object.assign(e,{status:400});throw e;}}
function validAddress(s){return /^G[A-Z2-7]{55}$/.test(s||'');}
function clean(s,n){return String(s||'').trim().slice(0,n);}
function historyMode(v){return String(v||'').toLowerCase()==='partial'?'partial':'all';}
async function configuredDefaultHistoryLimit(env){
 const row=await env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='default_history_limit'").first();
 const value=Number(row?.setting_value);
 return Number.isSafeInteger(value)&&value>=1&&value<=MAX_LIMIT?value:DEFAULT_LIMIT;
}
function historyLimit(v){const n=Math.floor(Number(v||DEFAULT_LIMIT));return Math.max(1,Math.min(MAX_LIMIT,Number.isFinite(n)?n:DEFAULT_LIMIT));}
function j(v){try{return v==null?'':JSON.stringify(v);}catch{return '';}}
function unlockAt(ps){const a=[];const walk=p=>{if(!p||typeof p!=='object')return;if(p.abs_before)a.push(String(p.abs_before));if(p.not)walk(p.not);(p.and||[]).forEach(walk);(p.or||[]).forEach(walk);};(ps||[]).forEach(walk);return a.join(' | ');}
function signedAmount(e){const n=Number(e.amount??e.starting_balance??0);if(e.type==='account_debited')return -Math.abs(n);if(['account_credited','account_created'].includes(e.type))return Math.abs(n);return n;}
function effectLabel(t){return ({account_credited:'Nhận tài sản',account_debited:'Chuyển tài sản',account_created:'Khởi tạo ví',claimable_balance_created:'Tạo khoản khóa',claimable_balance_claimed:'Nhận khoản khóa',trade:'Giao dịch',offer_created:'Tạo lệnh',offer_removed:'Xóa lệnh',offer_updated:'Cập nhật lệnh'})[t]||t||'Biến động';}
function compareToken(a,b){a=String(a||'');b=String(b||'');if(/^\d+$/.test(a)&&/^\d+$/.test(b)){a=a.replace(/^0+(?=\d)/,'');b=b.replace(/^0+(?=\d)/,'');return a.length===b.length?(a===b?0:a<b?-1:1):a.length<b.length?-1:1;}return a.localeCompare(b);}
function vnTime(s){const d=new Date(s);if(!Number.isFinite(d.getTime()))return '';return new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(d).replace(',','');}
function cors(){return {'Access-Control-Allow-Origin':'*','Access-Control-Allow-Methods':'GET,POST,PATCH,DELETE,OPTIONS','Access-Control-Allow-Headers':'Content-Type,Authorization,Idempotency-Key','Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};}
function json(x,status=200){return new Response(JSON.stringify(x,null,2),{status,headers:cors()});}
function error(s,status=400){return json({success:false,error:String(s).slice(0,1800)},status);}