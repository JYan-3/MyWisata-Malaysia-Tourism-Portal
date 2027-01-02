import { redirect } from "next/navigation";
import { isActivityHistory, ordersHref, parseActivityTab } from "@/lib/customer/activity-navigation";

// My Activity became the calendar view of My Orders; old links and bookmarks keep working.
export default async function CustomerActivityPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[]; history?: string | string[] }> }) {
  const { tab, history } = await searchParams;
  const isOrders = typeof tab === "string" && parseActivityTab(tab) === "orders";
  redirect(isOrders ? ordersHref("list") : ordersHref("calendar", typeof history === "string" && isActivityHistory(history)));
}
