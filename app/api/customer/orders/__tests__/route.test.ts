import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ getUser: vi.fn(), rpc: vi.fn(), upNext: vi.fn(), states: vi.fn(), filters: [] as unknown[][] }));
// The up-next read ends in maybeSingle(); the item-state read is awaited directly.
function itemsQuery() {
  const query: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'gte', 'order', 'limit']) query[method] = (...args: unknown[]) => { mocks.filters.push([method, ...args]); return query; };
  query.maybeSingle = () => mocks.upNext();
  query.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(mocks.states()).then(resolve, reject);
  return query;
}
vi.mock('@/lib/supabase/server', () => ({ createClient: async () => ({ auth: { getUser: mocks.getUser }, rpc: mocks.rpc, from: itemsQuery }) }));
vi.mock('@/backend/domains/commerce', () => ({ mapOrder: (row: unknown) => row }));
import { GET } from '../route';
beforeEach(() => {
  mocks.getUser.mockResolvedValue({ data: { user: { id: 'owner' } }, error: null });
  mocks.rpc.mockResolvedValue({ data: { orders: [], total: 0, page: 1, pageSize: 10, stats: { total: 0, paid: 0, bookings: 0 }, outlets: [] }, error: null });
  mocks.rpc.mockClear();
  mocks.upNext.mockResolvedValue({ data: null, error: null });
  mocks.states.mockReturnValue({ data: [], error: null });
  mocks.filters.length = 0;
});
describe('owned order pages', () => {
  it('authenticates and rejects attempts to choose another owner', async () => {
    expect((await GET(new Request('https://example.test/api/customer/orders?userId=other'))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();
    mocks.getUser.mockResolvedValueOnce({ data: { user: null }, error: null });
    expect((await GET(new Request('https://example.test/api/customer/orders'))).status).toBe(401);
  });
  it('passes MYT date boundaries and database filters, without an owner parameter', async () => {
    const response = await GET(new Request('https://example.test/api/customer/orders?page=2&status=PAID&type=mixed&from=2026-10-01&to=2026-10-02'));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(mocks.rpc).toHaveBeenCalledWith('list_my_orders', {
      p_page: 2, p_query: '', p_status: 'paid', p_kind: 'mixed', p_outlet_id: null,
      p_from: '2026-09-30T16:00:00.000Z', p_to: '2026-10-02T15:59:59.999Z',
    });
  });
  it('keeps database and thrown diagnostic details out of responses', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'private relation / secret', code: 'XX000' } });
    const response = await GET(new Request('https://example.test/api/customer/orders'));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('private relation');
    mocks.rpc.mockRejectedValueOnce(new Error('internal path'));
    expect((await GET(new Request('https://example.test/api/customer/orders'))).status).toBe(503);
  });

  const page = (items: object[]) => ({ data: { orders: [{ id: 'o-1', order_items: items }], total: 1, page: 1, pageSize: 10, stats: {}, outlets: [] }, error: null });
  const read = async () => (await (await GET(new Request('https://example.test/api/customer/orders'))).json()).data;

  it('adds the state of every item and the next booking of the signed-in owner', async () => {
    mocks.rpc.mockResolvedValueOnce(page([{ product_name: 'A' }, { product_name: 'B' }]));
    mocks.states.mockReturnValue({ data: [{ order_id: 'o-1', fulfil_status: 'fulfilled' }, { order_id: 'o-1', fulfil_status: 'pending' }], error: null });
    mocks.upNext.mockResolvedValue({ data: { order_id: 'o-9', product_name: 'Funicular', slot_starts_at: '2027-01-06T02:00:00Z', quantity: 2, outlets: { name: 'Penang Hill' } }, error: null });
    const data = await read();
    expect(data.orders[0].order_items.map((item: { fulfil_status: string }) => item.fulfil_status)).toEqual(['fulfilled', 'pending']);
    expect(data.upNext).toEqual({ orderId: 'o-9', name: 'Funicular', startsAt: '2027-01-06T02:00:00Z', qty: 2, outletName: 'Penang Hill' });
    expect(mocks.filters).toContainEqual(['eq', 'orders.user_id', 'owner']);
    expect(mocks.filters).toContainEqual(['limit', 1]);
  });
  it('still lists the orders when the extra reads fail or do not line up', async () => {
    mocks.rpc.mockResolvedValue(page([{ product_name: 'A' }]));
    mocks.upNext.mockResolvedValue({ data: null, error: { message: 'secret' } });
    mocks.states.mockReturnValue({ data: null, error: { message: 'secret' } });
    expect(await read()).toMatchObject({ upNext: null, orders: [{ order_items: [{ product_name: 'A' }] }] });
    mocks.states.mockReturnValue({ data: [{ order_id: 'o-1', fulfil_status: 'pending' }, { order_id: 'o-1', fulfil_status: 'pending' }], error: null });
    expect((await read()).orders[0].order_items[0].fulfil_status).toBeUndefined();
  });
});
