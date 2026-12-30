// ==================== SMOOVSIGN FIREBASE CONFIGURATION ====================
// Firebase Firestore for cross-browser document sharing
// Firebase Auth for Google Sign-In

const SMOOV_FIREBASE_ENABLED = true;

const smoovFirebaseConfig = {
    apiKey: "AIzaSyCjmXuphRp1MC9L6CNrkgAtcW4eH0HkvTM",
    authDomain: "smoov-sign.firebaseapp.com",
    projectId: "smoov-sign",
    storageBucket: "smoov-sign.firebasestorage.app",
    messagingSenderId: "37806096141",
    appId: "1:37806096141:web:81de52a28dcd0e2cc07a44"
};

let smoovDb = null;
let smoovAuth = null;
let smoovFirestoreReady = false;
let smoovCurrentUser = null;

function initSmoovFirebase() {
    if (!SMOOV_FIREBASE_ENABLED || typeof firebase === 'undefined') return false;
    try {
        if (firebase.apps.length === 0) {
            firebase.initializeApp(smoovFirebaseConfig);
        }
        smoovDb = firebase.firestore();
        smoovAuth = firebase.auth();
        smoovFirestoreReady = true;
        console.log('SmoovSign Firebase initialized');

        // Listen for auth state changes
        smoovAuth.onAuthStateChanged(user => {
            smoovCurrentUser = user;
            if (typeof onAuthStateChanged === 'function') {
                onAuthStateChanged(user);
            }
        });

        return true;
    } catch (err) {
        console.warn('SmoovSign Firebase init failed:', err);
        return false;
    }
}

// ==================== AUTH ====================
async function signInWithGoogle() {
    if (!smoovAuth) {
        toast('שגיאה באתחול Firebase', 'error');
        return;
    }
    try {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        await smoovAuth.signInWithPopup(provider);
    } catch (err) {
        if (err.code === 'auth/popup-closed-by-user') return;
        console.error('Google sign-in error:', err);
        toast('שגיאה בהתחברות עם Google', 'error');
    }
}

async function signOut() {
    if (!smoovAuth) return;
    try {
        await smoovAuth.signOut();
        if (typeof DM !== 'undefined') { DM.contacts = null; DM.savedSigns = null; } // the next user never sees this user's address book or signature
        closeUserDropdown();
    } catch (err) {
        console.error('Sign out error:', err);
    }
}

function toggleUserDropdown() {
    const dd = document.getElementById('userDropdown');
    dd.classList.toggle('hidden');
    if (!dd.classList.contains('hidden')) {
        setTimeout(() => document.addEventListener('click', closeUserDropdownOnClick, { once: true }), 0);
    }
}

function closeUserDropdownOnClick(e) {
    const dd = document.getElementById('userDropdown');
    if (dd && !dd.contains(e.target)) dd.classList.add('hidden');
}

function closeUserDropdown() {
    const dd = document.getElementById('userDropdown');
    if (dd) dd.classList.add('hidden');
}

// ==================== IMAGE CHUNKS (Firestore subcollection) ====================
// Splits large base64 strings into ~750KB chunks stored in Firestore subcollection
const _CHUNK_SIZE = 750000; // 750KB per chunk (Firestore limit is ~1MB per doc)

