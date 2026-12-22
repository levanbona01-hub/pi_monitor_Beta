-- Additive Support Ticket Center. Messages/events are append-only; ticket rows retain lifecycle state.
-- Seed ticket permissions here too: existing D1 databases may already have applied
-- RBAC migration 0002 before ticket permission codes were introduced.
INSERT OR IGNORE INTO pi_auth_permissions(permission_code,resource,action,description) VALUES
  ('tickets.view','tickets','view','View scoped support tickets'),
  ('tickets.manage','tickets','manage','Manage scoped support tickets');

CREATE TABLE IF NOT EXISTS pi_support_tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_number TEXT UNIQUE,
  requester_uid TEXT,
  title TEXT NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
  category TEXT NOT NULL DEFAULT 'other' CHECK(category IN ('account','wallet','transaction','technical','other')),
  priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','assigned','in_progress','waiting_member','waiting_staff','resolved','closed','escalated')),
  assigned_staff_uid TEXT,
  assigned_team_id INTEGER,
  assigned_by_uid TEXT,
  idempotency_key TEXT,
  source TEXT NOT NULL DEFAULT 'dashboard',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  first_response_at TEXT,
  resolved_at TEXT,
  closed_at TEXT,
  last_message_at TEXT,
  last_message_by_uid TEXT,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
  UNIQUE(requester_uid,idempotency_key),
  FOREIGN KEY(requester_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL,
  FOREIGN KEY(assigned_staff_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL,
  FOREIGN KEY(assigned_team_id) REFERENCES pi_auth_staff_teams(id) ON DELETE SET NULL,
  FOREIGN KEY(assigned_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL,
  FOREIGN KEY(last_message_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_support_tickets_requester_updated
  ON pi_support_tickets(requester_uid,updated_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_pi_support_tickets_status_updated
  ON pi_support_tickets(status,updated_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS idx_pi_support_tickets_assignee_status
  ON pi_support_tickets(assigned_staff_uid,status,updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_pi_support_tickets_team_status
  ON pi_support_tickets(assigned_team_id,status,updated_at DESC);
CREATE TABLE IF NOT EXISTS pi_support_ticket_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  author_uid TEXT,
  author_role TEXT NOT NULL CHECK(author_role IN ('owner','admin','staff','member','system')),
  message_type TEXT NOT NULL DEFAULT 'reply' CHECK(message_type IN ('reply','internal_note','system')),
  body TEXT NOT NULL CHECK(length(body) BETWEEN 1 AND 5000),
  idempotency_key TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(ticket_id) REFERENCES pi_support_tickets(id) ON DELETE CASCADE,
  FOREIGN KEY(author_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_support_ticket_messages_ticket_created
  ON pi_support_ticket_messages(ticket_id,created_at,id);
CREATE TABLE IF NOT EXISTS pi_support_ticket_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL,
  actor_uid TEXT,
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY(ticket_id) REFERENCES pi_support_tickets(id) ON DELETE CASCADE,
  FOREIGN KEY(actor_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_pi_support_ticket_events_ticket_created
  ON pi_support_ticket_events(ticket_id,created_at,id);
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_messages_no_update
BEFORE UPDATE ON pi_support_ticket_messages BEGIN
  SELECT RAISE(ABORT,'Support ticket messages are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_messages_no_delete
BEFORE DELETE ON pi_support_ticket_messages BEGIN
  SELECT RAISE(ABORT,'Support ticket messages are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_events_no_update
BEFORE UPDATE ON pi_support_ticket_events BEGIN
  SELECT RAISE(ABORT,'Support ticket events are append-only');
END;
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_events_no_delete
BEFORE DELETE ON pi_support_ticket_events BEGIN
  SELECT RAISE(ABORT,'Support ticket events are append-only');
END;
