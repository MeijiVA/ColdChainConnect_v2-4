import { eq, sql } from "drizzle-orm";
import { db } from "../db";
import { booking_items, load_checks, type LoadOverride } from "../db/schema";

export type Counts = Record<string, number>;
export type Mismatch = { product_id: string; expected: number; actual: number };

/** A non-empty { product_id: positive whole number } map, or null. */
export function parseCounts(value: unknown): Counts | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value);
  if (entries.length === 0 || entries.some(([, qty]) => !Number.isInteger(qty) || qty < 1)) return null;
  return Object.fromEntries(entries);
}

/** Every product whose two counts differ; a product missing from one side counts as 0. */
export function diffCounts(expected: Counts, actual: Counts): Mismatch[] {
  return [...new Set([...Object.keys(expected), ...Object.keys(actual)])]
    .map((product_id) => ({ product_id, expected: expected[product_id] ?? 0, actual: actual[product_id] ?? 0 }))
    .filter((row) => row.expected !== row.actual);
}

/** An admin approval covers exactly the counts it was given for; any other count needs a new approval. */
export function isApproved(override: LoadOverride | null | undefined, counts: Counts): boolean {
  return !!override && diffCounts(override.counts, counts).length === 0;
}

export async function orderedCounts(orderId: string): Promise<Counts> {
  const rows = await db
    .select({ product_id: booking_items.product_id, qty: sql<number>`sum(${booking_items.qty_ordered})::int` })
    .from(booking_items)
    .where(eq(booking_items.booking_id, orderId))
    .groupBy(booking_items.product_id);
  return Object.fromEntries(rows.map((row) => [row.product_id, row.qty]));
}

export async function getLoadCheck(orderId: string) {
  const [check] = await db.select().from(load_checks).where(eq(load_checks.order_id, orderId));
  return check;
}
