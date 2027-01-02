"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

/** The quiet last row of the profile page. What closing means is explained, and typed to confirm, in the dialog. */
export function CloseAccountSection() {
  const { t: tCustomer } = useTranslation("customer");
  const { t: tCommon } = useTranslation("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function closeAccount() {
    if (confirmation !== "DELETE") return;
    setBusy(true); setError(null);
    try {
      const response = await fetch("/api/account/close", { method: "POST" });
      if (!response.ok) throw new Error(tCommon("errors.generic"));
      router.replace("/login");
    } catch { setError(tCommon("errors.generic")); setBusy(false); }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (busy) return; setOpen(next); setConfirmation(""); setError(null); }}>
      <DialogTrigger asChild><Button type="button" variant="ghost" className="h-11 text-muted-foreground">{tCustomer("ui.profileSections.closeAccount")}</Button></DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{tCustomer("ui.profileSections.closeTitle")}</DialogTitle>
          <DialogDescription className="text-left leading-6">{tCustomer("ui.profileSections.closeWarning")}</DialogDescription>
        </DialogHeader>
        <Input value={confirmation} onChange={(event) => setConfirmation(event.target.value)} placeholder={tCustomer("ui.profileSections.deletePlaceholder")} aria-label={tCustomer("ui.profileSections.deletePlaceholder")} autoComplete="off" className="h-11" />
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <Button type="button" variant="outline" className="h-11" disabled={busy} onClick={() => setOpen(false)}>{tCustomer("ui.profileSections.keepAccount")}</Button>
          <Button type="button" variant="destructive" className="h-11" onClick={() => void closeAccount()} disabled={busy || confirmation !== "DELETE"}>{tCustomer("ui.profileSections.closeAccount")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
