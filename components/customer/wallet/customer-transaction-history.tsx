"use client";

import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, Award, Clock3, CreditCard, Plus, RotateCcw, ShoppingBag, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { WalletTransaction } from "@/backend/core/types";
import { getCustomerWalletTransactionPage } from "@/backend/domains/commerce";
import { StatusTag } from "@/components/customer/status-tag";
import { Pagination } from "@/components/shared/pagination";
import { Button } from "@/components/ui/button";
import { formatMYR } from "@/lib/i18n/format";
import {
  CUSTOMER_HISTORY_TYPES, CUSTOMER_HISTORY_PAGE_SIZE, DEFAULT_CUSTOMER_HISTORY_FILTERS, type CustomerHistoryFilters,
} from "@/lib/wallet/customer-transaction-filters";
import { WITHDRAWAL_STATUS } from "@/lib/wallet/withdrawal-status-tag";
import {
  customerVisibleTransactions,
  signedTransactionAmount,
} from "@/lib/wallet/transaction-display";

const WALLET_READ_TIMEOUT_MS = 8_000;

// Balance adjustments are rare, so they are listed under All only.
const ACTIVITY_TYPES = CUSTOMER_HISTORY_TYPES.filter((type) => type !== "adjustment");

const TYPE_ICONS: Record<string, LucideIcon> = {
  topup: Plus,
  spend: ShoppingBag,
  refund: RotateCcw,
  earnings: Award,
  earnings_pending: Clock3,
  earnings_confirm: Award,
  earnings_reverse: RotateCcw,
  withdrawal_reserve: ArrowUpRight,
  withdrawal_cancel: RotateCcw,
};

/** Only the customer's own purchases open an order; earnings carry the order of whoever bought. */
function transactionHref(transaction: WalletTransaction): string | null {
  if (transaction.withdrawalId) return `/customer/wallet/withdrawals/${transaction.withdrawalId}`;
  if (transaction.orderId && (transaction.type === "spend" || transaction.type === "refund")) return `/customer/orders/${transaction.orderId}`;
  return null;
}

const ROW_CLASS = "flex w-full items-center justify-between gap-3 py-4 text-left";

