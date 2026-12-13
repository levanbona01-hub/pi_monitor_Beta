-- Additive idempotency key for ticket replies/notes; existing messages remain valid with NULL keys.
ALTER TABLE pi_support_ticket_messages ADD COLUMN idempotency_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_support_ticket_messages_idempotency
  ON pi_support_ticket_messages(ticket_id,author_uid,idempotency_key)
  WHERE idempotency_key IS NOT NULL;