async function _saveImageChunks(docId, docImage, docPages) {
    if (!smoovFirestoreReady || !smoovDb) return false;
    try {
        const chunksRef = smoovDb.collection('smoov_docs').doc(docId).collection('img_chunks');
        const batch = smoovDb.batch();
        let chunkIdx = 0;

        // Save docImage in chunks
        if (docImage) {
            for (let i = 0; i < docImage.length; i += _CHUNK_SIZE) {
                batch.set(chunksRef.doc('c_' + chunkIdx), {
                    type: 'docImage',
                    idx: Math.floor(i / _CHUNK_SIZE),
                    data: docImage.substring(i, i + _CHUNK_SIZE)
                });
                chunkIdx++;
            }
        }

        // Save each page in chunks
        if (docPages && docPages.length > 0) {
            for (let p = 0; p < docPages.length; p++) {
                if (!docPages[p]) continue;
                const page = docPages[p];
                for (let i = 0; i < page.length; i += _CHUNK_SIZE) {
                    batch.set(chunksRef.doc('c_' + chunkIdx), {
                        type: 'page',
                        page: p,
                        idx: Math.floor(i / _CHUNK_SIZE),
                        data: page.substring(i, i + _CHUNK_SIZE)
                    });
                    chunkIdx++;
                }
            }
        }

        // Save meta (how many chunks total, page count)
        batch.set(chunksRef.doc('_meta'), {
            totalChunks: chunkIdx,
            pageCount: (docPages && docPages.length) || 0,
            hasDocImage: !!docImage
        });

        // Firestore batch limit is 500 writes. If more, use multiple batches.
        if (chunkIdx <= 498) {
            await batch.commit();
        } else {
            // Fallback: write sequentially for very large docs
            const writes = [];
            if (docImage) {
                for (let i = 0; i < docImage.length; i += _CHUNK_SIZE) {
                    writes.push(chunksRef.doc('img_' + writes.length).set({
                        type: 'docImage', idx: Math.floor(i / _CHUNK_SIZE),
                        data: docImage.substring(i, i + _CHUNK_SIZE)
                    }));
                }
            }
            if (docPages) {
                for (let p = 0; p < docPages.length; p++) {
                    if (!docPages[p]) continue;
                    for (let i = 0; i < docPages[p].length; i += _CHUNK_SIZE) {
                        writes.push(chunksRef.doc('img_' + writes.length).set({
                            type: 'page', page: p, idx: Math.floor(i / _CHUNK_SIZE),
                            data: docPages[p].substring(i, i + _CHUNK_SIZE)
                        }));
                    }
                }
            }
            writes.push(chunksRef.doc('_meta').set({
                totalChunks: writes.length, pageCount: (docPages && docPages.length) || 0, hasDocImage: !!docImage
            }));
            await Promise.all(writes);
        }
        return true;
    } catch (err) {
        console.warn('Image chunks save error:', err);
        return false;
    }
}

async function _loadImageChunks(docId) {
    if (!smoovFirestoreReady || !smoovDb) return null;
    try {
        const chunksRef = smoovDb.collection('smoov_docs').doc(docId).collection('img_chunks');
        const metaSnap = await chunksRef.doc('_meta').get();
        if (!metaSnap.exists) return null;

        const snapshot = await chunksRef.get();
        if (snapshot.empty) return null;

        // Re-saving a template with a smaller image leaves the old tail chunks behind.
        // _meta.totalChunks says how many belong to the current save, so ignore the rest.
        const total = typeof metaSnap.data().totalChunks === 'number' ? metaSnap.data().totalChunks : Infinity;
        const chunks = [];
        snapshot.forEach(doc => {
            if (doc.id === '_meta') return;
            const m = /^(?:c|img)_(\d+)$/.exec(doc.id);
            if (m && Number(m[1]) >= total) return;
            chunks.push(doc.data());
        });

        // Reassemble docImage
        let docImage = null;
        const imgChunks = chunks.filter(c => c.type === 'docImage').sort((a, b) => a.idx - b.idx);
        if (imgChunks.length > 0) {
            docImage = imgChunks.map(c => c.data).join('');
        }

        // Reassemble pages
        const docPages = [];
        const meta = metaSnap.data();
        for (let p = 0; p < (meta.pageCount || 0); p++) {
            const pageChunks = chunks.filter(c => c.type === 'page' && c.page === p).sort((a, b) => a.idx - b.idx);
            if (pageChunks.length > 0) {
                docPages.push(pageChunks.map(c => c.data).join(''));
            } else {
                docPages.push(null);
            }
        }

        docImage = _smoovSafeImg(docImage);
        for (let p = 0; p < docPages.length; p++) docPages[p] = _smoovSafeImg(docPages[p]);
        return (docImage || docPages.some(Boolean)) ? { docImage, docPages } : null;
    } catch (err) {
        console.warn('Image chunks load error:', err);
        return null;
    }
}

