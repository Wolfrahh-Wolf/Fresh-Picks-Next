# 0003. Redis pub/sub as the fan-out bus for the admin live-order SSE

- Status: accepted (2026-12-07, M3 plan gate)
- Date: 2026-12-04

## Context
FR-028/N2 requires a live order stream for the admin dashboard (`/api/admin/orders/stream`, `text/event-stream`). The app runs as **two or more stateless containers** (A6); the container that handles an order mutation is not necessarily the one holding an admin's SSE connection. Redis 7 (`ioredis 6.1.1`) is already a hard dependency (caching per N22, and the only cross-container coordination primitive available).

## Decision drivers
- Cross-container fan-out with zero new infrastructure.
- ioredis: a connection in subscriber mode is exclusive to subscribe commands — so subscribers must use a **dedicated connection** (separate `Redis` instance / `duplicate()`), publishers use a regular connection.
- SSE fits `EventSource` semantics: one-way, auto-reconnect; no WebSocket upgrade handling or proxy complications.
- Message loss is acceptable **if** the client re-synchronizes from a snapshot on reconnect.

## Options considered
1. **In-process `EventEmitter`** — rejected: events stay in the publishing container; with 2+ containers most admin clients would receive nothing.
2. **Postgres `LISTEN/NOTIFY`** — rejected: not designed for high-frequency fan-out to many subscribers, payload limits, and Redis is already the coordination bus.
3. **WebSocket** — rejected: SSE + `EventSource` already provides auto-reconnect and is simpler at route handlers; no client-side library needed.
4. **Redis pub/sub** — selected (see Decision).

## Decision
The order service **publishes** a compact order event (order id, number, status, total, vendor, ts) to the Redis channel `orders:events` immediately after the order transaction commits. Each app container's SSE route handler opens a **dedicated ioredis subscriber connection** per container (shared per process, not per client) and forwards published events as `event: order` / `data: <json>` with a monotonically increasing `id:` (timestamp + sequence). On client reconnect with `Last-Event-ID`, the handler re-sends a snapshot of recent orders (bounded query) then resumes the live tail. Delivery is **at-least-once**; the admin UI treats events as hints and re-reads state on mismatch.

## Consequences
- Positive: works with any number of containers; no new service; publisher path adds one `PUBLISH` per order event.
- Positive: Redis outage degrades gracefully — SSE clients disconnect and `EventSource` auto-reconnects; the dashboard falls back to manual refresh (documented in `docs/DEPLOYMENT.md` runbook).
- Negative: at-least-once + possible duplicates after reconnect — client must dedupe on order id + status.
- Negative: no message persistence — events published while all subscribers are down are lost; the snapshot-on-reconnect compensates.
- Constraint: ioredis v6 defaults to RESP3; the subscriber connection uses `protocol: 2` where legacy RESP2 reply shapes are relied on (see `docs/TECH-STACK.md`).

## Verification
- Integration test: two app instances against one Redis; an order mutation handled by instance A is observed on an SSE connection held by instance B.
- Integration test: reconnect with `Last-Event-ID` returns the snapshot then live events; duplicate suppression asserted client-side in the test.
- E2E (Playwright): placing an order updates the admin dashboard without a page reload.
