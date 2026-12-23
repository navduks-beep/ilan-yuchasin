/* Works on the device itself, away from the page: finds faces, and separates a person from the background.
   No picture leaves the device. The engine and the models are in ../ai, and their licences in ../ai/README.md */
import * as ort from '../ai/ort.mjs?v=1';

const SIZE = { run: 3798999, face: 143647, person: 206194, cut: 6094715, hat: 2136661 };
let tell = () => {}, need = 0, got = 0;

async function load(name) {
  const r = await fetch(new URL('../ai/' + name + '.bin?v=1', import.meta.url));
  if (!r.ok) throw new Error('net');
  const parts = [];
  if (r.body?.getReader) for (const rd = r.body.getReader(); ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; tell(got / need); }
  else parts.push(new Uint8Array(await r.arrayBuffer()));
  const b = new Blob(parts), h = new Uint8Array(await b.slice(0, 2).arrayBuffer());
  return h[0] === 31 && h[1] === 139 ? new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b.arrayBuffer();
}

/* half precision numbers, all of them, once */
let half = null;
const halves = () => half ??= Float32Array.from({ length: 65536 }, (_, n) => { const e = n >> 10 & 31, m = n & 1023, s = n >> 15 ? -1 : 1; return e === 31 ? (m ? NaN : s * Infinity) : e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * m / 1024; });
/* the packed model back to a usual ONNX file: big weights are one byte each, with a scale for every channel */
function unpack(buf) {
  const n = new DataView(buf).getUint32(4, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))), H = halves();
  let p = 8 + n; const S = new Float32Array(buf, p, h.s); p += 4 * h.s;
  const F = new Uint16Array(buf, p, h.h); p += 2 * h.h; p += (4 - 2 * h.h % 4) % 4;
  const K = new Uint8Array(buf, p, h.k), Q = new Int8Array(buf, p + h.k), o = new Uint8Array(h.n);
  let a = 0, k = 0, s = 0, f = 0, q = 0;
  for (const [at, c, g] of h.t) {
    o.set(K.subarray(k, k + at - a), a); k += at - a;
    const v = new Float32Array(c);
    if (g) { const w = c / g; for (let i = 0; i < g; i++) { const z = S[s++]; for (let j = 0; j < w; j++) v[i * w + j] = Q[q++] * z; } }
    else for (let i = 0; i < c; i++) v[i] = H[F[f++]];
    o.set(new Uint8Array(v.buffer), at); a = at + 4 * c;
  }
  o.set(K.subarray(k), a);
  return o;
}

let engine = null; const nets = {};
const ready = () => engine ??= load('run').then(b => { ort.env.wasm.numThreads = 1; ort.env.wasm.wasmBinary = b; ort.env.logLevel = 'error'; }).catch(e => { engine = null; throw e; });
const net = async n => (await ready(), nets[n] ??= load(n).then(b => ort.InferenceSession.create(unpack(b), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })).catch(e => { delete nets[n]; throw e; }));
const plan = l => { got = 0; need = l.reduce((a, n) => a + (n === 'run' ? engine ? 0 : SIZE.run : nets[n] ? 0 : SIZE[n]), 0) || 1; };
async function run(n, data, size) {
  const s = await net(n), r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, size, size]) });
  return s.outputNames.map(k => r[k].data);
}

/* rgba pixels to the numbers each model expects */
const planes = (d, size, f) => { const n = size * size, o = new Float32Array(3 * n); for (let i = 0; i < n; i++) f(d[i * 4], d[i * 4 + 1], d[i * 4 + 2], o, i, n); return o; };

async function faces({ d }) {
  plan(['run', 'face']);
  const s = await net('face'), r = await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', planes(d, 320, (R, G, B, o, i, n) => { o[i] = B; o[i + n] = G; o[i + 2 * n] = R; }), [1, 3, 320, 320]) }), l = [];
  for (const z of [8, 16, 32]) {
    const n = 320 / z, c = r['cls_' + z].data, b = r['obj_' + z].data, x = r['bbox_' + z].data, cl = v => Math.min(1, Math.max(0, v));
    for (let i = 0; i < n * n; i++) {
      const sc = Math.sqrt(cl(c[i]) * cl(b[i])); if (sc < .52) continue;
      const w = Math.exp(x[i * 4 + 2]) * z, h = Math.exp(x[i * 4 + 3]) * z;
      l.push([(i % n + x[i * 4]) * z - w / 2, ((i / n | 0) + x[i * 4 + 1]) * z - h / 2, w, h, sc]);
    }
  }
  const over = (a, b) => { const x = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])), y = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])); return x * y / (a[2] * a[3] + b[2] * b[3] - x * y); }, o = [];
  for (const q of l.sort((a, b) => b[4] - a[4])) if (o.length < 24 && o.every(k => over(k, q) < .3)) o.push(q);
  return o;
}

