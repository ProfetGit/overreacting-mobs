#!/usr/bin/env node
// node dev/anim/lab/lab.js <command> <rig> [clip,clip|all] [options]   (guide: README.md beside this file)
//   sheet  per-tick contact sheet (3/4 view and side view)       --ticks 0,1,2..  --old (the released clip)  --cam side|34|front|back
//   film   60 fps WebP                                           --old  --slow 4  --out file  --tex a.png=b.png
//   check  the motion checker (feet, ground, stalls, pops)       --old
//   bake   writes the mod's clip files and the test references
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const E = require('./engine.js'), R = require('./render.js');
const [cmd, rigName, which = 'all', ...rest] = process.argv.slice(2);
if (!['sheet', 'film', 'reel', 'check', 'bake'].includes(cmd) || (rigName !== 'all' && !E.FOLDER[rigName])) { console.error('lab.js <sheet|film|reel|check|bake> <' + Object.keys(E.FOLDER).join('|') + '> [clips] [options]'); process.exit(2); }
const opt = {};
for (let i = 0; i < rest.length; i++) if (rest[i].startsWith('--')) opt[rest[i].slice(2)] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true;
const OUT = path.join(E.ANIM, 'lab', 'out');
fs.mkdirSync(OUT, { recursive: true });
const RES = path.join(E.ROOT, 'src/main/resources/assets/mobreactions/reactions');
const REV = opt.rev || 'HEAD';
const oldClip = (rig, n) => E.reader(JSON.parse(cp.execFileSync('git', ['show', REV + ':src/main/resources/assets/mobreactions/reactions/' + rig + '/' + n + '.json'], { cwd: E.ROOT, maxBuffer: 1 << 26 })));
const load = (rig, n) => (opt.from ? E.reader(JSON.parse(fs.readFileSync(path.join(opt.from, rig, n + '.json')))) : opt.old ? oldClip(rig, n) : opt.baked ? E.reader(JSON.parse(fs.readFileSync(path.join(RES, rig, n + '.json')))) : E.compile(rig, n, E.defs(rig).clips[n]));
const setupOf = n => { const d = opt.setup || (E.defs(rigName).clips[n] || {}).setup; if (d) return d; if (/^death_(collapse|slump)/.test(n)) return 'still'; const k = /^death_/.test(n), s = /launch|big|death_heavy/.test(n) ? 'launch' : /back/.test(n) ? 'back' : /side_r|side$/.test(n) ? 'side_r' : /side_l/.test(n) ? 'side_l' : 'front'; return k && E.SETUPS[s + '_dead'] ? s + '_dead' : s; };
const DRAW = opt.draw || (rigName === 'all' ? 'humanoid' : rigName), CAMS = { 34: [-0.62, 0.3, -0.7], side: [-1, 0.12, 0], front: [0.12, 0.2, -1], back: [-0.5, 0.3, 0.8], rside: [1, 0.12, 0], '34r': [0.62, 0.3, -0.7], top: [-0.1, 1, -0.3] };
const TEXMAP = opt.tex ? Object.fromEntries(opt.tex.split(',').map(s => s.split('='))) : null;
const rig = E.rigOf(DRAW);
const H = Math.max(...rig.cubes.map(c => c.b[1]));

