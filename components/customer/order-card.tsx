"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { CalendarDays, Package, QrCode, Store } from "lucide-react";
import type { Order } from "@/backend/core/types";
import { OutletChatButton } from "@/components/customer/outlet-chat-button";
import { StatusTag } from "@/components/customer/status-tag";
import { Button } from "@/components/ui/button";
import { clearAllCheckoutIdempotencyKeys } from "@/lib/checkout/client-idempotency";
import { formatOrderReference } from "@/lib/checkout/order-reference";
import { fetchPaymentResume, isTrustedPaymentRedirect, mapPaymentResumeState } from "@/lib/checkout/payment-resume";
import { formatStayRange } from "@/lib/customer/booking-view";
import { groupOrderByShop } from "@/lib/customer/order-groups";
import { getOutletShopHref } from "@/lib/customer/shop-navigation";
import { formatMYR } from "@/lib/i18n/format";
import { productImageUrl } from "@/lib/storage/product-image";

const VISIBLE_SHOPS = 3;
const VISIBLE_ITEMS = 3;

function dateTimeLabel(value: string, locale: string) {
  return new Date(value).toLocaleString(locale === "en" ? "en-MY" : locale, { weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" });
}

/** One order in My Orders. The whole card opens its details, except an unpaid order, which can only be paid or cancelled here. */
export function OrderCard({ order, outletNames, now, onChanged }: {
  order: Order;
  outletNames: ReadonlyMap<string, { name: string }>;
  now: number;
  /** The order was cancelled, so the list is out of date. */
  onChanged: () => void;
}) {
  const { t, i18n } = useTranslation("customer");
  const router = useRouter();
  const locale = i18n.resolvedLanguage || i18n.language || "en";
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const href = `/customer/orders/${order.id}`;
  const reference = formatOrderReference(order.id, order.displayId);
  const shops = groupOrderByShop(order, now);
  const unpaid = order.status === "PENDING_PAYMENT";
  const canShowQr = shops.some((shop) => ["upcoming", "to_collect", "paid"].includes(shop.status));
  const placed = new Date(order.createdAt).toLocaleDateString(locale === "en" ? "en-MY" : locale, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur" });

  async function run(action: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await action();
    } catch {
      // The order page explains an expired, unfinished or unknown payment and offers the next step.
      router.push(href);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  const pay = () => run(async () => {
    const result = await fetchPaymentResume(order.id);
    if (mapPaymentResumeState(result) === "ready" && result.url && isTrustedPaymentRedirect(result.url)) window.location.assign(result.url);
    else router.push(href);
  });

  // This closes the payment session first, so an order that is being paid is never cancelled.
  const cancel = () => run(async () => {
    const response = await fetch(`/api/customer/orders/${encodeURIComponent(order.id)}/payment-session?cancel=1`, { method: "POST", cache: "no-store" });
    const body = await response.json().catch(() => ({}));
    if (!response.ok || !body.data?.canReviewCart) throw new Error("payment_session_close_failed");
    clearAllCheckoutIdempotencyKeys();
    onChanged();
  });

  return (
    <article data-order-card="" className={`relative rounded-2xl border border-border bg-card ${unpaid ? "" : "transition-colors hover:border-primary/40 has-[[data-order-link]:focus-visible]:ring-2 has-[[data-order-link]:focus-visible]:ring-primary"}`}>
      {shops.slice(0, VISIBLE_SHOPS).map((shop, index) => {
        const shopName = outletNames.get(shop.outletId)?.name;
        return (
          <section key={shop.outletId || index} className={`px-4 sm:px-6 ${index > 0 ? "border-t border-border" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-border py-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-foreground"><Store size={16} aria-hidden="true" className="shrink-0 text-primary" /><span className="min-w-0 break-words">{shopName ?? t("ui.orders.marketplace")}</span></span>
                {shop.outletId && shopName && (
                  <span className="relative z-10 hidden gap-2 sm:flex">
                    <OutletChatButton outlets={[{ id: shop.outletId, name: shopName }]} size="sm" />
                    <Button asChild variant="outline" size="sm"><Link href={getOutletShopHref(shop.outletId)}>{t("ui.orders.viewShop")}</Link></Button>
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {shop.nextStartsAt && <span className="text-xs text-muted-foreground">{dateTimeLabel(shop.nextStartsAt, locale)}</span>}
                <StatusTag status={shop.status} group={shop.group} label={t(`ui.orders.shopStatus.${shop.status}`)} />
              </div>
            </div>
            <ul className="divide-y divide-dashed divide-border">
              {shop.items.slice(0, VISIBLE_ITEMS).map((item, itemIndex) => (
                <li key={itemIndex} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] gap-4 py-4 sm:grid-cols-[5rem_minmax(0,1fr)_auto]">
                  <span className="flex size-16 items-center justify-center overflow-hidden rounded-[10px] bg-secondary text-muted-foreground sm:size-20">
                    {item.imageUrl
                      // eslint-disable-next-line @next/next/no-img-element
                      ? <img src={productImageUrl(item.imageUrl) || ""} alt="" loading="lazy" className="h-full w-full object-cover" />
                      : item.slotStartsAt ? <CalendarDays size={22} aria-hidden="true" /> : <Package size={22} aria-hidden="true" />}
                  </span>
                  <div className="min-w-0 text-sm">
                    <p className="break-words font-semibold leading-snug text-foreground">{item.activityName}</p>
                    {item.variantLabel && <p className="mt-0.5 break-words text-xs text-muted-foreground">{item.variantLabel}</p>}
                    {item.slotStartsAt && <p className="mt-0.5 text-xs text-muted-foreground">{item.categorySlug === "accommodation" ? formatStayRange(item.slotStartsAt, item.nights ?? 1, locale) : dateTimeLabel(item.slotStartsAt, locale)}</p>}
                    <p className="mt-0.5 text-xs tabular-nums text-foreground">x{item.qty}</p>
                  </div>
                  <p className="text-right text-sm font-semibold tabular-nums text-primary">{formatMYR(item.unitPrice * item.qty)}</p>
                </li>
              ))}
            </ul>
            {shop.items.length > VISIBLE_ITEMS && <p className="pb-3 text-xs text-muted-foreground">{t("ui.orders.moreItemsInShop", { count: shop.items.length - VISIBLE_ITEMS })}</p>}
          </section>
        );
      })}
      {shops.length > VISIBLE_SHOPS && <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground sm:px-6">{t("ui.orders.moreShops", { count: shops.length - VISIBLE_SHOPS })}</p>}

      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-4 border-t border-border px-4 py-4 sm:px-6">
        <p className="text-xs text-muted-foreground">
          {unpaid
            ? <span className="tabular-nums">{reference}</span>
            : <Link href={href} data-order-link="" aria-label={t("ui.orders.openOrder", { reference })} className="tabular-nums outline-none after:absolute after:inset-0 after:rounded-2xl">{reference}</Link>}
          {" · "}{placed}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-4 max-sm:w-full">
          <p className="ml-auto flex items-baseline gap-2 text-sm text-muted-foreground"><span>{t("ui.orders.orderTotal")}</span><strong className="text-2xl font-bold tabular-nums text-primary">{formatMYR(order.total)}</strong></p>
          <div className="relative z-10 flex gap-2 max-sm:w-full max-sm:*:flex-1">
            {unpaid ? <>
              <Button type="button" className="h-11 sm:min-w-28" disabled={busy} onClick={() => void pay()}>{t("ui.orders.payNow")}</Button>
              <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => void cancel()}>{t("ui.orders.cancelOrder")}</Button>
            </> : <>
              {canShowQr && <Button asChild className="h-11"><Link href={`${href}#order-qr`}><QrCode size={16} aria-hidden="true" />{t("ui.orders.showQr")}</Link></Button>}
              <Button asChild variant="outline" className="h-11"><Link href={href}>{t("ui.orders.details")}</Link></Button>
            </>}
          </div>
        </div>
      </div>
    </article>
  );
}
