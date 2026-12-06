// Firestore REST access as a service account. The calendar feed and the
// hourly notification run have no signed-in user: the private calendar
// token, or the stored push subscription, says whose data to read.

import { importPrivatePem, signJwt } from './jwt.js';

let accessToken = null;
let accessTokenUntil = 0;

async function serviceAccountToken(env, fetchImpl, now) {
    if (accessToken && now < accessTokenUntil - 60000) return accessToken;
    const key = await importPrivatePem(env.FIREBASE_SA_KEY);
    const iat = Math.floor(now / 1000);
    const assertion = await signJwt({
        iss: env.FIREBASE_SA_EMAIL,
        scope: 'https://www.googleapis.com/auth/datastore',
        aud: 'https://oauth2.googleapis.com/token',
        iat,
        exp: iat + 3600,
    }, key);
    const res = await fetchImpl('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    });
    if (!res.ok) throw new Error('service_account_auth_failed');
    const json = await res.json();
    accessToken = json.access_token;
    accessTokenUntil = now + json.expires_in * 1000;
    return accessToken;
}

/** Firestore's typed JSON → plain values. */
export function decodeValue(v) {
    if (!v || typeof v !== 'object') return null;
    if ('stringValue' in v) return v.stringValue;
    if ('integerValue' in v) return Number(v.integerValue);
    if ('doubleValue' in v) return v.doubleValue;
    if ('booleanValue' in v) return v.booleanValue;
    if ('timestampValue' in v) return v.timestampValue;
    if ('nullValue' in v) return null;
    if ('arrayValue' in v) return (v.arrayValue.values || []).map(decodeValue);
    if ('mapValue' in v) return decodeFields(v.mapValue.fields || {});
    return null;
}

export function decodeFields(fields) {
    return Object.fromEntries(Object.entries(fields || {}).map(([k, v]) => [k, decodeValue(v)]));
}

function base(env) {
    return `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
}

const auth = async (env, fetchImpl, now) => ({ authorization: `Bearer ${await serviceAccountToken(env, fetchImpl, now)}` });

export async function getDoc(env, path, { fetchImpl = fetch, now = Date.now() } = {}) {
    const res = await fetchImpl(`${base(env)}/${path}`, { headers: await auth(env, fetchImpl, now) });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`firestore_${res.status}`);
    return decodeFields((await res.json()).fields);
}

/** All documents in a collection (follows pagination). */
export async function listDocs(env, path, { fetchImpl = fetch, now = Date.now(), fields = [] } = {}) {
    const headers = await auth(env, fetchImpl, now);
    const out = [];
    let pageToken = '';
    do {
        const qs = new URLSearchParams({ pageSize: '300' });
        for (const f of fields) qs.append('mask.fieldPaths', f);
        if (pageToken) qs.set('pageToken', pageToken);
        const res = await fetchImpl(`${base(env)}/${path}?${qs}`, { headers });
        if (!res.ok) throw new Error(`firestore_${res.status}`);
        const json = await res.json();
        for (const d of json.documents || []) out.push({ id: d.name.split('/').pop(), ...decodeFields(d.fields) });
        pageToken = json.nextPageToken || '';
    } while (pageToken);
    return out;
}

/** Sets string fields on an existing document, leaving its other fields alone. */
export async function setStrings(env, path, values, { fetchImpl = fetch, now = Date.now() } = {}) {
    const qs = new URLSearchParams();
    for (const k of Object.keys(values)) qs.append('updateMask.fieldPaths', k);
    qs.set('currentDocument.exists', 'true');
    const fields = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, { stringValue: String(v) }]));
    const res = await fetchImpl(`${base(env)}/${path}?${qs}`, { method: 'PATCH', headers: { ...(await auth(env, fetchImpl, now)), 'content-type': 'application/json' }, body: JSON.stringify({ fields }) });
    if (!res.ok && res.status !== 404) throw new Error(`firestore_${res.status}`);
}

export async function deleteDoc(env, path, { fetchImpl = fetch, now = Date.now() } = {}) {
    const res = await fetchImpl(`${base(env)}/${path}`, { method: 'DELETE', headers: await auth(env, fetchImpl, now) });
    if (!res.ok && res.status !== 404) throw new Error(`firestore_${res.status}`);
}
