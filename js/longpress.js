// Long-press a poster (a title link with a poster in it) to add the title to
// your watchlist, or take it off, without opening it. Touch and pen only: a
// mouse keeps ordinary clicks. The click that follows a long press is swallowed,
// so the title page does not open as well.

const HOLD = 480;  // ms before a press counts as long
const SLOP = 10;   // px a finger may wander before it counts as a scroll

/** `onHold(key, link)` runs when a press completes. Returns a cleanup function. */
export function initLongPress(root, onHold) {
    let timer = null, link = null, x = 0, y = 0, swallowUntil = 0;

    const cancel = () => {
        clearTimeout(timer);
        timer = null;
        link?.classList.remove('holding');
        link = null;
    };

    function onDown(e) {
        cancel();
        if (e.pointerType === 'mouse' || !e.isPrimary) return;
        const a = e.target.closest('a[href^="#/title/"]');
        if (!a || !root.contains(a) || !a.querySelector('.poster') || e.target.closest('button')) return;
        const key = a.getAttribute('href').slice('#/title/'.length);
        if (!/^(movie|tv)_\d+$/.test(key)) return;
        link = a; x = e.clientX; y = e.clientY;
        a.classList.add('holding');
        timer = setTimeout(() => {
            const held = link;
            cancel();
            swallowUntil = Date.now() + 1000;
            held.classList.remove('held');
            void held.offsetWidth; // restart the animation when held twice in a row
            held.classList.add('held');
            setTimeout(() => held.classList.remove('held'), 400);
            navigator.vibrate?.(12);
            onHold(key, held);
        }, HOLD);
    }

    function onMove(e) {
        if (timer && Math.hypot(e.clientX - x, e.clientY - y) > SLOP) cancel();
    }

    // capture, so it runs before the view's own click handlers and the side panel's
    function onClick(e) {
        if (Date.now() > swallowUntil) return;
        if (!e.target.closest?.('a[href^="#/title/"]')) return;
        swallowUntil = 0;
        e.preventDefault();
        e.stopPropagation();
    }

    function onMenu(e) {
        // Android shows a link menu on long press; the hold has done its job instead
        if (link || Date.now() < swallowUntil) e.preventDefault();
    }

    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', cancel);
    root.addEventListener('pointercancel', cancel);
    root.addEventListener('click', onClick, true);
    root.addEventListener('contextmenu', onMenu);
    window.addEventListener('scroll', cancel, { passive: true, capture: true });
    return () => {
        cancel();
        root.removeEventListener('pointerdown', onDown);
        root.removeEventListener('pointermove', onMove);
        root.removeEventListener('pointerup', cancel);
        root.removeEventListener('pointercancel', cancel);
        root.removeEventListener('click', onClick, true);
        root.removeEventListener('contextmenu', onMenu);
        window.removeEventListener('scroll', cancel, { capture: true });
    };
}
