// Writes the mod's clip files (RATE samples per tick, one row per channel) and what the mod's own player has to read back
// from them (dev/anim/clips/reference/<rig>.json, checked by ClipTest).
'use strict';
const fs = require('fs'), path = require('path');
const E = require('./engine.js');
const DEF = { rot: 0, pos: 0, scale: 1 }, ROUND = { rot: 1, pos: 2, scale: 3 };
const RES = path.join(E.ROOT, 'src/main/resources/assets/mobreactions/reactions'), REF = path.join(E.ANIM, 'clips/reference');

/** Drops the tail a channel spends standing still (the player holds the last sample). */
function trim(v, n) {
  while (v.length > n && v.slice(-n).every((x, i) => x === v[v.length - 2 * n + i])) v.length -= n;
  return v;
}
function bake(c) {
  const d = c.def, o = { name: c.name, length: c.len, land: c.land };
  for (const k of ['lie', 'down', 'rest']) if (d[k] != null) o[k] = d[k];
  Object.assign(o, { rate: E.RATE, bones: {}, walk: [], events: c.events });
  const n = Math.round(c.len * E.RATE) + 1, step = E.SUB / E.RATE;
  for (const b of E.rigOf(c.rig).order) for (const ch of ['rot', 'pos', 'scale']) {
    const v = [];
    for (let i = 0; i < n; i++) {
      const p = c.frames[i * step][b];
      for (const x of p && p[ch] || [DEF[ch], DEF[ch], DEF[ch]]) v.push(+x.toFixed(ROUND[ch]) + 0);
    }
    if (v.some(x => Math.abs(x - DEF[ch]) > 1e-3)) (o.bones[b] = o.bones[b] || {})[ch] = trim(v, 3);
  }
  for (let i = 0; i < n; i++) o.walk.push(+E.clamp(c.walk(i / E.RATE), 0, 1).toFixed(3));
  trim(o.walk, 1);
  return o;
}
function text(o) {
  const row = v => '[' + v.join(',') + ']', L = [];
  for (const k of ['name', 'length', 'land', 'lie', 'down', 'rest', 'rate']) if (o[k] !== undefined) L.push(JSON.stringify(k) + ':' + JSON.stringify(o[k]));
  const bones = Object.entries(o.bones).map(([b, ch]) => '"' + b + '":{\n' + Object.entries(ch).map(([k, v]) => '"' + k + '":' + row(v)).join(',\n') + '}').join(',\n');
  return '{' + L.join(',') + ',\n"bones":{\n' + bones + '},\n"walk":' + row(o.walk) + ',\n"events":' + JSON.stringify(o.events) + '}\n';
}
function run(rig, names) {
  const dir = path.join(RES, rig), ref = {}, all = Object.keys(E.defs(rig).clips), file = path.join(REF, rig + '.json');
  let bytes = 0;
  if (names.length < all.length && fs.existsSync(file)) Object.assign(ref, JSON.parse(fs.readFileSync(file)));
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(REF, { recursive: true });
  for (const name of names) {
    const c = E.compile(rig, name, E.defs(rig).clips[name]), o = bake(c), s = text(o), r = E.reader(JSON.parse(s));
    fs.writeFileSync(path.join(dir, name + '.json'), s);
    bytes += s.length;
    ref[name] = [];
    for (let t = 0; t <= c.len + 1; t += 2.37) {
      const q = { t: +t.toFixed(2) };
      for (const b in o.bones) for (const ch in o.bones[b]) q[b + '.' + ch] = r.sample(b, ch, +t.toFixed(2)).map(x => +x.toFixed(4));
      q.walk = +r.walk(+t.toFixed(2)).toFixed(4);
      for (const k in o.events) q['event.' + k] = r.step(k, +t.toFixed(2));
      ref[name].push(q);
    }
  }
  for (const n of Object.keys(ref)) if (!all.includes(n)) delete ref[n];
  for (const f of fs.readdirSync(dir)) if (!all.includes(f.replace('.json', ''))) console.log('not in clips/' + rig + '.js: ' + f);
  fs.writeFileSync(file, '{\n' + Object.entries(ref).map(([n, q]) => JSON.stringify(n) + ':[\n' + q.map(x => JSON.stringify(x)).join(',\n') + ']').join(',\n') + '}\n');
  console.log(rig + ': ' + names.length + ' clips, ' + Math.round(bytes / 1024) + ' KB');
}
module.exports = { run };
