// Cart = menu item id -> quantity. Kept import-free so `node --test` can run its test directly.
export type Cart = Record<number, number>;

export const MAX_QTY = 99;

const isQty = (q: unknown, min: number): q is number => Number.isInteger(q) && (q as number) >= min && (q as number) <= MAX_QTY;

/** A cart sent by the browser: keep only real, available items with sane quantities. */
export function cleanCart(input: unknown, available: Set<number>): Cart {
  const cart: Cart = {};
  if (input && typeof input === 'object') {
    for (const [id, qty] of Object.entries(input)) {
      if (available.has(Number(id)) && isQty(qty, 1)) cart[Number(id)] = qty;
    }
  }
  return cart;
}

/**
 * Applies the waiter model's `update_cart` input. The input is untrusted model output:
 * every change must name an available item and a whole quantity 0..99 (0 removes),
 * otherwise nothing is applied and the error goes back to the model to correct.
 */
export function applyCartChanges(cart: Cart, input: unknown, available: Set<number>): {cart: Cart} | {error: string} {
  const changes = (input as {changes?: unknown})?.changes;
  if (!Array.isArray(changes) || changes.length === 0) return {error: 'changes must be a non-empty list'};
  const next: Cart = {...cart};
  for (const c of changes) {
    const id = (c as {menu_item_id?: unknown})?.menu_item_id;
    const qty = (c as {quantity?: unknown})?.quantity;
    if (typeof id !== 'number' || !available.has(id)) return {error: `menu item ${String(id)} is not on the menu or not available`};
    if (!isQty(qty, 0)) return {error: `quantity for item ${id} must be a whole number from 0 to ${MAX_QTY}`};
    if (qty === 0) delete next[id];
    else next[id] = qty;
  }
  return {cart: next};
}
