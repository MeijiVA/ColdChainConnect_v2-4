import { describe, expect, it } from "vitest";
import { optimizeRouteOrder, orderRouteStops } from "./routeOrder";

describe("optimizeRouteOrder", () => {
  it("orders points along a line instead of zig-zagging", () => {
    const points = [
      { id: "a", latitude: 14.0, longitude: 121.0 },
      { id: "c", latitude: 14.2, longitude: 121.0 },
      { id: "b", latitude: 14.1, longitude: 121.0 },
      { id: "d", latitude: 14.3, longitude: 121.0 },
    ];

    expect(optimizeRouteOrder(points).map((point) => point.id)).toEqual(["a", "b", "c", "d"]);
  });

  it("keeps stops without coordinates at the end", () => {
    const points = [
      { id: "x", latitude: null, longitude: null },
      { id: "a", latitude: 14.0, longitude: 121.0 },
      { id: "b", latitude: 14.1, longitude: 121.0 },
      { id: "c", latitude: 14.2, longitude: 121.0 },
    ];

    expect(optimizeRouteOrder(points).map((point) => point.id)).toEqual(["a", "b", "c", "x"]);
  });

  it("prefers saved route sequence over coordinates and input order", () => {
    const points = [
      { id: "b", route_order: 1, latitude: 14.1, longitude: 121.0 },
      { id: "a", route_order: 0, latitude: 14.0, longitude: 121.0 },
    ];

    expect(orderRouteStops(points).map((point) => point.id)).toEqual(["a", "b"]);
  });

  it("uses deterministic distance ordering when no saved sequence exists", () => {
    const points = [
      { id: "c", latitude: 14.2, longitude: 121.0 },
      { id: "a", latitude: 14.0, longitude: 121.0 },
      { id: "b", latitude: 14.1, longitude: 121.0 },
    ];

    expect(orderRouteStops(points).map((point) => point.id)).toEqual(["a", "b", "c"]);
  });
});
