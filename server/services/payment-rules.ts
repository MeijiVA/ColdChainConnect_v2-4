import { eq } from "drizzle-orm";
import { db } from "../db";
import { invoice_items } from "../db/schema";
import { readFleetSettings } from "../routes/trucks";

export const ONLINE_ONLY_PALLET_THRESHOLD = 1000;
export const PARTIAL_PAYMENT_RATE = 0.5;
export const ONLINE_PAYMENT_METHOD = "online";

export async function estimateInvoicePallets(invoiceId: string): Promise<number> {
  const items = await db.select({
    qty_ordered: invoice_items.qty_ordered,
    unit_weight_kg: invoice_items.unit_weight_kg,
  }).from(invoice_items).where(eq(invoice_items.invoice_id, invoiceId));
  const totalKg = items.reduce((sum, item) => sum + item.qty_ordered * Number(item.unit_weight_kg ?? 0), 0);
  const { avg_pallet_weight_kg } = await readFleetSettings();
  return Math.ceil(totalKg / avg_pallet_weight_kg);
}

export function paymentRuleViolation(input: {
  method: string;
  reference: string | null | undefined;
  amountDueCents: number;
  priorCollectedCents: number;
  paymentCents: number;
  estimatedPallets: number;
}): string | null {
  if (input.paymentCents <= 0) return null;

  if (input.estimatedPallets >= ONLINE_ONLY_PALLET_THRESHOLD && input.method !== ONLINE_PAYMENT_METHOD) {
    return `Orders of ${ONLINE_ONLY_PALLET_THRESHOLD.toLocaleString("en-PH")} pallets or more can only be paid online`;
  }

  const cumulativeCents = input.priorCollectedCents + input.paymentCents;
  const remainingCents = input.amountDueCents - cumulativeCents;
  if (remainingCents <= 0) return null;

  const downpaymentCents = Math.round(input.amountDueCents * PARTIAL_PAYMENT_RATE);
  if (cumulativeCents !== downpaymentCents) {
    return `A partial payment must be exactly 50% of the order total (₱${(downpaymentCents / 100).toFixed(2)})`;
  }
  if (!reference?.trim()) {
    return "A payment reference number is required for a partial payment";
  }
  return null;
}
