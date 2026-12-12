import pg from "pg";
import { readFile } from "node:fs/promises";
import { optimizeRouteOrder } from "../shared/routeOrder";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
const migration = await readFile(new URL("../drizzle/0018_delivery_route_order.sql", import.meta.url), "utf8");

try {
  await client.connect();
  await client.query("BEGIN");
  await client.query(migration);
  const { rows } = await client.query<{
    id: string;
    delivery_id: string;
    latitude: number | null;
    longitude: number | null;
  }>(`SELECT di.id, di.delivery_id, c.latitude, c.longitude
     FROM delivery_items di
     JOIN customers c ON c.id = di.destination_customer_id`);
  const byDelivery = new Map<string, typeof rows>();
  for (const row of rows) {
    byDelivery.set(row.delivery_id, [...(byDelivery.get(row.delivery_id) ?? []), row]);
  }
  for (const stops of byDelivery.values()) {
    const orderedStops = optimizeRouteOrder(stops);
    for (const [routeOrder, stop] of orderedStops.entries()) {
      await client.query("UPDATE delivery_items SET route_order = $1 WHERE id = $2", [routeOrder, stop.id]);
    }
  }
  await client.query("COMMIT");
  console.log("Delivery route order migration applied.");
} catch (error) {
  await client.query("ROLLBACK").catch(() => {});
  throw error;
} finally {
  await client.end().catch(() => {});
}
