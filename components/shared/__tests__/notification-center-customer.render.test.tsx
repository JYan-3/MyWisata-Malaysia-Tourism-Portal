import React, { act } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installTestDom, type TestDocument, type TestElement, type TestNode } from "@/components/shared/__tests__/render-test-dom";

const mocks = vi.hoisted(() => ({ fetch: vi.fn() }));
const t = (key: string) => key;
const i18n = { language: "en", resolvedLanguage: "en" };
const user = { id: "u1" };
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t, i18n }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: { children?: React.ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/components/providers/auth", () => ({ useAuth: () => ({ currentUser: user }) }));
vi.mock("@/components/shared/pagination", () => ({ Pagination: () => null }));
vi.mock("@/components/shared/toolbar-select", () => ({
  ToolbarSelect: ({ options, onChange }: { options: { value: string; label: string }[]; onChange: (value: string) => void }) => <>{options.map((option) => <button key={option.value} type="button" data-option={option.value} onClick={() => onChange(option.value)}>{option.label}</button>)}</>,
}));

const categories = [{ value: "all", label: "All" }, { value: "wallet", label: "Wallet" }, { value: "unread", label: "Unread" }];
const item = { id: "n1", type: "order_paid", title: "Paid", body: "Body", link: "/customer/orders/o1", category: "bookings_purchases", metadata: {}, readAt: null, createdAt: "2026-12-29T02:40:00Z" };
const page = (items: object[]) => Response.json({ data: { items, page: 1, pageSize: 15, total: items.length, totalPages: 1 } });

describe("notification list", () => {
  let doc: TestDocument;
  let container: TestElement;
  let root: ReturnType<typeof import("react-dom/client").createRoot>;
  let createRoot: typeof import("react-dom/client").createRoot;
  let Center: typeof import("../notification-center").NotificationCenter;

  beforeAll(async () => {
    doc = installTestDom();
    ({ createRoot } = await import("react-dom/client"));
    ({ NotificationCenter: Center } = await import("../notification-center"));
  });
  beforeEach(() => {
    mocks.fetch.mockReset();
    mocks.fetch.mockImplementation(async () => page([item]));
    vi.stubGlobal("fetch", mocks.fetch);
    container = doc.createElement("div");
    doc.body.appendChild(container as unknown as TestNode);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    doc.body.removeChild(container as unknown as TestNode);
    vi.unstubAllGlobals();
  });
  async function settle() { for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); }); }
  async function render(scope: "customer" | "staff") {
    root = createRoot(container as unknown as Element);
    await act(async () => { root.render(<Center scope={scope} categories={categories} />); });
  }
  const all = (node: TestElement = container): TestElement[] => [node, ...Array.from(node.childNodes as unknown as TestElement[]).filter((child) => child.nodeType === 1).flatMap((child) => all(child))];
  async function press(match: (el: TestElement) => boolean) {
    const button = all().find((el) => el.tagName === "BUTTON" && match(el))!;
    const key = Object.keys(button).find((name) => name.startsWith("__reactProps$"))!;
    await act(async () => { (button as unknown as Record<string, { onClick: () => void }>)[key].onClick(); });
    await settle();
  }
  const lastUrl = () => new URL(String(mocks.fetch.mock.lastCall?.[0]), "https://site.test").searchParams;

  it("lets a customer combine a category with unread only", async () => {
    await render("customer");
    await settle();
    await press((el) => el.getAttribute("data-option") === "wallet");
    await press((el) => el.textContent === "notifications.unreadOnly");
    expect(lastUrl().get("category")).toBe("wallet");
    expect(lastUrl().get("read")).toBe("unread");
    await press((el) => el.textContent === "notifications.unreadOnly");
    expect(lastUrl().get("read")).toBeNull();
  });

  it("says it is loading instead of empty, then names the button of a linked row", async () => {
    let finish: (value: Response) => void = () => {};
    mocks.fetch.mockImplementation(() => new Promise<Response>((resolve) => { finish = resolve; }));
    await render("customer");
    expect(container.textContent).toContain("states.loadingEllipsis");
    expect(container.textContent).not.toContain("notifications.noNotificationsFound");
    finish(page([item]));
    await settle();
    expect(container.textContent).toContain("notifications.actions.view");
  });

  it("keeps the staff list on tabs, without the customer controls", async () => {
    await render("staff");
    await settle();
    expect(all().filter((el) => el.getAttribute("role") === "tab")).toHaveLength(3);
    expect(container.textContent).not.toContain("notifications.unreadOnly");
    expect(container.textContent).not.toContain("notifications.actions.view");
  });
});
