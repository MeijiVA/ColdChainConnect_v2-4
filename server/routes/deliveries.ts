import type { RequestHandler } from "express";
import { randomUUID } from "crypto";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "../db";
import { deliveries, delivery_items, accounts_receivable, invoices, agents, customers, trucks, order_pallets } from "../db/schema";
import type { AuthRequest } from "../middleware/auth";
import { isIsoDate, todayIsoDate } from "../services/schedule-date";
import { logAction } from "../middleware/audit-logger";
import { readFleetSettings } from "./trucks";
import { optimizeRouteOrder } from "../../shared/routeOrder";

// ─── Safe query helper ────────────────────────────────────────────────────────
// Tries to include driver/agent relations (requires migration 0008 to be run).
// Falls back to delivery_items only if the columns don't exist yet, so the
// server never returns a 500 just because the migration is pending.

async function findDeliveryById(id: string) {
  try {
    return await db.query.deliveries.findFirst({
      where: eq(deliveries.id, id),
      with: { delivery_items: true, driver: true, agent: true },
    });
  } catch {
    return await db.query.deliveries.findFirst({
      where: eq(deliveries.id, id),
      with: { delivery_items: true },
    });
  }
}

async function findAllDeliveries(whereClause: any) {
  try {
    return await db.query.deliveries.findMany({
      where: whereClause,
      orderBy: [desc(deliveries.created_at)],
      with: { delivery_items: true, truck: true, driver: true, agent: true },
    });
  } catch {
    return await db.query.deliveries.findMany({
      where: whereClause,
      orderBy: [desc(deliveries.created_at)],
      with: { delivery_items: true, truck: true },
    });
  }
}

