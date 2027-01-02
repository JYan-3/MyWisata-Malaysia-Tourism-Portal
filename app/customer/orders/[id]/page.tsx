"use client";

import { getMalaysiaTodayDate } from "@/lib/datetime/malaysia";
import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import {
  CalendarDays,
  Check,
  ChevronDown,
  Copy,
  CreditCard,
  MessageCircle,
  Package,
  Printer,
  RefreshCw,
  RotateCcw,
  Store,
  X,
} from "lucide-react";

import { getDiscoveryOutletsByIds } from "@/backend/domains/catalogue";
import { formatStayRange } from "@/lib/customer/booking-view";
import { EmptyState } from "@/components/shared/empty-state";
import { OrderPickupQrCodes } from "@/app/customer/orders/[id]/order-pickup-qr-codes";
import { Button } from "@/components/ui/button";
import type { Booking, Order, Outlet } from "@/backend/core/types";
import { productImageUrl } from "@/lib/storage/product-image";
import { formatMYR } from "@/lib/i18n/format";
import { OrderSteps } from "@/components/customer/order-steps";
import { OutletChatButton } from "@/components/customer/outlet-chat-button";
import { StatusTag } from "@/components/customer/status-tag";
import { CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import { MY_PASS_QR_UNDER_MAINTENANCE, MyPassTrigger } from "@/components/customer/my-pass-dialog";
import { HoldCountdown } from "@/components/customer/hold-countdown";
import { formatRefundItemLabel, pendingRefundStatus, type PublicRefundStatus, RefundRequestDialog } from "@/components/customer/refund-request-dialog";
import { useAuth } from "@/components/providers/auth";
import { useSupportChat } from "@/components/providers/support-chat";
import { formatOrderReference } from "@/lib/checkout/order-reference";
import { clearAllCheckoutIdempotencyKeys } from "@/lib/checkout/client-idempotency";
import { fetchPaymentResume, isTrustedPaymentRedirect, mapPaymentResumeState, type PaymentResumeState } from "@/lib/checkout/payment-resume";
import { groupOrderByShop, ORDER_STATUS_GROUP, orderSteps, type OrderShopGroup, type OrderShopStatus } from "@/lib/customer/order-groups";
import { getOutletShopHref } from "@/lib/customer/shop-navigation";
import { startSettlementPolling } from "@/lib/wallet/settlement-polling";

const MAX_PENDING_ORDER_POLL_ATTEMPTS = 6;
const VISIBLE_SHOPS = 3;
const ORDER_STATUS_KEY: Record<Order["status"], OrderShopStatus> = { DRAFT: "to_pay", PENDING_PAYMENT: "to_pay", PAID: "paid", COMPLETED: "completed", CANCELLED: "cancelled", REFUNDED: "refunded" };
const PANEL_CLASS = "rounded-2xl border border-border bg-card";
const HEADING_CLASS = "font-[family-name:var(--font-display)] text-xl font-bold text-primary";

function dateLabel(value: string, locale: string) {
  return new Date(value).toLocaleDateString(locale === "en" ? "en-MY" : locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kuala_Lumpur",
  });
}

function dateTimeLabel(value: string, locale: string) {
  return new Date(value).toLocaleString(locale === "en" ? "en-MY" : locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kuala_Lumpur",
  });
}