// ==================== SANITIZE REMOTE DATA ====================
// Everything read from Firestore is untrusted: a signing link can point at a document
// that someone else wrote. Ids and numbers end up inside onclick="..." / style="..."
// attributes, and image strings inside src="...", so they are normalised here once.
const _SAFE_ID_RE = /^[A-Za-z0-9_.\-]{1,120}$/;
function _smoovSafeId(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (typeof v === 'string' && _SAFE_ID_RE.test(v)) return v;
    return null;
}
function _smoovSafeImg(v) {
    if (typeof v !== 'string') return v == null ? v : null;
    return /^data:[a-z0-9.+\-\/]+;base64,[A-Za-z0-9+\/=\s]*$/i.test(v) ? v : null;
}
function _smoovNum(v, def) {
    const n = Number(v);
    return isFinite(n) ? n : def;
}
function _smoovSanitizeDoc(data, expectedId) {
    if (!data || typeof data !== 'object') return data;
    if (expectedId) data.id = expectedId;
    else if (!_smoovSafeId(data.id)) data.id = 'dm_' + Date.now();
    if (data.templateId != null && !_smoovSafeId(data.templateId)) data.templateId = null;
    if (data.pageWidth != null) data.pageWidth = _smoovNum(data.pageWidth, 0);
    if (Array.isArray(data.pageHeights)) data.pageHeights = data.pageHeights.map(h => _smoovNum(h, 0));
    if ('docImage' in data) data.docImage = _smoovSafeImg(data.docImage);
    if (Array.isArray(data.docPages)) data.docPages = data.docPages.map(_smoovSafeImg);
    if (data.formLogo != null) data.formLogo = _smoovSafeImg(data.formLogo);
    const idMap = {};
    let n = 0;
    const fixId = (oldId, prefix) => {
        const ok = _smoovSafeId(oldId);
        if (ok !== null) return ok;
        const fresh = prefix + Date.now() + '_' + (n++);
        idMap[String(oldId)] = fresh;
        return fresh;
    };
    (Array.isArray(data.recipients) ? data.recipients : []).forEach(r => {
        if (!r || typeof r !== 'object') return;
        r.id = fixId(r.id, 'r_');
        r.colorIndex = _smoovNum(r.colorIndex, 0);
    });
    const fixField = f => {
        if (!f || typeof f !== 'object') return;
        f.id = fixId(f.id, 'f_');
        ['x', 'y', 'w', 'h', 'page', 'fontSize'].forEach(k => { if (k in f && f[k] != null) f[k] = _smoovNum(f[k], 0); });
        if (f.assigneeId != null) {
            const mapped = idMap[String(f.assigneeId)];
            f.assigneeId = mapped || _smoovSafeId(f.assigneeId);
        }
        if (f.signatureData != null) f.signatureData = _smoovSafeImg(f.signatureData);
        if (f.fileData != null) f.fileData = _smoovSafeImg(f.fileData);
    };
    if (Array.isArray(data.fields)) data.fields.forEach(fixField);
    if (Array.isArray(data.formFields)) data.formFields.forEach(fixField);
    if (data._formValues && typeof data._formValues === 'object') {
        Object.keys(data._formValues).forEach(k => {
            if (!_SAFE_ID_RE.test(k)) delete data._formValues[k];
        });
    }
    return data;
}

// A Firestore document is capped at ~1MB. Signatures and attachments live inside it,
// so measure before writing and report a clear reason instead of failing silently.
const _SMOOV_DOC_MAX_BYTES = 1000000;
function _smoovDocBytes(obj) {
    try { return new Blob([JSON.stringify(obj)]).size; } catch (e) { return JSON.stringify(obj).length * 2; }
}

// ==================== FIRESTORE ====================
// Helper: strip large image data before Firestore save
function _stripImages(obj) {
    const copy = JSON.parse(JSON.stringify(obj));
    delete copy.docImage;
    delete copy.docPages;
    return copy;
}

async function firebaseSaveDoc(doc) {
    if (!smoovFirestoreReady || !smoovDb) return false;
    try {
        const stripped = _stripImages(doc);
        if (_smoovDocBytes(stripped) > _SMOOV_DOC_MAX_BYTES) {
            console.warn('Firestore save doc: document too large', doc.id);
            window._smoovLastSaveError = 'too_large';
            return false;
        }
        await smoovDb.collection('smoov_docs').doc(doc.id).set(stripped);
        // Save images as chunks in background
        if (doc.docImage || (doc.docPages && doc.docPages.length)) {
            _saveImageChunks(doc.id, doc.docImage, doc.docPages).catch(e => console.warn('Image chunks bg error:', e));
        }
        return true;
    } catch (err) {
        console.warn('Firestore save doc error:', err);
        return false;
    }
}

