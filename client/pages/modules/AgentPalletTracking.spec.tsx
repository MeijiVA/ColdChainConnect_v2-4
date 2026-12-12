// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { useAuth } from "@/hooks/useAuth";
import { AgentPalletTracking } from "./AgentPalletTracking";
import type { InventoryBatch, PalletItem } from "@shared/api";

const orderA = "aaaaaaaa-1111-4111-8111-111111111111";
const orderB = "bbbbbbbb-2222-4222-8222-222222222222";
const emptyOrder = "cccccccc-3333-4333-8333-333333333333";
const palletA = "12345678-1111-4111-8111-111111111111";
const palletB = "87654321-2222-4222-8222-222222222222";

const orderNumbers: Record<string, string> = {
  [orderA]: "ORD-2026-000001",
  [orderB]: "ORD-2026-000002",
  [emptyOrder]: "ORD-2026-000003",
};
const palletNumbers: Record<string, string> = {
  [palletA]: "PLT-2026-000001",
  [palletB]: "PLT-2026-000002",
};

const booking = (id: string, store: string) => ({
  id,
  order_number: orderNumbers[id] ?? null,
  customer_id: id,
  customer: { store_name: store, location: `${store} location` },
});
const pallet = (id: string, order_id: string, items: PalletItem[] = []) => ({
  id,
  pallet_number: palletNumbers[id] ?? null,
  order_id,
  status: "draft",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  items,
});

let bookings: ReturnType<typeof booking>[];
let pallets: ReturnType<typeof pallet>[];
let batches: InventoryBatch[];

function Navigation() {
  const navigate = useNavigate();
  return (
    <button onClick={() => navigate(`/?order=${orderNumbers[orderB]}`)}>
      Scan next
    </button>
  );
}

function renderTracking(code?: string) {
  return render(
    <MemoryRouter
      initialEntries={[code ? `/?order=${encodeURIComponent(code)}` : "/"]}
    >
      <Navigation />
      <AgentPalletTracking />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  bookings = [
    booking(orderA, "Alpha"),
    booking(orderB, "Bravo"),
    booking(emptyOrder, "Empty"),
  ];
  pallets = [pallet(palletA, orderA), pallet(palletB, orderB)];
  batches = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      const bodies: Record<string, unknown> = {
        "/api/bookings": bookings,
        "/api/pallets": pallets,
        "/api/products": [],
        "/api/inventory-batches?include_archived=true": batches,
        "/api/agent-schedule": { deliveries: [] },
      };
      return { ok: true, json: async () => bodies[url] };
    }),
  );
  useAuth.setState({ token: "token" });
});

afterEach(() => {
  cleanup();
  useAuth.setState({ user: null, token: null });
  vi.unstubAllGlobals();
});

