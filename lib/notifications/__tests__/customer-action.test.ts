import { describe, expect, it } from "vitest";
import { customerNotificationAction } from "@/lib/notifications/customer-action";

describe("customer notification button", () => {
  it.each([
    [{ type: "chat_message", link: "/customer?chat=t1" }, "reply"],
    [{ type: "ticket_reply", link: "/customer/support/t1" }, "reply"],
    [{ type: "kyc_rejected", link: "/customer/kyc" }, "continue"],
    [{ type: "x", link: "/customer/profile?next=%2Fcustomer" }, "continue"],
    [{ type: "order_paid", link: "/customer/orders/o1" }, "view"],
    [{ type: "x", link: "/customer/profiles" }, "view"],
    [{ type: "password_changed", link: null }, null],
  ])("names %o", (item, action) => {
    expect(customerNotificationAction(item)).toBe(action);
  });
});
