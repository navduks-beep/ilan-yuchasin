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
  let me = null, stop = null, kerr = '', hold = null, bye = false, ses = 0, dvI = '';

  /* ---------- writing ----------
     Every change is kept on this device first, and goes to the server from here, also after the page was closed and opened again.
     Nobody waits for the server longer than a moment: with no connection, or after the free daily quota is used up, the change
     is shown here at once, and a line says how many changes are still on their way */
  const nap = ms => new Promise(r => setTimeout(r, ms));
  let full = 0, live = 0, jobs = 0, lastJob = 0, line1 = false, outT = 0;
  /* the library tells only the console that the quota is used up */
  const ce = console.error;
  console.error = (...a) => { if (a.some(x => /resource-exhausted/.test(x))) { const n = !STORE.stuck(); full = STORE.reset(); if (n && line1) tell(); } ce.apply(console, a); };
  /* why nothing goes out just now: 'net' no connection, 'quota' the free quota of the day is used up */
  STORE.stuck = () => navigator.onLine === false ? 'net' : Date.now() < full ? 'quota' : '';
  /* the free quota starts over at midnight in California */
  STORE.reset = () => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date()).map(x => [x.type, +x.value]));
    return Math.floor(Date.now() / 6e4) * 6e4 + ((24 - p.hour) * 60 - p.minute) * 6e4;
  };
  /* how many changes of people wait on this device, whichever page or visit they came from. -1: cannot be known */
  const kept = () => new Promise(r => {
    try {
      const q = indexedDB.open('firestore/[DEFAULT]/' + firebaseConfig.projectId + '/main');
      q.onupgradeneeded = () => q.transaction.abort();
      q.onerror = q.onblocked = () => r(-1);
      q.onsuccess = () => {
        const d = q.result, end = v => { d.close(); r(v); }; d.onversionchange = () => d.close();
        try {
          const g = d.transaction('mutations').objectStore('mutations').getAll();
          g.onsuccess = () => end(g.result.filter(b => (b.mutations || []).some(m => /\/documents\/(?!(?:seen|pub|views|openph|photos|audio)\/)/.test(m.update?.name || m.delete || '') && String(m.updateMask?.fieldPaths) !== 'bn')).length);
          g.onerror = () => end(-1);
        } catch { end(-1); }
      };
    } catch { r(-1); }
  });
  /* tells the page what waits here. Once the line is there, it stays until everything went out */
  let tn = 0;
  const tell = async () => {
    clearTimeout(outT); const id = ++tn, k = await kept(), n = Math.max(k, live, 0);
    if (id !== tn || bye) return;
    line1 = n > 0; STORE.onOut?.({ n, why: STORE.stuck(), vol: k < 0 && n > 0, loop: off.has('loop') });
    if (n) outT = setTimeout(tell, 2e4);
  };
  STORE.waits = async () => Math.max(await kept(), live, 0);
  const send = async (p, quiet) => {
    let late = false; jobs++; lastJob = Date.now(); if (!quiet) live++;
    const done = p.then(() => { full = 0; return 'sent'; }, e => { if (!late) throw e; console.error(e); if (!bye) STORE.onLost?.(e); return 'lost'; }).finally(() => { if (!quiet) live--; if (line1) tell(); });
    try {
      const r = await Promise.race([done, nap(STORE.stuck() ? 300 : 3000).then(() => 'kept')]);
      if (r === 'kept') { late = true; done.catch(() => {}); if (!quiet) tell(); }
      return r;
    } finally { jobs--; lastJob = Date.now(); }
  };

  /* ---------- the connection ----------
     A page that nobody looks at does not stay connected: one forgotten tab read the whole tree again and again and used up the quota
     of the whole family. And a connection that keeps breaking is stopped for a while, because every new start may read everything */
  const off = new Set(); let nq = Promise.resolve(), idle = 0, wake = 0;
  const net = (why, on) => {
    const was = off.size; on ? off.delete(why) : off.add(why);
    if (!was !== !off.size) nq = nq.then(() => off.size ? F.disableNetwork(fs) : F.enableNetwork(fs)).catch(() => {});
  };
  STORE.online = () => !off.size;
  const rest = () => {
    clearTimeout(idle); clearTimeout(wake);
    if (!document.hidden) return net('hid', true);
    idle = setTimeout(async () => {
      if (!document.hidden || bye) return;
      const n = await kept(), w = STORE.stuck();
      if (jobs || Date.now() - lastJob < 6e4 || n > 0 && !w) return rest();
      net('hid', false);
      /* what waits for the new quota goes out then, also if nobody looks */
      if (n > 0 && w === 'quota') wake = setTimeout(() => { net('hid', true); rest(); }, STORE.reset() - Date.now() + 6e4 + Math.random() * 18e4);
    }, 12e4);
  };
  document.addEventListener('visibilitychange', rest); addEventListener('online', () => { net('hid', true); rest(); if (line1) tell(); }); addEventListener('offline', () => { if (line1) tell(); }); rest();
  const starts = []; let most = 15, pause = 6e5, lt = 0;
  STORE.again = () => { clearTimeout(lt); starts.length = 0; net('loop', true); tell(); };
  try {
    new PerformanceObserver(l => {
      for (const r of l.getEntries()) if (/\.Firestore\/Listen\/channel\?/.test(r.name) && !/[?&]SID=/.test(r.name)) starts.push(Date.now());
      while (starts.length && Date.now() - starts[0] > 6e5) starts.shift();
      if (starts.length < most || off.has('loop')) return;
      starts.length = 0; most = 4; net('loop', false); tell(); lt = setTimeout(STORE.again, pause); pause = Math.min(pause * 3, 72e5);
    }).observe({ type: 'resource' });
  } catch {}

  /* Every entry on a device has a time of its own (auth_time), and it stays the same until that device leaves.
     The manager approves each one: members/<address> holds l (approved entries), x (refused ones) and c (whatever began before it is approved).
     firestore.rules checks the same thing, so a device that nobody approved receives nothing */
  const CUT = 1798162081;
  STORE.cut = CUT; STORE.ses = () => ses;
  const fine = d => ses < (d.c ?? CUT) || (d.l || []).includes(ses);
  const sesOf = async u => {
    const k = u.email.toLowerCase() + ' ';
    try { const t = +(await u.getIdTokenResult()).claims.auth_time; if (t) { mem('ses', k + t); return t; } } catch {}
    const o = mem('ses') || ''; return o.startsWith(k) ? +o.slice(k.length) || 0 : 0;
  };
  /* a few words about this device, so the manager knows what he approves */
  const about = () => {
    const a = navigator.userAgent, mac = /Mac/.test(a), pad = /iPad/.test(a) || mac && navigator.maxTouchPoints > 1,
      os = /iPhone|iPod/.test(a) ? 'אייפון' : pad ? 'אייפד' : /Android/.test(a) ? (/Mobile/.test(a) ? 'טלפון אנדרואיד' : 'טאבלט אנדרואיד') : /Windows/.test(a) ? 'מחשב Windows' : mac ? 'מחשב Mac' : 'מכשיר אחר',
      br = window.ILAN ? 'האפליקציה' : matchMedia('(display-mode: standalone)').matches || navigator.standalone === true ? 'מהסמל במסך הבית' : /SamsungBrowser/.test(a) ? 'Samsung' : /Edg/.test(a) ? 'Edge' : /OPR\//.test(a) ? 'Opera' : /Firefox|FxiOS/.test(a) ? 'Firefox' : /CriOS|Chrome\//.test(a) ? 'Chrome' : /Safari\//.test(a) ? 'Safari' : '';
    return os + (br ? ' · ' + br : '');
  };

  STORE.about = about;

  /* Personal entry: every person gets an account that exists only for this site. Its address belongs to the site's own domain,
     its password is random and lives only in the link. Without a member record such an account opens nothing (firestore.rules). */
  const DOM = '@' + firebaseConfig.authDomain, KEY = /k[a-z2-7]{20}\.[a-z2-7]{32}/;
  const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), x => 'abcdefghijklmnopqrstuvwxyz234567'[x % 32]).join('');
  const newKey = () => 'k' + rnd(20) + '.' + rnd(32), split = k => { const [i, s] = k.split('.'); return [i + DOM, s]; };
  const isKey = m => !!m && m.endsWith(DOM), code = e => String(e?.code || '');
  const why = e => /network|unavailable/.test(code(e)) ? 'net' : /not-allowed|admin-restricted/.test(code(e)) ? 'off' : /too-many/.test(code(e)) ? 'many' : 'bad';
  STORE.why = why;
  const enterKey = async k => { await A.signInWithEmailAndPassword(auth, ...split(k)); mem('mykey', k); };
  /* an entry that still works is kept: entering again would be a new entry, and the manager would have to approve it again */
  const alive = async u => { try { await u.getIdToken(true); return true; } catch (e) { return why(e) === 'net'; } };
  /* the manager makes links for others over a separate, memory-only connection, so his own sign-in is not touched */
  const side = async f => {
    const a = initializeApp(firebaseConfig, 's' + rnd(8)), t = A.initializeAuth(a, { persistence: A.inMemoryPersistence });
    try { return await f(t, a); } finally { try { await A.signOut(t); } catch {} deleteApp(a).catch(() => {}); }
  };
  STORE.mkKey = async () => { const k = newKey(); await side(t => A.createUserWithEmailAndPassword(t, ...split(k))); return { email: split(k)[0], k }; };
  STORE.reKey = async k => { const n = k.split('.')[0] + '.' + rnd(32); await side(async t => { const c = await A.signInWithEmailAndPassword(t, ...split(k)); await A.updatePassword(c.user, split(n)[1]); }); return n; };
  STORE.rmKey = k => side(async t => { const c = await A.signInWithEmailAndPassword(t, ...split(k)); await A.deleteUser(c.user); });
  /* whose link is this? asked on the side, before anything changes on this device */
  const whoIs = k => side(async (t, a) => {
    const c = await A.signInWithEmailAndPassword(t, ...split(k)), d = await F.getDoc(F.doc(F.getFirestore(a), 'members', c.user.email.toLowerCase()));
    return d.exists() ? d.data().name || '' : '';
  });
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
    try { await send(F.setDoc(ref('joins/' + mail), { name, at: Date.now(), g: L.g, k }), true); } catch (e) { kerr = 'grp'; spent('g'); try { await A.deleteUser(c.user); } catch {} throw e; }
    mem('mykey', k); spent('g');
  })();

  /* removes the family data kept on this device */
  const wipe = async () => { stop?.(); try { await F.terminate(fs); await F.clearIndexedDbPersistence(fs); } catch {} };
  /* inside the Android app: Google opens in the phone's browser, and its answer comes back to the app */
  const fromG = x => A.signInWithCredential(auth, A.GoogleAuthProvider.credential(x.i || null, x.a || null));
  if (window.ILAN) { addEventListener('ilan', e => { if (e.detail.k === 'google' && e.detail.v) fromG(e.detail.v).catch(() => {}); }); ILAN.ready('site'); }
  STORE.signIn = () => { if (window.ILAN) return ILAN.ask('google').then(fromG, e => { if (e.code === 'again') return new Promise(() => {}); throw e; }); const g = new A.GoogleAuthProvider(); g.setCustomParameters({ prompt: 'select_account' }); return A.signInWithPopup(auth, g); };
  /* nothing stays on this device. g: what the entrance screen says afterwards */
  const leave = async g => {
    bye = true; stop?.();
    try { await A.signOut(auth); } catch {}
    for (const k of ['mykey', 'seen', 'was', 'ask', 'ses', 'nm']) mem(k, null);
    if (g) mem('gone', g);
    await wipe(); location.reload();
  };
  STORE.signOut = async () => {
    /* a request that nobody waits for any more is taken back */
    if (current.state === 'dev' && current.how === 'sent') await Promise.race([note({ ...line(), w: 0 }), new Promise(r => setTimeout(r, 1500))]).catch(() => {});
    return leave('');
  };
  /* one line about this device, which only the manager can read */
  const line = () => ({ t: Date.now(), s: ses, n: about(), w: 0, o: '' });
  const note = async (e, at) => {
    dvI ||= mem('dev') || rnd(8); mem('dev', dvI);
    const p = ref('seen/' + me.email), v = { d: { [dvI]: e } };
    if (at) return F.setDoc(p, { at, ...v }, { merge: true });
    try { await F.setDoc(p, v, { merge: true }); } catch (x) { if (!/permission-denied/.test(code(x))) throw x; await F.setDoc(p, { at: 0, ...v }, { merge: true }); }
  };
  /* this device asks the manager to let it in. o: the name of somebody who opened a link that is not his */
  STORE.askIn = async (o = '') => {
    await send(note({ ...line(), w: 1, o: String(o).slice(0, 60) }), true);
    if (!o) { mem('ask', String(ses)); if (current.state === 'dev') emit({ state: 'dev', me, num: ses, how: 'sent' }); }
  };
  STORE.notMe = async o => { if (o) await STORE.askIn(o); await leave(o ? 'oth' : 'not'); };
  STORE.askJoin = async name => { await send(F.setDoc(ref('joins/' + me.email), { name, at: Date.now() }), true); emit({ state: 'waiting', me }); };

  STORE.watch = (path, next, fail, q = {}) => {
    /* metadata events tell when cached data was confirmed by the server, even if nothing changed; other metadata events are dropped */
    const M = { includeMetadataChanges: true };
    let first = true, sure = false, seen = null;
    /* going offline and coming back are not news: only the first time that the server confirmed what is here */
    const same = (c, ch) => { if (!first && !ch && (c || sure)) return true; first = false; if (!c) sure = true; return false; };
    if (path.split('/').length % 2 === 0) return F.onSnapshot(ref(path), M, s => {
      const d = s.exists() ? s.data() : null, j = JSON.stringify(d), ch = j !== seen;
      if (same(s.metadata.fromCache, ch)) return;
      seen = j; next(d, s.metadata.fromCache);
    }, fail);
    const c = [];
    if (q.where) c.push(F.where(...q.where));
    if (q.order) c.push(F.orderBy(q.order, 'desc'));
    c.push(F.limit(q.limit || 3000));
    return F.onSnapshot(F.query(F.collection(fs, path), ...c), M, s => {
      if (same(s.metadata.fromCache, s.docChanges().length > 0)) return;
      next(Object.fromEntries(s.docs.map(d => [d.id, d.data()])), s.metadata.fromCache);
    }, fail);
  };
  /* one all-or-nothing write. items: [path, data | null, 'merge' | 'fields']. 'fields' changes only the fields that are named, and null takes a field away,
     so two devices that were offline together do not wipe out each other's changes. quiet: not a change that somebody made.
     Gives 'sent', or 'kept' when it waits on this device */
  STORE.fields = true;
  STORE.batch = async (items, quiet) => {
    const b = F.writeBatch(fs);
    for (const [p, d, how] of items) d === null ? b.delete(ref(p)) : how === 'merge' ? b.set(ref(p), clean(d), { merge: true })
      : how === 'fields' ? b.set(ref(p), Object.fromEntries(Object.entries(clean(d)).map(([k, v]) => [k, v === null ? F.deleteField() : v])), { mergeFields: Object.keys(d) })
      : b.set(ref(p), clean(d));
    const r = await send(b.commit(), quiet);
    if (r === 'kept' && !quiet && items.some(([p]) => /^(members|keys|invites)\//.test(p))) STORE.onLate?.();
    return r;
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
  STORE.putPhoto = async (d, id = STORE.newId()) => { await send(F.setDoc(ref('photos/' + id), { by: me.email, at: Date.now(), d }), true); return id; };
  /* tells the manager when this person was last here and on which device; at most once in three hours */
  const seenNow = async () => {
    if (mem('seenS') === String(ses) && Date.now() - (+mem('seen') || 0) < 108e5) return;
    try { await send(note(line(), Date.now()), true); mem('seen', String(Date.now())); mem('seenS', String(ses)); } catch {}
  };

  if (L.k && !KEY.test(L.k)) { kerr = 'bad'; spent('k'); }
  if (L.k) {
    await auth.authStateReady();
    const cur = auth.currentUser;
    if (cur && cur.email !== split(L.k)[0]) {
      /* somebody else is signed in on this device, so ask first. After signing out the page loads again and uses the link */
      const yes = await new Promise(r => {
        STORE.swap = r; emit({ state: 'swap', me: { email: cur.email, name: isKey(cur.email) ? mem('nm') || '' : cur.displayName || cur.email } });
        whoIs(L.k).then(n => { if (n && current.state === 'swap') emit({ ...current, to: n }); }).catch(() => {});
      });
      if (yes) return STORE.signOut();
      spent('k');
    } else if (cur && await alive(cur)) { if (!mem('mykey')) mem('mykey', L.k); spent('k'); }
    else try { await enterKey(L.k); spent('k'); } catch (e) { if (!cur) kerr = why(e); if (cur || kerr !== 'net') spent('k'); }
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
      return emit({ state: 'out', inv: !!L.i, grp: !!L.g, upd: !!L.u, kerr: g === '1' ? 'gone' : g || kerr });
    }
    me = { email: u.email.toLowerCase(), name: u.displayName || u.email, key: isKey(u.email.toLowerCase()) };
    const mine = 'members/' + me.email, named = d => { if (me.key && d?.name) me.name = d.name; };
    try {
      ses = await sesOf(u);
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
      let role = null, dev = false, tried = false, how = '';
      const into = m => { role = m.role; dev = false; named(m); mem('was', me.email); mem('nm', me.name); mem('ask', null); emit({ state: 'in', me, role, m }); seenNow(); setTimeout(async () => { if (!line1 && await kept() > 0) tell(); }, 5e3); };
      /* The owner of the site approves his own entries: only he, or a manager who is approved already, can write this */
      const pass = async d => {
        if (ses ? fine(d) : mem('was') === me.email) return true;
        if (d.role !== 'admin' || !ses || tried) return false;
        tried = true;
        try { await F.setDoc(ref(mine), { l: [...(d.l || []), ses].slice(-60) }, { merge: true }); return true; } catch { return false; }
      };
      const wait = d => {
        const was = mem('was') === me.email, no = (d.x || []).includes(ses);
        named(d); dev = true;
        if (!ses) return emit({ state: 'error', me });
        /* it was approved once, and the manager took it back */
        if (no && was) return leave('cut');
        const h = no ? 'no' : mem('ask') === String(ses) ? 'sent' : me.key && !was ? 'ask' : 'send';
        if (h === how) return;
        how = h; emit({ state: 'dev', me, num: ses, how: h });
        /* an account of Google says by itself who it is, and so does a device that was in already */
        if (h === 'send') STORE.askIn().then(() => { how = 'sent'; }, () => { how = ''; if (current.state === 'dev') emit({ state: 'dev', me, num: ses, how: 'err' }); });
      };
      const step = async d => await pass(d) ? into(d) : wait(d);
      if (s.exists()) await step(s.data()); else emit({ state: j ? 'waiting' : 'join', me, bad });
      if (bye) return;
      stop = F.onSnapshot(ref(mine), async d => {
        if (d.metadata.fromCache || bye) return;
        const m = d.exists() ? d.data() : null;
        if (!m) { if (role || dev) location.reload(); return; }
        if (!role) return step(m);
        if (m.role !== role) return location.reload();
        if (!await pass(m)) leave('cut');
      }, () => {
        const l = (mem('re') || '').split(',').map(Number).filter(t => t && Date.now() - t < 864e5);
        if (role && l.length < 4 && !l.some(t => Date.now() - t < 6e4 * 4 ** l.length)) { mem('re', [...l, Date.now()].join()); location.reload(); }
      });
    } catch (e) { console.error(e); emit({ state: 'error', me }); }
  });
}
