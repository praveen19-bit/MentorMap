/* MDCP microinteractions (workstream C) — all 13 interactions from the
   reference video, mapped onto the MDCP portal. Motion only: no API calls,
   routes, render structure, element ids, or business logic are changed here.
   Everything is delegated / observer-driven so it survives render(), and
   every effect silently no-ops when its elements are absent.
   - Desktop-only effects are gated on (pointer: fine).
   - prefers-reduced-motion users get instant state changes (tweens skipped).
   - All GSAP tweens use overwrite: 'auto' (#12: interruptible, retargets
     from current state, never wait-then-jump).
   Uses the installed gsap package incl. the Flip plugin (gsap/Flip.js). */

import gsap from 'gsap';
import { Flip } from 'gsap/Flip.js';

gsap.registerPlugin(Flip);
gsap.defaults({ overwrite: 'auto', ease: 'power3.out' });

/* ---------- environment gates (live, not snapshotted) ---------- */
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => matchMedia('(pointer: fine)').matches;

let _inited = false;

/* Pending modal step direction for #09. Set by motionStepDir() (called from
   views.js inline handlers), consumed once by __motionOnModal(). */
let _modalDir = 'open';
export function motionStepDir(dir) {
  if (dir === 'next' || dir === 'back' || dir === 'open') _modalDir = dir;
}

/* ---------- #06 spotlight: injected ::after (styles/ untouched) ----------
   The radial gradient lives on .card::after and reads --mx/--my, which the
   pointermove handler below keeps under the cursor. position:relative on
   .card is safe: .dd (the only absolute child that matters) is itself
   positioned, so its menu anchoring is unchanged. */
function injectSpotlightCss() {
  if (document.getElementById('motion-spot-css')) return;
  const s = document.createElement('style');
  s.id = 'motion-spot-css';
  s.textContent = [
    '.card{position:relative}',
    '.card::after{content:"";position:absolute;inset:0;border-radius:inherit;pointer-events:none;',
    'background:radial-gradient(240px circle at var(--mx,50%) var(--my,50%),rgba(128,140,140,.14),transparent 70%);',
    'opacity:0;transition:opacity .25s ease}',
    '.card.spot-on::after{opacity:1}',
    '@media (prefers-reduced-motion:reduce){.card::after{display:none}}',
  ].join('\n');
  document.head.append(s);
}

/* ---------- #01 button press (global delegation, GSAP spring) ---------- */
let _pressed = null;
function pressDown(e) {
  if (reducedMotion() || (e.pointerType === 'mouse' && e.button !== 0)) return;
  const el = e.target.closest?.('button, a.btn, a.btn-open');
  if (!el || el.disabled) return;
  _pressed = el;
  gsap.to(el, { scale: 0.96, duration: 0.12, ease: 'power2.out', overwrite: 'auto' });
}
function pressUp() {
  if (!_pressed) return;
  const el = _pressed; _pressed = null;
  if (reducedMotion()) { gsap.set(el, { clearProps: 'scale' }); return; }
  gsap.to(el, {
    scale: 1, duration: 0.5, ease: 'elastic.out(1,0.45)', overwrite: 'auto',
    onComplete: () => gsap.set(el, { clearProps: 'scale' }),
  });
}

/* ---------- #05 magnetic buttons (.btn / .btn-open, desktop only) ----------
   Apple-style navbar: the same pull applies to the nav links and the logo,
   with a smaller shift (±6px) so the pill bar stays visually steady. */
