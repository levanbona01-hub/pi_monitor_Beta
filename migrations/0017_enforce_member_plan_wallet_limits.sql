-- Enforce per-Member Wallet entitlements at the D1 boundary so concurrent/API/legacy writes cannot bypass plan limits.
-- Existing access rows are preserved. Plan downgrades that would exceed the limit are rejected, not silently deleted.
CREATE TRIGGER IF NOT EXISTS trg_member_wallet_limit_insert
BEFORE INSERT ON pi_member_wallet_access
WHEN (SELECT role FROM pi_auth_members WHERE uid=NEW.uid)='member'
 AND (SELECT COUNT(*) FROM pi_member_wallet_access WHERE uid=NEW.uid) >=
     COALESCE((SELECT wallet_limit FROM plans WHERE plan_code=(SELECT plan_code FROM pi_auth_members WHERE uid=NEW.uid)),1)
BEGIN
  SELECT RAISE(ABORT,'MEMBER_WALLET_LIMIT_EXCEEDED');
END;

CREATE TRIGGER IF NOT EXISTS trg_plan_wallet_limit_insert
BEFORE INSERT ON plans
WHEN EXISTS (
  SELECT 1 FROM pi_auth_members m
  WHERE m.role='member' AND UPPER(COALESCE(m.plan_code,'FREE'))=UPPER(NEW.plan_code)
    AND (SELECT COUNT(*) FROM pi_member_wallet_access a WHERE a.uid=m.uid)>NEW.wallet_limit
)
BEGIN
  SELECT RAISE(ABORT,'PLAN_WALLET_LIMIT_BELOW_EXISTING_ASSIGNMENTS');
END;

CREATE TRIGGER IF NOT EXISTS trg_plan_wallet_limit_update
BEFORE UPDATE OF wallet_limit ON plans
WHEN NEW.wallet_limit<OLD.wallet_limit AND EXISTS (
  SELECT 1 FROM pi_auth_members m
  WHERE m.role='member' AND UPPER(COALESCE(m.plan_code,'FREE'))=UPPER(OLD.plan_code)
    AND (SELECT COUNT(*) FROM pi_member_wallet_access a WHERE a.uid=m.uid)>NEW.wallet_limit
)
BEGIN
  SELECT RAISE(ABORT,'PLAN_WALLET_LIMIT_BELOW_EXISTING_ASSIGNMENTS');
END;

CREATE TRIGGER IF NOT EXISTS trg_member_plan_wallet_limit_update
BEFORE UPDATE OF plan_code,role ON pi_auth_members
WHEN NEW.role='member' AND (NEW.plan_code<>OLD.plan_code OR NEW.role<>OLD.role)
 AND (SELECT COUNT(*) FROM pi_member_wallet_access WHERE uid=NEW.uid) >
     COALESCE((SELECT wallet_limit FROM plans WHERE plan_code=NEW.plan_code),1)
BEGIN
  SELECT RAISE(ABORT,'MEMBER_PLAN_WALLET_LIMIT_EXCEEDED');
END;

CREATE TRIGGER IF NOT EXISTS trg_member_wallet_limit_update
BEFORE UPDATE OF uid,wallet_id ON pi_member_wallet_access
WHEN (SELECT role FROM pi_auth_members WHERE uid=NEW.uid)='member'
 AND (SELECT COUNT(*) FROM pi_member_wallet_access
      WHERE uid=NEW.uid AND NOT (uid=OLD.uid AND wallet_id=OLD.wallet_id)) >=
     COALESCE((SELECT wallet_limit FROM plans WHERE plan_code=(SELECT plan_code FROM pi_auth_members WHERE uid=NEW.uid)),1)
BEGIN
  SELECT RAISE(ABORT,'MEMBER_WALLET_LIMIT_EXCEEDED');
END;
