import type { Truck } from "@shared/api";
import { cn } from "@/lib/utils";
import { truckUtilizationPercent } from "./TruckCapacityPanel";

function utilizationTone(percent: number) {
  if (percent > 100) return "bg-destructive-soft text-destructive";
  if (percent >= 70) return "bg-warning-soft text-warning";
  return "bg-success-soft text-success";
}

export function TruckUtilizationBadge({ truck, palletCount, avgPalletWeightKg }: {
  truck: Truck; palletCount: number; avgPalletWeightKg: number;
}) {
  const percent = truckUtilizationPercent(truck, palletCount, palletCount * avgPalletWeightKg);
  if (percent === null) {
    return <span className="rounded px-2 py-0.5 text-xs font-semibold bg-muted text-muted-foreground">No limit set</span>;
  }
  return (
    <span className={cn("rounded px-2 py-0.5 text-xs font-semibold", utilizationTone(percent))}>
      {percent}% utilized
    </span>
  );
}

export function TruckFleetSummary({ truck, palletCount, avgPalletWeightKg }: {
  truck: Truck; palletCount: number; avgPalletWeightKg: number;
}) {
  const totalKg = palletCount * avgPalletWeightKg;
  const hasMissingSpecs = !truck.truck_type || !truck.wheels || !truck.max_pallet_slots || !truck.max_payload_kg;
  const specs = [
    { label: "Body size", value: truck.truck_type ?? "—" },
    { label: "Wheels", value: truck.wheels ? `${truck.wheels}-Wheeler` : "—" },
    { label: "Pallet slots", value: truck.max_pallet_slots ?? "—" },
    { label: "Max payload", value: truck.max_payload_kg ? `${truck.max_payload_kg.toLocaleString()} kg` : "—" },
    { label: "Current load", value: `${totalKg.toLocaleString()} kg · ${palletCount} pallet${palletCount === 1 ? "" : "s"}` },
  ];

  return (
    <div className="border-t border-border pt-3">
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3">
        {specs.map((spec) => (
          <div key={spec.label}>
            <dt className="text-muted-foreground">{spec.label}</dt>
            <dd className="font-semibold text-foreground">{spec.value}</dd>
          </div>
        ))}
      </dl>
      {hasMissingSpecs && (
        <p className="mt-2 text-xs text-muted-foreground">Add body size, wheels, pallet slots and max payload with Edit to see utilization.</p>
      )}
    </div>
  );
}
