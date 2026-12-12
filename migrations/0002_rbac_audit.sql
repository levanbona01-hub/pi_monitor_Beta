-- Pi Monitor v1.5 additive RBAC foundation. Requires 0001_pi_auth.sql.
-- API Worker must enforce permission + scope on every protected request (default deny).
CREATE TABLE IF NOT EXISTS pi_auth_permissions (
 permission_code TEXT PRIMARY KEY, resource TEXT NOT NULL, action TEXT NOT NULL,
 description TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 UNIQUE(resource, action)
);
INSERT OR IGNORE INTO pi_auth_permissions(permission_code,resource,action,description) VALUES
('system.view','system','view','View system status'),('system.configure','system','configure','Configure system'),
('members.view','members','view','View scoped members'),('members.manage','members','manage','Manage scoped members'),
('members.approve','members','approve','Approve member activation'),('staff.view','staff','view','View staff'),
('staff.manage','staff','manage','Manage staff and assignments'),('wallets.view','wallets','view','View scoped wallets'),
('wallets.manage','wallets','manage','Manage scoped wallet tracking'),('nodes.view','nodes','view','View scoped Nodes'),
('nodes.manage','nodes','manage','Manage scoped Nodes'),('plans.view','plans','view','View plans'),
('plans.manage','plans','manage','Manage plans'),('payments.view','payments','view','View scoped payments'),
('payments.reconcile','payments','reconcile','Reconcile authorized payments'),
('payments.refund_approve','payments','refund_approve','Approve refund cases'),
('notifications.view','notifications','view','View scoped notifications'),
('notifications.manage','notifications','manage','Manage notification settings'),
('tickets.view','tickets','view','View scoped tickets'),('tickets.manage','tickets','manage','Work scoped tickets'),
('reports.view','reports','view','View scoped reports'),('reports.export','reports','export','Export permitted reports'),
('audit.view','audit','view','View audit log'),('privacy.manage','privacy','manage','Process privacy requests');
CREATE TABLE IF NOT EXISTS pi_auth_staff_roles (
 uid TEXT NOT NULL, role_code TEXT NOT NULL, granted_by_uid TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(uid,role_code),
 FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
 FOREIGN KEY(granted_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS pi_auth_permission_grants (
 id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, permission_code TEXT NOT NULL,
 effect TEXT NOT NULL CHECK(effect IN ('allow','deny')),
 scope_type TEXT NOT NULL CHECK(scope_type IN ('global','team','member','wallet','node','ticket')),
 scope_id TEXT NOT NULL DEFAULT '*', granted_by_uid TEXT, reason TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TEXT,
 FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
 FOREIGN KEY(permission_code) REFERENCES pi_auth_permissions(permission_code),
 FOREIGN KEY(granted_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_grants_subject ON pi_auth_permission_grants(uid,permission_code,scope_type,scope_id);
CREATE INDEX IF NOT EXISTS idx_pi_auth_grants_expiry ON pi_auth_permission_grants(expires_at);
CREATE TABLE IF NOT EXISTS pi_auth_staff_teams (
 id INTEGER PRIMARY KEY AUTOINCREMENT, team_code TEXT NOT NULL UNIQUE, team_name TEXT NOT NULL,
 is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)), created_by_uid TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(created_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS pi_auth_staff_team_members (
 team_id INTEGER NOT NULL, uid TEXT NOT NULL, added_by_uid TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(team_id,uid),
 FOREIGN KEY(team_id) REFERENCES pi_auth_staff_teams(id) ON DELETE CASCADE,
 FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
 FOREIGN KEY(added_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_staff_team_members_uid ON pi_auth_staff_team_members(uid);
CREATE TABLE IF NOT EXISTS pi_auth_staff_member_assignments (
 staff_uid TEXT NOT NULL, member_uid TEXT NOT NULL, assigned_by_uid TEXT,
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, expires_at TEXT,
 PRIMARY KEY(staff_uid,member_uid), CHECK(staff_uid <> member_uid),
 FOREIGN KEY(staff_uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
 FOREIGN KEY(member_uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
 FOREIGN KEY(assigned_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_staff_assignments_member ON pi_auth_staff_member_assignments(member_uid);
CREATE TABLE IF NOT EXISTS pi_auth_audit_log (
 id INTEGER PRIMARY KEY AUTOINCREMENT, actor_uid TEXT, actor_role TEXT, action TEXT NOT NULL,
 target_type TEXT, target_id TEXT, scope_type TEXT, scope_id TEXT, request_id TEXT,
 outcome TEXT NOT NULL DEFAULT 'success' CHECK(outcome IN ('success','denied','failed')),
 reason TEXT, before_json TEXT, after_json TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(actor_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_audit_created ON pi_auth_audit_log(created_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_pi_auth_audit_actor ON pi_auth_audit_log(actor_uid,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pi_auth_audit_target ON pi_auth_audit_log(target_type,target_id,created_at DESC);
