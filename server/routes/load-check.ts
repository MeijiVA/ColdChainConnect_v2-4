import type { RequestHandler } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import { load_checks, order_pallets, type LoadOverride } from "../db/schema";
import type { AuthRequest } from "../middleware/auth";
import { logAction } from "../middleware/audit-logger";
import { diffCounts, getLoadCheck, orderedCounts, parseCounts } from "../services/load-check";

// ─── POST /api/orders/:orderId/gate-out ───────────────────────────────────────
// Staff (or admin) record what was actually loaded, by product. The ordered quantity comes from the
// order itself, never from the caller. The count is kept even on a mismatch: it is the evidence.
export const recordGateOut: RequestHandler = async (req: AuthRequest, res) => {
  const { orderId } = req.params;
  const counts = parseCounts(req.body?.counts);
  if (!counts) return res.status(400).json({ error: "counts must map each product_id to a positive whole number" });

  try {
    const pallets = await db.select({ status: order_pallets.status }).from(order_pallets).where(eq(order_pallets.order_id, orderId));
    if (pallets.length === 0) return res.status(409).json({ error: "This order has no pallets to load" });
    if (pallets.some((pallet) => pallet.status === "shipped")) {
      return res.status(409).json({ error: "This order has already shipped, so its gate-out count is locked" });
    }

    const before = await getLoadCheck(orderId);
    const now = new Date();
    const userId = req.user!.userId;
    await db.insert(load_checks)
      .values({ order_id: orderId, gate_out: counts, gate_out_by: userId, gate_out_at: now })
      .onConflictDoUpdate({
        target: load_checks.order_id,
        set: { gate_out: counts, gate_out_by: userId, gate_out_at: now, updated_at: now },
      });

    const mismatches = diffCounts(await orderedCounts(orderId), counts);
    await logAction(
      userId,
      mismatches.length ? "gate_out_mismatch" : "gate_out_scan",
      "load_check",
      orderId,
      before?.gate_out ? { gate_out: before.gate_out } : undefined,
      { gate_out: counts, mismatches },
    );
    if (mismatches.length) {
      return res.status(409).json({ code: "LOAD_MISMATCH", error: "The loaded count does not match the order. An admin must approve it before it can ship.", mismatches });
    }
    res.json({ match: true });
  } catch (error) {
    console.error("Error recording gate-out:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// ─── POST /api/orders/:orderId/load-override ──────────────────────────────────
// Admin approves the counts currently on record for one stage, with a reason. The approval covers
// exactly those counts: a new scan or a different delivery count needs a new approval.
export const overrideLoadMismatch: RequestHandler = async (req: AuthRequest, res) => {
  const { orderId } = req.params;
  const { stage, reason } = req.body ?? {};
  if (stage !== "gate_out" && stage !== "delivery") {
    return res.status(400).json({ error: "stage must be gate_out or delivery" });
  }
  if (typeof reason !== "string" || reason.trim() === "") {
    return res.status(400).json({ error: "reason is required" });
  }

  try {
    const check = await getLoadCheck(orderId);
    const counts = stage === "gate_out" ? check?.gate_out : check?.delivered;
    if (!counts) return res.status(409).json({ error: "No count has been recorded at this stage to approve" });

    const userId = req.user!.userId;
    const override: LoadOverride = { by: userId, reason: reason.trim(), at: new Date().toISOString(), counts };
    await db.update(load_checks)
      .set(stage === "gate_out" ? { gate_out_override: override, updated_at: new Date() } : { delivery_override: override, updated_at: new Date() })
      .where(eq(load_checks.order_id, orderId));
    await logAction(userId, "load_override", "load_check", orderId, undefined, { stage, ...override });
    res.json(override);
  } catch (error) {
    console.error("Error overriding load mismatch:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};

// ─── GET /api/orders/:orderId/load-check ──────────────────────────────────────
// Ordered counts next to whatever was recorded at gate-out and delivery, for the gate-out screen.
export const getOrderLoadCheck: RequestHandler = async (req, res) => {
  try {
    const { orderId } = req.params;
    const [ordered, check] = await Promise.all([orderedCounts(orderId), getLoadCheck(orderId)]);
    res.json({ order_id: orderId, ordered, ...(check ?? {}) });
  } catch (error) {
    console.error("Error reading load check:", error);
    res.status(500).json({ error: "Internal server error" });
  }
};