let _magnet = null;
function magnetMove(e) {
  if (!finePointer() || reducedMotion()) return;
  const el = e.target.closest?.('.btn, .btn-open, .nav button, .logo');
  if (!el || el.disabled) {
    if (_magnet) { const m = _magnet; _magnet = null; gsap.to(m, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1,0.4)', overwrite: 'auto' }); }
    return;
  }
  if (_magnet && _magnet !== el) gsap.to(_magnet, { x: 0, y: 0, duration: 0.4, ease: 'power3.out', overwrite: 'auto' });
  _magnet = el;
  const amp = el.closest('.nav, .logo') ? 6 : 10;
  const r = el.getBoundingClientRect();
  const dx = Math.max(-amp, Math.min(amp, ((e.clientX - (r.left + r.width / 2)) / (r.width / 2)) * amp));
  const dy = Math.max(-amp, Math.min(amp, ((e.clientY - (r.top + r.height / 2)) / (r.height / 2)) * amp));
  gsap.to(el, { x: dx, y: dy, duration: 0.3, ease: 'power3.out', overwrite: 'auto' });
}
function magnetOut(e) {
  if (!_magnet || reducedMotion()) return;
  if (_magnet.contains(e.relatedTarget)) return;
  const m = _magnet; _magnet = null;
  gsap.to(m, { x: 0, y: 0, duration: 0.5, ease: 'elastic.out(1,0.4)', overwrite: 'auto' });
}

/* ---------- #06 mouse spotlight on .card (desktop only) ---------- */
let _spotCard = null;
function spotMove(e) {
  if (!finePointer() || reducedMotion()) return;
  const card = e.target.closest?.('.card');
  if (!card) {
    if (_spotCard) { _spotCard.classList.remove('spot-on'); _spotCard = null; }
    return;
  }
  if (_spotCard && _spotCard !== card) _spotCard.classList.remove('spot-on');
  _spotCard = card;
  const r = card.getBoundingClientRect();
  card.style.setProperty('--mx', `${e.clientX - r.left}px`);
  card.style.setProperty('--my', `${e.clientY - r.top}px`);
  card.classList.add('spot-on');
}
function spotOut(e) {
  if (!_spotCard) return;
  if (_spotCard.contains(e.relatedTarget)) return;
  _spotCard.classList.remove('spot-on');
  _spotCard = null;
}

/* ---------- #08 expanding icon buttons: floating label, no layout shift ----------
   .ib / .rb are icon-only; their label (aria-label or data-label) appears as
   a fixed pill beside the button on hover (pointer:fine) and on focus-visible
   only. Rail buttons already have a CSS [data-tip] tooltip, so they are left
   alone. Nothing in the layout moves: the label is position:fixed. */
let _ibLabel = null;
function ibLabelEl() {
  if (_ibLabel) return _ibLabel;
  const d = document.createElement('div');
  d.id = 'motion-ib-label';
  d.setAttribute('aria-hidden', 'true');
  Object.assign(d.style, {
    position: 'fixed', zIndex: 9999, pointerEvents: 'none', opacity: '0',
    background: 'var(--surface)', color: 'var(--ink)', border: '1px solid var(--bd)',
    borderRadius: '999px', padding: '6px 12px', fontSize: '13px', fontWeight: '500',
    whiteSpace: 'nowrap', boxShadow: '0 8px 24px rgba(0,0,0,.15)',
  });
  document.body.append(d);
  _ibLabel = d;
  return d;
}
function ibShow(el) {
  const text = el.getAttribute('aria-label') || el.dataset.label;
  if (!text) return;
  const lab = ibLabelEl();
  lab.textContent = text;
  lab.style.visibility = 'hidden'; lab.style.opacity = '0';
  lab.style.left = '0px'; lab.style.top = '0px';
  const r = el.getBoundingClientRect();
  const w = lab.offsetWidth, h = lab.offsetHeight;
  let left = r.left - w - 8, fromX = 6; // prefer the label to the left
  if (left < 8) { left = r.right + 8; fromX = -6; }
  const top = Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2));
  lab.style.left = `${left}px`;
  lab.style.top = `${top}px`;
  lab.style.visibility = 'visible';
  if (reducedMotion()) { lab.style.opacity = '1'; return; }
  gsap.fromTo(lab, { opacity: 0, x: fromX }, { opacity: 1, x: 0, duration: 0.2, ease: 'power2.out', overwrite: 'auto' });
}
function ibHide() {
  if (!_ibLabel) return;
  if (reducedMotion()) { _ibLabel.style.opacity = '0'; return; }
  gsap.to(_ibLabel, { opacity: 0, duration: 0.15, overwrite: 'auto' });
}

