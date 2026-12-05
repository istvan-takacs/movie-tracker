// Firebase: an anonymous account from the first launch (so nothing is lost
// before you sign in), Google sign-in that keeps your lists, and Firestore with
// its persistent offline cache. Loaded from the gstatic CDN.

// Keep in step with the modulepreload links in index.html.
const V = '12.10.0';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

const REDIRECT_FLAG = 'mt-auth-redirect';
const flag = {
    get() { try { return localStorage.getItem(REDIRECT_FLAG) === '1'; } catch { return false; } },
    set(on) { try { if (on) localStorage.setItem(REDIRECT_FLAG, '1'); else localStorage.removeItem(REDIRECT_FLAG); } catch { /* blocked */ } },
};
const POPUP_BLOCKED = ['auth/popup-blocked', 'auth/operation-not-supported-in-this-environment', 'auth/web-storage-unsupported'];

export async function initFirebase(config) {
    const [{ initializeApp }, A, F] = await Promise.all([
        import(`${CDN}/firebase-app.js`),
        import(`${CDN}/firebase-auth.js`),
        import(`${CDN}/firebase-firestore.js`),
    ]);
    const app = initializeApp(config);
    // No popupRedirectResolver here: on iOS it makes every launch wait for an
    // iframe from authDomain. It is passed to the sign-in calls instead.
    const auth = A.initializeAuth(app, { persistence: [A.browserLocalPersistence, A.indexedDBLocalPersistence] });
    const resolver = A.browserPopupRedirectResolver;
    let db;
    try {
        db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
    } catch (e) {
        console.warn('[firebase] offline cache unavailable', e);
        db = F.initializeFirestore(app, {});
    }
    const provider = new A.GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    if (flag.get()) {
        A.getRedirectResult(auth, resolver).catch((e) => console.warn('[firebase] redirect result', e)).finally(() => flag.set(false));
    }

    let switching = false;
    return {
        auth, db, fs: F,
        onUser(cb) {
            return A.onAuthStateChanged(auth, (user) => {
                if (!user && !switching) { A.signInAnonymously(auth).catch((e) => { console.error('[firebase] anonymous sign-in', e); cb(null, e); }); return; }
                if (user) cb(user);
            });
        },
        /**
         * Signs in with Google. An anonymous account is upgraded in place, so
         * its lists stay. If that Google account already exists, returns
         * { existing: true, finish() }: the caller copies the anonymous lists,
         * then calls finish() to switch accounts.
         */
        async signIn() {
            const user = auth.currentUser;
            try {
                if (user?.isAnonymous) return { user: (await A.linkWithPopup(user, provider, resolver)).user };
                return { user: (await A.signInWithPopup(auth, provider, resolver)).user };
            } catch (e) {
                if (e.code === 'auth/credential-already-in-use') {
                    const credential = A.GoogleAuthProvider.credentialFromError(e);
                    return {
                        existing: true,
                        async finish() {
                            switching = true;
                            try { return (await A.signInWithCredential(auth, credential)).user; } finally { switching = false; }
                        },
                    };
                }
                if (POPUP_BLOCKED.includes(e.code)) {
                    flag.set(true);
                    if (user?.isAnonymous) return A.linkWithRedirect(user, provider, resolver);
                    return A.signInWithRedirect(auth, provider, resolver);
                }
                throw e;
            }
        },
        signOut: () => A.signOut(auth),
    };
}
