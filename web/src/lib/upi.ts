/** A standard UPI payment link (NPCI deep-link spec); opens the guest's UPI app with everything filled in. */
export function upiLink(upi: {id: string; payee: string}, cents: number, orderId: string) {
  const q = {pa: upi.id, pn: upi.payee, am: (cents / 100).toFixed(2), cu: 'INR', tn: `Order ${orderId}`};
  // encodeURIComponent, not URLSearchParams: some UPI apps show "+" literally instead of a space
  return `upi://pay?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&')}`;
}
