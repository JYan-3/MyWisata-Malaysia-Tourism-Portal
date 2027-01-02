import { describe, expect, it } from "vitest";
import type { Order, OrderItem } from "@/backend/core/types";
import { groupOrderByShop, orderSteps } from "@/lib/customer/order-groups";

const NOW = Date.parse("2027-01-02T04:00:00Z");
const item = (over: Partial<OrderItem> = {}): OrderItem => ({ activityId: "a", activityName: "Item", variantLabel: "", unitPrice: 10, qty: 1, outletId: "shop-1", fulfilStatus: "pending", ...over });
const order = (items: OrderItem[], status: Order["status"] = "PAID") => ({ id: "o", status, items }) as Order;
const statuses = (value: Order) => groupOrderByShop(value, NOW).map(({ outletId, status, group }) => [outletId, status, group]);

describe("order sections by shop", () => {
  it("keeps one section per shop in the order of the items", () => {
    const groups = groupOrderByShop(order([item({ outletId: "b" }), item({ outletId: "a" }), item({ outletId: "b" })]), NOW);
    expect(groups.map((group) => [group.outletId, group.items.length])).toEqual([["b", 2], ["a", 1]]);
  });

  it.each([
    ["PENDING_PAYMENT", "to_pay", "you"],
    ["CANCELLED", "cancelled", "stop"],
    ["REFUNDED", "refunded", "stop"],
  ] as const)("lets a %s order win over its items", (status, key, group) => {
    expect(statuses(order([item({ fulfilStatus: "fulfilled" })], status))).toEqual([["shop-1", key, group]]);
  });

  it("waits for collection until everything is handed over", () => {
    expect(statuses(order([item({ fulfilStatus: "fulfilled" }), item()]))).toEqual([["shop-1", "to_collect", "ready"]]);
    expect(statuses(order([item({ fulfilStatus: "fulfilled" })]))).toEqual([["shop-1", "completed", "done"]]);
    expect(statuses(order([item({ fulfilStatus: "fulfilled" }), item({ fulfilStatus: "cancelled" })]))).toEqual([["shop-1", "completed", "done"]]);
  });

  it("separates coming bookings from missed ones", () => {
    const future = item({ slotStartsAt: "2027-01-06T02:00:00Z" });
    const past = item({ slotStartsAt: "2026-12-20T02:00:00Z" });
    expect(groupOrderByShop(order([future]), NOW)[0]).toMatchObject({ status: "upcoming", group: "ready", nextStartsAt: "2027-01-06T02:00:00Z" });
    expect(statuses(order([past]))).toEqual([["shop-1", "date_passed", "stop"]]);
    expect(statuses(order([past, future]))).toEqual([["shop-1", "upcoming", "ready"]]);
  });

  it("keeps a booking open on its own day and a stay open until check-out", () => {
    expect(statuses(order([item({ slotStartsAt: "2027-01-02T01:00:00Z" })]))).toEqual([["shop-1", "upcoming", "ready"]]);
    expect(statuses(order([item({ slotStartsAt: "2026-12-31T07:00:00Z", nights: 3, categorySlug: "accommodation" })]))).toEqual([["shop-1", "upcoming", "ready"]]);
    expect(statuses(order([item({ slotStartsAt: "2026-12-28T07:00:00Z", nights: 2, categorySlug: "accommodation" })]))).toEqual([["shop-1", "date_passed", "stop"]]);
  });

  it("does not guess when the item states are unknown", () => {
    expect(statuses(order([item({ fulfilStatus: undefined })]))).toEqual([["shop-1", "paid", "ready"]]);
    expect(statuses(order([item({ fulfilStatus: undefined })], "COMPLETED"))).toEqual([["shop-1", "completed", "done"]]);
  });
});

describe("order progress steps", () => {
  const steps = (value: Order) => orderSteps(value, NOW).map((step) => `${step.key}:${step.state}`);

  it("points at the payment while an order is unpaid", () => {
    expect(steps(order([item()], "PENDING_PAYMENT"))).toEqual(["placed:done", "to_pay:now", "to_collect:next", "completed:next"]);
  });

  it("points at collection or the coming booking once paid, and counts finished shops", () => {
    expect(steps(order([item()]))).toEqual(["placed:done", "paid:done", "to_collect:now", "completed:next"]);
    expect(steps(order([item({ slotStartsAt: "2027-01-06T02:00:00Z" })]))).toEqual(["placed:done", "paid:done", "upcoming:now", "completed:next"]);
    const mixed = orderSteps(order([item({ fulfilStatus: "fulfilled" }), item({ outletId: "b" }), item({ outletId: "c" })]), NOW);
    expect(mixed[2]).toMatchObject({ key: "to_collect", finishedShops: 1, totalShops: 3 });
  });

  it("finishes a completed order and ends a cancelled or refunded one", () => {
    expect(steps(order([item({ fulfilStatus: "fulfilled" })], "COMPLETED"))).toEqual(["placed:done", "paid:done", "to_collect:done", "completed:done"]);
    expect(steps(order([item()], "CANCELLED"))).toEqual(["placed:done", "cancelled:now"]);
    expect(steps(order([item()], "REFUNDED"))).toEqual(["placed:done", "paid:done", "refunded:now"]);
  });
});
