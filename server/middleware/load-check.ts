import type { RequestHandler } from "express";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { delivery_items, invoices, load_checks, order_pallets } from "../db/schema";
import type { AuthRequest } from "./auth";
import { logAction } from "./audit-logger";
import { diffCounts, getLoadCheck, isApproved, orderedCounts, parseCounts } from "../services/load-check";

/** Mounted on PATCH /api/pallets/:id/status: nothing ships until the gate-out count equals the order
 * (or an admin approved that exact count). */
export const requireGateOutBeforeShipping: RequestHandler = async (req, res, next) => {
  try {
    if (req.body?.status !== "shipped") return next();
    const [pallet] = await db
      .select({ order_id: order_pallets.order_id, status: order_pallets.status })
      .from(order_pallets)
      .where(eq(order_pallets.id, req.params.id));
    if (!pallet || pallet.status === "shipped") return next(); // the handler answers 404 / no-op

    const check = await getLoadCheck(pallet.order_id);
    if (!check?.gate_out) {
      return res.status(409).json({ code: "GATE_OUT_REQUIRED", error: "Staff must scan the load at gate-out before this order can ship." });
    }
    const mismatches = diffCounts(await orderedCounts(pallet.order_id), check.gate_out);
    if (mismatches.length && !isApproved(check.gate_out_override, check.gate_out)) {
      return res.status(409).json({ code: "LOAD_MISMATCH", error: "The gate-out count does not match the order. An admin must approve it.", mismatches });
    }
    next();
  } catch (error) {
    console.error("Error checking gate-out before shipping:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

/** Mounted on POST /api/deliveries/:id/items/:itemId/confirm: the confirming user states the units
 * delivered per product; a mismatch with the gate-out count blocks until an admin approves it. */
export const requireDeliveredCounts: RequestHandler = async (req: AuthRequest, res, next) => {
  try {
    const [stop] = await db
      .select({ booking_id: invoices.booking_id, status: delivery_items.status })
      .from(delivery_items)
      .innerJoin(invoices, eq(delivery_items.invoice_id, invoices.id))
      .where(and(eq(delivery_items.id, req.params.itemId), eq(delivery_items.delivery_id, req.params.id)));
    if (!stop || stop.status === "completed") return next(); // the handler answers 404 / already confirmed

    const check = await getLoadCheck(stop.booking_id);
    if (!check?.gate_out) return next(); // shipped before gate-out scans existed
    const delivered = parseCounts(req.body?.delivered_counts);
    if (!delivered) {
      return res.status(400).json({ code: "DELIVERED_COUNTS_REQUIRED", error: "delivered_counts is required: the units received, by product." });
    }

    const mismatches = diffCounts(check.gate_out, delivered);
    const userId = req.user!.userId;
    const now = new Date();
    await db.update(load_checks)
      .set({ delivered, delivered_by: userId, delivered_at: now, updated_at: now })
      .where(eq(load_checks.order_id, stop.booking_id));
    await logAction(
      userId,
      mismatches.length ? "delivery_count_mismatch" : "delivery_count",
      "load_check",
      stop.booking_id,
      check.delivered ? { delivered: check.delivered } : undefined,
      { delivered, mismatches },
    );
    if (mismatches.length && !isApproved(check.delivery_override, delivered)) {
      return res.status(409).json({ code: "DELIVERY_MISMATCH", error: "The delivered count does not match what left the warehouse. An admin must approve it.", mismatches });
    }
    next();
  } catch (error) {
    console.error("Error checking delivered counts:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
