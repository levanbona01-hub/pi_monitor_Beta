-- Support Ticket SLA pause/resume accounting.
-- Additive only: existing tickets retain all current timestamps and relationships.
ALTER TABLE pi_support_tickets ADD COLUMN sla_paused_at TEXT;
