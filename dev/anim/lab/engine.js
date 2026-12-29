// Overreacting Mobs motion engine: turns authored poses (dev/anim/clips/<rig>.js) into baked clips.
//
// A clip is written as poses in the authoring units of hits.js (degrees, px; see README.md here). The engine adds what a
// hand animator adds on top of the poses: smooth flow through the in-between keys (monotone cubic, so nothing stalls or
// overshoots by accident), parts that arrive one after the other (lag), loose parts that drag behind the body (spring),
// feet that stay planted while the body moves over them (leg IK with a little leg squash), and a body that rests exactly on
// the ground (contact). Everything is sampled SUB times per tick, then baked at RATE samples per tick.
'use strict';
const fs = require('fs'), path = require('path');
const LAB = __dirname, ANIM = path.join(LAB, '..'), ROOT = path.join(ANIM, '..', '..');
const RIGS = JSON.parse(fs.readFileSync(path.join(LAB, 'rigs.json'), 'utf8'));
const D = Math.PI / 180, SUB = 4, RATE = 4, PX = 16;
const FOLDER = { humanoid: 'humanoid', villager: 'villager', quadruped: 'quadruped', spider: 'spider', creeper: 'creeper', enderman: 'enderman', pet: 'pet', golem: 'golem' };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, u) => a + (b - a) * u;
const smooth = u => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };

// ---------- 3x4 matrices (row major) ----------
const I = () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
function mul(a, b) {
  const o = new Array(12);
  for (let r = 0; r < 3; r++) {
    const x = a[r * 4], y = a[r * 4 + 1], z = a[r * 4 + 2];
    o[r * 4] = x * b[0] + y * b[4] + z * b[8];
    o[r * 4 + 1] = x * b[1] + y * b[5] + z * b[9];
    o[r * 4 + 2] = x * b[2] + y * b[6] + z * b[10];
    o[r * 4 + 3] = x * b[3] + y * b[7] + z * b[11] + a[r * 4 + 3];
  }
  return o;
}
const app = (m, p) => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3], m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7], m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]];
// transposed 3x3 times a direction: the inverse turn (the root scale is a few percent, good enough for aiming a leg)
const unrot = (m, v) => [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]];
function local(pivot, pos, rot, scale) {
  const [x, y, z] = rot, cx = Math.cos(x * D), sx = Math.sin(x * D), cy = Math.cos(y * D), sy = Math.sin(y * D), cz = Math.cos(z * D), sz = Math.sin(z * D);
  const m = [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx, 0, sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx, 0, -sy, cy * sx, cy * cx, 0];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) m[r * 4 + c] *= scale[c];
  const t = app(m, [-pivot[0], -pivot[1], -pivot[2]]);
  m[3] = t[0] + pivot[0] + pos[0]; m[7] = t[1] + pivot[1] + pos[1]; m[11] = t[2] + pivot[2] + pos[2];
  return m;
}
const ZERO = [0, 0, 0], ONE = [1, 1, 1];
const Z3 = () => [0, 0, 0];

// ---------- rigs ----------
const TRACKS = new Set(['carrier', 'walk', 'face', 'cross', 'dust']);
function rigOf(name) {
  const r = RIGS[name];
  if (r.ready) return r;
  r.name = name;
  r.bones = {};
  for (const g of r.groups) { r.bones[g.name] = g; g.cubes = []; }
  for (const c of r.cubes) {
    r.bones[c.bone].cubes.push(c);
    const i = c.inflate;
    const [a, b] = [c.from.map(v => v - i), c.to.map(v => v + i)];
    c.a = a; c.b = b;
    c.corners = [0, 1, 2, 3, 4, 5, 6, 7].map(k => [k & 1 ? b[0] : a[0], k & 2 ? b[1] : a[1], k & 4 ? b[2] : a[2]]);
    c.hidden = /^head_/.test(c.name); // the expression heads
    // what rests on the ground: not the see-through hat layer, and the coat only down to the hips (its hem is see-through
    // on some mobs and hangs to the knees on others; on a sitting mob it goes into the ground instead of holding it up)
    c.touch = c.name === 'hat' ? [] : c.name === 'robe' ? c.corners.map(q => [q[0], Math.max(q[1], r.bones.pelvis.pivot[1]), q[2]]) : c.corners;
  }
  r.order = r.groups.map(g => g.name).filter(n => !TRACKS.has(n));
  const s = name === 'spider';
  r.legs = r.order.filter(n => /^leg_/.test(n));
  r.limbs = r.order.filter(n => /^(arm_|arms$|leg_|tail$)/.test(n) && r.bones[n].cubes.length);
  r.trunk = new Set(r.order.filter(n => !/^(arm_|arms$|leg_|tail$)/.test(n) && (s || n !== 'head')));
  r.legInfo = {};
  for (const l of r.legs) {
    const c = r.bones[l].cubes[0], p = r.bones[l].pivot;
    // along: the leg's own axis; the foot is the middle of the far end
    r.legInfo[l] = s ? { axis: 0, sign: Math.sign((c.a[0] + c.b[0]) / 2 - p[0]) } : { axis: 1, sign: -1 };
    const L = r.legInfo[l], end = L.sign > 0 ? c.b[L.axis] : c.a[L.axis];
    L.foot = c.a.map((v, i) => (i === L.axis ? end : (v + c.b[i]) / 2));
    L.len = Math.abs(end - p[L.axis]);
    // how high the sole's lowest corner is when the mob just stands (spiders hover or dig in a little)
    const m = local(p, ZERO, r.bones[l].rest || ZERO, ONE);
    L.low = Math.min(...c.corners.map(q => app(m, q)[1]));
    L.reach = Math.hypot(...L.foot.map((v, i) => v - p[i]));
  }
  r.ready = true;
  return r;
}
// authoring units -> Blockbench turns (the same table as hits.js conv)
const ARM_REST = { humanoid: [120, 5.73, 0], pet: ZERO };
function conv(rig, bone, v) {
  if (/^leg_r\d$/.test(bone)) return [v[2], v[1], v[0]];
  if (/^leg_l\d$/.test(bone)) return [v[2], -v[1], -v[0]];
  if (bone === 'tail') return [-v[0], -v[1], v[2]];
  const R = ARM_REST[rig] || ZERO;
  if (bone === 'arm_r') return [v[0] - R[0], v[1] - R[1], v[2]];
  if (bone === 'arm_l') return [v[0] - R[0], -(v[1] - R[1]), -v[2]];
  if (bone === 'leg_r' || bone === 'leg_fr' || bone === 'leg_hr') return [v[0], -v[1], v[2]];
  if (bone === 'leg_l' || bone === 'leg_fl' || bone === 'leg_hl') return [v[0], v[1], -v[2]];
  return v;
}

