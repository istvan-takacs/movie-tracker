// Release reminders on this device: the private calendar link and push
// notifications. The Worker (worker/) serves the calendar and sends them.

import { store } from './store.js';
import { workerUrl, vapidPublicKey } from './config.js';
import { session } from './session.js';

const b64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function sha256Hex(s) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Reminders need lists saved online (the Worker reads them) and a deployed Worker. */
export const remindersAvailable = () => session.mode === 'firebase' && !!workerUrl && !!store.backend?.setShared;

// ─── Calendar ───────────────────────────────────────────────────────

export function calendarUrl() {
    const t = store.settings.calendarToken;
    return t ? `${workerUrl}/cal/${t}.ics` : null;
}
export const webcalUrl = (url) => url.replace(/^https?:/, 'webcal:');

let making = null; // the link being made, shared so a tap meanwhile does not make a second one

/** Makes the private calendar link if there is none yet. Returns its https address. */
export async function ensureCalendar() {
    if (store.settings.calendarToken) return calendarUrl();
    making ??= makeCalendar().finally(() => { making = null; });
    return making;
}

async function makeCalendar() {
    // offline, Firestore would wait without an answer; say so instead
    if (navigator.onLine === false) throw new Error('offline');
    const uid = store.uid;
    const token = b64url(crypto.getRandomValues(new Uint8Array(32)));
    await store.backend.setShared(`calendars/${token}`, { uid, createdAt: new Date().toISOString() });
    if (store.uid !== uid) throw new Error('signed in to another account meanwhile');
    store.saveSettings({ calendarToken: token });
    return calendarUrl();
}

/** A new link; the old one stops working. */
export async function replaceCalendar() {
    const old = store.settings.calendarToken;
    store.saveSettings({ calendarToken: null });
    if (old) await store.backend.removeShared(`calendars/${old}`).catch(() => null);
    return ensureCalendar();
}

// ─── Notifications ──────────────────────────────────────────────────

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** 'ok' | 'install' (iPhone, not on the Home Screen) | 'unsupported' | 'denied' | 'unconfigured' */
export function pushState() {
    if (!remindersAvailable() || !vapidPublicKey) return 'unconfigured';
    if (isIos() && !isStandalone()) return 'install';
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    return 'ok';
}

export async function deviceSubscription() {
    if (!('serviceWorker' in navigator)) return null;
    const reg = await navigator.serviceWorker.getRegistration();
    return (await reg?.pushManager?.getSubscription()) || null;
}

/** Asks for permission (call straight from a tap) and registers this device. */
export async function enableNotifications() {
    const permission = await Notification.requestPermission();
    if (permission !== 'granted') return permission;
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription())
        || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64url(vapidPublicKey) });
    const { endpoint, keys } = sub.toJSON();
    await store.backend.setShared(`pushSubscriptions/${await sha256Hex(endpoint)}`, {
        uid: store.uid, endpoint, p256dh: keys.p256dh, auth: keys.auth,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        createdAt: new Date().toISOString(),
    });
    return 'granted';
}

export async function disableNotifications() {
    const sub = await deviceSubscription();
    if (!sub) return;
    await store.backend.removeShared(`pushSubscriptions/${await sha256Hex(sub.endpoint)}`).catch(() => null);
    await sub.unsubscribe().catch(() => null);
}

/** Asks the Worker to send a test notification to this account's devices. */
export async function sendTestNotification() {
    const token = await session.idToken?.();
    const res = await fetch(`${workerUrl}/push/test`, { method: 'POST', headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error(`worker_${res.status}`);
    return res.json();
}
