export type ActivityTab = 'itinerary' | 'orders';
export type OrdersView = 'list' | 'calendar';

export function parseActivityTab(value: string | null | undefined): ActivityTab {
  return value === 'orders' ? 'orders' : 'itinerary';
}

export function parseOrdersView(value: string | null | undefined): OrdersView {
  return value === 'calendar' ? 'calendar' : 'list';
}

export function isActivityHistory(value: string | null | undefined): boolean {
  return value === 'true';
}

export function ordersHref(view: OrdersView, history = false): string {
  if (view === 'list') return '/customer/orders';
  return `/customer/orders?view=calendar${history ? '&history=true' : ''}`;
}
