ALTER TABLE "delivery_items"
ADD COLUMN IF NOT EXISTS "route_order" integer;
