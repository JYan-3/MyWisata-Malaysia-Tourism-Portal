import { z } from 'zod';
import { databaseUuidSchema } from '@/lib/validation/schemas';
import { createClient } from '@/lib/supabase/server';
import { mapOrder } from '@/backend/domains/commerce';
import { getMalaysiaTodayDate, malaysiaCalendarDateToIso, malaysiaDateStartIso } from '@/lib/datetime/malaysia';

const filters = z.object({
  page: z.coerce.number().int().min(1).max(1000000).default(1),
  query: z.string().trim().max(200).default(''),
  status: z.enum(['all','PAID','COMPLETED','CANCELLED','REFUNDED','PENDING_PAYMENT']).default('all'),
  type: z.enum(['all','booking','product','mixed']).default('all'),
  outletId: z.union([z.literal('all'),databaseUuidSchema]).default('all'),
  from: z.string().default(''), to: z.string().default(''),
}).strict();
const headers = { 'Cache-Control': 'private, no-store' };

type Db = Awaited<ReturnType<typeof createClient>>;
type OrderRow = Parameters<typeof mapOrder>[0];

/** The next paid booking or event pickup from today on that is not used yet. The list still loads without it. */
async function readUpNext(db: Db, userId: string) {
  const { data, error } = await db.from('order_items')
    .select('order_id,product_name,slot_starts_at,nights,quantity,outlets(name),orders!inner(user_id,status)')
    // RLS also shows a shop owner the orders of their customers, so the owner is part of the query.
    .eq('orders.user_id', userId).eq('orders.status', 'paid')
    .in('fulfil_status', ['pending', 'ready'])
    .gte('slot_starts_at', malaysiaDateStartIso(getMalaysiaTodayDate()))
    .order('slot_starts_at', { ascending: true }).order('id', { ascending: true }).limit(1).maybeSingle();
  if (error) console.error('[customer-orders] next booking unavailable', error.message);
  if (error || !data) return null;
  const outlet = data.outlets as unknown as { name: string } | null;
  return { orderId: data.order_id, name: data.product_name, startsAt: data.slot_starts_at, qty: data.quantity, outletName: outlet?.name ?? null };
}

/** list_my_orders does not return item states. Both reads order items by id, so they line up. */
async function addItemStates(db: Db, orders: OrderRow[]): Promise<OrderRow[]> {
  if (orders.length === 0) return orders;
  const { data, error } = await db.from('order_items').select('order_id,fulfil_status')
    .in('order_id', orders.map((order) => order.id)).order('id', { ascending: true });
  if (error) console.error('[customer-orders] item states unavailable', error.message);
  if (error || !data) return orders;
  const byOrder = new Map<string, string[]>();
  for (const row of data) byOrder.set(row.order_id, [...(byOrder.get(row.order_id) ?? []), row.fulfil_status]);
  return orders.map((order) => {
    const states = byOrder.get(order.id) ?? [];
    if (states.length !== order.order_items.length) return order;
    return { ...order, order_items: order.order_items.map((item, index) => ({ ...item, fulfil_status: states[index] })) };
  });
}

export async function GET(request: Request) {
  const db = await createClient();
  const { data: { user }, error: authError } = await db.auth.getUser();
  if (authError || !user) return Response.json({ error: 'authentication_required' }, { status: 401, headers });
  const parsed = filters.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return Response.json({ error: 'invalid_order_filters' }, { status: 400, headers });
  try {
    const input = parsed.data;
    const from = input.from ? malaysiaCalendarDateToIso(input.from, 'start') : null;
    const to = input.to ? malaysiaCalendarDateToIso(input.to, 'end') : null;
    if (from && to && from > to) return Response.json({ error: 'invalid_order_filters' }, { status: 400, headers });
    const [{ data, error }, upNext] = await Promise.all([
      db.rpc('list_my_orders', {
        p_page: input.page, p_query: input.query, p_status: input.status.toLowerCase(), p_kind: input.type,
        p_outlet_id: input.outletId === 'all' ? null : input.outletId, p_from: from, p_to: to,
      }),
      readUpNext(db, user.id),
    ]);
    if (error) return Response.json({ error: 'orders_unavailable' }, { status: 503, headers });
    const result = data as { orders: OrderRow[]; total: number; page: number; pageSize: number; stats: { total: number; paid: number; bookings: number }; outlets: { id: string; name: string }[] };
    return Response.json({ data: { ...result, orders: (await addItemStates(db, result.orders)).map(mapOrder), upNext } }, { headers });
  } catch {
    return Response.json({ error: 'orders_unavailable' }, { status: 503, headers });
  }
}
