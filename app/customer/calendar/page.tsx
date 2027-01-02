import { redirect } from "next/navigation";
import { ordersHref } from "@/lib/customer/activity-navigation";

// The calendar is a view of My Orders now; old links and bookmarks keep working.
export default function CustomerCalendarPage() {
  redirect(ordersHref("calendar"));
}
