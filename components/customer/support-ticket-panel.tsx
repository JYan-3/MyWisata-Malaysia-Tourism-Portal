"use client";

// One customer support ticket: messages, replies, files, mute, report and reopen.
// Used by the ticket page (suspended accounts and notification links open it) and by the chat widget.

import { useEffect, useRef, useState } from "react";
import { Bell, BellOff, ChevronLeft, FileText, Mic, MicOff, Paperclip, Send, X } from "lucide-react";
import { useAuth } from "@/components/providers/auth";
import { CustomerPageShell, CustomerPageTitle } from "@/components/customer/customer-page-shell";
import { StatusTag } from "@/components/customer/status-tag";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { TicketThread, type ReplyMessage, type TranscriptMessage } from "@/components/shared/ticket-thread";
import { ReportChatButton } from "@/components/shared/report-chat-button";
import { useActionFeedback } from "@/components/providers/action-feedback";
import { useTranslation } from "react-i18next";
import { displayDateLocale } from "@/lib/i18n/format";
import { useSpeechInput, resolveRecognitionLangFromLocale, type SpeechInputErrorKind } from "@/hooks/use-speech-input";

// CLAUDE-VOICE-INPUT.md, mounted on support tickets. Same friendly copy as
// the chatbot widget's and chat-thread-panel's mic buttons — keys, not
// literals, since systemwide localization forbids untranslated UI strings.
const SPEECH_ERROR_KEY: Record<SpeechInputErrorKind, string> = {
  "permission-denied": "ui.support.voice.errors.permissionDenied",
  "no-speech": "ui.support.voice.errors.noSpeech",
  network: "ui.support.voice.errors.network",
  unknown: "ui.support.voice.errors.unknown",
};

interface TicketDetail {
  id: string;
  userId: string | null;
  subject: string;
  body: string;
  category: string;
  status: "open" | "in_progress" | "resolved" | "closed";
  createdAt: string;
  resolvedAt: string | null;
  muted: boolean;
  transcript: TranscriptMessage[];
  replies: ReplyMessage[];
}

const LOCKED_STATUSES = new Set(["resolved", "closed"]);

