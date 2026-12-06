//! Schema guards. Needs a running Postgres at DATABASE_URL; each test gets its own fresh database.
use sqlx::{PgPool, query, query_as, query_scalar};

#[sqlx::test]
async fn schema_guards_menu_and_orders(pool: PgPool) {
    let p = &pool;
    let restaurant = |slug: &'static str| {
        query_scalar::<_, i64>(
            "insert into restaurants (slug, name) values ($1, 'Cafe') returning id",
        )
        .bind(slug)
        .fetch_one(p)
    };
    let (r1, r2) = (
        restaurant("cafe-one").await.unwrap(),
        restaurant("cafe-two").await.unwrap(),
    );
    let category = |r: i64| {
        query_scalar::<_, i64>(
            "insert into menu_categories (restaurant_id, name) values ($1, 'Mains') returning id",
        )
        .bind(r)
        .fetch_one(p)
    };
    let (cat1, cat2) = (category(r1).await.unwrap(), category(r2).await.unwrap());
    let table = |r: i64| {
        query_scalar::<_, i64>(
            "insert into dining_tables (restaurant_id, label) values ($1, 'T1') returning id",
        )
        .bind(r)
        .fetch_one(p)
    };
    let (table1, table2) = (table(r1).await.unwrap(), table(r2).await.unwrap());
    let item = |r: i64, cat: i64, price: i32| {
        query_scalar::<_, i64>(
            "insert into menu_items (restaurant_id, category_id, name, price_cents) values ($1, $2, 'Pasta', $3) returning id",
        )
        .bind(r)
        .bind(cat)
        .bind(price)
        .fetch_one(p)
    };
    let pasta = item(r1, cat1, 1250).await.unwrap();
    let order = |r: i64, t: i64, status: &'static str| {
        query_scalar::<_, i64>(
            "insert into orders (restaurant_id, table_id, status) values ($1, $2, $3) returning id",
        )
        .bind(r)
        .bind(t)
        .bind(status)
        .fetch_one(p)
    };

    assert!(
        item(r1, cat2, 100).await.is_err(),
        "item in another restaurant's category"
    );
    assert!(item(r1, cat1, -1).await.is_err(), "negative price");
    assert!(
        order(r1, table2, "placed").await.is_err(),
        "order on another restaurant's table"
    );
    assert!(order(r1, table1, "lost").await.is_err(), "unknown status");
    assert!(
        restaurant("Bad Slug").await.is_err(),
        "slug must be lowercase-kebab"
    );
    assert!(
        query("insert into restaurants (slug, name, currency) values ('x', 'X', 'usd')")
            .execute(p)
            .await
            .is_err(),
        "currency must be ISO 4217 uppercase"
    );

    let o = order(r1, table1, "placed").await.unwrap();
    let line = |qty: i32| {
        query(
            "insert into order_items (order_id, menu_item_id, item_name, unit_price_cents, quantity, note)
             values ($1, $2, 'Pasta', 1250, $3, 'no onions')",
        )
        .bind(o)
        .bind(pasta)
        .bind(qty)
        .execute(p)
    };
    assert!(line(0).await.is_err(), "zero quantity");
    line(2).await.unwrap();

    // deleting the menu item or the table keeps the order history intact
    query("delete from menu_items where id = $1")
        .bind(pasta)
        .execute(p)
        .await
        .unwrap();
    query("delete from dining_tables where id = $1")
        .bind(table1)
        .execute(p)
        .await
        .unwrap();
    let got: (String, i64, Option<i64>) = query_as(
        "select oi.item_name, sum(oi.unit_price_cents * oi.quantity)::bigint, o.table_id
         from orders o join order_items oi on oi.order_id = o.id where o.id = $1 group by 1, 3",
    )
    .bind(o)
    .fetch_one(p)
    .await
    .unwrap();
    assert_eq!(got, ("Pasta".to_string(), 2500, None));
}