/**
 * A body that rolls onto its flank would come to lie a whole block beside the mob's spot, away from its shadow, its flames
 * and the poof. The spot moves the other way instead: hardly at first (the feet still stand), at the end so far that the
 * trunk and the legs lie on both sides of it.
 */
function centre(rig, P) {
  for (const b of ['tip_r', 'tip_l']) {
    const g = rig.bones[b], z = g && P[b] && P[b].rot ? P[b].rot[2] : 0;
    if (!z) continue;
    const trunk = rig.bones.body.cubes;
    const mid = trunk.reduce((v, c) => v + (c.a[1] + c.b[1]) / 2, 0) / trunk.length + (P.pelvis && P.pelvis.pos ? P.pelvis.pos[1] : 0);
    const lies = app(local([g.pivot[0], 0, 0], ZERO, [0, 0, 90 * Math.sign(z)], ONE), [0, mid, 0])[0];
    const d = -0.75 * lies * (1 - Math.cos(z * D)), y = (P.root.rot ? P.root.rot[1] : 0) * D;
    P.root.pos[0] += d * Math.cos(y); P.root.pos[2] -= d * Math.sin(y);
  }
}
/** World matrices of every bone for a pose {bone: {rot, pos, scale}} (Blockbench units), rig space. */
function fk(rig, pose, base) {
  const M = { carrier: base || I() };
  for (const n of rig.order) {
    const g = rig.bones[n], p = pose[n], rest = g.rest || ZERO;
    const rot = p && p.rot ? [rest[0] + p.rot[0], rest[1] + p.rot[1], rest[2] + p.rot[2]] : rest;
    M[n] = mul(M[g.parent] || M.carrier, local(g.pivot, p && p.pos || ZERO, rot, p && p.scale || ONE));
  }
  return M;
}
function lowest(rig, M, skip) {
  let y = Infinity, who = null;
  for (const c of rig.cubes) {
    if (c.hidden || skip && skip(c.bone)) continue;
    const m = M[c.bone];
    for (const q of c.touch) { const v = m[4] * q[0] + m[5] * q[1] + m[6] * q[2] + m[7]; if (v < y) { y = v; who = c.bone; } }
  }
  return { y, who };
}

// ---------- curves ----------
// key: [t, value (number or [x, y, z]), flag]. Flags describe the segment arriving at the key:
//   (none) flows through; 'L' straight line; 'out' snaps away at once and settles; 'in' gathers speed into the key;
//   'hit' = 'in', and the key keeps its exact tick (contacts are never lagged); 'sync' flows but is never lagged;
//   'back' passes the key a little and comes back to it.
function curve(keys, dim) {
  const src = [];
  keys.slice().sort((a, b) => a[0] - b[0]).forEach((k, i, all) => {
    if (k[2] === 'back' && i) { const p = all[i - 1], v = [].concat(k[1]), q = [].concat(p[1]); src.push([p[0] + (k[0] - p[0]) * 0.62, v.map((x, a) => x + (x - q[a]) * 0.07)]); src.push([k[0], k[1]]); } else src.push(k);
  });
  const ks = src.map(k => ({ t: k[0], v: typeof k[1] === 'number' ? new Array(dim).fill(k[1]) : k[1], f: k[2] || '' }));
  const n = ks.length;
  for (let i = 1; i < n; i++) if (ks[i].t - ks[i - 1].t < 1e-4) throw new Error('two keys at tick ' + ks[i].t.toFixed(2));
  const slope = [];
  for (let i = 0; i + 1 < n; i++) slope.push(ks[i].v.map((v, a) => (ks[i + 1].v[a] - v) / (ks[i + 1].t - ks[i].t)));
  for (let i = 0; i < n; i++) {
    const m = new Array(dim).fill(0);
    if (i > 0 && i < n - 1) for (let a = 0; a < dim; a++) {
      const p = slope[i - 1][a], q = slope[i][a];
      if (p * q > 0) { const h0 = ks[i].t - ks[i - 1].t, h1 = ks[i + 1].t - ks[i].t, w1 = 2 * h1 + h0, w2 = h1 + 2 * h0; m[a] = (w1 + w2) / (w1 / p + w2 / q); }
    }
    ks[i].in = m.slice(); ks[i].out = m.slice();
  }
  for (let i = 1; i < n; i++) {
    const f = ks[i].f, s = slope[i - 1];
    if (f === 'L') { ks[i - 1].out = s.slice(); ks[i].in = s.slice(); }
    // a snap away: only where the value was at rest or turning; a move already under way keeps flowing
    if (f === 'out') ks[i - 1].out = s.map((v, a) => (i > 1 && slope[i - 2][a] * v > 0 && ks[i - 1].f !== 'hit' ? ks[i - 1].out[a] : 3 * v));
    if (f === 'in' || f === 'hit') ks[i].in = s.map(v => 2.4 * v);
  }
  return t => {
    if (!n) return null;
    if (t <= ks[0].t) return ks[0].v.slice();
    if (t >= ks[n - 1].t) return ks[n - 1].v.slice();
    let i = 0;
    while (ks[i + 1].t < t) i++;
    const a = ks[i], b = ks[i + 1], h = b.t - a.t, u = (t - a.t) / h, u2 = u * u, u3 = u2 * u;
    return a.v.map((v, k) => (2 * u3 - 3 * u2 + 1) * v + (u3 - 2 * u2 + u) * h * a.out[k] + (-2 * u3 + 3 * u2) * b.v[k] + (u3 - u2) * h * b.in[k]);
  };
}

