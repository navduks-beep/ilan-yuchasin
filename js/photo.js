/* The picture editor. It opens over whatever is on the screen and gives back a new picture; nothing is saved here.
   Everything is done on the device: cutting, light and colour, background, cleaning, straightening a document. */
const cv = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
const X = c => c.getContext('2d', { willReadFrequently: true }), lim = (v, a, b) => Math.min(b, Math.max(a, v)), px = c => X(c).getImageData(0, 0, c.width, c.height);
const fitIn = (c, m) => { const k = Math.min(1, m / Math.max(c.width, c.height)), o = cv(c.width * k, c.height * k), x = X(o); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, o.width, o.height); return o; };
const light = d => { const n = d.length / 4, o = new Float32Array(n); for (let i = 0; i < n; i++) o[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114; return o; };
const calm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- the helper that runs beside the page ---------- */
let ai = null, aiN = 0, aiT = 0; const wait = new Map();
function ask(op, q, on, move = []) {
  clearTimeout(aiT);
  if (!ai) { ai = new Worker(new URL('./ai.js?v=1', import.meta.url), { type: 'module' }); ai.onmessage = e => { const { id, r, e: x, p } = e.data, w = wait.get(id); if (!w) return; if (p !== undefined) return w.on?.(p); wait.delete(id); x ? w.no(new Error(x)) : w.ok(r); }; ai.onerror = () => { for (const w of wait.values()) w.no(new Error('worker')); wait.clear(); ai = null; }; }
  return new Promise((ok, no) => { const id = ++aiN; wait.set(id, { ok, no, on }); ai.postMessage({ id, op, q }, move); });
}
/* the helper holds a lot of memory, so it goes away a little after the editor is closed */
const rest = () => { clearTimeout(aiT); aiT = setTimeout(() => { ai?.terminate(); ai = null; wait.clear(); }, 20000); };
async function findFaces(c) { const k = 320 / Math.max(c.width, c.height), s = cv(320, 320), x = X(s); x.imageSmoothingQuality = 'high'; x.drawImage(c.width > 900 ? fitIn(c, 900) : c, 0, 0, c.width * k, c.height * k); return (await ask('faces', { d: px(s).data })).map(f => [f[0] / k, f[1] / k, f[2] / k, f[3] / k]).filter((f, i, l) => f[2] > 6 && f[2] > Math.max(...l.map(q => q[2])) * .3); }

/* ---------- light and colour ---------- */
function box(a, w, h, r) {
  const t = new Float32Array(w * h), o = new Float32Array(w * h), n = 2 * r + 1, c = (v, m) => v < 0 ? 0 : v > m ? m : v;
  for (let y = 0; y < h; y++) { const k = y * w; let s = 0; for (let i = -r; i <= r; i++) s += a[k + c(i, w - 1)]; for (let x = 0; x < w; x++) { t[k + x] = s / n; s += a[k + c(x + r + 1, w - 1)] - a[k + c(x - r, w - 1)]; } }
  for (let x = 0; x < w; x++) { let s = 0; for (let i = -r; i <= r; i++) s += t[c(i, h - 1) * w + x]; for (let y = 0; y < h; y++) { o[y * w + x] = s / n; s += t[c(y + r + 1, h - 1) * w + x] - t[c(y - r, h - 1) * w + x]; } }
  return o;
}
/* what the picture needs: where its dark and bright ends are, how dark its middle is, and a tone curve for each part of it */
function measure(base) {
  const c = fitIn(base, 256), w = c.width, h = c.height, d = px(c).data, Y = light(d), n = Y.length, s = Float32Array.from(Y).sort(), lo = s[n * .007 | 0], hi = Math.max(lo + 40, s[Math.min(n - 1, n * .993 | 0)]);
  const md = lim((s[n >> 1] - lo) / (hi - lo), .05, .95), g = lim(Math.log(.46) / Math.log(md), .74, 1.22), A = new Float32Array(256); for (let v = 0; v < 256; v++) A[v] = 255 * lim((v - lo) / (hi - lo), 0, 1) ** g;
  const N = 4, L = []; for (let ty = 0; ty < N; ty++) for (let tx = 0; tx < N; tx++) { const H = new Float32Array(256), x0 = tx * w / N | 0, x1 = (tx + 1) * w / N | 0, y0 = ty * h / N | 0, y1 = (ty + 1) * h / N | 0; let m = 0, ex = 0; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { H[A[Y[y * w + x] | 0] | 0]++; m++; } const cl = Math.max(1, 1.6 * m / 256); for (let v = 0; v < 256; v++) if (H[v] > cl) { ex += H[v] - cl; H[v] = cl; } const T = new Float32Array(256); let q = 0; for (let v = 0; v < 256; v++) { q += H[v] + ex / 256; T[v] = q * 255 / Math.max(1, m); } L.push(T); }
  let r = 0, gg = 0, b = 0; for (let i = 0; i < n; i++) { r += d[i * 4] - Y[i]; gg += d[i * 4 + 1] - Y[i]; b += d[i * 4 + 2] - Y[i]; }
  return { A, L, N, cast: [r / n, gg / n, b / n] };
}
const plainAd = a => !a.auto && !a.l && !a.c && !a.s && !a.w && !a.h;
function tune(D, w, h, a, M, rad) {
  if (plainAd(a)) return;
  const n = w * h, au = a.auto ? 1 : 0, Y = light(D), F = new Float32Array(256), N = M.N, sh = a.h * 1.7 + au * .38, B = sh ? box(Y, w, h, Math.max(1, Math.round(rad))) : null, [cr, cg, cb] = M.cast.map(v => v * .34 * au), sat = (1 + .1 * au) * (a.s > 0 ? 1 + a.s * .9 : 1 + a.s);
  for (let v = 0; v < 256; v++) { let t = (v / 255) ** (2 ** (-a.l * .95)); t = a.c > 0 ? t + (t * t * (3 - 2 * t) - t) * a.c * 1.1 : t + (.5 + (t - .5) * .45 - t) * -a.c; F[v] = lim(t, 0, 1) * 255; }
  const tx = new Int32Array(w), ux = new Float32Array(w); for (let x = 0; x < w; x++) { const v = lim((x + .5) / w * N - .5, 0, N - 1.001); tx[x] = v; ux[x] = v - tx[x]; }
  for (let y = 0, i = 0; y < h; y++) {
    const v = lim((y + .5) / h * N - .5, 0, N - 1.001), ty = v | 0, uy = v - ty;
    for (let x = 0; x < w; x++, i++) {
      const y0 = Y[i]; let q = y0;
      if (au) { const e = M.A[y0 | 0], k = e | 0, t = ty * N + tx[x], u = ux[x], p1 = M.L[t][k] * (1 - u) + M.L[t + 1][k] * u, p2 = M.L[t + N][k] * (1 - u) + M.L[t + N + 1][k] * u; q = e * .62 + (p1 * (1 - uy) + p2 * uy) * .38; }
      q = F[lim(q, 0, 255) | 0]; if (B) q += lim((y0 - B[i]) * sh, -26, 26);
      const k = sat * lim(Math.sqrt((q + 12) / (y0 + 12)), .75, 1.5), j = i * 4;
      D[j] = q + (D[j] - y0 - cr) * k + a.w * 24; D[j + 1] = q + (D[j + 1] - y0 - cg) * k + a.w * 4; D[j + 2] = q + (D[j + 2] - y0 - cb) * k - a.w * 26;
    }
  }
}
const STY = { '': 'רגיל', bw: 'שחור-לבן', sep: 'גוון חום', soft: 'רך', viv: 'חי' };
function style(D, k) {
  if (!k) return; const lp = (a, b, t) => a + (b - a) * t;
  for (let i = 0; i < D.length; i += 4) {
    const r = D[i], g = D[i + 1], b = D[i + 2], y = r * .299 + g * .587 + b * .114;
    if (k === 'bw') { const t = y / 255, v = 255 * (t + (t * t * (3 - 2 * t) - t) * .35); D[i] = D[i + 1] = D[i + 2] = v; }
    else if (k === 'sep') { const t = y / 255, u = t < .5 ? t * 2 : t * 2 - 1, a = t < .5 ? [36, 23, 14] : [152, 119, 84], c = t < .5 ? [152, 119, 84] : [253, 245, 226]; for (let q = 0; q < 3; q++) D[i + q] = lp(a[q], c[q], u); }
    else if (k === 'soft') { for (let q = 0; q < 3; q++) D[i + q] = 26 + lp(y, D[i + q], .9) * .87 + (q === 0 ? 6 : q === 2 ? -4 : 0); }
    else for (let q = 0; q < 3; q++) { const t = lim(lp(y, D[i + q], 1.28), 0, 255) / 255; D[i + q] = 255 * (t + (t * t * (3 - 2 * t) - t) * .3); }
  }
}
/* a photographed page: the shadow on the paper goes, and the paper turns white */
function paper(D, w, h) {
  const Y = light(D), W = 90, H = Math.max(8, Math.round(90 * h / w)), s = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = []; for (let j = 0; j < 5; j++) for (let i = 0; i < 5; i++) v.push(Y[Math.min(h - 1, ((y + (j + .5) / 5) / H * h) | 0) * w + Math.min(w - 1, ((x + (i + .5) / 5) / W * w) | 0)]); v.sort((a, b) => b - a); s[y * W + x] = v[4]; }
  let t = s; for (let k = 0; k < 3; k++) { const m = new Float32Array(t.length); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let q = 0; for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) q = Math.max(q, t[lim(y + j, 0, H - 1) * W + lim(x + i, 0, W - 1)]); m[y * W + x] = q; } t = m; } t = box(box(t, W, H, 4), W, H, 3);
  for (let y = 0, i = 0; y < h; y++) { const v = lim((y + .5) * H / h - .5, 0, H - 1.001), r = v | 0, u = v - r; for (let x = 0; x < w; x++, i++) { const c = lim((x + .5) * W / w - .5, 0, W - 1.001), q = c | 0, z = c - q, a = r * W + q, b = (t[a] * (1 - z) + t[a + 1] * z) * (1 - u) + (t[a + W] * (1 - z) + t[a + W + 1] * z) * u, k = lim(246 / Math.max(70, b), .9, 2.4), j = i * 4, e = lim(Y[i] * k / 255, 0, 1), f = (e < .55 ? e * .86 : e + (1 - e) * .25) * 255 / Math.max(1, Y[i]); D[j] *= f; D[j + 1] *= f; D[j + 2] *= f; } }
}