export function CustomerTransactionHistory({ userId, refreshKey, pendingRewards = 0 }: { userId: string; refreshKey: number; pendingRewards?: number }) {
  const { t, i18n } = useTranslation("customer");
  const locale = i18n.language === "en" ? "en-MY" : i18n.language;
  const [filters, setFilters] = useState(DEFAULT_CUSTOMER_HISTORY_FILTERS);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; transactions: WalletTransaction[]; total: number; failed: boolean } | null>(null);
  const requestKey = JSON.stringify([userId, filters, refreshKey, attempt]);
  const currentResult = result?.key === requestKey ? result : null;
  const loading = !currentResult;
  const transactions = currentResult?.transactions ?? [];
  const visibleTransactions = customerVisibleTransactions(transactions);
  const total = currentResult?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / CUSTOMER_HISTORY_PAGE_SIZE));

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), WALLET_READ_TIMEOUT_MS);
    getCustomerWalletTransactionPage(userId, filters, controller.signal).then((page) => {
      if (active) setResult({ key: requestKey, ...page, failed: false });
    }).catch(() => {
      if (active) setResult({ key: requestKey, transactions: [], total: 0, failed: true });
    }).finally(() => window.clearTimeout(timeout));
    return () => {
      active = false;
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [userId, filters, requestKey]);

  useEffect(() => {
    if (!currentResult || currentResult.failed) return;
    if (filters.page > pages) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clamp stale page index after filtering shrinks total
      setFilters((current) => (current.page > pages ? { ...current, page: pages } : current));
    }
  }, [currentResult, filters.page, pages]);

  function chooseType(type: CustomerHistoryFilters["type"]) {
    setFilters((current) => ({ ...current, type, page: 1 }));
  }

  return (
    <section aria-labelledby="wallet-activity">
      <h2 id="wallet-activity" className="font-[family-name:var(--font-display)] text-2xl font-bold text-primary">{t("ui.wallet.activity")}</h2>
      <div role="group" aria-label={t("ui.wallet.historyFilters.type")} className="mt-4 flex overflow-x-auto border-b border-border hide-scrollbar">
        {ACTIVITY_TYPES.map((type) => {
          const active = filters.type === type;
          return (
            <button
              key={type}
              type="button"
              aria-pressed={active}
              onClick={() => chooseType(type)}
              className={`-mb-px min-h-12 flex-1 shrink-0 cursor-pointer whitespace-nowrap border-b-2 px-4 text-sm transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary ${active ? "border-primary font-semibold text-primary" : "border-transparent font-medium text-muted-foreground"}`}
            >
              {t(`ui.wallet.historyFilters.types.${type}`)}
            </button>
          );
        })}
      </div>

      {filters.type === "all" && filters.page === 1 && pendingRewards > 0 && (
        <button type="button" onClick={() => chooseType("earnings")} className={`${ROW_CLASS} group cursor-pointer border-b border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary`}>
          <ActivityText icon={Clock3} title={t("ui.wallet.pendingRewards")} meta={t("ui.wallet.pendingRewardsHint")} linked />
          <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
            <StatusTag status="pending" label={t("ui.wallet.pendingTag")} />
            <span className="font-sans font-bold tabular-nums text-foreground">+{formatMYR(pendingRewards)}</span>
          </span>
        </button>
      )}

      {loading ? (
        <p role="status" className="py-10 text-center text-sm text-muted-foreground">{t("ui.wallet.historyFilters.loading")}</p>
      ) : currentResult?.failed ? (
        <div role="alert" className="space-y-3 py-8 text-center text-sm text-muted-foreground">
          <p>{t("ui.wallet.historyFilters.error")}</p>
          <Button type="button" variant="outline" onClick={() => setAttempt((value) => value + 1)}>{t("ui.wallet.historyFilters.retry")}</Button>
        </div>
      ) : visibleTransactions.length === 0 ? (
        <div role="status" className="py-10 text-center text-sm text-muted-foreground">{t(filters.type !== "all" || filters.page > 1 ? "ui.wallet.historyFilters.noMatches" : "ui.wallet.noTransactions")}</div>
      ) : (
        <ul className="divide-y divide-border">
          {visibleTransactions.map((transaction) => {
            const debit = transaction.direction === "debit";
            const amountClass = transaction.direction === "debit" ? "text-wallet-debit" : "text-foreground";
            const href = transactionHref(transaction);
            const withdrawal = transaction.type === "withdrawal_reserve" && transaction.withdrawalStatus ? WITHDRAWAL_STATUS[transaction.withdrawalStatus] : undefined;
            // Card and bank payments are listed too, but never change the wallet balance.
            const outsideWallet = transaction.walletId === null;
            const meta = [
              new Date(transaction.createdAt).toLocaleDateString(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kuala_Lumpur" }),
              transaction.orderReference,
            ].filter(Boolean).join(", ");
            const content = <>
              <ActivityText icon={TYPE_ICONS[transaction.type] ?? (debit ? ArrowUpRight : ArrowDownLeft)} title={t(`ui.wallet.transactionType.${transaction.type}`)} meta={meta} linked={Boolean(href)} />
              <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-4">
                {withdrawal && <StatusTag status={transaction.withdrawalStatus!} group={withdrawal.group} label={t(`ui.wallet.withdrawalStatus.${withdrawal.key}`)} />}
                {outsideWallet && <span className="inline-flex items-center gap-1 text-xs text-muted-foreground"><CreditCard size={13} aria-hidden="true" />{t("ui.wallet.cardPayment")}</span>}
                <span className={`font-sans font-bold tabular-nums ${amountClass}`}>{signedTransactionAmount(transaction)}</span>
              </span>
            </>;
            return (
              <li key={transaction.id}>
                {href
                  ? <Link href={href} className={`${ROW_CLASS} group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary`}>{content}</Link>
                  : <div className={ROW_CLASS}>{content}</div>}
              </li>
            );
          })}
        </ul>
      )}
      {!loading && !currentResult?.failed && total > 0 && (
        <Pagination
          ariaLabel={t("ui.wallet.activity")}
          currentPage={filters.page}
          totalPages={pages}
          totalItems={total}
          pageSize={CUSTOMER_HISTORY_PAGE_SIZE}
          onPageChange={(page) => setFilters((current) => ({ ...current, page }))}
        />
      )}
    </section>
  );
}

function ActivityText({ icon: Icon, title, meta, linked }: { icon: LucideIcon; title: string; meta: string; linked?: boolean }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary"><Icon size={18} aria-hidden="true" /></span>
      <span className="min-w-0">
        <span className={`block break-words text-sm font-semibold text-foreground ${linked ? "decoration-accent decoration-[3px] underline-offset-4 group-hover:underline" : ""}`}>{title}</span>
        <span className="block break-words text-xs text-muted-foreground">{meta}</span>
      </span>
    </span>
  );
}
