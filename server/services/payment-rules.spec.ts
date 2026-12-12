import { describe, expect, it } from "vitest";
import { paymentRuleViolation } from "./payment-rules";

const base = { method: "cash", reference: null, amountDueCents: 100_000, priorCollectedCents: 0, onlineOnlyBelowCents: 0 };

describe("paymentRuleViolation", () => {
  it("accepts a full payment", () => {
    expect(paymentRuleViolation({ ...base, paymentCents: 100_000 })).toBeNull();
  });

  it("rejects a partial payment that is not exactly 50%", () => {
    expect(paymentRuleViolation({ ...base, paymentCents: 30_000, reference: "REF" })).toMatch(/exactly 50%/);
  });

  it("requires a reference for a 50% downpayment", () => {
    expect(paymentRuleViolation({ ...base, paymentCents: 50_000 })).toMatch(/reference number is required/);
    expect(paymentRuleViolation({ ...base, paymentCents: 50_000, reference: "  " })).toMatch(/reference number is required/);
    expect(paymentRuleViolation({ ...base, paymentCents: 50_000, reference: "GCASH-123" })).toBeNull();
  });

  it("requires online payment for orders below the threshold", () => {
    expect(paymentRuleViolation({ ...base, onlineOnlyBelowCents: 500_000, paymentCents: 100_000 })).toMatch(/only be paid online/);
    expect(paymentRuleViolation({ ...base, onlineOnlyBelowCents: 500_000, method: "online", paymentCents: 100_000 })).toBeNull();
  });

  it("allows other methods at or above the threshold", () => {
    const large = { ...base, amountDueCents: 500_000, onlineOnlyBelowCents: 0 };
    expect(paymentRuleViolation({ ...large, paymentCents: 500_000 })).toBeNull();
  });
});
