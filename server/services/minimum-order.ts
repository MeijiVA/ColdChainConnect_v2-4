import { inArray } from "drizzle-orm";
import { db } from "../db";
import { products } from "../db/schema";
import { readFleetSettings } from "../routes/trucks";

export interface MinimumOrderShortfall {
  kg: number;
  minKg: number;
}

export function evaluateMinimumOrder(input: { orderKg: number; minKg: number }): MinimumOrderShortfall | null {
  if (input.minKg <= 0 || input.orderKg >= input.minKg) return null;
  return { kg: Math.round(input.orderKg * 100) / 100, minKg: input.minKg };
}

export async function findMinimumOrderShortfall(
  items: Array<{ product_id: string; qty_ordered: number }>
): Promise<MinimumOrderShortfall | null> {
  const { min_order_kg } = await readFleetSettings();
  if (min_order_kg <= 0) return null;

  const productIds = [...new Set(items.map((item) => item.product_id))];
  const weightRows = await db
    .select({ id: products.id, weight: products.weight })
    .from(products)
    .where(inArray(products.id, productIds));
  const weightById = new Map(weightRows.map((row) => [row.id, Number(row.weight ?? 0)]));
  const orderKg = items.reduce((sum, item) => sum + item.qty_ordered * (weightById.get(item.product_id) ?? 0), 0);

  return evaluateMinimumOrder({ orderKg, minKg: min_order_kg });
}
