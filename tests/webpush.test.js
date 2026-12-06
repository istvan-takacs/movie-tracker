import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encryptPayload, importVapidKey, vapidAuthorization } from '../worker/src/webpush.js';
import { b64urlEncode, b64urlDecode } from '../worker/src/jwt.js';

const te = new TextEncoder();
const subtle = crypto.subtle;
async function hmac(key, data) {
    return new Uint8Array(await subtle.sign('HMAC', await subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']), data));
}
const cat = (...a) => { const o = new Uint8Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };

// The browser's side of RFC 8291, to check the Worker's output decrypts.
async function decrypt(body, ua, authSecret) {
    const salt = body.slice(0, 16);
    const idlen = body[20];
    const asPublic = body.slice(21, 21 + idlen);
    const ct = body.slice(21 + idlen);
    const uaPublic = new Uint8Array(await subtle.exportKey('raw', ua.publicKey));
    const asKey = await subtle.importKey('raw', asPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    const ecdh = new Uint8Array(await subtle.deriveBits({ name: 'ECDH', public: asKey }, ua.privateKey, 256));
    const prkKey = await hmac(authSecret, ecdh);
    const ikm = await hmac(prkKey, cat(te.encode('WebPush: info\0'), uaPublic, asPublic, new Uint8Array([1])));
    const prk = await hmac(salt, ikm);
    const cek = (await hmac(prk, cat(te.encode('Content-Encoding: aes128gcm\0'), new Uint8Array([1])))).slice(0, 16);
    const nonce = (await hmac(prk, cat(te.encode('Content-Encoding: nonce\0'), new Uint8Array([1])))).slice(0, 12);
    const plain = new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv: nonce }, await subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt']), ct));
    assert.equal(plain[plain.length - 1], 2, 'last record delimiter');
    return new TextDecoder().decode(plain.slice(0, -1));
}

test('notification payloads decrypt on the receiving side', async () => {
    const ua = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
    const authSecret = crypto.getRandomValues(new Uint8Array(16));
    const sub = { p256dh: b64urlEncode(new Uint8Array(await subtle.exportKey('raw', ua.publicKey))), auth: b64urlEncode(authSecret) };
    const msg = JSON.stringify({ title: 'Kingfisher is in cinemas', body: 'Tap to see where to watch it.' });
    const body = await encryptPayload(msg, sub);
    assert.equal(new DataView(body.buffer).getUint32(16), 4096);
    assert.equal(await decrypt(body, ua, authSecret), msg);
});

test('VAPID authorization is a valid ES256 token for the push service origin', async () => {
    const kp = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const publicKey = b64urlEncode(new Uint8Array(await subtle.exportKey('raw', kp.publicKey)));
    const d = (await subtle.exportKey('jwk', kp.privateKey)).d;
    const key = await importVapidKey(publicKey, d);
    const header = await vapidAuthorization('https://web.push.apple.com/abc/def', { publicKey, key, subject: 'https://example.test/' }, Date.UTC(2026, 11, 6));
    const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    assert.ok(m);
    const claims = JSON.parse(new TextDecoder().decode(b64urlDecode(m[2])));
    assert.equal(claims.aud, 'https://web.push.apple.com');
    assert.equal(m[4], publicKey);
    const ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, kp.publicKey, b64urlDecode(m[3]), te.encode(`${m[1]}.${m[2]}`));
    assert.ok(ok);
});
