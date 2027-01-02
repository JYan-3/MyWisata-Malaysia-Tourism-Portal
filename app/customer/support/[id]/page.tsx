"use client";

import { useParams } from "next/navigation";
import { SupportTicketPanel } from "@/components/customer/support-ticket-panel";

export default function CustomerTicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  return <SupportTicketPanel key={id} ticketId={id} />;
}
