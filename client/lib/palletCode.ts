import QRCode from "qrcode";

const BUSINESS_NUMBER_PATTERN = /^(PLT|ORD)-\d{4}-\d{6}$/;
// Labels printed before business numbers carried the first eight characters of the internal ID.
const LEGACY_SHORT_CODE_PATTERN = /^(PLT|ORD)-([0-9A-F]{8})$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type ScannedCode =
  | { kind: "pallet" | "order"; value: string; legacy: boolean }
  | { kind: "id"; value: string }
  | { kind: "unknown"; value: string };

/** Business numbers are normalised to upper case; legacy short codes to the lower-case ID prefix. */
export function parseScannedCode(raw: string): ScannedCode {
  const code = raw.trim().toUpperCase();
  const kindOf = (prefix: string) => (prefix === "PLT" ? "pallet" : "order");
  if (BUSINESS_NUMBER_PATTERN.test(code)) return { kind: kindOf(code.slice(0, 3)), value: code, legacy: false };
  const legacy = LEGACY_SHORT_CODE_PATTERN.exec(code);
  if (legacy) return { kind: kindOf(legacy[1]), value: legacy[2].toLowerCase(), legacy: true };
  if (UUID_PATTERN.test(raw.trim())) return { kind: "id", value: raw.trim() };
  return { kind: "unknown", value: raw.trim() };
}

/** QR code encoding the pallet number. QR is far easier for phone cameras to read than a long Code 128. */
export function palletQrDataUrl(palletNumber: string): Promise<string> {
  return QRCode.toDataURL(palletNumber, { errorCorrectionLevel: "M", margin: 2, width: 320 });
}
