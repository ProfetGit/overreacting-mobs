#!/usr/bin/env python3
"""Fetch Fresh Animations and the two mods it needs into dev/demo/.work/fa/<mc>-<loader>/{mods,resourcepacks} (Modrinth,
sha512 checked): what modtest.json's "fa" addon reads.
Usage: get_fa.py <mc-version> [loader]   For run.sh and film.sh pass the files as MODS="<emf>:<etf>" PACKS="<zip>"."""
import hashlib
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

mc, loader = sys.argv[1], (sys.argv[2] if len(sys.argv) > 2 else "fabric")
out = Path(__file__).resolve().parent / ".work/fa" / f"{mc}-{loader}"
for d in ("mods", "resourcepacks"):
    (out / d).mkdir(parents=True, exist_ok=True)


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "modtest"}), timeout=60) as r:
        return r.read()


for slug, ld in (("entity-model-features", loader), ("entitytexturefeatures", loader), ("fresh-animations", "minecraft")):
    q = urllib.parse.urlencode({"game_versions": json.dumps([mc]), "loaders": json.dumps([ld])})
    v = json.loads(get(f"https://api.modrinth.com/v2/project/{slug}/version?{q}"))
    if not v:
        sys.exit(f"{slug}: nothing for {mc} {ld}")
    f = next((x for x in v[0]["files"] if x["primary"]), v[0]["files"][0])
    dst = out / ("resourcepacks" if ld == "minecraft" else "mods") / Path(f["filename"]).name
    if not dst.exists():
        data = get(f["url"])
        assert hashlib.sha512(data).hexdigest() == f["hashes"]["sha512"], slug
        dst.write_bytes(data)
    print(dst)
