import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string, values?: { items?: string }) => (values?.items ? `${key}[${values.items}]` : key) }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...props }: { href: string; children: React.ReactNode }) => createElement("a", { href, ...props }, children) }));

import { VerificationPathCards } from "@/components/profile/verification-path-cards";

type Summary = Parameters<typeof VerificationPathCards>[0]["summary"];
const complete = { percentage: 100, missing: [], complete: true } as Summary["profileRichness"];
const base: Summary = { phoneVerified: false, profileComplete: false, profileRichness: { percentage: 60, missing: ["avatar", "bio"], complete: false }, kycStatus: "unverified", latestKycReview: null };
const render = (over: Partial<Summary> = {}) => renderToStaticMarkup(createElement(VerificationPathCards, { summary: { ...base, ...over } }));
const links = (html: string) => [...html.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
const nextStep = (html: string) => html.match(/aria-current="step".*?steps\.(phone|profile|kyc)\.title/)?.[1];

describe("verification steps", () => {
  it("shows three steps in order, points at the first unfinished one and locks none", () => {
    const html = render();
    expect(links(html)).toEqual(["/customer/phone", "#about-you", "/customer/kyc"]);
    expect(nextStep(html)).toBe("phone");
    expect(nextStep(render({ phoneVerified: true }))).toBe("profile");
  });

  it("names what the profile still needs", () => {
    expect(render()).toContain("steps.missing[ui.accountVerification.steps.fields.avatar, ui.accountVerification.steps.fields.bio]");
  });

  it("has nothing to open while we review, and asks again after a rejection or a question", () => {
    const done = { phoneVerified: true, profileComplete: true, profileRichness: complete };
    const pending = render({ ...done, kycStatus: "pending" });
    expect(links(pending)).toEqual([]);
    expect(nextStep(pending)).toBeUndefined();
    expect(pending).toContain('data-status-tag="wait"');
    for (const over of [
      { kycStatus: "rejected" as const, latestKycReview: { status: "rejected", reasonCode: "blurred" } as Summary["latestKycReview"] },
      { kycStatus: "pending" as const, latestKycReview: { status: "info_requested", reasonCode: null } as Summary["latestKycReview"] },
    ]) {
      const html = render({ ...done, ...over });
      expect(html).toContain('data-status-tag="you"');
      expect(links(html)).toEqual(["/customer/kyc"]);
      expect(html).toContain(`ui.kyc.reviewReasons.${over.latestKycReview?.reasonCode ?? "default"}`);
    }
  });

  it("is quiet when everything is done", () => {
    const html = render({ phoneVerified: true, profileComplete: true, profileRichness: complete, kycStatus: "approved" });
    expect(links(html)).toEqual([]);
    expect(html).not.toContain("data-status-tag");
  });
});
