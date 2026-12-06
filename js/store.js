// The app's data layer (ported from Book Tracker). Views read from in-memory
// Maps and subscribe to changes; writes apply locally first and never make the
// UI wait (Firestore promises only resolve when the server answers, which never
// happens offline). Collections live under users/{uid}/:
//   titles/{movie_123 | tv_456}  meta/settings
// The first version of the app used users/{uid}/movies/*; see readLegacy().

const COLLECTIONS = ['titles'];

/** Firestore rejects `undefined`; drop it everywhere. */
export function clean(value) {
    if (Array.isArray(value)) return value.filter((v) => v !== undefined).map(clean);
    if (value && typeof value === 'object' && !(value instanceof Date)) {
        const out = {};
        for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = clean(v);
        return out;
    }
    return value;
}

function deepMerge(target, patch) {
    const out = { ...target };
    for (const [k, v] of Object.entries(patch)) {
        out[k] = v && typeof v === 'object' && !Array.isArray(v) && target?.[k] && typeof target[k] === 'object' && !Array.isArray(target[k]) ? deepMerge(target[k], v) : v;
    }
    return out;
}

class Store {
    constructor() {
        this.titles = new Map();
        this.settings = {};
        this.mode = null;
        this.uid = null;
        this.loaded = false;
        this.listeners = new Set();
        this.backend = null;
        this.notifyQueued = false;
        this.errorListeners = new Set();
    }

    onError(fn) { this.errorListeners.add(fn); return () => this.errorListeners.delete(fn); }

    /**
     * Firestore's write promises resolve only once the server confirms, which
     * never happens offline. Changes are already applied locally (and queued by
     * Firestore), so don't make the UI wait; just report failures.
     */
    persist(promise) {
        Promise.resolve(promise).catch((err) => {
            console.error('[store] write failed', err);
            for (const fn of this.errorListeners) fn(err);
        });
    }

    subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

    notify() {
        if (this.notifyQueued) return;
        this.notifyQueued = true;
        queueMicrotask(() => { this.notifyQueued = false; for (const fn of this.listeners) fn(this); });
    }

    async attach(backend) {
        await this.backend?.detach?.();
        this.backend = backend;
        this.mode = backend.mode;
        this.uid = backend.uid;
        for (const c of COLLECTIONS) this[c] = new Map();
        this.settings = {};
        this.loaded = false;
        await backend.start({
            onCollection: (name, map) => { this[name] = map; this.notify(); },
            onSettings: (s) => { this.settings = s || {}; this.notify(); },
            onLoaded: () => { this.loaded = true; this.notify(); },
        });
    }

    get(collection, key) { return this[collection].get(key) || null; }

    /** Merge `patch` into a document (creates it if missing). Applied locally first. */
    async save(collection, key, patch) {
        // local copies carry their key, as backend snapshots do
        const next = { ...clean(deepMerge(this[collection].get(key) || {}, patch)), key };
        this[collection].set(key, next);
        this.notify();
        this.persist(this.backend.write(collection, key, clean(patch)));
        return next;
    }

    /** Replace a document entirely (used by Undo). */
    async put(collection, key, doc) {
        if (doc == null) return this.remove(collection, key);
        this[collection].set(key, { ...clean(doc), key });
        this.notify();
        this.persist(this.backend.replace(collection, key, clean(doc)));
    }

    async remove(collection, key) {
        this[collection].delete(key);
        this.notify();
        this.persist(this.backend.remove(collection, key));
    }

    /**
     * ops: [{collection, key, patch}] merges, [{collection, key, doc}] replaces,
     * [{collection, key, remove: true}] deletes. Written atomically where the
     * backend allows.
     */
    async batch(ops) {
        for (const { collection, key, patch, doc, remove } of ops) {
            if (remove) this[collection].delete(key);
            else if (doc) this[collection].set(key, { ...clean(doc), key });
            else this[collection].set(key, { ...clean(deepMerge(this[collection].get(key) || {}, patch)), key });
        }
        this.notify();
        this.persist(this.backend.batch(ops.map((o) => ({ ...o, patch: o.patch && clean(o.patch), doc: o.doc && clean(o.doc) }))));
    }

    /** Like batch(), but resolves only once the backend has confirmed the write (rejects on failure). */
    async batchConfirmed(ops) {
        for (const { collection, key, patch, doc } of ops) {
            if (doc) this[collection].set(key, { ...clean(doc), key });
            else this[collection].set(key, { ...clean(deepMerge(this[collection].get(key) || {}, patch)), key });
        }
        this.notify();
        await this.backend.batch(ops.map((o) => ({ ...o, patch: o.patch && clean(o.patch), doc: o.doc && clean(o.doc) })));
    }

