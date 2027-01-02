"use client";

import { useSearchParams } from "next/navigation";
import { useTranslation } from "react-i18next";
import { useAuth } from "@/components/providers/auth";
import { CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import { GuestAccountEmptyState } from "@/components/customer/guest-account-empty-state";
import { ProfileSections } from "@/components/profile/profile-sections";
import { postLoginPath } from "@/lib/auth/guest-mode";

export default function ProfilePage() {
  const { t } = useTranslation("customer");
  const { currentUser } = useAuth();
  const continuation = postLoginPath(useSearchParams().get("next"));

  if (!currentUser) return <CustomerPageShell><GuestAccountEmptyState title={t("ui.states.couldNotLoad")} description={t("ui.guest.accountHint")} nextPath={continuation ?? "/customer/profile"} /></CustomerPageShell>;
  return (
    <>
      <CustomerPageTitle title={t("ui.profileWizard.title")} />
      {/* Keyed by person: one customer never sees drafts or answers of the previous one. */}
      <ProfileSections key={currentUser.id} continuation={continuation} />
    </>
  );
}
