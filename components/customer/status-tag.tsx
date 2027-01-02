import type { ReactNode } from "react";
import { cn } from "@/components/utils";
import { StatusIcon } from "@/components/shared/status-icon";
import type { BookingItineraryGroup } from "@/lib/customer/itinerary-calendar";

/** Who acts next: the customer, us, nobody because it is ready, or nobody because it is over. */
export type StatusGroup = "you" | "wait" | "ready" | "done" | "stop";

const GROUP_STATUSES: Record<StatusGroup, readonly string[]> = {
  you: ["pending_payment", "changes_requested", "change_requested", "info_requested", "rejected"],
  wait: ["pending", "pending_review", "pending_approval", "pending_second_approval", "approved", "processing", "hold", "overdue", "open", "in_progress"],
  ready: ["paid", "ready", "to_collect", "upcoming", "confirmed"],
  done: ["completed", "fulfilled", "checked_in", "resolved", "closed", "verified"],
  stop: ["cancelled", "refunded", "expired", "failed", "withdrawn", "no_show", "date_passed"],
};

export const CUSTOMER_STATUS_GROUPS: Readonly<Record<string, StatusGroup>> = Object.fromEntries(
  Object.entries(GROUP_STATUSES).flatMap(([group, statuses]) => statuses.map((status) => [status, group as StatusGroup])),
);

/** Bookings in the calendar; "mixed" is several bookings of one time in different states. */
export const BOOKING_STATUS_GROUP: Record<BookingItineraryGroup["status"], StatusGroup> = {
  confirmed: "ready", in_use: "ready", mixed: "ready", checked_in: "done", cancelled: "stop", no_show: "stop",
};

/** A status on a customer page. Open states are drawn as a luggage tag (globals.css); finished ones are quiet text. */
export function StatusTag({ status, label, group, className }: {
  status: string;
  label: ReactNode;
  /** When the same word means something else on this page, such as a paid withdrawal. */
  group?: StatusGroup;
  className?: string;
}) {
  const key = status.trim().toLowerCase();
  const resolved = group ?? (Object.hasOwn(CUSTOMER_STATUS_GROUPS, key) ? CUSTOMER_STATUS_GROUPS[key] : "done");
  return (
    <span data-status-tag={resolved} className={cn("max-w-full", className)}>
      {(resolved === "done" || resolved === "stop") && <StatusIcon status={key} className="size-4 shrink-0" />}
      <span className="min-w-0 break-words">{label}</span>
    </span>
  );
}
