#!/usr/bin/env bash
# Starter dev-verification script for local Playwright E2E runs.
# Customize each step for your stack and record the command in docs/TECH-STACK.md.
# Never hardcode secrets here — read from .env.test or your local environment.
set -euo pipefail

# 1. Start local services (uncomment/adapt)
# docker compose up -d

# 2. Load local test environment (names documented in .env.example)
if [[ -f .env.test ]]; then
  set -a
  # shellcheck disable=SC1091
  source .env.test
  set +a
fi

# 3. Flush stale cache / rate-limit state (uncomment/adapt)
# redis-cli FLUSHDB >/dev/null

# 4. Seed a deterministic test user with a real password hash (uncomment/adapt)
# npm run db:seed:test

# 5. Wait for health check before running Playwright (uncomment/adapt)
# echo "Run: npm run test:e2e"
echo "verify:dev template ready - customize scripts/verify-dev.sh for this project."
