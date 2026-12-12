ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "receipt_number" text;
--> statement-breakpoint
UPDATE "bookings" b
SET "receipt_number" = i."receipt_number"
FROM "invoices" i
WHERE i."booking_id" = b."id" AND b."receipt_number" IS NULL AND i."receipt_number" IS NOT NULL;
--> statement-breakpoint
UPDATE "bookings" b
SET "receipt_number" = 'RCP-' || n.yr::text || '-' || lpad(n.rn::text, 6, '0')
FROM (
	SELECT "id", extract(year FROM "created_at")::int AS yr,
		row_number() OVER (PARTITION BY extract(year FROM "created_at") ORDER BY "created_at", "id") AS rn
	FROM "bookings"
	WHERE "receipt_number" IS NULL
) n
WHERE b."id" = n."id" AND b."receipt_number" IS NULL;
--> statement-breakpoint
INSERT INTO "business_number_counters" ("kind", "year", "last_value")
SELECT 'RCP', extract(year FROM "created_at")::int, count(*)::int FROM "bookings" GROUP BY 2
ON CONFLICT ("kind", "year") DO UPDATE SET "last_value" = EXCLUDED."last_value";
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "bookings" ADD CONSTRAINT "bookings_receipt_number_unique" UNIQUE ("receipt_number");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
