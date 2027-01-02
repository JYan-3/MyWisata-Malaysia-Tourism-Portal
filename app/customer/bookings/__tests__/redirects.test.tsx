import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ user: { id: "owner" } as { id: string } | null, lookup: vi.fn(), filters: [] as unknown[][] }));
vi.mock("next/navigation", () => ({ redirect: (href: string) => { throw new Error(`redirect:${href}`); } }));
vi.mock("next/link", () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/i18n/server", () => ({ getServerTranslation: async () => ({ t: (key: string) => key }) }));
vi.mock("@/components/shared/empty-state", () => ({ EmptyState: ({ title, action }: { title: string; action: React.ReactNode }) => <div>{title}{action}</div> }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const query: Record<string, unknown> = { maybeSingle: () => mocks.lookup() };
    for (const method of ["select", "eq"]) query[method] = (...args: unknown[]) => { mocks.filters.push([method, ...args]); return query; };
    return { auth: { getUser: async () => ({ data: { user: mocks.user } }) }, from: () => query };
  },
}));

import BookingPage from "@/app/customer/bookings/[id]/page";
import ActivityPage from "@/app/customer/activity/page";
import CalendarPage from "@/app/customer/calendar/page";

const BOOKING = "11111111-1111-4111-8111-111111111111";
const open = (id = BOOKING) => BookingPage({ params: Promise.resolve({ id }) });

beforeEach(() => {
  mocks.user = { id: "owner" };
  mocks.filters.length = 0;
  mocks.lookup.mockReset();
  mocks.lookup.mockResolvedValue({ data: null, error: null });
});

describe("booking addresses", () => {
  it("opens the order the booking belongs to, for its own customer only", async () => {
    mocks.lookup.mockResolvedValue({ data: { order_items: { order_id: "order-1" } }, error: null });
    await expect(open()).rejects.toThrow("redirect:/customer/orders/order-1");
    expect(mocks.filters).toContainEqual(["eq", "customer_id", "owner"]);
  });

  it("says the booking was not found for an unknown or foreign one, and never queries a broken id", async () => {
    expect(renderToStaticMarkup(await open())).toContain("ui.states.noBooking");
    mocks.lookup.mockClear();
    expect(renderToStaticMarkup(await open("not-a-uuid"))).toContain("ui.states.noBooking");
    expect(mocks.lookup).not.toHaveBeenCalled();
  });

  it("asks a guest to sign in first and comes back", async () => {
    mocks.user = null;
    await expect(open()).rejects.toThrow(encodeURIComponent(`/customer/bookings/${BOOKING}`));
    expect(mocks.lookup).not.toHaveBeenCalled();
  });
});

describe("old My Activity addresses", () => {
  const activity = (params: Record<string, string>) => ActivityPage({ searchParams: Promise.resolve(params) });

  it("opens the matching view of My Orders", async () => {
    await expect(activity({ tab: "orders" })).rejects.toThrow(/redirect:\/customer\/orders$/);
    await expect(activity({ tab: "itinerary" })).rejects.toThrow(/redirect:\/customer\/orders\?view=calendar$/);
    await expect(activity({ tab: "itinerary", history: "true" })).rejects.toThrow("view=calendar&history=true");
    expect(() => CalendarPage()).toThrow("redirect:/customer/orders?view=calendar");
  });
});
