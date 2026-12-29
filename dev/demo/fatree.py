"""Prints how a model pack (.jem) rigs a mob: python3 -I fatree.py <pack.zip> <mob>..."""
import json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
names = z.namelist()
def show(p, d):
    b = p.get('boxes', [])
    bx = ' '.join(str([round(v, 1) for v in (x.get('coordinates') or [])]) for x in b[:2])
    print('  ' * d + f"{p.get('part', '')}/{p.get('id', '')} t={p.get('translate')} r={p.get('rotate')} inv={p.get('invertAxis')} {'attach ' if p.get('attach') else ''}boxes={len(b)} {bx}")
    kids = p.get('submodels', []) + ([p['submodel']] if 'submodel' in p else [])
    for k in kids: show(k, d + 1)
for mob in sys.argv[2:]:
    for n in [n for n in names if n.endswith(f'/cem/{mob}.jem')]:
        print('=====', n)
        base = n.rsplit('/', 1)[0]
        for m in json.loads(z.read(n))['models']:
            if 'model' in m:
                f = m['model']
                for c in (f'{base}/{f}', f'assets/minecraft/{f}', f'assets/minecraft/optifine/cem/{f}'):
                    if c in names:
                        m = {**json.loads(z.read(c)), **{k: v for k, v in m.items() if k != 'model'}}
                        break
                else: print('missing', f)
            show(m, 0)