function sheet(n) {
  const c = load(rigName, n), S = E.scene(rigName, c, setupOf(n), DRAW), ticks = opt.ticks ? opt.ticks.split(',').map(Number) : (() => { const a = []; for (let t = 0; t <= c.len; t++) a.push(t); return a; })();
  const cams = (opt.cam || '34,side').split(','), cw = +opt.size || 150, ch = Math.round(cw * (+opt.ratio || 1)), per = Math.min(+opt.per || 13, ticks.length), rows = Math.ceil(ticks.length / per), W = cw * per, HH = ch * rows * cams.length;
  const img = new Uint8Array(W * HH * 3), v = new R.View(cw, ch, 2), yaw = E.SETUPS[setupOf(n)].yaw * E.D;
  const span = (+opt.span || 1.75) * Math.max(H, 22);
  ticks.forEach((t, i) => cams.forEach((cam, k) => {
    const s = S(t), d = CAMS[cam], y = cam === 'side' || cam === 'rside' ? yaw : 0, dir = [d[0] * Math.cos(y) + d[2] * Math.sin(y), d[1], -d[0] * Math.sin(y) + d[2] * Math.cos(y)];
    v.camera([s.p[0] * 16, Math.max(H, 22) * 0.62, s.p[2] * 16], dir, span).ground().mob(rig, s, { tex: TEXMAP });
    const ox = i % per * cw, oy = (Math.floor(i / per) * cams.length + k) * ch;
    v.out(img, W, ox, oy);
    if (!k) R.text(img, W, HH, ox + 4, oy + 4, t, 2);
  }));
  for (let y = 0; y < HH; y++) for (let i = 1; i < per; i++) { const t = (y * W + i * cw) * 3; img[t] = img[t + 1] = img[t + 2] = 60; }
  for (let r = 1; r < rows; r++) for (let x = 0; x < W; x++) { const t = (r * cams.length * ch * W + x) * 3; img[t] = img[t + 1] = img[t + 2] = 30; }
  const f = opt.out || path.join(OUT, rigName + '_' + n + (opt.old || opt.from ? '_old' : '') + '.png');
  R.writePng(f, W, HH, img);
  return f;
}
/** Frames of one clip into an RGB buffer list; the camera stands still and holds the whole move. */
function filmFrames(c, setup, w, h, o) {
  const S = E.scene(rigName, c, setup, DRAW), fps = 60, tps = 20 / (o.slow || 1), t0 = -4, t1 = c.len + 4, N = Math.round((t1 - t0) / tps * fps), v = new R.View(w, h, 2);
  let lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (let t = t0; t < t1; t += 0.5) { const s = S(t); if (s.gone) continue; for (const cu of rig.cubes) for (const q of cu.corners) { const p = E.app(s.M[cu.bone], q); for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p[a]); hi[a] = Math.max(hi[a], p[a]); } } }
  const mid = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 - 1, (lo[2] + hi[2]) / 2], span = Math.max(hi[1] - lo[1] + 8, (Math.max(hi[2] - lo[2], hi[0] - lo[0]) * 0.85 + 6) * h / w);
  v.camera(mid, CAMS[o.cam || '34'], span * 1.08).ground();
  const out = [];
  for (let i = 0; i < N; i++) {
    const t = t0 + i / fps * tps, s = S(t), b = new Uint8Array(w * h * 3), hurt = c.death ? t >= 0 && t < (c.land > 0 ? c.land : 10) + 0.01 : t >= 0 && t < 10;
    v.again().mob(rig, s, { red: hurt && !opt.nored ? 0.28 : 0, tex: TEXMAP }).out(b, w, 0, 0);
    out.push(b);
  }
  return out;
}
function encode(file, w, h, frames) {
  const p = cp.spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', w + 'x' + h, '-r', '60', '-i', '-', ...(file.endsWith('.webp') ? ['-c:v', 'libwebp_anim', '-quality', '82', '-compression_level', '3', '-loop', '0'] : ['-c:v', 'libx264', '-crf', '16', '-pix_fmt', 'yuv420p']), file], { input: Buffer.concat(frames.map(f => Buffer.from(f.buffer))), maxBuffer: 1 << 28 });
  if (p.status) throw new Error(p.stderr.toString());
}
function film(n) {
  const w = +opt.w || 420, h = +opt.h || 380, c = load(rigName, n), f = opt.out || path.join(OUT, rigName + '_' + n + (opt.old || opt.from ? '_old' : '') + '.webp');
  const fr = filmFrames(c, setupOf(n), w, h, { slow: +opt.slow || 1, cam: opt.cam });
  fr.forEach(b => R.text(b, w, h, 8, 8, n, 3));
  encode(f, w, h, fr);
  return f;
}
/** Several clips in one looping picture, a grid of cells. */
function reel(names) {
  const w = +opt.w || 300, h = +opt.h || 280, cols = +opt.cols || Math.min(4, names.length), rows = Math.ceil(names.length / cols), W = w * cols, HH = h * rows;
  const all = names.map(n => { const f = filmFrames(load(rigName, n), setupOf(n), w, h, { slow: +opt.slow || 1, cam: opt.cam }); f.forEach(b => R.text(b, w, h, 6, 6, n, 2)); return f; });
  const N = Math.max(...all.map(a => a.length)) + 12, frames = [];
  for (let i = 0; i < N; i++) { const b = new Uint8Array(W * HH * 3); all.forEach((a, k) => { const s = a[Math.min(i, a.length - 1)], ox = k % cols * w, oy = Math.floor(k / cols) * h; for (let y = 0; y < h; y++) b.set(s.subarray(y * w * 3, (y + 1) * w * 3), ((oy + y) * W + ox) * 3); }); frames.push(b); }
  const f = opt.out || path.join(OUT, rigName + '_reel' + (opt.old || opt.from ? '_old' : '') + '.webp');
  encode(f, W, HH, frames);
  return f;
}

function main() {
  if (cmd === 'bake' && rigName === 'all') { for (const r of Object.keys(E.FOLDER)) cp.spawnSync(process.execPath, [__filename, 'bake', r], { stdio: 'inherit' }); return; }
  const names = which === 'all' ? Object.keys(E.defs(rigName).clips) : which.split(',');
  if (cmd === 'sheet' || cmd === 'film') {
    if (names.length === 1) return console.log((cmd === 'sheet' ? sheet : film)(names[0]));
    // one process per clip: the PC has plenty of cores
    const pass = process.argv.slice(5); let i = 0, live = 0;
    const next = () => { while (live < Math.max(2, os.cpus().length >> 1) && i < names.length) { live++; const p = cp.spawn(process.execPath, [__filename, cmd, rigName, names[i++], ...pass], { stdio: 'inherit' }); p.on('exit', c => { live--; if (c) process.exitCode = 1; next(); }); } };
    return next();
  }
  if (cmd === 'reel') return console.log(reel(names));
  if (cmd === 'check') return require('./check.js').run(rigName, names, load, setupOf, opt);
  return require('./bake.js').run(rigName, names);
}
main();
