import type { RequestHandler } from "express";
import { randomUUID } from "crypto";
import { desc, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import { app_settings, deliveries, trucks } from "../db/schema";
import type { AuthRequest } from "../middleware/auth";
import { CreateTruckSchema, FleetSettings, UpdateFleetSettingsSchema, UpdateTruckSchema } from "../../shared/api";
import { logAction } from "../middleware/audit-logger";
import { demoTrucks } from "../demo-data";

export const listTrucks: RequestHandler = async (_req, res) => {
  try {
    // Use demo data if no database
    if (!process.env.DATABASE_URL) {
      return res.json([...demoTrucks].sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()));
    }

    const allTrucks = await db.query.trucks.findMany({
      orderBy: [desc(trucks.created_at)],
    });
    const inTransitRows = await db
      .selectDistinct({ truck_id: deliveries.truck_id })
      .from(deliveries)
      .where(eq(deliveries.status, "in_transit"));
    const inTransitTruckIds = new Set(inTransitRows.map((row) => row.truck_id));
    res.json(
      allTrucks.map((truck) => ({
        ...truck,
        status: truck.status === "maintenance" ? "maintenance" : inTransitTruckIds.has(truck.id) ? "in_transit" : "available",
      })),
    );
  } catch (error) {
    console.error("Error fetching trucks:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const createTruck: RequestHandler = async (req: AuthRequest, res) => {
  const parsed = CreateTruckSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const { license_plate, district, driver_id, agent_id, truck_type, wheels, max_payload_kg, max_pallet_slots, reefer_temp_range, estimated_trip_cost } = parsed.data;

  try {
    const id = randomUUID();
    await db.insert(trucks).values({
      id,
      license_plate,
      district,
      driver_id,
      agent_id: agent_id ?? null,
      status: "available",
      truck_type: truck_type ?? null,
      wheels: wheels ?? null,
      max_payload_kg: max_payload_kg ?? null,
      max_pallet_slots: max_pallet_slots ?? null,
      reefer_temp_range: reefer_temp_range ?? null,
      estimated_trip_cost: estimated_trip_cost == null ? null : String(estimated_trip_cost),
    });

    const newTruck = await db.query.trucks.findFirst({
      where: eq(trucks.id, id),
    });

    if (req.user) {
      await logAction(
        req.user.userId,
        "create",
        "truck",
        id,
        undefined,
        newTruck
      );
    }

    res.status(201).json(newTruck);
  } catch (error) {
    console.error("Error creating truck:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const updateTruck: RequestHandler = async (req: AuthRequest, res) => {
  const { id } = req.params;
  const parsed = UpdateTruckSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const { license_plate, district, driver_id, agent_id, status, truck_type, wheels, max_payload_kg, max_pallet_slots, reefer_temp_range, estimated_trip_cost } = parsed.data;

  try {
    const existing = await db.query.trucks.findFirst({
      where: eq(trucks.id, id),
    });

    if (!existing) {
      return res.status(404).json({ error: "Truck not found" });
    }

    await db
      .update(trucks)
      .set({
        license_plate: license_plate || existing.license_plate,
        district: district || existing.district,
        driver_id: driver_id ?? existing.driver_id,
        agent_id: agent_id === undefined ? existing.agent_id : agent_id,
        status: status || existing.status,
        truck_type: truck_type === undefined ? existing.truck_type : truck_type,
        wheels: wheels === undefined ? existing.wheels : wheels,
        max_payload_kg: max_payload_kg === undefined ? existing.max_payload_kg : max_payload_kg,
        max_pallet_slots: max_pallet_slots === undefined ? existing.max_pallet_slots : max_pallet_slots,
        reefer_temp_range: reefer_temp_range === undefined ? existing.reefer_temp_range : reefer_temp_range,
        estimated_trip_cost: estimated_trip_cost === undefined
          ? existing.estimated_trip_cost
          : estimated_trip_cost == null ? null : String(estimated_trip_cost),
        updated_at: new Date(),
      })
      .where(eq(trucks.id, id));

    const updated = await db.query.trucks.findFirst({
      where: eq(trucks.id, id),
    });

    if (req.user) {
      await logAction(
        req.user.userId,
        "update",
        "truck",
        id,
        existing,
        updated
      );
    }

    res.json(updated);
  } catch (error) {
    console.error("Error updating truck:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

const FLEET_SETTING_DEFAULTS: FleetSettings = {
  avg_pallet_weight_kg: 500,
  min_order_kg: 0,
  online_only_below_php: 5000,
};

export async function readFleetSettings(): Promise<FleetSettings> {
  const rows = await db.query.app_settings.findMany({
    where: inArray(app_settings.key, Object.keys(FLEET_SETTING_DEFAULTS)),
  });
  const stored = new Map(rows.map((row) => [row.key, Number(row.value)]));
  return {
    avg_pallet_weight_kg: stored.get("avg_pallet_weight_kg") ?? FLEET_SETTING_DEFAULTS.avg_pallet_weight_kg,
    min_order_kg: stored.get("min_order_kg") ?? FLEET_SETTING_DEFAULTS.min_order_kg,
    online_only_below_php: stored.get("online_only_below_php") ?? FLEET_SETTING_DEFAULTS.online_only_below_php,
  };
}

export const getFleetSettings: RequestHandler = async (_req, res) => {
  try {
    res.json(await readFleetSettings());
  } catch (error) {
    console.error("Error fetching fleet settings:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const updateFleetSettings: RequestHandler = async (req: AuthRequest, res) => {
  const parsed = UpdateFleetSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const updates = Object.entries(parsed.data).filter((entry): entry is [string, number] => entry[1] !== undefined);

  try {
    await db.transaction(async (tx) => {
      for (const [key, numeric] of updates) {
        const value = String(numeric);
        await tx
          .insert(app_settings)
          .values({ key, value })
          .onConflictDoUpdate({ target: app_settings.key, set: { value, updated_at: new Date() } });
      }
    });

    const settings = await readFleetSettings();
    if (req.user) {
      await logAction(req.user.userId, "update", "fleet_settings", updates.map(([key]) => key).join(","), undefined, { ...settings });
    }
    res.json(settings);
  } catch (error) {
    console.error("Error updating fleet settings:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const deleteTruck: RequestHandler = async (req: AuthRequest, res) => {
  const { id } = req.params;

  try {
    const existing = await db.query.trucks.findFirst({
      where: eq(trucks.id, id),
    });

    if (!existing) {
      return res.status(404).json({ error: "Truck not found" });
    }

    await db.delete(trucks).where(eq(trucks.id, id));

    if (req.user) {
      await logAction(
        req.user.userId,
        "delete",
        "truck",
        id,
        existing,
        undefined
      );
    }

    res.json({ message: "Truck deleted" });
  } catch (error) {
    console.error("Error deleting truck:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
