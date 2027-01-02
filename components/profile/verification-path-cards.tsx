"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { ProfileSummary } from "@/backend/core/types";
import { StatusTag, type StatusGroup } from "@/components/customer/status-tag";
import { Button } from "@/components/ui/button";

type Step = {
  key: "phone" | "profile" | "kyc";
  href: string;
  done: boolean;
  /** Our turn: nothing for the customer to do. */
  waiting?: boolean;
  tag?: { status: string; group: StatusGroup; label: string };
  note?: string;
};

/** The three checks in the order that makes sense to do them. None is locked: every unfinished one can be opened. */
export function VerificationPathCards({ summary }: { summary: Pick<ProfileSummary, "phoneVerified" | "profileComplete" | "profileRichness" | "kycStatus" | "latestKycReview"> }) {
  const { t: tCustomer } = useTranslation("customer");
  const needsResubmission = summary.kycStatus === "rejected" || (summary.kycStatus !== "approved" && summary.latestKycReview?.status === "info_requested");
  const missing = summary.profileRichness?.missing ?? [];
  const steps: Step[] = [
    { key: "phone", href: "/customer/phone", done: summary.phoneVerified },
    {
      key: "profile",
      href: "#about-you",
      done: summary.profileComplete,
      note: missing.length > 0 ? tCustomer("ui.accountVerification.steps.missing", { items: missing.map((field) => tCustomer(`ui.accountVerification.steps.fields.${field}`)).join(", ") }) : undefined,
    },
    {
      key: "kyc",
      href: "/customer/kyc",
      done: summary.kycStatus === "approved",
      waiting: summary.kycStatus === "pending" && !needsResubmission,
      tag: needsResubmission
        ? { status: "rejected", group: "you", label: tCustomer("ui.accountVerification.steps.resubmit") }
        : summary.kycStatus === "pending" ? { status: "pending", group: "wait", label: tCustomer("ui.accountVerification.steps.review") } : undefined,
      note: needsResubmission ? tCustomer(`ui.kyc.reviewReasons.${summary.latestKycReview?.reasonCode ?? "default"}`) : undefined,
    },
  ];
  const next = steps.find((step) => !step.done && !step.waiting)?.key;

  return (
    <ol aria-label={tCustomer("ui.accountVerification.statuses.title")} className="grid divide-y divide-border overflow-hidden rounded-2xl border border-border md:grid-cols-3 md:divide-x md:divide-y-0">
      {steps.map((step, index) => (
        <li key={step.key} aria-current={step.key === next ? "step" : undefined} className={`flex flex-col gap-3 p-5 sm:p-6 ${step.key === next ? "bg-secondary" : ""}`}>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <span aria-hidden="true" className={`flex size-8 shrink-0 items-center justify-center rounded-full border-2 text-sm font-bold ${step.done ? "border-primary text-primary" : step.key === next ? "border-primary bg-primary text-primary-foreground" : "border-border text-muted-foreground"}`}>{step.done ? <Check size={16} /> : index + 1}</span>
            <h3 className="text-sm font-semibold text-foreground">{tCustomer(`ui.accountVerification.steps.${step.key}.title`)}</h3>
            {step.done
              ? <span className="text-[13px] text-muted-foreground">{tCustomer("ui.accountVerification.steps.done")}</span>
              : step.tag && <StatusTag {...step.tag} />}
          </div>
          <div className="space-y-1 text-sm text-muted-foreground">
            <p>{tCustomer(`ui.accountVerification.steps.${step.key}.unlocks`)}</p>
            {!step.done && step.note && <p>{step.note}</p>}
          </div>
          {!step.done && !step.waiting && (
            <Button asChild variant={step.key === next ? "default" : "outline"} className="mt-auto h-11 self-start">
              <Link href={step.href}>{tCustomer(step.key === next ? "ui.accountVerification.steps.continue" : "ui.accountVerification.steps.open")}<span className="sr-only"> {tCustomer(`ui.accountVerification.steps.${step.key}.title`)}</span></Link>
            </Button>
          )}
        </li>
      ))}
    </ol>
  );
}
