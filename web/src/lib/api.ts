import 'server-only';

// Server-side only: the browser never talks to the Rust API directly.
export const API_URL = process.env.API_URL ?? 'http://127.0.0.1:8080';

// QR tokens and order ids are UUIDs; checking the shape keeps "../" and friends out of API paths.
export const isId = (s: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export type MenuItem = {id: number; name: string; description: string; price_cents: number};
export type Menu = {
  restaurant: string;
  currency: string;
  table: string;
  categories: {id: number; name: string; items: MenuItem[]}[];
};
export type Order = {
  id: string;
  status: 'placed' | 'paid' | 'cancelled';
  table: string | null;
  currency: string;
  created_at: string;
  items: {name: string; quantity: number; unit_price_cents: number; note: string}[];
  total_cents: number;
  /** Set while the order can still be paid by UPI. */
  upi: {id: string; payee: string} | null;
};

/** GET from the API; null on 404. */
export async function apiGet<T>(path: string): Promise<T | null> {
  const res = await fetch(`${API_URL}${path}`, {signal: AbortSignal.timeout(5000)});
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`API ${path} failed: ${res.status}`);
  return res.json() as Promise<T>;
}