/* ---------- #07 icon morphing ----------
   There is no hamburger/nav toggle in this app (desktop nav is plain .nav
   buttons), so the morph applies to the real toggles that exist:
   (a) modal/drawer close X: rotates -90deg -> 0 over 300ms as the overlay
       opens (see __motionOnModal/__motionOnDrawer, #09);
   (b) the rail "Create" (+) button: its plus rotates 45deg (plus -> x)
       while its popover is open, and back when the popover closes.
   The .dd-btn chevron already rotates 180deg via CSS (.dd.open), so it is
   deliberately left to CSS rather than fought over with GSAP. */
function morphRailPlus() {
  const btn = document.querySelector('.rail button[data-r="plus"]');
  if (!btn || reducedMotion()) return;
  const svg = btn.querySelector('svg');
  if (!svg) return;
  const open = !!document.querySelector('.pop');
  gsap.to(svg, { rotate: open ? 45 : 0, duration: 0.3, ease: 'power2.inOut', overwrite: 'auto' });
}
function morphCloseX(scopeEl) {
  if (!scopeEl || reducedMotion()) return;
  const svg = scopeEl.querySelector('.ib svg, .mod .x svg, button.ib svg');
  if (!svg) return;
  gsap.from(svg, { rotate: -90, scale: 0.6, opacity: 0, duration: 0.3, ease: 'back.out(1.6)', overwrite: 'auto' });
}

/* ---------- #09 slide direction (modal steps / drawer) ----------
   Called by the one-line hooks in components.js (modal) and views.js
   (drawer). Direction comes from motionStepDir(): 'next' slides in from the
   right, 'back' from the left, plain 'open' rises slightly. */
function modalOpened(modEl) {
  if (!modEl) return;
  const dir = _modalDir; _modalDir = 'open';
  morphCloseX(modEl);
  if (reducedMotion()) return;
  const from = dir === 'back' ? { x: -48, y: 0 } : dir === 'next' ? { x: 48, y: 0 } : { x: 0, y: 16 };
  gsap.fromTo(modEl, { ...from, opacity: 0 }, { x: 0, y: 0, opacity: 1, duration: 0.32, ease: 'power3.out', overwrite: 'auto' });
}
function drawerOpened(d) {
  if (!d) return;
  morphCloseX(d);
  if (reducedMotion()) return;
  gsap.fromTo(d, { x: 48, opacity: 0 }, { x: 0, opacity: 1, duration: 0.32, ease: 'power3.out', overwrite: 'auto' });
}

/* ---------- #04 expanding cards (FLIP) + #10 animated sorting (FLIP) ----------
   Both run from one capture-phase click listener, so the pre-change state is
   captured BEFORE the inline onclick handler (sort in ux.js / navigation
   in views.js) runs. */
let _pendingCardFlip = null;
function captureClick(e) {
  if (reducedMotion()) return;
  // #10: sortable table header — capture row positions before ux.js re-sorts.
  const th = e.target.closest?.('table.tt th');
  if (th) {
    const table = th.closest('table');
    const rows = [...table.querySelectorAll('tr')].filter((r) => r.querySelector('td'));
    if (rows.length > 1) {
      const state = Flip.getState(rows);
      requestAnimationFrame(() => Flip.from(state, { duration: 0.4, ease: 'power2.inOut', scale: false }));
    }
    return;
  }
  // #04: clickable card that navigates to a detail view — the detail card
  // grows out of the list card's old rect so the user keeps their place.
  const card = e.target.closest?.('.card.clickable, .dcard.clickable');
  if (!card) return;
  _pendingCardFlip = { state: Flip.getState(card), el: card };
  requestAnimationFrame(() => requestAnimationFrame(() => {
    const p = _pendingCardFlip; _pendingCardFlip = null;
    if (!p || p.el.isConnected) return; // no navigation happened
    const target = document.querySelector('.mod') || document.querySelector('#app .card');
    if (!target) return;
    Flip.from(p.state, { targets: target, duration: 0.45, ease: 'power3.inOut', scale: true, absolute: true });
  }));
}

/* ---------- #02 tab indicator: sliding pill ----------
   One pill per .seg, positioned behind the active button. The pill copies
   the active button's computed background/shadow/radius, and the button
   itself goes transparent, so the look is identical — only the motion is
   new. Position/width animate together; across a render() the pill animates
   from its last geometry to the new active button's. */