    /** Saves settings and resolves once the backend has confirmed the write. */
    async saveSettingsConfirmed(patch) {
        this.settings = clean(deepMerge(this.settings, patch));
        this.notify();
        await this.backend.writeSettings(clean(patch));
    }

    async saveSettings(patch) {
        this.settings = clean(deepMerge(this.settings, patch));
        this.notify();
        this.persist(this.backend.writeSettings(clean(patch)));
    }
}

export const store = new Store();

// ─── Firestore backend ──────────────────────────────────────────────
export function firestoreBackend({ db, fs, uid }) {
    const unsubs = [];
    const userDoc = (...path) => fs.doc(db, 'users', uid, ...path);
    return {
        mode: 'firebase',
        uid,
        async start({ onCollection, onSettings, onLoaded }) {
            let pending = COLLECTIONS.length + 1;
            const done = () => { if (--pending === 0) onLoaded(); };
            for (const name of COLLECTIONS) {
                let first = true;
                unsubs.push(fs.onSnapshot(fs.collection(db, 'users', uid, name), (snap) => {
                    const map = new Map();
                    snap.forEach((d) => map.set(d.id, { ...d.data(), key: d.id }));
                    onCollection(name, map);
                    if (first) { first = false; done(); }
                }, (err) => { console.error(`[store] ${name}`, err); if (first) { first = false; done(); } }));
            }
            let firstSettings = true;
            unsubs.push(fs.onSnapshot(userDoc('meta', 'settings'), (d) => {
                onSettings(d.exists() ? d.data() : {});
                if (firstSettings) { firstSettings = false; done(); }
            }, (err) => { console.error('[store] settings', err); if (firstSettings) { firstSettings = false; done(); } }));
        },
        detach() { unsubs.splice(0).forEach((u) => u()); },
        write: (c, k, patch) => fs.setDoc(userDoc(c, k), patch, { merge: true }),
        replace: (c, k, doc) => fs.setDoc(userDoc(c, k), doc),
        remove: (c, k) => fs.deleteDoc(userDoc(c, k)),
        async batch(ops) {
            for (let i = 0; i < ops.length; i += 400) {
                const b = fs.writeBatch(db);
                for (const o of ops.slice(i, i + 400)) {
                    const ref = userDoc(o.collection, o.key);
                    if (o.remove) b.delete(ref);
                    else if (o.doc) b.set(ref, o.doc);
                    else b.set(ref, o.patch, { merge: true });
                }
                await b.commit();
            }
        },
        writeSettings: (patch) => fs.setDoc(userDoc('meta', 'settings'), patch, { merge: true }),
        /** Documents outside users/{uid}: calendar links and notification subscriptions. */
        setShared: (path, data) => fs.setDoc(fs.doc(db, ...path.split('/')), data),
        removeShared: (path) => fs.deleteDoc(fs.doc(db, ...path.split('/'))),
        /** Documents saved by the first version of the app. */
        async readLegacy() {
            // from the server, never the offline cache: an empty cache must not look like "nothing to move"
            const snap = await fs.getDocsFromServer(fs.collection(db, 'users', uid, 'movies'));
            return snap.docs.map((d) => ({ ...d.data(), id: d.id }));
        },
    };
}

// ─── Preview backend (this browser only) ─────────────────────────────
const PREVIEW_KEY = 'mt-preview-v1';

export function previewBackend() {
    let data = { titles: {}, settings: {} };
    try { data = { ...data, ...JSON.parse(localStorage.getItem(PREVIEW_KEY) || '{}') }; } catch { /* private mode or corrupt */ }
    const persist = () => { try { localStorage.setItem(PREVIEW_KEY, JSON.stringify(data)); } catch { /* quota or blocked */ } };
    let cb = null;
    const emit = (name) => cb.onCollection(name, new Map(Object.entries(data[name]).map(([k, v]) => [k, { ...v, key: k }])));
    return {
        mode: 'preview',
        uid: 'preview',
        async start(callbacks) {
            cb = callbacks;
            for (const c of COLLECTIONS) emit(c);
            cb.onSettings(data.settings);
            cb.onLoaded();
        },
        detach() {},
        async write(c, k, patch) { data[c][k] = deepMerge(data[c][k] || {}, patch); persist(); },
        async replace(c, k, doc) { data[c][k] = doc; persist(); },
        async remove(c, k) { delete data[c][k]; persist(); },
        async batch(ops) {
            for (const o of ops) {
                if (o.remove) delete data[o.collection][o.key];
                else if (o.doc) data[o.collection][o.key] = o.doc;
                else data[o.collection][o.key] = deepMerge(data[o.collection][o.key] || {}, o.patch);
            }
            persist();
        },
        async writeSettings(patch) { data.settings = deepMerge(data.settings, patch); persist(); },
        async readLegacy() { return []; },
        reset() { localStorage.removeItem(PREVIEW_KEY); },
    };
}
