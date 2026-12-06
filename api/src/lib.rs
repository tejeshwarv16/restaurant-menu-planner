use axum::{
    Json, Router,
    extract::{FromRef, Path, State},
    http::{HeaderMap, StatusCode, header},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use serde::Deserialize;
use serde_json::{Value, json};
use sqlx::{PgPool, query, query_as, query_scalar, types::Json as DbJson};
use std::sync::Arc;
use tower_http::trace::TraceLayer;
use uuid::Uuid;

#[derive(Clone)]
struct AppState {
    pool: PgPool,
    /// Bearer token for confirming payments; `None` turns confirmation off.
    payment_secret: Option<Arc<str>>,
}

impl FromRef<AppState> for PgPool {
    fn from_ref(state: &AppState) -> PgPool {
        state.pool.clone()
    }
}

/// `payment_secret` is the bearer token that staff or a bank-alert forwarder use to confirm UPI payments.
pub fn app(pool: PgPool, payment_secret: Option<String>) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/tables/{qr_token}/menu", get(menu))
        .route("/tables/{qr_token}/orders", post(place_order))
        .route("/orders/{public_id}", get(order))
        .route("/orders/{public_id}/payments", post(confirm_payment))
        .layer(TraceLayer::new_for_http())
        .with_state(AppState {
            pool,
            payment_secret: payment_secret.filter(|s| !s.is_empty()).map(Arc::from),
        })
}

/// Errors become `{"error": "..."}` with a fitting status; database details stay in the logs.
pub enum ApiError {
    NotFound,
    Invalid(&'static str),
    Unauthorized,
    Db(sqlx::Error),
}

impl From<sqlx::Error> for ApiError {
    fn from(err: sqlx::Error) -> Self {
        ApiError::Db(err)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let (status, msg) = match self {
            ApiError::NotFound => (StatusCode::NOT_FOUND, "not found"),
            ApiError::Invalid(msg) => (StatusCode::UNPROCESSABLE_ENTITY, msg),
            ApiError::Unauthorized => (StatusCode::UNAUTHORIZED, "unauthorized"),
            ApiError::Db(err) => {
                tracing::error!(%err, "database error");
                (StatusCode::INTERNAL_SERVER_ERROR, "internal error")
            }
        };
        (status, Json(json!({ "error": msg }))).into_response()
    }
}

type ApiResult<T> = Result<T, ApiError>;

/// A mangled QR code or order link is simply not found.
fn parse_id(s: &str) -> ApiResult<Uuid> {
    Uuid::parse_str(s).map_err(|_| ApiError::NotFound)
}

async fn health(State(pool): State<PgPool>) -> (StatusCode, Json<Value>) {
    match query("select 1").execute(&pool).await {
        Ok(_) => (StatusCode::OK, Json(json!({"db": "ok"}))),
        Err(err) => {
            tracing::error!(%err, "database check failed");
            (StatusCode::SERVICE_UNAVAILABLE, Json(json!({"db": "down"})))
        }
    }
}

/// The menu a guest sees after scanning a table's QR code: available items only.
async fn menu(State(pool): State<PgPool>, Path(qr_token): Path<String>) -> ApiResult<Json<Value>> {
    let qr_token = parse_id(&qr_token)?;
    let menu: Option<DbJson<Value>> = query_scalar(
        "select json_build_object(
           'restaurant', r.name, 'currency', r.currency, 'table', t.label,
           'categories', coalesce((
             select json_agg(json_build_object('id', c.id, 'name', c.name, 'items', (
               select json_agg(json_build_object(
                 'id', i.id, 'name', i.name, 'description', i.description, 'price_cents', i.price_cents
               ) order by i.position, i.id)
               from menu_items i where i.category_id = c.id and i.is_available
             )) order by c.position, c.id)
             from menu_categories c
             where c.restaurant_id = r.id
               and exists (select 1 from menu_items i where i.category_id = c.id and i.is_available)
           ), '[]'))
         from dining_tables t join restaurants r on r.id = t.restaurant_id
         where t.qr_token = $1",
    )
    .bind(qr_token)
    .fetch_optional(&pool)
    .await?;
    menu.map(|m| Json(m.0)).ok_or(ApiError::NotFound)
}

