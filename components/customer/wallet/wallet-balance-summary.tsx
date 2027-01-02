"use client";

import { ArrowUpRight, Plus } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { formatMYR } from "@/lib/i18n/format";

export type WalletBuckets = {
  topup: number;
  earnings: number;
  pendingEarnings: number;
  reservedEarnings: number;
  withdrawnEarnings: number;
};

/** What the customer can spend, and the two kinds of money it is made of. Pending and reserved money is listed under Activity. */
export function WalletBalanceSummary({ buckets, minimumWithdrawalRm, onTopUp, onWithdraw, withdrawalsPaused = false, withdrawalOutcomePending = false }: {
  buckets: WalletBuckets | null;
  minimumWithdrawalRm: number;
  onTopUp: () => void;
  onWithdraw: () => void;
  /** Their shop is suspended. */
  withdrawalsPaused?: boolean;
  /** An earlier request has no known result yet, so the form must stay reachable. */
  withdrawalOutcomePending?: boolean;
}) {
  const { t } = useTranslation("customer");
  const missing = buckets === null ? 0 : Math.max(0, minimumWithdrawalRm - buckets.earnings);
  const belowMinimum = missing > 0 && !withdrawalOutcomePending;
  const money = (amount: number | undefined) => (amount === undefined ? "…" : formatMYR(amount));

  return <section aria-label={t("ui.wallet.title")} className="grid overflow-hidden rounded-2xl border border-border md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
    <div className="flex flex-col justify-center gap-2 p-5 sm:p-8">
      <p className="text-sm text-muted-foreground">{t("ui.wallet.availableToSpend")}</p>
      <p className="break-words font-sans text-4xl font-bold tabular-nums text-primary">{money(buckets ? buckets.topup + buckets.earnings : undefined)}</p>
    </div>
    <div className="divide-y divide-border border-t border-border md:border-l md:border-t-0">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 p-5 sm:grid-cols-[minmax(0,1fr)_auto_9rem] sm:px-8">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("ui.wallet.topupBucket")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("ui.wallet.topupBucketRule")}</p>
        </div>
        <p className="text-right font-sans text-xl font-bold tabular-nums text-primary">{money(buckets?.topup)}</p>
        <Button type="button" onClick={onTopUp} className="h-11 max-sm:col-span-2"><Plus size={16} aria-hidden="true" />{t("ui.wallet.topUp")}</Button>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 p-5 sm:grid-cols-[minmax(0,1fr)_auto_9rem] sm:px-8">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t("ui.wallet.earningsBucket")}</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">{t("ui.wallet.earningsBucketRule")}</p>
        </div>
        <p className="text-right font-sans text-xl font-bold tabular-nums text-primary">{money(buckets?.earnings)}</p>
        <Button type="button" variant="outline" onClick={onWithdraw} disabled={withdrawalsPaused || belowMinimum} className="h-11 max-sm:col-span-2"><ArrowUpRight size={16} aria-hidden="true" />{t("ui.wallet.withdraw")}</Button>
        {(withdrawalsPaused || belowMinimum) && <p role="status" className="col-span-full text-xs text-muted-foreground sm:text-right">{withdrawalsPaused ? t("ui.wallet.withdrawalsPaused") : t("ui.wallet.moreToWithdraw", { amount: formatMYR(missing) })}</p>}
      </div>
    </div>
  </section>;
}
