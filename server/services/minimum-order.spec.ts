import { describe, expect, it } from "vitest";
import { evaluateMinimumOrder } from "./minimum-order";

describe("evaluateMinimumOrder", () => {
  it("accepts any order when no minimum is set", () => {
    expect(evaluateMinimumOrder({ orderKg: 10, minKg: 0 })).toBeNull();
  });

  it("accepts an order at or above the minimum", () => {
    expect(evaluateMinimumOrder({ orderKg: 1000, minKg: 1000 })).toBeNull();
  });

  it("rejects an order below the minimum and reports it", () => {
    expect(evaluateMinimumOrder({ orderKg: 400.456, minKg: 1000 })).toEqual({ kg: 400.46, minKg: 1000 });
  });
});
