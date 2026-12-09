ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "truck_type" text;
--> statement-breakpoint
ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "wheels" integer;
--> statement-breakpoint
ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "max_payload_kg" integer;
--> statement-breakpoint
ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "max_pallet_slots" integer;
--> statement-breakpoint
ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "reefer_temp_range" text;
--> statement-breakpoint
ALTER TABLE "trucks" ADD COLUMN IF NOT EXISTS "estimated_trip_cost" numeric(12, 2);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "app_settings" (
  "key" text PRIMARY KEY NOT NULL,
  "value" text NOT NULL,
  "updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "app_settings" ("key", "value") VALUES ('avg_pallet_weight_kg', '500') ON CONFLICT ("key") DO NOTHING;
--> statement-breakpoint
INSERT INTO "app_settings" ("key", "value") VALUES ('min_truck_utilization_percent', '50') ON CONFLICT ("key") DO NOTHING;
