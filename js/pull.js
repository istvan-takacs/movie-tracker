// Pull down to refresh, for a page that scrolls the window (Home). A touch
// that starts at the very top and moves down drags a round indicator out from
// under the status bar; letting go past the threshold runs `onRefresh`.
// Sideways drags (the poster rails) and touches in sheets are left alone.

const SLOP = 10;        // px of finger travel before deciding it is a pull
const RESIST = 0.5;     // the indicator moves half as far as the finger
const THRESHOLD = 72;   // indicator travel that arms a refresh
const MAX = 112;        // indicator travel never goes past this
const RESTING = 64;     // where the indicator waits while refreshing

const ARROW = '<svg class="pull-arrow" width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M12 5v14M6 13l6 6 6-6"/></svg>';

/** Returns a cleanup function. `onRefresh` may return a promise; the indicator spins until it settles. */
export function pullToRefresh(onRefresh, { label = 'Checking for new dates' } = {}) {
    const el = document.createElement('div');
    el.className = 'pull';
    el.innerHTML = `${ARROW}<span class="pull-spin" aria-hidden="true"></span><span class="visually-hidden" role="status"></span>`;
    document.body.append(el);
    const live = el.querySelector('[role=status]');

    let startX = 0, startY = 0, tracking = false, pulling = false, dist = 0, busy = false;

    const show = (d, { animate = false } = {}) => {
        dist = d;
        el.classList.toggle('animate', animate);
        el.style.setProperty('--pull', `${d}px`);
        el.style.setProperty('--turn', `${Math.min(1, d / THRESHOLD) * 180}deg`);
        el.classList.toggle('armed', d >= THRESHOLD);
        el.classList.toggle('shown', d > 0 || busy);
    };

    const blocked = () => busy || window.scrollY > 0 || document.body.classList.contains('sheet-open');

    function onStart(e) {
        tracking = false; pulling = false;
        if (e.touches.length !== 1 || blocked()) return;
        tracking = true;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
    }

    function onMove(e) {
        if (!tracking) return;
        const t = e.touches[0];
        const dx = t.clientX - startX, dy = t.clientY - startY;
        if (!pulling) {
            if (Math.abs(dx) > SLOP && Math.abs(dx) > dy) { tracking = false; return; } // a sideways drag
            if (dy < -SLOP / 2 || window.scrollY > 0) { tracking = false; return; }     // scrolling down the page
            if (dy < SLOP) return;
            pulling = true;
            startY = t.clientY; // measure from here, so the indicator does not jump by the slop
        }
        if (e.cancelable) e.preventDefault(); // stop the page bouncing while we pull
        show(Math.max(0, Math.min(MAX, (t.clientY - startY) * RESIST)));
    }

    async function onEnd() {
        if (!tracking) return;
        tracking = false;
        if (!pulling) return;
        pulling = false;
        if (dist < THRESHOLD) { show(0, { animate: true }); return; }
        busy = true;
        el.classList.add('busy');
        show(RESTING, { animate: true });
        live.textContent = `${label}…`;
        try { await onRefresh(); } catch (e) { console.warn('[pull]', e); }
        busy = false;
        el.classList.remove('busy');
        live.textContent = '';
        show(0, { animate: true });
    }

    window.addEventListener('touchstart', onStart, { passive: true });
    window.addEventListener('touchmove', onMove, { passive: false });
    window.addEventListener('touchend', onEnd);
    window.addEventListener('touchcancel', onEnd);
    return () => {
        window.removeEventListener('touchstart', onStart);
        window.removeEventListener('touchmove', onMove);
        window.removeEventListener('touchend', onEnd);
        window.removeEventListener('touchcancel', onEnd);
        el.remove();
    };
}
