-- Free-tier history enrichment lookup index.
-- Additive only: this index does not modify or delete wallet/history records.
-- The predicate uses baseline columns only; retry/status columns are maintained
-- by the Worker and may be added by its compatibility check on older databases.
CREATE INDEX IF NOT EXISTS idx_wallet_history_enrich_candidates
ON wallet_history(wallet_id,id)
WHERE COALESCE(effect_operation_transaction_json,'')<>''
  AND (
    COALESCE(tx_hash,'')='' OR COALESCE(ledger,0)<=0 OR
    COALESCE(from_address,'')='' OR COALESCE(to_address,'')=''
  );
