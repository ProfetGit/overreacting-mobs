// Software picture of a rig pose: textured boxes, vanilla's two entity lights, ground squares (one block each) and a real
// cast shadow, so feet that float, sink or slide show at once.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const E = require('./engine.js');

// ---------- PNG ----------
function readPng(file) {
  const b = fs.readFileSync(file);
  let o = 8, w, h, depth, type, pal, trns;
  const idat = [];
  while (o < b.length) {
    const n = b.readUInt32BE(o), k = b.toString('latin1', o + 4, o + 8), d = b.subarray(o + 8, o + 8 + n);
    if (k === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; type = d[9]; }
    else if (k === 'PLTE') pal = d; else if (k === 'tRNS') trns = d; else if (k === 'IDAT') idat.push(d);
    o += 12 + n;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat)), ch = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type], bpp = Math.max(1, ch * depth >> 3), row = Math.ceil(w * ch * depth / 8);
  const out = new Uint8Array(w * h * 4);
  let prev = new Uint8Array(row), p = 0;
  for (let y = 0; y < h; y++) {
    const f = raw[p++], cur = new Uint8Array(raw.subarray(p, p + row)); p += row;
    for (let i = 0; i < row; i++) {
      const a = i >= bpp ? cur[i - bpp] : 0, u = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      let q = 0;
      if (f === 1) q = a; else if (f === 2) q = u; else if (f === 3) q = (a + u) >> 1;
      else if (f === 4) { const e = a + u - c, pa = Math.abs(e - a), pb = Math.abs(e - u), pc = Math.abs(e - c); q = pa <= pb && pa <= pc ? a : pb <= pc ? u : c; }
      cur[i] += q;
    }
    prev = cur;
    for (let x = 0; x < w; x++) {
      const s = k => depth === 16 ? cur[(x * ch + k) * 2] : depth === 8 ? cur[x * ch + k] : (cur[x * depth >> 3] >> (8 - depth - (x * depth) % 8)) & ((1 << depth) - 1);
      const t = (y * w + x) * 4, g = depth < 8 ? 255 / ((1 << depth) - 1) : 1;
      if (type === 3) { const i = s(0); out[t] = pal[i * 3]; out[t + 1] = pal[i * 3 + 1]; out[t + 2] = pal[i * 3 + 2]; out[t + 3] = trns && i < trns.length ? trns[i] : 255; }
      else if (type === 0 || type === 4) { out[t] = out[t + 1] = out[t + 2] = s(0) * g; out[t + 3] = type === 4 ? s(1) : 255; }
      else { out[t] = s(0); out[t + 1] = s(1); out[t + 2] = s(2); out[t + 3] = type === 6 ? s(3) : 255; }
    }
  }
  return { w, h, d: out };
}
const CRC = new Uint32Array(256).map((_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
function writePng(file, w, h, rgb) {
  const chunk = (k, d) => {
    const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length, 0); b.write(k, 4, 'latin1'); d.copy(b, 8);
    let c = 0xffffffff; for (let i = 4; i < 8 + d.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
    b.writeUInt32BE((c ^ 0xffffffff) >>> 0, 8 + d.length); return b;
  };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) Buffer.from(rgb.buffer, rgb.byteOffset + y * w * 3, w * 3).copy(raw, y * (w * 3 + 1) + 1);
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}
const TEX = {};
const texture = n => (TEX[n] = TEX[n] || readPng(path.join(E.ANIM, 'textures', n)));

// ---------- box faces ----------
// per face: 4 corners (index into c.corners) starting at the texture's top left, clockwise as seen from outside; its normal; its texture rectangle
function faces(c) {
  if (c.faces) return c.faces;
  const w = c.to[0] - c.from[0], h = c.to[1] - c.from[1], d = c.to[2] - c.from[2], [u, v] = c.uv;
  // corner bits: 1 = +x, 2 = +y, 4 = +z
  let F = [
    { n: [1, 0, 0], q: [7, 3, 1, 5], r: [u, v + d, d, h] }, { n: [0, 0, -1], q: [3, 2, 0, 1], r: [u + d, v + d, w, h] },
    { n: [-1, 0, 0], q: [2, 6, 4, 0], r: [u + d + w, v + d, d, h] }, { n: [0, 0, 1], q: [6, 7, 5, 4], r: [u + 2 * d + w, v + d, w, h] },
    { n: [0, 1, 0], q: [7, 6, 2, 3], r: [u + d, v, w, d] }, { n: [0, -1, 0], q: [5, 4, 0, 1], r: [u + d + w, v, w, d] }];
  if (c.mirror) {
    const e = F[0].r, x = F[2].r; F[0].r = x; F[2].r = e;
    F = F.map(f => ({ n: f.n, q: f.q, r: [f.r[0] + f.r[2], f.r[1], -f.r[2], f.r[3]] }));
  }
  return (c.faces = F);
}
const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const L0 = norm([0.2, 1, -0.7]), L1 = norm([-0.2, 1, 0.7]), SUN = norm([0.35, 1, -0.25]);

class View {
  constructor(w, h, ss = 2) { this.w = w; this.h = h; this.ss = ss; const W = w * ss, H = h * ss; this.W = W; this.H = H; this.col = new Float32Array(W * H * 3); this.z = new Float32Array(W * H); this.sh = new Uint8Array(W * H); }
  /** dir: from the target to the camera; span: the height in px that fills the picture at the target. */
  camera(target, dir, span, fov = 24) {
    const f = norm(dir), r = norm(cross([0, 1, 0], f)), u = cross(f, r), dist = span / 2 / Math.tan(fov / 2 * E.D);
    this.eye = target.map((v, i) => v + f[i] * dist); this.ax = [r, u, f]; this.k = this.H / 2 / Math.tan(fov / 2 * E.D);
    return this;
  }
  project(p) { const d = [p[0] - this.eye[0], p[1] - this.eye[1], p[2] - this.eye[2]], z = -dot(d, this.ax[2]); return [this.W / 2 + dot(d, this.ax[0]) / z * this.k, this.H / 2 - dot(d, this.ax[1]) / z * this.k, 1 / z]; }
  ground() {
    const { W, H } = this, [r, u, f] = this.ax;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const a = (x + 0.5 - W / 2) / this.k, b = (H / 2 - y - 0.5) / this.k, d1 = r[1] * a + u[1] * b - f[1], i = (y * W + x);
      let c;
      if (d1 < -1e-4) {
        const t = -this.eye[1] / d1, gx = this.eye[0] + (r[0] * a + u[0] * b - f[0]) * t, gz = this.eye[2] + (r[2] * a + u[2] * b - f[2]) * t;
        const cx = Math.floor(gx / 16), cz = Math.floor(gz / 16), ex = gx / 16 - cx, ez = gz / 16 - cz, line = Math.min(ex, 1 - ex, ez, 1 - ez) < 0.018;
        const fade = E.clamp(1 - (t - 60) / 900, 0.25, 1);
        c = line ? [96, 122, 82] : (cx + cz) & 1 ? [124, 152, 104] : [132, 161, 111];
        c = c.map((v, k) => v * fade + [178, 199, 214][k] * (1 - fade));
        this.z[i] = 1 / Math.max(1, t) * 0; // the ground never hides anything: sinking feet are cut by the pass below
        this.gz = 0;
      } else c = [178 + 20 * b, 199 + 12 * b, 214 + 8 * b];
      this.col[i * 3] = c[0]; this.col[i * 3 + 1] = c[1]; this.col[i * 3 + 2] = c[2];
    }
    if (!this.base) this.base = new Float32Array(this.col.length);
    this.base.set(this.col);
    return this;
  }
  /** Fast path for a camera that stays put. */
  again() { this.col.set(this.base); return this; }
  tri(a, b, c, uv, put) {
    const area = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    if (Math.abs(area) < 1e-6) return;
    const { W, H } = this, x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]))), y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const px = x + 0.5, py = y + 0.5;
      const w0 = ((b[0] - px) * (c[1] - py) - (b[1] - py) * (c[0] - px)) / area, w1 = ((c[0] - px) * (a[1] - py) - (c[1] - py) * (a[0] - px)) / area, w2 = 1 - w0 - w1;
      if (w0 < -1e-5 || w1 < -1e-5 || w2 < -1e-5) continue;
      const iz = w0 * a[2] + w1 * b[2] + w2 * c[2];
      put(y * W + x, iz, uv ? (w0 * a[2] * uv[0] + w1 * b[2] * uv[2] + w2 * c[2] * uv[4]) / iz : 0, uv ? (w0 * a[2] * uv[1] + w1 * b[2] * uv[3] + w2 * c[2] * uv[5]) / iz : 0);
    }
  }
  /** s: engine scene result; o: {red, cross} */
  mob(rig, s, o = {}) {
    if (s.gone) return this;
    const face = ['head', 'head_squint', 'head_dizzy', 'head_surprised'][s.face] || 'head', crossed = !!rig.bones.arms && (rig.bones.arm_r ? s.cross > 0.5 : true);
    const has = rig.cubes.some(c => c.name === face), vis = rig.cubes.filter(c => {
      if (/^head($|_(squint|dizzy|surprised)$)/.test(c.name)) return c.name === (has ? face : 'head');
      if (rig.bones.arms && rig.bones.arm_r) { if (c.bone === 'arms') return crossed; if (c.bone === 'arm_r' || c.bone === 'arm_l') return !crossed; }
      return true;
    });
    this.z.fill(0); this.sh.fill(0);
    const list = vis.map(c => ({ c, m: s.M[c.bone], p: c.corners.map(q => E.app(s.M[c.bone], q)) }));
    // shadow: the whole body flattened along the sun onto the ground
    const shade = i => { this.sh[i] = 1; };
    for (const { c, p } of list) {
      const g = p.map(q => { const k = Math.max(0, q[1]) / SUN[1]; return this.project([q[0] - SUN[0] * k, 0.02, q[2] - SUN[2] * k]); });
      for (const f of faces(c)) { const [a, b, d, e] = f.q.map(i => g[i]); this.tri(a, b, d, null, shade); this.tri(a, d, e, null, shade); }
    }
    for (let i = 0; i < this.sh.length; i++) if (this.sh[i]) { this.col[i * 3] *= 0.66; this.col[i * 3 + 1] *= 0.68; this.col[i * 3 + 2] *= 0.74; }
    for (const { c, m, p } of list) {
      const T = texture(o.tex && !/_(squint|dizzy|surprised|glow)/.test(c.tex) && o.tex[c.tex] || c.tex), pr = p.map(q => this.project(q));
      for (const f of faces(c)) {
        const P = f.q.map(i => p[i]);
        let n = norm(cross([P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], [P[3][0] - P[0][0], P[3][1] - P[0][1], P[3][2] - P[0][2]]));
        const wn = [m[0] * f.n[0] + m[1] * f.n[1] + m[2] * f.n[2], m[4] * f.n[0] + m[5] * f.n[1] + m[6] * f.n[2], m[8] * f.n[0] + m[9] * f.n[1] + m[10] * f.n[2]];
        if (dot(n, wn) < 0) n = n.map(v => -v);
        if (dot(n, [P[0][0] - this.eye[0], P[0][1] - this.eye[1], P[0][2] - this.eye[2]]) > 0) continue;
        const li = Math.min(1, 0.4 + 0.6 * (Math.max(0, dot(n, L0)) + Math.max(0, dot(n, L1)))), [u, v, w, h] = f.r, red = o.red || 0;
        const put = (i, iz, tu, tv) => {
          if (iz <= this.z[i]) return;
          // under the ground: hidden, like the real floor would
          const tx = Math.min(T.w - 1, Math.max(0, Math.floor(w < 0 ? Math.max(u + w, Math.min(tu, u - 1e-3)) : Math.min(tu, u + w - 1e-3)))), ty = Math.min(T.h - 1, Math.max(0, Math.floor(Math.min(tv, v + h - 1e-3)))), t = (ty * T.w + tx) * 4;
          if (T.d[t + 3] < 25) return;
          this.z[i] = iz;
          this.col[i * 3] = (T.d[t] * (1 - red) + 255 * red) * li; this.col[i * 3 + 1] = T.d[t + 1] * (1 - red) * li; this.col[i * 3 + 2] = T.d[t + 2] * (1 - red) * li;
        };
        // cut at the ground
        const V = f.q.map((ci, k) => ({ w: p[ci], uv: [[u, v], [u + w, v], [u + w, v + h], [u, v + h]][k] })), C = [];
        for (let k = 0; k < 4; k++) {
          const A = V[k], B = V[(k + 1) % 4], ia = A.w[1] >= -0.05, ib = B.w[1] >= -0.05;
          if (ia) C.push(A);
          if (ia !== ib) { const q = (A.w[1] + 0.05) / (A.w[1] - B.w[1]); C.push({ w: A.w.map((x, j) => x + (B.w[j] - x) * q), uv: A.uv.map((x, j) => x + (B.uv[j] - x) * q) }); }
        }
        if (C.length < 3) continue;
        const S = C.map(q => this.project(q.w));
        for (let k = 1; k + 1 < C.length; k++) this.tri(S[0], S[k], S[k + 1], [...C[0].uv, ...C[k].uv, ...C[k + 1].uv], put);
      }
    }
    return this;
  }
  /** Down to the final size, 8-bit RGB. */
  out(dst, dw, ox, oy) {
    const { w, h, ss, W, col } = this, k = 1 / (ss * ss);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) { const t = ((y * ss + j) * W + x * ss + i) * 3; r += col[t]; g += col[t + 1]; b += col[t + 2]; }
      const t = ((oy + y) * dw + ox + x) * 3; dst[t] = r * k; dst[t + 1] = g * k; dst[t + 2] = b * k;
    }
  }
}
// ---------- a tiny 3x5 font for tick numbers and labels ----------
const FONT = { 0: 'eaaae', 1: '4c44e', 2: 'e2e8e', 3: 'e2e2e', 4: 'aae22', 5: 'e8e2e', 6: 'e8eae', 7: 'e2244', 8: 'eaeae', 9: 'eae2e', a: '4aeaa', b: 'cacac', c: '68886', d: 'caaac', e: 'e8e8e', f: 'e8e88', g: '68aa6', h: 'aaeaa', i: 'e444e', j: '222a4', k: 'aacaa', l: '8888e', m: 'aeeaa', n: 'caaaa', o: '4aaa4', p: 'cac88', q: '4aa42', r: 'cacaa', s: '68426', t: 'e4444', u: 'aaaae', v: 'aaaa4', w: 'aaeea', x: 'aa4aa', y: 'aa444', z: 'e248e', _: '0000e', '-': '00e00', '.': '00004', ':': '04040', '+': '04e40', ' ': '00000', '(': '24442', ')': '84448', '>': '84248' };
function text(dst, dw, dh, x, y, s, size = 3, c = [20, 24, 20]) {
  for (const ch of String(s).toLowerCase()) {
    const g = FONT[ch] || '00000';
    for (let r = 0; r < 5; r++) { const b = parseInt(g[r], 16); for (let k = 0; k < 3; k++) if (b & (8 >> k)) for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) { const X = x + k * size + i, Y = y + r * size + j; if (X >= 0 && Y >= 0 && X < dw && Y < dh) { const t = (Y * dw + X) * 3; dst[t] = c[0]; dst[t + 1] = c[1]; dst[t + 2] = c[2]; } } }
    x += 4 * size;
  }
}
module.exports = { View, writePng, readPng, text };
