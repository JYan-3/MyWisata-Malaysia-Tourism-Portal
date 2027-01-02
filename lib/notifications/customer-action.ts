export type CustomerNotificationAction = "reply" | "continue" | "view";

/** The word on a notification's button. It only describes the link; a notification without one has no button. */
export function customerNotificationAction({ type, link }: { type?: string; link: string | null }): CustomerNotificationAction | null {
  if (!link) return null;
  if (type === "chat_message" || link.startsWith("/customer/support/")) return "reply";
  if (/^\/customer\/(kyc|phone|profile)(?:[/?#]|$)/.test(link)) return "continue";
  return "view";
}
