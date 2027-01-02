"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { ChevronDown, Loader2, LogOut, MessageCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { validatePassword } from "@/lib/auth/password-policy";
import { PasswordStrengthMeter } from "@/components/shared/password-strength-meter";
import { HumanVerification, useHumanVerification } from "@/components/shared/human-verification";
import { useOtpResend } from "@/components/shared/use-otp-resend";
import { phoneOtpFeedbackKey } from "@/lib/phone/otp-feedback";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/components/providers/auth";
import { useSupportChat } from "@/components/providers/support-chat";
import type { ProfileSummary } from "@/backend/core/types";
import { InternationalPhoneInput } from "@/components/profile/international-phone-input";
import { parseInternationalPhone } from "@/lib/phone/international";
import { getOptionalDiscoveryCategoryLabelKey } from "@/lib/customer/discovery-categories";
import { BUDGET_RANGES, MOBILITY_NEEDS } from "@/backend/domains/preferences";
import { StatusTag } from "@/components/customer/status-tag";
import { CustomerPageShell } from "@/components/customer/customer-page-shell";
import { DateOfBirthRow } from "@/components/profile/date-of-birth-row";
import { ProfileRow } from "@/components/profile/profile-row";
import { VerificationPathCards } from "@/components/profile/verification-path-cards";
import { bioSchema, identitySchema } from "@/lib/validation/profile-schemas";
import { bioErrorKey } from "@/lib/profile/bio-error-key";
import { PROFILE_BIO_MIN_LENGTH as MIN_BIO_LENGTH, PROFILE_BIO_MAX_LENGTH as MAX_BIO_LENGTH, LEGACY_PROFILE_BIO_MAX_LENGTH, unicodeCharLength } from "@/lib/verification/eligibility";
import { ProfileLocationFields } from "@/components/profile/profile-location-fields";
import { ProfilePhotoPicker } from "@/components/profile/profile-photo-picker";
import { AVATAR_MAX_BYTES, formatAvatarFileSize } from "@/lib/profile/avatar-validation";
import { uploadProfileAvatar } from "@/lib/profile/avatar-upload-client";

import { PersonalTravelDetailsPanel } from "@/components/profile/personal-travel-details";
import { requestErrorMessage } from "@/lib/request-error-message";
import { CloseAccountSection } from "@/components/profile/close-account-section";
import { EmailChangeForm } from "@/components/customer/account-security-card";

type SectionId = "name" | "about" | "contact";

const PANEL_CLASS = "rounded-2xl border border-border bg-card";
const FIELD_CLASS = "h-11 w-full rounded-[10px] border border-border bg-background px-3 text-sm text-foreground outline-none focus:border-primary focus:ring-2 focus:ring-primary/20";

function preferenceLabelKey(options: ReadonlyArray<{ value: string; labelKey: string }>, value: string | null | undefined) {
  return options.find((option) => option.value === value)?.labelKey;
}

function SectionHeading({ id, children }: { id: string; children: React.ReactNode }) {
  return <h2 id={id} className="mb-4 font-[family-name:var(--font-display)] text-2xl font-bold text-primary">{children}</h2>;
}

