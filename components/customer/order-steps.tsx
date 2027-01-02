"use client";

import { Check, CircleSlash, CreditCard, FileText, RotateCcw, ShoppingBag, CalendarDays, type LucideIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { OrderStep } from "@/lib/customer/order-groups";

const ICONS: Partial<Record<OrderStep["key"], LucideIcon>> = {
  placed: FileText, to_pay: CreditCard, paid: CreditCard, to_collect: ShoppingBag, upcoming: CalendarDays,
  completed: Check, cancelled: CircleSlash, refunded: RotateCcw,
};

/** The order's progress: a row on wide screens, a list on phones. */
export function OrderSteps({ steps, placedLabel }: { steps: OrderStep[]; placedLabel: string }) {
  const { t } = useTranslation("customer");
  return (
    <ol aria-label={t("ui.orders.progress")} className="flex flex-col sm:flex-row">
      {steps.map((step, index) => {
        const Icon = ICONS[step.key] ?? Check;
        const reached = step.state !== "next";
        const note = step.key === "placed" ? placedLabel
          : step.totalShops && step.totalShops > 1 && step.state === "now" ? t("ui.orders.shopsFinished", { done: step.finishedShops, total: step.totalShops })
          : null;
        return (
          <li key={step.key} aria-current={step.state === "now" ? "step" : undefined} className="relative flex flex-1 gap-4 pb-6 last:pb-0 sm:flex-col sm:items-center sm:gap-3 sm:pb-0 sm:text-center">
            {index < steps.length - 1 && <span aria-hidden="true" className={`absolute max-sm:bottom-0 max-sm:left-[21px] max-sm:top-11 max-sm:w-0.5 sm:left-[calc(50%+22px)] sm:right-[calc(-50%+22px)] sm:top-[21px] sm:h-0.5 ${steps[index + 1].state === "next" ? "bg-border" : "bg-primary"}`} />}
            <span className={`flex size-11 shrink-0 items-center justify-center rounded-full border-2 ${step.state === "now" ? "border-primary bg-primary text-primary-foreground" : reached ? "border-primary text-primary" : "border-border text-muted-foreground"}`}><Icon size={18} aria-hidden="true" /></span>
            <span className="min-w-0 max-sm:self-center">
              <span className={`block text-sm ${step.state === "now" ? "font-bold text-primary" : reached ? "font-semibold text-foreground" : "text-muted-foreground"}`}>{step.key === "placed" ? t("ui.orders.placed") : t(`ui.orders.shopStatus.${step.key}`)}</span>
              {note && <span className="mt-0.5 block text-xs text-muted-foreground">{note}</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}
