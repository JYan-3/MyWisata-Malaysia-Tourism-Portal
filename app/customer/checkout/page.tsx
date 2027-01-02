"use client";

import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CUSTOMER_ROW_CLASS, CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import { AlertCircle, CalendarClock, Check, ChevronRight, ImageOff, ShieldCheck, ShoppingBag, Store, Ticket, UtensilsCrossed } from "lucide-react";
import { CheckoutBar } from "@/app/customer/checkout/checkout-bar";
import { useAuth } from "@/components/providers/auth";
import { useCart } from "@/components/providers/cart";
import * as catalogueApi from "@/backend/domains/catalogue";
import { getBookingSlots, getVouchersByCodes, mapWithConcurrencyTwo } from "@/backend/domains/catalogue";
import { cartOutletIds, useOutletsByIds } from "@/hooks/use-outlets-by-ids";
import { resolveCartLinePrice } from "@/backend/core/helpers";
import { EmptyState } from "@/components/shared/empty-state";
import { ReferencePrice } from "@/components/shared/reference-price";
import { Input } from "@/components/ui/input";
import { InternationalPhoneInput } from "@/components/profile/international-phone-input";
import { Button } from "@/components/ui/button";
import { getCheckoutErrorCode, getCheckoutErrorRecovery, getCheckoutErrorTranslationKey, type CheckoutErrorCode, type CheckoutErrorPayload } from "@/lib/checkout/errors";
import { checkoutContactSchema } from "@/lib/checkout/contact";
import { checkVoucher, mergeVoucherCodes, vouchersInUse, type VoucherCheck } from "@/lib/customer/cart-vouchers";
import { attributeCheckout } from "@/lib/checkout/attribute-checkout";
import type { BookingSlot, Voucher } from "@/backend/core/types";
import { formatMYRFromSen } from "@/lib/i18n/format";
import { formatStayRange } from "@/lib/customer/booking-view";
import { useReferenceCurrency } from "@/components/providers/reference-currency";
import { useCustomerCapabilityGate } from "@/components/customer/use-customer-capability-gate";
import { CUSTOMER_CAPABILITY } from "@/lib/auth/customer-capabilities";
import {getSelectedOutletStock} from "@/lib/customer/outlet-shop";
import {getCartLineAvailability,resolveBookingSlotLookupStatus,type BookingSlotLookupState} from "@/lib/customer/cart-availability";
import { isBelowMinimumCharge, MINIMUM_CHARGE_SEN } from "@/lib/checkout/payment-minimum";
import { defaultPaymentChoiceId, PAYMENT_CHOICES as METHODS, TOYYIBPAY_SANDBOX } from "@/lib/checkout/payment-choices";
import { NAV_FORWARD } from "@/lib/customer/page-transitions";
import {
  CHECKOUT_IDEMPOTENCY_STORAGE_KEY,
  clearAllCheckoutIdempotencyKeys,
  clearClientIdempotencyKey,
  getOrCreateClientIdempotencyKey,
  rotateClientIdempotencyKey,
} from "@/lib/checkout/client-idempotency";

type WalletSummary = {
  topupSen: number;
  earningsSen: number;
};

const NO_CODES: string[] = [];

