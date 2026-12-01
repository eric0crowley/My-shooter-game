"""Dev preview: serves dist/ and accepts POST /__shot (PNG data URL) -> /home/user/shots/<name>.png."""
import base64, http.server, os, sys, functools, time
ROOT = os.path.join(os.path.dirname(__file__), '..', 'dist')
SHOTS = '/home/user/shots'
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        # /__phone?w=864&h=411&q=touch&autostart... -> the game in an iframe at a phone's CSS viewport
        if self.path.startswith('/__phone'):
            from urllib.parse import urlparse, parse_qs
            qs = parse_qs(urlparse(self.path).query); w = qs.get('w', ['864'])[0]; h = qs.get('h', ['411'])[0]
            q = urlparse(self.path).query
            html = f'<!doctype html><body style="margin:0;background:#222"><iframe src="/?{q}" style="border:0;width:{w}px;height:{h}px;display:block"></iframe></body>'
            b = html.encode(); self.send_response(200); self.send_header('Content-Type', 'text/html'); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b); return
        return super().do_GET()
    def do_POST(self):
        if self.path.startswith('/__log'):  # dev text dump -> /home/user/shots/log.txt
            n = int(self.headers.get('Content-Length', 0)); os.makedirs(SHOTS, exist_ok=True)
            with open(os.path.join(SHOTS, 'log.txt'), 'a') as f: f.write(self.rfile.read(n).decode() + '\n')
            self.send_response(204); self.end_headers(); return
        if not self.path.startswith('/__shot'):
            self.send_error(404); return
        n = int(self.headers.get('Content-Length', 0)); data = self.rfile.read(n).decode()
        name = self.path.split('name=')[-1] if 'name=' in self.path else str(int(time.time()))
        os.makedirs(SHOTS, exist_ok=True)
        with open(os.path.join(SHOTS, ''.join(c for c in name if c.isalnum() or c in '-_') + '.png'), 'wb') as f:
            f.write(base64.b64decode(data.split(',', 1)[1]))
        self.send_response(204); self.end_headers()
    def log_message(self, *a): pass
http.server.ThreadingHTTPServer(('0.0.0.0', int(sys.argv[1]) if len(sys.argv) > 1 else 5173), functools.partial(H, directory=ROOT)).serve_forever()
