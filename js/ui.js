// Small DOM helpers shared by every view: safe HTML templating, icons,
// posters, toasts with Undo, bottom sheets and morph() (ported from Book Tracker).

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Raw HTML that `html` must not escape (only for markup we built). */
export class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);

/** Tagged template: interpolations are escaped unless wrapped in raw() or are arrays of Raw. */
/** Only http(s) links from data; anything else (javascript:, data:) becomes inert. */
export function safeUrl(u) {
    try { const url = new URL(u, location.href); return /^https?:$/.test(url.protocol) ? url.href : '#'; } catch { return '#'; }
}

export function html(strings, ...vals) {
    let out = strings[0];
    vals.forEach((v, i) => {
        if (v instanceof Raw) out += v.s;
        else if (Array.isArray(v)) out += v.map((x) => (x instanceof Raw ? x.s : esc(x))).join('');
        else if (v === false || v == null) out += '';
        else out += esc(v);
        out += strings[i + 1];
    });
    return raw(out);
}

// Filled icons (Marquee style). Paths are 24×24.
const PATHS = {
    home: '<path fill="currentColor" d="M12 2.5 2.5 10.4V21h7v-6.5h5V21h7V10.4z"/>',
    discover: '<g fill="currentColor"><rect x="6" y="2.5" width="12" height="19" rx="2"/><rect x="1.5" y="6" width="3" height="12" rx="1"/><rect x="19.5" y="6" width="3" height="12" rx="1"/></g>',
    search: '<g fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.5-4.5"/></g>',
    lists: '<path fill="currentColor" d="M5 2.5h14v19l-7-4.6-7 4.6z"/>',
    stats: '<g fill="currentColor"><rect x="3" y="11" width="4.5" height="10" rx="1"/><rect x="9.75" y="4" width="4.5" height="17" rx="1"/><rect x="16.5" y="13.5" width="4.5" height="7.5" rx="1"/></g>',
    settings: '<g fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/></g>',
    back: '<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M15 5l-7 7 7 7"/>',
    next: '<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M9 5l7 7-7 7"/>',
    close: '<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M6 6l12 12M18 6 6 18"/>',
    check: '<path fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="M5 12.5l4.5 4.5L19 7.5"/>',
    later: '<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M12 5v14M6 13l6 6 6-6"/>',
    play: '<path fill="currentColor" d="M7 4.5v15l12-7.5z"/>',
    more: '<g fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></g>',
    share: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M12 3v12M7.5 7.5 12 3l4.5 4.5M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>',
    sort: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M7 4v16M3 16l4 4 4-4M17 20V4M13 8l4-4 4 4"/>',
    filter: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M4 6h16M7 12h10M10 18h4"/>',
    offline: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" d="M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M3 3l18 18"/>',
    store: '<path fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" d="M4 8h16l-1 12H5zM8 8V6a4 4 0 0 1 8 0v2"/>',
    plus: '<path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" d="M12 5v14M5 12h14"/>',
};

export function icon(name, size = 22, label = null) {
    const a11y = label ? `role="img" aria-label="${esc(label)}"` : 'aria-hidden="true"';
    return raw(`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" ${a11y}>${PATHS[name] || ''}</svg>`);
}

/** Poster URLs that have loaded once: they fade in the first time only, so re-renders never blink. */
export const loadedPosters = new Set();
if (typeof document !== 'undefined') {
    document.addEventListener('load', (e) => {
        const img = e.target;
        if (img?.tagName === 'IMG' && img.parentElement?.classList.contains('poster')) {
            img.classList.add('ready');
            loadedPosters.add(img.getAttribute('src'));
        }
    }, true);
}

const COLOURS = ['#2f5d62', '#6b3e5e', '#3d5a80', '#7a3b2e', '#4a3f6b', '#26303f', '#1f4e5f', '#556b3a', '#2e4a3a', '#7a5c24', '#2c4d6b', '#8a4b3a'];
export function hash(s) { let h = 0; for (const c of s || '') h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); }

/** A stable colour for a title: generated posters and the header tint. */
export function titleColour(meta) {
    return COLOURS[hash((meta?.title || 'Untitled') + (meta?.year || '')) % COLOURS.length];
}

export const img = (path, size = 'w342') => (path ? `https://image.tmdb.org/t/p/${size}${path}` : null);