// ---------- what the real mob does (vanilla knockback, recorded: see hits.js) ----------
const REC_FRONT = { z: [0, 0.3153, 0.4829, 0.6308, 0.7607, 0.8743, 0.9732, 1.0586, 1.1316, 1.1935, 1.2452, 1.2394, 1.1833, 1.0998, 1.0013, 0.8946, 0.7834, 0.6698, 0.5549, 0.4393, 0.3232, 0.2069, 0.0906, -0.0259, -0.1424],
  y: [0, 0.3608, 0.6360, 0.8273, 0.9363, 0.9648, 0.9143, 0.7864, 0.5827, 0.3046] };
const REC_STILL = { z: [0, 0.4, 0.618, 0.817, 0.998, 1.163, 1.312, 1.449, 1.573, 1.686, 1.788, 1.882, 1.933, 1.961, 1.976, 1.984, 1.989], y: REC_FRONT.y };
const WALK = 0.1165;
function simSprint() {
  const z = [0], y = [0];
  let vy = 0.4, h = 0, v = 0.675, m = 0, air = true, py = 0;
  for (let k = 1; k <= 40; k++) {
    if (air) { py += vy; vy = (vy - 0.08) * 0.98; m = k === 1 ? 0.9 * v : k === 2 ? 0.48 * v : 0.91 * m - 0.0045; if (py <= 0) { py = 0; air = false; } }
    else m = Math.max(-WALK, m * 0.546 - 0.053);
    h += m; z.push(h); y.push(py);
  }
  return { z, y };
}
function carrierTrack(rec, knock, after) {
  return f => {
    if (f < 0) return { l: [0, 0, -WALK * f], up: 0 };
    const n = rec.z.length - 1, d = f <= n ? rec.z[f] : rec.z[n] + (after === 'walk' ? -WALK * (f - n) : 0);
    return { l: [knock[0] * d, 0, knock[2] * d], up: f < rec.y.length ? rec.y[f] : 0 };
  };
}
function dead(rec, land) {
  const z = rec.z.slice(0, land + 1);
  let v = z[land] - z[land - 1];
  for (let f = land + 1; f <= 60; f++) { v *= 0.546; z.push(z[f - 1] + v); }
  return { z, y: rec.y };
}
const SETUPS = {
  front: { yaw: 0, track: carrierTrack(REC_FRONT, [0, 0, 1], 'walk') },
  launch: { yaw: 0, track: carrierTrack(simSprint(), [0, 0, 1], 'walk') },
  back: { yaw: 180, track: carrierTrack(REC_STILL, [0, 0, -1], 'stop') },
  side_r: { yaw: 90, track: carrierTrack(REC_STILL, [-1, 0, 0], 'stop') },
  side_l: { yaw: -90, track: carrierTrack(REC_STILL, [1, 0, 0], 'stop') },
  front_dead: { yaw: 0, track: carrierTrack(dead(REC_FRONT, 10), [0, 0, 1], 'stop') },
  launch_dead: { yaw: 0, track: carrierTrack(dead(simSprint(), simSprint().y.findIndex((h, i) => i > 0 && h === 0)), [0, 0, 1], 'stop') },
  still: { yaw: 0, track: f => ({ l: [0, 0, f < 0 ? -WALK * f : 0], up: 0 }) },
};
const PRE = 6, POST = 6;
/** Carrier position (blocks, world), and vanilla's walk state, at any tick time. */
function carrier(setup, len) {
  const S = SETUPS[setup], yaw = S.yaw * D, T = [], w = { pos: 0, spd: 0 };
  let prev = null;
  for (let f = -PRE; f <= len + POST + 1; f++) {
    const c = S.track(f), [lx, , lz] = c.l;
    const p = [lx * Math.cos(yaw) + lz * Math.sin(yaw), c.up, -lx * Math.sin(yaw) + lz * Math.cos(yaw)];
    const dist = prev ? Math.hypot(p[0] - prev[0], p[2] - prev[2]) : WALK;
    w.spd += (Math.min(dist * 4, 1) - w.spd) * 0.4; w.pos += w.spd;
    T.push({ p, pos: w.pos, spd: w.spd });
    prev = p;
  }
  return t => {
    const k = clamp(Math.floor(t + PRE), 0, T.length - 2), u = clamp(t + PRE - k, 0, 1), a = T[k], b = T[k + 1];
    return { yaw: S.yaw, p: [0, 1, 2].map(j => lerp(a.p[j], b.p[j], u)), walk: { pos: lerp(a.pos, b.pos, u), spd: lerp(a.spd, b.spd, u) } };
  };
}
/** Vanilla's walk on top of a pose (preview and ground checks): turns in Blockbench radians added to the bones. */
function vanillaWalk(rigName, w, weight, calm, age) {
  const o = {}, add = (b, x, y, z) => { o[b] = [x / D, y / D, z / D]; }, leg = Math.cos(w.pos * 0.6662) * 1.4 * w.spd * weight * (rigName === 'villager' ? 0.5 : 1);
  if (rigName === 'spider') {
    const p = w.pos * 0.6662, sp = w.spd * weight;
    [['r4', 0], ['r3', Math.PI], ['r2', Math.PI / 2], ['r1', Math.PI * 1.5]].forEach(([n, ph]) => {
      const swing = -Math.cos(p * 2 + ph) * 0.4 * sp, step = Math.abs(Math.sin(p + ph) * 0.4) * sp;
      add('leg_' + n, 0, -swing, step); add('leg_l' + n.slice(1), 0, swing, -step);
    });
  } else if (rigName === 'quadruped' || rigName === 'creeper' || rigName === 'pet') {
    add('leg_hr', -leg, 0, 0); add('leg_fl', -leg, 0, 0); add('leg_hl', leg, 0, 0); add('leg_fr', leg, 0, 0);
  } else if (rigName === 'enderman') {
    const l = clamp(leg * 0.5, -0.4, 0.4), a = clamp(-leg * 0.5, -0.4, 0.4);
    add('leg_r', -l, 0, 0); add('leg_l', l, 0, 0);
    if (!calm) { add('arm_r', -a, 0, 0); add('arm_l', a, 0, 0); }
  } else {
    add('leg_r', -leg, 0, 0); add('leg_l', leg, 0, 0);
    if (rigName === 'golem' && !calm) { add('arm_r', leg * 0.6, 0, 0); add('arm_l', -leg * 0.6, 0, 0); }
    if (rigName === 'humanoid' && !calm) {
      const bz = Math.cos(age * 0.09) * 0.05 + 0.05, bx = Math.sin(age * 0.067) * 0.05;
      add('arm_r', -bx, 0, bz); add('arm_l', bx, 0, -bz);
    }
  }
  return o;
}