const _segGeom = new Map();
function segKey(seg, i) { return seg.dataset.ui || `seg-${i}`; }
function layoutSegs() {
  const segs = [...document.querySelectorAll('.seg')];
  segs.forEach((seg, i) => {
    const active = seg.querySelector('button.on');
    if (!active) return;
    if (getComputedStyle(seg).position === 'static') seg.style.position = 'relative';
    let pill = seg.querySelector(':scope > .motion-seg-pill');
    if (!pill) {
      pill = document.createElement('div');
      pill.className = 'motion-seg-pill';
      pill.setAttribute('aria-hidden', 'true');
      Object.assign(pill.style, { position: 'absolute', zIndex: 0, pointerEvents: 'none' });
      seg.prepend(pill);
    }
    [...seg.querySelectorAll('button')].forEach((b) => {
      b.style.position = 'relative'; b.style.zIndex = '1';
      if (b === active) { b.style.background = 'transparent'; b.style.boxShadow = 'none'; }
      else { b.style.background = ''; b.style.boxShadow = ''; }
    });
    const cs = getComputedStyle(active);
    pill.style.background = cs.backgroundColor;
    pill.style.boxShadow = cs.boxShadow === 'none' ? '' : cs.boxShadow;
    pill.style.borderRadius = cs.borderRadius;
    const geom = { left: active.offsetLeft, top: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight };
    const key = segKey(seg, i);
    const prev = _segGeom.get(key);
    _segGeom.set(key, geom);
    const place = (g) => {
      pill.style.left = `${g.left}px`; pill.style.top = `${g.top}px`;
      pill.style.width = `${g.width}px`; pill.style.height = `${g.height}px`;
    };
    if (prev && !reducedMotion() && (Math.abs(prev.left - geom.left) > 2 || Math.abs(prev.width - geom.width) > 2)) {
      place(prev);
      gsap.to(pill, { left: geom.left, top: geom.top, width: geom.width, height: geom.height, duration: 0.35, ease: 'power3.inOut', overwrite: 'auto' });
    } else {
      gsap.killTweensOf(pill);
      place(geom);
    }
  });
}

/* ---------- #03 number counters ----------
   Leading numbers in .stat <b> and .ring-num count up on render
   (e.g. "1,132", "68%"). tabular-nums is set inline so digits never jitter.
   A WeakSet keeps each node counted exactly once. */
