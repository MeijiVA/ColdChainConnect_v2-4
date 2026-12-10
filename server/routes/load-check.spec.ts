// Zero-trust load check: 6 ordered vs 10 loaded is flagged and blocked until an admin approves it.
// In-memory Postgres; the shared DB is never touched.
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";
import type { Request, RequestHandler, Response } from "express";
import { db } from "../db";
import {
  booking_items, bookings, customers, deliveries, delivery_items, invoices, order_pallets, products, trucks,
} from "../db/schema";
import type { AuthRequest } from "../middleware/auth";
import { requireDeliveredCounts, requireGateOutBeforeShipping } from "../middleware/load-check";
import { diffCounts, isApproved, parseCounts } from "../services/load-check";
import { overrideLoadMismatch, recordGateOut } from "./load-check";
import { seedUsers } from "../test/test-db";

vi.mock("../db", async () => {
  const { createTestDb: create } = await import("../test/test-db");
  return { db: (await create()).db };
});

let seeded: Awaited<ReturnType<typeof seedUsers>>;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgres://unused-the-db-module-is-mocked");
  seeded = await seedUsers(db as never);
  await db.insert(customers).values({ id: "c1", store_name: "Store", location: "Somewhere" });
  await db.insert(products).values({ id: "prod-a", name: "Alpha", price: "10.00" });
  await db.insert(bookings).values({ id: "b1", customer_id: "c1", created_by: seeded.agent.id, status: "approved" });
  await db.insert(booking_items).values({ id: "bi-1", booking_id: "b1", product_id: "prod-a", qty_ordered: 6 });
  await db.insert(order_pallets).values({ id: "op1", order_id: "b1", status: "approved" });
  await db.insert(invoices).values({ id: "inv1", booking_id: "b1", agent_id: seeded.agent.id });
  await db.insert(trucks).values({ id: "t1", license_plate: "AAA-111", district: "d" });
  await db.insert(deliveries).values({ id: "d1", truck_id: "t1" });
  await db.insert(delivery_items).values({ id: "di1", delivery_id: "d1", invoice_id: "inv1", destination_customer_id: "c1" });
});

afterAll(() => {
  vi.unstubAllEnvs();
});

async function call(handler: RequestHandler, role: "admin" | "staff" | "driver", params: Record<string, string>, body: unknown) {
  let status = 200;
  let json: any;
  let nextCalled = false;
  const res = {
    status(code: number) { status = code; return res; },
    json(payload: unknown) { json = payload; return res; },
  } as unknown as Response;
  const user = seeded[role];
  const req = { user: { userId: user.id, username: user.username, role }, params, body, query: {} } as unknown as AuthRequest;
  await handler(req as Request, res, () => { nextCalled = true; });
  return { status, json, nextCalled };
}

const gateOut = (counts: unknown, role: "admin" | "staff" = "staff") => call(recordGateOut, role, { orderId: "b1" }, { counts });
const ship = () => call(requireGateOutBeforeShipping, "admin", { id: "op1" }, { status: "shipped" });
const confirm = (delivered_counts?: unknown) => call(requireDeliveredCounts, "driver", { id: "d1", itemId: "di1" }, { delivered_counts });
const override = (stage: string, reason?: string) => call(overrideLoadMismatch, "admin", { orderId: "b1" }, { stage, reason });

describe("count helpers", () => {
  it("parses only non-empty maps of positive whole numbers", () => {
    expect(parseCounts({ a: 2 })).toEqual({ a: 2 });
    for (const bad of [null, [], {}, { a: 0 }, { a: 1.5 }, { a: "2" }]) expect(parseCounts(bad)).toBeNull();
  });

  it("diffs both ways and honours an approval only for the exact counts", () => {
    expect(diffCounts({ a: 6 }, { a: 10 })).toEqual([{ product_id: "a", expected: 6, actual: 10 }]);
    expect(diffCounts({ a: 6 }, { a: 6, b: 1 })).toEqual([{ product_id: "b", expected: 0, actual: 1 }]);
    const approval = { by: "u", reason: "r", at: "t", counts: { a: 10 } };
    expect(isApproved(approval, { a: 10 })).toBe(true);
    expect(isApproved(approval, { a: 11 })).toBe(false);
    expect(isApproved(null, { a: 10 })).toBe(false);
  });
});

describe("gate-out", () => {
  it("blocks shipping until staff have scanned the load", async () => {
    const { status, json, nextCalled } = await ship();
    expect(status).toBe(409);
    expect(json.code).toBe("GATE_OUT_REQUIRED");
    expect(nextCalled).toBe(false);
  });

  it("flags 10 loaded against 6 ordered, keeps the scan, and still blocks shipping", async () => {
    const { status, json } = await gateOut({ "prod-a": 10 });
    expect(status).toBe(409);
    expect(json.code).toBe("LOAD_MISMATCH");
    expect(json.mismatches).toEqual([{ product_id: "prod-a", expected: 6, actual: 10 }]);
    const shipped = await ship();
    expect(shipped.status).toBe(409);
    expect(shipped.json.code).toBe("LOAD_MISMATCH");
  });

  it("needs a reason, and a recorded count, before an admin can approve", async () => {
    expect((await override("gate_out", "  ")).status).toBe(400);
    expect((await override("nonsense", "ok")).status).toBe(400);
    expect((await override("delivery", "ok")).status).toBe(409);
  });

  it("lets shipping through once an admin approves that exact count, and not after a rescan", async () => {
    expect((await override("gate_out", "Customer added an order by phone")).status).toBe(200);
    expect((await ship()).nextCalled).toBe(true);
    expect((await gateOut({ "prod-a": 11 })).status).toBe(409);
    expect((await ship()).nextCalled).toBe(false);
  });

  it("passes shipping when the scan equals the order", async () => {
    expect((await gateOut({ "prod-a": 6 })).status).toBe(200);
    expect((await ship()).nextCalled).toBe(true);
  });
});

describe("delivery confirmation", () => {
  it("requires the delivered counts", async () => {
    const { status, json } = await confirm();
    expect(status).toBe(400);
    expect(json.code).toBe("DELIVERED_COUNTS_REQUIRED");
  });

  it("blocks a count that differs from what left the warehouse, until an admin approves it", async () => {
    const blocked = await confirm({ "prod-a": 5 });
    expect(blocked.status).toBe(409);
    expect(blocked.json.code).toBe("DELIVERY_MISMATCH");
    expect((await override("delivery", "Customer refused one pack")).status).toBe(200);
    expect((await confirm({ "prod-a": 5 })).nextCalled).toBe(true);
    expect((await confirm({ "prod-a": 4 })).nextCalled).toBe(false);
  });

  it("passes a matching count", async () => {
    expect((await confirm({ "prod-a": 6 })).nextCalled).toBe(true);
  });
});

describe("after shipping", () => {
  it("locks the gate-out count", async () => {
    await db.update(order_pallets).set({ status: "shipped" });
    expect((await gateOut({ "prod-a": 6 })).status).toBe(409);
  });
});
