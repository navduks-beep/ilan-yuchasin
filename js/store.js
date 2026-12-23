/* All access to Firebase goes through window.STORE. The page itself knows nothing about Firebase. */
import { firebaseConfig } from './config.js';

/* Links end with #i=<code> (invitation, entry with Google), #k=<id>.<secret> (personal entry, no Google) #g=<code> (group)
   or #u=<file>.<secret> (an encrypted update for the manager).
   The part after # is never sent to a server; here it is kept only until it is used. */
const Q = { i: 'inv', k: 'key', g: 'grp', u: 'upd' }, L = {};
const hm = /^#([ikgu])=([\w.-]{20,80})$/.exec(location.hash);
if (hm) { L[hm[1]] = hm[2]; history.replaceState(null, '', location.pathname); }
try {
  if (hm) for (const x in Q) x === hm[1] ? sessionStorage.setItem(Q[x], hm[2]) : sessionStorage.removeItem(Q[x]);
  else for (const x in Q) L[x] = sessionStorage.getItem(Q[x]);
} catch {}
const spent = x => { L[x] = null; try { sessionStorage.removeItem(Q[x]); } catch {} };
addEventListener('hashchange', () => { if (/^#[ikgu]=/.test(location.hash)) location.reload(); });
const mem = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { return null; } };

const listeners = new Set();
let current = { state: 'loading' };
const emit = s => { current = s; listeners.forEach(f => f(s)); };
const STORE = { onUser(f) { listeners.add(f); f(current); }, link: x => L[x] || null, spent };
window.STORE = STORE;
window.dispatchEvent(new Event('store'));

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) emit({ state: 'unset' });
else boot().catch(e => { console.error(e); emit({ state: 'error' }); });

async function boot() {
  const [{ initializeApp, deleteApp }, A, F] = await Promise.all([
    import('./vendor/firebase-app.js'), import('./vendor/firebase-auth.js'), import('./vendor/firebase-firestore.js')]);
  const app = initializeApp(firebaseConfig),
    /* inside the Android app there are no pop-up windows, so the part that handles them is left out */
    auth = window.ILAN ? A.initializeAuth(app, { persistence: [A.indexedDBLocalPersistence, A.browserLocalPersistence] }) : A.getAuth(app);
  auth.languageCode = 'he';
  const fs = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) });
  const clean = d => JSON.parse(JSON.stringify(d));
  const ref = p => F.doc(fs, ...p.split('/'));
  let me = null, stop = null, kerr = '', hold = null, bye = false;

  /* Personal entry: every person gets an account that exists only for this site. Its address belongs to the site's own domain,
     its password is random and lives only in the link. Without a member record such an account opens nothing (firestore.rules). */
  const DOM = '@' + firebaseConfig.authDomain, KEY = /k[a-z2-7]{20}\.[a-z2-7]{32}/;
  const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijklmnopqrstuvwxyz234567'[x % 32]).join('');
  const newKey = () => 'k' + rnd(20) + '.' + rnd(32), split = k => { const [i, s] = k.split('.'); return [i + DOM, s]; };
  const isKey = m => !!m && m.endsWith(DOM), code = e => String(e?.code || '');
  const why = e => /network|unavailable/.test(code(e)) ? 'net' : /not-allowed|admin-restricted/.test(code(e)) ? 'off' : /too-many/.test(code(e)) ? 'many' : 'bad';
  STORE.why = why;
  const enterKey = async k => { await A.signInWithEmailAndPassword(auth, ...split(k)); mem('mykey', k); };
  /* the manager makes links for others over a separate, memory-only connection, so his own sign-in is not touched */
  const side = async f => {
    const a = initializeApp(firebaseConfig, 's' + rnd(8)), t = A.initializeAuth(a, { persistence: A.inMemoryPersistence });
    try { return await f(t); } finally { try { await A.signOut(t); } catch {} deleteApp(a).catch(() => {}); }
  };
  STORE.mkKey = async () => { const k = newKey(); await side(t => A.createUserWithEmailAndPassword(t, ...split(k))); return { email: split(k)[0], k }; };
  STORE.reKey = async k => { const n = k.split('.')[0] + '.' + rnd(32); await side(async t => { const c = await A.signInWithEmailAndPassword(t, ...split(k)); await A.updatePassword(c.user, split(n)[1]); }); return n; };
  STORE.rmKey = k => side(async t => { const c = await A.signInWithEmailAndPassword(t, ...split(k)); await A.deleteUser(c.user); });
  STORE.isKey = isKey;
  STORE.myKey = () => { const k = mem('mykey'); return k && me && split(k)[0] === me.email ? k : null; };
  /* a link that was pasted on another device */
  STORE.useLink = async t => {
    const k = KEY.exec(t || ''), o = /#([ig])=([\w-]{20,40})/.exec(t || '');
    if (k) return enterKey(k[0]);
    if (!o) throw Object.assign(new Error('link'), { code: 'link' });
    try { sessionStorage.setItem(Q[o[1]], o[2]); } catch {}
    location.reload();
  };
  /* a group link: the person writes a name, and the manager approves. No Google account is needed */
  STORE.joinGroup = name => hold = (async () => {
    const k = newKey(), [mail] = split(k);
    const c = await A.createUserWithEmailAndPassword(auth, ...split(k));
    try { await F.setDoc(ref('joins/' + mail), { name, at: Date.now(), g: L.g, k }); } catch (e) { kerr = 'grp'; spent('g'); try { await A.deleteUser(c.user); } catch {} throw e; }
    mem('mykey', k); spent('g');
  })();

  /* removes the family data kept on this device */
  const wipe = async () => { stop?.(); try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch {} };
  /* inside the Android app: Google opens in the phone's browser, and its answer comes back to the app */
  const fromG = x => A.signInWithCredential(auth, A.GoogleAuthProvider.credential(x.i || null, x.a || null));
  if (window.ILAN) { addEventListener('ilan', e => { if (e.detail.k === 'google' && e.detail.v) fromG(e.detail.v).catch(() => {}); }); ILAN.ready('site'); }
  STORE.signIn = () => { if (window.ILAN) return ILAN.ask('google').then(fromG, e => { if (e.code === 'again') return new Promise(() => {}); throw e; }); const g = new A.GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return A.signInWithPopup(auth, g); };
  STORE.signOut = async () => { bye = true; stop?.(); await A.signOut(auth); for (const k of ['mykey', 'seen', 'was']) mem(k, null); await wipe(); location.reload(); };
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
  STORE.get = async p => { const s = await F.getDoc(ref(p)); return s.exists() ? s.data() : null; };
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
  /* tells the manager when this person was last here and on how many devices; at most once in three hours */
  const seenNow = async () => {
    if (Date.now() - (+mem('seen') || 0) < 108e5) return;
    let d = mem('dev'); if (!d) mem('dev', d = rnd(8));
    try { await F.setDoc(ref('seen/' + me.email), { at: Date.now(), d: { [d]: Date.now() } }, { merge: true }); mem('seen', String(Date.now())); } catch {}
  };

  if (L.k && !KEY.test(L.k)) { kerr = 'bad'; spent('k'); }
  if (L.k) {
    await auth.authStateReady();
    const cur = auth.currentUser;
    if (cur && cur.email !== split(L.k)[0]) {
      /* somebody else is signed in on this device, so ask first. After signing out the page loads again and uses the link */
      const yes = await new Promise(r => { STORE.swap = r; emit({ state: 'swap', me: { email: cur.email, name: isKey(cur.email) ? '' : cur.displayName || cur.email } }); });
      if (yes) return STORE.signOut();
      spent('k');
    } else try { await enterKey(L.k); spent('k'); } catch (e) { if (!cur) kerr = why(e); if (cur || kerr !== 'net') spent('k'); }
  }
  A.onAuthStateChanged(auth, async u => {
    stop?.(); stop = null;
    if (hold) { try { await hold; } catch {} if (auth.currentUser?.uid !== u?.uid) return; }
    if (bye) return;
    if (!u) {
      me = null;
      /* the browser lost the session, but the personal link is still known here: enter again with it. If it no longer works, it was cancelled */
      const k = mem('mykey');
      if (k) try { return await enterKey(k); } catch (e) { if (why(e) !== 'bad') return emit({ state: 'error' }); mem('mykey', null); mem('gone', '1'); }
      /* somebody was in here and is not any more: the family data goes too */
      if (mem('was')) { bye = true; mem('was', null); await wipe(); return location.reload(); }
      const g = mem('gone'); mem('gone', null);
      return emit({ state: 'out', inv: !!L.i, grp: !!L.g, upd: !!L.u, kerr: g ? 'gone' : kerr });
    }
    me = { email: u.email.toLowerCase(), name: u.displayName || u.email, key: isKey(u.email.toLowerCase()) };
    const mine = 'members/' + me.email, named = d => { if (me.key && d?.name) me.name = d.name; };
    try {
      let s = await F.getDoc(ref(mine));
      let bad = false;
      if (!s.exists() && L.i) {
        try { await redeem(L.i); s = await F.getDoc(ref(mine)); } catch (e) { if (e?.code === 'unavailable') throw e; bad = true; }
      }
      if (s.exists() || bad) spent('i');
      if (s.exists()) spent('g');
      if (!s.exists() && !me.key) {
        /* only the owner named in firestore.rules can pass this write */
        try { await F.setDoc(ref(mine), { role: 'admin', name: me.name, at: Date.now() }); s = await F.getDoc(ref(mine)); } catch {}
      }
      let j = null;
      if (!s.exists()) { const q = await F.getDoc(ref('joins/' + me.email)); j = q.exists() ? q.data() : null; if (me.key && j?.name) me.name = j.name; }
      /* the manager took the permission back: nothing stays on this device */
      if (!s.exists() && (mem('was') === me.email || me.key && !j)) { bye = true; mem('was', null); if (me.key) { mem('gone', '1'); mem('mykey', null); await A.signOut(auth); } await wipe(); return location.reload(); }
      const into = m => { named(m); mem('was', me.email); emit({ state: 'in', me, role: m.role, m }); seenNow(); };
      if (s.exists()) into(s.data()); else emit({ state: j ? 'waiting' : 'join', me, bad });
      let role = s.exists() ? s.data().role : null;
      stop = F.onSnapshot(ref(mine), d => { const r = d.exists() ? d.data().role : null; if (d.metadata.fromCache || r === role) return; if (role) return location.reload(); role = r; into(d.data()); }, () => { if (role && Date.now() - (+mem('re') || 0) > 6e4) { mem('re', String(Date.now())); location.reload(); } });
    } catch (e) { console.error(e); emit({ state: 'error', me }); }
  });
}
