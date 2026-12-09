import { describe, expect, it, vi } from "vitest";

vi.mock("../db", () => ({ db: {} }));
vi.mock("../routes/trucks", () => ({ readFleetSettings: vi.fn() }));

const { paymentRuleViolation } = await import("./payment-rules");

const base = { method: "cash", reference: null, amountDueCents: 100_000, priorCollectedCents: 0, estimatedPallets: 10 };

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

  it("allows only online payment from 1,000 pallets", () => {
    expect(paymentRuleViolation({ ...base, estimatedPallets: 1000, paymentCents: 100_000 })).toMatch(/only be paid online/);
    expect(paymentRuleViolation({ ...base, estimatedPallets: 1000, method: "online", paymentCents: 100_000 })).toBeNull();
    expect(paymentRuleViolation({ ...base, estimatedPallets: 999, paymentCents: 100_000 })).toBeNull();
  });
});
