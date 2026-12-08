# UI & Accessibility Audit Report (Before Fixes)

**Target:** `http://127.0.0.1:3000` ([frontend/index.html](file:///d:/MentorMap/frontend/index.html))  
**Tools:** Playwright (Chromium 159), `@axe-core/playwright`, Lighthouse  
**Viewports audited:** `360px`, `414px`, `768px`, `1024px`, `1366px`, `1920px` + all role dashboards (`student`, `mentor`, `admin`, `hod`), tabs, and modals.

---

## Summary of Baseline Metrics
- **Console Errors:** 1 (`404 Not Found` on `/favicon.ico`)
- **Horizontal Overflow (`scrollWidth > innerWidth`):** `false` on `<html>`, but multiple child elements (`button`, `table.tt`) overflowed the `360px` viewport inside cards/flex rows.
- **Axe-core Serious/Critical Violations:**
  - `color-contrast` (serious, 3 nodes) on Student view
  - `label-content-name-mismatch` (serious, 1 node per role) on `#bMe`
  - `scrollable-region-focusable` (serious, 1 node) on Dept Head `.card.wrap`
- **Axe-core Moderate/Minor Violations:**
  - `landmark-one-main`, `region`, `page-has-heading-one` on Landing & Login views
  - `empty-table-header` (minor) on Mentor view
- **Lighthouse Baseline Scores (Landing):** Performance `84`, Accessibility `95`, Best Practices `96`, SEO `90` (failed `errors-in-console`, `target-size`, `meta-description`).

---

## Detailed Findings

| # | Page / Section | Screen Size | Severity | Description | Root Cause (File & Line) |
|---|---|---|---|---|---|
| 1 | Global (`<head>`) | All | High | `404 Not Found` console error on `/favicon.ico`; fails Lighthouse `errors-in-console`. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L4-L7) — no `<link rel="icon">` defined. |
| 2 | Global (`<head>`) | All | Medium | Missing `<meta name="description">`; fails Lighthouse SEO audit. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L4-L7) — no meta description tag. |
| 3 | Global CSS reset | All | Medium | Custom `* { margin: 0 }` used without `normalize.css`. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L11) — missing `normalize.css` CDN link. |
| 4 | Student / Mentor / Admin / HOD views (`.card`, `.row`, `button`) | `360px`, `414px` | High | Action buttons and cards extend past `360px` viewport (`right: 406–409px`), and `.tt` tables lack `max-width: 100%` containment when parent grid items don't clamp `min-width: 0`. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L58-L80), [L94-L95](file:///d:/MentorMap/frontend/index.html#L94-L95) — `.tt` has `min-width: 560px` and `.wrap` / `.row` / `.btn` lack mobile wrapping & `max-width: 100%` / `min-height` rules. |
| 5 | Mobile Touch Targets (`.ib`, `.rb`, `.nav button`, `.pw button`, `.sm`, `.logo`) | `360px`, `414px` | High | Interactive controls are smaller than `44x44px` (`42x42`, `39px` height, `44x20`, `113x20`), failing mobile tap-target guidelines and Lighthouse `target-size`. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L39-L44), [L68](file:///d:/MentorMap/frontend/index.html#L68), [L218](file:///d:/MentorMap/frontend/index.html#L218) — fixed heights `< 44px` on mobile. |
| 6 | Student Home (`#app` status badge) | `1366px` (All) | Serious (Axe) | Amber status glyph (`rgb(224, 159, 31)`) fails WCAG AA `4.5:1` contrast against light card surface. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L1149) and status color map — `#E09F1F` is too light on `#fff`/`#f7f9f4`. |
| 7 | Top Header (`#bMe` account button) | All | Serious (Axe) | `label-content-name-mismatch`: `<button class="rb me" id="bMe" aria-label="Account">AS</button>` has visible initials `"AS"` not included in `aria-label`. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L326) (render of `#bMe`) — visible initials not marked `aria-hidden="true"`. |
| 8 | Dept Head / Table Wrapper (`.card.wrap`) | `1366px` / `360px` | Serious (Axe) | `scrollable-region-focusable`: `.wrap` has `overflow-x: auto` without `tabindex="0"`, preventing keyboard scrolling. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L95), [L1150](file:///d:/MentorMap/frontend/index.html#L1150) — `.wrap` lacks `tabindex="0"` and accessible label. |
| 9 | Mentor Dashboard Table (`<th></th>`) | `1366px` | Minor (Axe) | `empty-table-header`: action column `<th></th>` has no discernible text. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html) table headers — empty `<th></th>`. |
| 10 | Landing (`#land`) & Login (`#auth`) | All | Moderate (Axe) | `landmark-one-main`, `region`, `page-has-heading-one`: `#land` and `.auth-wrap` lack `<main>`/`<header>` landmarks and login lacks an `<h1>`. | [frontend/index.html](file:///d:/MentorMap/frontend/index.html#L1133-L1148), [L490-L530](file:///d:/MentorMap/frontend/index.html#L490-L530). |