describe("Agent pallet barcode tracking", () => {
  it("opens the pallet business number, ignoring case and whitespace", async () => {
    renderTracking("  plt-2026-000001  ");
    expect(await screen.findByText("Scanned pallet")).toBeTruthy();
    expect(screen.getByText(/Move PLT-2026-000001/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mark prepared" })).toBeTruthy();
  });

  it("advances the full pallet ID resolved from a business number scan", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input, init) => {
      if (init?.method === "PATCH") {
        return {
          ok: true,
          json: async () => ({
            ...pallet(palletA, orderA),
            status: "prepared",
          }),
        } as Response;
      }
      const bodies: Record<string, unknown> = {
        "/api/bookings": bookings,
        "/api/pallets": pallets,
        "/api/products": [],
        "/api/inventory-batches?include_archived=true": batches,
        "/api/agent-schedule": { deliveries: [] },
      };
      return { ok: true, json: async () => bodies[String(input)] } as Response;
    });
    renderTracking("PLT-2026-000001");
    await screen.findByText("Scanned pallet");
    fireEvent.click(screen.getByRole("button", { name: "Mark prepared" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        `/api/pallets/${palletA}/status`,
        expect.objectContaining({
          method: "PATCH",
          body: JSON.stringify({ status: "prepared" }),
        }),
      ),
    );
  });

  it("filters the list for an order business number", async () => {
    renderTracking("ord-2026-000001");
    expect(await screen.findByText("Alpha")).toBeTruthy();
    await waitFor(() =>
      expect(
        (
          screen.getByPlaceholderText(
            "Search pallet, order, or customer",
          ) as HTMLInputElement
        ).value,
      ).toBe("ORD-2026-000001"),
    );
    expect(screen.queryByText("Bravo")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Scanned pallet")).toBeNull();
  });

  it.each([palletA, palletA.toUpperCase(), "PLT-12345678"])(
    "opens a pallet by full ID or legacy short code %s",
    async (code) => {
      renderTracking(code);
      expect(await screen.findByText("Scanned pallet")).toBeTruthy();
      expect(screen.getByText(/Move PLT-2026-000001/)).toBeTruthy();
    },
  );

  it("filters for a full order ID", async () => {
    renderTracking(orderA.toUpperCase());
    expect(await screen.findByText("Alpha")).toBeTruthy();
    await waitFor(() =>
      expect(
        (
          screen.getByPlaceholderText(
            "Search pallet, order, or customer",
          ) as HTMLInputElement
        ).value,
      ).toBe(orderA),
    );
    expect(screen.queryByText("Bravo")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it.each(["ORD-2026-000003", emptyOrder])(
    "recognizes an order with no pallets: %s",
    async (code) => {
      renderTracking(code);
      expect((await screen.findByRole("alert")).textContent).toBe(
        "ORD-2026-000003 has no pallets yet. Pallets must be created in Preparation first.",
      );
      expect(
        (
          screen.getByPlaceholderText(
            "Search pallet, order, or customer",
          ) as HTMLInputElement
        ).value,
      ).toBe("ORD-2026-000003");
      expect(screen.queryByText("No matching pallets")).toBeNull();
    },
  );

  it.each([
    "PLT-DEADBEEF",
    "ORD-DEADBEEF",
    "not-a-barcode",
    "dddddddd-1111-4111-8111-111111111111",
  ])("reports an unknown code: %s", async (code) => {
    renderTracking(code);
    expect((await screen.findByRole("alert")).textContent).toContain(
      "No pallet or order matches this barcode",
    );
    expect(screen.queryByText("Scanned pallet")).toBeNull();
  });

  it("does not open a pallet when its short code is ambiguous", async () => {
    pallets.push(pallet("12345678-9999-4999-8999-999999999999", orderB));
    renderTracking("PLT-12345678");
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /multiple.*full ID/i,
    );
    expect(screen.queryByText("Scanned pallet")).toBeNull();
  });

  it("detects ambiguous order codes even when one order has no pallets", async () => {
    bookings.push(booking("aaaaaaaa-9999-4999-8999-999999999999", "Another"));
    renderTracking("ORD-AAAAAAAA");
    expect((await screen.findByRole("alert")).textContent).toMatch(
      /multiple.*full ID/i,
    );
    expect(screen.queryByText("Scanned pallet")).toBeNull();
  });

  it("allows manual searching by pallet and order business numbers", async () => {
    renderTracking();
    await screen.findByText("Alpha");
    const input = screen.getByPlaceholderText(
      "Search pallet, order, or customer",
    );
    fireEvent.change(input, { target: { value: "plt-2026-000001" } });
    expect(screen.getByText("Alpha")).toBeTruthy();
    expect(screen.queryByText("Bravo")).toBeNull();
    fireEvent.change(input, { target: { value: "ORD-2026-000002" } });
    expect(screen.getByText("Bravo")).toBeTruthy();
    expect(screen.queryByText("Alpha")).toBeNull();
  });

  it("preserves the loading error instead of reporting an unknown scan", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false })),
    );
    renderTracking("PLT-12345678");
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Could not load pallet tracking",
    );
  });

  it("shows source names from archived loads in pallet tracking", async () => {
    const item: PalletItem = {
      id: "picked-item-1",
      pallet_id: palletA,
      product_id: "prod-1",
      qty_units: 4,
      unit_cost: "2.00",
      batch_item_id: "source-item-1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    };
    pallets[0] = pallet(palletA, orderA, [item]);
    batches = [{
      id: "archived-source",
      name: "Archived Morning Load",
      status: "closed",
      created_at: "2025-12-01T00:00:00Z",
      updated_at: "2025-12-01T00:00:00Z",
      items: [{
        id: "source-item-1",
        batch_id: "archived-source",
        product_id: "prod-1",
        qty_units: 4,
        unit_cost: "2.00",
        created_at: "2025-12-01T00:00:00Z",
        updated_at: "2025-12-01T00:00:00Z",
      }],
    }];

    renderTracking();
    await screen.findByText("Alpha");
    fireEvent.click(screen.getByRole("button", { name: /View items/ }));
    expect(screen.getByText("From Archived Morning Load")).toBeTruthy();
    expect(fetch).toHaveBeenCalledWith(
      "/api/inventory-batches?include_archived=true",
      expect.anything(),
    );
  });

  it("reports when source loads cannot be retrieved", async () => {
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      const bodies: Record<string, unknown> = {
        "/api/bookings": bookings,
        "/api/pallets": pallets,
        "/api/products": [],
        "/api/agent-schedule": { deliveries: [] },
      };
      if (url === "/api/inventory-batches?include_archived=true") {
        return { ok: false, status: 503 } as Response;
      }
      return { ok: true, json: async () => bodies[url] } as Response;
    });

    renderTracking();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Could not load source loads (HTTP 503)",
    );
  });

  it("handles a new scan after an earlier scanned pallet", async () => {
    renderTracking("PLT-12345678");
    await screen.findByText("Scanned pallet");
    fireEvent.click(screen.getByText("Scan next"));
    expect(await screen.findByText("Bravo")).toBeTruthy();
    expect(screen.queryByText("Scanned pallet")).toBeNull();
    expect(screen.queryByText("Alpha")).toBeNull();
  });
});
