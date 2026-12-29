// The older keyed clip format (Clip.java before the baked one), for before/after pictures of the released animations.
'use strict';
const out = (t, f) => 1 - f(1 - t), io = (t, f) => (t < 0.5 ? f(t * 2) / 2 : 1 - f((1 - t) * 2) / 2);
const P = { Quad: t => t * t, Cubic: t => t ** 3, Quart: t => t ** 4, Sine: t => 1 - Math.cos(t * Math.PI / 2) };
function apply(name, arg, t) {
  const m = /^ease(InOut|In|Out)(\w+)$/.exec(name);
  if (!m) return t;
  const f = m[2] === 'Back' ? x => { const s = 1.70158 * (arg === undefined ? 1 : arg); return x * x * ((s + 1) * x - s); } : P[m[2]];
  return m[1] === 'In' ? f(t) : m[1] === 'Out' ? out(t, f) : io(t, f);
}
exports.keyed = function (ks, t, a) {
  ks = ks.slice().sort((p, q) => p.t - q.t);
  let i = -1;
  while (i + 1 < ks.length && ks[i + 1].t <= t + 1 / 60) i++;
  if (i < 0) return ks[0].v[a];
  const k = ks[i], b = ks[i + 1];
  if (Math.abs(k.t - t) < 1 / 60 || !b || k.i === 'step') return k.v[a];
  let u = (t - k.t) / (b.t - k.t);
  if (k.i === 'linear' && (b.i === 'linear' || b.i === 'step')) { if (b.e) u = apply(b.e, b.ea, u); return k.v[a] + (b.v[a] - k.v[a]) * u; }
  const p0 = i > 0 ? ks[i - 1].v[a] : k.v[a], p3 = ks[i + 2] ? ks[i + 2].v[a] : b.v[a], v0 = (b.v[a] - p0) / 2, v1 = (p3 - k.v[a]) / 2;
  return (2 * k.v[a] - 2 * b.v[a] + v0 + v1) * u ** 3 + (-3 * k.v[a] + 3 * b.v[a] - 2 * v0 - v1) * u * u + v0 * u + k.v[a];
};