/** A poster image, with the title in condensed capitals underneath while it loads or if it fails. */
export function poster(meta, { size = 'w342', label = false, cls = '' } = {}) {
    const title = meta?.title || 'Untitled';
    const src = img(meta?.posterPath, size);
    const a11y = label ? `role="img" aria-label="${esc('Poster of ' + title)}"` : 'aria-hidden="true"';
    const ready = src && loadedPosters.has(src) ? ' class="ready"' : '';
    return html`<span class="poster ${cls}" style="--poster-bg:${titleColour(meta)}" ${raw(a11y)}><span class="poster-title">${title}</span>${src ? html`<img src="${src}" alt=""${raw(ready)} loading="lazy" decoding="async" onerror="this.remove()">` : ''}</span>`;
}

/** A dot and label, green for your services. */
export function where(w) {
    if (!w?.label) return '';
    return html`<span class="where${w.mine ? ' mine' : ''}"><span class="dot" aria-hidden="true"></span>${w.label}</span>`;
}

/** The ticket stub: dashed accent edge with two notches. */
export function ticket(text, cls = '') {
    return html`<span class="ticket ${cls}">${text}</span>`;
}

// ─── Toasts ──────────────────────────────────────────────────────────
// One toast at a time. A toast with Undo stays 6 seconds, others 4. A mouse
// pointing at it, or keyboard focus inside it, pauses the timer; a touch does
// not (on a phone it used to pause it for good). Close it with the × or by
// swiping it sideways. When a newer toast replaces it, its Undo is kept as
// `lastUndo` for 10 minutes.
let toastTimer = null;
let current = null;
export const lastUndo = { message: null, run: null, at: 0 };

export function toast(message, { undo = null, duration = null } = {}) {
    const host = document.getElementById('toast');
    clearTimeout(toastTimer);
    if (current?.undo && !current.used) Object.assign(lastUndo, { message: current.message, run: current.undo, at: Date.now() });
    const entry = { message, undo, used: false };
    current = entry;
    if (undo) Object.assign(lastUndo, { message, run: undo, at: Date.now() });
    const ms = duration ?? (undo ? 6000 : 4000);
    host.innerHTML = html`<span class="toast-msg">${message}</span>${undo ? html`<button type="button" class="toast-undo">Undo</button>` : ''}<button type="button" class="toast-close" aria-label="Dismiss">${icon('close', 18)}</button>`.toString();
    host.hidden = false;
    host.style.transform = ''; host.style.opacity = '';
    host.classList.remove('dragging');
    requestAnimationFrame(() => host.classList.add('show'));
    const hide = () => {
        if (current !== entry) return;
        host.classList.remove('show', 'dragging');
        host.style.transform = ''; host.style.opacity = '';
        toastTimer = setTimeout(() => { if (current === entry) host.hidden = true; }, 250);
    };
    const start = () => { clearTimeout(toastTimer); toastTimer = setTimeout(hide, ms); };
    host.onpointerenter = (e) => { if (e.pointerType === 'mouse') clearTimeout(toastTimer); };
    host.onpointerleave = (e) => { if (e.pointerType === 'mouse' && current === entry) start(); };
    host.onfocusin = () => clearTimeout(toastTimer);
    host.onfocusout = () => { if (current === entry) start(); };
    host.querySelector('.toast-close').onclick = () => { clearTimeout(toastTimer); hide(); };
    if (undo) {
        host.querySelector('.toast-undo').onclick = async () => {
            entry.used = true;
            if (lastUndo.run === undo) Object.assign(lastUndo, { message: null, run: null, at: 0 });
            clearTimeout(toastTimer);
            hide();
            await undo();
        };
    }
    // swipe sideways (or down) to dismiss
    let sx = null, sy = 0, moved = 0;
    host.onpointerdown = (e) => { if (e.target.closest('button')) return; sx = e.clientX; sy = e.clientY; moved = 0; host.setPointerCapture?.(e.pointerId); };
    host.onpointermove = (e) => {
        if (sx == null) return;
        const dx = e.clientX - sx, dy = Math.max(0, e.clientY - sy);
        moved = Math.max(Math.abs(dx), dy);
        if (moved < 6) return;
        clearTimeout(toastTimer);
        host.classList.add('dragging');
        host.style.transform = Math.abs(dx) >= dy ? `translateX(${dx}px)` : `translateY(${dy}px)`;
        host.style.opacity = String(Math.max(0.2, 1 - moved / 200));
    };
    host.onpointerup = host.onpointercancel = () => {
        if (sx == null) return;
        sx = null;
        host.classList.remove('dragging');
        if (moved > 60) { hide(); return; }
        host.style.transform = ''; host.style.opacity = '';
        if (moved >= 6) start();
    };
    start();
}