async function firebaseLoadDoc(docId) {
    if (!smoovFirestoreReady || !smoovDb) return null;
    try {
        const snap = await smoovDb.collection('smoov_docs').doc(docId).get();
        if (!snap.exists) return null;
        const data = _smoovSanitizeDoc(snap.data(), snap.id);
        // Load images from chunks (template copies may keep their images on the template)
        let imgs = await _loadImageChunks(docId);
        if (!imgs && data.templateId) imgs = await _loadImageChunks(data.templateId);
        if (imgs) {
            if (imgs.docImage) data.docImage = imgs.docImage;
            if (imgs.docPages && imgs.docPages.length) data.docPages = imgs.docPages;
        }
        return data;
    } catch (err) {
        console.warn('Firestore load doc error:', err);
        return null;
    }
}

// Updates write the document data only. Page images never change after creation,
// and re-uploading them on every filled field cost signers megabytes per tap.
async function firebaseUpdateDoc(doc) {
    if (!smoovFirestoreReady || !smoovDb) return false;
    try {
        const stripped = _stripImages(doc);
        if (_smoovDocBytes(stripped) > _SMOOV_DOC_MAX_BYTES) {
            console.warn('Firestore update doc: document too large', doc.id);
            window._smoovLastSaveError = 'too_large';
            return false;
        }
        await smoovDb.collection('smoov_docs').doc(doc.id).set(stripped);
        window._smoovLastSaveError = null;
        return true;
    } catch (err) {
        console.warn('Firestore update doc error:', err);
        window._smoovLastSaveError = (err && err.code) || 'error';
        return false;
    }
}

// ==================== TEMPLATES ====================
// Templates are stored in smoov_docs collection (same rules as docs, IDs use tpl_ prefix)
async function firebaseSaveTemplate(tpl, opts) {
    if (!smoovFirestoreReady || !smoovDb) return false;
    try {
        // Save metadata to Firestore first (fast)
        const stripped = _stripImages(tpl);
        console.log('[tpl-save] Saving template:', tpl.id, 'fields:', (stripped.fields||[]).map(f => ({type:f.type, label:f.label})));
        if (opts && opts.isNew) {
            // A new template is one of the trial documents (see firestore.rules quotaOk)
            const res = await _smoovCountedCreate(tpl.id, stripped);
            if (!res.ok) { window._smoovLastSaveError = res.code; return false; }
        } else {
            await smoovDb.collection('smoov_docs').doc(tpl.id).set(stripped);
        }
        console.log('[tpl-save] Template metadata saved OK:', tpl.id);
        // Save images as chunks (wait for completion so fill links work immediately)
        if (tpl.docImage || (tpl.docPages && tpl.docPages.length)) {
            const ok = await _saveImageChunks(tpl.id, tpl.docImage, tpl.docPages);
            if (ok) console.log('Template images saved:', tpl.id);
            else console.warn('Template image save failed:', tpl.id);
        }
        return true;
    } catch (err) {
        console.warn('Firestore save template error:', err);
        return false;
    }
}

async function firebaseLoadTemplate(tplId) {
    if (!smoovFirestoreReady || !smoovDb) return null;
    try {
        const snap = await smoovDb.collection('smoov_docs').doc(tplId).get();
        if (!snap.exists) { console.warn('Template not found in Firebase:', tplId); return null; }
        const data = _smoovSanitizeDoc(snap.data(), snap.id);
        console.log('[tpl-load] Firebase data fields:', (data.fields||[]).map(f => ({type:f.type, label:f.label})));
        // Load images from chunks
        const imgs = await _loadImageChunks(tplId);
        if (imgs) {
            if (imgs.docImage) data.docImage = imgs.docImage;
            if (imgs.docPages && imgs.docPages.length) data.docPages = imgs.docPages;
        }
        console.log('[tpl-load] Template loaded from Firebase:', tplId);
        return data;
    } catch (err) {
        console.warn('Firestore load template error:', err);
        return null;
    }
}

