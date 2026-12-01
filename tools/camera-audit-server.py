"""Serve ONLY dist + fixed-name diagnostic evidence; no source/keystores exposed.
Build first. python3 tools/camera-audit-server.py PORT REPORT_DIR
"""
import base64
import functools
import http.server
import json
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent / 'dist'
REPORTS = pathlib.Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT.parent / '.cache/camera-audit'
class Handler(http.server.SimpleHTTPRequestHandler):
    def do_POST(self):
        if self.path != '/__camera-report':
            self.send_error(404); return
        n = int(self.headers.get('Content-Length', 0))
        if not 0 < n < 2097152:
            self.send_error(413); return
        try:
            data = json.loads(self.rfile.read(n))
            tag = data.get('tag', '')
            if not isinstance(tag, str) or not tag.replace('-', '').isalnum() or len(tag) > 80:
                raise ValueError('invalid tag')
            REPORTS.mkdir(parents=True, exist_ok=True)
            if 'image' in data:
                prefix, encoded = data['image'].split(',', 1)
                if prefix != 'data:image/webp;base64': raise ValueError('WebP only')
                (REPORTS / (tag + '.webp')).write_bytes(base64.b64decode(encoded, validate=True))
            else:
                (REPORTS / (tag + '.json')).write_text(json.dumps(data, indent=2))
        except (ValueError, TypeError, KeyError):
            self.send_error(400); return
        self.send_response(204); self.end_headers()
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
    def log_message(self, *args): pass

http.server.ThreadingHTTPServer(('0.0.0.0', int(sys.argv[1]) if len(sys.argv)>1 else 5196), functools.partial(Handler, directory=ROOT)).serve_forever()
