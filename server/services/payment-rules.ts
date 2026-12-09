import { eq } from "drizzle-orm";
import { db } from "../db";
import { invoice_items } from "../db/schema";
import { readFleetSettings } from "../routes/trucks";
import { ONLINE_ONLY_PALLET_THRESHOLD, ONLINE_PAYMENT_METHOD, PARTIAL_PAYMENT_RATE, estimatePallets } from "../../shared/api";

export { ONLINE_ONLY_PALLET_THRESHOLD, ONLINE_PAYMENT_METHOD, PARTIAL_PAYMENT_RATE };

export async function estimateInvoicePallets(invoiceId: string): Promise<number> {
  const items = await db.select({
    qty_ordered: invoice_items.qty_ordered,
    unit_weight_kg: invoice_items.unit_weight_kg,
  }).from(invoice_items).where(eq(invoice_items.invoice_id, invoiceId));
  const { avg_pallet_weight_kg } = await readFleetSettings();
  return estimatePallets(items, avg_pallet_weight_kg);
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
  if (!input.reference?.trim()) {
    return "A payment reference number is required for a partial payment";
  }
  return null;
}
