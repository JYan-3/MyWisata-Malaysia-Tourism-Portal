import { describe, expect, it } from 'vitest';
import { isActivityHistory, ordersHref, parseActivityTab, parseOrdersView } from '@/lib/customer/activity-navigation';

describe('customer orders and calendar navigation', () => {
  it('reads old My Activity links', () => {
    expect(parseActivityTab(null)).toBe('itinerary');
    expect(parseActivityTab('unknown')).toBe('itinerary');
    expect(parseActivityTab('orders')).toBe('orders');
    expect(isActivityHistory('true')).toBe(true);
    expect(isActivityHistory(null)).toBe(false);
  });

  it('opens the list unless the calendar is asked for', () => {
    expect(parseOrdersView(null)).toBe('list');
    expect(parseOrdersView('board')).toBe('list');
    expect(parseOrdersView('calendar')).toBe('calendar');
  });

  it('builds stable links for each view', () => {
    expect(ordersHref('list')).toBe('/customer/orders');
    expect(ordersHref('calendar')).toBe('/customer/orders?view=calendar');
    expect(ordersHref('calendar', true)).toBe('/customer/orders?view=calendar&history=true');
  });
});
