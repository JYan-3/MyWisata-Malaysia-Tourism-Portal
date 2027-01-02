"use client";

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ReferencePrice } from "@/components/shared/reference-price";

/**
 * The payment bar, the same frame as the cart's (app/customer/cart/cart-bar.tsx): fixed below 1376px, where
 * [data-cart-bar] in globals.css keeps the footer and the chat button clear of it, and sticky on wider screens.
 */
export function CheckoutBar({ total, blocker, children }: {
  total: number;
  /** What still has to be done before paying. */
  blocker: string | null;
  /** The pay button. */
  children: ReactNode;
}) {
  const { t } = useTranslation("customer");
  return (
    <div data-cart-bar="" className="fixed inset-x-0 bottom-0 z-30 rounded-t-2xl border border-border bg-card pb-[env(safe-area-inset-bottom)] text-foreground shadow-[0_-8px_24px_rgba(1,0,102,0.08)] max-[85.99rem]:border-x-0 min-[86rem]:sticky">
      <div className="mx-auto max-w-7xl lg:max-[85.99rem]:px-[25px]">
        {blocker && <p role="status" className="border-b border-dashed border-border px-4 py-2 text-sm font-medium text-foreground lg:px-6 lg:text-right">{blocker}</p>}
        <div className="flex min-h-20 items-center justify-end gap-4 px-4 py-2 lg:gap-6 lg:px-6">
          <p className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 text-sm text-muted-foreground lg:justify-end">
            <span>{t("ui.checkout.total")}</span>
            <ReferencePrice amountMYR={total} showSettlementMYR className="whitespace-nowrap text-lg font-bold tabular-nums text-primary lg:text-[22px]" />
          </p>
          <div className="shrink-0 max-sm:max-w-[60%]">{children}</div>
        </div>
      </div>
    </div>
  );
}
