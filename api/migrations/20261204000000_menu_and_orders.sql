-- Menu and ordering. Money is integer minor units (cents) in the restaurant's currency.
-- Guest-facing identifiers (QR codes, order links) are random UUIDs so they can't be guessed;
-- internal keys are bigint identities.

create table restaurants (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (name <> ''),
  currency text not null default 'USD' check (currency ~ '^[A-Z]{3}$'),
  created_at timestamptz not null default now()
);

-- A physical table; its QR code encodes qr_token.
create table dining_tables (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references restaurants (id) on delete cascade,
  label text not null check (label <> ''),
  qr_token uuid not null unique default gen_random_uuid(),
  unique (restaurant_id, label),
  unique (restaurant_id, id) -- target for same-restaurant foreign keys
);

create table menu_categories (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references restaurants (id) on delete cascade,
  name text not null check (name <> ''),
  position integer not null default 0,
  unique (restaurant_id, id)
);

create table menu_items (
  id bigint generated always as identity primary key,
  restaurant_id bigint not null references restaurants (id) on delete cascade,
  category_id bigint not null,
  name text not null check (name <> ''),
  description text not null default '',
  price_cents integer not null check (price_cents >= 0),
  is_available boolean not null default true,
  position integer not null default 0,
  -- an item can only sit in a category of its own restaurant
  foreign key (restaurant_id, category_id) references menu_categories (restaurant_id, id) on delete cascade
);
create index menu_items_restaurant_category_idx on menu_items (restaurant_id, category_id);

create table orders (
  id bigint generated always as identity primary key,
  public_id uuid not null unique default gen_random_uuid(),
  restaurant_id bigint not null references restaurants (id) on delete cascade,
  table_id bigint,
  status text not null default 'placed' check (status in ('placed', 'paid', 'cancelled')),
  created_at timestamptz not null default now(),
  -- the table must belong to the same restaurant; removing a table keeps its order history
  foreign key (restaurant_id, table_id) references dining_tables (restaurant_id, id) on delete set null (table_id)
);
create index orders_restaurant_created_idx on orders (restaurant_id, created_at desc);
create index orders_table_id_idx on orders (table_id);

-- Name and price are copied at order time, so editing or deleting a menu item never rewrites past orders.
create table order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references orders (id) on delete cascade,
  menu_item_id bigint references menu_items (id) on delete set null,
  item_name text not null,
  unit_price_cents integer not null check (unit_price_cents >= 0),
  quantity integer not null check (quantity between 1 and 99),
  note text not null default '' -- e.g. "no onions"
);
create index order_items_order_id_idx on order_items (order_id);
create index order_items_menu_item_id_idx on order_items (menu_item_id);
