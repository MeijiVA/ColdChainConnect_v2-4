import { and, asc, inArray, isNotNull, isNull, ne, or } from "drizzle-orm";
import { db } from "../db";
import { products, trucks } from "../db/schema";
import { readFleetSettings } from "../routes/trucks";

export interface MinimumOrderTruck {
  license_plate: string;
  max_pallet_slots: number;
  max_payload_kg: number;
}

export interface MinimumOrderShortfall {
  pallets: number;
  kg: number;
  minPallets: number;
  minKg: number;
  percent: number;
  truck: MinimumOrderTruck;
}

export function evaluateMinimumOrder(input: {
  orderKg: number;
  avgPalletWeightKg: number;
  percent: number;
  truck: MinimumOrderTruck;
}): MinimumOrderShortfall | null {
  const fraction = input.percent / 100;
  const pallets = Math.ceil(input.orderKg / input.avgPalletWeightKg);
  const minPallets = Math.ceil(fraction * input.truck.max_pallet_slots);
  const minKg = Math.ceil(fraction * input.truck.max_payload_kg);
  if (pallets >= minPallets || input.orderKg >= minKg) return null;
  return {
    pallets,
    kg: Math.round(input.orderKg * 100) / 100,
    minPallets,
    minKg,
    percent: input.percent,
    truck: input.truck,
  };
}

export async function findMinimumOrderShortfall(
  items: Array<{ product_id: string; qty_ordered: number }>
): Promise<MinimumOrderShortfall | null> {
  const activeTruck = await db.query.trucks.findFirst({
    where: and(
      or(isNull(trucks.status), ne(trucks.status, "maintenance")),
      isNotNull(trucks.max_pallet_slots),
      isNotNull(trucks.max_payload_kg),
    ),
    orderBy: [asc(trucks.max_pallet_slots), asc(trucks.max_payload_kg)],
  });
  if (!activeTruck || activeTruck.max_pallet_slots == null || activeTruck.max_payload_kg == null) return null;

  const settings = await readFleetSettings();
  const productIds = [...new Set(items.map((item) => item.product_id))];
  const weightRows = await db
    .select({ id: products.id, weight: products.weight })
    .from(products)
    .where(inArray(products.id, productIds));
  const weightById = new Map(weightRows.map((row) => [row.id, Number(row.weight ?? 0)]));
  const orderKg = items.reduce((sum, item) => sum + item.qty_ordered * (weightById.get(item.product_id) ?? 0), 0);

  return evaluateMinimumOrder({
    orderKg,
    avgPalletWeightKg: settings.avg_pallet_weight_kg,
    percent: settings.min_truck_utilization_percent,
    truck: {
      license_plate: activeTruck.license_plate,
      max_pallet_slots: activeTruck.max_pallet_slots,
      max_payload_kg: activeTruck.max_payload_kg,
    },
  });
}