// ---------- compiling a clip ----------
// what a pose may name: a bone's turn, or one of these shorthands
const SHORT = { rp: ['root', 'pos'], pp: ['pelvis', 'pos'], hp: ['head', 'pos'], ap: ['arms', 'pos'], sq: ['root', 'scale'] };
const LAG = { torso: 0.5, head: 1.3, arm_r: 0.9, arm_l: 1.6, arms: 0.9, leg_l: 0.6, leg_fl: 0.6, leg_hr: 0.4, leg_hl: 0.9, abdomen: 0.7, tail: 1.2,
  leg_r2: 0.4, leg_r3: 0.8, leg_r4: 1.2, leg_l1: 0.6, leg_l2: 1, leg_l3: 0.3, leg_l4: 0.9 };
// [gain, period in ticks, damping]: how hard the part is dragged by the body's turns, how fast it swings, how soon it stops
const SPRING = { head: [0.28, 7, 0.38], arm_r: [0.45, 9, 0.32], arm_l: [0.45, 9.8, 0.32], arms: [0.35, 8, 0.4], tail: [0.8, 8, 0.28], abdomen: [0.3, 8, 0.4] };
const unflag = f => f === 'hit' || f === 'L' || f === 'sync';

function gather(def, rig) {
  const T = {}, put = (b, ch, k) => { ((T[b] = T[b] || {})[ch] = T[b][ch] || []).push(k); };
  const lag = def.lag === 0 ? {} : Object.assign({}, LAG, def.lag || {});
  const one = (name, t, v, f) => {
    if (name === 'sq') { put('root', 'scale', [t, Array.isArray(v) ? v : [1 / Math.sqrt(v), v, 1 / Math.sqrt(v)], f]); return; }
    if (SHORT[name]) { put(SHORT[name][0], SHORT[name][1], [t, v, f]); return; }
    // leg_r1_len: a leg's own length (1 = whole), for the frames its foot isn't planted
    const ln = /^(leg_\w+)_len$/.exec(name);
    if (ln && rig.bones[ln[1]]) { put(ln[1], 'scale', [t, rig.name === 'spider' ? [v, 1, 1] : [1, v, 1], f]); return; }
    if (!rig.bones[name]) throw new Error('no bone ' + name + ' in ' + rig.name);
    const L = lag[name] || 0;
    put(name, 'rot', [t > 1 && !unflag(f) ? Math.min(t + L, def.len) : t, v, f]);
  };
  for (const [t, pose, f] of def.poses || []) for (const [n, v] of Object.entries(pose)) one(n, t, v, f);
  for (const [n, keys] of Object.entries(def.keys || {})) {
    // a track in `keys` replaces what the poses say about it from its first tick on
    const [b, ch] = SHORT[n] || [n, 'rot'];
    if (T[b] && T[b][ch]) T[b][ch] = T[b][ch].filter(k => k[0] < keys[0][0] - 1e-6);
    keys.forEach(k => one(n, k[0], k[1], k[2]));
  }
  return T;
}