/* ---------- a new background ---------- */
const BGS = { cream: ['#fbf5e6', '#e6d9bb'], white: ['#ffffff', '#e9ebef'], sky: ['#cfe0f2', '#8fb0d6'], navy: ['#4a5c93', '#232e57'], sage: ['#d3dfcf', '#9ab394'], rose: ['#f0dcdc', '#cfa6aa'], grey: ['#d8dade', '#8d929c'] }, BGN = { cream: 'שמנת', white: 'לבן', sky: 'תכלת', navy: 'כחול', sage: 'ירוק עדין', rose: 'ורוד עתיק', grey: 'אפור' };
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
function behind(D, w, h, al, bg, hue) {
  const n = w * h, o = new Float32Array(n * 3), k = Math.max(1, Math.round(Math.max(w, h) / 220)), W = Math.ceil(w / k), H = Math.ceil(h / k), s = [0, 0, 0].map(() => new Float32Array(W * H)), A = new Float32Array(W * H), Fw = new Float32Array(W * H), fs = [0, 0, 0].map(() => new Float32Array(W * H)), blurN = (a, r) => box(box(box(a, W, H, r), W, H, r), W, H, r);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const j = Math.min(h - 1, y * k + (k >> 1)) * w + Math.min(w - 1, x * k + (k >> 1)), a = al[j], q = y * W + x, u = Math.max(0, 1 - a * 1.6), f = a > .95 ? 1 : 0; A[q] = u; Fw[q] = f; for (let c = 0; c < 3; c++) { s[c][q] = D[j * 4 + c] * u; fs[c][q] = D[j * 4 + c] * f; } }
  const at = (a, x, y) => { const vx = lim((x + .5) / k - .5, 0, W - 1.001), vy = lim((y + .5) / k - .5, 0, H - 1.001), i = (vy | 0) * W + (vx | 0), u = vx % 1, v = vy % 1; return (a[i] * (1 - u) + a[i + 1] * u) * (1 - v) + (a[i + W] * (1 - u) + a[i + W + 1] * u) * v; };
  let S = null, SA = null, S2 = null, SA2 = null; if (bg.k === 'blur') { const r = Math.max(1, Math.round((bg.v ?? .5) * 9)), r2 = Math.round(Math.max(W, H) * .16); SA = blurN(A, r); S = s.map(q => blurN(q, r)); SA2 = blurN(A, r2); S2 = s.map(q => blurN(q, r2)); }
  /* the edge of the hair and the hat carries some of the old background, so there the colour is taken from inside the person */
  const rf = Math.max(1, Math.round(Math.max(W, H) * .012)), FA = blurN(Fw, rf), FS = fs.map(q => blurN(q, rf)), [c0, c1] = bg.k === 'fam' ? [mix(rgb(hue), [255, 255, 255], .62), mix(rgb(hue), [255, 255, 255], .12)] : (BGS[bg.v] || BGS.cream).map(rgb);
  for (let y = 0, i = 0; y < h; y++) for (let x = 0; x < w; x++, i++) {
    const a = al[i], j = i * 4; if (a >= .995) continue; let b;
    if (S) { const m = at(SA, x, y), t = lim(m * 6, 0, 1), m2 = Math.max(1e-3, at(SA2, x, y)); b = [0, 1, 2].map(c => (m > 1e-3 ? at(S[c], x, y) / m : 0) * t + at(S2[c], x, y) / m2 * (1 - t)); }
    else { const e = Math.hypot((x / w - .5) * 1.1, y / h - .42), t = lim(e * 1.25, 0, 1); b = mix(c0, c1, t * t * (3 - 2 * t)); }
    const f = at(FA, x, y), u = f > .02 ? lim((a - .45) * 2, 0, 1) : 1; for (let c = 0; c < 3; c++) { const p = D[j + c] * u + (f > .02 ? at(FS[c], x, y) / f : 0) * (1 - u); D[j + c] = p * a + b[c] * (1 - a); }
  }
}
/* an old round cut-out: its frame is replaced by a soft continuation of the picture, so the models are not confused */
function noRing(c) {
  const n = 160, s = cv(n, n), x = X(s); x.drawImage(c, 0, 0, n, n); const I = px(s), D = I.data, W = new Float32Array(n * n), P = [0, 1, 2].map(() => new Float32Array(n * n)); for (let i = 0; i < n * n; i++) { const d = Math.hypot(i % n - n / 2 + .5, (i / n | 0) - n / 2 + .5) / (n / 2); W[i] = d < .9 ? 1 : 0; for (let q = 0; q < 3; q++) P[q][i] = D[i * 4 + q] * W[i]; }
  const b = (a, r) => box(box(a, n, n, r), n, n, r), w1 = b(W, 8), w2 = b(W, 40), p1 = P.map(q => b(q, 8)), p2 = P.map(q => b(q, 40)); for (let i = 0; i < n * n; i++) if (!W[i]) for (let q = 0; q < 3; q++) { const t = lim(w1[i] * 8, 0, 1); D[i * 4 + q] = (w1[i] > 1e-3 ? p1[q][i] / w1[i] : 0) * t + p2[q][i] / Math.max(1e-3, w2[i]) * (1 - t); } x.putImageData(I, 0, 0);
  const o = cv(c.width, c.height), y = X(o); y.imageSmoothingQuality = 'high'; y.drawImage(s, 0, 0, o.width, o.height); y.save(); y.beginPath(); y.arc(o.width / 2, o.height / 2, Math.min(o.width, o.height) * .455, 0, Math.PI * 2); y.clip(); y.drawImage(c, 0, 0); y.restore(); return o;
}

/* ---------- cleaning: a painted spot is covered with a similar piece from nearby ---------- */
/* a thin scratch inside the painted area: only the scratch is replaced, and what is around it (an eye, hair) stays */
function thin(D, T, w, h, line, r) {
  const n = w * h, Y = light(D), q = Math.max(2, Math.round(r * .62)), ext = (a, f) => { const t = new Float32Array(n), o = new Float32Array(n); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = a[y * w + x]; for (let i = Math.max(0, x - q); i <= Math.min(w - 1, x + q); i++) v = f(v, a[y * w + i]); t[y * w + x] = v; } for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) { let v = t[y * w + x]; for (let i = Math.max(0, y - q); i <= Math.min(h - 1, y + q); i++) v = f(v, t[i * w + x]); o[y * w + x] = v; } return o; };
  const mn = (a, b) => a < b ? a : b, mx = (a, b) => a > b ? a : b, op = ext(ext(Y, mn), mx), cl = ext(ext(Y, mx), mn), H = [new Float32Array(n), new Float32Array(n)]; for (let i = 0; i < n; i++) { H[0][i] = Y[i] - op[i]; H[1][i] = cl[i] - Y[i]; }
  /* the brush follows the scratch, so near the middle of the stroke it stands out */
  const m = [0, 1].map(k => { const v = []; for (const p of line) { let b = 0; const e = Math.max(1, r * .4); for (let y = Math.max(0, p[1] - e | 0); y <= Math.min(h - 1, p[1] + e); y++) for (let x = Math.max(0, p[0] - e | 0); x <= Math.min(w - 1, p[0] + e); x++) b = mx(b, H[k][y * w + x]); v.push(b); } v.sort((a, b) => a - b); return v[v.length * .4 | 0]; }), k = m[0] >= m[1] ? 0 : 1; if (m[k] < 14 || m[k] < m[1 - k] * 1.12 && line.length > 3) return;
  const th = Math.max(8, m[k] * .3), Z = new Uint8Array(n), near = new Uint8Array(n); let c = 0, a = 0; for (const p of line) { const e = r * .62; for (let y = Math.max(0, p[1] - e | 0); y <= Math.min(h - 1, p[1] + e); y++) for (let x = Math.max(0, p[0] - e | 0); x <= Math.min(w - 1, p[0] + e); x++) if ((x - p[0]) ** 2 + (y - p[1]) ** 2 <= e * e) near[y * w + x] = 1; }
  for (let i = 0; i < n; i++) if (T[i]) { a++; if (H[k][i] > th && near[i]) { Z[i] = 1; c++; } } if (c < a * .015 || c > a * .62) return;
  const g = Math.max(1, Math.round(r * .1)); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!T[i]) continue; let on = 0; for (let v = Math.max(0, y - g); v <= Math.min(h - 1, y + g) && !on; v++) for (let u = Math.max(0, x - g); u <= Math.min(w - 1, x + g); u++) if (Z[v * w + u]) { on = 1; break; } T[i] = on ? 1 : 2; } for (let i = 0; i < n; i++) if (T[i] === 2) T[i] = 0;
}
/* plain: in a document everything that was painted goes, with no trace, and the paper around it takes its place */
function heal(base, pts, r, plain) {
  const m = Math.ceil(r * 7 + 12), x0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[0])) - m)), y0 = Math.max(0, Math.floor(Math.min(...pts.map(p => p[1])) - m)), x1 = Math.min(base.width, Math.ceil(Math.max(...pts.map(p => p[0])) + m)), y1 = Math.min(base.height, Math.ceil(Math.max(...pts.map(p => p[1])) + m)), w = x1 - x0, h = y1 - y0; if (w < 6 || h < 6) return null;
  const I = X(base).getImageData(x0, y0, w, h), old = new ImageData(new Uint8ClampedArray(I.data), w, h), D = I.data, T = new Uint8Array(w * h), P = pts.map(p => [p[0] - x0, p[1] - y0]), line = []; let left = 0;
  P.forEach((p, i) => { const q = P[i - 1] || p, n = Math.max(1, Math.ceil(Math.hypot(p[0] - q[0], p[1] - q[1]) / Math.max(1, r * .4))); for (let k = 1; k <= n; k++) line.push([q[0] + (p[0] - q[0]) * k / n, q[1] + (p[1] - q[1]) * k / n]); });
  for (const p of line) for (let y = Math.max(0, p[1] - r | 0); y <= Math.min(h - 1, p[1] + r); y++) for (let x = Math.max(0, p[0] - r | 0); x <= Math.min(w - 1, p[0] + r); x++) if ((x - p[0]) ** 2 + (y - p[1]) ** 2 <= r * r) T[y * w + x] = 1;
  if (!plain) thin(D, T, w, h, line, r); for (const v of T) left += v; if (!left) return null; const step = Math.max(2, r * 1.1); let last = null;
  for (const p of line) {
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < step && p !== line[line.length - 1]) continue; last = p;
    const R = r * 1.35, bx0 = Math.max(0, p[0] - R | 0), by0 = Math.max(0, p[1] - R | 0), bx1 = Math.min(w - 1, Math.ceil(p[0] + R)), by1 = Math.min(h - 1, Math.ceil(p[1] + R)), S = []; for (let y = by0; y <= by1; y++) for (let x = bx0; x <= bx1; x++) if (T[y * w + x] && (x - p[0]) ** 2 + (y - p[1]) ** 2 <= R * R) S.push(y * w + x); if (!S.length) continue;
    const rw = Math.max(3, Math.round(r * .55)), ring = [], C = new Uint8Array(w * h); for (const i of S) C[i] = 1; for (let y = Math.max(0, by0 - rw); y <= Math.min(h - 1, by1 + rw); y++) for (let x = Math.max(0, bx0 - rw); x <= Math.min(w - 1, bx1 + rw); x++) { const i = y * w + x; if (T[i]) continue; let near = false; for (const [a, b] of [[rw, 0], [-rw, 0], [0, rw], [0, -rw], [rw * .7 | 0, rw * .7 | 0], [-rw * .7 | 0, rw * .7 | 0], [rw * .7 | 0, -rw * .7 | 0], [-rw * .7 | 0, -rw * .7 | 0]]) { const X1 = x + a, Y1 = y + b; if (X1 >= 0 && X1 < w && Y1 >= 0 && Y1 < h && C[Y1 * w + X1]) { near = true; break; } } if (near) ring.push(i); } if (!ring.length) continue;
    if (plain) { const Y = i => D[i * 4] * .299 + D[i * 4 + 1] * .587 + D[i * 4 + 2] * .114, q = ring.map(Y).sort((a, b) => a - b)[ring.length * .4 | 0]; const v = ring.filter(i => Y(i) >= q); ring.length = 0; ring.push(...v); }
    const use = ring.length > 260 ? ring.filter((_, i) => i % Math.ceil(ring.length / 260) === 0) : ring, chk = S.length > 200 ? S.filter((_, i) => i % Math.ceil(S.length / 200) === 0) : S;
    const cost = (dx, dy) => { if (plain) return 1e18; for (const i of chk) { const x = i % w + dx, y = (i / w | 0) + dy; if (x < 0 || y < 0 || x >= w || y >= h || T[y * w + x]) return 1e18; } let n = 0, e = 0; const s = [0, 0, 0], q = [0, 0, 0]; for (const i of use) { const x = i % w + dx, y = (i / w | 0) + dy; if (x < 0 || y < 0 || x >= w || y >= h) continue; const j = y * w + x; if (T[j]) continue; n++; for (let c = 0; c < 3; c++) { const d = D[i * 4 + c] - D[j * 4 + c]; s[c] += d; q[c] += d * d; } } if (n < use.length * .6) return 1e17; for (let c = 0; c < 3; c++) e += q[c] / n - .75 * (s[c] / n) ** 2; return e + Math.hypot(dx, dy) / r * 3; };
    let best = [1e16, 0, 0]; for (const f of [1.6, 2.1, 2.7, 3.5, 4.6, 6]) for (let a = 0; a < 20; a++) { const t = a / 20 * Math.PI * 2 + f, dx = Math.round(Math.cos(t) * r * f), dy = Math.round(Math.sin(t) * r * f), e = cost(dx, dy); if (e < best[0]) best = [e, dx, dy]; }
    for (let z = Math.max(1, Math.round(r / 5)); z >= 1; z = z > 1 ? z >> 1 : 0) for (let k = 0; k < 2; k++) for (const [a, b] of [[z, 0], [-z, 0], [0, z], [0, -z]]) { const e = cost(best[1] + a, best[2] + b); if (e < best[0]) best = [e, best[1] + a, best[2] + b]; }
    const [e, dx, dy] = best, ok = e < 1e15, E = use.filter((_, i) => use.length <= 90 || i % Math.ceil(use.length / 90) === 0).filter(i => { const x = i % w + dx, y = (i / w | 0) + dy; return !ok || x >= 0 && y >= 0 && x < w && y < h && !T[y * w + x]; }), out = [];
    for (const i of S) { const x = i % w, y = i / w | 0, j = ok ? (y + dy) * w + x + dx : -1; let sw = 0; const s = [0, 0, 0]; for (const k of E) { const wx = k % w - x, wy = (k / w | 0) - y, v = 1 / (wx * wx + wy * wy) ** 1.4, l = ok ? (((k / w | 0) + dy) * w + k % w + dx) * 4 : 0; sw += v; for (let c = 0; c < 3; c++) s[c] += v * (D[k * 4 + c] - (ok ? D[l + c] : 0)); } out.push([0, 1, 2].map(c => s[c] / sw + (ok ? D[j * 4 + c] : 0))); }
    S.forEach((i, n) => { for (let c = 0; c < 3; c++) D[i * 4 + c] = out[n][c]; T[i] = 0; });
  }
  X(base).putImageData(I, x0, y0); return { x: x0, y: y0, im: old };
}

