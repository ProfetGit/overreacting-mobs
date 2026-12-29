// The motion checker: what the eye calls cheap, in numbers. Prints one line per problem.
'use strict';
const E = require('./engine.js');
const CENTRE = c => c.a.map((v, i) => (v + c.b[i]) / 2);

function check(rigName, name, c, setup) {
  const rig = E.rigOf(rigName), S = E.scene(rigName, c, setup), out = [], say = (k, t, s) => out.push({ k, t, s });
  const dt = 0.25, N = Math.round(c.len / dt), F = [];
  for (let i = 0; i <= N; i++) { const t = Math.min(i * dt, c.len - 1e-3), s = S(t); F.push({ t, s, M: E.fk(rig, s.P) }); }
  const land = c.land > 0 ? c.land : 0, def = c.def || {}, down = (c.json || def).down || land;
  const cubes = rig.cubes.filter(q => !q.hidden && !(q.bone === 'arms' && rig.bones.arm_r));
  // 1. ground: nothing under it, nothing floating over it once it has landed
  const groundFrom = c.death ? Math.max(land, 0) : land, bad = {};
  for (const f of F) {
    if (f.t > 1 && f.t < groundFrom || c.land < 0 && c.death && f.t < 0.5) continue;
    let low = 1e9, who;
    for (const q of cubes) for (const p of q.touch) { const y = E.app(f.M[q.bone], p)[1]; if (y < low) { low = y; who = q.bone; } if (y < -0.6) { const b = bad[q.bone] = bad[q.bone] || { d: 0, t: f.t }; if (-y > b.d) { b.d = -y; b.t = f.t; } } }
    const allow = 0.45 + (c.hop ? Math.max(0, c.hop(f.t)) : 0);
    if (low > allow) { const b = bad.float = bad.float || { d: 0, t: f.t }; if (low > b.d) { b.d = low; b.t = f.t; } }
  }
  for (const b in bad) say(b === 'float' ? 'float' : 'sink', bad[b].t, (b === 'float' ? 'body ' : b + ' ') + bad[b].d.toFixed(1) + ' px');
  // 2. feet sliding while they carry the body right after the landing
  if (!c.death) for (const l of rig.legs) {
    const L = rig.legInfo[l]; let sum = 0;
    for (let i = 1; i < F.length; i++) { if (F[i].t <= land || F[i].t > land + 3) continue; const p = E.app(F[i].s.M[l], L.foot), q = E.app(F[i - 1].s.M[l], L.foot); if (p[1] < 0.9 && q[1] < 0.9) sum += Math.hypot(p[0] - q[0], p[2] - q[2]); }
    if (sum > 4.5) say('slide', land, l + ' ' + sum.toFixed(1) + ' px in 3 ticks');
  }
  // 3. pops: a part that changes speed far harder than its surroundings, away from contacts
  const contact = new Set(); for (const n in def.keys || {}) for (const k of def.keys[n]) if (k[2] === 'hit' || k[2] === 'out') contact.add(k[0]);
  const isContact = t => { if (t < 2 || Math.abs(t - land) < 1) return true; for (const k of contact) if (Math.abs(k - t) < 0.9) return true; return false; };
  for (const q of cubes) {
    const m = CENTRE(q), far = q.corners[7], tr = F.map(f => E.app(f.M[q.bone], far)); let worst = 0, wt = 0;
    for (let i = 4; i + 4 < tr.length; i++) { const a = Math.hypot(...[0, 1, 2].map(k => tr[i + 4][k] - 2 * tr[i][k] + tr[i - 4][k])); if (!isContact(F[i].t) && a > worst) { worst = a; wt = F[i].t; } }
    if (worst > 7) say('pop', wt, q.name + ' ' + worst.toFixed(1) + ' px/tick2');
  }
  // 4. frozen: the whole body stops while it should be alive
  let still = 0, end = c.death ? down : c.len - 3;
  for (let i = 1; i < F.length; i++) {
    if (F[i].t < 1.6 || F[i].t > end) { still = 0; continue; }
    let v = 0; for (const q of cubes) { const p = CENTRE(q), a = E.app(F[i].M[q.bone], p), b = E.app(F[i - 1].M[q.bone], p); v = Math.max(v, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / dt); }
    still = v < 0.16 ? still + dt : 0;
    if (still >= 1.25) { say('frozen', F[i].t - still, 'nothing moves'); still = -99; }
  }
  // 5. the arms doing the same thing at the same time
  const ar = rig.bones.arm_r && rig.bones.arm_l;
  if (ar) { let twin = 0; const R = E.ARM_REST[rigName] || [0, 0, 0];
    for (const f of F) { const a = f.s.P.arm_r && f.s.P.arm_r.rot || [0, 0, 0], b = f.s.P.arm_l && f.s.P.arm_l.rot || [0, 0, 0], away = Math.abs(a[0]) + Math.abs(a[1]) + Math.abs(a[2]) > 14; twin = away && f.t > 1 && f.t < (c.death ? c.len * 0.6 : c.len - 5) && Math.abs(a[0] - b[0]) < 5 && Math.abs(a[1] + b[1]) < 7 && Math.abs(a[2] + b[2]) < 7 ? twin + dt : 0; if (twin >= 2.5) { say('twin', f.t - twin, 'both arms in the same pose'); twin = -99; } }
    // 6. arms going through the body
    for (const n of ['arm_r', 'arm_l']) { let deep = 0, dtm = 0; const q = rig.bones[n].cubes[0], m = CENTRE(q);
      for (const f of F) for (const u of [0.55, 0.75, 0.95]) { const p = E.app(f.M[n], [m[0], q.b[1] + (q.a[1] - q.b[1]) * u, m[2]]);
        for (const b of ['torso', 'head']) for (const c2 of rig.bones[b] ? rig.bones[b].cubes : []) { if (c2.hidden) continue; const M = f.M[b], g = rig.bones[b], o = [p[0] - M[3], p[1] - M[7], p[2] - M[11]], l = [M[0] * o[0] + M[4] * o[1] + M[8] * o[2], M[1] * o[0] + M[5] * o[1] + M[9] * o[2], M[2] * o[0] + M[6] * o[1] + M[10] * o[2]]; const d = Math.min(...[0, 1, 2].map(k => Math.min(l[k] - c2.a[k], c2.b[k] - l[k]))); if (d > deep) { deep = d; dtm = f.t; } } }
      if (deep > 1.2) say('through', dtm, n + ' ' + deep.toFixed(1) + ' px inside the body'); } }
  // 7. a hit has to end in vanilla's own pose
  if (!c.death) { const P = c.pose(c.len); for (const b in P) if (P[b].rot && Math.hypot(...P[b].rot) > 1.5) say('end', c.len, b + ' is ' + Math.hypot(...P[b].rot).toFixed(1) + ' degrees off'); }
  if (c.clampHits) { const by = {}; for (const [t, l, s] of c.clampHits) if (s < 0.66) by[l] = by[l] || [t, s]; for (const l in by) say('leg', by[l][0], l + ' squashed to the limit (' + by[l][1] + ')'); }
  if (c.pushed) { const by = {}; for (const [t, n, a] of c.pushed) if (!by[n] || Math.abs(a) > Math.abs(by[n][1])) by[n] = [t, a]; for (const n in by) if (n === 'head' || Math.abs(by[n][1]) > 25) say('pushed', by[n][0], n + ' lifted ' + by[n][1] + (n === 'head' ? ' px' : ' degrees') + ' off the ground'); }
  return out;
}
exports.check = check;
exports.run = (rig, names, load, setupOf, opt) => {
  let n = 0;
  for (const name of names) { const r = check(rig, name, load(rig, name), setupOf(name)); n += r.length; console.log((r.length ? '' : 'ok  ') + name + (r.length ? '\n' + r.map(x => '    ' + x.k.padEnd(8) + 't' + x.t.toFixed(1).padEnd(6) + x.s).join('\n') : '')); }
  console.log(n + ' findings in ' + names.length + ' clips');
};
