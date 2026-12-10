ALTER TABLE "audit_logs" ADD COLUMN IF NOT EXISTS "role" varchar(20);
--> statement-breakpoint
-- Audit rows are append-only: block UPDATE and DELETE at the database.
CREATE OR REPLACE FUNCTION audit_logs_immutable() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_logs_no_change ON "audit_logs";
--> statement-breakpoint
CREATE TRIGGER audit_logs_no_change BEFORE UPDATE OR DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
