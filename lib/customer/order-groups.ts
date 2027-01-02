import type { Order, OrderItem } from "@/backend/core/types";
import type { StatusGroup } from "@/components/customer/status-tag";
import { getMalaysiaTodayDate, malaysiaDateStartIso } from "@/lib/datetime/malaysia";
import { summarizeFulfilStatus } from "@/lib/orders/fulfilment-status";

export type OrderShopStatus = "to_pay" | "paid" | "to_collect" | "upcoming" | "completed" | "date_passed" | "cancelled" | "refunded";

export const ORDER_STATUS_GROUP: Record<OrderShopStatus, StatusGroup> = {
  to_pay: "you", paid: "ready", to_collect: "ready", upcoming: "ready",
  completed: "done", date_passed: "stop", cancelled: "stop", refunded: "stop",
};

export type OrderShopGroup = {
  outletId: string;
  items: OrderItem[];
  status: OrderShopStatus;
  group: StatusGroup;
  /** The earliest booking still to come in this section. */
  nextStartsAt: string | null;
};

const DAY_MS = 86_400_000;

/** A booking stays open for its whole day in Malaysia, and a stay until the day it checks out. */
function isStillOpen(item: OrderItem, now: number): boolean {
  const nights = item.categorySlug === "accommodation" ? item.nights ?? 1 : 0;
  return Date.parse(item.slotStartsAt!) + nights * DAY_MS >= Date.parse(malaysiaDateStartIso(getMalaysiaTodayDate(new Date(now))));
}

function sectionStatus(order: Order, items: OrderItem[], now: number): OrderShopStatus {
  if (order.status === "PENDING_PAYMENT") return "to_pay";
  if (order.status === "CANCELLED") return "cancelled";
  if (order.status === "REFUNDED") return "refunded";
  if (order.status === "COMPLETED") return "completed";
  const known = items.flatMap((item) => (item.fulfilStatus ? [item.fulfilStatus] : []));
  if (known.length < items.length) return "paid";
  const summary = summarizeFulfilStatus(order.status.toLowerCase(), known);
  if (summary === "fulfilled") return "completed";
  if (summary === "cancelled") return "cancelled";
  const open = items.filter((item) => item.fulfilStatus !== "fulfilled" && item.fulfilStatus !== "cancelled");
  if (open.some((item) => !item.slotStartsAt)) return "to_collect";
  return open.some((item) => isStillOpen(item, now)) ? "upcoming" : "date_passed";
}

/** One section per shop, in the order the items were bought. Items without a shop (event stalls) share one section. */
export function groupOrderByShop(order: Order, now: number): OrderShopGroup[] {
  const shops = new Map<string, OrderItem[]>();
  for (const item of order.items) shops.set(item.outletId, [...(shops.get(item.outletId) ?? []), item]);
  return [...shops].map(([outletId, items]) => {
    const status = sectionStatus(order, items, now);
    const coming = items.filter((item) => item.slotStartsAt && isStillOpen(item, now)).map((item) => item.slotStartsAt!).sort();
    return { outletId, items, status, group: ORDER_STATUS_GROUP[status], nextStartsAt: status === "upcoming" ? coming[0] ?? null : null };
  });
}

export type OrderStep = {
  key: "placed" | OrderShopStatus;
  state: "done" | "now" | "next";
  finishedShops?: number;
  totalShops?: number;
};

/** Where the order stands. Only the moments we really know are steps; nothing records when a shop starts preparing. */
export function orderSteps(order: Order, now: number): OrderStep[] {
  const placed: OrderStep = { key: "placed", state: "done" };
  if (order.status === "CANCELLED") return [placed, { key: "cancelled", state: "now" }];
  if (order.status === "REFUNDED") return [placed, { key: "paid", state: "done" }, { key: "refunded", state: "now" }];

  const shops = groupOrderByShop({ ...order, status: "PAID" }, now);
  const open = shops.filter((shop) => shop.status !== "completed" && shop.status !== "cancelled");
  const handover = open.length > 0 && open.every((shop) => shop.status === "upcoming") ? "upcoming" : "to_collect";
  if (order.status === "PENDING_PAYMENT") return [placed, { key: "to_pay", state: "now" }, { key: handover, state: "next" }, { key: "completed", state: "next" }];
  const isDone = order.status === "COMPLETED" || open.length === 0;
  return [
    placed,
    { key: "paid", state: "done" },
    { key: handover, state: isDone ? "done" : "now", finishedShops: shops.length - open.length, totalShops: shops.length },
    { key: "completed", state: isDone ? "done" : "next" },
  ];
}
