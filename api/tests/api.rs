//! Endpoint tests against the demo seed. Needs a running Postgres at DATABASE_URL.
use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use http_body_util::BodyExt;
use serde_json::{Value, json};
use sqlx::{PgPool, query_scalar};
use tower::ServiceExt;

const QR: &str = "11111111-1111-4111-8111-111111111111";

const SECRET: &str = "test-secret";

async fn call(pool: &PgPool, method: &str, uri: &str, body: Option<Value>) -> (StatusCode, Value) {
    call_as(pool, method, uri, body, "").await
}

async fn call_as(
    pool: &PgPool,
    method: &str,
    uri: &str,
    body: Option<Value>,
    token: &str,
) -> (StatusCode, Value) {
    let req = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json")
        .header("authorization", format!("Bearer {token}"))
        .body(body.map_or(Body::empty(), |b| Body::from(b.to_string())))
        .unwrap();
    let res = menu_api::app(pool.clone(), Some(SECRET.into()))
        .oneshot(req)
        .await
        .unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (
        status,
        serde_json::from_slice(&bytes).unwrap_or(Value::Null),
    )
}

async fn item_id(pool: &PgPool, name: &'static str) -> i64 {
    query_scalar("select id from menu_items where name = $1")
        .bind(name)
        .fetch_one(pool)
        .await
        .unwrap()
}

#[sqlx::test(fixtures(path = "../seed", scripts("demo")))]
async fn menu_shows_available_items_for_a_table(pool: PgPool) {
    let (status, menu) = call(&pool, "GET", &format!("/tables/{QR}/menu"), None).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(menu["restaurant"], "Demo Bistro");
    assert_eq!(menu["table"], "Table 1");
    let names: Vec<&str> = menu["categories"]
        .as_array()
        .unwrap()
        .iter()
        .flat_map(|c| c["items"].as_array().unwrap())
        .map(|i| i["name"].as_str().unwrap())
        .collect();
    assert!(names.contains(&"Margherita pizza"));
    assert!(
        !names.contains(&"Seasonal special"),
        "unavailable items are hidden"
    );

    let unknown = "/tables/00000000-0000-4000-8000-000000000000/menu";
    assert_eq!(
        call(&pool, "GET", unknown, None).await.0,
        StatusCode::NOT_FOUND
    );
    let mangled = call(&pool, "GET", "/tables/not-a-uuid/menu", None).await;
    assert_eq!(
        mangled,
        (StatusCode::NOT_FOUND, json!({"error": "not found"}))
    );
}

#[sqlx::test(fixtures(path = "../seed", scripts("demo")))]
async fn orders_use_database_prices_and_reject_bad_lines(pool: PgPool) {
    let pizza = item_id(&pool, "Margherita pizza").await;
    let lemonade = item_id(&pool, "Lemonade").await;
    let special = item_id(&pool, "Seasonal special").await;
    let elsewhere: i64 = query_scalar(
        "with r as (insert into restaurants (slug, name) values ('other', 'Other') returning id),
         c as (insert into menu_categories (restaurant_id, name) select id, 'Mains' from r returning id, restaurant_id)
         insert into menu_items (restaurant_id, category_id, name, price_cents)
         select restaurant_id, id, 'Other dish', 100 from c returning id",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let uri = format!("/tables/{QR}/orders");

    let (status, order) = call(
        &pool,
        "POST",
        &uri,
        Some(json!({"items": [
            {"menu_item_id": pizza, "quantity": 2, "note": " extra basil ", "price_cents": 1},
            {"menu_item_id": lemonade, "quantity": 1}
        ]})),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED, "{order}");
    assert_eq!(
        order["total_cents"],
        2 * 32000 + 9000,
        "client-sent prices are ignored"
    );
    assert_eq!(order["status"], "placed");
    assert_eq!(order["items"][0]["note"], "extra basil");

    let (status, fetched) = call(
        &pool,
        "GET",
        &format!("/orders/{}", order["id"].as_str().unwrap()),
        None,
    )
    .await;
    assert_eq!((status, &fetched), (StatusCode::OK, &order));

    let line =
        |id: i64, quantity: i64| json!({"items": [{"menu_item_id": id, "quantity": quantity}]});
    for bad in [
        json!({"items": []}),
        line(pizza, 0),
        line(pizza, 100),
        line(special, 1),
        line(elsewhere, 1),
        line(999_999, 1),
        json!({"items": [{"menu_item_id": pizza, "quantity": 1, "note": "x".repeat(201)}]}),
    ] {
        let (status, body) = call(&pool, "POST", &uri, Some(bad.clone())).await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "{bad} -> {body}");
    }
    let orders: i64 = query_scalar("select count(*) from orders")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert_eq!(orders, 1, "rejected requests leave no orders behind");
}

#[sqlx::test(fixtures(path = "../seed", scripts("demo")))]
async fn upi_payment_marks_order_paid_once(pool: PgPool) {
    let pizza = item_id(&pool, "Margherita pizza").await;
    let (_, order) = call(
        &pool,
        "POST",
        &format!("/tables/{QR}/orders"),
        Some(json!({"items": [{"menu_item_id": pizza, "quantity": 1}]})),
    )
    .await;
    assert_eq!(
        order["upi"],
        json!({"id": "demobistro@upi", "payee": "Demo Bistro"})
    );
    let uri = format!("/orders/{}/payments", order["id"].as_str().unwrap());
    let pay = |amount: i64, reference: &str| {
        Some(json!({"amount_cents": amount, "reference": reference}))
    };

    let unauthorized = call_as(&pool, "POST", &uri, pay(32000, "UTR1"), "wrong").await;
    assert_eq!(unauthorized.0, StatusCode::UNAUTHORIZED);
    let short = call_as(&pool, "POST", &uri, pay(31999, "UTR1"), SECRET).await;
    assert_eq!(short.0, StatusCode::UNPROCESSABLE_ENTITY, "{}", short.1);

    let (status, paid) = call_as(&pool, "POST", &uri, pay(32000, "UTR1"), SECRET).await;
    assert_eq!(status, StatusCode::OK, "{paid}");
    assert_eq!(paid["status"], "paid");
    assert_eq!(paid["upi"], Value::Null, "a paid order offers no pay link");
    let again = call_as(&pool, "POST", &uri, pay(32000, "UTR1"), SECRET).await;
    assert_eq!(again.0, StatusCode::OK, "a repeated alert is harmless");
    let other = call_as(&pool, "POST", &uri, pay(32000, "UTR2"), SECRET).await;
    assert_eq!(other.0, StatusCode::UNPROCESSABLE_ENTITY);

    let (_, second) = call(
        &pool,
        "POST",
        &format!("/tables/{QR}/orders"),
        Some(json!({"items": [{"menu_item_id": pizza, "quantity": 1}]})),
    )
    .await;
    let reused = call_as(
        &pool,
        "POST",
        &format!("/orders/{}/payments", second["id"].as_str().unwrap()),
        pay(32000, "UTR1"),
        SECRET,
    )
    .await;
    assert_eq!(
        reused.0,
        StatusCode::UNPROCESSABLE_ENTITY,
        "one transfer can't pay two orders"
    );
}