async function firebaseDeleteTemplate(tplId) {
    if (!smoovFirestoreReady || !smoovDb) return false;
    try {
        // Delete chunks subcollection
        try {
            const chunksRef = smoovDb.collection('smoov_docs').doc(tplId).collection('img_chunks');
            const snap = await chunksRef.get();
            const batch = smoovDb.batch();
            snap.forEach(doc => batch.delete(doc.ref));
            if (!snap.empty) await batch.commit();
        } catch (e) { /* chunks may not exist */ }
        await smoovDb.collection('smoov_docs').doc(tplId).delete();
        return true;
    } catch (err) {
        console.warn('Firestore delete template error:', err);
        return false;
    }
}

// ==================== USER PROFILES & TRIAL ====================
const FULL_ACCESS_EMAILS = [
    'elchaifinn@gmail.com',
    'office.liatfine@gmail.com',
    'sodot.ahava@gmail.com',
    'gdud1875idf@gmail.com'
];

// Trial (9.12.2026): every account sends TRIAL_DOC_LIMIT documents for free (a document sent, a share link,
// a form or a new template). After that plan "full" is needed; Elchai sets it with scripts/activate.mjs.
// The server enforces it: firestore.rules lets a signed-in owner create a document only in the same batch that
// raises smoov_users/{uid}.sendCount by one and stamps lastDocId. Signers and template fill links are never counted.
const TRIAL_DOC_LIMIT = 2;
let _smoovProfilePromise = null;

function smoovTrialInfo(profile) {
    const p = profile || (typeof DM !== 'undefined' ? DM._userProfile : null);
    if (!p) return null;
    if (p.plan === 'full') return { full: true, used: Number(p.sendCount) || 0, left: Infinity };
    const used = Number(p.sendCount) || 0;
    return { full: false, used, left: Math.max(0, TRIAL_DOC_LIMIT - used) };
}

// Creates smoov_docs/{id} and counts it on the owner's profile in one batch.
// Returns { ok } or { ok:false, code } where code 'trial_over' means the rules refused (limit reached).
async function _smoovCountedCreate(docId, data) {
    const user = smoovCurrentUser;
    if (!user) { await smoovDb.collection('smoov_docs').doc(docId).set(data); return { ok: true }; }
    if (!_smoovProfilePromise) _smoovProfilePromise = ensureUserProfile(user);
    await _smoovProfilePromise;
    const batch = smoovDb.batch();
    batch.set(smoovDb.collection('smoov_docs').doc(docId), data);
    batch.update(smoovDb.collection('smoov_users').doc(user.uid), {
        sendCount: firebase.firestore.FieldValue.increment(1),
        lastDocId: docId,
        lastDocAt: new Date().toISOString()
    });
    try {
        await batch.commit();
        if (typeof DM !== 'undefined' && DM._userProfile) DM._userProfile.sendCount = (Number(DM._userProfile.sendCount) || 0) + 1;
        return { ok: true };
    } catch (err) {
        console.warn('counted create refused:', err);
        const denied = err && (err.code === 'permission-denied' || String(err.message || '').includes('permission'));
        if (denied && typeof DM !== 'undefined' && DM._userProfile && DM._userProfile.plan !== 'full') {
            DM._userProfile.sendCount = Math.max(Number(DM._userProfile.sendCount) || 0, TRIAL_DOC_LIMIT);
        }
        return { ok: false, code: denied ? 'trial_over' : ((err && err.code) || 'error') };
    }
}

// A new document sent by the signed-in owner (send, share link, form). Same shape as firebaseSaveDoc.
async function firebaseCreateOwnedDoc(doc) {
    if (!smoovFirestoreReady || !smoovDb) return { ok: false, code: 'offline' };
    try {
        const stripped = _stripImages(doc);
        if (_smoovDocBytes(stripped) > _SMOOV_DOC_MAX_BYTES) {
            window._smoovLastSaveError = 'too_large';
            return { ok: false, code: 'too_large' };
        }
        const res = await _smoovCountedCreate(doc.id, stripped);
        if (!res.ok) return res;
        if (doc.docImage || (doc.docPages && doc.docPages.length)) {
            _saveImageChunks(doc.id, doc.docImage, doc.docPages).catch(e => console.warn('Image chunks bg error:', e));
        }
        return { ok: true };
    } catch (err) {
        console.warn('firebaseCreateOwnedDoc error:', err);
        return { ok: false, code: (err && err.code) || 'error' };
    }
}