const _counted = new WeakSet();
function runCounters() {
  document.querySelectorAll('.stat b, .ring-num').forEach((el) => {
    if (_counted.has(el)) return;
    const node = [...el.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (!node) return;
    const m = node.textContent.trim().match(/^([\d,]+(?:\.\d+)?)(%?)$/);
    if (!m) return;
    _counted.add(el);
    el.style.fontVariantNumeric = 'tabular-nums';
    const target = parseFloat(m[1].replace(/,/g, ''));
    const suffix = m[2] || '';
    const hadComma = m[1].includes(',');
    if (reducedMotion() || !target) return; // final value already in the DOM
    const obj = { v: 0 };
    gsap.to(obj, {
      v: target, duration: 0.9, ease: 'power2.out', overwrite: 'auto',
      onUpdate: () => {
        node.textContent = (hadComma ? Math.round(obj.v).toLocaleString() : String(Math.round(obj.v))) + suffix;
      },
    });
  });
}

/* ---------- #11 drag and drop: task-list reorder (student Tasks view) ----------
   HTML5 drag on the task cards in renderStudentTasks(). Siblings move out of
   the way LIVE on dragover (DOM insert + Flip), not after drop. On drop the
   new order is written back to S.tasks (in-memory only).
   NO task-order persistence endpoint exists (checked backend + api.js: the
   only DELETE is /uploads/{id}, there is no /tasks reorder/delete route),
   so the order is visual + local-state only and is NOT saved to the server. */
const _taskCardSel = '#app article.card.clickable[data-motion-drag]';
function taskIdOf(card) {
  return (card.getAttribute('onclick') || '').match(/id:'([^']+)'/)?.[1] || '';
}
function taskCards() {
  return [...document.querySelectorAll(_taskCardSel)]
    .filter((c) => /type:'task'/.test(c.getAttribute('onclick') || ''));
}
function setupTaskDrag() {
  // Flag the task cards in the student Tasks grid as draggable; delegation
  // (dragstart/dragover/drop on document) does the rest.
  [...document.querySelectorAll('#app article.card.clickable')]
    .filter((c) => /type:'task'/.test(c.getAttribute('onclick') || ''))
    .forEach((c) => { if (!c.dataset.motionDrag) { c.dataset.motionDrag = '1'; c.draggable = true; } });
}
let _dragCard = null, _reorderQueued = false;
function dragStart(e) {
  const card = e.target.closest?.(_taskCardSel);
  if (!card) return;
  _dragCard = card;
  try {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', taskIdOf(card));
  } catch (_) { /* drag still works without payload */ }
  if (!reducedMotion()) gsap.to(card, { opacity: 0.55, scale: 0.98, duration: 0.2, overwrite: 'auto' });
}
function dragOver(e) {
  if (!_dragCard) return;
  const over = e.target.closest?.(_taskCardSel);
  if (!over || over === _dragCard) return;
  e.preventDefault();
  try { e.dataTransfer.dropEffect = 'move'; } catch (_) { /* ignore */ }
  if (_reorderQueued) return;
  _reorderQueued = true;
  const { clientX, clientY } = e;
  requestAnimationFrame(() => {
    _reorderQueued = false;
    if (!_dragCard || !over.isConnected) return;
    const r = over.getBoundingClientRect();
    const dx = clientX - (r.left + r.width / 2), dy = clientY - (r.top + r.height / 2);
    const after = Math.abs(dy) > Math.abs(dx) ? dy > 0 : dx > 0;
    const state = Flip.getState(taskCards());
    over.parentElement.insertBefore(_dragCard, after ? over.nextSibling : over);
    if (!reducedMotion()) Flip.from(state, { duration: 0.3, ease: 'power2.out', scale: false });
  });
}
function dragEnd() {
  if (!_dragCard) return;
  const card = _dragCard; _dragCard = null;
  gsap.to(card, { opacity: 1, scale: 1, duration: 0.3, overwrite: 'auto', onComplete: () => gsap.set(card, { clearProps: 'opacity,scale' }) });
}
function dropCommit(e) {
  if (!_dragCard) return;
  e.preventDefault();
  const S = window.S;
  const ids = taskCards().map(taskIdOf).filter(Boolean);
  if (S && ids.length) {
    const order = new Map(ids.map((id, i) => [id, i]));
    // Stable sort: listed tasks take DOM order, everything else keeps place.
    S.tasks.sort((a, b) => (order.has(a.id) ? order.get(a.id) : 1e6) - (order.has(b.id) ? order.get(b.id) : 1e6));
  }
  dragEnd();
}

/* ---------- #13 animated undo (generic) + upload-delete hook ----------
   The only delete flow in the app is DELETE /uploads/{id} (renderUploads);
   there is NO task/ticket delete endpoint or button, so there is nothing to
   hook there — the generic helper below is exported for a future delete flow.
   Pattern: animate the row out, remove it locally, show the existing toast
   with Undo (components.js say), and only fire the real DELETE after the
   4.2s undo window closes. Undo restores the item to the same index and
   re-renders, animating it back in. The confirm() dialog is replaced by the
   undo toast — same endpoint, same reload on commit. */