/* ---------- small picture arithmetic, on numbers between 0 and 1 ---------- */
function size(a, w, h, W, H) {
  if (w === W && h === H) return Float32Array.from(a);
  const o = new Float32Array(W * H), X = new Int32Array(W), T = new Float32Array(W);
  for (let x = 0; x < W; x++) { const v = Math.min(w - 1.001, Math.max(0, (x + .5) * w / W - .5)); X[x] = v; T[x] = v - X[x]; }
  for (let y = 0; y < H; y++) { const v = Math.min(h - 1.001, Math.max(0, (y + .5) * h / H - .5)), r = (v | 0) * w, t = v - (v | 0); for (let x = 0; x < W; x++) { const i = r + X[x], u = T[x], p = a[i] + (a[i + 1] - a[i]) * u, q = a[i + w] + (a[i + w + 1] - a[i + w]) * u; o[y * W + x] = p + (q - p) * t; } }
  return o;
}
function box(a, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1, c = (v, m) => v < 0 ? 0 : v > m ? m : v;
  for (let y = 0; y < h; y++) { const k = y * w; let s = 0; for (let i = -r; i <= r; i++) s += a[k + c(i, w - 1)]; for (let x = 0; x < w; x++) { t[k + x] = s / n; s += a[k + c(x + r + 1, w - 1)] - a[k + c(x - r, w - 1)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += t[c(i, h - 1) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[c(y + r + 1, h - 1) * w + x] - t[c(y - r, h - 1) * w + x]; } }
  return o;
}
const blur = (a, w, h, r) => r < 1 ? a : box(box(a, w, h, r), w, h, r);
/* lets the edges of a mask follow the edges of the picture */
function guide(I, p, w, h, r, e) {
  const n = w * h, M = f => { const t = new Float32Array(n); for (let i = 0; i < n; i++) t[i] = f(i); return t; }, mI = box(I, w, h, r), mp = box(p, w, h, r), ip = box(M(i => I[i] * p[i]), w, h, r), ii = box(M(i => I[i] * I[i]), w, h, r);
  const a = M(i => (ip[i] - mI[i] * mp[i]) / (ii[i] - mI[i] * mI[i] + e)), b = M(i => mp[i] - a[i] * mI[i]);
  return [box(a, w, h, r), box(b, w, h, r)];
}
/* the connected piece that holds the face, without holes inside it */
function piece(a, w, h, f) {
  const n = w * h, L = new Int32Array(n), Q = new Int32Array(n), cnt = [0], fill = (s, id, ok) => { let e = 0, m = 0; Q[e++] = s; L[s] = id; while (m < e) { const i = Q[m++], x = i % w; if (x && !L[i - 1] && ok(i - 1)) L[i - 1] = id, Q[e++] = i - 1; if (x < w - 1 && !L[i + 1] && ok(i + 1)) L[i + 1] = id, Q[e++] = i + 1; if (i >= w && !L[i - w] && ok(i - w)) L[i - w] = id, Q[e++] = i - w; if (i < n - w && !L[i + w] && ok(i + w)) L[i + w] = id, Q[e++] = i + w; } return e; };
  for (let i = 0; i < n; i++) if (!L[i] && a[i] > .5) cnt.push(fill(i, cnt.length, j => a[j] > .5));
  if (cnt.length < 2) return new Float32Array(n);
  let best = 0;
  if (f) { const v = new Map(); for (let y = Math.max(0, f[1] | 0); y < Math.min(h, f[1] + f[3]); y++) for (let x = Math.max(0, f[0] | 0); x < Math.min(w, f[0] + f[2]); x++) { const k = L[y * w + x]; if (k) v.set(k, (v.get(k) || 0) + 1); } best = [...v].sort((p, q) => q[1] - p[1])[0]?.[0] || 0; }
  if (!best) best = cnt.indexOf(Math.max(...cnt.slice(1)));
  const o = new Float32Array(n), out = -1; for (let i = 0; i < n; i++) L[i] = L[i] === best ? 1 : 0;
  const ok = j => !L[j]; for (let x = 0; x < w; x++) { if (!L[x]) fill(x, out, ok); const j = n - w + x; if (!L[j]) fill(j, out, ok); } for (let y = 0; y < h; y++) { if (!L[y * w]) fill(y * w, out, ok); if (!L[y * w + w - 1]) fill(y * w + w - 1, out, ok); }
  for (let i = 0; i < n; i++) o[i] = L[i] === out ? 0 : 1;
  const d = box(o, w, h, 1); for (let i = 0; i < n; i++) d[i] = d[i] > .02 ? 1 : 0; return box(d, w, h, 1);
}

/* q: the picture in three small sizes (a 256, b 512, c 320), its light g at w*h, full light G at W*H, the face f, other faces o, round: an old round cut-out */
async function cut(q) {
  const { w, h, f, o, round } = q, n = w * h;
  plan(['run', 'person', round ? 'hat' : 'cut']);
  const S = size((await run('person', planes(q.a, 256, (R, G, B, z, i, k) => { z[i] = R / 255; z[i + k] = G / 255; z[i + 2 * k] = B / 255; }), 256))[0], 256, 256, w, h);
  const [fx, fy, fw, fh] = f || [w * .3, h * .3, w * .4, h * .4];
  /* above the face there may be a hat */
  let hat = new Float32Array(n); for (let y = 0; y < Math.min(h, fy + fh * .12); y++) for (let x = 0; x < w; x++) if (((x - fx - fw / 2) / (fw * 1.25)) ** 2 + ((y - fy - fh * .12) / fh) ** 2 < 1) hat[y * w + x] = 1; hat = blur(hat, w, h, Math.max(1, Math.round(fw * .06)));
  let A = null, fine = false;
  if (!round) {
    const M = size((await run('cut', planes(q.b, 512, (R, G, B, z, i, k) => { z[i] = R / 127.5 - 1; z[i + k] = G / 127.5 - 1; z[i + 2 * k] = B / 127.5 - 1; }), 512))[0], 512, 512, w, h);
    const D = box(S.map(v => v > .3 ? 1 : 0), w, h, Math.max(2, Math.round(fw * .06))); let sum = 1, ex = 0, ms = 0, bx = 0, bn = 0;
    for (let i = 0; i < n; i++) { sum += S[i]; if (D[i] < .02) ex += M[i] * (1 - hat[i]); ms += S[i] * (1 - M[i]); }
    for (let y = Math.max(0, fy + fh / 8 | 0); y < Math.min(h, fy + fh * 7 / 8); y++) for (let x = Math.max(0, fx + fw / 6 | 0); x < Math.min(w, fx + fw * 5 / 6); x++) { bx += M[y * w + x]; bn++; }
    /* the fine model is trusted when it agrees with the simple one about what is a person */
    fine = bx / Math.max(1, bn) > .93 && ex / sum < .14 && ms / sum < .18; if (fine) A = M;
  }
  if (!A) {
    if (!round) { plan(['hat']); }
    const U = (await run('hat', (() => { let m = 1; for (let i = 0; i < q.c.length; i++) if (i % 4 < 3 && q.c[i] > m) m = q.c[i]; return planes(q.c, 320, (R, G, B, z, i, k) => { z[i] = (R / m - .485) / .229; z[i + k] = (G / m - .456) / .224; z[i + 2 * k] = (B / m - .406) / .225; }); })(), 320))[0];
    let lo = 1e9, hi = -1e9; for (const v of U) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const u = size(U, 320, 320, w, h), p = new Float32Array(n); for (let i = 0; i < n; i++) p[i] = Math.max(S[i], (u[i] - lo) / (hi - lo + 1e-6) * hat[i]);
    const [a, b] = guide(q.g, p, w, h, Math.max(2, Math.round(Math.min(w, h) * .018)), 2e-3); A = p; for (let i = 0; i < n; i++) A[i] = Math.min(1, Math.max(0, (a[i] * q.g[i] + b[i] - .15) / .7));
  }
  tell(1);
  /* other people: what is closer to their face than to this one goes away, except the hat */
  if (o?.length) {
    const T = new Float32Array(n).fill(1), far = (F, x, y) => { const dx = (x - F[0] - F[2] / 2) / F[2], dy = (y - F[1] - F[3] / 2) / F[3]; return Math.hypot(dx, dy > 0 ? dy * .35 : dy * .8); };
    for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const m = far([fx, fy, fw, fh], x, y) * .85; for (const k of o) T[i] = Math.min(T[i], Math.max(0, Math.min(1, (far(k, x, y) - m) / .12 + .5))); T[i] = Math.max(T[i], hat[i] * .95); }
    const t = blur(T, w, h, Math.max(1, Math.round(fw * .02))); for (let i = 0; i < n; i++) A[i] *= t[i];
  }
  if (!q.all) { const b = piece(A, w, h, f); for (let i = 0; i < n; i++) A[i] *= b[i]; }
  if (round) for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) { const d = Math.hypot((x - w / 2 + .5) / (w / 2), (y - h / 2 + .5) / (h / 2)); A[i] *= Math.min(1, Math.max(0, (.93 - d) * 40)); }
  /* to the full size: the edge follows the real picture */
  const { W, H, G } = q, [a, b] = guide(q.g, A, w, h, Math.max(1, Math.round(Math.min(w, h) * .006)), fine ? 6e-4 : 2e-3), a1 = size(a, w, h, W, H), b1 = size(b, w, h, W, H), A1 = size(A, w, h, W, H), out = new Uint8ClampedArray(W * H); let on = 0;
  for (let i = 0; i < out.length; i++) { const v = A1[i], e = v < .02 || v > .98 ? v : Math.min(1, Math.max(0, (a1[i] * G[i] / 255 + b1[i]) * .7 + v * .3)); out[i] = (e - .04) / .92 * 255; on += e; }
  return { a: out, part: on / out.length, fine };
}

const jobs = { faces, cut }; let line = Promise.resolve();
onmessage = e => { const { id, op, q } = e.data; line = line.then(async () => { let l = 0; tell = p => { if (p - l > .01 || p >= 1) { l = p; postMessage({ id, p: Math.min(1, p) }); } }; try { const r = await jobs[op](q); postMessage({ id, r }, r.a ? [r.a.buffer] : []); } catch (x) { postMessage({ id, e: String(x?.message || x) }); } }); };
