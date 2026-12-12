-- Pi Monitor v1.5 RBAC foundation (additive).
-- Requires migrations/0001_pi_auth.sql. Does not alter or delete existing wallet/history data.
-- Roles: one Owner, scoped Admins, Staff, and Members.
-- Authorization must be enforced by the API Worker; frontend visibility is not security.

-- Granular permission catalogue. Codes are stable API authorization identifiers.
CREATE TABLE IF NOT EXISTS pi_auth_permissions (
  permission_code TEXT PRIMARY KEY,
  resource TEXT NOT NULL,
  action TEXT NOT NULL,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(resource, action)
);

INSERT OR IGNORE INTO pi_auth_permissions(permission_code,resource,action,description) VALUES
 ('system.view','system','view','View non-secret system status'),
 ('system.configure','system','configure','Change system configuration'),
 ('members.view','members','view','View member profiles within granted scope'),
 ('members.manage','members','manage','Update member status and profile within granted scope'),
 ('members.approve','members','approve','Approve member activation'),
 ('staff.view','staff','view','View staff profiles'),
 ('staff.manage','staff','manage','Create, update, suspend and assign staff'),
 ('wallets.view','wallets','view','View wallet data within granted scope'),
 ('wallets.manage','wallets','manage','Manage wallet tracking within granted scope'),
 ('nodes.view','nodes','view','View Node data within granted scope'),
 ('nodes.manage','nodes','manage','Manage Node resources within granted scope'),
 ('plans.view','plans','view','View plans and entitlements'),
 ('plans.manage','plans','manage','Manage plans and entitlement configuration'),
 ('payments.view','payments','view','View payment records within granted scope'),
 ('payments.reconcile','payments','reconcile','Request or perform payment reconciliation as authorized'),
 ('payments.refund_approve','payments','refund_approve','Approve eligible refund cases'),
 ('notifications.view','notifications','view','View notification records within granted scope'),
 ('notifications.manage','notifications','manage','Manage notification templates and settings'),
 ('tickets.view','tickets','view','View assigned or scoped support tickets'),
 ('tickets.manage','tickets','manage','Work on assigned or scoped support tickets'),
 ('reports.view','reports','view','View reports within granted scope'),
 ('reports.export','reports','export','Export permitted reports'),
 ('audit.view','audit','view','View audit records'),
 ('privacy.manage','privacy','manage','Process privacy requests within authorized workflow');

-- A single Owner is enforced at database level. Owner is not a self-assignable role.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_auth_single_owner
  ON pi_auth_members(role) WHERE role = 'owner';

-- Optional secondary staff roles; the primary role remains 'staff' in pi_auth_members.
CREATE TABLE IF NOT EXISTS pi_auth_staff_roles (
  uid TEXT NOT NULL,
  role_code TEXT NOT NULL,
  granted_by_uid TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(uid, role_code),
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(granted_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);

-- Fine-grained grants. Scope types are enforced again by API code.
-- Examples: global, team, member, wallet, node, ticket.
CREATE TABLE IF NOT EXISTS pi_auth_permission_grants (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  uid TEXT NOT NULL,
  permission_code TEXT NOT NULL,
  effect TEXT NOT NULL CHECK(effect IN ('allow','deny')),
  scope_type TEXT NOT NULL CHECK(scope_type IN ('global','team','member','wallet','node','ticket')),
  scope_id TEXT NOT NULL DEFAULT '*',
  granted_by_uid TEXT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(permission_code) REFERENCES pi_auth_permissions(permission_code),
  FOREIGN KEY(granted_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_grants_subject
  ON pi_auth_permission_grants(uid, permission_code, scope_type, scope_id);
CREATE INDEX IF NOT EXISTS idx_pi_auth_grants_expiry
  ON pi_auth_permission_grants(expires_at);

-- Staff teams support scoped assignment without granting global access.
CREATE TABLE IF NOT EXISTS pi_auth_staff_teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_code TEXT NOT NULL UNIQUE,
  team_name TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_by_uid TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(created_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE TABLE IF NOT EXISTS pi_auth_staff_team_members (
  team_id INTEGER NOT NULL,
  uid TEXT NOT NULL,
  added_by_uid TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY(team_id, uid),
  FOREIGN KEY(team_id) REFERENCES pi_auth_staff_teams(id) ON DELETE CASCADE,
  FOREIGN KEY(uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(added_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_staff_team_members_uid
  ON pi_auth_staff_team_members(uid);

-- Explicit staff-to-member assignment. Staff can only access assigned members
-- unless a separate, explicit permission grant authorizes a broader scope.
CREATE TABLE IF NOT EXISTS pi_auth_staff_member_assignments (
  staff_uid TEXT NOT NULL,
  member_uid TEXT NOT NULL,
  assigned_by_uid TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  expires_at TEXT,
  PRIMARY KEY(staff_uid, member_uid),
  CHECK(staff_uid <> member_uid),
  FOREIGN KEY(staff_uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(member_uid) REFERENCES pi_auth_members(uid) ON DELETE CASCADE,
  FOREIGN KEY(assigned_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_staff_assignments_member
  ON pi_auth_staff_member_assignments(member_uid);

-- Append-only by application policy: no API route for update/delete.
CREATE TABLE IF NOT EXISTS pi_auth_audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  actor_uid TEXT,
  actor_role TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  scope_type TEXT,
  scope_id TEXT,
  request_id TEXT,
  outcome TEXT NOT NULL DEFAULT 'success' CHECK(outcome IN ('success','denied','failed')),
  reason TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(actor_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_auth_audit_created
  ON pi_auth_audit_log(created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_pi_auth_audit_actor
  ON pi_auth_audit_log(actor_uid, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pi_auth_audit_target
  ON pi_auth_audit_log(target_type, target_id, created_at DESC);
