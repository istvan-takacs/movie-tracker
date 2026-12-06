// Web Push without libraries: payload encryption (RFC 8291, aes128gcm) and
// VAPID signing (RFC 8292), on WebCrypto (Workers runtime and Node 20+).

import { b64urlEncode, b64urlDecode } from './jwt.js';

const te = new TextEncoder();

function concat(...parts) {
    const arrays = parts.map((p) => (p instanceof Uint8Array ? p : Uint8Array.from(p)));
    const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
    let i = 0;
    for (const a of arrays) { out.set(a, i); i += a.length; }
    return out;
}

async function hmac(key, data) {
    const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return new Uint8Array(await crypto.subtle.sign('HMAC', k, data));
}

/**
 * Encrypts `payload` (string) for one subscription's keys. `salt` and
 * `serverKeys` are injectable for tests; normally they are fresh each time.
 */
export async function encryptPayload(payload, { p256dh, auth }, { salt = crypto.getRandomValues(new Uint8Array(16)), serverKeys = null } = {}) {
    const uaPublic = b64urlDecode(p256dh);
    const authSecret = b64urlDecode(auth);
    const kp = serverKeys || await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const asPublic = new Uint8Array(await crypto.subtle.exportKey('raw', kp.publicKey));
    const uaKey = await crypto.subtle.importKey('raw', uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const ecdh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, kp.privateKey, 256));
    const prkKey = await hmac(authSecret, ecdh);
    const ikm = await hmac(prkKey, concat(te.encode('WebPush: info\0'), uaPublic, asPublic, [1]));
    const prk = await hmac(salt, ikm);
    const cek = (await hmac(prk, concat(te.encode('Content-Encoding: aes128gcm\0'), [1]))).slice(0, 16);
    const nonce = (await hmac(prk, concat(te.encode('Content-Encoding: nonce\0'), [1]))).slice(0, 12);
    const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
    const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(te.encode(payload), [2])));
    const rs = 4096;
    const header = concat(salt, [(rs >>> 24) & 255, (rs >>> 16) & 255, (rs >>> 8) & 255, rs & 255], [asPublic.length], asPublic);
    return concat(header, ciphertext);
}

/** The VAPID private key: base64url `d`, with x and y taken from the public key. */
export function importVapidKey(publicKey, privateKey) {
    const pub = b64urlDecode(publicKey);
    if (pub.length !== 65 || pub[0] !== 4) throw new Error('bad_vapid_public_key');
    const jwk = { kty: 'EC', crv: 'P-256', d: privateKey, x: b64urlEncode(pub.slice(1, 33)), y: b64urlEncode(pub.slice(33)), ext: true };
    return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
}

export async function vapidAuthorization(endpoint, { publicKey, key, subject }, now = Date.now()) {
    const header = b64urlEncode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
    const claims = b64urlEncode(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject }));
    const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(`${header}.${claims}`));
    return `vapid t=${header}.${claims}.${b64urlEncode(sig)}, k=${publicKey}`;
}

/** Sends one notification. Returns the push service's status (404 or 410: the subscription is gone). */
export async function sendPush(subscription, message, vapid, { fetchImpl = fetch, now = Date.now(), ttl = 24 * 3600 } = {}) {
    const body = await encryptPayload(JSON.stringify(message), subscription);
    const res = await fetchImpl(subscription.endpoint, {
        method: 'POST',
        headers: {
            authorization: await vapidAuthorization(subscription.endpoint, vapid, now),
            'content-encoding': 'aes128gcm',
            'content-type': 'application/octet-stream',
            ttl: String(ttl),
            urgency: 'normal',
        },
        body,
    });
    return res.status;
}