export function motionUndoDelete({ label, remove, restore, commit, ms = 4200 }) {
  remove();
  let undone = false;
  const timer = setTimeout(() => { if (!undone) commit?.(); }, ms);
  if (typeof window.say === 'function') {
    window.say(label, () => { undone = true; clearTimeout(timer); restore?.(); });
  } else {
    commit?.();
  }
}
export function deleteUploadWithUndo(id) {
  const S = window.S;
  const item = S?.uploads?.find((u) => String(u.id) === String(id));
  if (!item) {
    // Item not in local state (e.g. list came from the server): fall back to
    // the original immediate delete.
    if (window.confirm?.('Delete this file?')) {
      window.api?.(`/uploads/${id}`, { method: 'DELETE' })
        .then(() => { S.uploadsLoaded = false; S._uploadsLoading = false; window.loadUploads?.(); window.say?.('Upload deleted'); })
        .catch((e) => window.say?.(e.message));
    }
    return;
  }
  const idx = S.uploads.indexOf(item);
  const btn = [...document.querySelectorAll('button')]
    .find((b) => (b.getAttribute('onclick') || '').includes(`deleteUploadWithUndo('${id}')`));
  const row = btn?.closest('.row');
  const doDelete = () => {
    motionUndoDelete({
      label: 'Upload deleted',
      remove: () => { S.uploads.splice(S.uploads.indexOf(item), 1); window.render?.(); },
      restore: () => {
        S.uploads.splice(Math.min(idx, S.uploads.length), 0, item);
        window.render?.();
        if (!reducedMotion()) {
          const restored = [...document.querySelectorAll('#app .row.bt')]
            .find((r) => r.querySelector('b')?.textContent === (item.filename || 'Untitled'));
          if (restored) gsap.from(restored, { opacity: 0, y: -8, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
        }
      },
      commit: () => {
        window.api?.(`/uploads/${id}`, { method: 'DELETE' })
          .then(() => { S.uploadsLoaded = false; S._uploadsLoading = false; window.loadUploads?.(); })
          .catch((e) => {
            if (!S.uploads.includes(item)) S.uploads.splice(Math.min(idx, S.uploads.length), 0, item);
            window.say?.(e.message || 'Delete failed'); window.render?.();
          });
      },
    });
  };
  if (row && !reducedMotion()) {
    gsap.to(row, { opacity: 0, x: 24, duration: 0.3, ease: 'power2.in', overwrite: 'auto', onComplete: doDelete });
  } else {
    doDelete();
  }
}

/* ---------- Apple-style navbar: expanding header search ----------
   The header search (views.js render(), .hd-search) expands from a round
   icon into a pill input with a spring width (CSS). Typing runs the same
   team/student/ticket search as the palette and shows results in a
   popover under the input. Escape / the × button collapses it; blur
   collapses it only when the query is empty. Open state + query live on
   S (_hdSearchOpen/_hdSearchQuery) so a re-render (e.g. the 60s live
   refresh) preserves them and afterRender() below restores focus. */
const _hdEsc = (s) => (window.esc ? window.esc(s) : String(s ?? ''));
function hdSearchInput() { return document.getElementById('hdSearchInp'); }
function hdSearchQuery() {
  const S = window.S; if (!S) return [];
  const q = (S._hdSearchQuery || '').toLowerCase().trim();
  if (!q) return [];
  const role = S.user?.role;
  return [
    ...S.teams.filter((t) => (t.id + t.name).toLowerCase().includes(q)).map((t) => ['Team', `${t.id} · ${t.name}`, role === 'student' ? 'team' : role === 'mentor' ? 'mentor_teams' : 'adm_teams']),
    ...S.students.filter((s) => (s.name + s.id).toLowerCase().includes(q)).map((s) => ['Student', `${s.name} · ${s.id}`, role === 'admin' ? 'adm_students' : 'home']),
    ...S.tickets.filter((t) => (t.id + t.title).toLowerCase().includes(q)).map((t) => ['Ticket', `${t.id} · ${t.title}`, role === 'student' ? 'tickets' : role === 'mentor' ? 'mentor_tickets' : 'adm_tickets']),
  ].slice(0, 8);
}
function hdSearchShow() {
  const S = window.S; const inp = hdSearchInput();
  document.querySelector('.pop.hd-search-pop')?.remove();
  if (!S || !inp) return;
  const q = (S._hdSearchQuery || '').trim();
  if (!q) return;
  const res = hdSearchQuery();
  const html = res.length
    ? res.map((x) => `<button class="mi" onclick="closeAll();hdSearchGo('${x[2]}')"><span class="tag">${x[0]}</span><span>${_hdEsc(x[1])}</span></button>`).join('')
    : '<div class="empty">No results found.</div>';
  const p = window.pop?.(html, inp);
  if (p) { p.classList.add('hd-search-pop'); p.style.minWidth = '280px'; }
}
export function hdSearchGo(route) {
  window.go?.(route);
  hdSearchClose();
}
export function hdSearchOpen() {
  const S = window.S; if (!S || S._hdSearchOpen) { hdSearchInput()?.focus(); return; }
  S._hdSearchOpen = true;
  window.render?.();
  requestAnimationFrame(() => {
    const inp = hdSearchInput();
    if (inp) { inp.focus(); const v = inp.value; try { inp.setSelectionRange(v.length, v.length); } catch (_) {} }
  });
}
export function hdSearchClose(clear = true) {
  const S = window.S; if (!S) return;
  S._hdSearchOpen = false;
  if (clear) S._hdSearchQuery = '';
  document.querySelector('.pop.hd-search-pop')?.remove();
  window.render?.();
}
function hdSearchInit() {
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('#bSearch')) { hdSearchOpen(); return; }
    if (e.target.closest?.('#bSearchX')) { hdSearchClose(); }
  });
  document.addEventListener('input', (e) => {
    if (e.target?.id !== 'hdSearchInp') return;
    const S = window.S; if (!S) return;
    S._hdSearchQuery = e.target.value;
    hdSearchShow();
  });
  document.addEventListener('focusin', (e) => {
    if (e.target?.id !== 'hdSearchInp') return;
    const S = window.S;
    if (S?._hdSearchOpen && (S._hdSearchQuery || '').trim()) hdSearchShow();
  });
  document.addEventListener('keydown', (e) => {
    const S = window.S;
    if (e.target?.id === 'hdSearchInp' && e.key === 'Enter') {
      e.preventDefault();
      const res = hdSearchQuery();
      if (res.length) { window.closeAll?.(); hdSearchGo(res[0][2]); }
      return;
    }
    if (e.key !== 'Escape' || !S?._hdSearchOpen) return;
    if (document.querySelector('.scrim')) return; // a modal owns this Escape
    hdSearchClose();
  });
  document.addEventListener('focusout', (e) => {
    const S = window.S;
    if (!S?._hdSearchOpen) return;
    const wrap = document.querySelector('.hd-search');
    if (!wrap || wrap.contains(e.relatedTarget)) return;
    setTimeout(() => {
      const S2 = window.S;
      if (!S2?._hdSearchOpen) return;
      const inp = hdSearchInput();
      if (inp && inp.value.trim()) return; // keep open while a query is typed
      if (document.querySelector('.hd-search')?.contains(document.activeElement)) return;
      hdSearchClose();
    }, 150);
  });
}