function compile(rigName, name, def) {
  const rig = rigOf(rigName), death = /^death_/.test(name), land = def.land === undefined ? 10 : def.land, len = def.len;
  const T = gather(def, rig), curves = {};
  for (const b in T) for (const ch in T[b]) {
    try { (curves[b] = curves[b] || {})[ch] = curve(T[b][ch], 3); } catch (e) { throw new Error(`${rigName} ${name} ${b}.${ch}: ${e.message}`); }
  }
  const n = Math.round(len * SUB) + 1, at = i => i / SUB, S = [];
  const track = (keys, d) => { if (!keys) return () => d; const c = curve(keys, 1); return t => c(t)[0]; };
  const hop = track(def.hop, 0), carry = track(def.carry, 0);
  const walkKeys = def.walk || (death ? [[0, 0]] : land > 0 ? [[0, 0], [land + 1, 0], [land + 5, 1]] : [[0, 0], [len - 6, 0], [len - 1, 1]]);
  const walk = track(walkKeys, 1);
  // how firmly the feet are planted (leg IK) and how firmly the body lies on the ground (contact)
  const ik = track(def.ik || (death ? [[0, 1], [1, 1], [2.6, 0]] : land > 0 ? [[0, 1], [1, 1], [2.6, 0], [land - 1.6, 0], [land, 1]] : [[0, 1]]), 1);
  const cw = track(def.contact || (death ? (land > 0 ? [[0, 0], [land - 5, 0], [land, 1, 'hit']] : [[0, 1]]) : [[0, 0]]), 0);
  const feet = {};
  for (const l of rig.legs) feet[l] = def.feet && def.feet[l] ? curve(def.feet[l], 3) : autoFeet(rig, l, curves[l] && curves[l].rot, death ? 1.5 : land);
  // one foot at a time: whatever all of them would lift together stays on the ground
  const lifts = Object.values(feet).filter(f => f && f.auto);
  const footAt = (l, t) => { const f = feet[l]; if (!f) return ZERO; const v = f(t); if (f.auto && lifts.length === rig.legs.length) v[2] = Math.max(0, v[2] - Math.min(...lifts.map(g => g(t)[2]))); return v; };
  const legScale = [0.64, 1.06];
  const clampHits = [], pushed = [];

  // 1. the keyed poses, in authoring units
  for (let i = 0; i < n; i++) {
    const s = {};
    for (const b in curves) { s[b] = {}; for (const ch in curves[b]) s[b][ch] = curves[b][ch](at(i)); }
    S.push(s);
  }
  // 2. loose parts: a damped swing driven by the body's own turns
  const spring = def.spring === false ? {} : Object.assign({}, SPRING, def.spring || {});
  const s0 = def.springFrom === undefined ? 1 : def.springFrom, s1 = def.springTo === undefined ? (death ? (land > 0 ? land : def.down > 0 ? def.down : len) : len) : def.springTo;
  const body = (i, a) => { const s = S[clamp(i, 0, n - 1)]; let v = 0; for (const b of ['root', 'pelvis', 'torso', 'tip_r', 'tip_l']) if (s[b] && s[b].rot && !(b === 'torso' && !rig.bones.torso)) v += s[b].rot[a]; return v; };
  for (const b in spring) {
    if (!spring[b] || !rig.bones[b] || !curves[b]) continue;
    const [gain, period, damp] = spring[b], om = 2 * Math.PI / period, dt = 1 / SUB;
    // turn signs: what a turn of the body to +a does to this part when the part stays behind
    const sg = b === 'arm_l' ? [-1, 1, 1] : b === 'arm_r' ? [-1, -1, -1] : b === 'tail' ? [1, 1, -1] : [-1, -1, -1];
    const off = [0, 1, 2].map(a => {
      let x = 0, v = 0; const o = [];
      for (let i = 0; i < n; i++) {
        const t = at(i), on = t > s0 && t <= s1;
        const acc = on ? (body(i + 1, a) - 2 * body(i, a) + body(i - 1, a)) / (dt * dt) : 0;
        for (let q = 0; q < 4; q++) { const h = dt / 4; v += (-om * om * x - 2 * damp * om * v + sg[a] * gain * clamp(acc, -40, 40)) * h; x += v * h; }
        const env = smooth((t - s0) / 1.5) * smooth((s1 - t) / Math.min(5, (s1 - s0) / 3));
        o.push(clamp(x, -28, 28) * env);
      }
      return o;
    });
    for (let i = 0; i < n; i++) { const r = S[i][b].rot; for (let a = 0; a < 3; a++) r[a] += off[a][i]; }
  }
  // 3. to Blockbench turns, then the feet and the ground
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = at(i), P = {};
    for (const b in S[i]) { P[b] = {}; for (const ch in S[i][b]) P[b][ch] = ch === 'rot' ? conv(rigName, b, S[i][b].rot) : S[i][b][ch]; }
    P.root = P.root || {}; P.root.pos = (P.root.pos || Z3()).slice();
    if (death) centre(rig, P);
    const wk = ik(t), wc = cw(t);
    if (wc > 1e-4) {
      // the body (and the legs while they carry it) rests on the ground, `hop` px above it
      const M = fk(rig, P), k = carry(t), body = lowest(rig, M, b => !rig.trunk.has(b)).y, y = k > 0 ? lerp(body, Math.min(body, lowest(rig, M, b => !rig.trunk.has(b) && !rig.legInfo[b]).y), k) : body;
      P.root.pos[1] += (hop(t) - y) * wc;
    }
    if (rig.legs.length && (wk > 1e-4 || !death && (t <= 1 || t >= land))) solveLegs(rig, P, t, wk, footAt, legScale, clampHits, !death && (land < 0 || t <= 1 || t >= land) ? 1 : wk);
    if (wc > 1e-4) limbsUp(rig, P, wc, wk > 0.5 || carry(t) > 0.5, pushed, t);
    out.push(P);
  }
  const events = {};
  for (const k of ['face', 'cross', 'dust']) if (def[k]) events[k] = def[k];
  return { rig: rigName, name, def, len, land, death, n, frames: out, walk, events, clampHits, pushed, ik, cw, hop,
    pose: t => { const x = clamp(t * SUB, 0, n - 1), i = Math.min(Math.floor(x), n - 2), u = x - i; return mix(out[i], out[i + 1], u); },
    face: t => { let v = 0; for (const [a, f] of def.face || []) if (t >= a - 1e-6) v = f; return v; },
    cross: t => { let v = def.cross ? 0 : 1; for (const [a, f] of def.cross || []) if (t >= a - 1e-6) v = f; return v; } };
}
function mix(a, b, u) {
  if (u < 1e-6) return a;
  // a frame leaves out what is at rest (a leg's length while it is not solved)
  const o = {}, rest = ch => ch === 'scale' ? 1 : 0;
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[k] || {}, y = b[k] || {};
    o[k] = {};
    for (const ch of new Set([...Object.keys(x), ...Object.keys(y)])) o[k][ch] = [0, 1, 2].map(i => lerp(x[ch] ? x[ch][i] : rest(ch), y[ch] ? y[ch][i] : rest(ch), u));
  }
  return o;
}
/** Where a leg's keyed turn puts its foot when the body stands straight; the foot lifts by itself while the spot moves (a step, not a slide). */
function autoFeet(rig, l, rot, from) {
  if (!rot) return null;
  const len = rig.legInfo[l].len, spider = rig.name === 'spider';
  const at = spider ? t => { const v = rot(t); return [len * 0.7 * (Math.cos(v[1] * D) - 1), len * 0.7 * Math.sin(v[1] * D), Math.max(0, len * Math.sin(v[0] * D))]; }
    : t => { const v = rot(t); return [len * Math.sin(v[2] * D), len * Math.sin(v[0] * D), 0]; };
  const f = t => { const p = at(t), q = at(t + 0.5), o = at(t - 0.5), sp = Math.hypot(q[0] - o[0], q[1] - o[1]); return [p[0], p[1], p[2] + Math.min(2.2, sp * 0.9) * smooth((t - from) / 1.5)]; };
  f.auto = true;
  return f;
}
const rot3 = (ax, a) => { const c = Math.cos(a), s = Math.sin(a), k = 1 - c, [x, y, z] = ax; return [c + x * x * k, x * y * k - z * s, x * z * k + y * s, 0, y * x * k + z * s, c + y * y * k, y * z * k - x * s, 0, z * x * k - y * s, z * y * k + x * s, c + z * z * k, 0]; };
const near = (v, ref) => v + 360 * Math.round((ref - v) / 360);
/** Arms, legs, tails and heads never go through the ground: a limb tilts up about its joint until its far end touches, a head is lifted. */
function limbsUp(rig, P, w, legsBusy, pushed, t) {
  const M = fk(rig, P);
  for (const n of rig.limbs) {
    if (legsBusy && rig.legInfo[n]) continue;
    const g = rig.bones[n], par = M[g.parent], m = M[n], L = rig.legInfo[n], far = [];
    for (const c of g.cubes) {
      const ax = n === 'tail' || L && L.axis === 1 || !L ? 1 : 0, end = ax === 1 ? c.a[1] : L.sign > 0 ? c.b[0] : c.a[0];
      for (const q of c.corners) if (Math.abs(q[ax] - end) < 1e-6) far.push(app(m, q));
    }
    const low = Math.min(...far.map(q => q[1]));
    if (low >= -1e-3) continue;
    const j = app(m, g.pivot), mid = [0, 1, 2].map(a => far.reduce((v, q) => v + q[a], 0) / far.length - j[a]);
    let ax = [-mid[2], 0, mid[0]]; const l = Math.hypot(...ax);
    if (l < 0.3) ax = [m[0], 0, m[8]]; else ax = ax.map(v => v / l);
    const lowAt = a => { const R = rot3(ax, a); return Math.min(...far.map(q => app(R, [q[0] - j[0], q[1] - j[1], q[2] - j[2]])[1])) + j[1]; };
    let hi = 0;
    while (hi < 1.9 && lowAt(hi) < 0) hi += 0.05;
    let lo = Math.max(0, hi - 0.05);
    for (let k = 0; k < 14; k++) { const x = (lo + hi) / 2; if (lowAt(x) < 0) lo = x; else hi = x; }
    const R = mul(rot3(ax, hi * w), [m[0], m[1], m[2], 0, m[4], m[5], m[6], 0, m[8], m[9], m[10], 0]), Q = r => [0, 1, 2].map(k => par[k] * R[r] + par[k + 4] * R[r + 4] + par[k + 8] * R[r + 8]);
    const cx = Q(0), cy = Q(1), cz = Q(2), nl = Math.hypot(...cx), rest = g.rest || ZERO, old = (P[n] && P[n].rot || ZERO).map((v, a) => v + rest[a]);
    let y = Math.asin(clamp(-cx[2] / nl, -1, 1)) / D, x = Math.atan2(cy[2] / Math.hypot(...cy), cz[2] / Math.hypot(...cz)) / D, z = Math.atan2(cx[1], cx[0]) / D;
    const alt = [near(x + 180, old[0]), near(180 - y, old[1]), near(z + 180, old[2])], one = [near(x, old[0]), near(y, old[1]), near(z, old[2])];
    const d = v => Math.abs(v[0] - old[0]) + Math.abs(v[1] - old[1]) + Math.abs(v[2] - old[2]), r = d(one) <= d(alt) ? one : alt;
    P[n] = Object.assign({}, P[n], { rot: r.map((v, a) => v - rest[a]) });
    if (hi * w > 0.02) pushed.push([+t.toFixed(2), n, Math.round(hi * w / D)]);
  }
  if (!rig.trunk.has('head') && rig.bones.head) {
    let low = Infinity;
    for (const c of rig.bones.head.cubes) if (!c.hidden) for (const q of c.touch) low = Math.min(low, app(M.head, q)[1]);
    if (low < 0) {
      const d = unrot(M[rig.bones.head.parent], [0, -low * w, 0]), p = P.head && P.head.pos || ZERO;
      P.head = Object.assign({}, P.head, { pos: p.map((v, a) => v + d[a]) });
      if (low < -4.5) pushed.push([+t.toFixed(2), 'head', +low.toFixed(1)]);
    }
  }
}
/** Aims each planted leg at its spot on the ground and squashes it a little so the sole touches exactly. */
function solveLegs(rig, P, t, wAll, feet, lim, clampHits, wsAll) {
  const M = fk(rig, P), spider = rig.name === 'spider';
  for (const l of rig.legs) {
    const g = rig.bones[l], L = rig.legInfo[l], par = M[g.parent], hip = app(par, g.pivot), off = feet(l, t);
    // a spider leg raised high just follows its keyed turn
    const free = spider ? 1 - smooth((off[2] - 2.5) / 6) : 1, w = wAll * free, wScale = wsAll * free;
    const key = P[l] && P[l].rot || ZERO, rest = g.rest || ZERO;
    // where the sole goes: its neutral spot plus the keyed step, `lift` px up
    const mr = L.sign > 0 ? 1 : -1;
    const neutral = spider ? app(local(g.pivot, ZERO, rest, ONE), L.foot) : L.foot;
    const side = Math.sign(g.pivot[0]) || 1;
    const goal = [neutral[0] + side * off[0], neutral[1] + off[2], neutral[2] - off[1]];
    let rot = key.slice(), sc = 1;
    const fit = (aim) => {
      const v = [aim[0] - hip[0], aim[1] - hip[1], aim[2] - hip[2]], d = unrot(par, v), r = Math.hypot(...d) || 1;
      if (spider) {
        // the leg points along its own x: swing about y, then lift about z (Z-Y-X order, twist kept 0)
        // solve R = Rz(c) Ry(b) with R*(sign,0,0) = d/r
        const e = [d[0] / r * L.sign, d[1] / r * L.sign, d[2] / r * L.sign], b = -Math.asin(clamp(e[2], -1, 1)), c = Math.atan2(e[1], e[0]);
        return { r, rot: [0, b / D - rest[1], c / D - rest[2]] };
      }
      return { r, rot: [Math.asin(clamp(-d[2] / r, -1, 1)) / D, key[1], Math.atan2(d[0], -d[1]) / D] };
    };
    if (w > 1e-4) {
      // (a sole that isn't straight under its joint: the rest pose counts as no turn at all)
      const f = fit(goal), z = spider ? ZERO : [Math.asin(clamp((g.pivot[2] - neutral[2]) / L.reach, -1, 1)) / D, 0, Math.atan2(neutral[0] - g.pivot[0], g.pivot[1] - neutral[1]) / D];
      rot = rot.map((v, a) => lerp(v, a === 1 && !spider ? f.rot[1] : f.rot[a] - z[a], w));
    }
    // leg length: the sole's lowest corner touches `lift`
    if (wScale > 1e-4) {
      let s = 1, steep = 0;
      for (let q = 0; q < 6; q++) {
        const sv = spider ? [s, 1, 1] : [1, s, 1];
        const m = mul(par, local(g.pivot, P[l] && P[l].pos || ZERO, rot.map((v, a) => v + rest[a]), sv));
        let low = Infinity;
        for (const c of g.cubes) for (const p of c.touch) low = Math.min(low, m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7]);
        const drop = hip[1] - low;
        if (!q) steep = drop;
        if (drop < 0.5) break;
        const want = hip[1] - L.low - off[2];
        const ns = clamp(s * want / drop, lim[0], lim[1]);
        if (Math.abs(ns - s) < 1e-4) { s = ns; break; }
        s = ns;
      }
      // half raised, or nearly flat with the body low, a spider's leg can't set its height by its length: it is as long as the way there
      if (spider) s = lerp(clamp(fit(goal).r / Math.hypot(...neutral.map((v, a) => v - g.pivot[a])), lim[0], lim[1]), s, smooth((free - 0.7) / 0.3) * smooth((steep - 1.5) / 2));
      if (s <= lim[0] + 1e-3 || s >= lim[1] - 1e-3) clampHits.push([+t.toFixed(2), l, +s.toFixed(3)]);
      sc = lerp(1, s, wScale);
    }
    P[l] = P[l] || {};
    P[l].rot = rot;
    const own = P[l].scale ? P[l].scale[spider ? 0 : 1] : 1;
    if (own !== 1) sc = lerp(own, sc, Math.max(w, wScale));
    P[l].scale = spider ? [sc, 1, 1] : [1, sc, 1];
  }
}

