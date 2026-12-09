// Playwright config for the MDCP browser tests (tests workstream).
//
// What it runs: the real FastAPI backend on a THROWAWAY SQLite
// database (fresh file per run under /tmp, demo-seeded on first
// start) serving the committed Vite build (frontend/dist) at `/`,
// exactly like Render serves it — no mocks, no demo-mode switches.
//
//   npm run test:e2e            # run all browser tests (headless)
//   npx playwright test --ui    # interactive runner
//
// Prerequisites: `npx playwright install chromium` once (downloads
// the browser into ~/.cache/ms-playwright). The tests are serial
// (workers: 1) because they share one throwaway database and each
// journey signs in as a different demo-seed account exactly once:
// the first sign-in changes that account's password, so reusing an
// account across tests would break the next login.
import { defineConfig } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = dirname(fileURLToPath(import.meta.url)); // frontend/
const BACKEND = join(ROOT, '..', 'backend');
// Fresh throwaway DB per run: a previous run's password changes must
// never leak into this one.
const DB = `/tmp/mentormap_e2e_${Date.now()}.db`;

export default defineConfig({
  testDir: './e2e',
  workers: 1, // serial: shared throwaway DB, one login per account
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:8123',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: `${process.env.VENV_MM ?? '/home/hatch/workspace/.venv-mm'}/bin/python -m uvicorn app.main:app --port 8123`,
    cwd: BACKEND,
    url: 'http://127.0.0.1:8123/health',
    timeout: 120_000,
    reuseExistingServer: false,
    env: {
      DATABASE_URL: `sqlite:///${DB}`,
      SECRET_KEY: 'test-secret-at-least-32-chars-long',
      CORS_ORIGINS: 'http://localhost:3000',
      ENVIRONMENT: 'development',
      RATE_LIMIT_LOGIN: '1000/15minutes',
      RATE_LIMIT_REFRESH: '1000/minute',
      RATE_LIMIT_FORGOT_PASSWORD: '1000/15minutes',
      RATE_LIMIT_CHANGE_PASSWORD: '1000/15minutes',
    },
  },
});