/* ---------- upload morph: idle -> uploading -> success -> idle ----------
   Wired into views.js handleDropFile() around the real api('/uploads')
   call: Start shows the lime progress fill easing toward 90% while the
   request is in flight; Done completes it to 100%, flashes the success
   (or failure) state, then restores the dropzone — the caller supplies
   the final label so the "Attached: …" text is never clobbered. The
   animated-undo delete flow is untouched (it hooks DELETE, not upload). */
export function motionUploadStart(dz) {
  if (!dz || dz.dataset.upState === 'uploading') return null;
  const label = dz.querySelector(':scope > div');
  const ctrl = { dz, origLabel: label ? label.innerHTML : null, bar: null, tween: null };
  dz.dataset.upState = 'uploading';
  dz.classList.add('up-uploading');
  const bar = document.createElement('div');
  bar.className = 'dz-progress';
  bar.innerHTML = '<i></i>';
  dz.append(bar);
  ctrl.bar = bar;
  if (label) label.textContent = 'Uploading…';
  const fill = bar.firstChild;
  if (reducedMotion()) { fill.style.width = '90%'; }
  else { ctrl.tween = gsap.to(fill, { width: '90%', duration: 2.4, ease: 'power2.out', overwrite: 'auto' }); }
  return ctrl;
}
export function motionUploadDone(dz, ok, ctrl, finalLabel) {
  if (!dz) return;
  const bar = ctrl?.bar || dz.querySelector('.dz-progress');
  const fill = bar?.firstChild;
  const finish = () => {
    if (!dz.isConnected) return;
    dz.classList.remove('up-uploading', 'up-done', 'up-fail');
    dz.querySelector('.dz-progress')?.remove();
    delete dz.dataset.upState;
    if (finalLabel != null) {
      const label = dz.querySelector(':scope > div');
      if (label) label.innerHTML = finalLabel;
    }
  };
  if (!bar || !fill) { finish(); return; }
  if (ctrl?.tween) ctrl.tween.kill();
  const label = dz.querySelector(':scope > div');
  if (ok) {
    dz.classList.add('up-done');
    if (label) label.textContent = '✓ Uploaded';
  } else {
    dz.classList.add('up-fail');
    if (label) label.textContent = 'Upload failed — try again';
    if (finalLabel == null) {
      setTimeout(() => {
        if (!dz.isConnected) return;
        const l = dz.querySelector(':scope > div');
        if (l && ctrl?.origLabel != null) l.innerHTML = ctrl.origLabel;
      }, 1400);
    }
  }
  if (reducedMotion()) { fill.style.width = '100%'; setTimeout(finish, ok ? 900 : 1400); return; }
  gsap.to(fill, { width: '100%', duration: ok ? 0.35 : 0.2, ease: 'power2.out', overwrite: 'auto', onComplete: () => setTimeout(finish, ok ? 900 : 1400) });
}

