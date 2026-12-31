-- Prevent duplicate system-level role codes when restaurant_id IS NULL
CREATE UNIQUE INDEX "uq_roles_system_code"
  ON "roles" ("code")
  WHERE "restaurant_id" IS NULL;

-- Ensure every user account has at least an email or a phone number
ALTER TABLE "users"
  ADD CONSTRAINT "chk_users_contact"
  CHECK ("email" IS NOT NULL OR "phone" IS NOT NULL);

-- Enforce strict immutability of audit_logs (append-only)
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs are immutable and cannot be updated or deleted';
END;
$$;

CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON "audit_logs"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

-- Defense-in-depth Row-Level Security policies for non-owner runtime DB roles
ALTER TABLE "branches" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "branches_tenant_isolation" ON "branches"
  USING (
    NULLIF(current_setting('app.restaurant_id', true), '') IS NULL
    OR "restaurant_id" = NULLIF(current_setting('app.restaurant_id', true), '')::uuid
  );

ALTER TABLE "daily_sales_closes" ENABLE ROW LEVEL SECURITY;
CREATE POLICY "daily_sales_branch_financial_isolation" ON "daily_sales_closes"
  USING (
    "restaurant_id" = NULLIF(current_setting('app.restaurant_id', true), '')::uuid
    AND "branch_id" = NULLIF(current_setting('app.branch_id', true), '')::uuid
    AND current_setting('app.has_financial_access', true) = 'true'
  )
  WITH CHECK (
    "restaurant_id" = NULLIF(current_setting('app.restaurant_id', true), '')::uuid
    AND "branch_id" = NULLIF(current_setting('app.branch_id', true), '')::uuid
    AND current_setting('app.has_financial_access', true) = 'true'
  );