/** Run the most recent Undo that is still available (within 10 minutes). */
export async function runLastUndo() {
    if (!lastUndo.run || Date.now() - lastUndo.at > 10 * 60000) return false;
    const fn = lastUndo.run;
    Object.assign(lastUndo, { message: null, run: null, at: 0 });
    await fn();
    return true;
}

// ─── Bottom sheets ───────────────────────────────────────────────────
let sheetCleanup = null;

/** Opens a sheet. `render(close)` returns {html, mount(el)}. Drag the handle or tap outside to close. */
export function openSheet({ label, content, mount, onClose, tall = false }) {
    closeSheet();
    // focus returns to whatever opened the sheet; the page behind can't be reached
    const opener = document.activeElement;
    const app = document.querySelector('.app');
    const host = document.getElementById('sheet-host');
    host.innerHTML = html`<div class="sheet-backdrop" data-close></div><section class="sheet${tall ? ' sheet-tall' : ''}" role="dialog" aria-modal="true" aria-label="${label}"><button type="button" class="sheet-handle" aria-label="Close" data-close></button><div class="sheet-body">${content}</div></section>`.toString();
    host.hidden = false;
    document.body.classList.add('sheet-open');
    if (app) app.inert = true;
    const sheet = host.querySelector('.sheet');
    requestAnimationFrame(() => host.classList.add('show'));
    const close = () => closeSheet();
    host.querySelectorAll('[data-close]').forEach((el) => el.addEventListener('click', close));
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);

    // drag the sheet down to dismiss
    let startY = null, dy = 0;
    const handle = sheet.querySelector('.sheet-handle');
    const down = (e) => { startY = e.touches ? e.touches[0].clientY : e.clientY; dy = 0; sheet.style.transition = 'none'; };
    const move = (e) => {
        if (startY == null) return;
        dy = Math.max(0, (e.touches ? e.touches[0].clientY : e.clientY) - startY);
        sheet.style.transform = `translateY(${dy}px)`;
    };
    const up = () => {
        if (startY == null) return;
        sheet.style.transition = '';
        sheet.style.transform = '';
        if (dy > 90) close();
        startY = null;
    };
    handle.addEventListener('touchstart', down, { passive: true });
    handle.addEventListener('pointerdown', down);
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('pointermove', move);
    window.addEventListener('touchend', up);
    window.addEventListener('pointerup', up);

    sheetCleanup = () => {
        document.removeEventListener('keydown', onKey);
        window.removeEventListener('touchmove', move);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('touchend', up);
        window.removeEventListener('pointerup', up);
        if (app) app.inert = false;
        if (opener?.isConnected && typeof opener.focus === 'function') opener.focus({ preventScroll: true });
        onClose?.();
    };
    const body = sheet.querySelector('.sheet-body');
    mount?.(body, close);
    sheet.querySelector('button:not(.sheet-handle), input, select, textarea, a')?.focus({ preventScroll: true });
    return close;
}

export function closeSheet() {
    const host = document.getElementById('sheet-host');
    if (!host || host.hidden) return;
    const cleanup = sheetCleanup;
    sheetCleanup = null;
    host.classList.remove('show');
    document.body.classList.remove('sheet-open');
    setTimeout(() => { if (!host.classList.contains('show')) { host.hidden = true; host.innerHTML = ''; } }, 220);
    cleanup?.();
}

