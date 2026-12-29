// Helpers for writing clips.
'use strict';
const SWAP = n => (/_r(\d?)$/.test(n) ? n.replace(/_r(\d?)$/, '_l$1') : /_l(\d?)$/.test(n) ? n.replace(/_l(\d?)$/, '_r$1') : n);
const SIDE = /^(arm|leg|tip)_/, clone = v => JSON.parse(JSON.stringify(v));
const flipTurn = (n, v) => (/^(arm|leg)_/.test(n) ? v.slice() : [v[0], -v[1], -v[2]]), flipPos = v => [-v[0], v[1], v[2]];
const flip = (n, v) => (!Array.isArray(v) ? v : n === 'sq' ? v.slice() : ['rp', 'pp', 'hp', 'ap'].includes(n) ? flipPos(v) : flipTurn(n, v));
/** The same clip seen in a mirror: left and right swapped. */
function mirror(d) {
  const o = clone(d);
  if (o.setup) o.setup = o.setup.replace('side_r', 'side_#').replace('side_l', 'side_r').replace('side_#', 'side_l');
  if (o.lie) o.lie = [-o.lie[0], o.lie[1]];
  if (o.poses) o.poses = d.poses.map(([t, p, f]) => [t, Object.fromEntries(Object.entries(p).map(([n, v]) => [SIDE.test(n) ? SWAP(n) : n, flip(n, v)])), f]);
  for (const k of ['keys', 'feet']) if (o[k]) o[k] = Object.fromEntries(Object.entries(d[k]).map(([n, ks]) => [SIDE.test(n) ? SWAP(n) : n, ks.map(q => [q[0], k === 'feet' ? q[1] : flip(n, q[1]), q[2]])]));
  for (const k of ['lag', 'spring']) if (o[k] && typeof o[k] === 'object') o[k] = Object.fromEntries(Object.entries(o[k]).map(([n, v]) => [SWAP(n), v]));
  return o;
}
/** A limb that slaps down at t and bounces: rest is where it lies, peak what the first bounce adds to it. */
function flop(t, rest, peak, o = {}) {
  const out = [[t, rest, 'hit']];
  let d = o.d || 3.4, k = 1;
  for (let i = 0; i < (o.n || 2); i++) {
    out.push([t + d * 0.46, rest.map((v, a) => v + peak[a] * k), 'out'], [t + d, rest, 'hit']);
    t += d; k *= o.k || 0.3; d *= o.dk || 0.66;
  }
  return out;
}
module.exports = { mirror, flop };
