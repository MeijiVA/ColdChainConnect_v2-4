import { sql } from "drizzle-orm";
import type { db } from "../db";
import { business_number_counters } from "../db/schema";

type Writer = Pick<typeof db, "insert">;

export type BusinessNumberKind = "ORD" | "PLT" | "RCP";

/** Next per-year number such as ORD-2026-000123. Call inside the transaction that creates the record. */
export async function nextBusinessNumber(writer: Writer, kind: BusinessNumberKind, now = new Date()): Promise<string> {
  const year = now.getUTCFullYear();
  const [row] = await writer
    .insert(business_number_counters)
    .values({ kind, year, last_value: 1 })
    .onConflictDoUpdate({
      target: [business_number_counters.kind, business_number_counters.year],
      set: { last_value: sql`${business_number_counters.last_value} + 1` },
    })
    .returning({ value: business_number_counters.last_value });
  return `${kind}-${year}-${String(row.value).padStart(6, "0")}`;
}
