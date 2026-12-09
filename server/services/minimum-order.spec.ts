import { describe, expect, it } from "vitest";
import { evaluateMinimumOrder } from "./minimum-order";

const truck = { license_plate: "ABC 1234", max_pallet_slots: 4, max_payload_kg: 2000 };

describe("evaluateMinimumOrder", () => {
  it("accepts an order that reaches the pallet threshold", () => {
    expect(evaluateMinimumOrder({ orderKg: 600, avgPalletWeightKg: 500, percent: 50, truck })).toBeNull();
  });

  it("accepts an order that reaches the weight threshold without a full pallet count", () => {
    expect(evaluateMinimumOrder({ orderKg: 1000, avgPalletWeightKg: 1500, percent: 50, truck })).toBeNull();
  });

  it("rejects an order below both thresholds and reports the minimum", () => {
    expect(evaluateMinimumOrder({ orderKg: 400, avgPalletWeightKg: 500, percent: 50, truck })).toEqual({
      pallets: 1,
      kg: 400,
      minPallets: 2,
      minKg: 1000,
      percent: 50,
      truck,
    });
  });

  it("scales thresholds with the configured percentage", () => {
    const result = evaluateMinimumOrder({ orderKg: 1200, avgPalletWeightKg: 1000, percent: 75, truck });
    expect(result?.minPallets).toBe(3);
    expect(result?.minKg).toBe(1500);
  });
});
