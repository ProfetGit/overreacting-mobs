# Clip lab

Reactions are written as poses in `dev/anim/clips/<rig>.js`, compiled by `engine.js`, and baked into the mod's clip files.

```
node dev/anim/lab/lab.js sheet <rig> <clip,clip|all>    contact sheet, one frame per tick (3/4 view over side view)
    --ticks 0,1,4,10  --per 12  --size 150  --cam 34,side,front,back,rside,top  --span 1.75
node dev/anim/lab/lab.js film  <rig> <clips>            60 fps WebP (--slow 4)
node dev/anim/lab/lab.js reel  <rig> <clips>            many clips in one looping picture
node dev/anim/lab/lab.js check <rig> <clips>            motion checker
node dev/anim/lab/lab.js bake  <rig|all>                writes the mod's clip files and the test references
    --from <dir with rig/clip.json> or --old --rev <commit>: look at another version's clips instead
```
Output goes to `dev/anim/lab/out/` (not in git).

## A clip

```js
hit_front: {
  setup: 'front',      // how the mob flies: front launch back side_r side_l still, front_dead launch_dead (preview only)
  len: 24, land: 10,   // ticks; land: touchdown (launch 11), -1 = never leaves the ground
  lie: [0, 1], down: 10, rest: 0.5,   // deaths: where the head ends up (x its right, z its back), tick it is down, height then in blocks
  poses: [[tick, { bone: turn, ... }, flag], ...],   // whole poses, each bone gets a key
  keys: { bone: [[tick, turn, flag], ...] },         // one bone's own curve; replaces the poses for that bone from its first tick on
  hop, contact, carry, ik, walk, feet, lag, spring, face, cross, dust   // tracks, below
}
```

**Turns** are degrees on top of vanilla's rest pose. root, pelvis, torso, head: `[x, y, z]`, x + tips back / looks up, y + turns to
its left, z + leans to its left. Arms (absolute): `[raise, inward swing, splay]`, raise 0 hangs, 90 forward, 180 overhead.
Legs: `[kick forward, toes out, splay out]`; `leg_<n>_len` is a leg's own length (1 = whole) while its foot isn't planted. Spider legs: `[lift, swing forward, twist]`. Tail: `[lift, wag, 0]`. Crossed arms
(`arms`): `[lift, left turn, left tilt]`. `tip_r` / `tip_l` roll a four-legged mob about the edge of its flank on the ground.

**Shorthands:** `rp` root position, `pp` pelvis position (four-legged, spider, creeper and golem only), `hp` head position, `ap` crossed
arms position, all px `[x its right, y up, z back]`; `sq` squash (a number = height, volume kept).

**Flags** (how the curve arrives at the key): none = flows through; `'L'` straight line (the held impact pose, tick 0-1);
`'out'` snaps away at once and settles; `'in'` gathers speed; `'hit'` = `in` + exact tick (contacts); `'sync'` = exact tick;
`'back'` passes the key a little and returns.

**What the engine adds**
- `lag`: ticks each part arrives late (`lag: 0` when the keys already stagger; or a map per bone).
- `spring`: head, arms, tail and abdomen drag behind the body's turns and swing out (`spring: false`, or `{ head: 0 }`).
- Planted feet: while `ik` is 1 (on the ground) each foot stays on its spot and the leg stretches or squashes to reach it. A leg's
  keyed turn then says where the foot stands; the foot lifts by itself while that spot moves, one foot at a time. `feet` sets
  a foot by hand: `[out, forward, lift]` px.
- `contact` 1: the trunk rests exactly on the ground, `hop` px above it (bounces); `carry` 1: the legs count as trunk (kneeling,
  sitting). Limbs and head never go through the ground.
- Deaths are centred by themselves: the body ends up over the spot where the mob died.
- `walk`: how much of vanilla's walk shows (default: back within 5 ticks of the landing).
- `face`: 0 normal, 1 squint, 2 dizzy, 3 surprised. `dust`: golem stomps. `cross`: 1 = arms crossed again.

## House style

1. The blow is a held pose (tick 0-1, `'L'`), lopsided, never both arms alike.
2. The snap peaks one part after another: hips about tick 3, chest 4, head and arms 5-6. No two parts peak or stop together.
3. In the air every limb keeps moving on its own beat. Nothing holds still, nothing repeats.
4. The landing folds from the feet up: hips, chest, head, then the arms swing past. Then a second, smaller settle.
5. A hit ends in one small acting beat (shake of the head, look back, a stamp) and flows into vanilla's pose.
6. Deaths: limp in the air, trunk lands, then near limbs, far limbs, head, and one late drop. Things that hit the ground bounce once
   big and once small.
7. Natural weight: a beat takes 2 ticks or more, squash stays within a few percent, feet stay where they stand.
8. Every clip tells a different one-line story. If two look alike from ten blocks away, change one.

The checker finds sinking, floating, sliding, pops, dead moments, twin arms, arms through the body, and hits that don't end in
vanilla's pose. A finding is a reason to look, not an order.
