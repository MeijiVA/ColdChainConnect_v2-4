ALTER TABLE "receipt_payment_entries" ADD COLUMN IF NOT EXISTS "official_receipt_number" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "receipt_payment_entries_official_receipt_number_unique" ON "receipt_payment_entries" ("official_receipt_number");
--> statement-breakpoint
UPDATE "receipt_payment_entries"
SET "official_receipt_number" = 'OFR-' || to_char("verified_at", 'YYYYMMDD') || '-' || upper(substr(md5("id"), 1, 8))
WHERE "verified_at" IS NOT NULL AND "official_receipt_number" IS NULL;