#[derive(Deserialize)]
struct NewOrder {
    items: Vec<NewLine>,
}

#[derive(Deserialize)]
struct NewLine {
    menu_item_id: i64,
    quantity: i32,
    #[serde(default)]
    note: String,
}

/// Places an order for the scanned table. Names and prices come from the database, never the client.
async fn place_order(
    State(st): State<AppState>,
    Path(qr_token): Path<String>,
    Json(order): Json<NewOrder>,
) -> ApiResult<(StatusCode, Json<Value>)> {
    let qr_token = parse_id(&qr_token)?;
    if order.items.is_empty() || order.items.len() > 50 {
        return Err(ApiError::Invalid("an order needs 1 to 50 lines"));
    }
    if order.items.iter().any(|l| !(1..=99).contains(&l.quantity)) {
        return Err(ApiError::Invalid("quantity must be 1 to 99"));
    }
    if order.items.iter().any(|l| l.note.chars().count() > 200) {
        return Err(ApiError::Invalid("note is too long (max 200 characters)"));
    }

    let mut tx = st.pool.begin().await?;
    let (table_id, restaurant_id): (i64, i64) =
        query_as("select id, restaurant_id from dining_tables where qr_token = $1")
            .bind(qr_token)
            .fetch_optional(&mut *tx)
            .await?
            .ok_or(ApiError::NotFound)?;
    let (order_id, public_id): (i64, Uuid) = query_as(
        "insert into orders (restaurant_id, table_id) values ($1, $2) returning id, public_id",
    )
    .bind(restaurant_id)
    .bind(table_id)
    .fetch_one(&mut *tx)
    .await?;

    let ids: Vec<i64> = order.items.iter().map(|l| l.menu_item_id).collect();
    let quantities: Vec<i32> = order.items.iter().map(|l| l.quantity).collect();
    let notes: Vec<&str> = order.items.iter().map(|l| l.note.trim()).collect();
    let inserted = query(
        "insert into order_items (order_id, menu_item_id, item_name, unit_price_cents, quantity, note)
         select $1, m.id, m.name, m.price_cents, l.quantity, l.note
         from unnest($2::bigint[], $3::int[], $4::text[]) with ordinality as l (item_id, quantity, note, n)
         join menu_items m on m.id = l.item_id and m.restaurant_id = $5 and m.is_available
         order by l.n",
    )
    .bind(order_id)
    .bind(&ids)
    .bind(&quantities)
    .bind(&notes)
    .bind(restaurant_id)
    .execute(&mut *tx)
    .await?
    .rows_affected();
    if inserted != ids.len() as u64 {
        return Err(ApiError::Invalid("some items are unknown or unavailable")); // tx rolls back on drop
    }
    tx.commit().await?;

    let placed = order_json(&st.pool, public_id)
        .await?
        .ok_or(ApiError::NotFound)?;
    Ok((StatusCode::CREATED, Json(placed)))
}

async fn order(
    State(st): State<AppState>,
    Path(public_id): Path<String>,
) -> ApiResult<Json<Value>> {
    order_json(&st.pool, parse_id(&public_id)?)
        .await?
        .map(Json)
        .ok_or(ApiError::NotFound)
}

/// An order with its lines and total. `upi` is set while the guest can still pay it by UPI.
async fn order_json(pool: &PgPool, public_id: Uuid) -> Result<Option<Value>, sqlx::Error> {
    let order: Option<DbJson<Value>> = query_scalar(
        "select json_build_object(
           'id', o.public_id, 'status', o.status, 'table', t.label, 'currency', r.currency,
           'created_at', o.created_at,
           'upi', case when o.status = 'placed' and r.currency = 'INR' and r.upi_id is not null
                  then json_build_object('id', r.upi_id, 'payee', r.name) end,
           'items', json_agg(json_build_object(
             'name', oi.item_name, 'quantity', oi.quantity,
             'unit_price_cents', oi.unit_price_cents, 'note', oi.note
           ) order by oi.id),
           'total_cents', sum(oi.unit_price_cents * oi.quantity))
         from orders o
         join restaurants r on r.id = o.restaurant_id
         join order_items oi on oi.order_id = o.id
         left join dining_tables t on t.id = o.table_id
         where o.public_id = $1
         group by o.id, r.id, t.id",
    )
    .bind(public_id)
    .fetch_optional(pool)
    .await?;
    Ok(order.map(|o| o.0))
}

