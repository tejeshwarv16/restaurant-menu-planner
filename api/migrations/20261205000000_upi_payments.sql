-- UPI payments: a restaurant with a UPI ID (and INR prices) lets guests pay from their UPI app.
-- A payment is confirmed by staff or a bank-alert forwarder through POST /orders/{id}/payments.

alter table restaurants
  add column upi_id text check (upi_id ~ '^[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9]{1,63}$');

-- The bank's reference (UTR) for the payment; unique so one transfer can't pay two orders.
alter table orders
  add column payment_ref text unique check (payment_ref <> ''),
  add constraint orders_paid_has_ref check (status <> 'paid' or payment_ref is not null);
