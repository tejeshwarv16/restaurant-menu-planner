// ponytail: fixed 'en' locale so server and browser render the same text; use the restaurant's locale once it is stored.
export const money = (cents: number, currency: string) =>
  new Intl.NumberFormat('en', {style: 'currency', currency}).format(cents / 100);