async function firebaseSaveUserPhone(uid, phone) {
    if (!smoovFirestoreReady || !smoovDb || !uid) return false;
    try {
        await smoovDb.collection('smoov_users').doc(uid).update({ phone: String(phone).slice(0, 20), phoneAt: new Date().toISOString() });
        return true;
    } catch (err) { console.warn('firebaseSaveUserPhone error:', err); return false; }
}

async function ensureUserProfile(user) {
    if (!smoovFirestoreReady || !smoovDb || !user) return null;
    try {
        const ref = smoovDb.collection('smoov_users').doc(user.uid);
        const snap = await ref.get();
        if (snap.exists) return snap.data();

        // New user — determine plan
        const email = (user.email || '').toLowerCase();
        const plan = FULL_ACCESS_EMAILS.includes(email) ? 'full' : 'trial';
        const profile = {
            uid: user.uid,
            email: user.email || '',
            displayName: user.displayName || '',
            photoURL: user.photoURL || '',
            plan: plan,
            sendCount: 0,
            createdAt: new Date().toISOString()
        };
        await ref.set(profile);
        console.log('[user] New profile created:', email, plan);

        // Send notification email for new non-whitelist users
        if (plan === 'trial' && typeof emailNewUserNotification === 'function') {
            emailNewUserNotification(user);
        }
        return profile;
    } catch (err) {
        console.warn('ensureUserProfile error:', err);
        // Fallback: determine plan from whitelist only (offline)
        const email = (user.email || '').toLowerCase();
        return {
            uid: user.uid, email: user.email || '',
            plan: FULL_ACCESS_EMAILS.includes(email) ? 'full' : 'trial',
            sendCount: 0
        };
    }
}

// Address book: smoov_users/{uid}/contacts/{id}, private to that user (see firestore.rules).
async function firebaseLoadContacts(uid) {
    if (!smoovFirestoreReady || !smoovDb || !uid) return null;
    try {
        const snap = await smoovDb.collection('smoov_users').doc(uid).collection('contacts').get();
        return snap.docs.map(d => d.data());
    } catch (err) { console.warn('firebaseLoadContacts error:', err); return null; }
}
async function firebaseSaveContact(uid, c) {
    if (!smoovFirestoreReady || !smoovDb || !uid || !c || !c.id) return false;
    try {
        await smoovDb.collection('smoov_users').doc(uid).collection('contacts').doc(c.id).set({
            id: c.id, name: String(c.name || '').slice(0, 120), email: String(c.email || '').slice(0, 200),
            phone: String(c.phone || '').slice(0, 40), updatedAt: new Date().toISOString()
        });
        return true;
    } catch (err) { console.warn('firebaseSaveContact error:', err); return false; }
}
async function firebaseDeleteContact(uid, id) {
    if (!smoovFirestoreReady || !smoovDb || !uid || !id) return false;
    try { await smoovDb.collection('smoov_users').doc(uid).collection('contacts').doc(id).delete(); return true; }
    catch (err) { console.warn('firebaseDeleteContact error:', err); return false; }
}

// Saved signature and stamp: smoov_users/{uid}/saved_signs/{signature|stamp}, private to that user (see firestore.rules).
async function firebaseLoadSavedSigns(uid) {
    if (!smoovFirestoreReady || !smoovDb || !uid) return null;
    try {
        const snap = await smoovDb.collection('smoov_users').doc(uid).collection('saved_signs').get();
        const out = {};
        snap.forEach(d => { const img = _smoovSafeImg(d.data().data); if (img) out[d.id] = img; });
        return out;
    } catch (err) { console.warn('firebaseLoadSavedSigns error:', err); return null; }
}
async function firebaseSaveSign(uid, kind, data) {
    if (!smoovFirestoreReady || !smoovDb || !uid) return false;
    try {
        await smoovDb.collection('smoov_users').doc(uid).collection('saved_signs').doc(kind).set({ kind, data, updatedAt: new Date().toISOString() });
        return true;
    } catch (err) { console.warn('firebaseSaveSign error:', err); return false; }
}
async function firebaseDeleteSign(uid, kind) {
    if (!smoovFirestoreReady || !smoovDb || !uid) return false;
    try { await smoovDb.collection('smoov_users').doc(uid).collection('saved_signs').doc(kind).delete(); return true; }
    catch (err) { console.warn('firebaseDeleteSign error:', err); return false; }
}
