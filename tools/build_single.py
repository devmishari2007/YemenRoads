#!/usr/bin/env python3
"""Bundle the game into ONE self-contained HTML file (works from file:// on a phone).
Uses esbuild to bundle js/main.js + three + rapier, inlines data/routes.json as
window.__ROUTES__, and inlines the CSS/HTML shell from index.html."""
import json, pathlib, subprocess, sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / 'dist' / 'yemen-roads.html'
OUT.parent.mkdir(parents=True, exist_ok=True)

bundle = subprocess.run(
    ['npx', 'esbuild', 'js/main.js', '--bundle', '--minify', '--format=iife',
     '--alias:three=./vendor/three.module.min.js', '--alias:rapier=./vendor/rapier.es.js'],
    cwd=ROOT, capture_output=True, text=True)
if bundle.returncode != 0:
    print(bundle.stderr[-3000:]); sys.exit(1)
js = bundle.stdout.replace('</script', '<\\/script')

html = (ROOT / 'index.html').read_text()
routes = (ROOT / 'data' / 'routes.json').read_text()
json.loads(routes)  # validate
# strip importmap + module script, inject data + bundle
import re
html = re.sub(r'<script type="importmap">.*?</script>', '', html, flags=re.S)
html = re.sub(r'<script type="module" src="\./js/main\.js"></script>', '', html)
inject = f'<script>window.__ROUTES__={routes};</script>\n<script>{js}</script>\n</body>'
html = html.replace('</body>', inject)
OUT.write_text(html)
print(f'{OUT} {OUT.stat().st_size} bytes')
