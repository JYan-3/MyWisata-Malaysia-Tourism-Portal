"use client";

import { FormEvent, useState } from "react";
import { Loader2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";

export function EmailChangeForm({
  currentEmail,
  onCancel,
  showCurrentEmail = true,
  idPrefix = "profile",
}: {
  currentEmail: string;
  onCancel?: () => void;
  showCurrentEmail?: boolean;
  idPrefix?: string;
}) {
  const supabase = createClient();
  const { t } = useTranslation("auth");
  const { t: tCommon } = useTranslation("common");

  const [newEmail, setNewEmail] = useState("");
  const [emailBusy, setEmailBusy] = useState(false);
  const [emailError, setEmailError] = useState<string | null>(null);
  const [emailMessage, setEmailMessage] = useState<string | null>(null);

  async function submitEmail(event: FormEvent) {
    event.preventDefault();
    if (emailBusy) return;
    setEmailError(null);
    setEmailMessage(null);
    const trimmed = newEmail.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError(t("accountSecurity.emailInvalid"));
      return;
    }
    if (trimmed.toLowerCase() === currentEmail.trim().toLowerCase()) {
      setEmailError(t("accountSecurity.emailSame"));
      return;
    }
    setEmailBusy(true);
    const { error } = await supabase.auth.updateUser({ email: trimmed });
    setEmailBusy(false);
    if (error) {
      setEmailError(error.message || t("accountSecurity.emailUpdateError"));
      return;
    }
    setNewEmail("");
    setEmailMessage(t("accountSecurity.emailConfirmationSent"));
  }

  return (
    <form onSubmit={submitEmail} className="mt-3 space-y-3">
      {emailError && (
        <p className="text-sm text-destructive">
          {emailError}
        </p>
      )}
      {emailMessage && (
        <p className="rounded-[10px] bg-secondary px-3 py-2 text-sm text-primary">
          {emailMessage}
        </p>
      )}
      {showCurrentEmail && (
        <div>
          <label htmlFor={`${idPrefix}-current-email`} className="mb-1.5 block text-xs font-medium text-foreground/80">
            {t("accountSecurity.currentEmail")}
          </label>
          <input
            id={`${idPrefix}-current-email`}
            type="email"
            value={currentEmail}
            readOnly
            className="h-11 w-full rounded-lg border border-border bg-muted/40 px-3 text-sm text-muted-foreground"
          />
        </div>
      )}
      <div>
        <label htmlFor={`${idPrefix}-new-email`} className="mb-1.5 block text-xs font-medium text-foreground/80">
          {t("accountSecurity.newEmail")}
        </label>
        <input
          id={`${idPrefix}-new-email`}
          type="email"
          value={newEmail}
          onChange={(event) => {
            setNewEmail(event.target.value);
            setEmailError(null);
          }}
          placeholder={t("accountSecurity.emailPlaceholder")}
          className="h-11 w-full rounded-lg border border-border bg-background px-3 text-sm focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary"
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size={onCancel ? "sm" : "default"} disabled={emailBusy}>
          {emailBusy && <Loader2 size={14} className="mr-1.5 animate-spin" aria-hidden="true" />}
          {t("accountSecurity.sendConfirmation")}
        </Button>
        {onCancel && (
          <Button type="button" variant="outline" size="sm" disabled={emailBusy} onClick={onCancel}>
            {tCommon("actions.cancel")}
          </Button>
        )}
      </div>
    </form>
  );
}