/* ---------- after-render sweep (#02, #03, #11) ---------- */
let _sweepQueued = false;
function afterRender() {
  layoutSegs();
  runCounters();
  setupTaskDrag();
  // Header search: a re-render (e.g. the 60s live refresh) replaces the
  // input and drops focus to <body> — restore it, caret at the end.
  const S = window.S;
  if (S?._hdSearchOpen && document.activeElement === document.body) {
    const inp = document.getElementById('hdSearchInp');
    if (inp) { inp.focus(); const v = inp.value; try { inp.setSelectionRange(v.length, v.length); } catch (_) {} }
  }
}
function scheduleSweep() {
  if (_sweepQueued) return;
  _sweepQueued = true;
  requestAnimationFrame(() => { _sweepQueued = false; afterRender(); });
}

/* ---------- init ---------- */
export function initMotion() {
  if (_inited) return;
  _inited = true;
  injectSpotlightCss();
  window.__motionOnModal = modalOpened;
  window.__motionOnDrawer = drawerOpened;

  // #01 press, #05 magnetic, #06 spotlight (delegated, survive render()).
  document.addEventListener('pointerdown', pressDown);
  document.addEventListener('pointerup', pressUp);
  document.addEventListener('pointercancel', pressUp);
  document.addEventListener('pointermove', (e) => { magnetMove(e); spotMove(e); });
  document.addEventListener('pointerout', (e) => { magnetOut(e); spotOut(e); });

  // #04 + #10 (capture phase: state before the inline handler changes DOM).
  document.addEventListener('click', captureClick, true);
  // #07b: rail plus morphs back when its popover closes.
  document.addEventListener('click', (e) => {
    if (e.target.closest?.('.rail button[data-r="plus"]')) setTimeout(morphRailPlus, 0);
    else if (!e.target.closest?.('.pop')) morphRailPlus();
  });

  // #08: icon-button labels on hover (fine pointer) / focus-visible.
  // The header-search × lives inside the expanded input; its label
  // would float over the typed query, so it is excluded here.
  document.addEventListener('mouseover', (e) => {
    if (!finePointer()) return;
    const el = e.target.closest?.('.ib, .rb');
    if (el && !el.closest('.rail') && !el.closest('.hd-search-x')) ibShow(el);
  });
  document.addEventListener('mouseout', (e) => {
    const el = e.target.closest?.('.ib, .rb');
    if (el && !el.contains(e.relatedTarget)) ibHide();
  });
  document.addEventListener('focusin', (e) => {
    const el = e.target.closest?.('.ib, .rb');
    if (el && el.matches(':focus-visible') && !el.closest('.rail') && !el.closest('.hd-search-x')) ibShow(el);
  });
  document.addEventListener('focusout', ibHide);
  document.addEventListener('scroll', ibHide, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ibHide(); });

  // #11 drag-and-drop (delegated; drag events bubble).
  document.addEventListener('dragstart', dragStart);
  document.addEventListener('dragover', dragOver);
  document.addEventListener('drop', dropCommit);
  document.addEventListener('dragend', dragEnd);

  // Re-run the sweep after every render (render() replaces #shell/#app).
  new MutationObserver(scheduleSweep).observe(document.body, { childList: true, subtree: true });
  // Apple-style navbar: expanding header search (listeners are delegated).
  hdSearchInit();
  afterRender();
}