export const listDeliveries: RequestHandler = async (req: AuthRequest, res) => {
  try {
    // Demo mode
    if (!process.env.DATABASE_URL) {
      return res.json([]);
    }

    const conditions = [];
    const { status } = req.query;
    if (status) conditions.push(eq(deliveries.status, status as any));

    if (req.user?.role === "agent") {
      const agentProfile = await db.query.agents.findFirst({
        where: eq(agents.user_id, req.user.userId),
      });
      if (!agentProfile) return res.json([]);
      conditions.push(eq(deliveries.agent_id, agentProfile.id));
    }

    const whereClause = conditions.length ? and(...conditions) : undefined;
    const allDeliveries = await findAllDeliveries(whereClause);

    res.json(allDeliveries);
  } catch (error) {
    console.error("Error fetching deliveries:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const createDelivery: RequestHandler = async (
  req: AuthRequest,
  res
) => {
  const { truck_id, destinations, driver_id, scheduled_date, scheduled_time, capacity_override } = req.body;

  if (!truck_id || !Array.isArray(destinations) || destinations.length === 0) {
    return res.status(400).json({
      error: "Truck ID and destinations array are required",
    });
  }

  if (scheduled_date !== undefined && (typeof scheduled_date !== "string" || !isIsoDate(scheduled_date))) {
    return res.status(400).json({ error: "scheduled_date must be YYYY-MM-DD" });
  }
  if (scheduled_time !== undefined && (typeof scheduled_time !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(scheduled_time))) {
    return res.status(400).json({ error: "scheduled_time must be HH:MM" });
  }

  try {
    const [truck] = await db.select().from(trucks).where(eq(trucks.id, truck_id));
    if (!truck) {
      return res.status(404).json({ error: "Truck not found" });
    }

    for (const dest of destinations) {
      const customer = await db.query.customers.findFirst({
        where: eq(customers.id, dest.destination_customer_id),
      });
      if (!customer || customer.district !== truck.district) {
        return res.status(400).json({
          error: `Stops must be customers in ${truck.district}. ${customer?.store_name ?? "This customer"} is not in that district.`,
        });
      }
    }

    const invoiceIds = [...new Set(destinations.map((destination: { invoice_id: string }) => destination.invoice_id))];
    if (invoiceIds.length !== destinations.length) {
      return res.status(400).json({ error: "An invoice can only appear once in a delivery run" });
    }

    const saleInvoices = await db
      .select({ id: invoices.id, agent_id: invoices.agent_id })
      .from(invoices)
      .where(inArray(invoices.id, invoiceIds));
    if (saleInvoices.length !== invoiceIds.length) {
      return res.status(400).json({ error: "Every delivery stop must reference a valid invoice" });
    }

    const saleOwnerIds = [...new Set(saleInvoices.map((invoice) => invoice.agent_id))];
    if (saleOwnerIds.length !== 1) {
      return res.status(400).json({ error: "A delivery run can only contain sales placed by one agent" });
    }

    const saleOwnerId = saleOwnerIds[0];
    if (req.user?.role === "agent" && saleOwnerId !== req.user.userId) {
      return res.status(403).json({ error: "You can only dispatch sales you placed" });
    }

    const saleAgent = await db.query.agents.findFirst({
      where: eq(agents.user_id, saleOwnerId),
      columns: { id: true },
    });
    const resolvedAgentId = saleAgent?.id ?? null;
    const runDate = scheduled_date ?? todayIsoDate();

    const openRun = await db.query.deliveries.findFirst({
      where: and(
        eq(deliveries.truck_id, truck_id),
        eq(deliveries.scheduled_date, runDate),
        eq(deliveries.status, "pending"),
        resolvedAgentId ? eq(deliveries.agent_id, resolvedAgentId) : isNull(deliveries.agent_id),
      ),
    });

    const existingRunInvoiceIds = openRun
      ? (await db
          .select({ invoice_id: delivery_items.invoice_id })
          .from(delivery_items)
          .where(eq(delivery_items.delivery_id, openRun.id))).map((item) => item.invoice_id)
      : [];
    const loadInvoiceIds = [...new Set([...existingRunInvoiceIds, ...invoiceIds])];
    const loadInvoices = await db
      .select({ booking_id: invoices.booking_id })
      .from(invoices)
      .where(inArray(invoices.id, loadInvoiceIds));
    const bookingIds = [...new Set(loadInvoices.map((invoice) => invoice.booking_id))];
    const palletRows = bookingIds.length
      ? await db
          .select({ order_id: order_pallets.order_id })
          .from(order_pallets)
          .where(and(inArray(order_pallets.order_id, bookingIds), ne(order_pallets.status, "shipped")))
      : [];
    const palletCount = palletRows.length;
    const totalKg = palletCount * (await readFleetSettings()).avg_pallet_weight_kg;
    const overPallets = truck.max_pallet_slots != null && palletCount > truck.max_pallet_slots;
    const overWeight = truck.max_payload_kg != null && totalKg > truck.max_payload_kg;
    const adminOverride = req.user?.role === "admin" && capacity_override === true;
    if ((overPallets || overWeight) && !adminOverride) {
      return res.status(409).json({
        error: "This run is over the truck's capacity. An admin can override it.",
        code: "TRUCK_OVER_CAPACITY",
        pallets: palletCount,
        max_pallet_slots: truck.max_pallet_slots,
        total_kg: totalKg,
        max_payload_kg: truck.max_payload_kg,
      });
    }

    const deliveryId = openRun?.id ?? randomUUID();
    if (openRun) {
      if (scheduled_time !== undefined) {
        await db.update(deliveries).set({ scheduled_time }).where(eq(deliveries.id, deliveryId));
      }
    } else {
      await db.insert(deliveries).values({
        id: deliveryId,
        truck_id,
        driver_id: driver_id ?? truck.driver_id ?? null,
        agent_id: resolvedAgentId,
        scheduled_date: runDate,
        scheduled_time: scheduled_time ?? null,
        status: "pending",
      });
    }

    // Create delivery items (destinations)
    for (const dest of destinations) {
      await db.insert(delivery_items).values({
        id: randomUUID(),
        delivery_id: deliveryId,
        invoice_id: dest.invoice_id,
        destination_customer_id: dest.destination_customer_id,
        status: "pending",
      });
    }

    const routeStops = await db.query.delivery_items.findMany({
      where: eq(delivery_items.delivery_id, deliveryId),
      with: { destination_customer: { columns: { latitude: true, longitude: true } } },
    });
    const orderedStops = optimizeRouteOrder(routeStops.map((stop) => ({
      id: stop.id,
      latitude: stop.destination_customer.latitude,
      longitude: stop.destination_customer.longitude,
    })));
    for (const [routeOrder, stop] of orderedStops.entries()) {
      await db.update(delivery_items)
        .set({ route_order: routeOrder })
        .where(eq(delivery_items.id, stop.id));
    }

    const newDelivery = await findDeliveryById(deliveryId);

    if (req.user) {
      await logAction(
        req.user.userId,
        openRun ? "update" : "create",
        "delivery",
        deliveryId,
        openRun ?? undefined,
        newDelivery
      );
    }

    res.status(201).json(newDelivery);
  } catch (error) {
    console.error("Error creating delivery:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const updateDeliveryStatus: RequestHandler = async (
  req: AuthRequest,
  res
) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!status) {
    return res.status(400).json({ error: "Status is required" });
  }

  try {
    const existing = await db.query.deliveries.findFirst({
      where: eq(deliveries.id, id),
    });

    if (!existing) {
      return res.status(404).json({ error: "Delivery not found" });
    }

    await db
      .update(deliveries)
      .set({
        status,
        updated_at: new Date(),
      })
      .where(eq(deliveries.id, id));

    const updated = await findDeliveryById(id);

    if (req.user) {
      await logAction(
        req.user.userId,
        "update",
        "delivery",
        id,
        existing,
        updated
      );
    }

    res.json(updated);
  } catch (error) {
    console.error("Error updating delivery status:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

export const updateDeliveryItemStatus: RequestHandler = async (
  req: AuthRequest,
  res
) => {
  const { deliveryId, itemId } = req.params;
  const { status } = req.body;

  if (!status) {
    return res.status(400).json({ error: "Status is required" });
  }

  try {
    const existing = await db.query.delivery_items.findFirst({
      where: eq((delivery_items.id as any), itemId),
    });

    if (!existing) {
      return res.status(404).json({ error: "Delivery item not found" });
    }

    await db
      .update(delivery_items)
      .set({
        status,
        updated_at: new Date(),
      })
      .where((eq(delivery_items.id as any, itemId) as any));

    const updated = await db.query.delivery_items.findFirst({
      where: eq((delivery_items.id as any), itemId),
    });

    if (req.user) {
      await logAction(
        req.user.userId,
        "update",
        "delivery_item",
        itemId,
        existing,
        updated
      );
    }

    res.json(updated);
  } catch (error) {
    console.error("Error updating delivery item status:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// ─── DELETE /api/deliveries/:deliveryId/items/:itemId ─────────────────────────
// Only pending stops can be removed; the order returns to the unassigned pool.

export const removeDeliveryItem: RequestHandler = async (
  req: AuthRequest,
  res
) => {
  const { deliveryId, itemId } = req.params;

  try {
    const item = await db.query.delivery_items.findFirst({
      where: and(eq(delivery_items.id, itemId), eq(delivery_items.delivery_id, deliveryId)),
    });

    if (!item) {
      return res.status(404).json({ error: "Stop not found on this delivery" });
    }
    if (item.status !== "pending") {
      return res.status(409).json({ error: "Only pending stops can be removed" });
    }

    await db.delete(delivery_items).where(eq(delivery_items.id, itemId));

    const remaining = await db.query.delivery_items.findMany({
      where: eq(delivery_items.delivery_id, deliveryId),
      columns: { status: true },
    });

    if (remaining.length === 0) {
      await db.delete(deliveries).where(eq(deliveries.id, deliveryId));
    } else if (remaining.every((stop) => stop.status === "completed")) {
      await db
        .update(deliveries)
        .set({ status: "completed", updated_at: new Date() })
        .where(eq(deliveries.id, deliveryId));
    }

    if (req.user) {
      await logAction(req.user.userId, "delete", "delivery_item", itemId, item, undefined);
    }

    res.status(204).end();
  } catch (error) {
    console.error("Error removing delivery item:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// ─── PATCH /api/deliveries/:id/assign ────────────────────────────────────────
// Update the driver on an existing delivery. Agent assignment is derived from the sale owner.

export const assignDelivery: RequestHandler = async (
  req: AuthRequest,
  res
) => {
  const { id } = req.params;
  const { agent_id, force } = req.body;
  if (req.body.driver_id !== undefined) {
    return res.status(400).json({ error: "Driver assignments cannot be changed after a run is created" });
  }
  if (agent_id !== undefined && agent_id !== null && typeof agent_id !== "string") {
    return res.status(400).json({ error: "Agent ID must be a string or null" });
  }
  if (force !== undefined && typeof force !== "boolean") {
    return res.status(400).json({ error: "Force must be a boolean" });
  }
  if (agent_id !== undefined && req.user?.role !== "admin") {
    return res.status(403).json({ error: "Only admins can change the assigned agent" });
  }
  if (force && req.user?.role !== "admin") {
    return res.status(403).json({ error: "Only admins can force an agent change" });
  }

  try {
    const existing = await db.query.deliveries.findFirst({
      where: eq(deliveries.id, id),
      with: { delivery_items: { columns: { status: true } } },
    });

    if (!existing) {
      return res.status(404).json({ error: "Delivery not found" });
    }

    // If the caller is an agent, verify ownership
    if (req.user?.role === "agent") {
      const agentProfile = await db.query.agents.findFirst({
        where: eq(agents.user_id, req.user.userId),
      });
      if (!agentProfile || (existing as any).agent_id !== agentProfile.id) {
        return res.status(403).json({ error: "You can only modify your own deliveries" });
      }
    }

    if (agent_id !== undefined) {
      const allStopsComplete = existing.delivery_items.length > 0 &&
        existing.delivery_items.every((item) => item.status === "completed");
      if (!allStopsComplete && !force) {
        return res.status(409).json({ error: "Complete all delivery stops before changing the agent, or use the admin force-change option." });
      }
      if (agent_id) {
        const selectedAgent = await db.query.agents.findFirst({ where: eq(agents.id, agent_id) });
        if (!selectedAgent || !selectedAgent.is_active) {
          return res.status(400).json({ error: "Select an active agent" });
        }
      }
    }

    await db
      .update(deliveries)
      .set({
        ...(agent_id !== undefined ? { agent_id } : {}),
        updated_at: new Date(),
      })
      .where(eq(deliveries.id, id));

    const updated = await findDeliveryById(id);

    if (req.user) {
      await logAction(req.user.userId, "update", "delivery", id, existing, updated);
    }

    res.json(updated);
  } catch (error) {
    console.error("Error assigning delivery:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