// ---------- reading clip files ----------
/** The mod's player (Clip.java) for baked clip files, and for the keyed files of 0.10 and older. */
function reader(json) {
  const step = (l, t, d) => { let v = d; for (const [a, f] of l || []) if (t >= a - 1e-6) v = f; return v; };
  let sample, walk, events;
  if (json.rate) {
    const tan = (a, b) => (a * b > 0 ? 2 * a * b / (a + b) : 0);
    const at = (v, n, k, x) => {
      const last = v.length / n - 1;
      if (!(x > 0) || !last) return v[k];
      if (x >= last) return v[last * n + k];
      const i = Math.floor(x), u = x - i, u2 = u * u, u3 = u2 * u, g = j => v[clamp(j, 0, last) * n + k], p = g(i), q = g(i + 1);
      return (2 * u3 - 3 * u2 + 1) * p + (u3 - 2 * u2 + u) * tan(p - g(i - 1), q - p) + (3 * u2 - 2 * u3) * q + (u3 - u2) * tan(q - p, g(i + 2) - q);
    };
    sample = (b, ch, t) => { const v = json.bones[b] && json.bones[b][ch]; return v ? [0, 1, 2].map(k => at(v, 3, k, t * json.rate)) : null; };
    walk = t => clamp(at(json.walk, 1, 0, t * json.rate), 0, 1);
    events = json.events;
  } else {
    const ease = require('./oldease.js');
    sample = (b, ch, t) => { const a = json.bones[b] && json.bones[b][ch]; return a ? [0, 1, 2].map(k => ease.keyed(a, t, k)) : null; };
    walk = t => { const v = sample('walk', 'scale', t); return v ? Math.max(0, v[0]) : 1; };
    events = {};
    for (const k of ['face', 'cross', 'dust']) if (json.bones[k]) events[k] = json.bones[k].pos.map(q => [q.t, q.v[0]]);
  }
  return { name: json.name, len: json.length, land: json.land, death: /^death_/.test(json.name), sample, json, walk, events,
    step: (k, t) => step(events[k], t, 0),
    pose: t => { const P = {}; for (const b in json.bones) { if (TRACKS.has(b)) continue; P[b] = {}; for (const ch of ['rot', 'pos', 'scale']) { const v = sample(b, ch, t); if (v) P[b][ch] = v; } } return P; },
    face: t => step(events.face, t, 0), cross: t => step(events.cross, t, events.cross ? 0 : 1) };
}

