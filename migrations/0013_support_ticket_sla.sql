-- Additive Support Ticket SLA schema (migration 0013).
-- Existing ticket rows are preserved. SLA policies are configuration, not hard-coded
-- service promises; no default targets are seeded until an Owner configures them.
-- All timestamps are UTC ISO-8601 TEXT, consistent with the existing ticket timestamps.

ALTER TABLE pi_support_tickets ADD COLUMN first_response_due_at TEXT;
ALTER TABLE pi_support_tickets ADD COLUMN resolution_due_at TEXT;
ALTER TABLE pi_support_tickets ADD COLUMN sla_policy_id INTEGER;
ALTER TABLE pi_support_tickets ADD COLUMN sla_breached_at TEXT;

CREATE TABLE IF NOT EXISTS pi_support_ticket_sla_policies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  category TEXT NOT NULL CHECK(category IN ('account','wallet','transaction','technical','other')),
  priority TEXT NOT NULL CHECK(priority IN ('low','normal','high','urgent')),
  first_response_target_minutes INTEGER NOT NULL CHECK(typeof(first_response_target_minutes)='integer' AND first_response_target_minutes > 0),
  resolution_target_minutes INTEGER NOT NULL CHECK(typeof(resolution_target_minutes)='integer' AND resolution_target_minutes > 0),
  pause_on_waiting_member INTEGER NOT NULL DEFAULT 1 CHECK(pause_on_waiting_member IN (0,1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK(is_active IN (0,1)),
  created_by_uid TEXT,
  updated_by_uid TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(category, priority),
  FOREIGN KEY(created_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL,
  FOREIGN KEY(updated_by_uid) REFERENCES pi_auth_members(uid) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_pi_support_tickets_sla_due
  ON pi_support_tickets(status, resolution_due_at, first_response_due_at);
CREATE INDEX IF NOT EXISTS idx_pi_support_ticket_sla_policies_active
  ON pi_support_ticket_sla_policies(is_active, category, priority);

-- Keep a selected policy consistent with the ticket's category and priority.
-- The guards also provide referential integrity for sla_policy_id, which is added
-- to the existing ticket table without rebuilding or copying ticket rows.
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_sla_policy_insert
BEFORE INSERT ON pi_support_tickets
WHEN NEW.sla_policy_id IS NOT NULL
 AND NOT EXISTS (
   SELECT 1 FROM pi_support_ticket_sla_policies p
   WHERE p.id=NEW.sla_policy_id
     AND p.category=NEW.category
     AND p.priority=NEW.priority
 )
BEGIN
  SELECT RAISE(ABORT,'Support ticket SLA policy does not match category and priority');
END;

CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_sla_policy_update
BEFORE UPDATE OF sla_policy_id,category,priority ON pi_support_tickets
WHEN NEW.sla_policy_id IS NOT NULL
 AND NOT EXISTS (
   SELECT 1 FROM pi_support_ticket_sla_policies p
   WHERE p.id=NEW.sla_policy_id
     AND p.category=NEW.category
     AND p.priority=NEW.priority
 )
BEGIN
  SELECT RAISE(ABORT,'Support ticket SLA policy does not match category and priority');
END;

-- Prevent policy edits/deletes from invalidating tickets that already reference them.
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_sla_policy_no_mismatch_update
BEFORE UPDATE OF category,priority ON pi_support_ticket_sla_policies
WHEN EXISTS (
  SELECT 1 FROM pi_support_tickets t
  WHERE t.sla_policy_id=OLD.id
    AND (t.category<>NEW.category OR t.priority<>NEW.priority)
)
BEGIN
  SELECT RAISE(ABORT,'SLA policy is referenced by tickets with a different category or priority');
END;

CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_sla_policy_no_referenced_delete
BEFORE DELETE ON pi_support_ticket_sla_policies
WHEN EXISTS (SELECT 1 FROM pi_support_tickets WHERE sla_policy_id=OLD.id)
BEGIN
  SELECT RAISE(ABORT,'SLA policy is referenced by support tickets');
END;

-- Prevent changing the primary key while tickets still reference the old policy ID.
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_sla_policy_no_referenced_id_change
BEFORE UPDATE OF id ON pi_support_ticket_sla_policies
WHEN NEW.id<>OLD.id
 AND EXISTS (SELECT 1 FROM pi_support_tickets WHERE sla_policy_id=OLD.id)
BEGIN
  SELECT RAISE(ABORT,'SLA policy ID is referenced by support tickets');
END;


-- INSERT OR REPLACE performs an implicit DELETE that may not fire DELETE triggers
-- when recursive_triggers is OFF (SQLite's default). Block replacement/upsert-style
-- inserts for any category/priority policy already referenced by a ticket.
CREATE TRIGGER IF NOT EXISTS trg_pi_support_ticket_sla_policy_no_referenced_replace
BEFORE INSERT ON pi_support_ticket_sla_policies
WHEN EXISTS (
  SELECT 1
  FROM pi_support_ticket_sla_policies p
  JOIN pi_support_tickets t ON t.sla_policy_id=p.id
  WHERE p.category=NEW.category
    AND p.priority=NEW.priority
)
BEGIN
  SELECT RAISE(ABORT,'SLA policy is referenced by support tickets and cannot be replaced');
END;
