import React, { act } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Order, OrderItem } from "@/backend/core/types";
import { installTestDom, type TestDocument, type TestElement, type TestNode } from "@/components/shared/__tests__/render-test-dom";

const mocks = vi.hoisted(() => ({ push: vi.fn(), assign: vi.fn(), fetch: vi.fn(), changed: vi.fn(), clear: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: { children?: React.ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en", resolvedLanguage: "en" } }) }));
vi.mock("@/components/customer/outlet-chat-button", () => ({ OutletChatButton: () => <button type="button">chat</button> }));
vi.mock("@/lib/checkout/client-idempotency", () => ({ clearAllCheckoutIdempotencyKeys: mocks.clear }));

const item = (over: Partial<OrderItem> = {}): OrderItem => ({ activityId: "a", activityName: "Tau Sar Pneah", variantLabel: "Box of 20", unitPrice: 15.5, qty: 2, outletId: "shop-1", fulfilStatus: "pending", ...over });
const order = (over: Partial<Order> = {}) => ({ id: "order-1", displayId: "ORD-1", userId: "u", status: "PAID", items: [item()], subtotal: 31, discount: 0, total: 31, createdAt: "2026-12-25T06:10:00Z", ...over }) as Order;

describe("order card", () => {
  let doc: TestDocument;
  let container: TestElement;
  let root: ReturnType<typeof import("react-dom/client").createRoot>;
  let createRoot: typeof import("react-dom/client").createRoot;
  let OrderCard: typeof import("../order-card").OrderCard;

  beforeAll(async () => {
    doc = installTestDom();
    ({ createRoot } = await import("react-dom/client"));
    ({ OrderCard } = await import("../order-card"));
  });
  beforeEach(() => {
    for (const mock of Object.values(mocks)) mock.mockReset();
    vi.stubGlobal("fetch", mocks.fetch);
    Object.defineProperty(window, "location", { configurable: true, value: { origin: "https://site.test", href: "https://site.test/", assign: mocks.assign } });
    container = doc.createElement("div");
    doc.body.appendChild(container as unknown as TestNode);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    doc.body.removeChild(container as unknown as TestNode);
    vi.unstubAllGlobals();
  });

  async function render(value: Order) {
    root = createRoot(container as unknown as Element);
    await act(async () => { root.render(<OrderCard order={value} outletNames={new Map([["shop-1", { name: "Ghee Hiang" }]])} now={Date.parse("2027-01-02T04:00:00Z")} onChanged={mocks.changed} />); });
  }
  const all = (node: TestElement = container): TestElement[] => [node, ...Array.from(node.childNodes as unknown as TestElement[]).filter((child) => child.nodeType === 1).flatMap((child) => all(child))];
  const orderLinks = () => all().map((el) => el.getAttribute("href")).filter((href) => href?.startsWith("/customer/orders/"));
  async function press(label: string) {
    const button = all().find((el) => el.tagName === "BUTTON" && el.textContent === label)!;
    const key = Object.keys(button).find((name) => name.startsWith("__reactProps$"))!;
    await act(async () => { (button as unknown as Record<string, { onClick: () => void }>)[key].onClick(); });
    for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); });
  }

  it("opens the details from the whole card and the QR from its button", async () => {
    await render(order());
    expect(orderLinks()).toEqual(["/customer/orders/order-1", "/customer/orders/order-1#order-qr", "/customer/orders/order-1"]);
    expect(container.textContent).toContain("ui.orders.shopStatus.to_collect");
    expect(container.textContent).toContain("31.00");
  });

  it("offers no details for an unpaid order and goes straight to a trusted payment page", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ data: { canResume: true, url: "https://checkout.stripe.com/c/pay" } }));
    await render(order({ status: "PENDING_PAYMENT" }));
    expect(orderLinks()).toEqual([]);
    await press("ui.orders.payNow");
    expect(mocks.assign).toHaveBeenCalledWith("https://checkout.stripe.com/c/pay");
  });

  it.each([
    ["an expired payment", { canResume: false, reason: "expired" }],
    ["an address we do not trust", { canResume: true, url: "https://evil.test/pay" }],
    ["a wallet payment", { canResume: true, provider: "platform_wallet", checkoutSessionId: "c" }],
  ])("sends %s to the order page, which explains it", async (_name, data) => {
    mocks.fetch.mockResolvedValue(Response.json({ data }));
    await render(order({ status: "PENDING_PAYMENT" }));
    await press("ui.orders.payNow");
    expect(mocks.assign).not.toHaveBeenCalled();
    expect(mocks.push).toHaveBeenCalledWith("/customer/orders/order-1");
  });

  it("refreshes the list after a cancellation and never after an unfinished one", async () => {
    mocks.fetch.mockResolvedValue(Response.json({ data: { canReviewCart: true } }));
    await render(order({ status: "PENDING_PAYMENT" }));
    await press("ui.orders.cancelOrder");
    expect(mocks.fetch).toHaveBeenCalledWith("/api/customer/orders/order-1/payment-session?cancel=1", { method: "POST", cache: "no-store" });
    expect(mocks.changed).toHaveBeenCalledTimes(1);
    mocks.fetch.mockResolvedValue(Response.json({ data: { reason: "processing" } }));
    await press("ui.orders.cancelOrder");
    expect(mocks.changed).toHaveBeenCalledTimes(1);
    expect(mocks.push).toHaveBeenCalledWith("/customer/orders/order-1");
  });

  it("names what it leaves out of a large order", async () => {
    await render(order({ items: Array.from({ length: 12 }, (_, index) => item({ outletId: `shop-${index}` })) }));
    expect(container.textContent).toContain("ui.orders.moreShops");
  });
});
