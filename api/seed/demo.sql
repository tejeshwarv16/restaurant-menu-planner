-- Demo restaurant for local development and tests. Re-running resets it (its orders included).
-- Apply: docker compose exec -T db psql -U postgres -1 -v ON_ERROR_STOP=1 < api/seed/demo.sql
-- Table 1's menu: GET /tables/11111111-1111-4111-8111-111111111111/menu

delete from restaurants where slug = 'demo-bistro';

with r as (
  insert into restaurants (slug, name, currency, upi_id) values ('demo-bistro', 'Demo Bistro', 'INR', 'demobistro@upi') returning id
),
t as (
  insert into dining_tables (restaurant_id, label, qr_token)
  select id, 'Table 1', '11111111-1111-4111-8111-111111111111' from r
),
c as (
  insert into menu_categories (restaurant_id, name, position)
  select r.id, v.name, v.pos from r, (values ('Starters', 1), ('Mains', 2), ('Drinks', 3)) v (name, pos)
  returning id, name, restaurant_id
)
insert into menu_items (restaurant_id, category_id, name, description, price_cents, is_available, position)
select c.restaurant_id, c.id, v.name, v.description, v.price_cents, v.is_available, v.pos
from c
join (values
  ('Starters', 'Tomato soup', 'Roasted tomatoes and basil. Vegan.', 18000, true, 1),
  ('Starters', 'Garlic bread', 'Sourdough with garlic butter. Vegetarian.', 14000, true, 2),
  ('Mains', 'Margherita pizza', 'Tomato, mozzarella, basil. Vegetarian.', 32000, true, 1),
  ('Mains', 'Chicken curry', 'Mild coconut curry with rice. Contains dairy.', 36000, true, 2),
  ('Mains', 'Seasonal special', 'Ask your waiter.', 42000, false, 3),
  ('Drinks', 'Lemonade', 'Fresh and lightly sweet.', 9000, true, 1),
  ('Drinks', 'Espresso', 'Double shot.', 12000, true, 2)
) v (category, name, description, price_cents, is_available, pos) on v.category = c.name;
