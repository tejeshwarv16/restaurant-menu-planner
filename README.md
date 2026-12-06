# Restaurant Menu Planner

Open-source QR menu for restaurants: guests scan a code at the table, browse the menu, order and pay by UPI from their phone, and can ask an AI waiter by chat or voice.

| Part | Stack |
|---|---|
| `web/` | [Next.js](https://nextjs.org) 16 + Meta's [Astryx](https://astryx.atmeta.com) design system |
| `api/` | Rust: [axum](https://github.com/tokio-rs/axum) + [sqlx](https://github.com/launchbadge/sqlx) |
| Database | [PostgreSQL](https://www.postgresql.org) 17, schema in plain SQL migrations (`api/migrations/`) |

The browser talks to `web`, `web` talks to `api`, and only `api` touches the database.

## Getting started

Requires Node.js 24+ and Rust (stable, via [rustup](https://rustup.rs)).

**1. Database:** PostgreSQL 17 on `localhost:5432`, user and password `postgres` (see `api/.env.example`). Either `docker compose up -d`, or a local install from [postgresql.org](https://www.postgresql.org/download/).

**2. API** (runs migrations on start, listens on :8080):

```bash
cd api
cp .env.example .env
cargo run
```

**3. Web** (http://localhost:3000):

```bash
cd web
cp .env.example .env
npm install
npm run dev
```

The home page shows whether the API and database are up. With the demo data loaded, the guest menu for Table 1 is at http://localhost:3000/t/11111111-1111-4111-8111-111111111111 (a table's QR code points to `/t/<qr_token>`); placing an order opens its confirmation at `/orders/<id>`. `GET http://127.0.0.1:8080/health` returns 200 when both are.

## Demo data

```bash
docker compose exec -T db psql -U postgres -1 -v ON_ERROR_STOP=1 < api/seed/demo.sql
```

Adds "Demo Bistro" (prices in INR, UPI ID `demobistro@upi`) with a menu and one table, whose QR token is `11111111-1111-4111-8111-111111111111`. Re-running resets it. The API tests use the same file.

## API

| Endpoint | What it does |
|---|---|
| `GET /tables/{qr_token}/menu` | Menu for a scanned table: restaurant, table, categories with available items |
| `POST /tables/{qr_token}/orders` | Place an order: `{"items": [{"menu_item_id": 3, "quantity": 2, "note": "no onions"}]}`. Prices come from the database. Returns `201` with the order. |
| `GET /orders/{id}` | An order by its public id, with items, `total_cents` and `upi` (the payee, while it can be paid by UPI) |
| `POST /orders/{id}/payments` | Confirm a UPI payment: `{"amount_cents": 41000, "reference": "<UTR>"}` with `Authorization: Bearer $PAYMENT_CONFIRM_SECRET`. The amount must equal the total. |
| `GET /health` | `200` when the database is reachable |

Errors are `{"error": "..."}` with `401` (bad payment secret), `404` (unknown table or order) or `422` (bad order or payment). Money is integer cents in the restaurant's currency.

## Payments (UPI)

Guests pay with UPI, so the restaurant pays no gateway fees. It needs no payment provider either. Set a restaurant's `upi_id` (its prices must be in `INR`), and the order page shows **Pay with UPI**. That button is a standard `upi://pay` link that opens the guest's UPI app with the amount, the payee and a note `Order <id>`.

UPI does not tell the restaurant when a payment arrives. Something has to confirm it by calling `POST /orders/{id}/payments` with the amount and the bank's reference number (UTR):

- **Staff**, after they see the payment in their UPI or bank app:
  ```bash
  curl -X POST http://127.0.0.1:8080/orders/<id>/payments     -H "Authorization: Bearer $PAYMENT_CONFIRM_SECRET" -H "content-type: application/json"     -d '{"amount_cents": 41000, "reference": "412345678901"}'
  ```
- **Automatically**, from a bank-alert forwarder that reads payment SMS, emails or app notifications on the restaurant's phone, as [OpenUpiPay](https://github.com/chaursia/OpenUpiPay) does. Point its webhook at this endpoint.

The amount must match the total exactly, and a reference can pay only one order, so a repeated alert is harmless. Keep `PAYMENT_CONFIRM_SECRET` private: anyone who has it can mark orders paid. Personal UPI IDs have transaction limits and are meant for personal use, so a busy restaurant should get a UPI merchant ID from its bank.

## AI waiter

On the table page, **Ask the waiter** opens a chat. Guests type, or tap the microphone and talk. The browser turns speech into text, and spoken questions get spoken answers. The voice is [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), an open model that runs on the web server (`POST /t/{qr}/voice`) and streams one sentence at a time, so guests download nothing. The server downloads the model (about 90 MB) from Hugging Face the first time it speaks. If it can't, the browser's built-in voice takes over. The waiter is Claude: it knows only this table's menu, and it can change the cart through one validated tool. It cannot place the order. The guest still taps **Place order**.

Set `ANTHROPIC_API_KEY` in `web/.env` to turn it on. Without a key, the rest of the app works and the waiter says it isn't available. `WAITER_MODEL` picks the model. The default is `claude-haiku-5-5`, which is fast and cheap; set `claude-opus-5-5` for more capable replies.

The waiter and its voice are public endpoints, so anyone can call them. Their inputs are bounded, but put rate limiting in front of them before you deploy. The voice uses server CPU while it speaks, roughly as long as the speech lasts.

## Database changes

```bash
cargo install sqlx-cli --no-default-features --features postgres   # once
cd api && sqlx migrate add <name>                                  # then edit the new .sql file
```

Migrations apply automatically when the API starts. `cargo test` in `api/` needs the database running: each schema test gets its own throwaway database.

## AI agent access to the database

`.mcp.json` gives Claude Code a **read-only** Postgres tool ([DBHub](https://github.com/bytebase/dbhub), configured in `dbhub.toml`) on the local dev database, so it can inspect the schema and data while it works. Approve the `postgres` server the first time Claude Code asks. Never point `dbhub.toml` at production.

## License

[MIT](LICENSE)
