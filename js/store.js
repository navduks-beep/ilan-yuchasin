/* All access to Firebase goes through window.STORE. The page itself knows nothing about Firebase. */
import { firebaseConfig } from './config.js';

/* an invitation link ends with #i=<code>. The part after # is never sent to a server; it is kept only until it is used */
let inv = null;
try {
  const m = /^#i=([A-Za-z0-9]{20,40})$/.exec(location.hash);
  if (m) { sessionStorage.setItem('inv', m[1]); history.replaceState(null, '', location.pathname); }
  inv = sessionStorage.getItem('inv');
} catch {}
const spent = () => { inv = null; try { sessionStorage.removeItem('inv'); } catch {} };

const listeners = new Set();
let current = { state: 'loading' };
const emit = s => { current = s; listeners.forEach(f => f(s)); };
const STORE = { onUser(f) { listeners.add(f); f(current); } };
window.STORE = STORE;
window.dispatchEvent(new Event('store'));

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) emit({ state: 'unset' });
else boot().catch(e => { console.error(e); emit({ state: 'error' }); });

async function boot() {
  const [{ initializeApp }, A, F] = await Promise.all([
    import('./vendor/firebase-app.js'), import('./vendor/firebase-auth.js'), import('./vendor/firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig), auth = A.getAuth(app);
  auth.languageCode = 'he';
  const fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  const clean = d => JSON.parse(JSON.stringify(d));
  const ref = p => F.doc(fs, ...p.split('/'));
  let me = null, stop = null;

  STORE.signIn = () => { const g = new A.GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return A.signInWithPopup(auth, g); };
  /* signing out also clears the family data kept on this device */
  STORE.signOut = async () => { stop?.(); await A.signOut(auth); try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch {} location.reload(); };
  STORE.askJoin = async name => { await F.setDoc(ref('joins/' + me.email), { name, at: Date.now() }); emit({ state: 'waiting', me }); };

  STORE.watch = (path, next, fail, q = {}) => {
    /* metadata events tell when cached data was confirmed by the server, even if nothing changed; other metadata events are dropped */
    const M = { includeMetadataChanges: true };
    let last = null, seen = null;
    if (path.split('/').length % 2 === 0) return F.onSnapshot(ref(path), M, s => {
      const d = s.exists() ? s.data() : null, j = JSON.stringify(d);
      if (last === s.metadata.fromCache && j === seen) return;
      last = s.metadata.fromCache; seen = j;
      next(d, last);
    }, fail);
    const c = [];
    if (q.where) c.push(F.where(...q.where));
    if (q.order) c.push(F.orderBy(q.order, 'desc'));
    if (q.limit) c.push(F.limit(q.limit));
    return F.onSnapshot(F.query(F.collection(fs, path), ...c), M, s => {
      if (last === s.metadata.fromCache && !s.docChanges().length) return;
      last = s.metadata.fromCache;
      next(Object.fromEntries(s.docs.map(d => [d.id, d.data()])), last);
    }, fail);
  };
  /* one all-or-nothing write. items: [path, data | null, 'merge'?] */
  STORE.batch = async items => {
    const b = F.writeBatch(fs);
    for (const [p, d, how] of items) d === null ? b.delete(ref(p)) : how === 'merge' ? b.set(ref(p), clean(d), { merge: true }) : b.set(ref(p), clean(d));
    await b.commit();
  };
  STORE.newId = () => F.doc(F.collection(fs, 'x')).id;

  /* photos live in Firestore as small JPEGs, so no paid storage is needed */
  STORE.photo = async id => {
    const r = ref('photos/' + id);
    let s = null;
    try { s = await F.getDocFromCache(r); } catch {}
    if (!s?.exists()) s = await F.getDoc(r);
    if (!s.exists()) throw new Error('missing');
    return s.data().d;
  };
  STORE.audio = async id => { const s = await F.getDoc(ref('audio/' + id)); if (!s.exists()) throw new Error('missing'); return s.data().d; };
  /* join with an invitation: the member record, the use record and the counter go together, and the rules check all three */
  const redeem = async t => {
    const s = await F.getDoc(ref('invites/' + t));
    if (!s.exists()) throw new Error('used');
    const i = s.data(), b = F.writeBatch(fs);
    b.set(ref('members/' + me.email), clean({ role: i.role, name: me.name.slice(0, 79), at: Date.now(), inv: t, pid: i.pid, easy: i.easy, v: i.v }));
    b.set(ref('invites/' + t + '/uses/' + me.email), { at: Date.now() });
    b.update(ref('invites/' + t), { n: i.n + 1 });
    await b.commit();
  };
  STORE.putPhoto = async (d, id = STORE.newId()) => { await F.setDoc(ref('photos/' + id), { by: me.email, at: Date.now(), d }); return id; };

  A.onAuthStateChanged(auth, async u => {
    stop?.(); stop = null;
    if (!u) { me = null; return emit({ state: 'out', inv: !!inv }); }
    me = { email: u.email.toLowerCase(), name: u.displayName || u.email };
    const mine = 'members/' + me.email;
    try {
      let s = await F.getDoc(ref(mine));
      let bad = false;
      if (!s.exists() && inv) {
        try { await redeem(inv); s = await F.getDoc(ref(mine)); } catch (e) { if (e?.code === 'unavailable') throw e; bad = true; }
      }
      if (s.exists() || bad) spent();
      if (!s.exists()) {
        /* only the owner named in firestore.rules can pass this write */
        try { await F.setDoc(ref(mine), { role: 'admin', name: me.name, at: Date.now() }); s = await F.getDoc(ref(mine)); } catch {}
      }
      let asked = false;
      if (!s.exists()) asked = (await F.getDoc(ref('joins/' + me.email))).exists();
      if (s.exists()) emit({ state: 'in', me, role: s.data().role, m: s.data() }); else emit({ state: asked ? 'waiting' : 'join', me, bad });
      let role = s.exists() ? s.data().role : null;
      stop = F.onSnapshot(ref(mine), d => { const r = d.exists() ? d.data().role : null; if (d.metadata.fromCache || r === role) return; if (role) return location.reload(); role = r; emit({ state: 'in', me, role: r, m: d.data() }); }, () => {});
    } catch (e) { console.error(e); emit({ state: 'error', me }); }
  });
}
