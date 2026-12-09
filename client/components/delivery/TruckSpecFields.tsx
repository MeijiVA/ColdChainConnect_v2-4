import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import type { Truck } from "@shared/api";

export interface TruckSpecForm {
  truck_type: string;
  wheels: "" | "4" | "6" | "10";
  max_payload_kg: string;
  max_pallet_slots: string;
  reefer_temp_range: string;
  estimated_trip_cost: string;
}

export const emptyTruckSpecForm: TruckSpecForm = {
  truck_type: "",
  wheels: "",
  max_payload_kg: "",
  max_pallet_slots: "",
  reefer_temp_range: "",
  estimated_trip_cost: "",
};

export function truckSpecFormFrom(truck: Truck): TruckSpecForm {
  return {
    truck_type: truck.truck_type ?? "",
    wheels: truck.wheels ? (String(truck.wheels) as "4" | "6" | "10") : "",
    max_payload_kg: truck.max_payload_kg?.toString() ?? "",
    max_pallet_slots: truck.max_pallet_slots?.toString() ?? "",
    reefer_temp_range: truck.reefer_temp_range ?? "",
    estimated_trip_cost: truck.estimated_trip_cost ?? "",
  };
}

const optionalNumber = (value: string) => (value.trim() === "" ? null : Number(value));

export function truckSpecPayload(form: TruckSpecForm) {
  return {
    truck_type: form.truck_type.trim() || null,
    wheels: form.wheels ? (Number(form.wheels) as 4 | 6 | 10) : null,
    max_payload_kg: optionalNumber(form.max_payload_kg),
    max_pallet_slots: optionalNumber(form.max_pallet_slots),
    reefer_temp_range: form.reefer_temp_range.trim() || null,
    estimated_trip_cost: optionalNumber(form.estimated_trip_cost),
  };
}

export function TruckSpecFields({ value, onChange }: {
  value: TruckSpecForm;
  onChange: (next: TruckSpecForm) => void;
}) {
  const set = (field: keyof TruckSpecForm) => (next: string) => onChange({ ...value, [field]: next });

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
      <div>
        <label className="mb-1 block text-xs font-semibold text-foreground">Body Size</label>
        <Input value={value.truck_type} onChange={(e) => set("truck_type")(e.target.value)} placeholder="e.g., 14ft Standard Reefer" />
      </div>
      <div>
        <label htmlFor="truck-wheels" className="mb-1 block text-xs font-semibold text-foreground">Wheels</label>
        <NativeSelect id="truck-wheels" value={value.wheels} onChange={(e) => set("wheels")(e.target.value)} className="w-full">
          <option value="">Not set</option>
          <option value="4">4-Wheeler</option>
          <option value="6">6-Wheeler</option>
          <option value="10">10-Wheeler</option>
        </NativeSelect>
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-foreground">Max Payload (kg)</label>
        <Input type="number" min={1} value={value.max_payload_kg} onChange={(e) => set("max_payload_kg")(e.target.value)} placeholder="e.g., 3500" />
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-foreground">Max Pallet Slots</label>
        <Input type="number" min={1} value={value.max_pallet_slots} onChange={(e) => set("max_pallet_slots")(e.target.value)} placeholder="e.g., 6" />
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-foreground">Reefer Temp Range</label>
        <Input value={value.reefer_temp_range} onChange={(e) => set("reefer_temp_range")(e.target.value)} placeholder="e.g., -18°C to -25°C" />
      </div>
      <div>
        <label className="mb-1 block text-xs font-semibold text-foreground">Est. Trip Cost (₱, optional)</label>
        <Input type="number" min={0} step="0.01" value={value.estimated_trip_cost} onChange={(e) => set("estimated_trip_cost")(e.target.value)} placeholder="e.g., 1800.00" />
      </div>
    </div>
  );
}
