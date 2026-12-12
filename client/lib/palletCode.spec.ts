import { describe, expect, it } from "vitest";
import { parseScannedCode } from "./palletCode";

describe("parseScannedCode", () => {
  it("reads business numbers, ignoring case and spaces", () => {
    expect(parseScannedCode("PLT-2026-000123")).toEqual({ kind: "pallet", value: "PLT-2026-000123", legacy: false });
    expect(parseScannedCode(" ord-2026-000007 ")).toEqual({ kind: "order", value: "ORD-2026-000007", legacy: false });
  });

  it("still reads labels printed with the legacy short code", () => {
    expect(parseScannedCode("PLT-7F7CE403")).toEqual({ kind: "pallet", value: "7f7ce403", legacy: true });
    expect(parseScannedCode("ord-7f7ce403")).toEqual({ kind: "order", value: "7f7ce403", legacy: true });
  });

  it("treats full IDs (old stickers, QR, manual entry) as plain ids", () => {
    const id = "7f7ce403-82c1-42e6-90d4-bfc2369a47db";
    expect(parseScannedCode(id)).toEqual({ kind: "id", value: id });
  });

  it("rejects anything else", () => {
    expect(parseScannedCode("PLT-26-1")).toEqual({ kind: "unknown", value: "PLT-26-1" });
  });
});
