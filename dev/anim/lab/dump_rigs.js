// One-off: captures the rigs (bones, cubes, uv) that hits.js builds in Blockbench into rigs.json, with stand-in classes.
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..');
const out = {};
const NAMES = { ZH: 'humanoid', VH: 'villager', QH: 'quadruped', SH: 'spider', CH: 'creeper', EH: 'enderman', PT: 'pet', IG: 'golem' };
const src = fs.readFileSync(path.join(DIR, 'hits.js'), 'utf8');
for (const [g, rig] of Object.entries(NAMES)) {
  let groups = [], cubes = [];
  global.window = {};
  class Group { constructor(o) { Object.assign(this, o); } addTo(p) { this.parent = p && p.name ? p.name : null; return this; } init() { groups.push(this); return this; } }
  Group.all = [];
  class Cube { constructor(o) { Object.assign(this, o); } addTo(p) { this.parent = p.name; return this; } init() { cubes.push(this); return this; } applyTexture(t) { this.tex = t && t.name; } }
  Cube.all = [];
  const file = fs.readFileSync(path.join(DIR, 'hits.js'), 'utf8');
  const nm = file.match(/NAME = ([^;,]+?)(?:, SUB)/)[1];
  global.Group = Group; global.Cube = Cube;
  global.Canvas = { updateAll() {} }; global.Animation = { all: [] }; global.Outliner = { root: [] };
  const all = ['zombie_hits', 'villager_hits', 'quadruped_hits', 'spider_hits', 'creeper_hits', 'enderman_hits', 'pet_hits', 'golem_hits'].map(n => ({ name: n, uuid: n, select() {} }));
  global.ModelProject = { all }; global.Project = {};
  global.Texture = { all: { find: f => { const names = fs.readdirSync(DIR + '/textures'); const n = names.find(x => f({ name: x })); return n ? { name: n } : undefined; }, slice: () => [] } };
  const Z = new Function('require', src + '; return ' + g + ';')(require);
  const run = v => { groups = []; cubes = []; Z.build(v); return { groups: groups.map(q => ({ name: q.name, parent: q.parent, pivot: q.origin, rest: q.rotation })),
    cubes: cubes.map(c => ({ name: c.name, bone: c.parent, from: c.from, to: c.to, uv: c.uv_offset, inflate: c.inflate || 0, mirror: !!c.mirror_uv, tex: c.tex })) }; };
  out[rig] = run(rig === 'villager' ? 'illager' : undefined);
  if (rig === 'villager') out.villager_plain = run('villager');
}
fs.writeFileSync(path.join(__dirname, 'rigs.json'), JSON.stringify(out, null, 1));
for (const k in out) console.log(k, out[k].groups.length, 'bones', out[k].cubes.length, 'cubes', [...new Set(out[k].cubes.map(c => c.tex))].join(' '));
