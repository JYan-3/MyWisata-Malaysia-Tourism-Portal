"use client";

import { useTranslation } from "react-i18next";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, List, Package, QrCode, X } from "lucide-react";
import { Pagination } from "@/components/shared/pagination";
import { useAuth } from "@/components/providers/auth";
import { supabase } from "@/backend/supabase";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { BookingsCalendar } from "@/components/customer/bookings-calendar";
import { DiscoverySearchField } from "@/components/customer/discovery-filters";
import { OrderCard } from "@/components/customer/order-card";
import { ToolbarSelect } from "@/components/shared/toolbar-select";
import type { Order, Outlet } from "@/backend/core/types";
import { isActivityHistory, ordersHref, parseOrdersView, type OrdersView } from "@/lib/customer/activity-navigation";
import type { BookingCalendarScope } from "@/lib/customer/itinerary-calendar";
import { MY_PASS_QR_UNDER_MAINTENANCE, MyPassTrigger } from "@/components/customer/my-pass-dialog";
import { CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import { useVisibleReviewRefresh } from "@/hooks/use-visible-review-refresh";

type OrderFilterStatus = "all" | "PAID" | "COMPLETED" | "CANCELLED" | "REFUNDED" | "PENDING_PAYMENT";
type UpNext = { orderId: string; name: string; startsAt: string; qty: number; outletName: string | null };

const STATUS_OPTIONS: { value: OrderFilterStatus; key: string }[] = [
  { value: "all", key: "ui.orders.allOrders" },
  { value: "PENDING_PAYMENT", key: "ui.orders.shopStatus.to_pay" },
  { value: "PAID", key: "ui.orders.paid" },
  { value: "COMPLETED", key: "ui.orders.completed" },
  { value: "CANCELLED", key: "ui.orders.cancelled" },
  { value: "REFUNDED", key: "ui.orders.refunded" },
];
const SCOPE_OPTIONS: { value: BookingCalendarScope; key: string }[] = [
  { value: "upcoming", key: "ui.calendar.upcoming" },
  { value: "past", key: "ui.calendar.past" },
  { value: "all", key: "ui.calendar.allBookings" },
];
const VIEWS: { value: OrdersView; key: string; icon: typeof List }[] = [
  { value: "list", key: "ui.orders.listView", icon: List },
  { value: "calendar", key: "ui.orders.calendarView", icon: CalendarDays },
];
const PAGE_SIZE = 10;

export default function OrdersPage() {
  const { t: tCustomer, i18n } = useTranslation("customer");
  const { currentUser } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const view = parseOrdersView(searchParams.get("view"));
  const [scope, setScope] = useState<BookingCalendarScope>(isActivityHistory(searchParams.get("history")) ? "past" : "upcoming");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<OrderFilterStatus>("all");
  const [page, setPage] = useState(1);
  type Snapshot = { owner: string; key: string; orders: Order[]; outlets: Pick<Outlet, "id" | "name">[]; total: number; page: number; stats: { total: number }; upNext: UpNext | null; loadedAt: number };
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [failureKey, setFailureKey] = useState<string | null>(null);
  const owner = currentUser?.id ?? "";
  const requestKey = JSON.stringify([owner, query, status, page]);
  const currentKey = useRef(requestKey);
  useEffect(() => { currentKey.current = requestKey; }, [requestKey]);
  const { refresh } = useVisibleReviewRefresh({
    enabled: Boolean(owner) && view === "list",
    identityKey: owner,
    intervalMs: null,
    initialRefresh: true,
    coalesceMs: 150,
    refreshKey: requestKey,
    onRefresh: async (signal) => {
      const key = requestKey;
      const params = new URLSearchParams({ query, status, page: String(page) });
      try {
        const response = await fetch(`/api/customer/orders?${params}`, { signal, cache: "no-store" });
        if (!response.ok) throw Object.assign(new Error("orders_unavailable"), { status: response.status });
        const payload = await response.json();
        if (signal.aborted || currentKey.current !== key) return;
        setSnapshot({ ...payload.data, owner, key, loadedAt: Date.now() });
        setFailureKey(null);
      } catch (error) {
        if (!signal.aborted && currentKey.current === key) setFailureKey(key);
        throw error;
      }
    },
  });
  useEffect(() => {
    if (!owner || view !== "list") return;
    const channel = supabase.channel(`customer-orders-${owner}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "orders", filter: `user_id=eq.${owner}` }, refresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "bookings", filter: `customer_id=eq.${owner}` }, refresh)
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [owner, refresh, view]);
  const data = snapshot?.owner === owner ? snapshot : null;
  const currentData = data?.key === requestKey ? data : null;
  const outletMap = useMemo(() => new Map((data?.outlets ?? []).map((outlet) => [outlet.id, outlet])), [data?.outlets]);
  const error = failureKey === requestKey ? tCustomer("ui.orders.loadError") : "";
  const total = currentData?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const visiblePage = currentData?.page ?? 1;
  const pagedOrders = currentData?.orders ?? [];
  const upNext = data?.upNext ?? null;
  const loading = !currentData && !error;
  const hasFilters = Boolean(query || status !== "all");
  const neverOrdered = data !== null && data.stats.total === 0;
  const locale = i18n.resolvedLanguage === "en" || !i18n.resolvedLanguage ? "en-MY" : i18n.resolvedLanguage;

  function clearFilters() { setPage(1); setQuery(""); setStatus("all"); }

  return (
    <div className="min-h-full bg-background">
      <CustomerPageTitle title={tCustomer("ui.orders.title")} actions={currentUser && !MY_PASS_QR_UNDER_MAINTENANCE ? <MyPassTrigger /> : undefined} />
      <CustomerPageShell wide className="pt-0 sm:pt-0">

        {upNext && (
          <section aria-label={tCustomer("ui.orders.upNext")} className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-2xl border border-border bg-secondary px-4 py-3 sm:px-6">
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="inline-flex items-center gap-2 font-bold text-primary"><CalendarDays size={16} aria-hidden="true" />{tCustomer("ui.orders.upNext")}</span>
              <Link href={`/customer/orders/${upNext.orderId}`} className="min-w-0 break-words font-semibold text-foreground after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-primary">{upNext.name}</Link>
              <span className="text-muted-foreground">
                {[
                  new Date(upNext.startsAt).toLocaleString(locale, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }),
                  `x${upNext.qty}`,
                  upNext.outletName,
                ].filter(Boolean).join(" · ")}
              </span>
            </div>
            <Button asChild className="relative z-10 h-11 max-sm:w-full"><Link href={`/customer/orders/${upNext.orderId}#order-qr`}><QrCode size={16} aria-hidden="true" />{tCustomer("ui.orders.showQr")}</Link></Button>
          </section>
        )}

        <div className="flex flex-col gap-2 sm:flex-row">
          <DiscoverySearchField
            value={query}
            onChange={(value) => { setQuery(value); setPage(1); }}
            placeholder={tCustomer(view === "calendar" ? "ui.calendar.searchBookings" : "ui.orders.search")}
            ariaLabel={tCustomer(view === "calendar" ? "ui.calendar.searchActivity" : "ui.orders.search")}
            maxLength={200}
          />
          <div className="flex gap-2">
            {view === "calendar"
              ? <ToolbarSelect label={tCustomer("ui.calendar.bookingScope")} value={scope} options={SCOPE_OPTIONS.map((option) => ({ value: option.value, label: tCustomer(option.key) }))} onChange={setScope} />
              : <ToolbarSelect label={tCustomer("ui.labels.status")} value={status} options={STATUS_OPTIONS.map((option) => ({ value: option.value, label: tCustomer(option.key) }))} onChange={(value) => { setStatus(value); setPage(1); }} />}
            <div role="group" aria-label={tCustomer("ui.orders.view")} className="flex shrink-0 overflow-hidden rounded-[8px] border border-border">
              {VIEWS.map(({ value, key, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={view === value}
                  onClick={() => router.replace(ordersHref(value), { scroll: false })}
                  className={`inline-flex h-[42px] cursor-pointer items-center gap-2 px-3 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:px-4 ${view === value ? "bg-primary text-primary-foreground" : "text-primary hover:bg-accent hover:text-accent-foreground"}`}
                >
                  <Icon size={16} aria-hidden="true" />{tCustomer(key)}
                </button>
              ))}
            </div>
          </div>
        </div>

        {view === "calendar" ? <BookingsCalendar query={query} scope={scope} onClearSearch={() => setQuery("")} /> : <>
          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-destructive/30 px-4 py-3 text-sm text-destructive">
              <span>{error}</span>
              <Button type="button" variant="outline" size="sm" onClick={refresh}>{tCustomer("ui.actions.retry")}</Button>
            </div>
          )}

          {hasFilters && (
            <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
              {currentData && <p>{tCustomer("ui.orders.found", { count: total })}</p>}
              <button type="button" onClick={clearFilters} className="inline-flex min-h-11 cursor-pointer items-center gap-1 font-semibold text-primary underline-offset-4 hover:underline">
                <X size={14} aria-hidden="true" />{tCustomer("ui.actions.clearFilters")}
              </button>
            </div>
          )}

          {loading ? (
            <p role="status" className="py-16 text-center text-sm text-muted-foreground">{tCustomer("ui.states.loading")}</p>
          ) : error && !currentData ? null : total === 0 ? (
            <EmptyState
              icon={<Package size={40} />}
              title={neverOrdered ? tCustomer("ui.states.noOrders") : tCustomer("ui.orders.noMatch")}
              description={neverOrdered ? tCustomer("ui.orders.emptyDescription") : tCustomer("ui.orders.tryFilters")}
              action={neverOrdered
                ? <Button asChild><Link href="/customer">{tCustomer("ui.actions.viewExperiences")}</Link></Button>
                : <Button variant="outline" onClick={clearFilters}>{tCustomer("ui.actions.clearFilters")}</Button>}
            />
          ) : (
            <>
              <div className="flex flex-col gap-4">
                {pagedOrders.map((order) => <OrderCard key={order.id} order={order} outletNames={outletMap} now={currentData!.loadedAt} onChanged={refresh} />)}
              </div>
              <Pagination
                ariaLabel={tCustomer("ui.orders.paginationLabel")}
                currentPage={visiblePage}
                totalPages={pageCount}
                totalItems={total}
                pageSize={PAGE_SIZE}
                onPageChange={setPage}
              />
            </>
          )}
        </>}
      </CustomerPageShell>
    </div>
  );
}
