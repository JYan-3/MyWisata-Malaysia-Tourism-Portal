export type PaymentResumeResult = {
  canResume: boolean;
  provider?: string;
  url?: string;
  checkoutSessionId?: string;
  expiresAt?: string;
  serverNow?: string;
  reason?: "expired" | "processing" | "unsupported";
};

export type PaymentResumeState = "idle" | "checking" | "ready" | "expired" | "processing" | "unavailable" | "error";

export async function fetchPaymentResume(orderId: string): Promise<PaymentResumeResult> {
  const response = await fetch(`/api/customer/orders/${encodeURIComponent(orderId)}/payment-session`, { cache: "no-store" });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.data) throw new Error("payment_session_unavailable");
  return body.data as PaymentResumeResult;
}

export function mapPaymentResumeState(result: PaymentResumeResult): PaymentResumeState {
  if (result.canResume && (result.url || (result.provider === "platform_wallet" && result.checkoutSessionId))) {
    return "ready";
  }
  if (result.reason === "expired") return "expired";
  if (result.reason === "processing") return "processing";
  return "unavailable";
}

export function isTrustedPaymentRedirect(value: string): boolean {
  try {
    const url = new URL(value, window.location.origin);
    if (url.origin === window.location.origin) {
      return /^\/customer\/checkout\/simulator\/[0-9a-f-]+$/i.test(url.pathname);
    }
    return url.protocol === "https:"
      && ["checkout.stripe.com", "toyyibpay.com", "dev.toyyibpay.com"].includes(url.hostname)
      && !url.username
      && !url.password;
  } catch {
    return false;
  }
}