/** The whole profile page for every customer: the checks, the account details in order of importance, then the optional parts. */
export function ProfileSections({ continuation = null }: {
  /** Where a capability gate sent the customer from; offered once the profile is complete. */
  continuation?: string | null;
}) {
  const { currentUser, refreshUser } = useAuth();
  const { selectChat } = useSupportChat();
  const { t: tCommon } = useTranslation("common");
  const { t: tCustomer } = useTranslation("customer");
  const { t: tAuth } = useTranslation("auth");
  const human = useHumanVerification("phone_send");
  const resend = useOtpResend();
  const router = useRouter();
  const otpRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [summary, setSummary] = useState<ProfileSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<SectionId | null>(null);
  const [busy, setBusy] = useState(false);
  const [fullName, setFullName] = useState("");
  const [city, setCity] = useState("");
  const [country, setCountry] = useState("");
  const [cityId, setCityId] = useState<string | null>(null);
  const [countryCode, setCountryCode] = useState<string | null>(null);
  const [bio, setBio] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneCode, setPhoneCode] = useState("");
  const [phonePhase, setPhonePhase] = useState<"enter" | "verify">("enter");
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordNotice, setPasswordNotice] = useState<string | null>(null);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [changingEmail, setChangingEmail] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The date of birth and the other personal details are one record; each side reads again after the other saves.
  const [detailsVersion, setDetailsVersion] = useState(0);
  const requestRef = useRef(0);
  const userId = currentUser?.id;

  async function changePassword(event: FormEvent) {
    event.preventDefault();
    setPasswordError(null);
    setPasswordNotice(null);
    const validation = validatePassword(newPassword);
    if (!validation.ok) {
      setPasswordError(tAuth("errors.passwordPolicy"));
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(tAuth("errors.passwordMismatch"));
      return;
    }
    const accountEmail = summary?.email || currentUser?.email;
    if (!currentPassword || !accountEmail) {
      setPasswordError(tCustomer("ui.profileSecurity.wrongCurrentPassword"));
      return;
    }
    setPasswordBusy(true);
    try {
      const supabase = createClient();
      const { error: signInError } = await supabase.auth.signInWithPassword({ email: accountEmail, password: currentPassword });
      if (signInError) {
        setPasswordError(tCustomer("ui.profileSecurity.wrongCurrentPassword"));
        return;
      }
      const { error: updateError } = await supabase.auth.updateUser({ password: newPassword });
      if (updateError) {
        setPasswordError(tAuth("passwordReset.updateError"));
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setChangingPassword(false);
      setPasswordNotice(tCustomer("ui.profileSecurity.passwordUpdated"));
    } finally {
      setPasswordBusy(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    try {
      const { error: signOutError } = await createClient().auth.signOut();
      if (signOutError) {
        setError(tCommon("errors.generic"));
        return;
      }
      router.replace("/login");
    } finally {
      setSigningOut(false);
    }
  }
  // An untouched biography is never a reason to refuse the name or the city: accepted ones stay, empty ones may stay empty.
  const canKeepSavedBio = bio.trim() === (summary?.bio ?? "").trim()
    && (bio.trim() === "" || Boolean(summary?.verification?.completedSteps.includes("bio")));
  const invalidBio = !canKeepSavedBio && !bioSchema.safeParse({ bio }).success;
  const hasLegacyBio = canKeepSavedBio && unicodeCharLength(bio.trim()) > MAX_BIO_LENGTH;

  // Saving one section refreshes the summary only; what is being typed in another section stays.
  const loadProfile = useCallback(async (hydrateDrafts = false) => {
    const requestId = ++requestRef.current;
    if (hydrateDrafts) setLoading(true);
    try {
      const response = await fetch("/api/profile/me", { cache: "no-store" });
      const body = await response.json() as { data?: ProfileSummary; error?: string };
      if (requestId !== requestRef.current) return;
      if (!response.ok || !body.data || (userId && body.data.id !== userId)) throw new Error(tCommon("errors.generic"));
      const next = body.data;
      setSummary(next);
      if (hydrateDrafts) {
        setFullName(next.fullName ?? ""); setCity(next.city ?? ""); setCountry(next.country ?? "Malaysia"); setCityId(next.cityId); setCountryCode(next.countryCode); setBio(next.bio ?? ""); setPhone(next.phone ?? "");
      }
      setError(null);
    } catch { if (requestId === requestRef.current) setError(tCommon("errors.generic")); }
    finally { if (requestId === requestRef.current) setLoading(false); }
  }, [tCommon, userId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { void loadProfile(true); return () => { requestRef.current += 1; }; }, [loadProfile]);
  useEffect(() => () => { if (avatarPreview) URL.revokeObjectURL(avatarPreview); }, [avatarPreview]);

  async function savePersonal() {
    const identity = identitySchema.safeParse({ fullName, city, country, cityId, countryCode });
    if (!identity.success) {
      const firstPath = identity.error.issues[0]?.path[0];
      setError(
        firstPath === "city" || firstPath === "country"
          ? tCustomer("ui.profileWizard.cityValidation")
          : tCustomer("ui.profileWizard.fullNameValidation"),
      );
      return;
    }
    const profileBio = bioSchema.safeParse({ bio });
    if (!canKeepSavedBio && !profileBio.success) {
      setError(tCustomer("ui.profileWizard.bioValidation", { min: MIN_BIO_LENGTH, max: MAX_BIO_LENGTH }));
      return;
    }
    const identityChanged = !summary || identity.data.fullName !== (summary.fullName ?? "")
      || identity.data.city !== (summary.city ?? "") || identity.data.country !== (summary.country ?? "")
      || (identity.data.cityId ?? null) !== (summary.cityId ?? null)
      || (identity.data.countryCode ?? null) !== (summary.countryCode ?? null);
    const bioChanged = !canKeepSavedBio && profileBio.success
      && profileBio.data.bio !== (summary?.bio ?? "").trim();
    if (!identityChanged && !bioChanged) { setEditing(null); setError(null); return; }
    setBusy(true); setError(null);
    let identitySaved = false;
    try {
      let changed = false;
      if (identityChanged) {
        const response = await fetch("/api/profile/identity", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(identity.data) });
        if (!response.ok) throw new Error(tCustomer("ui.profileWizard.saveDetailsFailed"));
        const result = await response.json().catch(() => null) as { data?: { changed?: boolean } } | null;
        identitySaved = true;
        changed ||= result?.data?.changed !== false;
      }
      if (bioChanged && profileBio.success) {
        const bioResponse = await fetch("/api/profile/bio", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(profileBio.data) });
        if (!bioResponse.ok) {
          if (identitySaved) await Promise.all([loadProfile(), refreshUser()]);
          const body = await bioResponse.json().catch(() => ({}));
          const reasonKey = bioErrorKey(body.error?.code);
          throw new Error(
            body.error?.code === "PERSONAL_DATA_REMOVE"
              ? tCustomer("ui.profileWizard.personalSaveBioPrivacyBlocked")
              : reasonKey
                ? tCustomer(reasonKey)
              : identitySaved
                ? tCustomer("ui.profileWizard.personalSavePartialFailed")
                : tCustomer("ui.profileWizard.saveDetailsFailed"),
          );
        }
        const result = await bioResponse.json().catch(() => null) as { data?: { changed?: boolean } } | null;
        changed ||= result?.data?.changed !== false;
      }
      if (changed) await Promise.all([loadProfile(), refreshUser()]);
      setEditing(null);
    } catch (cause) { setError(requestErrorMessage(cause, tCustomer("ui.profileWizard.saveDetailsFailed"))); }
    finally { setBusy(false); }
  }

  async function sendPhoneOtp() {
    if (busy || resend.seconds > 0) return;
    const parsedPhone = parseInternationalPhone(phone);
    if (!parsedPhone.ok) { setError(tCustomer("ui.profileWizard.invalidPhone")); return; }
    const captchaToken = human.takeToken();
    if (!captchaToken) { setError(tAuth("humanVerification.required")); return; }
    setPhone(parsedPhone.e164);
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/phone/send-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: parsedPhone.e164, captchaToken }) });
      if (!response.ok) { setError(tAuth(await phoneOtpFeedbackKey(response, "send"))); return; }
      resend.start();
      setPhoneCode("");
      setPhonePhase("verify");
    } catch { setError(tAuth("humanVerification.unavailable")); }
    finally { setBusy(false); }
  }

  async function verifyPhone() {
    const parsedPhone = parseInternationalPhone(phone);
    if (!parsedPhone.ok) { setError(tCustomer("ui.profileWizard.invalidPhone")); return; }
    setPhone(parsedPhone.e164);
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/phone/verify-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phone: parsedPhone.e164, code: phoneCode.trim() }) });
      if (!response.ok) { setError(tAuth(await phoneOtpFeedbackKey(response, "verify"))); return; }
      await loadProfile(); await refreshUser(); setEditing(null); setPhonePhase("enter"); setPhoneCode("");
    } catch { setError(tCustomer("ui.profileWizard.verifyOtp")); }
    finally { setBusy(false); }
  }

  function updateOtpDigit(index: number, value: string) {
    const digit = value.replace(/\D/g, "").slice(-1);
    const nextCode = phoneCode.split("");
    nextCode[index] = digit;
    setPhoneCode(nextCode.join("").slice(0, 6));
    if (digit && index < 5) otpRefs.current[index + 1]?.focus();
  }

  function handleOtpKeyDown(index: number, event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Backspace" && !phoneCode[index] && index > 0) otpRefs.current[index - 1]?.focus();
  }

  async function uploadAvatar() {
    if (!avatarFile) return;
    setBusy(true); setError(null);
    try {
      const result = await uploadProfileAvatar(avatarFile);
      if (result.changed) { await loadProfile(); await refreshUser(); }
      setAvatarFile(null); setAvatarPreview(null);
    } catch (cause) {
      const code = requestErrorMessage(cause, "");
      const message = code === "UNAUTHORIZED" ? tCustomer("ui.profileWizard.avatarSessionExpired")
        : code === "INVALID_TYPE" ? tCustomer("ui.profileWizard.photoTypeValidation")
          : code === "INVALID_IMAGE" ? (avatarFile.size > AVATAR_MAX_BYTES
            ? tCustomer("ui.profileWizard.photoSizeValidation", { size: formatAvatarFileSize(avatarFile.size) })
            : tCustomer("ui.profileWizard.photoInvalidValidation"))
            : code === "AVATAR_TOO_LARGE" ? tCustomer("ui.profileWizard.photoSizeValidation", { size: formatAvatarFileSize(avatarFile.size) })
              : tCustomer("ui.profileWizard.avatarUploadUnavailable");
      setError(message);
    }
    finally { setBusy(false); }
  }

  function handleAvatarSelected(file: File) {
    setError(null);
    setAvatarFile(file);
    setAvatarPreview((previous) => {
      if (previous) URL.revokeObjectURL(previous);
      return URL.createObjectURL(file);
    });
  }

  function cancelEditing() {
    setFullName(summary?.fullName ?? ""); setBio(summary?.bio ?? "");
    setCity(summary?.city ?? ""); setCountry(summary?.country ?? "Malaysia"); setCityId(summary?.cityId ?? null); setCountryCode(summary?.countryCode ?? null);
    setEditing(null); setError(null);
  }

  if (loading) return <CustomerPageShell><p role="status" className="py-16 text-center text-sm text-muted-foreground">{tCommon("states.loadingEllipsis")}</p></CustomerPageShell>;
  if (!summary) return <CustomerPageShell><div role="alert" className="space-y-4 py-16 text-center text-sm text-destructive"><p>{error ?? tCustomer("ui.states.couldNotLoad")}</p><Button type="button" variant="outline" onClick={() => void loadProfile(true)}>{tCustomer("ui.actions.retry")}</Button></div></CustomerPageShell>;

  const nameField = <input value={fullName} onChange={(event) => { setFullName(event.target.value); setError(null); }} aria-label={tCustomer("ui.profileWizard.fullName")} placeholder={tCustomer("ui.profileWizard.fullNamePlaceholder")} className={FIELD_CLASS} />;
  const locationFields = <ProfileLocationFields compact value={{ city, country, cityId, countryCode }} disabled={busy} onChange={(location) => { setCity(location.city); setCountry(location.country); setCityId(location.cityId); setCountryCode(location.countryCode); setError(null); }} />;
  const saveButtons = <div className="flex gap-2"><Button type="button" className="h-11" onClick={() => void savePersonal()} disabled={busy || invalidBio}>{busy ? <Loader2 className="animate-spin" aria-label={tCustomer("ui.states.submitting")} /> : tCustomer("ui.profileWizard.saveDetails")}</Button><Button type="button" variant="outline" className="h-11" disabled={busy} onClick={cancelEditing}>{tCommon("actions.cancel")}</Button></div>;
  const errorText = error && <p role="alert" className="text-sm text-destructive">{error}</p>;
  const changeButton = (label: string, onClick: () => void, isSet = true) => <Button type="button" variant="ghost" className="h-11" onClick={onClick}>{tCustomer(isSet ? "ui.profileSections.change" : "ui.profileSections.add")}<span className="sr-only"> {label}</span></Button>;
  const verifiedTag = (isVerified: boolean) => <StatusTag status={isVerified ? "verified" : "unverified"} group={isVerified ? "done" : "you"} label={tCustomer(isVerified ? "ui.profileSections.verified" : "ui.profileSections.unverified")} />;

  return (
    <CustomerPageShell wide className="gap-12 pt-0 sm:pt-0">
      {continuation && summary.profileComplete && <Button asChild className="h-11 self-start"><Link href={continuation}>{tCustomer("ui.profileWizard.continue")}</Link></Button>}
      {error && !editing && errorText}

      <section aria-labelledby="profile-verification">
        <SectionHeading id="profile-verification">{tCustomer("ui.accountVerification.steps.title")}</SectionHeading>
        <VerificationPathCards summary={summary} />
      </section>

      <section aria-labelledby="profile-account">
        <SectionHeading id="profile-account">{tCustomer("ui.profileSections.accountDetails")}</SectionHeading>
        <div className={`${PANEL_CLASS} grid lg:grid-cols-[minmax(0,1fr)_18rem]`}>
          <div className="flex flex-col items-center gap-3 border-b border-border p-5 text-center sm:p-6 lg:order-2 lg:justify-center lg:border-b-0 lg:border-l">
            <ProfilePhotoPicker
              variant="compact"
              previewUrl={avatarPreview || summary.avatarUrl}
              error={avatarFile ? error : null}
              disabled={busy}
              onPhotoSelected={handleAvatarSelected}
              onError={setError}
            />
            {avatarFile && <Button type="button" className="h-11" onClick={uploadAvatar} disabled={busy}>{tCustomer("ui.profileWizard.savePhoto")}</Button>}
          </div>
          <div className="divide-y divide-border px-5 py-2 sm:px-6">
            <ProfileRow
              label={tCustomer("ui.profileWizard.fullName")}
              value={editing === "name" ? "" : summary.fullName || tCustomer("ui.profileSections.notSet")}
              action={editing !== "name" && changeButton(tCustomer("ui.profileWizard.fullName"), () => { cancelEditing(); setEditing("name"); }, Boolean(summary.fullName))}
            >
              {/* The name and the home city are one record, so a customer without a city gives both here. */}
              {editing === "name" && <div className="space-y-3">{nameField}{!summary.city && locationFields}{errorText}{saveButtons}</div>}
            </ProfileRow>

            <ProfileRow
              label={tCustomer("ui.profileSections.email")}
              value={<><span>{summary.email}</span>{verifiedTag(summary.emailVerified)}</>}
              action={!changingEmail && changeButton(tCustomer("ui.profileSections.email"), () => setChangingEmail(true))}
            >
              {changingEmail && <div className="space-y-3"><p className="text-sm text-muted-foreground">{tCustomer("ui.profileSections.emailChangeHint")}</p><EmailChangeForm currentEmail={summary.email} showCurrentEmail={false} idPrefix="settings" onCancel={() => setChangingEmail(false)} /></div>}
            </ProfileRow>

            <ProfileRow
              label={tCustomer("ui.profileSections.phone")}
              value={<><span className="tabular-nums">{summary.maskedPhone || tCustomer("ui.profileSections.notSet")}</span>{summary.maskedPhone && verifiedTag(summary.phoneVerified)}</>}
              action={editing !== "contact" && changeButton(tCustomer("ui.profileSections.phone"), () => { cancelEditing(); setEditing("contact"); }, Boolean(summary.maskedPhone))}
            >
              {editing === "contact" && (
                <div className="space-y-3 text-sm">
                  <HumanVerification {...human} />
                  {resend.seconds > 0 && <p role="status" className="text-xs text-muted-foreground">{tAuth("humanVerification.resendIn", { seconds: resend.seconds })}</p>}
                  {phonePhase === "enter" ? (
                    <>
                      <InternationalPhoneInput id="settings-phone" value={phone} onChange={(value) => { setPhone(value); setError(null); }} disabled={busy} error={Boolean(error)} />
                      {errorText}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" className="h-11" onClick={sendPhoneOtp} disabled={busy || resend.seconds > 0}>{tCustomer("ui.profileWizard.sendOtp")}</Button>
                        <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => { setEditing(null); setError(null); }}>{tCommon("actions.cancel")}</Button>
                      </div>
                    </>
                  ) : (
                    <>
                      <p role="status" className="text-foreground">{tCustomer("ui.profileSections.otpInstruction")}</p>
                      <div className="flex gap-2">{Array.from({ length: 6 }, (_, index) => <input key={index} ref={(element) => { otpRefs.current[index] = element; }} value={phoneCode[index] ?? ""} onChange={(event) => updateOtpDigit(index, event.target.value)} onKeyDown={(event) => handleOtpKeyDown(index, event)} inputMode="numeric" maxLength={1} aria-label={tCustomer("ui.profileSections.otpDigit", { number: index + 1 })} className="h-12 w-11 min-w-0 rounded-[10px] border border-border bg-background text-center text-lg font-semibold tabular-nums text-foreground outline-none focus:border-primary focus:ring-4 focus:ring-primary/10" />)}</div>
                      {errorText}
                      <div className="flex flex-wrap items-center gap-2">
                        <Button type="button" className="h-11" onClick={verifyPhone} disabled={busy || phoneCode.length !== 6}>{busy ? <Loader2 className="animate-spin" /> : tCustomer("ui.profileSections.verifyOtp")}</Button>
                        <Button type="button" variant="ghost" className="h-11" onClick={() => void sendPhoneOtp()} disabled={busy || resend.seconds > 0}>{tCustomer("ui.profileSections.resendOtp")}</Button>
                        <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => { setEditing(null); setPhonePhase("enter"); setPhoneCode(""); setError(null); }}>{tCommon("actions.cancel")}</Button>
                      </div>
                    </>
                  )}
                </div>
              )}
            </ProfileRow>

            <ProfileRow
              id="security"
              label={tCustomer("ui.profileSections.password")}
              value={passwordNotice ? <span role="status" className="text-primary">{passwordNotice}</span> : <span aria-hidden="true">{"•".repeat(8)}</span>}
              action={!changingPassword && <Button type="button" variant="ghost" className="h-11" onClick={() => { setChangingPassword(true); setPasswordError(null); setPasswordNotice(null); }}>{tCustomer("ui.profileSecurity.changePassword")}</Button>}
            >
              {changingPassword && (
                <form onSubmit={(event) => void changePassword(event)} className="space-y-3">
                  <input type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} aria-label={tCustomer("ui.profileSecurity.currentPassword")} placeholder={tCustomer("ui.profileSecurity.currentPassword")} className={FIELD_CLASS} />
                  <div>
                    <input type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} aria-label={tCustomer("ui.profileSecurity.newPassword")} placeholder={tCustomer("ui.profileSecurity.newPassword")} className={FIELD_CLASS} />
                    <PasswordStrengthMeter
                      password={newPassword}
                      labels={{
                        label: tAuth("passwordStrength.label"),
                        empty: tAuth("passwordStrength.empty"),
                        weak: tAuth("passwordStrength.weak"),
                        medium: tAuth("passwordStrength.medium"),
                        strong: tAuth("passwordStrength.strong"),
                      }}
                    />
                  </div>
                  <input type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} aria-label={tCustomer("ui.profileSecurity.confirmPassword")} placeholder={tCustomer("ui.profileSecurity.confirmPassword")} className={FIELD_CLASS} />
                  {passwordError && <p role="alert" className="text-sm text-destructive">{passwordError}</p>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" className="h-11" disabled={passwordBusy}>{passwordBusy && <Loader2 size={14} className="animate-spin" />}{tAuth("passwordReset.update")}</Button>
                    <Button type="button" variant="outline" className="h-11" disabled={passwordBusy} onClick={() => { setChangingPassword(false); setCurrentPassword(""); setNewPassword(""); setConfirmPassword(""); setPasswordError(null); }}>{tCommon("actions.cancel")}</Button>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {tCustomer("ui.profileSecurity.oauthHint")}{" "}
                    <Link href="/reset-password" className="font-medium text-primary underline">{tCustomer("ui.profileSecurity.openResetPassword")}</Link>
                  </p>
                </form>
              )}
            </ProfileRow>

            <DateOfBirthRow version={detailsVersion} onSaved={() => setDetailsVersion((value) => value + 1)} />
          </div>
        </div>
      </section>

      <section id="about-you" aria-labelledby="profile-about" className="scroll-mt-24">
        <SectionHeading id="profile-about">{tCustomer("ui.profileWizard.bio")}</SectionHeading>
        <div className={`${PANEL_CLASS} divide-y divide-border px-5 py-2 sm:px-6`}>
          {editing === "about" ? (
            <div className="max-w-xl space-y-3 py-4">
              {!summary.fullName && nameField}
              {locationFields}
              <textarea value={bio} onChange={(event) => { setBio(event.target.value); setError(null); }} rows={4} aria-label={tCustomer("ui.profileWizard.bio")} placeholder={tCustomer("ui.profileWizard.bioPlaceholder")} className={`${FIELD_CLASS} h-auto resize-none py-2.5`} />
              <div className="flex items-center justify-between gap-4 text-xs">
                <span className={invalidBio ? "text-destructive" : "text-muted-foreground"}>{invalidBio ? tCustomer("ui.profileWizard.bioValidation", { min: MIN_BIO_LENGTH, max: MAX_BIO_LENGTH }) : hasLegacyBio ? tCustomer("ui.profileWizard.bioLegacyHint", { min: MIN_BIO_LENGTH, max: MAX_BIO_LENGTH }) : ""}</span>
                <span className="text-muted-foreground">{unicodeCharLength(bio)}/{hasLegacyBio ? LEGACY_PROFILE_BIO_MAX_LENGTH : MAX_BIO_LENGTH}</span>
              </div>
              {errorText}
              {saveButtons}
            </div>
          ) : <>
            <ProfileRow label={tCustomer("ui.profileWizard.city")} value={[summary.city, summary.country].filter(Boolean).join(", ") || tCustomer("ui.profileSections.notSet")} action={changeButton(tCustomer("ui.profileWizard.bio"), () => { cancelEditing(); setEditing("about"); }, Boolean(summary.city || summary.bio))} />
            <ProfileRow label={tCustomer("ui.profileSections.shortBio")} value={summary.bio || tCustomer("ui.profileSections.notSet")} />
          </>}
          <ProfileRow
            id="preferences"
            label={tCustomer("ui.preferencesPage.eyebrow")}
            value={<span>
              {summary.survey?.interests?.length ? summary.survey.interests.map((slug) => { const key = getOptionalDiscoveryCategoryLabelKey(slug); return key ? tCustomer(key) : slug; }).join(", ") : tCustomer("ui.profileSections.noInterests")}
              {summary.survey && <span className="block font-normal text-muted-foreground">{preferenceLabelKey(BUDGET_RANGES, summary.survey.budgetRange) ? tCustomer(preferenceLabelKey(BUDGET_RANGES, summary.survey.budgetRange)!) : tCustomer("ui.profileSections.budgetNotSet")} · {preferenceLabelKey(MOBILITY_NEEDS, summary.survey.mobilityNeeds) ? tCustomer(preferenceLabelKey(MOBILITY_NEEDS, summary.survey.mobilityNeeds)!) : tCustomer("ui.profileSections.mobilityNotSet")}</span>}
            </span>}
            action={<Button asChild variant="ghost" className="h-11"><Link href="/customer/preferences">{tCustomer("ui.profileSections.change")}<span className="sr-only"> {tCustomer("ui.preferencesPage.eyebrow")}</span></Link></Button>}
          />
          {currentUser && (
            <details className="group py-1" onToggle={(event) => setMoreOpen(event.currentTarget.open)}>
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-4 text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-details-marker]:hidden">
                {tCustomer("ui.travelDetails.personalTitle")}
                <ChevronDown size={16} aria-hidden="true" className="text-primary transition-transform group-open:rotate-180 motion-reduce:transition-none" />
              </summary>
              {moreOpen && <div className="pb-4 pt-2"><PersonalTravelDetailsPanel key={`personal:${currentUser.id}:${detailsVersion}`} userId={currentUser.id} onSaved={() => setDetailsVersion((value) => value + 1)} /></div>}
            </details>
          )}
        </div>
      </section>

      <section aria-labelledby="profile-manage">
        <SectionHeading id="profile-manage">{tCustomer("ui.profileSections.manageAccount")}</SectionHeading>
        <div className={`${PANEL_CLASS} flex flex-wrap items-center gap-2 p-5 sm:p-6`}>
          <Button type="button" variant="outline" className="h-11" onClick={() => selectChat({ kind: "support" })}><MessageCircle size={15} aria-hidden="true" />{tCustomer("ui.profileSections.contactSupport")}</Button>
          <Button type="button" variant="outline" className="h-11" disabled={signingOut} onClick={() => void signOut()}><LogOut size={15} aria-hidden="true" />{tCommon("actions.signOut")}</Button>
          <span className="sm:ml-auto"><CloseAccountSection /></span>
        </div>
      </section>
    </CustomerPageShell>
  );
}
