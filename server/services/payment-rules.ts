import { ONLINE_PAYMENT_METHOD, PARTIAL_PAYMENT_RATE } from "../../shared/api";

export { ONLINE_PAYMENT_METHOD, PARTIAL_PAYMENT_RATE };

export function paymentRuleViolation(input: {
  method: string;
  reference: string | null | undefined;
  amountDueCents: number;
  priorCollectedCents: number;
  paymentCents: number;
  onlineOnlyBelowCents: number;
}): string | null {
  if (input.paymentCents <= 0) return null;

  if (input.amountDueCents < input.onlineOnlyBelowCents && input.method !== ONLINE_PAYMENT_METHOD) {
    return `Orders below ₱${(input.onlineOnlyBelowCents / 100).toLocaleString("en-PH")} can only be paid online`;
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
