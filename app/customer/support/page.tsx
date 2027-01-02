"use client";

// P4 — Member 4: customer "My Tickets" list. CLAUDE-FIXES.md Fix 2 — the
// missing customer-facing half of the ticket system (admin could already
// see tickets; customers had no way to see a reply).

import { FormEvent, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MessageSquare } from "lucide-react";
import { StatusTag } from "@/components/customer/status-tag";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import { useTranslation } from "react-i18next";
import { displayDateLocale } from "@/lib/i18n/format";
import { requestErrorMessage } from "@/lib/request-error-message";

interface TicketSummary {
  id: string;
  subject: string;
  category: string;
  status: "open" | "in_progress" | "resolved" | "closed";
  createdAt: string;
  lastActivityAt: string;
  unread: boolean;
}

export default function CustomerSupportPage() {
  const router = useRouter();
  const { t: tCustomer, i18n } = useTranslation("customer");
  const [tickets, setTickets] = useState<TicketSummary[] | null | undefined>(undefined);
  const [withdrawalId, setWithdrawalId] = useState<string | null>(null);
  const [subject, setSubject] = useState(() => tCustomer("ui.support.withdrawalSubject"));
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWithdrawalId(new URLSearchParams(window.location.search).get("withdrawal"));
    (async () => {
      try {
        const res = await fetch("/api/support/tickets");
        const body = (await res.json()) as { data: TicketSummary[] | null };
        setTickets(res.ok && body.data ? body.data : null);
      } catch {
        setTickets(null);
      }
    })();
  }, []);

  async function submitWithdrawalTicket(event: FormEvent) {
    event.preventDefault();
    if (!withdrawalId || body.trim().length < 1) return;
    setSending(true); setFormError("");
    try {
      const response = await fetch("/api/support/tickets", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ withdrawalId, subject, body }),
      });
      const result = await response.json() as { data?: { id: string }; error?: { message?: string } };
      if (!response.ok || !result.data) throw new Error(result.error?.message ?? tCustomer("ui.support.createError"));
      router.push(`/customer/support/${result.data.id}`);
    } catch (error) {
      setFormError(requestErrorMessage(error, tCustomer("ui.support.createError")));
    } finally { setSending(false); }
  }

  if (tickets === undefined) {
    return <CustomerPageShell><div role="status" aria-live="polite" className="py-8 text-sm text-muted-foreground">{tCustomer("ui.states.loading")}</div></CustomerPageShell>;
  }
  if (tickets === null) {
    return (
      <CustomerPageShell><EmptyState title={tCustomer("ui.support.loadError")} description={tCustomer("ui.states.loadingError")} /></CustomerPageShell>
    );
  }

  return (
    <>
      <CustomerPageTitle title={tCustomer("ui.support.title")} />

      <CustomerPageShell wide className="pt-0 sm:pt-0">

      {withdrawalId && <form onSubmit={submitWithdrawalTicket} className="space-y-4 rounded-2xl border border-border bg-secondary p-4 sm:p-6">
        <p className="font-semibold text-foreground">{tCustomer("ui.support.contact")}</p>
        <p className="text-sm text-muted-foreground">{tCustomer("ui.support.reference")} {withdrawalId}</p>
        <input value={subject} onChange={(event) => setSubject(event.target.value)} maxLength={255} className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" aria-label={tCustomer("ui.support.subject")} />
        <textarea value={body} onChange={(event) => setBody(event.target.value)} required maxLength={2000} placeholder={tCustomer("ui.support.explain")} className="min-h-28 w-full rounded-xl border border-border bg-background p-3 text-sm" aria-label={tCustomer("ui.support.message")} />
        {formError && <p role="alert" aria-live="assertive" className="text-sm text-destructive">{formError}</p>}
        <Button type="submit" className="h-11" disabled={sending || !body.trim()} aria-busy={sending}>{sending ? tCustomer("ui.states.sending") : tCustomer("ui.support.sendInformation")}</Button>
      </form>}

      {tickets.length === 0 ? (
        <EmptyState
          title={tCustomer("ui.states.noTickets")}
          description={tCustomer("ui.support.noTicketsDescription")}
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="divide-y divide-border">
            {tickets.map((t) => (
              <Link
                key={t.id}
                href={`/customer/support/${t.id}`}
                className="flex flex-wrap items-center gap-4 px-5 py-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset sm:px-6"
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground flex items-center gap-1.5">
                    <MessageSquare size={13} aria-hidden="true" className="text-muted-foreground shrink-0" /> {t.subject}
                    {t.unread && <span className="w-2 h-2 rounded-full bg-primary shrink-0"><span className="sr-only">{tCustomer("strictMigration.chat.filters.unread")}</span></span>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t.category} · {tCustomer("ui.support.lastActivity")} {new Date(t.lastActivityAt).toLocaleDateString(displayDateLocale(i18n.resolvedLanguage))}
                  </p>
                </div>
                <StatusTag status={t.status} label={tCustomer(`ui.support.status.${t.status}`)} className="shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      )}
      </CustomerPageShell>
    </>
  );
}
