-- Additive, idempotent index for per-ticket/per-author reply idempotency.
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_support_ticket_messages_idempotency
  ON pi_support_ticket_messages(ticket_id,author_uid,idempotency_key);