#[derive(Deserialize)]
struct Payment {
    amount_cents: i64,
    /// The bank's transaction reference (UTR) from the payment alert.
    reference: String,
}

/// Marks an order paid once its UPI payment has arrived. UPI has no callback for a personal or
/// small-merchant UPI ID, so staff or a bank-alert forwarder (SMS or app notification) call this
/// with the shared secret. The amount must match the order total exactly.
async fn confirm_payment(
    State(st): State<AppState>,
    headers: HeaderMap,
    Path(public_id): Path<String>,
    Json(payment): Json<Payment>,
) -> ApiResult<Json<Value>> {
    let secret = st.payment_secret.as_deref().ok_or(ApiError::Unauthorized)?;
    let token = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "))
        .unwrap_or_default();
    if !same(token.as_bytes(), secret.as_bytes()) {
        return Err(ApiError::Unauthorized);
    }
    let id = parse_id(&public_id)?;
    let reference = payment.reference.trim();
    if reference.is_empty() || reference.len() > 64 {
        return Err(ApiError::Invalid("reference must be 1 to 64 characters"));
    }

    let (status, paid_ref, total): (String, Option<String>, i64) = query_as(
        "select o.status, o.payment_ref,
                (select sum(unit_price_cents::bigint * quantity) from order_items where order_id = o.id)::bigint
         from orders o where o.public_id = $1",
    )
    .bind(id)
    .fetch_optional(&st.pool)
    .await?
    .ok_or(ApiError::NotFound)?;
    match status.as_str() {
        // the same alert delivered twice is fine
        "paid" if paid_ref.as_deref() == Some(reference) => {}
        "placed" if payment.amount_cents != total => {
            return Err(ApiError::Invalid("amount does not match the order total"));
        }
        "placed" => {
            let res = query(
                "update orders set status = 'paid', payment_ref = $2
                 where public_id = $1 and status = 'placed'",
            )
            .bind(id)
            .bind(reference)
            .execute(&st.pool)
            .await;
            match res {
                Err(sqlx::Error::Database(e)) if e.is_unique_violation() => {
                    return Err(ApiError::Invalid(
                        "this reference already paid another order",
                    ));
                }
                Err(e) => return Err(e.into()),
                Ok(r) if r.rows_affected() == 0 => {
                    return Err(ApiError::Invalid("this order is already paid or cancelled"));
                }
                Ok(_) => {}
            }
        }
        _ => return Err(ApiError::Invalid("this order is already paid or cancelled")),
    }
    order_json(&st.pool, id)
        .await?
        .map(Json)
        .ok_or(ApiError::NotFound)
}

/// Constant-time comparison, so response timing doesn't leak the secret.
fn same(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0, |acc, (x, y)| acc | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::Body;
    use http_body_util::BodyExt;
    use sqlx::postgres::PgPoolOptions;
    use tower::ServiceExt;

    #[tokio::test]
    async fn health_reports_db_down() {
        let pool = PgPoolOptions::new()
            .acquire_timeout(std::time::Duration::from_millis(200))
            .connect_lazy("postgres://nobody@127.0.0.1:1/none")
            .unwrap();
        let res = app(pool, None)
            .oneshot(
                axum::http::Request::get("/health")
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(res.status(), StatusCode::SERVICE_UNAVAILABLE);
        let body = res.into_body().collect().await.unwrap().to_bytes();
        assert_eq!(body, r#"{"db":"down"}"#);
    }
}
