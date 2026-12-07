# 0005. Env-selected mailer abstraction (SMTP via nodemailer, Resend) over provider branching in callers

- Status: accepted (2026-12-07, M3 plan gate)
- Date: 2026-12-04

## Context
Transactional email (login OTP, password reset, order confirmation) must work against **either** legacy SMTP credentials **or** Resend, selected by environment (`MAILER_PROVIDER=smtp|resend`), without changing application code. Tests must run fully offline with a stub provider, and **production startup must reject stub providers** (NFR-011). The legacy env set (`MAILER_PROVIDER`, `SMTP_EMAIL`, `SMTP_APP_PASSWORD`, `SMTP_HOST`, `SMTP_PORT`, `SENDER_NAME`, `RESEND_API_KEY`, `RESEND_FROM`) must appear completely in `.env.example` (legacy had required-config gaps, N11/N12).

## Decision drivers
- One interface, N implementations, selected once at startup (single-source config, NFR-004).
- Callers (OTP service, reset service, order service) must never know the provider.
- Stub must be constructable in tests and impossible in production.
- Provider credentials stay out of code and logs (secrets rules in `docs/SECURITY.md`).

## Options considered
1. **Per-caller branching** (`if provider === 'resend' ...` in each mail-sending service) — rejected: provider logic scattered across OTP/reset/order flows, untestable without real credentials, violates single-source config.
2. **Commit to one provider only (Resend or SMTP)** — rejected: loses parity with the legacy SMTP deployment and the user's hosting choice.
3. **Interface with env-selected implementation + startup validation** — selected (see Decision).

## Decision
Define a `Mailer` interface (`send({to, subject, html, text, attachments?}) → Promise` — attachments needed for the receipt-PDF email, FR-024) in `src/server/mail`, with a typed template set covering the **4 legacy email templates and legacy copy** (OTP register, OTP password change, OTP cancel order, password reset — FR-035). Implementations:

- `SmtpMailer` — `nodemailer 10.6.3`, configured from `SMTP_*` + `SENDER_NAME`.
- `ResendMailer` — `Resend 6.41.0`, configured from `RESEND_API_KEY` + `RESEND_FROM`.
- `StubMailer` — records sent messages in memory for tests; performs no I/O.

A single factory in `src/lib/config` selects the implementation from `MAILER_PROVIDER` at startup. **Startup validation** (NFR-011): if the resolved provider is the stub (or an unknown/missing value) while `NODE_ENV === 'production'`, the process fails fast with a named error before serving traffic; provider-specific required variables are checked at the same point, so a misconfigured `MAILER_PROVIDER` fails at boot, not at first send. All mail flows depend only on the interface and are unit-tested with `StubMailer`.

## Consequences
- Positive: adding a provider later is one new class + one enum value; zero caller changes.
- Positive: offline test suite; production can never silently run on the stub (fail-fast at boot, covered by a startup test).
- Positive: complete, validated env surface closes the legacy gaps (N11/N12); the full name set is documented in `docs/TECH-STACK.md` and mirrored in `.env.example`.
- Negative: provider error shapes differ (SMTP connection errors vs Resend API errors) — the interface normalizes to a single error type; retries are the caller's policy, not the mailer's.
- Negative: SMTP connection setup happens lazily per send in `nodemailer`'s pool — acceptable at this volume; revisit if mail throughput grows.

## Verification
- Unit tests: `StubMailer` records messages; each real mailer builds correct `to`/`from`/subject from its env config (network calls faked).
- Startup tests: `NODE_ENV=production` + stub/missing provider → boot fails with the named error; `MAILER_PROVIDER=smtp` with all `SMTP_*` present → boots; same for `resend`.
- Integration test: the OTP flow via `StubMailer` asserts the OTP email contains a 6+ digit code and no raw hash (FR-002, N3–N5).
- Integration test (FR-024): with a failing mailer, `POST .../receipt/email` returns the failure to the user with a retry path (no silent success, no 500).
