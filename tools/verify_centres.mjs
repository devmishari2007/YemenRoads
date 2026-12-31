// Verify centre entries: use the exact spawn points the regions menu
// offers, screenshot at the spawn moment (no driving), and measure the
// distance from the vehicle to the documented OSM centre coordinate.
import http from 'http'; import fs from 'fs'; import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright-core';
const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const outDir = process.argv[2] || '/tmp/yemen-centres';
fs.mkdirSync(outDir, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = path.join(root, p);
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, r));
const port = server.address().port;
const exe = fs.readdirSync(process.env.HOME + '/.cache/ms-playwright').filter(d => d.startsWith('chromium')).sort().pop();
const browser = await chromium.launch({ executablePath: `${process.env.HOME}/.cache/ms-playwright/${exe}/chrome-headless-shell-linux64/chrome-headless-shell`, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 800, height: 450 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => localStorage.setItem('yemenRoadsSave', JSON.stringify({ prefs: { quality: 'med' } })));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.__yemenRoads?.world, null, { timeout: 30000 });

const targets = [
  ['التربة — المركز', 'centre-turbah'],
  ['الصافية — الشمايتين', 'centre-safiah'],
  ['السمسرة — الشمايتين', 'centre-samsara'],
  ['المنصورة — المركز', 'centre-mansoura'],
  ['سوق السبت — المركز', 'centre-souqsabt'],
  ['التحرير', 'centre-tahrir'],
];
for (const [name, file] of targets) {
  const res = await page.evaluate(name => {
    const Y = window.__yemenRoads;
    const p = Y.allSpawnPoints().find(x => x.nameAr === name && x.ready);
    if (!p) return { error: 'not ready/found' };
    Y.fastTravel(p.roadId, p.distM, p.nameAr, p.lateral ?? null);
    // documented centre coordinate -> world-local metres (same projection as world)
    const road = Y.data.roads.find(r => r.id === p.roadId);
    const [lon0, lat0] = road.points[0];
    const kx = 111320 * Math.cos(lat0 * Math.PI / 180), ky = 110540;
    const cx = (p.lon - lon0) * kx, cz = -(p.lat - lat0) * ky;
    const v = Y.vehicle.position;
    return {
      roadId: p.roadId, spawnDistM: p.distM, offM: p.offM,
      playerD: Math.round(Y.playerD), roadLen: Math.round(Y.world.length),
      distToCentreM: Math.round(Math.hypot(v.x - cx, v.z - cz)),
      hud: document.getElementById('hudRoad').textContent,
      label: p.centreLabel || '',
    };
  }, name);
  await page.waitForTimeout(2600);
  const after = await page.evaluate(() => ({
    playerD: Math.round(window.__yemenRoads.playerD),
    hud: document.getElementById('hudRoad').textContent,
    msg: document.getElementById('msg').textContent,
    calls: window.__yemenRoads.renderInfo.calls,
    tris: window.__yemenRoads.renderInfo.triangles,
  }));
  await page.screenshot({ path: `${outDir}/${file}.png` });
  console.log(name, JSON.stringify({ ...res, ...after }));
}
console.log('errors:', errors.length ? errors : 'none');
await browser.close(); server.close();
process.exit(errors.length ? 1 : 0);