export default function CheckoutPage() {
  const { t: tCustomer } = useTranslation("customer");
  const { t: tCommon } = useTranslation("common");
  const { currency, snapshot } = useReferenceCurrency();
  const router = useRouter();
  const { currentUser, capabilities } = useAuth();
  const gate = useCustomerCapabilityGate();
  const { selectedItems, selectedKeys, activities = [], activitiesReady = true, activitiesFailed = false, reloadActivities, totals, itemsLoading = false, voucherCodes = NO_CODES, asideVoucherCodes = NO_CODES } = useCart();
  const [voucherLookup, setVoucherLookup] = useState<{ key: string; vouchers: Voucher[]; failed: boolean }>({ key: "", vouchers: [], failed: false });
  const [voucherRetry, setVoucherRetry] = useState(0);
  // A refusal holds for one lookup only: the customer's own unpaid order can cause it, and releasing that order lifts it.
  const [refusals, setRefusals] = useState<{ key: string; codes: string[] }>({ key: "", codes: [] });
  const [choiceReadFor, setChoiceReadFor] = useState<string | null>(null);
  const cartHref = "/customer/cart";
  const [methodId, setMethodId] = useState(() => defaultPaymentChoiceId(METHODS));
  const [paying, setPaying] = useState(false);
  const payingRef = useRef(false);
  const awaitingNavRef = useRef(false);
  const navTimerRef = useRef<number | null>(null);
  const [checkoutError, setCheckoutError] = useState<CheckoutErrorCode | null>(null);
  const checkoutErrorRef = useRef<HTMLDivElement | null>(null);
  const [priceChangedNotice, setPriceChangedNotice] = useState<{
    previousTotalRm: number;
    authoritativeTotalRm: number;
    selectionKey: string;
  } | null>(null);
  const emailInputRef = useRef<HTMLInputElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);
  const checkoutRecovery = checkoutError ? getCheckoutErrorRecovery(checkoutError) : null;
  const checkoutErrorText = checkoutError ? tCustomer(getCheckoutErrorTranslationKey(checkoutError)) : null;
  const [activeOrderId, setActiveOrderId] = useState<string | null>(null);
  const [cancellingHold, setCancellingHold] = useState(false);
  const [holdReleasedNotice, setHoldReleasedNotice] = useState(false);
  const [toyyibPayReturned, setToyyibPayReturned] = useState(false);
  const [walletSummary, setWalletSummary] = useState<WalletSummary | null>(null);
  const [walletSummaryState, setWalletSummaryState] = useState<"idle" | "loaded" | "error">("idle");
  const walletSummaryCleanupRef = useRef<(() => void) | null>(null);
  const walletSummaryLoaded = walletSummaryState !== "idle";
  const { outlets, status: outletsLoadState, retry: retryLoadOutlets } = useOutletsByIds(cartOutletIds(selectedItems, activities));
  const [slotsById, setSlotsById] = useState<Map<string, BookingSlot>>(new Map());
  const [bookingSlotRetry, setBookingSlotRetry] = useState(0);
  const [bookingSlotsLoad,setBookingSlotsLoad]=useState<BookingSlotLookupState>({requestToken:null,status:"loaded"});
  const [foodModeByOutlet, setFoodModeByOutlet] = useState<Record<string, "dine_in" | "takeaway">>({});
  // null = untouched: a signed-in buyer sees their profile values, a guest starts empty.
  const [typedEmail, setContactEmail] = useState<string | null>(null);
  const [typedName, setContactName] = useState<string | null>(null);
  const [typedPhone, setContactPhone] = useState<string | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [trackedUserId, setTrackedUserId] = useState<string | null>(currentUser?.id ?? null);
  const currentUserId = currentUser?.id ?? null;
  if (trackedUserId !== currentUserId) {
    setTrackedUserId(currentUserId);
    setContactEmail(null);
    setContactName(null);
    setContactPhone(null);
    setContactOpen(false);
    setFoodModeByOutlet({});
    setActiveOrderId(null);
    setRefusals({ key: "", codes: [] });
    setPriceChangedNotice(null);
    setCheckoutError(null);
    setWalletSummary(null);
    setWalletSummaryState("idle");
    if (!currentUserId && ["wallet", "wallet_split"].includes(methodId)) {
      setMethodId(defaultPaymentChoiceId(METHODS));
    }
  }
  const contactEmail = typedEmail ?? currentUser?.email ?? "";
  const contactName = typedName ?? currentUser?.name ?? "";
  const contactPhone = typedPhone ?? currentUser?.phone ?? "";
  const checkoutAllowed = !currentUser || capabilities.checkout.allowed;
  const availableMethods = currentUser ? METHODS : METHODS.filter(choice => !["wallet", "wallet_split"].includes(choice.paymentMethod));

  const bookingSlotIds = useMemo(
    () => [...new Set(selectedItems.flatMap((item) => (item.slotId ? [item.slotId] : [])))],
    [selectedItems],
  );
  const bookingSlotKey = bookingSlotIds.join(",");
  const bookingActivityIds = useMemo(
    () => [...new Set(selectedItems.filter((item) => item.slotId).map((item) => item.activityId))],
    [selectedItems],
  );
  const bookingActivityKey = bookingActivityIds.join(",");

  const bookingRequestToken=useMemo(()=>Symbol(`${bookingActivityKey}:${bookingSlotKey}:${bookingSlotRetry}`),[bookingActivityKey,bookingSlotKey,bookingSlotRetry]);
  const bookingSlotsStatus=resolveBookingSlotLookupStatus(bookingActivityIds.length>0,bookingRequestToken,bookingSlotsLoad);
  useEffect(() => {
    if (!bookingActivityKey || !bookingSlotKey) return;
    let active=true;
    const slotIds = bookingSlotKey.split(",");
    const activityIds = bookingActivityKey.split(",");
    const hasBatchedByIds = "getBookingSlotsByIds" in catalogueApi
      && typeof catalogueApi.getBookingSlotsByIds === "function";
    const loadSlots = hasBatchedByIds
      ? catalogueApi.getBookingSlotsByIds(slotIds).then((slots) => [slots])
      : Promise.all(activityIds.map((id) => getBookingSlots(id)));
    loadSlots.then((lists) => {
      if (!active) return;
      setSlotsById(new Map(lists.flat().map(slot=>[slot.id,slot])));
      setBookingSlotsLoad({requestToken:bookingRequestToken,status:"loaded"});
    }).catch(()=>{if(active) setBookingSlotsLoad({requestToken:bookingRequestToken,status:"error"});});
    return ()=>{active=false;};
  },[bookingActivityKey,bookingSlotKey,bookingRequestToken]);

  const findActiveCheckoutOrder = useCallback(async (options?: { clearKeyWhenIdle?: boolean }) => {
    try {
      const endpoint = currentUser
        ? "/api/customer/orders?status=PENDING_PAYMENT"
        : "/api/guest/orders/current";
      const response = await fetch(endpoint, { cache: "no-store" });
      if (!response.ok) return;
      const payload = await response.json() as { data?: { orderId?: string; status?: string; orders?: Array<{ id?: string }> } | null };
      const orderId = currentUser
        ? payload.data?.orders?.[0]?.id
        : payload.data?.status === "pending_payment"
          ? payload.data?.orderId
          : undefined;
      if (orderId && /^[0-9a-f-]{36}$/i.test(orderId)) {
        setActiveOrderId(orderId);
      } else if (options?.clearKeyWhenIdle) {
        clearClientIdempotencyKey(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
      }
    } catch {
      // Keep the safe email-based recovery action available when session lookup is unavailable.
    }
  }, [currentUser]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const stripeCancelled = params.get("stripe_cancelled") === "1";
    let hadPendingAttempt = false;
    try {
      hadPendingAttempt = Boolean(window.sessionStorage.getItem(CHECKOUT_IDEMPOTENCY_STORAGE_KEY));
    } catch {
      hadPendingAttempt = false;
    }
    // The query string initializes checkout state after the client can read the current URL.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setToyyibPayReturned(params.get("toyyibpay_return") === "1");
    setChoiceReadFor(currentUser?.id ?? null);
    if (!stripeCancelled && !currentUser && !hadPendingAttempt) return;
    const timer = window.setTimeout(() => { void findActiveCheckoutOrder({ clearKeyWhenIdle: stripeCancelled }); }, 0);
    return () => window.clearTimeout(timer);
  }, [currentUser, findActiveCheckoutOrder]);

  const lookupCodes = mergeVoucherCodes(voucherCodes, asideVoucherCodes);
  const voucherLookupKey = currentUser && lookupCodes.length > 0 ? `${voucherRetry}:${JSON.stringify(lookupCodes)}` : "";
  // Until this is "ready" the total may miss a discount, so the customer cannot pay. CartProvider reads the chosen codes
  // in an effect, so in the first render for a customer "no codes" can still mean "not read yet". Codes set aside take
  // nothing off this order, so they never hold Pay back.
  const voucherLookupStatus = currentUser && choiceReadFor !== currentUser.id ? "loading" : voucherCodes.length === 0 ? "ready" : voucherLookup.key !== voucherLookupKey ? "loading" : voucherLookup.failed ? "error" : "ready";
  useEffect(() => {
    if (!voucherLookupKey) return;
    let active = true;
    getVouchersByCodes(JSON.parse(voucherLookupKey.slice(voucherLookupKey.indexOf(":") + 1)) as string[]).then(
      (vouchers) => { if (active) setVoucherLookup({ key: voucherLookupKey, vouchers, failed: false }); },
      () => { if (active) setVoucherLookup({ key: voucherLookupKey, vouchers: [], failed: true }); },
    );
    return () => { active = false; };
  }, [voucherLookupKey]);

  const fetchWalletSummary = useCallback(() => {
    walletSummaryCleanupRef.current?.();
    walletSummaryCleanupRef.current = null;
    if (!currentUser || !checkoutAllowed) return () => undefined;
    let cancelled = false;
    const cleanup = () => { cancelled = true; };
    walletSummaryCleanupRef.current = cleanup;
    fetch("/api/wallet/summary")
      .then(async (response) => response.ok ? response.json() : Promise.reject(new Error("wallet_summary_failed")))
      .then((body: { data?: WalletSummary }) => {
        if (!cancelled) {
          setWalletSummary(body.data ?? null);
          setWalletSummaryState(body.data ? "loaded" : "error");
        }
      })
      .catch(() => {
        if (!cancelled) {
          setWalletSummary(null);
          setWalletSummaryState("error");
        }
      });
    return () => {
      cleanup();
      if (walletSummaryCleanupRef.current === cleanup) {
        walletSummaryCleanupRef.current = null;
      }
    };
  }, [checkoutAllowed, currentUser]);

  const retryLoadWalletSummary = useCallback(() => {
    setWalletSummaryState("idle");
    fetchWalletSummary();
  }, [fetchWalletSummary]);

  useEffect(() => fetchWalletSummary(), [fetchWalletSummary]);

  // The reason stands in the left column, often below the screen, while the pay button sits at the top right.
  useEffect(() => {
    if (!checkoutError || paying) return;
    checkoutErrorRef.current?.scrollIntoView?.({ block: "center" });
    checkoutErrorRef.current?.focus({ preventScroll: true });
  }, [checkoutError, paying]);

  useEffect(() => {
    const releaseNavLock = () => {
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
      awaitingNavRef.current = false;
      payingRef.current = false;
      setPaying(false);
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
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if (navTimerRef.current !== null) {
        window.clearTimeout(navTimerRef.current);
        navTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    // Stripe sessions created before the success route was added still return
    // here. Forward them before the empty cart state can replace the result.
    const sessionId = new URLSearchParams(window.location.search).get("stripe_session_id");
    if (!sessionId) return;
    router.replace(`/customer/checkout/success?stripe_session_id=${encodeURIComponent(sessionId)}`);
  }, [router]);

  const slotPrices=new Map([...slotsById.values()].flatMap(slot=>slot.priceOverride === undefined ? [] : [[slot.id,slot.priceOverride]]));
  const pricingReady=activitiesReady && !activitiesFailed && bookingSlotsStatus === "loaded" && selectedItems.every(item=>{
    const activity=activities.find(candidate=>candidate.id === item.activityId);
    return Boolean(activity && resolveCartLinePrice(activity,item,{now:new Date(),productIds:selectedItems.map(line=>line.activityId),slotPriceOverride:item.slotId ? slotPrices.get(item.slotId) : undefined}).available && getCartLineAvailability({slotId:item.slotId,slot:item.slotId ? slotsById.get(item.slotId) : undefined,slotLookupStatus:bookingSlotsStatus,quantity:item.qty,stockLimit:activity.requiresBooking ? undefined : getSelectedOutletStock(activity,item.outletId ?? activity.outletId,item.variantId)}).available);
  });
  const { subtotal, total, vouchers: pricedVouchers } = totals(
    voucherLookupKey && voucherLookupStatus === "ready" ? vouchersInUse(voucherCodes, voucherLookup.vouchers).filter((voucher) => refusals.key !== voucherLookupKey || !refusals.codes.includes(voucher.code)) : [],
    slotPrices,
  );
  const usableVouchers = pricedVouchers.filter((entry) => !entry.problem);
  const usableCodes = usableVouchers.map(({ voucher }) => voucher.code);
  // The cart hands over every chosen voucher. One of a vendor with nothing in this order takes no discount away, so it is not named.
  const orderVendorIds = new Set(selectedItems.map((item) => activities.find((candidate) => candidate.id === item.activityId)?.vendorId));
  const isForThisOrder = (code: string) => {
    const vendorId = voucherLookup.vouchers.find((voucher) => voucher.code === code)?.vendorId;
    return !vendorId || orderVendorIds.has(vendorId);
  };
  // Buy now pays for one item alone and leaves the chosen vouchers in the cart. Say so, or the full price looks like a fault.
  const keptForCartCodes = pricingReady && voucherLookup.key === voucherLookupKey
    ? asideVoucherCodes.filter((code) => !voucherCodes.includes(code) && isForThisOrder(code))
    : [];
  const droppedCodes = voucherLookupKey && voucherLookupStatus === "ready" && pricingReady ? voucherCodes.filter((code) => !usableCodes.includes(code) && isForThisOrder(code)) : [];
  const priceConfirmationSelectionKey = useMemo(
    () => `${[...selectedKeys].sort().join(",")}|${voucherCodes.join(",")}|${selectedItems.map((i) => `${i.cartItemId ?? i.activityId}:${i.qty}:${i.nights ?? 1}`).join(";")}`,
    [selectedItems, selectedKeys, voucherCodes],
  );
  const activePriceChange = priceChangedNotice?.selectionKey === priceConfirmationSelectionKey ? priceChangedNotice : null;
  const totalSen = Math.round(total * 100);
  const isFreeReservation = pricingReady && total === 0;
  const walletSpendableSen = (walletSummary?.topupSen ?? 0) + (walletSummary?.earningsSen ?? 0);
  const walletSummaryFailed = Boolean(currentUser && checkoutAllowed && walletSummaryState === "error");
  const walletInsufficient = !isFreeReservation && walletSummaryState === "loaded" && walletSpendableSen < totalSen;
  const walletSplitCoverSen = Math.min(walletSpendableSen, totalSen);
  const walletSplitRemainderSen = Math.max(0, totalSen - walletSplitCoverSen);
  // What Pay asks for: once the server names a new total, that one.
  const amountDueSen = activePriceChange ? Math.round(activePriceChange.authoritativeTotalRm * 100) : totalSen;
  const walletSplitBelowMinimum = !isFreeReservation && walletSummaryState === "loaded" && isBelowMinimumCharge("stripe", amountDueSen - walletSpendableSen);
  const walletSplitUnavailable = !isFreeReservation && walletSummaryLoaded && (walletSummaryFailed || walletSpendableSen <= 0 || walletSplitBelowMinimum);
  const selectedMethod = availableMethods.find((choice) => choice.id === methodId) ?? availableMethods[0]!;
  const isWalletSplit = selectedMethod.paymentMethod === "wallet_split";
  const selectedExternalMinimumBlocked = !isFreeReservation && !isWalletSplit && isBelowMinimumCharge(selectedMethod.checkoutProvider, amountDueSen);
  const foodOutletGroups = useMemo(() => {
    const ids = new Set<string>();
    for (const item of selectedItems) {
      const activity = activities.find((candidate) => candidate.id === item.activityId);
      if (activity?.categorySlug?.toLowerCase() === "food") ids.add(item.outletId ?? activity.outletId);
    }
    return [...ids].map((outletId) => ({ outletId, outlet: outlets.find((outlet) => outlet.id === outletId) }));
  }, [activities, outlets, selectedItems]);
  const foodModeMissing = foodOutletGroups.some(({ outletId, outlet }) =>
    !outlet || !foodModeByOutlet[outletId] || !outlet.foodServiceModes?.includes(foodModeByOutlet[outletId]!),
  );
  const isStayItem = (item: (typeof selectedItems)[number]) =>
    Boolean(item.slotId) && activities.find((candidate) => candidate.id === item.activityId)?.categorySlug === "accommodation";
  const stayDetailsMissing = selectedItems.some((item) => isStayItem(item) && !item.stayDetails);
  const showPhone = selectedMethod.paymentProvider === "toyyibpay";
  const myDate = (ms: number) => new Date(ms).toLocaleDateString("en-MY", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur" });

  // One string, so the checks run again only when what they ask about has changed.
  const voucherChecks = voucherLookupKey && voucherLookupStatus === "ready" && pricingReady ? JSON.stringify(usableVouchers.map(({ voucher }) => ({
    code: voucher.code,
    intent: "view",
    cartSubtotal: subtotal,
    vendorDiscount: Number(usableVouchers.reduce((sum, entry) => sum + (entry.voucher.vendorId ? entry.discount : 0), 0).toFixed(2)),
    items: selectedItems.map((item) => {
      const activity = activities.find((candidate) => candidate.id === item.activityId);
      const line = activity ? resolveCartLinePrice(activity, item, {
        now: new Date(),
        productIds: selectedItems.map((row) => row.activityId),
        slotPriceOverride: item.slotId ? slotsById.get(item.slotId)?.priceOverride : undefined,
      }) : null;
      return {
        productId: item.activityId,
        outletId: item.outletId ?? activity?.outletId,
        quantity: item.qty,
        unitPrice: line?.available ? line.unitPrice : 0,
      };
    }),
  } satisfies VoucherCheck))) : "[]";
  useEffect(() => {
    if (voucherChecks === "[]") return;
    const controller = new AbortController();
    void mapWithConcurrencyTwo(JSON.parse(voucherChecks) as VoucherCheck[], async (check) => {
      // A server that cannot answer changes nothing here; the database decides when the customer pays.
      const result = await checkVoucher({ ...check, signal: controller.signal }).catch(() => null);
      if (!controller.signal.aborted && result?.valid === false) {
        setRefusals((current) => ({ key: voucherLookupKey, codes: [...(current.key === voucherLookupKey ? current.codes : []), check.code] }));
      }
    });
    return () => controller.abort();
  }, [voucherChecks, voucherLookupKey]);

  if (toyyibPayReturned) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="rounded-2xl border border-border bg-card p-6 shadow-sm">
          <div className="flex items-start gap-3">
            <CalendarClock className="mt-0.5 shrink-0 text-primary" size={22} aria-hidden="true" />
            <div>
              <h1 className="text-xl font-bold text-foreground">
                {tCustomer("ui.checkout.toyyibpayAwaitingTitle")}
              </h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {tCustomer("ui.checkout.toyyibpayAwaitingDescription")}
              </p>
              <Link href={currentUser ? "/customer/orders" : "/customer/orders/access"} className="mt-4 inline-flex font-semibold text-primary hover:underline">
                {tCustomer("ui.checkout.viewOrders")}
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (itemsLoading && selectedItems.length === 0) {
    return (
      <CustomerPageShell wide>
        <div className="space-y-4">
          <div className="h-8 w-44 animate-pulse rounded-lg bg-muted" />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className="h-64 animate-pulse rounded-2xl border border-border bg-card" />
            <div className="h-64 animate-pulse rounded-2xl border border-border bg-card" />
          </div>
        </div>
      </CustomerPageShell>
    );
  }

  if (selectedItems.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 space-y-6">
        <h1 className="sr-only">{tCustomer("ui.checkout.title")}</h1>
        {activeOrderId && (
          <div role="status" className="mx-auto max-w-xl rounded-2xl border border-border bg-secondary p-4 text-sm text-foreground">
            <p className="font-semibold">{tCustomer("ui.checkout.activeHoldTitle")}</p>
            <p className="mt-1 text-xs leading-relaxed opacity-90">{tCustomer("ui.checkout.activeHoldDescription")}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button type="button" size="sm" onClick={() => router.push(`/customer/orders/${activeOrderId}`)}>
                {tCustomer("ui.checkout.resumeHoldPayment")}
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={cancellingHold} onClick={() => void handleReleaseActiveHold()}>
                {tCustomer("ui.checkout.cancelHoldAndRetry")}
              </Button>
            </div>
          </div>
        )}
        <EmptyState
          title={tCustomer("ui.checkout.nothing")}
          description={tCustomer("ui.checkout.selectItems")}
          action={
            <Link href={cartHref} className="font-semibold text-primary hover:underline">
              {tCustomer("ui.actions.backToCart")}
            </Link>
          }
        />
      </div>
    );
  }

  function reportCheckoutError(payload: CheckoutErrorPayload) {
    const code = getCheckoutErrorCode(payload);
    setCheckoutError(code);
    const recovery = getCheckoutErrorRecovery(code);
    if (recovery === 'phone') {
      window.setTimeout(() => {
        const phoneInput = document.getElementById('checkout-contact-phone');
        phoneInput?.focus();
        phoneInput?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
      }, 0);
      return;
    }
    if (recovery !== 'email' && recovery !== 'name') return;
    const inputRef = recovery === 'email' ? emailInputRef : nameInputRef;
    const showInput = () => {
      inputRef.current?.focus();
      inputRef.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
    };
    // A member's fields are closed until this error opens them.
    if (inputRef.current) showInput();
    else window.setTimeout(showInput, 0);
  }

  async function handleReleaseActiveHold() {
    if (!activeOrderId || cancellingHold) return;
    setCancellingHold(true);
    try {
      const response = await fetch(`/api/customer/orders/${encodeURIComponent(activeOrderId)}/payment-session?cancel=1`, {
        method: "POST",
        cache: "no-store",
      });
      const body = await response.json().catch(() => ({})) as { data?: { canReviewCart?: boolean } };
      if (!response.ok || !body.data?.canReviewCart) {
        setCheckoutError("CHECKOUT_SERVICE_UNAVAILABLE");
        return;
      }
      clearAllCheckoutIdempotencyKeys();
      setActiveOrderId(null);
      setCheckoutError(null);
      setHoldReleasedNotice(true);
      setBookingSlotRetry((attempt) => attempt + 1);
      setVoucherRetry((count) => count + 1);
      void reloadActivities?.();
    } catch {
      setCheckoutError("CHECKOUT_CONNECTION_FAILED");
    } finally {
      setCancellingHold(false);
    }
  }

  async function handlePay() {
    if (payingRef.current || paying || stayDetailsMissing || !pricingReady || voucherLookupStatus !== "ready" || !gate(CUSTOMER_CAPABILITY.CHECKOUT, "/customer/checkout")) return;
    const contactInput = { email: contactEmail.trim(), name: contactName.trim() || null, phone: contactPhone.trim() || null };
    const contactValidation = checkoutContactSchema.safeParse(contactInput);
    if (!contactValidation.success) {
      reportCheckoutError({ code: 'VALIDATION_FAILED', details: contactValidation.error.flatten() });
      return;
    }
    if (showPhone && !contactValidation.data.phone) {
      reportCheckoutError('CONTACT_PHONE_REQUIRED');
      return;
    }
    if (foodModeMissing) {
      reportCheckoutError('FOOD_SERVICE_MODE_REQUIRED');
      return;
    }
    const armNavigationLock = () => {
      redirecting = true;
      awaitingNavRef.current = true;
      if (navTimerRef.current !== null) window.clearTimeout(navTimerRef.current);
      navTimerRef.current = window.setTimeout(() => {
        if (document.visibilityState === "visible" && awaitingNavRef.current) {
          awaitingNavRef.current = false;
          payingRef.current = false;
          setPaying(false);
        }
      }, 8_000);
    };
    payingRef.current = true;
    setPaying(true);
    setHoldReleasedNotice(false);
    setCheckoutError(null);
    let redirecting = false;
    try {
      const paymentMethod = isFreeReservation ? "free_reservation" : selectedMethod.paymentMethod;
      const paymentProvider = isFreeReservation ? null : selectedMethod.paymentProvider;
      const expectedTotalRm = Number((activePriceChange ? activePriceChange.authoritativeTotalRm : total).toFixed(2));
      const lineSnapshots = selectedItems.map((item) => {
        const activity = activities.find((candidate) => candidate.id === item.activityId);
        const slotPriceOverride = item.slotId ? slotPrices.get(item.slotId) : undefined;
        const resolved = activity ? resolveCartLinePrice(activity, item, {
          now: new Date(),
          productIds: selectedItems.map((line) => line.activityId),
          slotPriceOverride,
        }) : null;
        return {
          cartItemId: item.cartItemId ?? null,
          activityId: item.activityId,
          variantId: item.variantId,
          slotId: item.slotId ?? null,
          outletId: item.outletId ?? null,
          qty: item.qty,
          nights: item.nights ?? 1,
          unitPrice: resolved?.available ? resolved.unitPrice : null,
          stayDetails: item.stayDetails ?? null,
        };
      });
      const checkoutRequest = {
        selectedKeys: [...selectedKeys],
        expectedTotalRm,
        voucherCodes: usableCodes,
        contact: contactValidation.data,
        foodServiceModes: foodOutletGroups.map(({ outletId }) => ({ outletId, mode: foodModeByOutlet[outletId]! })),
        paymentMethod,
        paymentProvider,
      };
      const fingerprint = JSON.stringify({ subjectId: currentUser?.id ?? "guest", ...checkoutRequest, lineSnapshots });
      let idempotencyKey = getOrCreateClientIdempotencyKey(CHECKOUT_IDEMPOTENCY_STORAGE_KEY, fingerprint);

      const fetchWithTimeout = async (url: string, init: RequestInit) => {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 15_000);
        try {
          return await fetch(url, { ...init, signal: controller.signal });
        } finally {
          window.clearTimeout(timeout);
        }
      };

      if (!currentUser) {
        const ready = await fetchWithTimeout("/api/guest/session", { method: "POST" });
        if (!ready.ok) {
          reportCheckoutError(ready.status === 429 ? 'CHECKOUT_RATE_LIMITED' : 'GUEST_SESSION_UNAVAILABLE');
          return;
        }
      }
      const submitPrepare = async (key: string) => {
        const controller = new AbortController();
        const timeout = window.setTimeout(() => controller.abort(), 30_000);
        try {
          const response = await fetch("/api/checkout/prepare", {
            method: "POST",
            headers: { "Content-Type": "application/json", "Idempotency-Key": key },
            signal: controller.signal,
            body: JSON.stringify({ ...checkoutRequest, idempotencyKey: key }),
          });
          if (await gate.handleResponse(response, "/customer/checkout")) {
            return { gated: true as const, response, payload: {} as PreparedBody };
          }
          const payload = (await response.json().catch(() => null)) as PreparedBody | null;
          if (!payload && response.status >= 500) {
            return { gated: false as const, response, payload: { error: { code: "PAYMENT_STATUS_UNCERTAIN", message: "Payment status could not be confirmed." } } as PreparedBody };
          }
          return { gated: false as const, response, payload: payload ?? {} as PreparedBody };
        } finally {
          window.clearTimeout(timeout);
        }
      };
      type PreparedBody = {
        data?: { checkout_session_id?: string; order_id?: string; stripeUrl?: string; simulatorUrl?: string; toyyibpayUrl?: string; externalAmountSen?: number };
        error?: CheckoutErrorPayload;
      };
      let prepareAttempt = await submitPrepare(idempotencyKey);
      if (prepareAttempt.gated) return;
      let prepareResponse = prepareAttempt.response;
      let prepared = prepareAttempt.payload;
      // If the stored idempotency key belongs to a cancelled/expired session, rotate once and retry cleanly.
      if (!prepareResponse.ok && prepareResponse.status === 409 && getCheckoutErrorCode(prepared.error) === 'CHECKOUT_CLOSED') {
        idempotencyKey = rotateClientIdempotencyKey(CHECKOUT_IDEMPOTENCY_STORAGE_KEY, fingerprint);
        prepareAttempt = await submitPrepare(idempotencyKey);
        if (prepareAttempt.gated) return;
        prepareResponse = prepareAttempt.response;
        prepared = prepareAttempt.payload;
      }
      if (!prepareResponse.ok && prepareResponse.status === 409 && getCheckoutErrorCode(prepared.error) === 'CHECKOUT_PRICE_CHANGED') {
        const authoritativeTotalRm = typeof prepared.error === 'object' && prepared.error !== null && 'authoritativeTotalRm' in prepared.error && typeof prepared.error.authoritativeTotalRm === 'number'
          ? prepared.error.authoritativeTotalRm
          : null;
        clearClientIdempotencyKey(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
        if (authoritativeTotalRm !== null) {
          setPriceChangedNotice({
            previousTotalRm: expectedTotalRm,
            authoritativeTotalRm,
            selectionKey: priceConfirmationSelectionKey,
          });
        }
        void reloadActivities?.();
        reportCheckoutError('CHECKOUT_PRICE_CHANGED');
        return;
      }
      if (!prepareResponse.ok || !prepared.data?.checkout_session_id) {
        const pendingId = typeof prepared.error === 'object' && prepared.error?.code === 'ACTIVE_CHECKOUT_EXISTS' ? prepared.error.activeOrderId : null;
        setActiveOrderId(pendingId && /^[0-9a-f-]{36}$/i.test(pendingId) ? pendingId : null);
        const code = getCheckoutErrorCode(prepared.error);
        if (prepareResponse.status >= 400 && prepareResponse.status < 500 && prepareResponse.status !== 429 && code !== 'ACTIVE_CHECKOUT_EXISTS') {
          clearClientIdempotencyKey(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
        }
        // The balance may have changed since the page read it; a fresh one shows which methods are left.
        if (["wallet", "wallet_split"].includes(selectedMethod.paymentMethod)) retryLoadWalletSummary();
        reportCheckoutError(prepareResponse.status === 429 ? 'CHECKOUT_RATE_LIMITED' : code === 'CHECKOUT_FAILED' && prepareResponse.status >= 500 ? 'CHECKOUT_SERVICE_UNAVAILABLE' : code);
        return;
      }
      setPriceChangedNotice(null);
      if (isFreeReservation) {
        if (!prepared.data.order_id) { reportCheckoutError('CHECKOUT_FAILED'); return; }
        clearClientIdempotencyKey(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
        if (currentUser) attributeCheckout(prepared.data.order_id);
        armNavigationLock();
        router.push(`/customer/orders/${prepared.data.order_id}`, { transitionTypes: [NAV_FORWARD] });
        return;
      }
      if (prepared.data.stripeUrl) {
        armNavigationLock();
        window.location.assign(prepared.data.stripeUrl);
        return;
      }
      if (prepared.data.toyyibpayUrl) {
        armNavigationLock();
        window.location.assign(prepared.data.toyyibpayUrl);
        return;
      }
      if (prepared.data.simulatorUrl) {
        armNavigationLock();
        window.location.assign(prepared.data.simulatorUrl);
        return;
      }
      const walletFinalization =
        selectedMethod.paymentMethod === "wallet" ||
        (selectedMethod.paymentMethod === "wallet_split" && prepared.data.externalAmountSen === 0);
      if (!walletFinalization) {
        reportCheckoutError('PAYMENT_STATUS_UNCERTAIN');
        return;
      }
      const finalizeController = new AbortController();
      const finalizeTimeout = window.setTimeout(() => finalizeController.abort(), 20_000);
      let finalizeResponse: Response;
      let finalized: { data?: { order_id?: string }; error?: CheckoutErrorPayload };
      try {
        finalizeResponse = await fetch("/api/checkout/finalize", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: finalizeController.signal,
          body: JSON.stringify({ checkoutSessionId: prepared.data.checkout_session_id, outcome: "succeeded" }),
        });
        if (await gate.handleResponse(finalizeResponse, "/customer/checkout")) {
          return;
        }
        finalized = (await finalizeResponse.json().catch(() => null)) as { data?: { order_id?: string }; error?: CheckoutErrorPayload } | null ?? {};
      } finally {
        window.clearTimeout(finalizeTimeout);
      }
      if (!finalizeResponse.ok || !finalized.data?.order_id) {
        if (prepared.data.order_id && /^[0-9a-f-]{36}$/i.test(prepared.data.order_id)) {
          setActiveOrderId(prepared.data.order_id);
        }
        reportCheckoutError(
          finalizeResponse.status >= 500 && !finalized.error
            ? 'PAYMENT_STATUS_UNCERTAIN'
            : finalized.error,
        );
        return;
      }
      clearClientIdempotencyKey(CHECKOUT_IDEMPOTENCY_STORAGE_KEY);
      attributeCheckout(finalized.data.order_id);
      armNavigationLock();
      router.push(`/customer/orders/${finalized.data.order_id}`, { transitionTypes: [NAV_FORWARD] });
    } catch (err) {
      const isAbortError = err instanceof Error && err.name === 'AbortError';
      reportCheckoutError(
        isAbortError
          ? 'PAYMENT_STATUS_UNCERTAIN'
          : err instanceof TypeError
            ? 'CHECKOUT_CONNECTION_FAILED'
            : 'CHECKOUT_FAILED',
      );
      await findActiveCheckoutOrder();
    } finally {
      if (!redirecting) {
        payingRef.current = false;
        setPaying(false);
      }
    }
  }

  // One section per shop, in the order the items were added to the cart.
  const shopGroups = new Map<string, typeof selectedItems>();
  for (const item of selectedItems) {
    const outletId = item.outletId ?? activities.find((candidate) => candidate.id === item.activityId)?.outletId ?? "";
    shopGroups.set(outletId, [...(shopGroups.get(outletId) ?? []), item]);
  }
  // A member's details are already known, so they are one line until the customer or an error opens the fields.
  const isContactOpen = !currentUser || contactOpen || typedEmail !== null || typedName !== null || typedPhone !== null || !contactEmail.trim() || (showPhone && !contactPhone) || ["email", "phone", "name"].includes(checkoutRecovery ?? "");
  const blocker = foodModeMissing ? tCustomer(outletsLoadState === "error" ? "ui.checkout.outletsLoadFailed" : "ui.checkout.foodServiceModeRequired")
    : stayDetailsMissing ? tCustomer("ui.checkout.blockerStayDetails")
    : activeOrderId ? tCustomer("ui.checkout.activeHoldDescription")
    : null;

  function linePrice(item: (typeof selectedItems)[number]) {
    const activity = activities.find((candidate) => candidate.id === item.activityId);
    const slot = item.slotId ? slotsById.get(item.slotId) : undefined;
    const resolved = activity
      ? resolveCartLinePrice(activity, item, { now: new Date(), productIds: selectedItems.map((line) => line.activityId), slotPriceOverride: slot?.priceOverride })
      : null;
    return { price: resolved?.available ? resolved.unitPrice : 0, isReady: Boolean(resolved?.available && !(item.slotId && bookingSlotsStatus !== "loaded")) };
  }

  function renderFoodMode(outletId: string) {
    const group = foodOutletGroups.find((candidate) => candidate.outletId === outletId);
    if (!group) return null;
    const { outlet } = group;
    const supportedModes = outlet?.foodServiceModes ?? [];
    return (
      <fieldset className="border-t border-border px-4 py-4 sm:px-6">
        <legend className="sr-only">{outlet?.name ?? tCustomer("ui.checkout.foodServiceOutletUnavailable")}</legend>
        <p className="text-sm font-semibold text-foreground">{tCustomer("ui.checkout.foodServiceModeTitle")}</p>
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:max-w-md">
          {supportedModes.map((mode) => {
            const selected = foodModeByOutlet[outletId] === mode;
            return (
              <label
                key={mode}
                className={`flex min-h-11 cursor-pointer items-center justify-between gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition-all active:scale-[0.985] ${
                  selected
                    ? "border-primary bg-primary/[0.045] font-semibold text-primary shadow-[0_1px_2px_rgba(1,0,102,0.06)]"
                    : "border-border font-medium text-foreground hover:border-primary"
                }`}
              >
                <input
                  type="radio"
                  name={`food-mode-${outletId}`}
                  value={mode}
                  checked={selected}
                  onChange={() => setFoodModeByOutlet((current) => ({ ...current, [outletId]: mode }))}
                  className="sr-only"
                />
                <span className="flex items-center gap-2">
                  {mode === "dine_in"
                    ? <UtensilsCrossed size={14} aria-hidden="true" className={selected ? "text-primary" : "text-muted-foreground"} />
                    : <ShoppingBag size={14} aria-hidden="true" className={selected ? "text-primary" : "text-muted-foreground"} />}
                  <span>{mode === "dine_in" ? tCustomer("ui.checkout.foodModes.dine_in") : tCustomer("ui.checkout.foodModes.takeaway")}</span>
                </span>
                <span
                  aria-hidden="true"
                  className={`flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors ${
                    selected
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-primary/40"
                  }`}
                >
                  {selected && <Check size={10} strokeWidth={3} />}
                </span>
              </label>
            );
          })}
        </div>
        {supportedModes.length === 0 && (
          !outlet && outletsLoadState === "loading" ? (
            <p role="status" className="mt-2 text-xs text-muted-foreground">{tCustomer("ui.states.loading")}</p>
          ) : outletsLoadState === "error" || !outlet ? (
            <div role="alert" className="mt-3 rounded-xl border border-destructive/25 bg-destructive/5 p-3 text-xs text-destructive">
              <p>{tCustomer("ui.checkout.outletsLoadFailed")}</p>
              <Button type="button" variant="outline" size="sm" onClick={retryLoadOutlets} className="mt-2.5 h-8 text-xs">
                {tCustomer("ui.checkout.reloadFoodOptions")}
              </Button>
            </div>
          ) : (
            <p className="mt-2 text-xs text-destructive">{tCustomer("ui.checkout.foodServiceModeUnavailable")}</p>
          )
        )}
      </fieldset>
    );
  }

  return (
    <>
      <div className={CUSTOMER_ROW_CLASS}>
        <nav aria-label={tCustomer("ui.checkout.progress")} className="block text-xs text-muted-foreground">
          <Link href={cartHref} className="py-px font-medium text-muted-foreground transition-colors hover:text-primary">
            {tCustomer("ui.cart.title")}
          </Link>
          <ChevronRight size={13} aria-hidden="true" className="mx-1.5 inline align-[-2px] text-muted-foreground/45" />
          <span className="font-semibold text-primary" aria-current="step">
            {tCustomer("ui.checkout.title")}
          </span>
          <ChevronRight size={13} aria-hidden="true" className="mx-1.5 inline align-[-2px] text-muted-foreground/45" />
          <span className="text-muted-foreground/70">{tCustomer("ui.checkout.confirmation")}</span>
        </nav>
      </div>
      <CustomerPageTitle title={tCustomer("ui.checkout.title")} />
      <CustomerPageShell wide className="pt-0 sm:pt-0">

          {/* An unpaid earlier checkout comes first: filling in the form again would be for nothing. */}
          {holdReleasedNotice && !activeOrderId && (
            <div role="status" className="rounded-2xl border border-border bg-secondary px-4 py-3 text-sm text-foreground">
              {tCustomer("ui.checkout.holdReleasedNotice")}
            </div>
          )}

          {activeOrderId && !checkoutError && (
            <div role="status" className="rounded-2xl border border-border bg-secondary p-4 text-sm text-foreground">
              <p className="font-semibold">{tCustomer("ui.checkout.activeHoldTitle")}</p>
              <p className="mt-1 text-xs leading-relaxed opacity-90">{tCustomer("ui.checkout.activeHoldDescription")}</p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" size="sm" onClick={() => router.push(`/customer/orders/${activeOrderId}`)}>
                  {tCustomer("ui.checkout.resumeHoldPayment")}
                </Button>
                <Button type="button" variant="outline" size="sm" disabled={cancellingHold} onClick={() => void handleReleaseActiveHold()}>
                  {tCustomer("ui.checkout.cancelHoldAndRetry")}
                </Button>
              </div>
            </div>
          )}

          {activePriceChange && (
            <div ref={!checkoutError || checkoutError === "CHECKOUT_PRICE_CHANGED" ? checkoutErrorRef : undefined} tabIndex={-1} role="alert" className="rounded-2xl border border-border bg-secondary p-4 text-sm text-foreground outline-none">
              <p className="font-semibold">{tCustomer("ui.checkout.priceChangedTitle")}</p>
              <p className="mt-1 text-xs leading-relaxed opacity-90">
                {tCustomer("ui.checkout.priceChangedSummary", {
                  previous: formatMYRFromSen(Math.round(activePriceChange.previousTotalRm * 100)),
                  current: formatMYRFromSen(Math.round(activePriceChange.authoritativeTotalRm * 100)),
                })}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" size="sm" disabled={paying || selectedExternalMinimumBlocked || (isWalletSplit && walletSplitBelowMinimum)} onClick={() => void handlePay()}>
                  {tCustomer("ui.checkout.priceChangedConfirm", {
                    total: formatMYRFromSen(Math.round(activePriceChange.authoritativeTotalRm * 100)),
                  })}
                </Button>
                <Button type="button" variant="outline" size="sm" onClick={() => router.push(cartHref)}>
                  {tCustomer("strictMigration.checkout.returnToCart")}
                </Button>
              </div>
            </div>
          )}

          {checkoutError && !(activePriceChange && checkoutError === "CHECKOUT_PRICE_CHANGED") && !["email", "phone", "name"].includes(checkoutRecovery ?? "") && (
            <div ref={checkoutErrorRef} tabIndex={-1} role="alert" className="rounded-2xl border border-destructive/25 bg-destructive/5 p-4 text-sm text-destructive outline-none">
              <div className="flex items-start gap-2.5">
                <AlertCircle size={16} className="mt-0.5 shrink-0" />
                <span>{checkoutErrorText}</span>
              </div>
              {activeOrderId && (
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" variant="outline" size="sm" onClick={() => router.push(`/customer/orders/${activeOrderId}`)}>
                    {tCustomer("checkoutSafety.reviewExisting")}
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={cancellingHold} onClick={() => void handleReleaseActiveHold()}>
                    {tCustomer("ui.checkout.cancelHoldAndRetry")}
                  </Button>
                </div>
              )}
              {checkoutRecovery === "orders" && !activeOrderId && (
                <Button type="button" variant="outline" size="sm" className="mt-3" onClick={() => router.push(currentUser ? "/customer/orders" : "/customer/orders/access")}>
                  {tCustomer("checkoutErrors.reviewOrder")}
                </Button>
              )}
              {checkoutRecovery === "cart" && (
                <button
                  type="button"
                  onClick={() => router.push(cartHref)}
                  className="mt-2.5 cursor-pointer pl-6 text-xs font-semibold underline underline-offset-2"
                >
                  {tCustomer("strictMigration.checkout.returnToCart")}
                </button>
              )}
              {checkoutRecovery === "wallet" && (
                <div className="mt-3 flex gap-2 pl-6">
                  <Button type="button" size="sm" onClick={() => router.push("/customer/wallet?topup=1")}>
                    {tCustomer("ui.wallet.topUp")}
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => { setMethodId("stripe_card"); setCheckoutError(null); }}>
                    {tCustomer("strictMigration.checkout.payByCard")}
                  </Button>
                </div>
              )}
            </div>
          )}

          {(stayDetailsMissing || voucherLookupStatus === "error" || droppedCodes.length > 0 || keptForCartCodes.length > 0) && (
            <div className="space-y-3">
              {stayDetailsMissing && (
                <div role="alert" className="rounded-2xl border border-border bg-secondary p-4 text-sm text-foreground">
                  <p>{tCustomer("ui.checkout.blockerStayDetails")}</p>
                  <Button type="button" variant="outline" size="sm" className="mt-2.5" onClick={() => router.push(cartHref)}>
                    {tCustomer("strictMigration.checkout.returnToCart")}
                  </Button>
                </div>
              )}
              {voucherLookupStatus === "error" && (
                <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-secondary px-4 py-3 text-xs font-medium text-foreground">
                  <span>{tCustomer("ui.cart.voucherCheckFailed")}</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => setVoucherRetry((count) => count + 1)}>{tCustomer("ui.actions.retry")}</Button>
                </div>
              )}
              {droppedCodes.length > 0 && (
                <div role="status" className="break-words rounded-2xl border border-border bg-secondary px-4 py-3 text-xs font-medium text-foreground">
                  {tCustomer("ui.checkout.vouchersNotApplied", { codes: droppedCodes.join(", ") })}
                </div>
              )}
              {keptForCartCodes.length > 0 && (
                <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-secondary px-4 py-3 text-xs font-medium text-foreground">
                  <span className="min-w-0 break-words">{tCustomer("ui.checkout.vouchersKeptForCart", { codes: keptForCartCodes.join(", ") })}</span>
                  <Button type="button" variant="outline" size="sm" onClick={() => router.push(cartHref)}>{tCustomer("strictMigration.checkout.returnToCart")}</Button>
                </div>
              )}
            </div>
          )}

          {/* Who the order is for */}
          <section aria-labelledby="checkout-contact" className="rounded-2xl border border-border bg-card p-4 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
              <h2 id="checkout-contact" className="font-[family-name:var(--font-display)] text-xl font-bold text-primary">
                {!currentUser ? tCustomer("guestCheckout.title") : tCustomer("ui.property.contactDetails")}
              </h2>
              {currentUser && !isContactOpen && <Button type="button" variant="outline" className="h-11" onClick={() => setContactOpen(true)}>{tCustomer("ui.checkout.changeContact")}</Button>}
              {!currentUser && <Link href={`/login?next=${encodeURIComponent("/customer/checkout")}`} className="inline-flex min-h-11 items-center text-sm font-semibold text-primary underline-offset-4 hover:underline">{tCustomer("ui.guest.signIn")}</Link>}
            </div>
            {!isContactOpen ? (
              <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 break-words text-sm text-foreground">
                {contactName && <span className="font-semibold">{contactName}</span>}
                <span className="[overflow-wrap:anywhere]">{contactEmail}</span>
                {showPhone && <span className="tabular-nums">{contactPhone}</span>}
              </p>
            ) : <>
            {!currentUser && <p className="mt-1 text-sm text-muted-foreground">{tCustomer("guestCheckout.hint")}</p>}
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-foreground" htmlFor="checkout-contact-email">
                  {tCustomer("guestCheckout.email")}
                </label>
                <Input
                  ref={emailInputRef}
                  id="checkout-contact-email"
                  type="email"
                  autoComplete="email"
                  required
                  aria-invalid={checkoutRecovery === "email"}
                  aria-describedby={checkoutRecovery === "email" ? "checkout-email-error" : undefined}
                  value={contactEmail}
                  onChange={(event) => {
                    setContactEmail(event.target.value);
                    if (checkoutRecovery === "email") setCheckoutError(null);
                  }}
                  className="mt-2 h-11 rounded-[10px] border-border bg-background px-3 text-sm"
                />
                {checkoutRecovery === "email" && (
                  <p id="checkout-email-error" role="alert" className="mt-1.5 text-xs font-medium text-destructive">
                    {checkoutErrorText}
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-foreground" htmlFor="checkout-contact-name">
                  {tCustomer("guestCheckout.name")}
                </label>
                <Input
                  ref={nameInputRef}
                  id="checkout-contact-name"
                  autoComplete="name"
                  aria-invalid={checkoutRecovery === "name"}
                  aria-describedby={checkoutRecovery === "name" ? "checkout-name-error" : undefined}
                  value={contactName}
                  onChange={(event) => {
                    setContactName(event.target.value);
                    if (checkoutRecovery === "name") setCheckoutError(null);
                  }}
                  className="mt-2 h-11 rounded-[10px] border-border bg-background px-3 text-sm"
                />
                {checkoutRecovery === "name" && (
                  <p id="checkout-name-error" role="alert" className="mt-1.5 text-xs font-medium text-destructive">
                    {checkoutErrorText}
                  </p>
                )}
              </div>

              {(showPhone || checkoutRecovery === "phone" || typedPhone !== null) && (
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-foreground" htmlFor="checkout-contact-phone">
                    {tCustomer("guestCheckout.phone")}
                  </label>
                  <div className="mt-2">
                    <InternationalPhoneInput
                      id="checkout-contact-phone"
                      value={contactPhone}
                      error={checkoutRecovery === "phone"}
                      ariaDescribedBy={checkoutRecovery === "phone" ? "checkout-phone-error" : undefined}
                      onChange={(value) => {
                        setContactPhone(value);
                        if (checkoutRecovery === "phone") setCheckoutError(null);
                      }}
                    />
                  </div>
                  {checkoutRecovery === "phone" && (
                    <p id="checkout-phone-error" role="alert" className="mt-1.5 text-xs font-medium text-destructive">
                      {checkoutErrorText}
                    </p>
                  )}
                </div>
              )}
            </div>
            </>}
          </section>

          {/* What is being paid for, shop by shop */}
          <section aria-labelledby="checkout-items" className="overflow-hidden rounded-2xl border border-border bg-card">
            <div className="hidden grid-cols-[minmax(0,1fr)_8rem_4rem_9rem] items-center gap-4 px-6 py-4 text-right text-xs text-muted-foreground md:grid">
              <h2 id="checkout-items" className="text-left font-[family-name:var(--font-display)] text-xl font-bold text-primary">{tCustomer("ui.checkout.productsOrdered")}</h2>
              <span>{tCustomer("ui.orders.unitPriceColumn")}</span><span>{tCustomer("ui.orders.qtyColumn")}</span><span>{tCustomer("ui.orders.amountColumn")}</span>
            </div>
            <p aria-hidden="true" className="px-4 py-4 font-[family-name:var(--font-display)] text-xl font-bold text-primary md:hidden">{tCustomer("ui.checkout.productsOrdered")}</p>
            {[...shopGroups].map(([outletId, items]) => {
              const outlet = outlets.find((candidate) => candidate.id === outletId);
              return (
                <div key={outletId || "other"} className="border-border not-first:border-t max-md:first-of-type:border-t-0 md:border-t">
                  <h3 className="flex items-center gap-2 px-4 pt-4 text-sm font-semibold text-foreground sm:px-6"><Store size={16} aria-hidden="true" className="shrink-0 text-primary" /><span className="min-w-0 break-words">{outlet?.name ?? tCustomer("ui.orders.marketplace")}</span></h3>
                  <ul className="divide-y divide-dashed divide-border">
                    {items.map((item) => {
                      const activity = activities.find((candidate) => candidate.id === item.activityId);
                      const variant = activity?.variants.find((candidate) => candidate.id === item.variantId);
                      const slot = item.slotId ? slotsById.get(item.slotId) : undefined;
                      const { price, isReady } = linePrice(item);
                      const lineTotal = price * item.qty;
                      return (
                        <li key={`${item.activityId}-${item.variantId}-${item.slotId ?? ""}`} className="grid grid-cols-[4rem_minmax(0,1fr)] gap-x-4 gap-y-2 px-4 py-4 sm:px-6 md:grid-cols-[4rem_minmax(0,1fr)_8rem_4rem_9rem] md:items-center">
                          {activity?.image ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={activity.image} alt={activity.name} className="size-16 rounded-[10px] object-cover" />
                          ) : (
                            <span className="flex size-16 items-center justify-center rounded-[10px] bg-secondary text-muted-foreground"><ImageOff size={18} strokeWidth={1.5} aria-hidden="true" /></span>
                          )}
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold leading-snug text-foreground">{activity?.name ?? tCustomer("ui.states.loading")}</p>
                            {variant?.label && <p className="mt-0.5 break-words text-xs text-muted-foreground">{variant.label}</p>}
                            {slot && isStayItem(item) ? (
                              <div className="mt-2.5 grid grid-cols-2 gap-3 rounded-xl bg-secondary px-3.5 py-2.5 text-xs">
                                <div>
                                  <p className="text-[11px] font-medium text-muted-foreground">{tCustomer("ui.property.checkIn")}</p>
                                  <p className="mt-0.5 font-semibold text-foreground">{myDate(Date.parse(slot.startsAt))}</p>
                                </div>
                                <div>
                                  <p className="text-[11px] font-medium text-muted-foreground">{tCustomer("ui.property.checkOut")}</p>
                                  <p className="mt-0.5 font-semibold text-foreground">{myDate(Date.parse(slot.endsAt ?? slot.startsAt) + ((item.nights ?? 1) - 1) * 86_400_000)}</p>
                                </div>
                              </div>
                            ) : slot && (
                              <p className="mt-1.5 flex items-center gap-1.5 text-xs font-medium text-primary">
                                <CalendarClock size={12} aria-hidden="true" className="shrink-0" />
                                <span>
                                  {(item.nights ?? 1) > 1 || activity?.categorySlug === "accommodation"
                                    ? `${formatStayRange(slot.startsAt, item.nights ?? 1)} · ${tCustomer("ui.property.nightsSummary", { count: item.nights ?? 1 })}`
                                    : new Date(slot.startsAt).toLocaleString("en-MY", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" })}
                                </span>
                              </p>
                            )}
                            {isStayItem(item) && <p className="mt-1 text-xs text-muted-foreground">{`${tCustomer("ui.property.nightsSummary", { count: item.nights ?? 1 })} · ${tCustomer("ui.property.roomsCount", { count: item.qty })}`}</p>}
                            {pricingReady && lineTotal === 0 && <p className="mt-1 text-xs font-semibold text-primary">{tCustomer("ui.booking.freeAdmission")}</p>}
                          </div>
                          {/* Phones read price and quantity as one line; from md they are the table's columns. */}
                          {isReady && item.qty > 1 && <span className="sr-only"><span>{tCustomer("ui.checkout.linePriceBreakdown")}: </span><ReferencePrice amountMYR={price} /> × {item.qty} = <ReferencePrice amountMYR={lineTotal} /></span>}
                          <div aria-hidden={isReady && item.qty > 1 ? true : undefined} className="col-start-2 flex items-baseline justify-between gap-4 text-sm tabular-nums md:contents">
                            <span className="text-muted-foreground md:text-right">{isReady && <ReferencePrice amountMYR={price} />}<span className="md:hidden"> x{item.qty}</span></span>
                            <span className="hidden text-right text-foreground md:block">{item.qty}</span>
                            <span className="text-right font-semibold text-primary">{!isReady ? tCustomer("ui.cart.checkingAvailability") : <ReferencePrice amountMYR={lineTotal} />}</span>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                  {renderFoodMode(outletId)}
                </div>
              );
            })}
            {voucherCodes.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-t border-border px-4 py-3 text-sm sm:px-6">
                <p className="flex min-w-0 items-center gap-2 text-foreground"><Ticket size={16} aria-hidden="true" className="shrink-0 text-primary" /><span className="min-w-0 break-words">{usableVouchers.length > 0 ? usableVouchers.map(({ voucher }) => voucher.code).join(", ") : tCustomer("ui.cart.platformVoucher")}</span></p>
                <Button asChild variant="ghost" className="h-11"><Link href={cartHref}>{tCustomer("ui.checkout.changeVouchers")}</Link></Button>
              </div>
            )}
          </section>

          {/* How to pay */}
          <section className="overflow-hidden rounded-2xl border border-border bg-card">
            {isFreeReservation ? (
              <div className="flex items-start gap-3 px-5 py-5 sm:px-6">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/8 text-primary">
                  <Ticket size={17} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-foreground">
                    {tCustomer("ui.checkout.freeReservationTitle")}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {tCustomer("ui.checkout.freeReservationNotice")}
                  </p>
                </div>
              </div>
            ) : (
              <>
                <div className="border-b border-border px-5 py-4 sm:px-6">
                  <h2 className="font-[family-name:var(--font-display)] text-xl font-bold text-primary">
                    {tCustomer("ui.checkout.paymentMethod")}
                  </h2>
                </div>

                <div role="radiogroup" aria-label={tCustomer("ui.checkout.paymentMethod")} className="divide-y divide-border">
                  {availableMethods.map((m) => {
                    const selected = selectedMethod.id === m.id;
                    const disabled = (m.id === "wallet" && (walletSummaryFailed || walletInsufficient))
                      || (m.id === "wallet_split" && walletSplitUnavailable);
                    return (
                      <button
                        key={m.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        disabled={disabled}
                        onClick={() => setMethodId(m.id)}
                        className={`flex w-full cursor-pointer items-center gap-3.5 px-5 py-3.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 sm:px-6 ${
                          selected
                            ? "bg-secondary"
                            : "hover:bg-secondary/60"
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors ${
                            selected
                              ? "border-primary"
                              : "border-primary/40"
                          }`}
                        >
                          {selected && <span className="size-2 rounded-full bg-primary" />}
                        </span>

                        <m.icon
                          size={16}
                          aria-hidden="true"
                          className={`shrink-0 transition-colors ${selected ? "text-primary" : "text-muted-foreground"}`}
                        />

                        <div className="min-w-0 flex-1">
                          <span className={`block text-sm ${selected ? "font-semibold text-foreground" : "font-medium text-foreground/90"}`}>
                            {tCustomer(m.labelKey)}
                          </span>
                          {m.id === "wallet_split" && walletSummaryState === "loaded" && !isFreeReservation && (
                            <span className="mt-0.5 block text-xs text-muted-foreground">
                              {walletSpendableSen <= 0
                                ? tCustomer("ui.checkout.walletSplitUnavailable")
                                : walletSplitBelowMinimum
                                  ? tCustomer("ui.checkout.walletSplitMinimumCard", { amount: formatMYRFromSen(MINIMUM_CHARGE_SEN.stripe) })
                                : walletSplitRemainderSen === 0
                                  ? tCustomer("ui.checkout.walletSplitFull", { wallet: formatMYRFromSen(walletSplitCoverSen) })
                                  : tCustomer("ui.checkout.walletSplitBreakdown", {
                                    wallet: formatMYRFromSen(walletSplitCoverSen),
                                    card: formatMYRFromSen(walletSplitRemainderSen),
                                  })}
                            </span>
                          )}
                        </div>

                        {(m.id === "wallet" || m.id === "wallet_split") && walletSummaryState === "loaded" && (
                          <span className="shrink-0 tabular-nums text-xs font-medium text-muted-foreground">
                            {formatMYRFromSen(walletSpendableSen)}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2 border-t border-border px-5 py-3.5 sm:px-6">
                  {walletSummaryFailed && (
                    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-xs text-destructive">
                      <span>{tCustomer("ui.checkout.walletLoadFailed")}</span>
                      <Button type="button" variant="outline" size="sm" onClick={retryLoadWalletSummary} className="h-7 px-3 text-xs">
                        {tCustomer("ui.actions.retry")}
                      </Button>
                    </div>
                  )}
                  {!walletSummaryFailed && walletInsufficient && (
                    <p className="text-xs text-muted-foreground">
                      {tCustomer("ui.checkout.walletInsufficient")}
                    </p>
                  )}
                  {selectedExternalMinimumBlocked && (
                    <p role="alert" className="text-xs font-medium text-destructive">
                      {tCustomer("ui.checkout.methodMinimumAmount", { amount: formatMYRFromSen(MINIMUM_CHARGE_SEN[selectedMethod.checkoutProvider]) })}
                    </p>
                  )}
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <ShieldCheck size={13} aria-hidden="true" className="shrink-0 text-primary" />
                    <span>{tCustomer("ui.checkout.paymentNotice")}</span>
                  </p>
                </div>
              </>
            )}
          </section>

          <section aria-labelledby="checkout-summary" className="rounded-2xl border border-border bg-card p-4 sm:p-6">
            <h2 id="checkout-summary" className="font-[family-name:var(--font-display)] text-xl font-bold text-primary">{tCustomer("ui.checkout.orderSummary", "Order Summary")}</h2>
            {!pricingReady && (
              <div role="status" className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {tCustomer(!activitiesReady || bookingSlotsStatus === "loading" ? "ui.cart.checkingAvailability" : "ui.cart.availabilityCheckFailed")}
                </span>
                {(activitiesFailed || bookingSlotsStatus === "error") && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-3 text-xs"
                    onClick={() => {
                      if (activitiesFailed && reloadActivities) reloadActivities();
                      if (bookingSlotsStatus === "error") setBookingSlotRetry((n) => n + 1);
                    }}
                  >
                    {tCustomer("ui.actions.retry")}
                  </Button>
                )}
              </div>
            )}
            <div className="mt-4 grid gap-6 md:grid-cols-2 md:gap-12">
              <div className="max-md:order-2">
                <div className="space-y-2.5 text-xs text-muted-foreground">
                  {!isFreeReservation && (
                    <div className="flex items-start gap-2">
                      <CalendarClock size={14} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                      <span className="leading-relaxed">{tCustomer("ui.checkout.holdDurationNotice", "Items are held for 15 minutes once payment starts, then automatically released if unpaid.")}</span>
                    </div>
                  )}
                  <div className="flex items-start gap-2">
                    <ShieldCheck size={14} className="mt-0.5 shrink-0 text-primary" aria-hidden="true" />
                    <span className="leading-relaxed">{isFreeReservation ? tCustomer("ui.checkout.instantAllocation", "Instant slot reservation · No payment required") : tCustomer("ui.checkout.secureProtection")}</span>
                  </div>
                </div>
                {currency !== "MYR" && snapshot && (
                  <p className="mt-2.5 text-xs leading-5 text-muted-foreground">
                    {tCommon("currency.referenceOnly")} {tCommon("currency.rateDate", { date: snapshot.date })}
                  </p>
                )}
              </div>
              <div className="space-y-2.5 text-sm">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>{tCustomer("ui.checkout.subtotal")}</span>
                  <ReferencePrice amountMYR={subtotal} className="tabular-nums text-foreground" />
                </div>
                {usableVouchers.map(({ voucher, discount }) => (
                  <div key={voucher.id} className="flex items-center justify-between gap-3 text-muted-foreground">
                    <span className="min-w-0 break-words">{tCustomer("strictMigration.checkout.discountWithCode", { code: voucher.code })}</span>
                    <span className="shrink-0 tabular-nums text-foreground">−<ReferencePrice amountMYR={discount} /></span>
                  </div>
                ))}
                <div className="flex items-baseline justify-between gap-4 border-t border-border pt-3">
                  <span className="font-semibold text-foreground">{tCustomer("ui.checkout.total")}</span>
                  <ReferencePrice amountMYR={total} showSettlementMYR className="text-2xl font-bold tabular-nums text-primary" />
                </div>
                {!isFreeReservation && <p className="text-right text-xs text-muted-foreground">{tCommon("currency.chargedInMYR")}</p>}
              </div>
            </div>
          </section>

          <CheckoutBar total={total} blocker={blocker}>
            <Button
              size="lg"
              className="h-11 px-4 lg:h-12 lg:min-w-50"
              disabled={
                paying
                || Boolean(activeOrderId)
                || foodModeMissing
                || stayDetailsMissing
                || !pricingReady
                || voucherLookupStatus !== "ready"
                || (!isFreeReservation && selectedMethod.paymentMethod === "wallet" && (!walletSummaryLoaded || walletSummaryFailed || walletInsufficient))
                || (!isFreeReservation && selectedMethod.paymentMethod === "wallet_split" && (!walletSummaryLoaded || walletSplitUnavailable))
                || selectedExternalMinimumBlocked
              }
              onClick={() => void handlePay()}
            >
              {paying
                ? tCustomer("ui.states.preparingPayment")
                : isFreeReservation
                ? tCustomer("ui.checkout.reserveFreeSpot")
                : selectedMethod.simulated
                ? tCustomer("ui.checkout.continueSimulator")
                : selectedMethod.paymentProvider === "toyyibpay"
                ? tCustomer(TOYYIBPAY_SANDBOX ? "ui.checkout.continueToyyibPaySandbox" : "ui.checkout.continueToyyibPay")
                : selectedMethod.paymentMethod === "wallet"
                ? tCustomer("ui.checkout.payWallet")
                : selectedMethod.paymentMethod === "wallet_split" && walletSummaryState === "loaded"
                ? walletSplitRemainderSen === 0
                  ? tCustomer("ui.checkout.payWallet")
                  : tCustomer("ui.checkout.payWalletAndCard", {
                    wallet: formatMYRFromSen(walletSplitCoverSen),
                    card: formatMYRFromSen(walletSplitRemainderSen),
                  })
                : tCustomer("ui.checkout.continueStripe")}
            </Button>
          </CheckoutBar>
      </CustomerPageShell>
    </>
  );
}
