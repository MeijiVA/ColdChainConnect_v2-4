-- Zero-trust load check: staff gate-out count and driver delivery count per order. A new table only,
-- so it is safe to apply before or after the code. Idempotent.
CREATE TABLE IF NOT EXISTS "load_checks" (
	"order_id" text PRIMARY KEY NOT NULL,
	"gate_out" jsonb,
	"gate_out_by" text,
	"gate_out_at" timestamp,
	"gate_out_override" jsonb,
	"delivered" jsonb,
	"delivered_by" text,
	"delivered_at" timestamp,
	"delivery_override" jsonb,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "load_checks" ADD CONSTRAINT "load_checks_order_id_bookings_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "load_checks" ADD CONSTRAINT "load_checks_gate_out_by_users_id_fk" FOREIGN KEY ("gate_out_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "load_checks" ADD CONSTRAINT "load_checks_delivered_by_users_id_fk" FOREIGN KEY ("delivered_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
