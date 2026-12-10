import type { Truck } from "@shared/api";
import { cn } from "@/lib/utils";

export interface TruckCapacityStatus {
  overPallets: boolean;
  overWeight: boolean;
  over: boolean;
}

export function truckCapacityStatus(truck: Truck, palletCount: number, totalKg: number): TruckCapacityStatus {
  const overPallets = truck.max_pallet_slots != null && palletCount > truck.max_pallet_slots;
  const overWeight = truck.max_payload_kg != null && totalKg > truck.max_payload_kg;
  return { overPallets, overWeight, over: overPallets || overWeight };
}

export function truckUtilizationPercent(truck: Truck, palletCount: number, totalKg: number): number | null {
  const ratios = [
    truck.max_pallet_slots ? palletCount / truck.max_pallet_slots : null,
    truck.max_payload_kg ? totalKg / truck.max_payload_kg : null,
  ].filter((ratio): ratio is number => ratio !== null);
  if (ratios.length === 0) return null;
  return Math.round(Math.max(...ratios) * 100);
}

function UtilizationBar({ label, used, max, unit, over }: {
  label: string; used: number; max: number | null | undefined; unit: string; over: boolean;
}) {
  const percent = max ? Math.min(100, (used / max) * 100) : 0;
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-xs">
        <span className="font-semibold text-foreground">{label}</span>
        <span className={cn("font-medium", over ? "text-destructive" : "text-muted-foreground")}>
          {max ? `${used.toLocaleString()} / ${max.toLocaleString()} ${unit}` : `${used.toLocaleString()} ${unit} · no limit set`}
        </span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label} aria-valuenow={used} aria-valuemax={max ?? undefined}>
        <div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-link")} style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}

export function TruckCapacityPanel({ truck, palletCount, totalKg }: {
  truck: Truck; palletCount: number; totalKg: number;
}) {
  const status = truckCapacityStatus(truck, palletCount, totalKg);
  const specs = [
    { label: "Plate", value: truck.license_plate },
    { label: "Body", value: truck.truck_type ?? "—" },
    { label: "Wheels", value: truck.wheels ? `${truck.wheels}-Wheeler` : "—" },
    { label: "Temp", value: truck.reefer_temp_range ?? "—" },
  ];

  return (
    <div className="space-y-4 rounded-lg border border-border bg-muted/40 p-4">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-4">
        {specs.map((spec) => (
          <div key={spec.label}>
            <dt className="text-muted-foreground">{spec.label}</dt>
            <dd className="font-semibold text-foreground">{spec.value}</dd>
          </div>
        ))}
      </dl>
      <UtilizationBar label="Pallets" used={palletCount} max={truck.max_pallet_slots} unit="pallets" over={status.overPallets} />
      <UtilizationBar label="Weight" used={totalKg} max={truck.max_payload_kg} unit="kg" over={status.overWeight} />
    </div>
  );
}