/* ---------- a document photographed at an angle ---------- */
function corners(base) {
  const c = fitIn(base, 200), w = c.width, h = c.height, Y = box(light(px(c).data), w, h, 1), H = new Float64Array(256); for (const v of Y) H[v | 0]++;
  let s = 0, wB = 0, sB = 0, best = 0, th = 128; H.forEach((v, i) => s += v * i); for (let t = 0; t < 256; t++) { wB += H[t]; if (!wB || wB === Y.length) continue; sB += t * H[t]; const v = wB * (Y.length - wB) * (sB / wB - (s - sB) / (Y.length - wB)) ** 2; if (v > best) { best = v; th = t; } }
  const L = new Int32Array(w * h); let id = 0, top = [0, 0]; for (let i = 0; i < Y.length; i++) if (!L[i] && Y[i] > th) { const q = [i]; L[i] = ++id; for (let m = 0; m < q.length; m++) { const k = q[m], x = k % w; for (const j of [x ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (j >= 0 && j < Y.length && !L[j] && Y[j] > th) { L[j] = id; q.push(j); } } if (q.length > top[0]) top = [q.length, id]; }
  const P = []; for (let y = 0; y < h; y++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (L[y * w + x] === top[1]) { if (a < 0) a = x; b = x; } if (a >= 0) P.push([a, y], [b + 1, y], [a, y + 1], [b + 1, y + 1]); }
  if (P.length < 8) return null; P.sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), half = l => { const o = []; for (const p of l) { while (o.length > 1 && cr(o[o.length - 2], o[o.length - 1], p) <= 0) o.pop(); o.push(p); } o.pop(); return o; }; let U = [...half(P), ...half([...P].reverse())];
  while (U.length > 4) { let m = 0, e = 1e9; U.forEach((p, i) => { const a = Math.abs(cr(U[(i + U.length - 1) % U.length], p, U[(i + 1) % U.length])); if (a < e) { e = a; m = i; } }); U.splice(m, 1); } if (U.length < 4) return null;
  const ar = Math.abs(U.reduce((a, p, i) => a + p[0] * U[(i + 1) % 4][1] - p[1] * U[(i + 1) % 4][0], 0)) / 2; if (ar < w * h * .14 || ar > w * h * .985 || top[0] < ar * .72) return null;
  /* top left first, then clockwise */
  const mx = U.reduce((a, p) => a + p[0], 0) / 4, my = U.reduce((a, p) => a + p[1], 0) / 4; U.sort((a, b) => Math.atan2(a[1] - my, a[0] - mx) - Math.atan2(b[1] - my, b[0] - mx)); let k = 0, e = 1e9; U.forEach((p, i) => { if (p[0] + p[1] < e) { e = p[0] + p[1]; k = i; } }); return sharp(base, [0, 1, 2, 3].map(i => U[(k + i) % 4]).map(p => [p[0] / w, p[1] / h]));
}
/* each side moves to where the picture really changes, and the corners are where the sides meet */
function sharp(base, q) {
  const c = fitIn(base, 640), w = c.width, h = c.height, Y = box(light(px(c).data), w, h, 1), P = q.map(p => [p[0] * w, p[1] * h]), mx = P.reduce((a, p) => a + p[0], 0) / 4, my = P.reduce((a, p) => a + p[1], 0) / 4, R = Math.max(w, h) * .035, at = (x, y) => Y[lim(Math.round(y), 0, h - 1) * w + lim(Math.round(x), 0, w - 1)];
  const L = P.map((a, i) => { const b = P[(i + 1) % 4], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; let nx = -dy / l, ny = dx / l; if ((mx - a[0]) * nx + (my - a[1]) * ny < 0) nx = -nx, ny = -ny; let S = [];
    for (let k = 0; k < 40; k++) { const t = .08 + .84 * k / 39, x = a[0] + dx * t, y = a[1] + dy * t; let e = 9, m = null; for (let d = -R; d <= R; d++) { const X0 = x + nx * d, Y0 = y + ny * d; if (X0 < 2 || Y0 < 2 || X0 > w - 3 || Y0 > h - 3) continue; const g = at(X0 + nx * 2, Y0 + ny * 2) - at(X0 - nx * 2, Y0 - ny * 2); if (g > e) { e = g; m = [X0, Y0]; } } if (m) S.push(m); }
    if (S.length < 14) return [a, [dx / l, dy / l]]; let o = a, v = [dx / l, dy / l]; for (let z = 0; z < 4; z++) { const ux = S.reduce((s, p) => s + p[0], 0) / S.length, uy = S.reduce((s, p) => s + p[1], 0) / S.length; let xx = 0, xy = 0, yy = 0; for (const p of S) { xx += (p[0] - ux) ** 2; yy += (p[1] - uy) ** 2; xy += (p[0] - ux) * (p[1] - uy); } const t = Math.atan2(2 * xy, xx - yy) / 2; o = [ux, uy]; v = [Math.cos(t), Math.sin(t)]; const D = S.map(p => Math.abs((p[0] - ux) * v[1] - (p[1] - uy) * v[0])), md = [...D].sort((p, r) => p - r)[D.length >> 1], N = S.filter((_, j) => D[j] <= Math.max(1, md * 2.2)); if (N.length < 10 || N.length === S.length) break; S = N; }
    return Math.abs(v[0] * dx / l + v[1] * dy / l) < .985 ? [a, [dx / l, dy / l]] : [o, v]; });
  return P.map((p, i) => { const [a, u] = L[(i + 3) % 4], [b, v] = L[i], D = u[0] * v[1] - u[1] * v[0]; if (Math.abs(D) < .1) return p; const t = ((b[0] - a[0]) * v[1] - (b[1] - a[1]) * v[0]) / D, z = [a[0] + u[0] * t, a[1] + u[1] * t]; return Math.hypot(z[0] - p[0], z[1] - p[1]) > R * 2.2 ? p : z; }).map(p => [lim(p[0] / w, 0, 1), lim(p[1] / h, 0, 1)]);
}
function warp(base, q, max) {
  const P = q.map(p => [p[0] * base.width, p[1] * base.height]), d = (a, b) => Math.hypot(P[a][0] - P[b][0], P[a][1] - P[b][1]); let w = Math.max(d(0, 1), d(3, 2)), h = Math.max(d(0, 3), d(1, 2)); const k = Math.min(1, max / Math.max(w, h)); w = Math.max(16, Math.round(w * k)); h = Math.max(16, Math.round(h * k));
  const [[a, b], [c, e], [f, g], [i, j]] = P, sx = a - c + f - i, sy = b - e + g - j, x1 = c - f, x2 = i - f, y1 = e - g, y2 = j - g, D = x1 * y2 - x2 * y1 || 1e-9, G = (sx * y2 - x2 * sy) / D, H = (x1 * sy - sx * y1) / D, A = c - a + G * c, B = i - a + H * i, E = e - b + G * e, F = j - b + H * j, o = cv(w, h), O = X(o).createImageData(w, h), S = px(base), W = base.width, HH = base.height, s = S.data, t = O.data;
  for (let y = 0, n = 0; y < h; y++) for (let x = 0; x < w; x++, n += 4) { const u = (x + .5) / w, v = (y + .5) / h, z = G * u + H * v + 1, X0 = lim((A * u + B * v + a) / z - .5, 0, W - 1.001), Y0 = lim((E * u + F * v + b) / z - .5, 0, HH - 1.001), m = (Y0 | 0) * W + (X0 | 0) << 2, p = X0 % 1, r = Y0 % 1, W4 = W * 4; for (let l = 0; l < 3; l++) t[n + l] = (s[m + l] * (1 - p) + s[m + 4 + l] * p) * (1 - r) + (s[m + W4 + l] * (1 - p) + s[m + W4 + 4 + l] * p) * r; t[n + 3] = 255; }
  X(o).putImageData(O, 0, 0); return o;
}

/* ---------- the screen ---------- */
const ic = d => `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const IC = { crop: ic('<path d="M6 2v14h14M2 6h14v14"/>'), quad: ic('<path d="M5 4l12 2 1 12-14-2z"/><circle cx="5" cy="4" r="1.6" fill="currentColor"/><circle cx="17" cy="6" r="1.6" fill="currentColor"/><circle cx="18" cy="18" r="1.6" fill="currentColor"/><circle cx="4" cy="16" r="1.6" fill="currentColor"/>'), fix: ic('<path d="M3.500 18.500L13 9M11 5l1-2.500L13 5l2.500 1L13 7l-1 2.500L11 7 8.500 6zM17 12l.7-1.700.7 1.700 1.700.7-1.700.7-.7 1.700-.7-1.700-1.700-.7z"/>'), bg: ic('<circle cx="11" cy="8" r="3.500"/><path d="M4.500 19c.5-4 3-5.800 6.500-5.800s6 1.800 6.500 5.800"/><path d="M2 6V2.500h3.500M16.500 2.500H20V6" stroke-dasharray="1.500 2.200"/>'), heal: ic('<rect x="2.500" y="8" width="17" height="6.500" rx="3.200" transform="rotate(-45 11 11.200)"/><path d="M9.300 11.200h.01M11 9.500h.01M11 13h.01M12.700 11.200h.01"/>'), style: ic('<circle cx="11" cy="11" r="8"/><path d="M11 3a8 8 0 000 16z" fill="currentColor"/>'), rot: ic('<path d="M4.500 9.500A7 7 0 1111 18M4.500 9.500L2.500 6M4.500 9.500L8.300 8.300"/>'), face: ic('<circle cx="11" cy="11" r="4.500"/><path d="M11 2v3M11 17v3M2 11h3M17 11h3"/>'), back: ic('<path d="M8 5L3.500 9.500 8 14M4 9.500h8.500a5 5 0 010 10H10"/>'), org: ic('<rect x="2.500" y="4" width="17" height="14" rx="2.500"/><circle cx="7.500" cy="9" r="1.600"/><path d="M3 15.500l5-4 3.500 3 3-2.500 5 4"/>'), eye: ic('<path d="M2 11s3.300-5.500 9-5.500S20 11 20 11s-3.300 5.500-9 5.500S2 11 2 11z"/><circle cx="11" cy="11" r="2.500"/>'), brush: ic('<path d="M13 9l5.500-5.500M12 8l2 2-4.500 5c-1.200 1.300-3.500 2.500-6 2 1-1 1-2.500 1.800-3.800z"/>') };
const NAME = { crop: 'חיתוך', quad: 'יישור', fix: 'שיפור', bg: 'רקע', heal: 'ניקוי', style: 'סגנון' }, SETS = { face: ['crop', 'fix', 'bg', 'heal', 'style'], pic: ['crop', 'fix', 'bg', 'heal', 'style'], doc: ['quad', 'crop', 'fix', 'heal'] };
const ADS = [['l', 'אור'], ['c', 'ניגודיות'], ['s', 'צבע'], ['w', 'גוון'], ['h', 'חדות']];
const CSS = `#pe{position:fixed;inset:0;zoom:1!important;width:100%!important;height:100dvh;max-width:none!important;max-height:none;margin:0;padding:0;border:0;border-radius:0;background:#0f1530;color:var(--ink);overflow:hidden}
#pe[open]{display:grid;grid-template:auto minmax(0,1fr) auto auto/minmax(0,1fr)}#pe::backdrop{background:#0b1024}
#pe header{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;padding:8px 12px;padding-top:max(8px,env(safe-area-inset-top));background:var(--navy);border-bottom:2px solid #c9a04c;color:#fff}#pe h2{outline:0;margin:0;overflow:hidden;text-overflow:ellipsis;font-size:21px;color:#fff;text-align:center;white-space:nowrap}
#pe header button{min-height:44px;border-radius:12px;padding:6px 14px;font-weight:700;border:1px solid #ffffff55;background:none;color:#fff}#pe header [data-do=no]{justify-self:start}#pe header [data-do=ok]{justify-self:end;background:#fffdf7;color:#28335f;border-color:#fffdf7;min-width:84px}#pe header [data-do=no].sure{background:#8e2340;border-color:#f08fa7}
#pe .st{position:relative;overflow:hidden;background:radial-gradient(circle at 50% 40%,#232d57,#0f1530 75%);touch-action:none}#pe canvas.sc{position:absolute;inset:0;width:100%;height:100%;display:block;outline-offset:-4px}
#pe .fl{position:absolute;inset-inline:0;bottom:10px;display:flex;justify-content:center;gap:8px;pointer-events:none}#pe .fl button{pointer-events:auto;display:flex;gap:6px;align-items:center;min-height:42px;padding:5px 13px;border-radius:21px;border:1px solid #ffffff3d;background:#0b1024cc;color:#fff;font-size:15.500px;font-weight:600;user-select:none;-webkit-user-select:none;touch-action:none}#pe .fl button[hidden]{display:none}#pe .fl svg{width:18px;height:18px}
#pe .bz{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(300px,84%);padding:16px 18px;border-radius:16px;background:#0b1024e6;color:#fff;text-align:center;font-weight:600;box-shadow:0 10px 40px #0008}#pe .bz[hidden]{display:none}#pe .bz i{display:block;height:8px;border-radius:4px;background:#ffffff2e;margin-top:12px;overflow:hidden}#pe .bz i:after{content:"";display:block;height:100%;width:var(--p,0%);background:#c9a04c;border-radius:4px;transition:width .2s}#pe .bz.go i:after{width:36%;animation:pego 1.1s infinite ease-in-out alternate}@keyframes pego{from{margin-inline-start:0}to{margin-inline-start:64%}}
#pe .hint{position:absolute;top:8px;inset-inline:12px;margin-inline:auto;width:fit-content;padding:6px 14px;border-radius:14px;background:#0b1024cc;color:#fff;font-size:15.500px;text-align:center}#pe .hint[hidden]{display:none}
#pe .pn{background:var(--card);border-top:1px solid var(--line);padding:12px 14px;min-height:176px;display:grid;align-content:center;gap:8px}#pe .pn .row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}#pe .pn .sl{display:flex;gap:8px;align-items:center;overflow-x:auto;scrollbar-width:none;margin-inline:-14px;padding-inline:14px}#pe .sl::-webkit-scrollbar{display:none}#pe .sl>*{flex:none}
#pe .pn button{min-height:44px;padding:6px 14px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font-weight:600;display:inline-flex;gap:7px;align-items:center;justify-content:center}#pe .pn button[aria-pressed=true]{background:var(--navy);color:#fff;border-color:#c9a04c}#pe .pn button.main{background:var(--navy);color:#fff;border-color:#c9a04c;min-height:50px;padding-inline:20px;font-size:18px}#pe .pn button:disabled{opacity:.5}
#pe .pn label.rg{display:grid;grid-template-columns:66px minmax(0,1fr) 40px;gap:10px;align-items:center;font-weight:600}#pe .pn output{text-align:end;font-weight:600;color:var(--soft);direction:ltr}#pe input[type=range]{width:100%;height:40px;margin:0;touch-action:none;-webkit-appearance:none;appearance:none;background:none}#pe input[type=range]::-webkit-slider-runnable-track{height:7px;border-radius:4px;background:#ddd2b4;background:light-dark(#ddd2b4,#46517c)}#pe input[type=range]::-moz-range-track{height:7px;border-radius:4px;background:#ddd2b4;background:light-dark(#ddd2b4,#46517c)}#pe input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:28px;height:28px;margin-top:-10.500px;border-radius:50%;background:#28335f;border:3px solid #e0b65a;box-shadow:0 1px 5px #0b102455}#pe input[type=range]::-moz-range-thumb{width:23px;height:23px;border-radius:50%;background:#28335f;border:3px solid #e0b65a}
#pe .sw{padding:0!important;width:50px;height:50px;min-height:50px!important;border-radius:50%!important;border:2px solid var(--line)!important;font-size:13px}#pe .sw[aria-pressed=true]{outline:3px solid #c9a04c;outline-offset:2px}#pe .sl:has(.sw),#pe .sl:has(.th){padding-block:6px;min-height:62px}
#pe .th{display:grid!important;justify-items:center;gap:3px!important;padding:4px!important;border-radius:14px!important;font-size:14.500px}#pe .th canvas{width:62px;height:62px;border-radius:10px;display:block}
#pe .pn p{margin:0;font-size:16px;color:var(--soft)}#pe .tb{display:flex;background:var(--navy);gap:2px;padding:4px 4px max(4px,env(safe-area-inset-bottom))}#pe .tb button{flex:1 1 0;min-height:54px;display:grid;justify-items:center;align-content:center;gap:2px;border:0;border-radius:12px;background:none;color:#dfe4f7;font-size:14.500px;font-weight:600}#pe .tb button[aria-selected=true]{background:#fffdf7;color:#28335f}
#pe button:focus-visible{outline:3px solid #e0b65a;outline-offset:2px}
@media(min-width:900px){#pe[open]{grid-template:auto auto minmax(0,1fr)/minmax(0,1fr) 380px}#pe header{grid-column:1/-1}#pe .st{grid-row:2/4}#pe .tb{grid-column:2;grid-row:2;background:var(--card);border-bottom:1px solid var(--line);padding:8px}#pe .tb button{color:var(--ink)}#pe .tb button[aria-selected=true]{background:var(--navy);color:#fff}#pe .pn{grid-column:2;grid-row:3;align-content:start;padding:20px;border-top:0}#pe .pn .sl{flex-wrap:wrap;overflow:visible;margin:0;padding-inline:0}}
@media(max-height:560px) and (max-width:899px){#pe .pn{min-height:0;padding-block:6px}#pe .tb button{min-height:44px}#pe .tb svg{display:none}#pe header{padding-block:4px}}
/* a phone on its side: the picture beside the tools */
@media(max-height:560px) and (min-width:600px) and (max-width:899px){#pe[open]{grid-template:auto auto minmax(0,1fr)/minmax(0,1fr) min(47%,370px)}#pe header{grid-column:1/-1}#pe .st{grid-row:2/4}#pe .tb{grid-column:2;grid-row:2;padding:4px;background:var(--card);border-bottom:1px solid var(--line)}#pe .tb button{color:var(--ink);font-size:14px}#pe .tb button[aria-selected=true]{background:var(--navy);color:#fff}#pe .pn{grid-column:2;grid-row:3;align-content:start;padding:10px 14px;border-top:0;overflow-y:auto}}
@media(prefers-reduced-motion:reduce){#pe .bz.go i:after{animation:none;width:100%}}`;
const mb = n => Math.round(n / 1e5) / 10;

async function read(src, max) {
  const b = typeof src === 'string' ? await (await fetch(src)).blob() : src; let m, u = '';
  try { if (/iPhone|iPad|iPod/.test(navigator.userAgent) || /Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1) throw 0; m = await createImageBitmap(b); } catch { m = new Image(); m.src = u = URL.createObjectURL(b); await m.decode(); }
  let w = m.width || m.naturalWidth, h = m.height || m.naturalHeight, c = null; if (!w || !h) throw new Error('empty'); const k = Math.min(1, max / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k);
  /* very large pictures get smaller in steps, so nothing flickers in them */
  let s = m; while (w > W * 2.2) { w = Math.round(w / 2); h = Math.round(h / 2); const t = cv(w, h), x = X(t); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, w, h); s = t; }
  c = cv(W, H); const x = X(c); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H); x.imageSmoothingQuality = 'high'; x.drawImage(s, 0, 0, W, H); m.close?.(); if (u) URL.revokeObjectURL(u); return c;
}

/* o: kind face | pic | doc, fresh: a picture that was just chosen, at: where a round picture stands now, round: an old round cut-out,
   hue: the family's colour, orig: gives the picture as it was before any editing (oround: that one is an old round cut-out), title. Answers null when nothing is to change */
export function edit(src, o = {}) {
  if (!document.getElementById('pecss')) { const s = document.createElement('style'); s.id = 'pecss'; s.textContent = CSS; document.head.append(s); }
  document.getElementById('pe')?.remove();
  const kind = o.kind || 'pic', max = kind === 'doc' ? 2400 : 1600, D = document.createElement('dialog'), $ = s => D.querySelector(s); D.id = 'pe'; D.setAttribute('aria-label', o.title || 'עריכת תמונה');
  D.innerHTML = `<header><button data-do="no">ביטול</button><h2 tabindex="-1" autofocus></h2><button data-do="ok">סיום</button></header><div class="st"><canvas class="sc" tabindex="0" role="img" aria-label="התמונה"></canvas><div class="hint" hidden></div><div class="fl"><button data-hold hidden>${IC.eye}לפני</button><button data-do="undo" hidden>${IC.back}ביטול צעד</button><button data-do="org" hidden>${IC.org}למקור</button></div><div class="bz" role="status" hidden><span></span><i></i></div></div><div class="pn"></div><div class="tb" role="tablist">${SETS[kind].map(t => `<button role="tab" data-t="${t}" aria-selected="false">${IC[t]}${NAME[t]}</button>`).join('')}</div>`;
  D.querySelector('h2').textContent = o.title || 'עריכת תמונה'; document.body.append(D); D.showModal();
  const sc = $('canvas.sc'), cx = sc.getContext('2d'), pn = $('.pn'), bz = $('.bz'), hint = $('.hint');
  let base, raw, first, W, H, mask = null, S, S0 = '', M, pv = null, tool = SETS[kind][0], hist = [], faces = null, zoom = 1, pan = [0, 0], busy = false, moved = false, hold = false, par = 'l', brush = { on: false, del: true, r: 22 }, hr = 14, stroke = null, loupe = null, edits = 0, ended = false, wasO = false, wiped = 0, SW = 0, SH = 0, finish;
  const out = new Promise(r => finish = r), end = v => { if (ended) return; ended = true; removeEventListener('beforeunload', bu); ro.disconnect(); D.close(); D.remove(); rest(); finish(v); };
  /* closing the page in the middle of an edit: the browser asks first */
  const bu = e => { if (base && changed()) { e.preventDefault(); e.returnValue = ''; } }; addEventListener('beforeunload', bu);
  const show = (t, p) => { bz.hidden = !t; if (t) { bz.firstElementChild.textContent = t; bz.classList.toggle('go', p === undefined); bz.style.setProperty('--p', (p || 0) * 100 + '%'); } }, say = (t, ms = 3800) => { hint.textContent = t; hint.hidden = !t; clearTimeout(say.t); if (t && ms) say.t = setTimeout(() => hint.hidden = true, ms); };

  /* ---------- where things are ---------- */
  const geo = () => { const q = S.r % 2, gw = q ? H : W, gh = q ? W : H, t = Math.abs(S.a) * Math.PI / 180; return { gw, gh, z: Math.cos(t) + Math.sin(t) * Math.max(gw / gh, gh / gw) }; };
  const turn = m => { const { gw, gh, z } = geo(); return m.translate(gw / 2, gh / 2).rotate(S.a).scale(z).rotate(S.r * 90).translate(-W / 2, -H / 2); };
  const frame = () => { const { gw, gh } = geo(), c = S.c, pad = tool === 'crop' && kind !== 'face' ? 30 : 16, h = SH - 58;
    if (tool === 'crop' && kind !== 'face') { const k = Math.min((SW - pad * 2) / gw, (h - pad * 2) / gh); return { k, fx: gw / 2, fy: gh / 2, x: SW / 2, y: h / 2 + 2 }; }
    const k = Math.min((SW - pad * 2) / (c.w * gw), (h - pad * 2) / (c.h * gh)) * (tool === 'crop' ? 1 : zoom); return { k, fx: (c.x + c.w / 2) * gw + (tool === 'crop' ? 0 : pan[0]), fy: (c.y + c.h / 2) * gh + (tool === 'crop' ? 0 : pan[1]), x: SW / 2, y: h / 2 + 2 }; };
  const view = () => { const f = frame(); return new DOMMatrix().translate(f.x, f.y).scale(f.k).translate(-f.fx, -f.fy); }, full = () => turn(view());
  const toBase = (x, y) => { const p = full().inverse().transformPoint(new DOMPoint(x, y)); return [p.x, p.y]; };
  const quadFit = () => { const k = Math.min((SW - 56) / raw.width, (SH - 58 - 56) / raw.height); return { k, x: SW / 2 - raw.width * k / 2, y: (SH - 58) / 2 - raw.height * k / 2 + 2 }; };
  const rectS = () => { const { gw, gh } = geo(), v = view(), a = v.transformPoint(new DOMPoint(S.c.x * gw, S.c.y * gh)), b = v.transformPoint(new DOMPoint((S.c.x + S.c.w) * gw, (S.c.y + S.c.h) * gh)); return [a.x, a.y, b.x - a.x, b.y - a.y]; };

  /* ---------- making the picture ---------- */
  const bgOn = () => !!(S.bg.k && mask), alpha = (w, h) => { const c = cv(w, h), x = X(c); x.imageSmoothingQuality = 'high'; x.drawImage(mask, 0, 0, w, h); const d = px(c).data, a = new Float32Array(d.length / 4); for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3] / 255; return a; };
  const make = (w, h, S1 = S, ghost) => {
    const c = cv(w, h), x = X(c); x.imageSmoothingQuality = 'high'; x.drawImage(base, 0, 0, c.width, c.height); w = c.width; h = c.height; if (plainAd(S1.ad) && !S1.st && !S1.paper && !bgOn()) return c;
    const I = px(c); tune(I.data, w, h, S1.ad, M, Math.max(w, h) / 480); if (S1.paper) paper(I.data, w, h);
    if (bgOn()) { const a = alpha(w, h); if (ghost) { const d = I.data; for (let i = 0; i < a.length; i++) { const t = (1 - a[i]) * .74, j = i * 4; d[j] += (246 - d[j]) * t; d[j + 1] += (150 - d[j + 1]) * t; d[j + 2] += (150 - d[j + 2]) * t; } } else behind(I.data, w, h, a, S1.bg, o.hue || '#2f4596'); }
    if (!ghost) style(I.data, S1.st); x.putImageData(I, 0, 0); return c;
  };
  let raf = 0, dirty = 0; const paint = () => { raf ||= requestAnimationFrame(() => { raf = 0; if (ended) return; if (dirty) { const k = Math.min(1, (dirty === 2 ? 560 : 1100) / Math.max(W, H)); pv = make(W * k, H * k, S, tool === 'bg' && brush.on); const again = dirty === 2; dirty = 0; if (again) { clearTimeout(paint.t); paint.t = setTimeout(() => fresh(), 160); } } draw(); }); }, fresh = quick => { dirty = quick ? 2 : 1; paint(); };
  function draw() {
    const d = Math.min(3, devicePixelRatio || 1); cx.setTransform(d, 0, 0, d, 0, 0); cx.clearRect(0, 0, SW, SH); cx.imageSmoothingQuality = 'high'; if (!base || SW < 90 || SH < 130) return;
    if (tool === 'quad') { const q = quadFit(), P = S.q.map(p => [q.x + p[0] * raw.width * q.k, q.y + p[1] * raw.height * q.k]); cx.drawImage(raw, q.x, q.y, raw.width * q.k, raw.height * q.k); if (hold) return; cx.beginPath(); cx.rect(0, 0, SW, SH); P.forEach((p, i) => cx[i ? 'lineTo' : 'moveTo'](...p)); cx.closePath(); cx.fillStyle = '#0b1024a0'; cx.fill('evenodd'); cx.beginPath(); P.forEach((p, i) => cx[i ? 'lineTo' : 'moveTo'](...p)); cx.closePath(); cx.lineWidth = 3; cx.strokeStyle = '#e0b65a'; cx.stroke(); for (const p of P) { cx.beginPath(); cx.arc(...p, 13, 0, Math.PI * 2); cx.fillStyle = '#fffdf7'; cx.fill(); cx.lineWidth = 4; cx.strokeStyle = '#c9a04c'; cx.stroke(); } if (loupe) lens(raw, (loupe[0] - q.x) / q.k, (loupe[1] - q.y) / q.k, q.k * 2.6, true); return; }
    const p = hold && !wasO ? first : pv, m = full(), R = rectS(), crop = tool === 'crop'; if (!p) return;
    cx.save(); if (!crop) { cx.beginPath(); cx.rect(...R); cx.clip(); } cx.transform(m.a, m.b, m.c, m.d, m.e, m.f); cx.drawImage(p, 0, 0, W, H); cx.restore();
    if (hold) return;
    if (kind === 'face') { const [x, y, w] = R; cx.beginPath(); crop ? cx.rect(0, 0, SW, SH) : cx.rect(x, y, w, w); cx.moveTo(x + w, y + w / 2); cx.arc(x + w / 2, y + w / 2, w / 2, 0, Math.PI * 2); cx.fillStyle = crop ? '#0b1024b0' : brush.on && tool === 'bg' || tool === 'heal' ? '#0b102440' : '#0f1530b8'; cx.fill('evenodd');
      cx.beginPath(); cx.arc(x + w / 2, y + w / 2, w / 2, 0, Math.PI * 2); cx.lineWidth = 3; cx.strokeStyle = '#e0b65a'; cx.stroke();
      if (crop && faces?.length > 1) { const v = full(); for (const f of faces) { const c = v.transformPoint(new DOMPoint(f[0] + f[2] / 2, f[1] + f[3] / 2)), r = Math.max(16, f[3] * frame().k * geo().z * .56); if (Math.hypot(c.x - x - w / 2, c.y - y - w / 2) < w * .2) continue; cx.beginPath(); cx.arc(c.x, c.y, r, 0, Math.PI * 2); cx.lineWidth = 2.5; cx.setLineDash([7, 5]); cx.strokeStyle = '#fff'; cx.stroke(); cx.setLineDash([]); } } }
    else if (crop) { const [x, y, w, h] = R; cx.beginPath(); cx.rect(0, 0, SW, SH); cx.rect(x, y, w, h); cx.fillStyle = '#0b1024b0'; cx.fill('evenodd'); cx.strokeStyle = '#fff6'; cx.lineWidth = 1; cx.beginPath(); for (let i = 1; i < 3; i++) { cx.moveTo(x + w * i / 3, y); cx.lineTo(x + w * i / 3, y + h); cx.moveTo(x, y + h * i / 3); cx.lineTo(x + w, y + h * i / 3); } cx.stroke(); cx.strokeStyle = '#fff'; cx.lineWidth = 2; cx.strokeRect(x, y, w, h); cx.strokeStyle = '#e0b65a'; cx.lineWidth = 6; cx.lineCap = 'round'; const L = Math.min(24, w / 3, h / 3); cx.beginPath(); for (const [a, b, s, t] of [[x, y, 1, 1], [x + w, y, -1, 1], [x, y + h, 1, -1], [x + w, y + h, -1, -1]]) { cx.moveTo(a + s * L, b); cx.lineTo(a, b); cx.lineTo(a, b + t * L); } cx.stroke(); }
    if (stroke?.pts.length && tool === 'heal') { cx.save(); cx.globalAlpha = .5; cx.strokeStyle = cx.fillStyle = '#ff6d6d'; cx.lineWidth = hr * 2; cx.lineCap = cx.lineJoin = 'round'; cx.beginPath(); stroke.at.forEach((q, i) => cx[i ? 'lineTo' : 'moveTo'](...q)); if (stroke.at.length < 2) { cx.arc(...stroke.at[0], hr, 0, Math.PI * 2); cx.fill(); } else cx.stroke(); cx.restore(); }
    if (loupe) { const b = toBase(...loupe); lens(p, b[0] * p.width / W, b[1] * p.height / H, frame().k * geo().z * W / p.width * 1.9, false, tool === 'heal' ? hr : brush.r); }
  }
  /* what is under the finger, larger and beside it */
  function lens(c, x, y, k, cross, r) { const s = 112, a = loupe[0] > SW / 2 ? 12 : SW - s - 12, b = 12; cx.save(); cx.beginPath(); cx.arc(a + s / 2, b + s / 2, s / 2, 0, Math.PI * 2); cx.clip(); cx.fillStyle = '#0f1530'; cx.fillRect(a, b, s, s); cx.translate(a + s / 2, b + s / 2); if (!cross) { cx.rotate((S.a + S.r * 90) * Math.PI / 180); } cx.scale(k, k); cx.translate(-x, -y); cx.drawImage(c, 0, 0); cx.restore(); cx.beginPath(); cx.arc(a + s / 2, b + s / 2, s / 2, 0, Math.PI * 2); cx.lineWidth = 3; cx.strokeStyle = '#e0b65a'; cx.stroke(); cx.beginPath(); if (cross) { cx.moveTo(a + s / 2 - 12, b + s / 2); cx.lineTo(a + s / 2 + 12, b + s / 2); cx.moveTo(a + s / 2, b + s / 2 - 12); cx.lineTo(a + s / 2, b + s / 2 + 12); } else cx.arc(a + s / 2, b + s / 2, Math.min(s / 2 - 4, r * 1.9), 0, Math.PI * 2); cx.lineWidth = 2; cx.strokeStyle = '#fff'; cx.stroke(); }

  /* ---------- steps back ---------- */
  const snap = () => JSON.stringify(S), keep = e => { hist.push(e); let n = 0; for (let i = hist.length - 1; i >= 0; i--) { n += (hist[i].im?.data.length || 0) + (hist[i].base ? W * H * 4 : 0); if (n > 6e7 || hist.length - i > 60) { hist.splice(0, i); break; } } edits++; tops(); };
  let group = ''; const step = g => { if (g && g === group) return; group = g || ''; keep({ s: snap() }); }, stop = () => { group = ''; };
  function undo() { const e = hist.pop(); if (!e) return; stop(); if (e.im) { X(e.on === 'm' ? mask : base).putImageData(e.im, e.x, e.y); if (e.on === 'b') { M = measure(base); wiped--; } } if (e.base) { base = e.base; wiped = e.wiped || 0; W = base.width; H = base.height; mask = e.mask; M = measure(base); first = fitIn(base, 1100); } if (e.mask0 !== undefined) mask = e.mask0; if (e.s) S = JSON.parse(e.s); if (!S.bg.k) brush.on = false; edits--; tops(); panel(); fresh(); }
  const changed = () => edits > 0 || snap() !== S0, tops = () => { $('[data-hold]').hidden = !changed() || tool === 'crop' || tool === 'quad'; $('[data-do=undo]').hidden = !hist.length; $('[data-do=org]').hidden = !o.orig || wasO; $('[data-do=no]').classList.remove('sure'); $('[data-do=no]').textContent = 'ביטול'; };

  /* ---------- the panel of each tool ---------- */
  const rng = (k, t, a, b, s, v, f = x => x) => `<label class="rg"><span>${t}</span><input type="range" data-r="${k}" min="${a}" max="${b}" step="${s}" value="${v}"><output>${f(v)}</output></label>`, pct = v => Math.round(v * 100), FM = { a: v => v + '°', z: v => (+v).toFixed(1), ad: pct, bl: pct, br: v => v, hr: v => v };
  function panel() {
    D.querySelectorAll('[data-t]').forEach(b => { const on = b.dataset.t === tool; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; }); let h = '';
    if (tool === 'quad') h = `<p>גוררים את ארבע הפינות אל פינות הדף, והוא יתיישר.</p><div class="row"><button data-do="find">${IC.face}זיהוי הדף</button><button data-do="whole">${IC.org}כל התמונה</button></div>`;
    if (tool === 'crop') h = kind === 'face' ? `<div class="row"><button data-do="rot">${IC.rot}סיבוב</button><button data-do="face">${IC.face}מרכוז הפנים</button></div>${rng('z', 'הגדלה', 1, 6, .02, lim(geoZ(), 1, 6), FM.z)}${rng('a', 'יישור', -15, 15, .5, S.a, FM.a)}` : `<div class="sl"><button data-do="rot">${IC.rot}סיבוב</button>${[['', 'חופשי'], ['0', 'מקורי'], ['1', 'ריבוע'], ['1.3333', '4:3'], ['0.75', '3:4']].map(x => `<button data-ar="${x[0]}" aria-pressed="${S.ar === x[0]}">${x[1]}</button>`).join('')}</div>${rng('a', 'יישור', -15, 15, .5, S.a, FM.a)}`;
    if (tool === 'fix') h = `<div class="sl"><button class="main" data-do="auto" aria-pressed="${!!S.ad.auto}">${IC.fix}שיפור בלחיצה</button>${kind === 'doc' ? `<button data-do="paper" aria-pressed="${!!S.paper}">ניקוי הדף</button>` : ''}${ADS.map(([k, t]) => `<button data-ad="${k}" aria-pressed="${par === k}">${t}${S.ad[k] ? ' •' : ''}</button>`).join('')}</div>${rng('ad', ADS.find(x => x[0] === par)[1], par === 'h' ? 0 : -1, 1, .02, S.ad[par], pct)}`;
    if (tool === 'bg') h = !mask ? `<div class="row"><button class="main" data-do="cut">${IC.bg}הסרת הרקע</button></div><p>הרקע מוסר במכשיר הזה, והתמונה לא נשלחת לשום שירות. בפעם הראשונה יורדים כ-10 מגה.</p>` : brush.on ? `<div class="row"><button data-br="1" aria-pressed="${brush.del}">מחיקה</button><button data-br="0" aria-pressed="${!brush.del}">החזרה</button><button data-do="bre" style="margin-inline-start:auto">חזרה לרקעים</button></div>${rng('br', 'גודל', 6, 60, 1, brush.r)}` : `<div class="sl"><button data-bg="" aria-pressed="${!S.bg.k}">מקורי</button><button data-bg="blur" aria-pressed="${S.bg.k === 'blur'}">טשטוש</button><button class="sw" data-bg="fam" aria-pressed="${S.bg.k === 'fam'}" aria-label="צבע המשפחה" style="background:linear-gradient(${mix(rgb(o.hue || '#2f4596'), [255, 255, 255], .6).map(Math.round).join() && 'rgb(' + mix(rgb(o.hue || '#2f4596'), [255, 255, 255], .6).map(Math.round).join() + ')'},${o.hue || '#2f4596'})"></button>${Object.entries(BGS).map(([k, c]) => `<button class="sw" data-bg="${k}" aria-pressed="${S.bg.k === 'c' && S.bg.v === k}" aria-label="רקע ${BGN[k]}" style="background:linear-gradient(${c})"></button>`).join('')}</div>${S.bg.k === 'blur' ? rng('bl', 'טשטוש', .1, 1, .05, S.bg.v ?? .5, pct) : ''}<div class="row"><button data-do="brs"${S.bg.k ? '' : ' disabled'}>${IC.brush}תיקון במברשת</button></div>`;
    if (tool === 'heal') h = `<p>${kind === 'doc' ? 'צובעים על מספר זהות, כתם או קפל, והם נמחקים. מה שנמחק במסמך לא נשמר באתר.' : 'צובעים על כתם, שריטה או קפל, והם נמחקים. אפשר להגדיל בשתי אצבעות.'}</p>${rng('hr', 'גודל', 4, 40, 1, hr)}`;
    if (tool === 'style') h = `<div class="sl">${Object.entries(STY).map(([k, t]) => `<button class="th" data-st="${k}" aria-pressed="${S.st === k}"><canvas width="124" height="124"></canvas>${t}</button>`).join('')}</div>`;
    pn.innerHTML = h; if (busy) pn.querySelectorAll('button,input').forEach(b => b.disabled = true); if (tool === 'style') thumbs(); tops();
  }
  const geoZ = () => { const { gw, gh } = geo(); return Math.min(gw, gh) / (S.c.w * gw); };
  function thumbs() { const { gw, gh } = geo(), c = S.c, n = 124, k = n / Math.min(c.w * gw, c.h * gh), q = Math.min(1, k * 1.2), small = make(W * q, H * q, { ...S, st: '' }), m = turn(new DOMMatrix()); pn.querySelectorAll('[data-st]').forEach(b => { const x = X(b.querySelector('canvas')); x.save(); x.imageSmoothingQuality = 'high'; x.translate(n / 2, n / 2); x.scale(k, k); x.translate(-(c.x + c.w / 2) * gw, -(c.y + c.h / 2) * gh); x.transform(m.a, m.b, m.c, m.d, m.e, m.f); x.drawImage(small, 0, 0, W, H); x.restore(); const I = x.getImageData(0, 0, n, n); style(I.data, b.dataset.st); x.putImageData(I, 0, 0); }); }

  /* ---------- changes ---------- */
  const box1 = c => { const { gw, gh } = geo(); if (kind === 'face') { const side = lim(c.w * gw, Math.min(40, gw, gh), Math.min(gw, gh) * (o.round ? .93 : 1)); const mx = (c.x + c.w / 2) * gw, my = (c.y + c.h / 2) * gh, e = o.round ? (Math.min(gw, gh) - Math.min(gw, gh) * .93) / 2 : 0; c = { x: lim(mx - side / 2, e, gw - side - e) / gw, y: lim(my - side / 2, e, gh - side - e) / gh, w: side / gw, h: side / gh }; return c; } const w = lim(c.w, .06, 1), h = lim(c.h, .06, 1); return { x: lim(c.x, 0, 1 - w), y: lim(c.y, 0, 1 - h), w, h }; };
  const around = f => { const p = turn(new DOMMatrix()).transformPoint(new DOMPoint(f[0] + f[2] / 2, f[1] + f[3] * .38)), { gw, gh, z } = geo(), s = lim(Math.max(f[3] * 2.2, f[2] * 2.6) * z, 40, Math.min(gw, gh)); return box1({ x: (p.x - s / 2) / gw, y: (p.y - s / 2) / gh, w: s / gw, h: s / gh }); };
  function glide(c, then) { const a = { ...S.c }, t0 = performance.now(), fin = () => { S.c = c; then && then(); panel(); paint(); }; if (calm()) return fin(); const f = t => { if (ended) return; const p = lim((t - t0) / 320, 0, 1), e = 1 - (1 - p) ** 3; S.c = Object.fromEntries(['x', 'y', 'w', 'h'].map(k => [k, a[k] + (c[k] - a[k]) * e])); draw(); p < 1 ? requestAnimationFrame(f) : fin(); }; requestAnimationFrame(f); }
  const mainFace = l => { const s = f => f[2] * f[3] * (1 - .6 * Math.min(1, Math.hypot((f[0] + f[2] / 2) / W - .5, (f[1] + f[3] / 2) / H - .5))); return [...l].sort((a, b) => s(b) - s(a))[0]; };
  async function seek(auto) {
    if (faces && !auto) { if (!faces.length) return say('לא מצאתי פנים בתמונה. אפשר לגרור אותה למקום.'); step(); return glide(around(mainFace(faces))); }
    const t = setTimeout(() => !auto && show('מחפש את הפנים…'), 250);
    try { faces = await findFaces(base); if (ended) return; if (faces.length && !(auto && moved)) { if (!auto) step(); const c = around(mainFace(faces)); glide(c, auto && (() => { if (!edits) S0 = snap(); })); if (faces.length > 1 && tool === 'crop') say('יש בתמונה כמה אנשים. לוחצים על הפנים הנכונות.', 7000); } else if (!auto) say('לא מצאתי פנים בתמונה. אפשר לגרור אותה למקום.'); }
    catch { if (!auto) say('הכלי לא נטען. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.'); } finally { clearTimeout(t); if (!busy) show(''); paint(); }
  }
  async function cutOut() {
    if (typeof DecompressionStream !== 'function' || typeof Worker !== 'function') return say('הדפדפן הזה ישן מדי בשביל הסרת רקע. שאר הכלים עובדים.', 6000);
    busy = true; panel(); show('מכין…'); let l = 0;
    try {
      if (!faces) { faces = await findFaces(base); if (ended) return; } const f0 = faces.length ? pickFace() : null, m = 640 / Math.max(W, H, 640), w = Math.round(W * m), h = Math.round(H * m), mk = o.round ? noRing(base) : base, sq = n => { const c = cv(n, n), x = X(c); x.imageSmoothingQuality = 'high'; x.drawImage(Math.max(W, H) > n * 2.2 ? fitIn(mk, n * 2) : mk, 0, 0, n, n); return px(c).data; }, gs = light(px(fit2(mk, w, h)).data), G = new Uint8ClampedArray(light(px(mk).data)); for (let i = 0; i < gs.length; i++) gs[i] /= 255;
      const r = await ask('cut', { a: sq(256), b: sq(512), c: sq(320), g: gs, w, h, G, W, H, round: !!o.round, all: kind !== 'face', f: f0 && f0.map(v => v * m), o: f0 && kind === 'face' ? faces.filter(f => f !== f0 && f[2] * f[3] > f0[2] * f0[3] * .09).map(f => f.map(v => v * m)) : [] }, p => { if (p < 1) { l = p; show('מוריד את הכלי, רק בפעם הראשונה', p); } else show('מפריד את הרקע…'); }, [gs.buffer, G.buffer]); if (ended) return;
      if (r.part < .02) { say('לא הצלחתי למצוא כאן אדם. כדאי לנסות תמונה ברורה יותר.', 6000); return; }
      const c = cv(W, H), x = X(c), I = x.createImageData(W, H); for (let i = 0; i < r.a.length; i++) { I.data[i * 4] = I.data[i * 4 + 1] = I.data[i * 4 + 2] = 255; I.data[i * 4 + 3] = r.a[i]; } x.putImageData(I, 0, 0); keep({ s: snap(), mask0: mask }); mask = c; S.bg = kind === 'face' ? { k: 'fam' } : { k: 'blur', v: .5 };
      /* a wide, half transparent edge around the head: the picture itself does not show where it ends (a black hat in the dark) */
      if (f0) { let hard = 0, half = 0; const y0 = f0[1] + f0[3] * .3; for (let i = 0; i < r.a.length; i++) { const v = r.a[i]; if (v > 235) hard++; else if (v > 30 && (i / W | 0) < y0) half++; } if (half > hard * .05) setTimeout(() => ended || say('לא ברור בתמונה הזאת איפה נגמר הראש. אפשר לתקן במברשת, או לחזור ל״מקורי״.', 8000), 60); }
    } catch (e) { console.warn(e); say(navigator.onLine === false || e.message === 'net' || /fetch/i.test(e.message) ? 'הכלי לא ירד. כדאי לבדוק את החיבור לאינטרנט ולנסות שוב.' : 'הסרת הרקע לא הצליחה במכשיר הזה.', 6000); }
    finally { busy = false; if (!ended) { show(''); panel(); fresh(); } }
  }
  const fit2 = (c, w, h) => { const t = cv(w, h), x = X(t); x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, w, h); return t; };
  /* the face that stands in the frame now */
  const pickFace = () => { const { gw, gh } = geo(), v = turn(new DOMMatrix()), mx = (S.c.x + S.c.w / 2) * gw, my = (S.c.y + S.c.h / 2) * gh; if (kind !== 'face') return mainFace(faces); return [...faces].sort((a, b) => { const d = f => { const p = v.transformPoint(new DOMPoint(f[0] + f[2] / 2, f[1] + f[3] / 2)); return Math.hypot(p.x - mx, p.y - my) / Math.sqrt(f[2] * f[3]); }; return d(a) - d(b); })[0]; };
  /* leaving the corners: the page is straightened, and everything after that works on the straight page */
  function flat() { const k = JSON.stringify(S.q); if (kind !== 'doc' || k === flat.k) return; if (flat.k !== undefined) keep({ base, mask, wiped, s: snap() }); wiped = 0; flat.k = k; const whole = S.q.every((p, i) => Math.abs(p[0] - (i === 1 || i === 2 ? 1 : 0)) + Math.abs(p[1] - (i > 1 ? 1 : 0)) < .004); base = whole ? copy(raw) : warp(raw, S.q, max); W = base.width; H = base.height; first = fitIn(base, 1100); mask = null; M = measure(base); S.c = { x: 0, y: 0, w: 1, h: 1 }; }
  const copy = c => { const t = cv(c.width, c.height); X(t).drawImage(c, 0, 0); return t; };
  function go(t) { if (busy || t === tool) return; if (tool === 'quad') flat(); stop(); tool = t; brush.on = false; zoom = 1; pan = [0, 0]; loupe = null; say(''); panel(); fresh(); }
  function rot() { step(); const c = S.c; S.r = (S.r + 1) % 4; S.c = { x: 1 - c.y - c.h, y: c.x, w: c.h, h: c.w }; if (S.ar && S.ar !== '0' && S.ar !== '1') S.ar = S.ar === '0.75' ? '1.3333' : '0.75'; panel(); paint(); }
  function ratio(v) { step(); S.ar = v; if (v) { const { gw, gh } = geo(), a = v === '0' ? gw / gh : +v, w = Math.min(1, a * gh / gw), h = w * gw / gh / a; S.c = { x: (1 - w) / 2, y: (1 - h) / 2, w, h }; } panel(); paint(); }
  const act = {
    no(b) { if (changed() && !b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'לצאת בלי לשמור?'; return; } end(null); }, ok: () => done(), undo, rot, face: () => { moved = true; seek(); }, cut: () => cutOut(),
    auto() { step(); S.ad.auto = S.ad.auto ? 0 : 1; panel(); fresh(); }, paper() { step(); S.paper = S.paper ? 0 : 1; panel(); fresh(); }, brs() { brush.on = true; panel(); fresh(); say(brush.del ? 'מה שצבוע באדום יוחלף ברקע החדש.' : ''); }, bre() { brush.on = false; zoom = 1; pan = [0, 0]; panel(); fresh(); },
    find() { const q = corners(raw); if (!q) return say('לא הצלחתי לזהות את הדף. אפשר לגרור את הפינות.'); step(); S.q = q; paint(); }, whole() { step(); S.q = [[0, 0], [1, 0], [1, 1], [0, 1]]; paint(); },
    async org() { busy = true; panel(); show('טוען את התמונה המקורית…'); try { const c = await read(await o.orig(), max); if (ended) return; wasO = true; o.round = !!o.oround; hist = []; edits = 1; wiped = 0; await begin(c, null, true); } catch { say('התמונה המקורית לא נטענה.'); } finally { busy = false; if (!ended) { show(''); panel(); } } }
  };
  D.addEventListener('click', e => { const b = e.target.closest('button'); if (!b || b.disabled) return; const d = b.dataset; if (d.do) return act[d.do]?.(b); if (d.t) return go(d.t); if (d.ar !== undefined) return ratio(d.ar); if (d.ad) { par = d.ad; stop(); return panel(); } if (d.st !== undefined) { step(); S.st = d.st; panel(); return fresh(); } if (d.br) { brush.del = d.br === '1'; return panel(); }
    if (d.bg !== undefined) { step(); S.bg = !d.bg ? { k: '' } : d.bg === 'blur' ? { k: 'blur', v: S.bg.k === 'blur' ? S.bg.v : .5 } : d.bg === 'fam' ? { k: 'fam' } : { k: 'c', v: d.bg }; panel(); fresh(); } });
  pn.addEventListener('input', e => { const k = e.target.dataset.r, v = +e.target.value; if (!k) return; e.target.nextElementSibling.textContent = FM[k](v); if (k === 'br') { brush.r = v; return; } if (k === 'hr') { hr = v; return; } step(k + par); moved = true;
    if (k === 'a') { S.a = v; return paint(); } if (k === 'z') { const { gw, gh } = geo(), s = Math.min(gw, gh) / v, c = S.c; S.c = box1({ x: c.x + c.w / 2 - s / gw / 2, y: c.y + c.h / 2 - s / gh / 2, w: s / gw, h: s / gh }); return paint(); } if (k === 'ad') S.ad[par] = v; if (k === 'bl') S.bg.v = v; fresh(true); });
  pn.addEventListener('change', () => { stop(); if (tool === 'fix') { const b = pn.querySelector(`[data-ad="${par}"]`); if (b) b.textContent = ADS.find(x => x[0] === par)[1] + (S.ad[par] ? ' •' : ''); } });
  D.querySelector('.tb').addEventListener('keydown', e => { const d = { ArrowLeft: 1, ArrowRight: -1 }[e.key], l = SETS[kind]; if (!d) return; e.preventDefault(); go(l[(l.indexOf(tool) + d + l.length) % l.length]); D.querySelector('.tb [aria-selected=true]').focus(); });
  const hb = $('[data-hold]'); hb.addEventListener('pointerdown', e => { hold = true; hb.setPointerCapture(e.pointerId); draw(); }); for (const t of ['pointerup', 'pointercancel']) hb.addEventListener(t, () => { hold = false; draw(); }); hb.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { hold = !hold; draw(); } }); hb.addEventListener('contextmenu', e => e.preventDefault());
  D.addEventListener('cancel', e => { e.preventDefault(); act.no($('[data-do=no]')); }); D.addEventListener('keydown', e => { if (e.key === 'z' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); undo(); } });
  D.back = () => { if (busy) return end(null); if (brush.on) return act.bre(); act.no($('[data-do=no]')); };

  /* ---------- fingers and mouse ---------- */
  const pts = new Map(); let drag = null, pin = null;
  const at = e => { const r = sc.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, painting = () => tool === 'heal' || tool === 'bg' && brush.on;
  const shiftC = (dx, dy) => { const f = frame(), { gw, gh } = geo(); S.c = box1({ ...S.c, x: S.c.x - dx / (f.k * gw), y: S.c.y - dy / (f.k * gh) }); }, scaleC = (q, x, y) => { const { gw, gh } = geo(), v = view().inverse().transformPoint(new DOMPoint(x, y)), c = S.c, w = c.w / q, h = c.h / q, u = v.x / gw, t = v.y / gh; S.c = box1({ x: u - (u - c.x) / q, y: t - (t - c.y) / q, w, h }); };
  const zoomAt = (q, x, y) => { const a = view().inverse().transformPoint(new DOMPoint(x, y)); zoom = lim(zoom * q, 1, 8); const b = view().inverse().transformPoint(new DOMPoint(x, y)); pan = zoom === 1 ? [0, 0] : [pan[0] + a.x - b.x, pan[1] + a.y - b.y]; clampPan(); }, clampPan = () => { const { gw, gh } = geo(), f = frame(), lx = Math.max(0, S.c.w * gw / 2 - (SW / 2 - 16) / f.k * .6), ly = Math.max(0, S.c.h * gh / 2 - (SH - 58) / 2 / f.k * .6); pan = [lim(pan[0], -lx, lx), lim(pan[1], -ly, ly)]; };
  const maskDot = (a, b) => { const x = X(mask), r = brush.r / (frame().k * geo().z); x.save(); x.globalCompositeOperation = brush.del ? 'destination-out' : 'source-over'; x.strokeStyle = '#fff'; x.lineWidth = r * 2; x.lineCap = x.lineJoin = 'round'; x.shadowColor = '#fff'; x.shadowBlur = Math.min(12, r * .35); x.beginPath(); x.moveTo(...a); x.lineTo(b[0] + .01, b[1]); x.stroke(); x.restore(); };
  const patch = (c, p, r) => { const x = Math.max(0, Math.floor(Math.min(...p.map(q => q[0])) - r)), y = Math.max(0, Math.floor(Math.min(...p.map(q => q[1])) - r)), w = Math.min(c.width, Math.ceil(Math.max(...p.map(q => q[0])) + r)) - x, h = Math.min(c.height, Math.ceil(Math.max(...p.map(q => q[1])) + r)) - y; return w > 0 && h > 0 ? { x, y, w, h } : null; };
  sc.addEventListener('pointerdown', e => {
    if (busy || !base) return; e.preventDefault(); sc.setPointerCapture(e.pointerId); const p = at(e); pts.set(e.pointerId, p); say.t && hint.textContent && !hint.hidden && tool !== 'crop' && say('');
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pin = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 }; if (stroke?.back) { X(mask).putImageData(stroke.back, 0, 0); } stroke = null; loupe = null; drag = null; return paint(); } if (pts.size > 2) return;
    if (tool === 'quad') { const q = quadFit(); let m = -1, d = 44; S.q.forEach((c, i) => { const v = Math.hypot(q.x + c[0] * raw.width * q.k - p[0], q.y + c[1] * raw.height * q.k - p[1]); if (v < d) { d = v; m = i; } }); if (m >= 0) { step(); drag = { q: m, p }; loupe = [q.x + S.q[m][0] * raw.width * q.k, q.y + S.q[m][1] * raw.height * q.k]; paint(); } return; }
    if (painting()) { const b = toBase(...p); stroke = { pts: [b], at: [p], back: tool === 'bg' ? px(mask) : null }; if (e.pointerType !== 'mouse') loupe = p; if (tool === 'bg') { maskDot(b, b); fresh(true); } else paint(); return; }
    if (tool === 'crop' && kind !== 'face') { const [x, y, w, h] = rectS(), near = (a, b) => Math.abs(a - b) < 26, L = near(p[0], x), R = near(p[0], x + w), T = near(p[1], y), B = near(p[1], y + h), inX = p[0] > x - 26 && p[0] < x + w + 26, inY = p[1] > y - 26 && p[1] < y + h + 26; if (!inX || !inY) return; step(); drag = { p, c: { ...S.c }, l: L && !(R && p[0] > x + w / 2), r: R && !(L && p[0] <= x + w / 2), t: T && !(B && p[1] > y + h / 2), b: B && !(T && p[1] <= y + h / 2) }; return; }
    drag = { p, far: 0 }; if (tool === 'crop') step('drag');
  });
  sc.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return; const p = at(e), was = pts.get(e.pointerId); pts.set(e.pointerId, p);
    if (pin && pts.size > 1) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), x = (a[0] + b[0]) / 2, y = (a[1] + b[1]) / 2, q = d / Math.max(1, pin.d); if (tool === 'crop' && kind === 'face') { moved = true; scaleC(q, x, y); shiftC(x - pin.x, y - pin.y); } else if (tool !== 'crop' && tool !== 'quad') { zoomAt(q, x, y); if (zoom > 1) { const f = frame(); pan = [pan[0] - (x - pin.x) / f.k, pan[1] - (y - pin.y) / f.k]; clampPan(); } } pin = { d, x, y }; return paint(); }
    if (stroke) { const l = stroke.at[stroke.at.length - 1]; if (Math.hypot(p[0] - l[0], p[1] - l[1]) < 1.5) return; const b = toBase(...p); if (tool === 'bg') maskDot(stroke.pts[stroke.pts.length - 1], b); stroke.pts.push(b); stroke.at.push(p); if (loupe) loupe = p; return tool === 'bg' ? fresh(true) : paint(); }
    if (!drag) return; const dx = p[0] - was[0], dy = p[1] - was[1];
    if (drag.q !== undefined) { const q = quadFit(), c = S.q[drag.q]; S.q[drag.q] = [lim(c[0] + dx / (raw.width * q.k), 0, 1), lim(c[1] + dy / (raw.height * q.k), 0, 1)]; loupe = [q.x + S.q[drag.q][0] * raw.width * q.k, q.y + S.q[drag.q][1] * raw.height * q.k]; return paint(); }
    if (drag.c) { const { gw, gh } = geo(), k = frame().k, u = (p[0] - drag.p[0]) / (k * gw), v = (p[1] - drag.p[1]) / (k * gh), c = { ...drag.c }, any = drag.l || drag.r || drag.t || drag.b; if (!any) { S.c = { ...c, x: lim(c.x + u, 0, 1 - c.w), y: lim(c.y + v, 0, 1 - c.h) }; return paint(); }
      let x0 = c.x, y0 = c.y, x1 = c.x + c.w, y1 = c.y + c.h; if (drag.l) x0 = lim(x0 + u, 0, x1 - .06); if (drag.r) x1 = lim(x1 + u, x0 + .06, 1); if (drag.t) y0 = lim(y0 + v, 0, y1 - .06); if (drag.b) y1 = lim(y1 + v, y0 + .06, 1);
      if (S.ar) { const a = (S.ar === '0' ? gw / gh : +S.ar) * gh / gw; let w = x1 - x0, h = y1 - y0; if (drag.t || drag.b ? drag.l || drag.r ? w / h > a : true : false) w = h * a; else h = w / a; const mw = drag.l ? x1 : 1 - x0, mh = drag.t ? y1 : 1 - y0, s = Math.min(1, mw / w, mh / h); w *= s; h *= s; if (drag.l) x0 = x1 - w; else x1 = x0 + w; if (drag.t) y0 = y1 - h; else y1 = y0 + h; } S.c = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 }; return paint(); }
    drag.far += Math.abs(dx) + Math.abs(dy); if (tool === 'crop') { if (drag.far > 4) { moved = true; shiftC(dx, dy); paint(); } } else if (zoom > 1) { const f = frame(); pan = [pan[0] - dx / f.k, pan[1] - dy / f.k]; clampPan(); paint(); }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return; pts.delete(e.pointerId); if (pts.size < 2) pin = null; if (pts.size) return; loupe = null;
    if (stroke) { const s = stroke; stroke = null; if (e.type === 'pointercancel') { if (s.back) X(mask).putImageData(s.back, 0, 0); return fresh(); } const k = frame().k * geo().z;
      if (tool === 'bg') { const b = patch(mask, s.pts, brush.r / k + 14); if (b) { const t = cv(mask.width, mask.height); X(t).putImageData(s.back, 0, 0); keep({ on: 'm', im: X(t).getImageData(b.x, b.y, b.w, b.h), x: b.x, y: b.y }); } return fresh(); }
      show(''); const r = Math.max(1.5, hr / k), run = () => { const u = heal(base, s.pts, r, kind === 'doc'); if (u) { keep({ on: 'b', ...u }); wiped++; fresh(); } else paint(); }; stroke = null; draw(); return s.pts.length * r > 900 ? (show('מנקה…'), setTimeout(() => { run(); show(''); }, 30)) : run(); }
    const d = drag; drag = null; if (tool === 'crop' && kind === 'face') { stop(); if (d && d.far < 6 && faces?.length > 1) { const v = full(), f = faces.find(q => { const c = v.transformPoint(new DOMPoint(q[0] + q[2] / 2, q[1] + q[3] / 2)); return Math.hypot(c.x - d.p[0], c.y - d.p[1]) < Math.max(22, q[3] * frame().k * geo().z * .75); }); if (f) { moved = true; say(''); return glide(around(f)); } } if (d && d.far < 6 && hist.length && hist[hist.length - 1].s === snap()) { hist.pop(); edits--; } }
    panel(); paint();
  };
  sc.addEventListener('pointerup', up); sc.addEventListener('pointercancel', up);
  sc.addEventListener('wheel', e => { e.preventDefault(); if (busy || !base || tool === 'quad') return; const q = Math.exp(-e.deltaY * (e.ctrlKey ? .01 : .0016)), p = at(e); if (tool === 'crop') { if (kind !== 'face') return; step('wheel'); moved = true; scaleC(q, ...p); clearTimeout(scaleC.t); scaleC.t = setTimeout(() => { stop(); panel(); }, 300); } else zoomAt(q, ...p); paint(); }, { passive: false });
  sc.addEventListener('keydown', e => { const d = { ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key]; if (tool !== 'crop' || !d && !/^[+=-]$/.test(e.key)) return; e.preventDefault(); step('keys'); moved = true; if (d) kind === 'face' ? shiftC(d[0] * 10, d[1] * 10) : S.c = box1({ ...S.c, x: S.c.x - d[0] * .02, y: S.c.y - d[1] * .02 }); else if (kind === 'face') scaleC(e.key === '-' ? .93 : 1.07, SW / 2, SH / 2); paint(); });

  /* ---------- the finished picture ---------- */
  async function done() {
    if (busy || !base) return; if (tool === 'quad') flat(); if (!changed() && !o.fresh) return end(null); busy = true; show('מכין את התמונה…'); await new Promise(r => setTimeout(r, 30));
    try {
      const { gw, gh } = geo(), c = S.c, w = c.w * gw, h = c.h * gh, k = Math.min(1, (kind === 'face' ? 1000 : max) / Math.max(w, h)), t = cv(w * k, h * k), x = X(t), p = make(W, H), m = turn(new DOMMatrix().scale(t.width / w, t.height / h).translate(-c.x * gw, -c.y * gh)); x.fillStyle = '#fff'; x.fillRect(0, 0, t.width, t.height); x.imageSmoothingQuality = 'high'; x.save(); x.transform(m.a, m.b, m.c, m.d, m.e, m.f); x.drawImage(p, 0, 0, W, H); x.restore();
      let q = .92, b; do { b = await new Promise(r => t.toBlob(r, 'image/jpeg', q)); q -= .1; } while (b && b.size > 640000 && q > .3); if (!b || b.size > 720000) throw new Error('size');
      end({ blob: b, url: t.toDataURL('image/jpeg', .9), w: t.width, h: t.height, at: { px: 50, py: 50, pz: 1 }, fromOrig: wasO, same: kind === 'pic' && !changed(), wiped: wiped > 0 });
    } catch (e) { console.warn(e); busy = false; show(''); say('לא הצלחתי להכין את התמונה. אפשר לנסות שוב.', 6000); }
  }

  /* ---------- the beginning ---------- */
  async function begin(c, at0, again) {
    raw = base = c; if (kind === 'doc') base = copy(c); W = base.width; H = base.height; mask = null; faces = null; moved = false; M = measure(base); first = fitIn(base, 1100); flat.k = undefined;
    const s = Math.min(W, H), full1 = { x: 0, y: 0, w: 1, h: 1 }; S = { r: 0, a: 0, c: full1, ar: '', ad: { auto: 0, l: 0, c: 0, s: 0, w: 0, h: 0 }, st: '', bg: { k: '' }, paper: 0, q: [[0, 0], [1, 0], [1, 1], [0, 1]] };
    if (kind === 'face') { const z = s / lim(at0?.pz || 1, 1, 4) * (o.round ? .93 : 1); S.c = box1(at0 ? { x: (W - z) / W * (at0.px ?? 50) / 100, y: (H - z) / H * (at0.py ?? 50) / 100, w: z / W, h: z / H } : { x: (W - s) / 2 / W, y: (H - s) * (H > W ? .25 : .5) / H, w: s / W, h: s / H }); }
    if (kind === 'doc' && o.fresh) { const q = corners(raw); if (q) S.q = q; } S0 = snap(); tool = SETS[kind][0]; panel(); fresh(); if (kind === 'face' && (o.fresh || again)) seek(true);
  }
  const ro = new ResizeObserver(() => { SW = sc.clientWidth; SH = sc.clientHeight; const d = Math.min(3, devicePixelRatio || 1); sc.width = Math.round(SW * d); sc.height = Math.round(SH * d); if (base) draw(); }); ro.observe(sc.parentElement);
  show('פותח את התמונה…'); read(src, max).then(c => { if (ended) return; show(''); return begin(c, o.at || null); }).catch(e => { console.warn(e); if (!ended) { end({ bad: true }); } });
  return out;
}
