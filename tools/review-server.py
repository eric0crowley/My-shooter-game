"""Owner review preview: serves dist/ with '/' -> review.html (operator review page)."""
import http.server, os, functools, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'dist')
class H(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == '/' or self.path.startswith('/?'):
            q = self.path[1:]
            self.path = '/review.html' + q
        return super().do_GET()
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *a): pass
port = int(sys.argv[1]) if len(sys.argv) > 1 else 8090
http.server.ThreadingHTTPServer(('0.0.0.0', port), functools.partial(H, directory=ROOT)).serve_forever()
