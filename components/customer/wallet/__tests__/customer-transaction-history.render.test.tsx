import React, { act } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { installTestDom, type TestDocument, type TestElement, type TestNode } from "@/components/shared/__tests__/render-test-dom";

const mocks = vi.hoisted(() => ({ page: vi.fn() }));
const t = (key: string) => key;
const i18n = { language: "en" };
vi.mock("@/backend/domains/commerce", () => ({ getCustomerWalletTransactionPage: mocks.page }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t, i18n }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...props }: { children?: React.ReactNode; href: string }) => <a href={href} {...props}>{children}</a> }));
vi.mock("@/components/shared/pagination", () => ({
  Pagination: ({ currentPage, totalPages, onPageChange }: { currentPage: number; totalPages: number; onPageChange: (page: number) => void }) =>
    <button type="button" data-pager={`${currentPage}/${totalPages}`} onClick={() => onPageChange(currentPage + 1)}>next</button>,
}));

const row = (over: Record<string, unknown>) => ({
  id: "tx", userId: "alice", walletId: "wallet", orderId: null, withdrawalId: null, type: "topup", amount: 10,
  bucket: "topup", direction: "credit", note: null, createdAt: "2026-12-20T08:00:00Z", ...over,
});

describe("customer wallet activity", () => {
  let doc: TestDocument;
  let container: TestElement;
  let root: ReturnType<typeof import("react-dom/client").createRoot>;
  let createRoot: typeof import("react-dom/client").createRoot;
  let History: typeof import("../customer-transaction-history").CustomerTransactionHistory;

  beforeAll(async () => {
    doc = installTestDom();
    ({ createRoot } = await import("react-dom/client"));
    ({ CustomerTransactionHistory: History } = await import("../customer-transaction-history"));
  });
  beforeEach(() => {
    mocks.page.mockReset();
    mocks.page.mockResolvedValue({ transactions: [], total: 0 });
    container = doc.createElement("div");
    doc.body.appendChild(container as unknown as TestNode);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    doc.body.removeChild(container as unknown as TestNode);
  });

  async function render(pendingRewards = 0) {
    root = createRoot(container as unknown as Element);
    await act(async () => { root.render(<History userId="alice" refreshKey={0} pendingRewards={pendingRewards} />); });
    await act(async () => { await Promise.resolve(); });
  }
  function all(node: TestElement = container): TestElement[] {
    return [node, ...Array.from(node.childNodes as unknown as TestElement[]).filter((child) => child.nodeType === 1).flatMap((child) => all(child))];
  }
  const buttons = () => all().filter((el) => el.tagName === "BUTTON");
  const links = () => all().filter((el) => el.tagName === "A").map((el) => el.getAttribute("href"));
  async function press(el: TestElement) {
    const key = Object.keys(el).find((name) => name.startsWith("__reactProps$"))!;
    await act(async () => { (el as unknown as Record<string, { onClick: () => void }>)[key].onClick(); });
    await act(async () => { await Promise.resolve(); });
  }
  const filter = (name: string) => buttons().find((el) => el.textContent === `ui.wallet.historyFilters.types.${name}`)!;

  it("offers the six categories and asks the database for the chosen one from page 1", async () => {
    mocks.page.mockResolvedValue({ transactions: [row({})], total: 60 });
    await render();
    for (const name of ["all", "topup", "spend", "earnings", "withdrawals", "refund"]) expect(filter(name)).toBeTruthy();
    expect(buttons().some((el) => el.textContent?.includes("adjustment"))).toBe(false);
    await press(buttons().find((el) => el.getAttribute("data-pager") === "1/3")!);
    expect(mocks.page.mock.lastCall?.[1]).toMatchObject({ type: "all", page: 2 });
    await press(filter("refund"));
    expect(mocks.page.mock.lastCall?.[1]).toMatchObject({ type: "refund", direction: "all", from: "", to: "", page: 1 });
    expect(filter("refund").getAttribute("aria-pressed")).toBe("true");
  });

  it("links a withdrawal to its receipt and a purchase to its order, and marks card payments", async () => {
    mocks.page.mockResolvedValue({ total: 4, transactions: [
      row({ id: "w", type: "withdrawal_reserve", direction: "debit", withdrawalId: "w-1", withdrawalStatus: "pending" }),
      row({ id: "o", type: "spend", direction: "debit", orderId: "o-1", orderReference: "ORD-1", walletId: null }),
      row({ id: "e", type: "earnings", orderId: "someone-elses" }),
      row({ id: "t" }),
    ] });
    await render();
    expect(links()).toEqual(["/customer/wallet/withdrawals/w-1", "/customer/orders/o-1"]);
    expect(container.textContent).toContain("ui.wallet.withdrawalStatus.review");
    expect(container.textContent).toContain("ORD-1");
    expect(container.textContent?.split("ui.wallet.cardPayment")).toHaveLength(2);
  });

  it("shows pending rewards once under All and opens the earnings from there", async () => {
    await render(18);
    const pending = buttons().find((el) => el.textContent?.includes("ui.wallet.pendingRewards"))!;
    expect(pending.textContent).toContain("18.00");
    await press(pending);
    expect(mocks.page.mock.lastCall?.[1]).toMatchObject({ type: "earnings", page: 1 });
    expect(container.textContent).not.toContain("ui.wallet.pendingRewardsHint");
  });

  it("hides the pending row when nothing is pending and offers a retry after an error", async () => {
    mocks.page.mockRejectedValue(new Error("offline"));
    await render(0);
    expect(container.textContent).not.toContain("ui.wallet.pendingRewards");
    const calls = mocks.page.mock.calls.length;
    await press(buttons().find((el) => el.textContent === "ui.wallet.historyFilters.retry")!);
    expect(mocks.page.mock.calls.length).toBe(calls + 1);
  });
});