/** Delegated handler: elements with data-action="name" call handlers[name](el, event). */
export function delegate(root, handlers, events = ['click']) {
    const listeners = events.map((type) => {
        const fn = (e) => {
            const el = e.target.closest('[data-action]');
            if (!el || !root.contains(el)) return;
            const actions = (el.dataset.on || 'click').split(' ');
            if (!actions.includes(type)) return;
            const h = handlers[el.dataset.action];
            if (h) { if (type === 'click' && el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault(); h(el, e); }
        };
        root.addEventListener(type, fn);
        return [type, fn];
    });
    return () => listeners.forEach(([t, fn]) => root.removeEventListener(t, fn));
}

/** "Ines Vahl" → "IV" (avatars without a photo). */
export function initials(name, fallback = '') {
    const parts = String(name || '').split(/\s+/).filter(Boolean);
    return parts.length ? parts.map((p) => p[0]).slice(0, 2).join('').toUpperCase() : fallback;
}

export function plural(n, one, many = one + 's') {
    return `${n} ${n === 1 ? one : many}`;
}

export function fmtNumber(n) {
    return n == null ? '' : Number(n).toLocaleString('en-GB');
}

// ─── Updating the page in place ──────────────────────────────────────
// Re-rendering by replacing innerHTML recreates every element, so cover
// images blink, focus and scroll jump. morph() applies only the differences
// to the existing DOM: unchanged images, inputs and text stay untouched.

function sameNode(a, b) {
    if (a.nodeType !== b.nodeType) return false;
    if (a.nodeType !== 1) return true;
    return a.tagName === b.tagName && (a.tagName !== 'IMG' || a.getAttribute('src') === b.getAttribute('src'));
}

function patchAttributes(from, to) {
    for (const { name } of [...from.attributes]) {
        if (!to.hasAttribute(name)) {
            // a loaded poster keeps its "ready" class
            if (from.tagName === 'IMG' && name === 'class' && from.classList.contains('ready')) continue;
            from.removeAttribute(name);
        }
    }
    for (const { name, value } of [...to.attributes]) {
        if (from.getAttribute(name) === value) continue;
        if (from.tagName === 'IMG' && name === 'class' && from.classList.contains('ready')) { from.setAttribute(name, value); from.classList.add('ready'); continue; }
        from.setAttribute(name, value);
    }
}

function patchFormValue(from, to) {
    if (document.activeElement === from) return; // never fight the reader's typing
    if (from.tagName === 'INPUT') {
        if (from.type === 'checkbox' || from.type === 'radio') from.checked = to.hasAttribute('checked');
        else if (from.value !== (to.getAttribute('value') ?? '')) from.value = to.getAttribute('value') ?? '';
    } else if (from.tagName === 'TEXTAREA') {
        if (from.value !== to.value) from.value = to.value;
    } else if (from.tagName === 'SELECT') {
        const i = [...to.options].findIndex((o) => o.hasAttribute('selected'));
        if (i >= 0 && from.selectedIndex !== i) from.selectedIndex = i;
    }
}

const keyOf = (n) => (n?.nodeType === 1 ? n.getAttribute('data-k') : null);

function patchChildren(from, to) {
    const next = [...to.childNodes];
    let i = 0;
    for (; i < next.length; i++) {
        const want = next[i];
        // Rows marked data-k="book key" are matched by key, not position, so
        // adding a book at the top of a list moves the existing rows (and
        // their loaded covers) instead of rebuilding every one below it.
        const k = keyOf(want);
        if (k && keyOf(from.childNodes[i]) !== k) {
            const match = [...from.childNodes].slice(i + 1).find((c) => keyOf(c) === k);
            if (match) from.insertBefore(match, from.childNodes[i]);
        }
        const have = from.childNodes[i];
        if (!have) { from.appendChild(want); continue; }
        if (!sameNode(have, want)) { from.replaceChild(want, have); continue; }
        if (have.nodeType !== 1) {
            if (have.nodeValue !== want.nodeValue) have.nodeValue = want.nodeValue;
            continue;
        }
        patchAttributes(have, want);
        if (have.tagName === 'IMG') continue;
        if (have.tagName === 'TEXTAREA') { patchFormValue(have, want); continue; }
        if (have.tagName !== 'INPUT') patchChildren(have, want);
        if (/^(INPUT|SELECT)$/.test(have.tagName)) patchFormValue(have, want);
    }
    while (from.childNodes.length > next.length) from.removeChild(from.lastChild);
}

/** Make `el`'s contents match `markup` while keeping unchanged nodes. */
export function morph(el, markup) {
    const tpl = document.createElement('template');
    tpl.innerHTML = String(markup);
    patchChildren(el, tpl.content);
}
