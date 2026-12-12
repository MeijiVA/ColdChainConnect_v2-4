CREATE TABLE IF NOT EXISTS "business_number_counters" (
	"kind" varchar(10) NOT NULL,
	"year" integer NOT NULL,
	"last_value" integer NOT NULL,
	CONSTRAINT "business_number_counters_kind_year_pk" PRIMARY KEY("kind","year")
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "order_number" text;
--> statement-breakpoint
ALTER TABLE "order_pallets" ADD COLUMN IF NOT EXISTS "pallet_number" text;
--> statement-breakpoint
UPDATE "bookings" b
SET "order_number" = 'ORD-' || n.yr::text || '-' || lpad(n.rn::text, 6, '0')
FROM (
	SELECT "id", extract(year FROM "created_at")::int AS yr,
		row_number() OVER (PARTITION BY extract(year FROM "created_at") ORDER BY "created_at", "id") AS rn
	FROM "bookings"
) n
WHERE b."id" = n."id" AND b."order_number" IS NULL;
--> statement-breakpoint
UPDATE "order_pallets" p
SET "pallet_number" = 'PLT-' || n.yr::text || '-' || lpad(n.rn::text, 6, '0')
FROM (
	SELECT "id", extract(year FROM "created_at")::int AS yr,
		row_number() OVER (PARTITION BY extract(year FROM "created_at") ORDER BY "created_at", "id") AS rn
	FROM "order_pallets"
) n
WHERE p."id" = n."id" AND p."pallet_number" IS NULL;
--> statement-breakpoint
INSERT INTO "business_number_counters" ("kind", "year", "last_value")
SELECT 'ORD', extract(year FROM "created_at")::int, count(*)::int FROM "bookings" GROUP BY 2
ON CONFLICT ("kind", "year") DO UPDATE SET "last_value" = EXCLUDED."last_value";
--> statement-breakpoint
INSERT INTO "business_number_counters" ("kind", "year", "last_value")
SELECT 'PLT', extract(year FROM "created_at")::int, count(*)::int FROM "order_pallets" GROUP BY 2
ON CONFLICT ("kind", "year") DO UPDATE SET "last_value" = EXCLUDED."last_value";
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "bookings" ADD CONSTRAINT "bookings_order_number_unique" UNIQUE ("order_number");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
	ALTER TABLE "order_pallets" ADD CONSTRAINT "order_pallets_pallet_number_unique" UNIQUE ("pallet_number");
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
