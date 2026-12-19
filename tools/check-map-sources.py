"""Check isolated HTML downloads without executing scripts or writing source files."""
from pathlib import Path
import hashlib, json, re

bank = json.loads(Path('docs/map-sources.json').read_text())
for entry in bank['items']:
    if not entry.get('download'):
        continue
    path, = Path('.cache/sources').glob(entry['prefix']+'*.html')
    data = path.read_bytes() if path.stat().st_size < 16000000 else b''
    if hashlib.sha256(data).hexdigest() != entry['download']:
        raise ValueError('Changed download: '+path.name)
    # Reverse only the observed Rocket Loader tag and script type prefixes in memory.
    data = re.sub(rb'<script src="/cdn-cgi/[^>]+></script>', b'', data)
    data = re.sub(rb'type="[0-9a-f]{24}-', b'type="', data)
    if entry['prefix'] == '08':
        data = data.replace(b'<script type="text/javascript">', b'<script>')
    if hashlib.sha256(data).hexdigest() != entry['drive']:
        raise ValueError('Drive digest mismatch: '+path.name)
    print(entry['prefix'], len(data), 'Drive SHA-256 matched')