/** The whole picture at tick t: pose + vanilla's walk + where the mob is. */
function scene(rigName, c, setup, drawRig) {
  const rig = rigOf(drawRig || rigName), car = carrier(setup, c.len);
  return t => {
    const on = t >= 0 && t < c.len, k = car(t), P = on ? Object.assign({}, c.pose(t)) : {}, weight = on ? c.walk(t) : 1;
    const w = vanillaWalk(rigName, k.walk, weight, c.death && on, t + PRE);
    for (const b in w) { if (!rig.bones[b]) continue; const r = P[b] && P[b].rot || ZERO; P[b] = Object.assign({}, P[b], { rot: [r[0] + w[b][0], r[1] + w[b][1], r[2] + w[b][2]] }); }
    const y = k.yaw * D, base = [Math.cos(y), 0, Math.sin(y), k.p[0] * PX, 0, 1, 0, k.p[1] * PX, -Math.sin(y), 0, Math.cos(y), k.p[2] * PX];
    return { t, on, gone: c.death && t >= c.len, M: fk(rig, P, base), P, p: k.p, yaw: k.yaw, face: on ? c.face(t) : 0, cross: on ? c.cross(t) : 1 };
  };
}

function defs(rigName) {
  const f = path.join(ANIM, 'clips', rigName + '.js');
  delete require.cache[require.resolve(f)];
  return require(f);
}
module.exports = { D, SUB, RATE, PX, PRE, POST, ROOT, ANIM, FOLDER, rigOf, conv, fk, lowest, mul, app, local, curve, compile, reader, scene, carrier, defs, clamp, lerp, smooth, SETUPS, ARM_REST };
