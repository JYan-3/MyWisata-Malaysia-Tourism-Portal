"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { ProfileRow } from "@/components/profile/profile-row";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getMalaysiaDateInputValue } from "@/lib/datetime/date-input";
import { formatDate } from "@/lib/i18n/format";
import { DEFAULT_LOCALE, isAppLocale } from "@/lib/i18n/locale";
import type { PersonalTravelDetails } from "@/lib/profile/travel-details";
import { requestTravelDetails, travelDetailsErrorKey } from "@/lib/profile/travel-details-client";
import { createClient } from "@/lib/supabase/client";
import { personalTravelDetailsSchema } from "@/lib/validation/travel-details";

const ENDPOINT = "/api/profile/personal-details";
const isValidDate = (value: unknown): value is string => typeof value === "string" && value !== "" && personalTravelDetailsSchema.shape.dateOfBirth.safeParse(value).success;

/** The date of birth shares one record with the other personal details, and saving replaces that record. */
export function DateOfBirthRow({ version, onSaved }: {
  /** Changes when the other details were edited, so this row reads again. */
  version: number;
  onSaved: () => void;
}) {
  const { t, i18n } = useTranslation("customer");
  const locale = isAppLocale(i18n.resolvedLanguage) ? i18n.resolvedLanguage : DEFAULT_LOCALE;
  const [saved, setSaved] = useState<string | null | undefined>(undefined);
  const [draft, setDraft] = useState("");
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    requestTravelDetails<PersonalTravelDetails>(ENDPOINT, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) { setSaved(data.dateOfBirth); setError(null); } })
      .catch((cause) => { if (!controller.signal.aborted) { setSaved(undefined); setError(travelDetailsErrorKey(cause)); } });
    return () => controller.abort();
  }, [version]);

  async function startEditing() {
    setEditing(true);
    setError(null);
    setDraft(saved ?? "");
    if (saved) return;
    // Given at sign-up, before this record existed: offer it instead of asking again.
    try {
      const signUpDate = (await createClient().auth.getUser()).data.user?.user_metadata?.date_of_birth;
      if (isValidDate(signUpDate)) setDraft((current) => current || signUpDate);
    } catch { /* The customer can type it. */ }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!isValidDate(draft)) { setError(draft ? "ui.profileWizard.dateOfBirthInvalid" : "ui.profileWizard.dateOfBirthRequired"); return; }
    if (draft === saved) { setEditing(false); setError(null); return; }
    setBusy(true); setError(null);
    try {
      // Read first: the other details must go back unchanged, and nothing is written when they cannot be read.
      const current = await requestTravelDetails<PersonalTravelDetails>(ENDPOINT, {});
      await requestTravelDetails<PersonalTravelDetails>(ENDPOINT, {
        method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...current, dateOfBirth: draft }),
      });
      setSaved(draft);
      setEditing(false);
      onSaved();
    } catch (cause) { setError(travelDetailsErrorKey(cause)); }
    finally { setBusy(false); }
  }

  return (
    <ProfileRow
      label={t("ui.travelDetails.dateOfBirth")}
      value={saved === undefined ? (error ? "" : t("ui.states.loading")) : saved ? formatDate(`${saved}T12:00:00+08:00`, locale, { day: "numeric", month: "long", year: "numeric" }) : t("ui.profileSections.notSet")}
      action={!editing && saved !== undefined && <Button type="button" variant="ghost" className="h-11" onClick={() => void startEditing()}>{t(saved ? "ui.profileSections.change" : "ui.profileSections.add")}<span className="sr-only"> {t("ui.travelDetails.dateOfBirth")}</span></Button>}
    >
      {error && !editing && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
      {editing && (
        <form onSubmit={save} className="space-y-3">
          <Input type="date" min="1900-01-01" max={getMalaysiaDateInputValue()} value={draft} disabled={busy} onChange={(event) => { setDraft(event.target.value); setError(null); }} aria-label={t("ui.travelDetails.dateOfBirth")} className="h-11 max-w-56" />
          {error && <p role="alert" className="text-sm text-destructive">{t(error)}</p>}
          <div className="flex gap-2">
            <Button type="submit" className="h-11" disabled={busy}>{t("ui.travelDetails.save")}</Button>
            <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => { setEditing(false); setError(null); }}>{t("ui.travelDetails.cancel")}</Button>
          </div>
        </form>
      )}
    </ProfileRow>
  );
}
