import React, { act } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { findElements, installTestDom, TestEvent, type TestDocument, type TestElement, type TestNode } from "@/components/shared/__tests__/render-test-dom";

const mocks = vi.hoisted(() => ({ fetch: vi.fn(), select: vi.fn() }));
const t = (key: string) => key;
const i18n = { resolvedLanguage: "en" };
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t, i18n }) }));
vi.mock("@/hooks/use-visible-review-refresh", () => ({ useVisibleReviewRefresh: () => ({ refresh: () => {} }) }));

const tickets = [
  { id: "t-old", subject: "Gate at Penang Hill", status: "closed", lastActivityAt: "2026-12-12T02:00:00Z", unread: false },
  { id: "t-new", subject: "Hotel arrival time", status: "in_progress", lastActivityAt: "2026-12-29T02:00:00Z", unread: true },
];
const thread = { id: "thread-1", customer_id: "u1", outlet_id: "o1", vendor_id: "v1", last_message_at: "2026-12-20T02:00:00Z", created_at: "2026-12-20T02:00:00Z", outlets: { id: "o1", name: "Ghee Hiang", city: "George Town", state: "Penang" }, latest_message: null, unread_count: 0 };

describe("support tickets in the chat list", () => {
  let doc: TestDocument;
  let container: TestElement;
  let root: ReturnType<typeof import("react-dom/client").createRoot>;
  let createRoot: typeof import("react-dom/client").createRoot;
  let Inbox: typeof import("../chat-widget/chat-widget-inbox").ChatWidgetInbox;
  let ticketsOk = true;

  beforeAll(async () => {
    doc = installTestDom();
    ({ createRoot } = await import("react-dom/client"));
    ({ ChatWidgetInbox: Inbox } = await import("../chat-widget/chat-widget-inbox"));
  });
  beforeEach(() => {
    ticketsOk = true;
    mocks.select.mockReset();
    mocks.fetch.mockReset();
    mocks.fetch.mockImplementation(async (url: string) => url === "/api/support/tickets"
      ? (ticketsOk ? Response.json({ data: tickets }) : new Response("{}", { status: 503 }))
      : Response.json({ data: { threads: [thread] } }));
    vi.stubGlobal("fetch", mocks.fetch);
    container = doc.createElement("div");
    doc.body.appendChild(container as unknown as TestNode);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    doc.body.removeChild(container as unknown as TestNode);
    vi.unstubAllGlobals();
  });
  async function render(selected: Parameters<typeof Inbox>[0]["selected"] = null) {
    root = createRoot(container as unknown as Element);
    await act(async () => { root.render(<Inbox currentUserId="u1" selected={selected} onSelect={mocks.select} />); });
    for (let i = 0; i < 6; i += 1) await act(async () => { await Promise.resolve(); });
  }
  const buttons = (text: string) => findElements(container, (el) => el.tagName === "BUTTON" && el.textContent.includes(text));
  const press = async (text: string) => { await act(async () => { buttons(text)[0].dispatchEvent(new TestEvent("click", { bubbles: true })); }); };

  it("lists tickets and shop chats together, newest first, and opens the ticket", async () => {
    await render();
    const text = container.textContent;
    expect(text.indexOf("Hotel arrival time")).toBeLessThan(text.indexOf("Ghee Hiang"));
    expect(text.indexOf("Ghee Hiang")).toBeLessThan(text.indexOf("Gate at Penang Hill"));
    expect(text).toContain("ui.support.status.in_progress");
    await press("Hotel arrival time");
    expect(mocks.select).toHaveBeenCalledWith({ kind: "ticket", ticketId: "t-new" });
  });

  it("filters by support, shops and unread, and treats the open ticket as read", async () => {
    await render({ kind: "ticket", ticketId: "t-new" });
    await press("chat.filters.shops");
    expect(buttons("Hotel arrival time")).toHaveLength(0);
    expect(buttons("Ghee Hiang")).toHaveLength(1);
    await press("chat.filters.support");
    expect(buttons("Ghee Hiang")).toHaveLength(0);
    expect(buttons("Gate at Penang Hill")).toHaveLength(1);
    await press("chat.filters.unread");
    expect(buttons("Hotel arrival time")).toHaveLength(0);
  });

  it("keeps the shop chats when the tickets cannot be read", async () => {
    ticketsOk = false;
    await render();
    expect(container.textContent).toContain("ui.support.loadError");
    expect(buttons("Ghee Hiang")).toHaveLength(1);
  });
});
