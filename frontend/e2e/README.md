# Playwright browser tests

Real-browser smoke tests and end-to-end role journeys for the MDCP
portal. They run against the real FastAPI backend (throwaway SQLite
DB, fresh file per run under `/tmp`) serving the committed Vite build
— no mocks, no demo-mode switches.

## Run

```bash
# Once: install the browser binary
npx playwright install chromium

# From frontend/:
npm run test:e2e            # headless, all tests
npx playwright test --ui    # interactive runner
npx playwright test e2e/smoke.spec.js   # one file
```

`playwright.config.js` starts the backend itself (webServer) on
port 8123 with `RATE_LIMIT_LOGIN=1000/15minutes` so the journeys'
logins never 429. Each run uses a fresh DB file
(`/tmp/mentormap_e2e_<timestamp>.db`); the server seeds the demo
dataset on first start.

## Tests

* `e2e/smoke.spec.js` — landing page renders; sign-in page renders
  with email/password and no demo buttons or "demo" text; wrong
  credentials stay on sign-in. No login needed.
* `e2e/journeys.spec.js` — one journey per role, run serially:
  student (login → home → tickets → create a ticket), mentor
  (login → dashboard → My Teams → approve a pending task), HOD
  (login → department overview, scoped to their department), admin
  (login → Users → reset a password → the temporary password logs
  the user in).

## Why serial, one account per role

Every demo-seed account has `must_change_password=True`, so the
first sign-in changes that account's password (and the password
change revokes the session, so the helper logs in again with the new
password — see `e2e/helpers.js`). Reusing an account across tests
would break the next login, so each journey uses a different account
exactly once and the suite runs with `workers: 1`.

## Known UX wart the tests drive through

After the first-sign-in password change, the backend revokes the
session tokens, so the app drops back to sign-in with "Session
expired" and the user must log in again with the new password
(`e2e/helpers.js` handles the round-trip). The 401 path also
re-shows the landing overlay, so the helper dismisses `#land` again
before submitting the form.
