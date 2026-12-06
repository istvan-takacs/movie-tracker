// The Worker's Firebase ID token check, with real RS256 keys: a token passes
// only when every claim and the signature are right.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyIdToken, googleKeys, resetKeyCache, JWKS_URL } from '../worker/src/firebaseAuth.js';
import { signJwt, b64urlEncode } from '../worker/src/jwt.js';

const PROJECT = 'movie-tracker-test';
const NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
const T = Math.floor(NOW / 1000);

async function keyPair(kid) {
    const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const jwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid };
    return { privateKey: kp.privateKey, jwk };
}
const google = await keyPair('k1');
const stranger = await keyPair('k1'); // same kid, different key: a forgery
const getKeys = async () => ({ k1: google.jwk });

const claims = (over = {}) => ({ iss: `https://securetoken.google.com/${PROJECT}`, aud: PROJECT, sub: 'user-123', iat: T - 60, exp: T + 3000, auth_time: T - 600, ...over });
const sign = (over, header = { kid: 'k1' }, key = google.privateKey) => signJwt(claims(over), key, header);
const check = (token, opts = {}) => verifyIdToken(token, { projectId: PROJECT, getKeys, now: NOW, ...opts });

test('a valid token gives its uid', async () => {
    assert.equal(await check(await sign()), 'user-123');
});

test('clock skew of up to a minute is allowed either way', async () => {
    assert.equal(await check(await sign({ exp: T - 30 })), 'user-123');
    assert.equal(await check(await sign({ iat: T + 30 })), 'user-123');
});

test('expired, issued in the future or signed in in the future is refused', async () => {
    await assert.rejects(check(await sign({ exp: T - 61 })), /expired/);
    await assert.rejects(check(await sign({ iat: T + 120 })), /issued_in_future/);
    await assert.rejects(check(await sign({ auth_time: T + 120 })), /auth_in_future/);
    await assert.rejects(check(await sign({ exp: undefined })), /expired/);
    await assert.rejects(check(await sign({ exp: String(T + 3000) })), /expired/, 'exp must be a number');
});

test('a token for another Firebase project is refused', async () => {
    await assert.rejects(check(await sign({ aud: 'someone-else' })), /wrong_audience/);
    await assert.rejects(check(await sign({ iss: 'https://securetoken.google.com/someone-else' })), /wrong_issuer/);
    await assert.rejects(check(await sign({ iss: `https://evil.example/${PROJECT}` })), /wrong_issuer/);
});

test('a missing, empty or over-long subject is refused', async () => {
    await assert.rejects(check(await sign({ sub: '' })), /bad_subject/);
    await assert.rejects(check(await sign({ sub: 42 })), /bad_subject/);
    await assert.rejects(check(await sign({ sub: 'x'.repeat(129) })), /bad_subject/);
});

test('a forged signature, a changed payload or an unknown key is refused', async () => {
    await assert.rejects(check(await sign({}, { kid: 'k1' }, stranger.privateKey)), /bad_signature/);
    const [h, , s] = (await sign()).split('.');
    const tampered = `${h}.${b64urlEncode(JSON.stringify(claims({ sub: 'admin' })))}.${s}`;
    await assert.rejects(check(tampered), /bad_signature/);
    await assert.rejects(check(await sign({}, { kid: 'k9' })), /unknown_key/);
});

test('"alg: none" and HMAC tokens are refused before any key is looked at', async () => {
    let looked = false;
    const spy = async () => { looked = true; return { k1: google.jwk }; };
    const body = b64urlEncode(JSON.stringify(claims()));
    await assert.rejects(check(`${b64urlEncode(JSON.stringify({ alg: 'none', kid: 'k1' }))}.${body}.`, { getKeys: spy }), /bad_header/);
    await assert.rejects(check(`${b64urlEncode(JSON.stringify({ alg: 'HS256', kid: 'k1' }))}.${body}.c2ln`, { getKeys: spy }), /bad_header/);
    await assert.rejects(check(await sign({}, {}), { getKeys: spy }), /bad_header/, 'no kid');
    assert.equal(looked, false);
});

test('garbage, missing tokens and a missing project id are refused with a reason', async () => {
    for (const t of [undefined, '', 'abc', 'a.b', 'a.b.c.d', '!!!.###.$$$']) await assert.rejects(check(t), /malformed_token/);
    await assert.rejects(verifyIdToken(await sign(), { projectId: '', getKeys, now: NOW }), /server_misconfigured/);
});

test("Google's keys are cached for their max-age, at most 6 hours", async () => {
    resetKeyCache();
    let calls = 0;
    const fetchImpl = async (url) => {
        calls++;
        assert.equal(url, JWKS_URL);
        return new Response(JSON.stringify({ keys: [google.jwk] }), { headers: { 'cache-control': 'public, max-age=86400' } });
    };
    await googleKeys(fetchImpl, NOW);
    await googleKeys(fetchImpl, NOW + 5 * 3600 * 1000);
    assert.equal(calls, 1);
    await googleKeys(fetchImpl, NOW + 6 * 3600 * 1000 + 1);
    assert.equal(calls, 2, 'a day-long max-age is capped at 6 hours');
    resetKeyCache();
    await assert.rejects(googleKeys(async () => new Response('', { status: 503 }), NOW), /jwks_unavailable/);
    resetKeyCache();
});
