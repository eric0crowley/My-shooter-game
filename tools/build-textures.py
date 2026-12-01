#!/usr/bin/env python3
"""v1.0 texture pipeline (roadmap §3.1 / §5.1).

Poly Haven (CC0) PBR sets → KTX2 in two sizes:
  colour  → BasisLZ / ETC1S, sRGB          (smallest, fine for albedo)
  normal  → UASTC, linear, + zstd           (ETC1S smears normals)
  arm     → BasisLZ, linear (AO/Rough/Metal packed by Poly Haven)
Sizes: 1024 (medium/high) and 512 (low). Mipmaps are generated.
Writes public/textures/<id>/<size>/{diff,nor,arm}.ktx2 and
public/textures/manifest.json (source, licence, bytes, sha256).

Usage: python3 tools/build-textures.py   (needs KTX-Software `ktx` — set KTX_BIN)
Downloads are cached in .cache/textures-src.
"""
import hashlib, json, os, subprocess, sys, urllib.request
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'textures'
SRC = Path(os.environ.get('TEX_CACHE', Path.home() / '.cache' / 'textures-src'))
KTX = os.environ.get('KTX_BIN', str(Path.home() / '.cache/ktx/KTX-Software-4.4.2-Linux-x86_64/bin/ktx'))
KTX_LIB = str(Path(KTX).parent.parent / 'lib')
UA = {'User-Agent': 'Mozilla/5.0 RageOfFight-texture-pipeline'}

# id → (Poly Haven asset, metres covered by one texture repeat, maps)
SETS = {
    'sand':      ('gravelly_sand', 4.0, ['diff', 'nor', 'arm']),
    'plaster':   ('rough_plaster_brick', 3.0, ['diff', 'nor', 'arm']),
    'concrete':  ('concrete_floor_worn_001', 3.0, ['diff', 'nor', 'arm']),
    'asphalt':   ('asphalt_02', 4.0, ['diff', 'nor', 'arm']),
    'rustmetal': ('rusty_painted_metal', 2.5, ['diff', 'nor', 'arm']),
    'corrugated':('corrugated_iron_02', 2.0, ['diff', 'nor', 'arm']),
    'planks':    ('weathered_planks', 2.0, ['diff', 'nor', 'arm']),
    'plate':     ('metal_plate', 1.5, ['diff', 'nor', 'arm']),
}
PH_KEY = {'diff': 'Diffuse', 'nor': 'nor_gl', 'arm': 'arm'}
SIZES = [1024, 512]


def fetch(url, dest):
    if dest.exists() and dest.stat().st_size > 1000:
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
        dest.write_bytes(r.read())
    return dest


def encode(png, out, kind):
    out.parent.mkdir(parents=True, exist_ok=True)
    args = [KTX, 'create', '--generate-mipmap', '--zstd', '18'] if kind == 'nor' else [KTX, 'create', '--generate-mipmap']
    if kind == 'diff':
        args += ['--format', 'R8G8B8_SRGB', '--assign-tf', 'srgb', '--assign-primaries', 'bt709', '--encode', 'basis-lz', '--clevel', '2', '--qlevel', '160']
    elif kind == 'nor':
        args += ['--format', 'R8G8B8_UNORM', '--assign-tf', 'linear', '--assign-primaries', 'none', '--encode', 'uastc', '--uastc-quality', '2',
                 '--uastc-rdo', '--uastc-rdo-l', '1.5']
    else:
        args += ['--format', 'R8G8B8_UNORM', '--assign-tf', 'linear', '--assign-primaries', 'none', '--encode', 'basis-lz', '--clevel', '2', '--qlevel', '140']
    args += [str(png), str(out)]
    env = dict(os.environ, LD_LIBRARY_PATH=KTX_LIB)
    r = subprocess.run(args, env=env, capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f'ktx failed for {png}: {r.stderr[-600:]}')


def main():
    manifest = {'generator': 'tools/build-textures.py', 'licence': 'CC0 1.0 (Poly Haven)', 'sets': {}}
    for tid, (asset, metres, maps) in SETS.items():
        info = json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=UA), timeout=60))
        entry = {'source': f'https://polyhaven.com/a/{asset}', 'asset': asset, 'metres': metres, 'files': {}}
        for m in maps:
            url = info[PH_KEY[m]]['1k']['jpg']['url']
            jpg = fetch(url, SRC / asset / f'{m}_1k.jpg')
            img = Image.open(jpg).convert('RGB')
            img.info.pop('icc_profile', None)  # ktx rejects embedded ICC profiles
            for size in SIZES:
                png = SRC / asset / f'{m}_{size}.png'
                img.resize((size, size), Image.LANCZOS).save(png)
                out = OUT / tid / str(size) / f'{m}.ktx2'
                encode(png, out, m)
                data = out.read_bytes()
                entry['files'][f'{size}/{m}'] = {'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}
            print(tid, m, 'ok', file=sys.stderr)
        manifest['sets'][tid] = entry
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=1))
    total = sum(f['bytes'] for s in manifest['sets'].values() for f in s['files'].values())
    print(f'textures: {len(manifest["sets"])} sets, {total / 1e6:.2f} MB', file=sys.stderr)


if __name__ == '__main__':
    main()
