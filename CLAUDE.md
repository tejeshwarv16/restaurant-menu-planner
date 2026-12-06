# Restaurant Menu Planner

QR menu: guests scan, browse, order and pay by UPI from their phone, with an AI waiter (chat + voice).

- `web/`: Next.js 16 frontend with the Astryx UI. Rules: `web/AGENTS.md`. Never talks to the database; calls the API via `API_URL`.
- `api/`: Rust API (axum + sqlx). Owns the database. Schema changes = new SQL file in `api/migrations/` (`sqlx migrate add <name>`), applied on API startup.
- Postgres 17. Claude Code has read-only SQL on the local dev DB via the `postgres` MCP server (`.mcp.json`, `dbhub.toml`).
- Local Postgres 17 on :5432 (`docker compose up -d` or a native install). PGlite does NOT work with sqlx (shared session breaks prepared statements); don't use it.

Checks before calling work done: `cargo fmt --check && cargo clippy -- -D warnings && cargo test` in `api/`, `npm run lint && npm run typecheck && npm run build` in `web/`.
