#!/usr/bin/env node
/* UI smoke test — no browser, no Playwright, no new dependencies.
 *
 * 1. Runs `npm run build` (vite build -> frontend/dist/).
 * 2. Serves dist/ on 127.0.0.1 with a stdlib-only static server.
 * 3. Fetches `/` and asserts it loads (200, has the app shell + the
 *    built JS bundle referenced).
 * 4. Fetches the built JS bundle(s) and asserts they contain the key
 *    view strings (sign-in, admin users, clean-up demo data, backup &
 *    restore) and do NOT contain banned strings (the removed demo
 *    state-switcher, DEMO_MODE, fabricated demo links).
 *
 * This proves the build succeeds, the page serves, and the shipped
 * bundle contains the views we ship — it does NOT prove the UI renders
 * or behaves correctly in a browser. The real browser-based tests
 * live in frontend/e2e/ (Playwright, `npm run test:e2e`); this script
 * stays as the fast no-browser check.
 *
 * Run: `npm run smoke` (from frontend/).
 */
import { execSync } from "node:child_process";
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const DIST = join(ROOT, "dist");

const REQUIRED_STRINGS = [
  "Sign in", // sign-in view
  "User<br>Accounts", // admin users view header
  "Create user", // admin users view action
  "Clean up demo data", // admin demo-data purge
  "Backup &amp; restore", // admin backup & restore
  "Reset a user's password", // ff-features: admin dashboard reset shortcut
  "Password reset requests", // ff-features: pending reset requests (audit-log fallback)
  "Reminders", // ff-features: admin reminders
  "Ticket SLA", // ff-features: SLA analytics (timeline-derived until endpoint lands)
  "Mentor workload", // ff-features: mentor workload analytics
];

const BANNED_STRINGS = [
  "stateControls", // removed demo Data/Empty/Loading/Error switcher
  "uiState",
  "DEMO_MODE", // the UI must call the real /api/v1 backend
  "DemoNammaTransit", // fabricated demo WhatsApp link
];

const MIME = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json",
};

const failures = [];
function check(ok, message) {
  console.log(`${ok ? "ok  " : "FAIL"} ${message}`);
  if (!ok) failures.push(message);
}

console.log("== mdcp frontend smoke ==");
console.log("-- npm run build --");
execSync("npm run build", { cwd: ROOT, stdio: "inherit" });

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, "http://127.0.0.1");
    let path = decodeURIComponent(url.pathname);
    if (path === "/") path = "/index.html";
    const body = await readFile(join(DIST, path));
    res.writeHead(200, { "content-type": MIME[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
});

await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
const base = `http://127.0.0.1:${port}`;
console.log(`-- serving ${DIST} at ${base} --`);

try {
  const page = await fetch(`${base}/`);
  check(page.status === 200, `GET / -> ${page.status}`);
  const html = await page.text();
  check(html.includes('<div id="shell">'), "page contains the app shell");
  const scripts = [...html.matchAll(/src="(\.\/assets\/[^"]+\.js)"/g)].map((m) => m[1]);
  check(scripts.length > 0, `page references ${scripts.length} JS bundle(s)`);

  let bundle = "";
  for (const src of scripts) {
    const resp = await fetch(`${base}/${src.replace(/^\.\//, "")}`);
    check(resp.status === 200, `GET /${src} -> ${resp.status}`);
    bundle += await resp.text();
  }
  check(bundle.length > 0, `bundle is non-empty (${bundle.length} chars)`);

  for (const s of REQUIRED_STRINGS) {
    check(bundle.includes(s), `bundle contains ${JSON.stringify(s)}`);
  }
  // Banned strings are checked across every built JS chunk, not just
  // the entry bundle (ux-*.js is lazy-loaded and not in index.html).
  const chunks = (await readdir(join(DIST, "assets")))
    .filter((f) => f.endsWith(".js"));
  let allJs = bundle;
  for (const f of chunks) {
    allJs += await readFile(join(DIST, "assets", f), "utf8");
  }
  check(chunks.length > 0, `dist/assets holds ${chunks.length} JS chunk(s)`);
  for (const s of BANNED_STRINGS) {
    check(!allJs.includes(s), `no built chunk contains ${JSON.stringify(s)}`);
  }
} finally {
  server.close();
}

if (failures.length) {
  console.error(`\nSMOKE FAILED: ${failures.length} check(s) failed`);
  process.exit(1);
}
console.log("\nSMOKE PASSED");
