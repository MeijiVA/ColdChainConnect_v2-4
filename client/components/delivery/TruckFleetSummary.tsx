import type { Truck } from "@shared/api";
import { cn } from "@/lib/utils";
import { truckUtilizationPercent } from "./TruckCapacityPanel";

export function TruckFleetSummary({ truck, palletCount, avgPalletWeightKg }: {
  truck: Truck; palletCount: number; avgPalletWeightKg: number;
}) {
  const totalKg = palletCount * avgPalletWeightKg;
  const percent = truckUtilizationPercent(truck, palletCount, totalKg);
  const over = percent !== null && percent > 100;

  return (
    <div className="border-t border-border pt-3 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-muted-foreground">Pallet weight</span>
        <span className="font-semibold text-foreground">{avgPalletWeightKg.toLocaleString()} kg</span>
      </div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-muted-foreground">Utilization</span>
        <span className={cn("font-semibold", over ? "text-destructive" : "text-foreground")}>
          {percent === null ? "No limit set" : `${percent}%`}
        </span>
      </div>
      {percent !== null && (
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Truck utilization" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, percent)}>
          <div className={cn("h-full rounded-full", over ? "bg-destructive" : "bg-link")} style={{ width: `${Math.min(100, percent)}%` }} />
        </div>
      )}
      <p className="text-xs text-muted-foreground">
        Load: {palletCount} pallet{palletCount === 1 ? "" : "s"} · {totalKg.toLocaleString()} kg
      </p>
    </div>
  );
}
