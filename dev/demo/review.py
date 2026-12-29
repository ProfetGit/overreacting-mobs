#!/usr/bin/env python3
"""One review picture per filmed mob: every scene as rows of frames, one per tick (-1 .. 40) after the hit.
Usage: review.py <capture-dir> [mob ...]   -> <capture-dir>/<mob>.png   [env CROP=x0,y0,x1,y1 WIDTH=150 COLS=21 SCENES=a,b]"""
import os
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from PIL import Image, ImageDraw

TICK = 50_000_000
CROP = tuple(int(v) for v in os.environ.get("CROP", "230,60,790,540").split(","))
WIDTH, COLS = int(os.environ.get("WIDTH", 150)), int(os.environ.get("COLS", 21))


def sheet(mob: Path) -> str:
    want = os.environ.get("SCENES")
    scenes = want.split(",") if want else sorted(p.parent.name for p in mob.glob("*/timing.txt"))
    h, rows = round(WIDTH * (CROP[3] - CROP[1]) / (CROP[2] - CROP[0])), []
    for s in scenes:
        lines = (mob / s / "timing.txt").read_text().splitlines()
        head = lines[0].split()
        react = head[head.index("reacts") + 1].split(",")[0]
        recs = [l.split() for l in lines[1:]]
        zero = int(next(r for r in recs if r[0] == react)[1])
        tiles = []
        for t in range(-1, 41):
            r = min(recs, key=lambda q: abs(int(q[1]) - zero - t * TICK))
            if abs(int(r[1]) - zero - t * TICK) > TICK:
                continue
            im = Image.open(mob / s / f"f{int(r[0]):05d}.png").convert("RGB").crop(CROP).resize((WIDTH, h), Image.LANCZOS)
            ImageDraw.Draw(im).text((3, 2), f"{s if t < 0 else t}", fill=(255, 255, 0), stroke_width=1, stroke_fill=(0, 0, 0))
            tiles.append(im)
        for i in range(0, len(tiles), COLS):
            rows.append(tiles[i:i + COLS])
    out = Image.new("RGB", (COLS * WIDTH, len(rows) * h), (16, 16, 16))
    for y, row in enumerate(rows):
        for x, im in enumerate(row):
            out.paste(im, (x * WIDTH, y * h))
    dst = mob.parent / f"{mob.name}.png"
    out.save(dst)
    return f"{dst} {out.size}"


if __name__ == "__main__":
    cap = Path(sys.argv[1])
    mobs = [cap / m for m in sys.argv[2:]] or sorted(p for p in cap.iterdir() if p.is_dir())
    with ProcessPoolExecutor(8) as ex:
        for line in ex.map(sheet, mobs):
            print(line)
