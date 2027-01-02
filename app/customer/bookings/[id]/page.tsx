import Link from "next/link";
import { redirect } from "next/navigation";
import { CustomerPageShell } from "@/components/customer/customer-page-shell";
import { EmptyState } from "@/components/shared/empty-state";
import { Button } from "@/components/ui/button";
import { guestLoginHref } from "@/lib/auth/guest-mode";
import { ordersHref } from "@/lib/customer/activity-navigation";
import { getServerTranslation } from "@/lib/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { databaseUuidSchema } from "@/lib/validation/schemas";

// A booking is part of an order, so its page is the order's page. The address stays: it is also the text inside ticket QR codes.
export default async function CustomerBookingPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) redirect(guestLoginHref(`/customer/bookings/${encodeURIComponent(id)}`));

  if (databaseUuidSchema.safeParse(id).success) {
    const { data, error } = await db.from("bookings").select("order_items!inner(order_id)")
      .eq("id", id).eq("customer_id", user.id).maybeSingle();
    if (error) throw new Error("booking_lookup_failed");
    const orderId = (data?.order_items as unknown as { order_id: string } | undefined)?.order_id;
    if (orderId) redirect(`/customer/orders/${orderId}`);
  }

  const { t } = await getServerTranslation("customer");
  return (
    <CustomerPageShell className="py-16 sm:py-16">
      <EmptyState title={t("ui.states.noBooking")} action={<Button asChild variant="outline"><Link href={ordersHref("list")}>{t("accountItems.orders.label")}</Link></Button>} />
    </CustomerPageShell>
  );
}
