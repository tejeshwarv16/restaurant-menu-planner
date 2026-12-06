'use server';

import {API_URL, isId} from '@/lib/api';

export type PlaceOrderResult = {id: string} | {error: string};

/** Public endpoint (any POST can call it): only forwards; the API validates the order and sets prices. */
export async function placeOrder(qr: string, lines: {menu_item_id: number; quantity: number}[]): Promise<PlaceOrderResult> {
  if (!isId(qr) || !Array.isArray(lines)) return {error: 'This table link is not valid.'};
  try {
    const res = await fetch(`${API_URL}/tables/${qr}/orders`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({items: lines.map(l => ({menu_item_id: Number(l.menu_item_id), quantity: Number(l.quantity)}))}),
      signal: AbortSignal.timeout(10000),
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return {id: body.id};
    if (res.status === 422) return {error: `We couldn't place that order: ${body.error}.`};
    return {error: 'Something went wrong. Please try again or ask a member of staff.'};
  } catch {
    return {error: 'The restaurant is not reachable right now. Please try again.'};
  }
}
