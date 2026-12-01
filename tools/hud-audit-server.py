"""DOM-only HUD fixture, no WebGL/assets. Bind explicitly for Arena preview.
Run: python3 tools/hud-audit-server.py PORT REPORT_DIR
Only fixture inputs and HUD modules are exposed, never .git or keystores.
"""
import http.server, pathlib, sys, json
ROOT = pathlib.Path(__file__).resolve().parent.parent
REPORTS = pathlib.Path(sys.argv[2]) if len(sys.argv)>2 else ROOT / '.cache' / 'hud-audit'
ALLOW = {'/': 'tools/hud-audit.html', '/index.html': 'index.html', '/src/ui/style.css': 'src/ui/style.css',
 '/overlay-menu-audit.html':'tools/overlay-menu-audit.html',
 '/src/ui/PerkChoices.js':'src/ui/PerkChoices.js',
 '/src/ui/MenuV2.js':'src/ui/MenuV2.js','/src/ui/MapMenu.js':'src/ui/MapMenu.js','/src/core/I18n.js':'src/core/I18n.js','/src/combat/Perks.js':'src/combat/Perks.js','/src/progression/Daily.js':'src/progression/Daily.js',
 '/src/ui/HudLayout.js': 'src/ui/HudLayout.js', '/src/ui/HudSafety.js': 'src/ui/HudSafety.js'}
class H(http.server.BaseHTTPRequestHandler):
 def do_GET(self):
  path=self.path.split('?')[0]; name=ALLOW.get(path)
  if not name and path.startswith('/menu/') and path.endswith('.webp'):
   asset=(ROOT/'public'/path.lstrip('/')).resolve()
   if asset.is_relative_to(ROOT/'public/menu'): name=str(asset.relative_to(ROOT))
  if not name or not (ROOT/name).is_file(): self.send_error(404); return
  b=(ROOT/name).read_bytes(); self.send_response(200)
  self.send_header('Content-Type', 'image/webp' if name.endswith('.webp') else 'text/html; charset=utf-8' if name.endswith('.html') else 'text/css' if name.endswith('.css') else 'text/javascript')
  self.send_header('Content-Length',str(len(b))); self.end_headers(); self.wfile.write(b)
 def do_POST(self):
  if self.path!='/__audit-report': self.send_error(404); return
  n=int(self.headers.get('Content-Length',0))
  if not 0<n<1048576: self.send_error(413); return
  try:
   d=json.loads(self.rfile.read(n)); tag=d.get('tag','report')
   if not isinstance(tag,str) or not tag.replace('-','').isalnum(): raise ValueError('tag')
   REPORTS.mkdir(parents=True,exist_ok=True); (REPORTS/(tag+'.json')).write_text(json.dumps(d,indent=2))
  except (ValueError,TypeError): self.send_error(400); return
  self.send_response(204); self.end_headers()
 def log_message(self,*args): pass
http.server.ThreadingHTTPServer(('0.0.0.0',int(sys.argv[1]) if len(sys.argv)>1 else 5192),H).serve_forever()