export default function OrderDetailPage() {
  const router = useRouter();
  const { t: tCustomer, i18n } = useTranslation("customer");
  const params = useParams<{ id: string }>();
  const { currentUser } = useAuth();
  const { selectChat } = useSupportChat();

  const [order, setOrder] = useState<Order | null | undefined>(undefined);
  const [loadedAt, setLoadedAt] = useState(0);
  const [orderLoadError, setOrderLoadError] = useState(false);
  const [bookingsUnavailable, setBookingsUnavailable] = useState(false);
  const [outletsUnavailable, setOutletsUnavailable] = useState(false);
  const orderLoadGeneration = useRef(0);
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [outlets, setOutlets] = useState<Outlet[]>([]);
  const [copiedId, setCopiedId] = useState(false);
  const [paymentResume, setPaymentResume] = useState<{
    orderId: string;
    state: PaymentResumeState;
    provider: string | null;
    checkoutSessionId: string | null;
    expiresAt: string | null;
    serverNow: string | null;
  }>({
    orderId: "",
    state: "checking",
    provider: null,
    checkoutSessionId: null,
    expiresAt: null,
    serverNow: null,
  });
  const paymentActionRef = useRef(false);
  const awaitingNavRef = useRef(false);
  const navTimerRef = useRef<number | null>(null);
  const pendingPollAttemptsRef = useRef(0);

  const [refundModalOpen, setRefundModalOpen] = useState(false);
  const [refundMessage, setRefundMessage] = useState<string | null>(null);
  const [refundDialogError, setRefundDialogError] = useState<string | null>(null);
  const [requestingRefund, setRequestingRefund] = useState(false);
  const [refundStatus, setRefundStatus] = useState<PublicRefundStatus | null>(null);
  const [refundStatusUnavailable, setRefundStatusUnavailable] = useState(false);

  const locale = i18n.resolvedLanguage || i18n.language || "en";
  const hasLegacyStayDetails = order && order.stayDetails && order.items.some((item) => item.categorySlug === "accommodation");
  const hasStayDetails = Boolean(hasLegacyStayDetails || order?.items.some((item) => item.categorySlug === "accommodation" && item.stayDetails));

  function paymentMethodLabel(method: string) {
    switch (method.toLowerCase()) {
      case "stripe_card": return tCustomer("ui.orders.paymentMethodStripeCard");
      case "wallet_split": return tCustomer("ui.orders.paymentMethodWalletAndCard");
      case "ewallet": return tCustomer("ui.orders.paymentMethodEWallet");
      case "bank_transfer": return tCustomer("ui.orders.paymentMethodBankTransfer");
      case "wallet":
      case "platform_wallet": return tCustomer("ui.orders.paymentMethodWallet");
      case "mock_card": return tCustomer("ui.orders.paymentMethodDemoCard");
      case "free_reservation": return tCustomer("ui.orders.paymentMethodNoPayment");
      default: return method.replace(/[_-]+/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
    }
  }

  const loadOrder = useCallback(async (options?: { silent?: boolean }) => {
    const silent = options?.silent === true;
    const generation = ++orderLoadGeneration.current;
    if (!silent) {
      setOrder(undefined);
      setOrderLoadError(false);
    }
    try {
      const response = await fetch(`/api/customer/orders/${params.id}`, { cache: "no-store" });
      if (response.status === 404) {
        if (!silent && generation === orderLoadGeneration.current) setOrder(null);
        return;
      }
      if (!response.ok) throw new Error("order_load_failed");
      const payload = await response.json() as { data: { order: Order; bookings: Booking[]; bookingsUnavailable?: boolean; refundStatus: PublicRefundStatus | null; refundStatusUnavailable: boolean } };
      if (generation !== orderLoadGeneration.current) return;
      if (payload.data.order.status === "PAID" || payload.data.order.status === "COMPLETED") {
        clearAllCheckoutIdempotencyKeys();
      }
      setOrder(payload.data.order);
      setLoadedAt(Date.now());
      setBookings(payload.data.bookings ?? []);
      setBookingsUnavailable(Boolean(payload.data.bookingsUnavailable));
      setRefundStatus(payload.data.refundStatus ?? null);
      setRefundStatusUnavailable(payload.data.refundStatusUnavailable ?? false);
      try {
        const nextOutlets = await getDiscoveryOutletsByIds([...payload.data.order.items, ...(payload.data.bookings ?? [])].map((row) => row.outletId));
        if (generation !== orderLoadGeneration.current) return;
        setOutlets(nextOutlets);
        setOutletsUnavailable(false);
      } catch {
        if (generation === orderLoadGeneration.current) { setOutlets([]); setOutletsUnavailable(true); }
      }
    } catch {
      if (!silent && generation === orderLoadGeneration.current) {
        setOrder(undefined);
        setOrderLoadError(true);
      }
    }
  }, [params.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadOrder();
    return () => { orderLoadGeneration.current += 1; };
  }, [loadOrder]);

  useEffect(() => {
    if (!order || order.status !== "PENDING_PAYMENT") return;

    let active = true;
    const refreshResume = () => {
      fetchPaymentResume(order.id)
        .then((result) => {
          if (active) {
            setPaymentResume({
              orderId: order.id,
              state: mapPaymentResumeState(result),
              provider: result.provider ?? null,
              checkoutSessionId: result.checkoutSessionId ?? null,
              expiresAt: result.expiresAt ?? null,
              serverNow: result.serverNow ?? null,
            });
          }
        })
        .catch(() => {
          if (active) {
            setPaymentResume({
              orderId: order.id,
              state: "error",
              provider: null,
              checkoutSessionId: null,
              expiresAt: null,
              serverNow: null,
            });
          }
        });
    };
    refreshResume();
    const releaseNavLock = () => {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
      awaitingNavRef.current = false;
      paymentActionRef.current = false;
      refreshResume();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted || awaitingNavRef.current) releaseNavLock();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible" && awaitingNavRef.current) releaseNavLock();
    };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
    };
  }, [order]);

  useEffect(() => {
    const orderId = order?.id;
    const orderStatus = order?.status;
    if (
      !orderId
      || orderStatus !== "PENDING_PAYMENT"
      || paymentResume.orderId !== orderId
      || paymentResume.state !== "processing"
    ) {
      pendingPollAttemptsRef.current = 0;
      return;
    }

    return startSettlementPolling({
      refresh: async () => {
        pendingPollAttemptsRef.current += 1;
        await loadOrder({ silent: true });
      },
      shouldContinue: () => pendingPollAttemptsRef.current < MAX_PENDING_ORDER_POLL_ATTEMPTS,
    });
  }, [loadOrder, order?.id, order?.status, paymentResume.orderId, paymentResume.state]);

  // "Show QR" in My Orders links here, but the block only exists once the order has loaded.
  const loadedOrderId = order?.id;
  useEffect(() => {
    if (loadedOrderId && window.location.hash === "#order-qr") document.getElementById("order-qr")?.scrollIntoView?.();
  }, [loadedOrderId]);

  const outletMap = useMemo(() => new Map(outlets.map((o) => [o.id, o])), [outlets]);

  function copyOrderId() {
    if (!order) return;
    void navigator.clipboard.writeText(formatOrderReference(order.id, order.displayId));
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  }

  async function handleRefundSubmit(reason: string, reasonCode?: string) {
    if (!order || requestingRefund) return;
    const fullReason = reason.trim();
    if (reasonCode !== "other" && fullReason.length < 1) return;
    if (reasonCode === "other" && fullReason.length < 5) return;

    const generation = orderLoadGeneration.current;
    setRequestingRefund(true);
    setRefundDialogError(null);
    setRefundMessage(null);

    try {
      const response = await fetch(`/api/orders/${order.id}/refund`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: fullReason, ...(reasonCode ? { reasonCode } : {}) }),
      });
      const payload = await response.json().catch(() => ({}));
      if (generation !== orderLoadGeneration.current) return;
      if (response.ok) {
        setRefundDialogError(null);
        setRefundMessage(tCustomer("ui.orders.refundSubmitted"));
        setRefundModalOpen(false);
        setRefundStatus(pendingRefundStatus(payload?.data, order.total));
        setRefundStatusUnavailable(false);
        const refreshed = await fetch(`/api/customer/orders/${order.id}`, { cache: "no-store" }).then(async (result) => result.ok ? (await result.json()).data as { refundStatus: PublicRefundStatus | null; refundStatusUnavailable: boolean } : null).catch(() => null);
        if (generation === orderLoadGeneration.current && refreshed?.refundStatus && !refreshed.refundStatusUnavailable) {
          setRefundStatus(refreshed.refundStatus);
        }
      } else {
        setRefundDialogError(payload.error?.message ?? tCustomer("ui.orders.refundError"));
      }
    } catch {
      setRefundDialogError(tCustomer("ui.orders.refundError"));
    } finally {
      setRequestingRefund(false);
    }
  }

  const currentOrderId = order?.id ?? null;
  const handleHoldExpired = useCallback(() => {
    if (!currentOrderId) return;
    clearAllCheckoutIdempotencyKeys();
    setPaymentResume((prev) =>
      prev.orderId === currentOrderId && prev.state === "ready"
        ? { ...prev, state: "expired" }
        : prev,
    );
  }, [currentOrderId]);

  function armPaymentNavLock() {
    awaitingNavRef.current = true;
    if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current);
    navTimerRef.current = window.setTimeout(() => {
      if (document.visibilityState === "visible" && awaitingNavRef.current) {
        awaitingNavRef.current = false;
        paymentActionRef.current = false;
      }
    }, 8_000);
  }

  async function handleContinuePayment() {
    if (!order || order.status !== "PENDING_PAYMENT" || paymentActionRef.current) return;
    paymentActionRef.current = true;
    let redirecting = false;
    setPaymentResume((prev) => ({
      orderId: order.id,
      state: "checking",
      provider: prev.orderId === order.id ? prev.provider : null,
      checkoutSessionId: prev.orderId === order.id ? prev.checkoutSessionId : null,
      expiresAt: prev.orderId === order.id ? prev.expiresAt : null,
      serverNow: prev.orderId === order.id ? prev.serverNow : null,
    }));
    try {
      const result = await fetchPaymentResume(order.id);
      const nextState = mapPaymentResumeState(result);
      setPaymentResume({
        orderId: order.id,
        state: nextState,
        provider: result.provider ?? null,
        checkoutSessionId: result.checkoutSessionId ?? null,
        expiresAt: result.expiresAt ?? null,
        serverNow: result.serverNow ?? null,
      });
      if (nextState === "ready" && result.provider === "platform_wallet" && result.checkoutSessionId) {
        const finalized = await fetch("/api/checkout/finalize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ checkoutSessionId: result.checkoutSessionId, outcome: "succeeded" }),
        });
        if (!finalized.ok) {
          setPaymentResume({ orderId: order.id, state: "unavailable", provider: null, checkoutSessionId: null, expiresAt: null, serverNow: null });
          return;
        }
        clearAllCheckoutIdempotencyKeys();
        await loadOrder({ silent: true });
      } else if (nextState === "ready" && result.url && isTrustedPaymentRedirect(result.url)) {
        redirecting = true;
        armPaymentNavLock();
        window.location.assign(result.url);
      } else if (nextState === "ready") {
        setPaymentResume({ orderId: order.id, state: "unavailable", provider: null, checkoutSessionId: null, expiresAt: null, serverNow: null });
      }
    } catch {
      setPaymentResume({ orderId: order.id, state: "error", provider: null, checkoutSessionId: null, expiresAt: null, serverNow: null });
    } finally {
      if (!redirecting) paymentActionRef.current = false;
    }
  }

  async function handleReviewCart(explicitCancel = false) {
    if (!order || order.status !== "PENDING_PAYMENT" || paymentActionRef.current) return;
    paymentActionRef.current = true;
    let redirecting = false;
    setPaymentResume((prev) => ({
      orderId: order.id,
      state: "checking",
      provider: prev.orderId === order.id ? prev.provider : null,
      checkoutSessionId: prev.orderId === order.id ? prev.checkoutSessionId : null,
      expiresAt: prev.orderId === order.id ? prev.expiresAt : null,
      serverNow: prev.orderId === order.id ? prev.serverNow : null,
    }));
    try {
      const response = await fetch(`/api/customer/orders/${encodeURIComponent(order.id)}/payment-session${explicitCancel ? '?cancel=1' : ''}`, {
        method: "POST",
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error("payment_session_close_failed");
      if (body.data?.canReviewCart) {
        clearAllCheckoutIdempotencyKeys();
        redirecting = true;
        armPaymentNavLock();
        router.push("/customer/cart");
        return;
      }
      if (body.data?.reason === "processing") {
        setPaymentResume({ orderId: order.id, state: "processing", provider: null, checkoutSessionId: null, expiresAt: null, serverNow: null });
        return;
      }
      if (body.data?.reason === "active") {
        const result = await fetchPaymentResume(order.id);
        setPaymentResume({
          orderId: order.id,
          state: mapPaymentResumeState(result),
          provider: result.provider ?? null,
          checkoutSessionId: result.checkoutSessionId ?? null,
          expiresAt: result.expiresAt ?? null,
          serverNow: result.serverNow ?? null,
        });
        return;
      }
      setPaymentResume({ orderId: order.id, state: "unavailable", provider: null, checkoutSessionId: null, expiresAt: null, serverNow: null });
    } catch {
      setPaymentResume({ orderId: order.id, state: "error", provider: null, checkoutSessionId: null, expiresAt: null, serverNow: null });
    } finally {
      if (!redirecting) paymentActionRef.current = false;
    }
  }

  if (order === undefined && orderLoadError) {
    return (
      <CustomerPageShell className="py-16 text-center sm:py-16">
        <p role="alert" className="text-sm text-destructive">{tCustomer("ui.orders.detailLoadError")}</p>
        <Button className="self-center" variant="outline" onClick={() => void loadOrder()}>{tCustomer("ui.actions.retry")}</Button>
      </CustomerPageShell>
    );
  }

  if (order === undefined) {
    return (
      <CustomerPageShell className="py-16 text-center text-sm text-muted-foreground sm:py-16">
        {tCustomer("ui.states.loading")}
      </CustomerPageShell>
    );
  }

  if (order === null) {
    return (
      <CustomerPageShell className="py-16 sm:py-16">
        <EmptyState
          title={tCustomer("ui.states.noOrder")}
          action={<div className="flex flex-wrap justify-center gap-3">
            {!currentUser && <Button asChild><Link href={`/login?next=${encodeURIComponent(`/customer/orders/${params.id}`)}`}>{tCustomer("ui.guest.signIn")}</Link></Button>}
            <Button asChild variant="outline"><Link href={currentUser ? "/customer/orders" : "/customer/orders/access"}>{tCustomer(currentUser ? "accountItems.orders.label" : "guestCheckout.accessTitle")}</Link></Button>
          </div>}
        />
      </CustomerPageShell>
    );
  }

  const isPaid = order.status === "PAID" || order.status === "COMPLETED";
  const paymentResumeState = paymentResume.orderId === order.id ? paymentResume.state : "checking";
  const primaryOutlet = order.items.length > 0 ? outletMap.get(order.items[0].outletId) : undefined;
  const receiptNumber = `REC-${order.id.slice(0, 8).toUpperCase()}-${getMalaysiaTodayDate(new Date(order.createdAt)).replace(/-/g, "")}`;
  const reference = formatOrderReference(order.id, order.displayId);
  const shops = groupOrderByShop(order, loadedAt);
  const statusKey = ORDER_STATUS_KEY[order.status];
  const refundOpen = ["pending", "approved"].includes(refundStatus?.status ?? "");

  function renderShop(shop: OrderShopGroup) {
    const outlet = outletMap.get(shop.outletId);
    const place = outlet?.city || outlet?.state;
    return (
      <section key={shop.outletId || "event"} className="border-t border-border px-4 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border py-3">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
            <h3 className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground">
              <Store size={16} aria-hidden="true" className="shrink-0 text-primary" />
              <span className="min-w-0 break-words">{outlet?.name ?? tCustomer("ui.orders.marketplace")}{place && <span className="font-normal text-muted-foreground"> · {place}</span>}</span>
            </h3>
            {outlet && (
              <span className="flex gap-2">
                {currentUser && <OutletChatButton outlets={[{ id: outlet.id, name: outlet.name }]} size="sm" />}
                <Button asChild variant="outline" size="sm"><Link href={getOutletShopHref(outlet.id)}>{tCustomer("ui.orders.viewShop")}</Link></Button>
              </span>
            )}
          </div>
          <StatusTag status={shop.status} group={shop.group} label={tCustomer(`ui.orders.shopStatus.${shop.status}`)} />
        </div>
        <ul className="divide-y divide-dashed divide-border">
          {shop.items.map((item, index) => (
            <li key={index} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] gap-4 py-4 sm:grid-cols-[5rem_minmax(0,1fr)_auto]">
              <span className="flex size-16 items-center justify-center overflow-hidden rounded-[10px] bg-secondary text-muted-foreground sm:size-20">
                {item.imageUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={productImageUrl(item.imageUrl) || ""} alt={item.activityName} className="h-full w-full object-cover" />
                  : item.slotStartsAt ? <CalendarDays size={22} aria-hidden="true" /> : <Package size={22} aria-hidden="true" />}
              </span>
              <div className="min-w-0 text-sm">
                <p className="break-words font-semibold leading-snug text-foreground">{item.activityName}</p>
                {item.variantLabel && <p className="mt-0.5 break-words text-xs text-muted-foreground">{item.variantLabel}</p>}
                {item.slotStartsAt && (
                  <p className="mt-0.5 text-xs font-medium text-primary">
                    {item.categorySlug === "accommodation"
                      ? `${formatStayRange(item.slotStartsAt, item.nights ?? 1, locale)} · ${tCustomer("ui.property.nightsSummary", { count: item.nights ?? 1 })}`
                      : dateTimeLabel(item.slotStartsAt, locale)}
                  </p>
                )}
                <p className="mt-0.5 text-xs tabular-nums text-foreground">x{item.qty}</p>
              </div>
              <div className="text-right tabular-nums">
                <p className="text-sm font-semibold text-primary">{formatMYR(item.unitPrice * item.qty)}</p>
                {item.qty > 1 && <p className="mt-0.5 text-xs text-muted-foreground">{item.qty} × {formatMYR(item.unitPrice)}</p>}
              </div>
            </li>
          ))}
        </ul>
      </section>
    );
  }

  return (
    <div className="min-h-full bg-background text-foreground">
      {/* ========================================================================= */}
      {/* 1. INTERACTIVE WEB VIEW                                                   */}
      {/* ========================================================================= */}
      <div className="print:hidden">
        <CustomerPageTitle
          title={reference}
          actions={(
            <>
              <StatusTag status={statusKey} group={ORDER_STATUS_GROUP[statusKey]} label={tCustomer(`ui.orders.shopStatus.${statusKey}`)} />
              <Button type="button" variant="outline" size="sm" onClick={copyOrderId}>
                {copiedId ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                {tCustomer(copiedId ? "ui.orders.copied" : "ui.orders.copyOrderId")}
              </Button>
              {currentUser && isPaid && !MY_PASS_QR_UNDER_MAINTENANCE && <MyPassTrigger />}
            </>
          )}
        />
        <CustomerPageShell wide className="pt-0 sm:pt-0">

          {(bookingsUnavailable || outletsUnavailable) && (
            <div role="status" className={`${PANEL_CLASS} flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-sm text-muted-foreground`}>
              <p>{tCustomer("ui.orders.relatedDetailsUnavailable")}</p>
              <Button size="sm" variant="outline" onClick={() => void loadOrder()}>{tCustomer("ui.actions.retry")}</Button>
            </div>
          )}

          {refundMessage && (
            <div role="status" className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-secondary px-5 py-3.5 text-sm font-medium text-primary">
              <span>{refundMessage}</span>
              <button type="button" onClick={() => setRefundMessage(null)} aria-label={tCustomer("actions.close", { ns: "common" })} className="flex size-11 cursor-pointer items-center justify-center rounded-[10px] text-primary hover:text-accent"><X size={16} aria-hidden="true" /></button>
            </div>
          )}

          {refundStatusUnavailable && <p role="status" className={`${PANEL_CLASS} px-5 py-3.5 text-sm text-muted-foreground`}>{tCustomer("ui.orders.refundStatusUnavailable")}</p>}

          {refundStatus && (
            <section aria-label={tCustomer("ui.orders.refundStatusTitle")} className={`${PANEL_CLASS} px-5 py-4`}>
              <h2 className="text-sm font-semibold text-foreground">
                {tCustomer("ui.orders.refundStatusTitle")}: {tCustomer(`ui.orders.refundStatuses.${refundStatus.status}`)}
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {tCustomer("ui.orders.refundStatusDetail", { amount: formatMYR(refundStatus.amount), date: dateTimeLabel(refundStatus.createdAt, locale) })}
              </p>
              {refundStatus.processedAt && (
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {tCustomer("ui.orders.refundProcessedAt", { date: dateTimeLabel(refundStatus.processedAt, locale) })}
                </p>
              )}
            </section>
          )}

          <section className={`${PANEL_CLASS} p-5 sm:p-8`}><OrderSteps steps={orderSteps(order, loadedAt)} placedLabel={dateTimeLabel(order.createdAt, locale)} /></section>

          {order.status === "PENDING_PAYMENT" && (
            <section data-payment-resume-panel="true" aria-labelledby="pending-payment-heading" className="rounded-2xl border border-primary bg-secondary p-5 text-sm text-foreground sm:p-6">
              <h2 id="pending-payment-heading" className={HEADING_CLASS}>{tCustomer("ui.orders.pendingPayment")}</h2>
              <p className="mt-2 text-sm text-muted-foreground">{tCustomer("ui.orders.pendingPaymentExplanation")}</p>
            {paymentResumeState === "checking" && (
              <p className="mt-3 text-xs font-medium" role="status">
                {tCustomer("ui.orders.checkingPayment")}
              </p>
            )}
            {paymentResumeState === "ready" && paymentResume.orderId === order.id && paymentResume.expiresAt && (
              <HoldCountdown
                expiresAt={paymentResume.expiresAt}
                serverNow={paymentResume.serverNow}
                onExpired={handleHoldExpired}
                className="mt-2.5"
              />
            )}
            {paymentResumeState === "ready" && (
              <Button
                type="button"
                className="mt-3 h-11 gap-2"
                onClick={handleContinuePayment}
              >
                <CreditCard size={15} />
                {paymentResume.provider === "platform_wallet"
                  ? tCustomer("ui.orders.completeWalletPayment")
                  : tCustomer("ui.orders.continuePayment")}
              </Button>
            )}
            {paymentResumeState === "expired" && (
              <>
                <p className="mt-3 text-xs leading-relaxed">{tCustomer("ui.orders.paymentLinkExpired")}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 h-11 gap-2"
                  onClick={() => void handleReviewCart()}
                >
                  {tCustomer("ui.orders.reviewCart")}
                </Button>
              </>
            )}
            {paymentResumeState === "processing" && (
              <>
                <p className="mt-3 text-xs leading-relaxed">{tCustomer("ui.orders.paymentProcessing")}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 h-11 gap-2"
                  onClick={() => {
                    pendingPollAttemptsRef.current = 0;
                    setPaymentResume({ orderId: order.id, state: "checking", provider: null, checkoutSessionId: null, expiresAt: null, serverNow: null });
                    void loadOrder({ silent: true });
                  }}
                >
                  <RefreshCw size={14} />
                  {tCustomer("ui.orders.checkPaymentAgain")}
                </Button>
              </>
            )}
            {(paymentResumeState === "unavailable" || paymentResumeState === "error") && (
              <>
                <p className="mt-3 text-xs leading-relaxed">{tCustomer("ui.orders.paymentLinkUnavailable")}</p>
                <Button
                  type="button"
                  variant="outline"
                  className="mt-3 h-11 gap-2"
                  onClick={handleContinuePayment}
                >
                  <RefreshCw size={14} />
                  {tCustomer("ui.orders.checkPaymentAgain")}
                </Button>
              </>
            )}
            <p className="mt-3 text-xs opacity-80">{tCustomer('checkoutSafety.cancelHelp')}</p>
            <Button
              type="button"
              variant="outline"
              className="mt-2 h-11"
              disabled={paymentResumeState === 'checking' || paymentResumeState === 'processing'}
              onClick={() => void handleReviewCart(true)}
            >
              {tCustomer('checkoutSafety.cancelCheckout')}
            </Button>
            </section>
          )}

          {isPaid && (
            <div id="order-qr" className="scroll-mt-24">
              {refundOpen
                ? <p role="status" className={`${PANEL_CLASS} px-5 py-4 text-sm text-muted-foreground`}>{tCustomer("ui.pickupPasses.refundPaused")}</p>
                : (
            <OrderPickupQrCodes
              key={`${order.id}:${currentUser?.id ?? "guest-session"}`}
              orderId={order.id}
              tickets={bookings.map((booking) => ({
                bookingId: booking.id,
                activityName: booking.activityName,
                vendorName: outletMap.get(booking.outletId)?.vendorName ?? null,
                outletName: outletMap.get(booking.outletId)?.name ?? null,
                slotLabel: booking.slotStartsAt
                  ? booking.categorySlug === "accommodation"
                    ? `${formatStayRange(booking.slotStartsAt, booking.nights ?? 1, locale)} · ${tCustomer("ui.property.nightsSummary", { count: booking.nights ?? 1 })}`
                    : dateTimeLabel(booking.slotStartsAt, locale)
                  : null,
                passToken: booking.passToken,
                policy: booking.policy,
                entryLimit: booking.entryLimit,
                entriesUsed: booking.entriesUsed,
                validUntil: booking.validUntil ?? null,
              }))}
            />
                )}
            </div>
          )}

          <section className={`${PANEL_CLASS} overflow-hidden`}>
            <div className="flex items-center justify-between gap-3 px-4 py-4 sm:px-6">
              <h2 className={HEADING_CLASS}>{tCustomer("ui.orders.orderItems")}</h2>
              <span className="text-xs tabular-nums text-muted-foreground">{tCustomer("ui.orders.itemCount", { count: order.items.reduce((sum, item) => sum + item.qty, 0) })}</span>
            </div>
            {shops.slice(0, VISIBLE_SHOPS).map(renderShop)}
            {shops.length > VISIBLE_SHOPS && (
              <details className="group">
                <summary className="flex min-h-12 cursor-pointer list-none items-center justify-center gap-2 border-t border-border px-4 text-sm font-semibold text-primary hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
                  {tCustomer("ui.orders.moreShops", { count: shops.length - VISIBLE_SHOPS })}
                  <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                {shops.slice(VISIBLE_SHOPS).map(renderShop)}
              </details>
            )}
          </section>

          {hasStayDetails && (
            <section className="overflow-hidden rounded-2xl border border-border bg-card" aria-labelledby="stay-order-details-heading">
              <div className="border-b border-border px-5 py-4 sm:px-6">
                <h2 id="stay-order-details-heading" className="font-[family-name:var(--font-display)] text-xl font-bold text-primary">
                  {tCustomer("ui.property.stayDetails")}
                </h2>
              </div>
              <div className="divide-y divide-border">
                {order.items.filter((item) => item.categorySlug === "accommodation").map((item, index) => {
                  const details = item.stayDetails ?? order.stayDetails;
                  if (!details) return null;
                  return (
                    <div key={`${item.activityId}-${index}`} className="px-5 py-4 sm:px-6 sm:py-5">
                      <p className="text-sm font-semibold text-foreground">{item.activityName}</p>
                      <dl className="mt-3 grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                        <div>
                          <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.nameOnId")}</dt>
                          <dd className="mt-0.5 font-medium text-foreground">{"primaryGuestName" in details ? details.primaryGuestName : order.contact?.name || "—"}</dd>
                        </div>
                        {"primaryGuestName" in details ? (
                          details.additionalGuestNames?.map((name, guestIndex) => (
                            <div key={`${name}-${guestIndex}`}>
                              <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.additionalGuestName", { number: guestIndex + 1 })}</dt>
                              <dd className="mt-0.5 font-medium text-foreground">{name}</dd>
                            </div>
                          ))
                        ) : (
                          <>
                            <div>
                              <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.email")}</dt>
                              <dd className="mt-0.5 break-all font-medium text-foreground">{order.contact?.email || "—"}</dd>
                            </div>
                            {order.contact?.phone && (
                              <div>
                                <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.phone")}</dt>
                                <dd className="mt-0.5 font-medium text-foreground">{order.contact.phone}</dd>
                              </div>
                            )}
                            {details.secondGuestName && (
                              <div>
                                <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.secondGuestName")}</dt>
                                <dd className="mt-0.5 font-medium text-foreground">{details.secondGuestName}</dd>
                              </div>
                            )}
                          </>
                        )}
                        <div>
                          <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.adults")}</dt>
                          <dd className="mt-0.5 font-medium text-foreground">{details.adults}</dd>
                        </div>
                        <div>
                          <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.estimatedArrival")}</dt>
                          <dd className="mt-0.5 font-medium text-foreground">{tCustomer(`ui.property.arrivalLabels.${details.estimatedArrival}`, { nsSeparator: false })}</dd>
                        </div>
                        {details.specialRequest && (
                          <div className="sm:col-span-2">
                            <dt className="text-xs text-muted-foreground">{tCustomer("ui.property.specialRequest")}</dt>
                            <dd className="mt-0.5 whitespace-pre-wrap text-foreground">{details.specialRequest}</dd>
                          </div>
                        )}
                      </dl>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section aria-labelledby="order-summary-heading" className={`${PANEL_CLASS} p-5 sm:p-6`}>
            <h2 id="order-summary-heading" className={HEADING_CLASS}>{tCustomer("ui.checkout.orderSummary")}</h2>
            <div className="mt-4 grid gap-6 md:grid-cols-2 md:gap-12">
              <div className="flex flex-wrap content-start gap-2 max-md:order-2">
                {currentUser?.role === "customer" && (
                  <Button type="button" variant="outline" className="h-11" onClick={() => selectChat({ kind: "support" }, { type: "order", orderId: order.id })}>
                    <MessageCircle size={15} aria-hidden="true" />{tCustomer("ui.orders.askSupport")}
                  </Button>
                )}
                {(isPaid || order.status === "REFUNDED") && (
                  <Button type="button" variant="outline" className="h-11" onClick={() => window.print()}>
                    <Printer size={15} aria-hidden="true" />{tCustomer("ui.actions.printReceipt")}
                  </Button>
                )}
                {isPaid && order.total > 0 && !["pending", "approved", "processed"].includes(refundStatus?.status ?? "") && (
                  <Button type="button" variant="outline" className="h-11" onClick={() => { setRefundMessage(null); setRefundDialogError(null); setRefundModalOpen(true); }}>
                    <RotateCcw size={15} aria-hidden="true" />{tCustomer("ui.actions.requestRefund")}
                  </Button>
                )}
                <Button asChild variant="outline" className="h-11"><Link href="/customer">{tCustomer("ui.actions.continueExploring")}</Link></Button>
                {!currentUser && <Button asChild variant="outline" className="h-11"><Link href="/customer/orders/access">{tCustomer("guestCheckout.accessTitle")}</Link></Button>}
              </div>
              <dl className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between gap-4"><dt className="text-muted-foreground">{tCustomer("ui.checkout.subtotal")}</dt><dd className="tabular-nums text-foreground">{formatMYR(order.subtotal)}</dd></div>
                {order.discount > 0 && (
                  <div className="flex items-start justify-between gap-4">
                    <dt className="min-w-0 break-words text-muted-foreground">{tCustomer("ui.checkout.discount")}{order.voucherCode && <span className="block text-xs">{order.voucherCode}</span>}</dt>
                    <dd className="shrink-0 tabular-nums text-foreground">−{formatMYR(order.discount)}</dd>
                  </div>
                )}
                {order.paymentMethod && <div className="flex items-center justify-between gap-4"><dt className="text-muted-foreground">{tCustomer("ui.checkout.paymentMethod")}</dt><dd className="text-right text-foreground">{paymentMethodLabel(order.paymentMethod)}</dd></div>}
                <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3"><dt className="font-semibold text-foreground">{tCustomer("ui.checkout.total")}</dt><dd className="text-2xl font-bold tabular-nums text-primary">{formatMYR(order.total)}</dd></div>
              </dl>
            </div>
          </section>
        </CustomerPageShell>
      </div>

      {/* ========================================================================= */}
      {/* 2. REFUND REQUEST MODAL                                                   */}
      {/* ========================================================================= */}
      <RefundRequestDialog
        open={refundModalOpen}
        summary={`${formatOrderReference(order.id, order.displayId)} · ${formatMYR(order.total)}`}
        items={order.items.map((item) => ({
          qty: item.qty,
          label: formatRefundItemLabel(item.activityName, item.variantLabel),
        }))}
        submitting={requestingRefund}
        error={refundDialogError}
        onCancel={() => {
          setRefundDialogError(null);
          setRefundModalOpen(false);
        }}
        onConfirm={(reason, code) => void handleRefundSubmit(reason, code)}
      />

      {/* ========================================================================= */}
      {/* 3. DEDICATED OFFICIAL PRINTABLE RECEIPT                                   */}
      {/* ========================================================================= */}
      <div className="hidden print:block p-8 bg-white dark:bg-card text-gray-900 dark:text-foreground font-sans max-w-4xl mx-auto leading-normal">
        <div className="flex items-start justify-between border-b-2 border-gray-900 pb-6">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-2xl font-black tracking-tight text-primary">{tCustomer("ui.orders.brandName")}</span>
              <span className="text-xs uppercase tracking-widest text-gray-500 dark:text-muted-foreground">{tCustomer("ui.orders.portalName")}</span>
            </div>
            <h1 className="mt-3 text-xl font-bold uppercase tracking-wider text-gray-900 dark:text-foreground">
              {tCustomer("ui.orders.taxInvoice")}
            </h1>
            <p className="mt-1 text-xs text-gray-500 dark:text-muted-foreground font-mono">
              {tCustomer("ui.orders.receiptNo")}: {receiptNumber}
            </p>
          </div>
          <div className="text-right">
            <div className="inline-block border-2 border-emerald-600 px-3 py-1 text-emerald-700 dark:text-emerald-200 font-black text-sm uppercase tracking-widest rounded">
              {tCustomer("ui.orders.paidStamp")}
            </div>
            <p className="mt-2 text-xs text-gray-600 dark:text-muted-foreground">
              {tCustomer("ui.orders.orderDate")}: {dateLabel(order.createdAt, locale)}
            </p>
            <p className="text-xs font-mono text-gray-500 dark:text-muted-foreground">
              {tCustomer("ui.orders.orderId", { id: formatOrderReference(order.id, order.displayId) })}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-8 py-6 border-b border-gray-200 dark:border-border text-xs">
          <div>
            <p className="font-bold uppercase tracking-wider text-gray-400 dark:text-muted-foreground">
              {tCustomer("ui.orders.merchant")}
            </p>
            <p className="mt-1 font-bold text-sm text-gray-900 dark:text-foreground">
              {primaryOutlet?.name || "MYLawatan Marketplace Merchant"}
            </p>
            {primaryOutlet?.city && (
              <p className="text-gray-600 dark:text-muted-foreground mt-0.5">
                {primaryOutlet.city}, {primaryOutlet.state || "Malaysia"}
              </p>
            )}
          </div>
          <div>
            <p className="font-bold uppercase tracking-wider text-gray-400 dark:text-muted-foreground">
              {tCustomer("ui.orders.issuedTo")}
            </p>
            <p className="mt-1 font-bold text-sm text-gray-900 dark:text-foreground">
              {order.contact?.name || currentUser?.name || "Guest"}
            </p>
            <p className="text-gray-600 dark:text-muted-foreground mt-0.5">{order.contact?.email || currentUser?.email || ""}</p>
          </div>
        </div>

        <div className="py-6">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="border-b border-gray-900 font-bold uppercase tracking-wider text-gray-700 dark:text-foreground">
                <th className="py-2.5 w-10">#</th>
                <th className="py-2.5">{tCustomer("ui.orders.itemColumn")}</th>
                <th className="py-2.5 w-20 text-center">{tCustomer("ui.orders.qtyColumn")}</th>
                <th className="py-2.5 w-28 text-right">{tCustomer("ui.orders.unitPriceColumn")}</th>
                <th className="py-2.5 w-28 text-right">{tCustomer("ui.orders.amountColumn")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200 dark:divide-border">
              {order.items.map((item, idx) => (
                <tr key={idx} className="break-inside-avoid">
                  <td className="py-3 text-gray-400 dark:text-muted-foreground tabular-nums">{idx + 1}</td>
                  <td className="py-3 pr-4">
                    <p className="font-bold text-gray-900 dark:text-foreground">{item.activityName}</p>
                    {item.variantLabel && <p className="text-gray-500 dark:text-muted-foreground text-[11px]">{item.variantLabel}</p>}
                    {item.slotStartsAt && (
                      <p className="text-gray-500 dark:text-muted-foreground text-[11px] font-medium">
                        {tCustomer("ui.orders.slot", { time: item.categorySlug === "accommodation" ? `${formatStayRange(item.slotStartsAt, item.nights ?? 1, locale)} · ${tCustomer("ui.property.nightsSummary", { count: item.nights ?? 1 })}` : dateTimeLabel(item.slotStartsAt, locale) })}
                      </p>
                    )}
                  </td>
                  <td className="py-3 text-center tabular-nums">{item.qty}</td>
                  <td className="py-3 text-right tabular-nums">{formatMYR(item.unitPrice)}</td>
                  <td className="py-3 text-right tabular-nums font-bold">{formatMYR(item.unitPrice * item.qty)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="border-t border-gray-900 pt-4 flex justify-end">
          <div className="w-64 space-y-2 text-xs">
            <div className="flex justify-between text-gray-600 dark:text-muted-foreground">
              <span>{tCustomer("ui.checkout.subtotal")}</span>
              <span className="tabular-nums">{formatMYR(order.subtotal)}</span>
            </div>
            {order.discount > 0 && (
              <div className="flex justify-between text-emerald-700 dark:text-emerald-200 font-semibold">
                <span>{tCustomer("ui.checkout.discount")} {order.voucherCode ? `(${order.voucherCode})` : ""}</span>
                <span className="tabular-nums">-{formatMYR(order.discount)}</span>
              </div>
            )}
            <div className="flex justify-between border-t-2 border-gray-900 pt-2 text-sm font-black text-gray-900 dark:text-foreground">
              <span>{tCustomer("ui.checkout.total")}</span>
              <span className="tabular-nums">{formatMYR(order.total)}</span>
            </div>
          </div>
        </div>

        <div className="mt-12 border-t border-gray-200 dark:border-border pt-4 text-center text-[10px] text-gray-400 dark:text-muted-foreground">
          <p>{tCustomer("ui.orders.printNotice")}</p>
        </div>
      </div>
    </div>
  );
}