export function SupportTicketPanel({ ticketId: id, onBack }: {
  ticketId: string;
  /** Given by the chat widget, where the ticket is one of the conversations. Without it the panel is a page. */
  onBack?: () => void;
}) {
  const { t: tCustomer, i18n } = useTranslation("customer");
  const { t: tCommon } = useTranslation("common");
  const { currentUser } = useAuth();
  const { showFeedback } = useActionFeedback();
  const [ticket, setTicket] = useState<TicketDetail | null | undefined>(undefined);
  const [ticketLoadError, setTicketLoadError] = useState(false);
  const [reply, setReply] = useState("");
  const [sending, setSending] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [muting, setMuting] = useState(false);
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const speech = useSpeechInput({ lang: resolveRecognitionLangFromLocale(i18n.resolvedLanguage), onTranscriptChange: setReply });

  async function loadTicket(): Promise<boolean> {
    try {
      const res = await fetch(`/api/support/tickets/${id}`);
      const body = (await res.json()) as { data: TicketDetail | null };
      if (res.ok && body.data) {
        setTicket(body.data);
        setTicketLoadError(false);
        return true;
      }
      if (res.status === 404 || res.status === 403) {
        setTicket(null);
        setTicketLoadError(false);
      } else {
        setTicketLoadError(true);
      }
      return false;
    } catch {
      setTicketLoadError(true);
      return false;
    }
  }

  useEffect(() => {
    (async () => {
      const loaded = await loadTicket();
      // Marks read on actually opening the thread, not just when a list
      // row renders (CLAUDE-FIXES-2.md item 1's own instruction). Fire and
      // forget — the badge will just stay stale for one more poll cycle if
      // this happens to fail.
      if (loaded) await fetch(`/api/support/tickets/${id}/read`, { method: "PATCH" });
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function sendReply() {
    if (pendingFile) return sendAttachment();
    const text = reply.trim();
    if (!text || sending) return;
    setSending(true);
    try {
      const res = await fetch(`/api/support/tickets/${id}/replies`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ body: text }),
      });
      if (!res.ok) { const body = await res.json().catch(() => ({})); showFeedback("error", body?.error?.message ?? tCustomer("ui.support.replyError")); return; }
      setReply("");
      showFeedback("success", tCustomer("ui.support.replySent"));
      await loadTicket();
    } catch {
      showFeedback("error", tCustomer("ui.support.replyRetry"));
    } finally {
      setSending(false);
    }
  }

  function handleFileSelected(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || uploading) return;
    setPendingFile(file);
  }

  async function sendAttachment() {
    if (!pendingFile || uploading) return;
    setUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", pendingFile);
      if (reply.trim()) formData.append("caption", reply.trim());
      const res = await fetch(`/api/support/tickets/${id}/attachments`, { method: "POST", body: formData });
      if (!res.ok) { const body = await res.json().catch(() => ({})); showFeedback("error", body?.error?.message ?? tCustomer("ui.support.attachmentError")); return; }
      setReply("");
      setPendingFile(null);
      showFeedback("success", tCustomer("ui.support.replySent"));
      await loadTicket();
    } catch {
      showFeedback("error", tCustomer("ui.support.attachmentError"));
    } finally {
      setUploading(false);
    }
  }

  async function toggleMute() {
    if (!ticket || muting) return;
    const nextMuted = !ticket.muted;
    setMuting(true);
    setTicket((t) => (t ? { ...t, muted: nextMuted } : t));
    try {
      const res = await fetch(`/api/support/tickets/${id}/mute`, { method: nextMuted ? "POST" : "DELETE" });
      if (!res.ok) throw new Error();
    } catch {
      setTicket((t) => (t ? { ...t, muted: !nextMuted } : t));
      showFeedback("error", tCustomer("ui.support.muteError"));
    } finally {
      setMuting(false);
    }
  }

  async function reopenTicket() {
    if (reopening) return;
    setReopening(true);
    try {
      const res = await fetch(`/api/support/tickets/${id}/reopen`, { method: "POST" });
      if (!res.ok) { const body = await res.json().catch(() => ({})); showFeedback("error", body?.error?.message ?? tCustomer("ui.support.reopenError")); return; }
      showFeedback("success", tCustomer("ui.support.ticketReopened"));
      await loadTicket();
    } catch {
      showFeedback("error", tCustomer("ui.support.reopenRetry"));
    } finally {
      setReopening(false);
    }
  }

  const isChat = Boolean(onBack);
  const backButton = onBack && <button type="button" onClick={onBack} className="flex items-center gap-1.5 border-b border-border px-3 py-2 text-xs font-semibold text-muted-foreground transition hover:text-foreground sm:hidden"><ChevronLeft size={14} aria-hidden="true" /> {tCommon("actions.back")}</button>;
  const problem = ticketLoadError || ticket === null;
  if (problem) {
    const state = ticketLoadError
      ? <EmptyState title={tCustomer("ui.support.ticketLoadError")} description={tCustomer("ui.support.ticketLoadRetry")} action={<Button variant="outline" onClick={() => { setTicket(undefined); setTicketLoadError(false); void loadTicket(); }}>{tCustomer("ui.actions.retry")}</Button>} />
      : <EmptyState title={tCustomer("ui.support.ticketLoadError")} description={tCustomer("ui.support.ticketNotFound")} />;
    return isChat ? <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">{backButton}<div className="p-4">{state}</div></div> : state;
  }
  if (!ticket || !currentUser) {
    const state = <div role="status" aria-live="polite" className="py-8 text-center text-sm text-muted-foreground">{tCustomer("ui.states.loading")}</div>;
    return isChat ? <div className="flex min-h-0 min-w-0 flex-1 flex-col">{backButton}{state}</div> : <CustomerPageShell>{state}</CustomerPageShell>;
  }

  const opened = `${ticket.category} · ${tCustomer("ui.support.opened")} ${new Date(ticket.createdAt).toLocaleDateString(displayDateLocale(i18n.resolvedLanguage))}`;
  const tools = (
    <>
      <StatusTag status={ticket.status} label={tCustomer(`ui.support.status.${ticket.status}`)} />
      <button
        type="button"
        onClick={toggleMute}
        disabled={muting}
        className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[10px] text-primary transition-colors hover:text-accent disabled:cursor-not-allowed disabled:opacity-50"
        aria-label={ticket.muted ? tCustomer("ui.support.unmute") : tCustomer("ui.support.mute")}
        aria-pressed={ticket.muted}
        title={ticket.muted ? tCustomer("ui.support.unmute") : tCustomer("ui.support.muteHint")}
      >
        {ticket.muted ? <BellOff size={16} /> : <Bell size={16} />}
      </button>
      <ReportChatButton chatType="user_admin" threadId={ticket.id} />
    </>
  );
  const thread = (
    <TicketThread
      ticketId={ticket.id}
      currentUserId={currentUser.id}
      ticketOwnerId={ticket.userId}
      ticketBody={ticket.body}
      ticketCreatedAt={ticket.createdAt}
      transcript={ticket.transcript}
      replies={ticket.replies}
    />
  );
  const composer = LOCKED_STATUSES.has(ticket.status) ? (
    <p className="text-center text-sm text-muted-foreground">
      {tCustomer("ui.support.resolved")}{" "}
      <button type="button" onClick={reopenTicket} disabled={reopening} className="cursor-pointer font-medium text-primary underline">
        {reopening ? tCustomer("ui.support.reopening") : tCustomer("ui.support.reopen")}
      </button>{" "}
      {tCustomer("ui.support.startNew")}
    </p>
  ) : (
    <div>
      {speech.error && <p className="mb-1.5 text-xs text-destructive">{tCustomer(SPEECH_ERROR_KEY[speech.error])}</p>}
      {pendingFile && (
        <div className="mb-2 flex items-center gap-3 rounded-xl border border-border bg-secondary/60 px-3 py-2 text-xs">
          <FileText size={18} className="shrink-0 text-primary" />
          <span className="min-w-0 flex-1 break-words whitespace-normal text-foreground">{pendingFile.name}</span>
          <button type="button" onClick={() => setPendingFile(null)} className="shrink-0 text-muted-foreground hover:text-foreground" aria-label={tCustomer("ui.support.removeAttachment")}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="flex items-center gap-2">
        <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={handleFileSelected} className="hidden" />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          aria-label={tCustomer("ui.support.attachFile")}
        >
          <Paperclip size={15} />
        </button>
        <input
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") sendReply();
          }}
          aria-label={tCustomer("ui.support.reply")}
          placeholder={pendingFile ? tCustomer("ui.support.addCaption") : tCustomer("ui.support.reply")}
          className="flex-1 min-w-0 h-10 rounded-full border border-border px-4 text-sm bg-background text-foreground"
          disabled={sending || uploading}
        />
        {speech.isSupported && (
          <button
            type="button"
            onClick={() => (speech.isListening ? speech.stop() : speech.start())}
            disabled={sending || uploading}
            aria-label={speech.isListening ? tCustomer("ui.support.voice.stop") : tCustomer("ui.support.voice.start")}
            title={speech.isListening ? tCustomer("ui.support.voice.stop") : tCustomer("ui.support.voice.start")}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              speech.isListening
                ? "border-destructive bg-destructive/10 text-destructive animate-pulse"
                : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
            }`}
          >
            {speech.isListening ? <MicOff size={15} /> : <Mic size={15} />}
          </button>
        )}
        <Button variant="icon" size="icon" className="h-10 w-10 shrink-0" onClick={sendReply} disabled={sending || uploading || (!reply.trim() && !pendingFile)}>
          <Send size={14} aria-hidden="true" />
        </Button>
      </div>
    </div>
  );

  if (isChat) return (
    <section aria-label={ticket.subject} className="flex min-h-0 min-w-0 flex-1 flex-col">
      {backButton}
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-3 py-2">
        <div className="min-w-0 flex-1 basis-40">
          <h2 className="break-words text-sm font-semibold text-foreground">{ticket.subject}</h2>
          <p className="text-xs text-muted-foreground">{opened}</p>
        </div>
        <div className="flex items-center gap-1">{tools}</div>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">{thread}</div>
      <div className="border-t border-border p-3">{composer}</div>
    </section>
  );

  return (
    <>
      <CustomerPageTitle title={ticket.subject} description={opened} actions={tools} />
      <CustomerPageShell wide className="pt-0 sm:pt-0">
        <div className="overflow-hidden rounded-2xl border border-border">
          <div className="max-h-[60vh] overflow-y-auto p-4 sm:p-6">{thread}</div>
          <div className="border-t border-border p-4 sm:px-6">{composer}</div>
        </div>
      </CustomerPageShell>
    </>
  );
}
