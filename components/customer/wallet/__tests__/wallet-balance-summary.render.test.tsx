import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string, values?: { amount?: string }) => (values?.amount ? `${key}(${values.amount})` : key) }),
}));

import { WalletBalanceSummary } from "../wallet-balance-summary";

const buckets = { topup: 25, earnings: 82.6, pendingEarnings: 18, reservedEarnings: 60, withdrawnEarnings: 120 };
const render = (props: Partial<Parameters<typeof WalletBalanceSummary>[0]> = {}) => renderToStaticMarkup(
  <WalletBalanceSummary buckets={buckets} minimumWithdrawalRm={50} onTopUp={() => {}} onWithdraw={() => {}} {...props} />,
);
const withdrawButton = (markup: string) => markup.match(/<button[^>]*>(?:(?!<\/button>).)*ui\.wallet\.withdraw</)?.[0] ?? "";

describe("customer wallet balance summary", () => {
  it("shows what can be spent beside top-up and earnings, and no money that cannot be used yet", () => {
    const markup = render();
    expect(markup).toContain("107.60");
    expect(markup).toContain("25.00");
    expect(markup).toContain("82.60");
    for (const hidden of ["18.00", "60.00", "120.00"]) expect(markup).not.toContain(hidden);
    expect(withdrawButton(markup)).not.toContain("disabled=\"\"");
  });

  it("says how much is missing below the minimum and keeps Withdraw off", () => {
    const markup = render({ buckets: { ...buckets, earnings: 20 } });
    expect(markup).toContain("ui.wallet.moreToWithdraw(RM30.00)");
    expect(withdrawButton(markup)).toContain("disabled=\"\"");
  });

  it("keeps Withdraw on while an earlier request still has to be checked", () => {
    const markup = render({ buckets: { ...buckets, earnings: 0 }, withdrawalOutcomePending: true });
    expect(withdrawButton(markup)).not.toContain("disabled=\"\"");
  });

  it("explains a paused withdrawal instead of the missing amount", () => {
    const markup = render({ buckets: { ...buckets, earnings: 20 }, withdrawalsPaused: true });
    expect(markup).toContain("ui.wallet.withdrawalsPaused");
    expect(markup).not.toContain("moreToWithdraw");
    expect(withdrawButton(markup)).toContain("disabled=\"\"");
  });

  it("shows no amounts before the balance is known", () => {
    const markup = render({ buckets: null });
    expect(markup).not.toContain("RM0.00");
    expect(markup).not.toContain("moreToWithdraw");
  });
});
