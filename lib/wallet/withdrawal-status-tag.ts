import type { StatusGroup } from "@/components/customer/status-tag";

/** What a customer reads for each withdrawal status, in Activity and on the receipt. */
export const WITHDRAWAL_STATUS: Record<string, { key: string; group: StatusGroup }> = {
  pending: { key: "review", group: "wait" },
  pending_second_approval: { key: "review", group: "wait" },
  overdue: { key: "review", group: "wait" },
  hold: { key: "hold", group: "wait" },
  approved: { key: "processing", group: "wait" },
  processing: { key: "processing", group: "wait" },
  paid: { key: "paid", group: "done" },
  completed: { key: "paid", group: "done" },
  rejected: { key: "rejected", group: "stop" },
  failed: { key: "failed", group: "stop" },
};
