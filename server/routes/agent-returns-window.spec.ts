// 72-hour return window (from delivery_items.completed_at), admin-only override, and agent ownership.
// In-memory Postgres; the shared DB is never touched.
import { beforeAll, afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { Request, Response } from "express";
import { eq } from "drizzle-orm";
import { db } from "../db";
import {
  agent_returns, audit_logs, bookings, customers, deliveries, delivery_items, invoice_items, invoices, products, trucks,
} from "../db/schema";
import type { AuthRequest } from "../middleware/auth";
import { createAgentReturn } from "./agent-returns";
import { seedUsers } from "../test/test-db";

vi.mock("../db", async () => {
  const { createTestDb: create } = await import("../test/test-db");
  return { db: (await create()).db };
});

const HOUR = 60 * 60 * 1000;
const DELIVERED = new Date("2026-01-10T12:00:00.000Z");
let seeded: Awaited<ReturnType<typeof seedUsers>>;

beforeAll(async () => {
  vi.stubEnv("DATABASE_URL", "postgres://unused-the-db-module-is-mocked");
  seeded = await seedUsers(db as never);
  await db.insert(customers).values({ id: "cust-1", store_name: "Store One", location: "Somewhere" });
  await db.insert(products).values({ id: "prod-a", name: "Alpha", price: "10.00" });
  await db.insert(trucks).values({ id: "truck-1", license_plate: "AAA-111", district: "d" });
  await db.insert(deliveries).values({ id: "del-1", truck_id: "truck-1" });

  // inv-done: delivered at DELIVERED. inv-pending: delivery not completed. inv-none: never scheduled.
  // inv-other: delivered, owned by the admin (not by the agent).
  const ids = ["inv-done", "inv-pending", "inv-none", "inv-other", "inv-own"];
  await db.insert(bookings).values(ids.map((id) => ({
    id: `book-${id}`, customer_id: "cust-1", created_by: id === "inv-own" ? seeded.agent.id : seeded.admin.id,
  })));
  await db.insert(invoices).values(ids.map((id) => ({
    id, booking_id: `book-${id}`, agent_id: id === "inv-own" ? seeded.agent.id : seeded.admin.id,
    receipt_number: id, customer_name: "Store One", total_amount: "100.00",
  })));
  await db.insert(invoice_items).values(ids.map((id) => ({
    id: `ii-${id}`, invoice_id: id, product_id: "prod-a", product_name: "Alpha", qty_ordered: 100, unit_price: "10.00", amount: "1000.00",
  })));
  await db.insert(delivery_items).values([
    ...["inv-done", "inv-other", "inv-own"].map((id) => ({
      id: `di-${id}`, delivery_id: "del-1", invoice_id: id, destination_customer_id: "cust-1", status: "completed" as const, completed_at: DELIVERED,
    })),
    { id: "di-inv-pending", delivery_id: "del-1", invoice_id: "inv-pending", destination_customer_id: "cust-1" },
  ]);
});

afterEach(() => {
  vi.useRealTimers();
});

afterAll(() => {
  vi.unstubAllEnvs();
});

function nowIs(ms: number) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(ms);
}

async function create(opts: { invoice?: string; role?: "admin" | "agent"; extra?: Record<string, unknown> } = {}) {
  const role = opts.role ?? "admin";
  let status = 200;
  let body: unknown;
  const res = {
    status(code: number) { status = code; return res; },
    json(payload: unknown) { body = payload; return res; },
  } as unknown as Response;
  const user = role === "admin" ? seeded.admin : seeded.agent;
  const req = {
    user: { userId: user.id, username: user.username, role },
    body: {
      invoice_id: opts.invoice ?? "inv-done", customer_id: "cust-1", return_type: "good", reason: "test",
      items: [{ product_id: "prod-a", qty_returned: 1 }], ...opts.extra,
    },
    query: {}, params: {},
  } as unknown as AuthRequest;
  await createAgentReturn(req as Request, res, () => undefined);
  return { status, body: body as any };
}

describe("return window", () => {
  it("allows a return exactly 72 hours after delivery", async () => {
    nowIs(DELIVERED.getTime() + 72 * HOUR);
    expect((await create()).status).toBe(201);
  });

  it("rejects a return one millisecond past 72 hours", async () => {
    nowIs(DELIVERED.getTime() + 72 * HOUR + 1);
    const { status, body } = await create();
    expect(status).toBe(409);
    expect(body.code).toBe("RETURN_WINDOW_EXPIRED");
  });

  it("rejects an invoice with no delivery or an unconfirmed one", async () => {
    nowIs(DELIVERED.getTime() + HOUR);
    for (const invoice of ["inv-none", "inv-pending"]) {
      const { status, body } = await create({ invoice });
      expect(status).toBe(409);
      expect(body.code).toBe("NO_COMPLETED_DELIVERY");
    }
  });
});

describe("late return override", () => {
  const late = () => nowIs(DELIVERED.getTime() + 100 * HOUR);

  it("lets an admin override with a reason, and stores the reason in the audit log", async () => {
    late();
    const before = (await db.select().from(agent_returns)).length;
    const { status, body } = await create({ extra: { override_late_return: true, override_reason: "  Customer closed on weekends " } });
    expect(status).toBe(201);
    expect(await db.select().from(agent_returns)).toHaveLength(before + 1);
    const log = (await db.select().from(audit_logs).where(eq(audit_logs.resource_id, body[0].id)))[0];
    expect(JSON.parse(log.after_state as string).late_return_override.reason).toBe("Customer closed on weekends");
  });

  it("requires a nonempty reason", async () => {
    late();
    for (const override_reason of [undefined, "", "   "]) {
      expect((await create({ extra: { override_late_return: true, override_reason } })).status).toBe(400);
    }
  });

  it("requires the explicit flag, not just a reason", async () => {
    late();
    expect((await create({ extra: { override_reason: "please" } })).status).toBe(409);
    expect((await create({ extra: { override_late_return: "true", override_reason: "please" } })).status).toBe(400);
  });

  it("refuses an agent, even on their own invoice", async () => {
    late();
    const { status } = await create({ invoice: "inv-own", role: "agent", extra: { override_late_return: true, override_reason: "please" } });
    expect(status).toBe(403);
    expect((await create({ invoice: "inv-own", role: "agent" })).status).toBe(409);
  });
});

describe("ownership", () => {
  it("lets an agent return on their own invoice", async () => {
    nowIs(DELIVERED.getTime() + HOUR);
    expect((await create({ invoice: "inv-own", role: "agent" })).status).toBe(201);
  });

  it("hides another user's invoice from an agent", async () => {
    nowIs(DELIVERED.getTime() + HOUR);
    const before = (await db.select().from(agent_returns).where(eq(agent_returns.invoice_id, "inv-other"))).length;
    expect((await create({ invoice: "inv-other", role: "agent" })).status).toBe(404);
    expect(await db.select().from(agent_returns).where(eq(agent_returns.invoice_id, "inv-other"))).toHaveLength(before);
  });
});
