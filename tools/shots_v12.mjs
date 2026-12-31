// v1.2 visual QA: market centres, interior cockpit, drag-look, regions.
import http from 'http'; import fs from 'fs'; import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright-core';
const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const outDir = process.argv[2] || '/tmp/yemen-shots-v12';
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
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.addInitScript(() => localStorage.setItem('yemenRoadsSave', JSON.stringify({ prefs: { quality: 'med' } })));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.__yemenRoads?.world, null, { timeout: 30000 });

async function scene(name, fn, driveMs = 2600) {
  await page.evaluate(fn);
  await page.waitForTimeout(2200);
  if (driveMs) {
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(driveMs);
    await page.keyboard.up('KeyW');
    await page.waitForTimeout(350);
  }
  const info = await page.evaluate(() => ({
    d: Math.round(window.__yemenRoads.playerD),
    calls: window.__yemenRoads.renderInfo.calls,
    tris: window.__yemenRoads.renderInfo.triangles,
    cam: window.__yemenRoads.camMode,
    fuel: Math.round(window.__yemenRoads.fuel),
  }));
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log(name, JSON.stringify(info));
}
// centre entries exactly as the regions menu triggers them
await scene('shot-turbah-centre', () => window.__yemenRoads.fastTravel('turbah', 75580, 'التربة المركز', 0));
await scene('shot-safiah', () => window.__yemenRoads.fastTravel('turbah', 52008, 'الصافية', 0));
await scene('shot-taiz-street', () => window.__yemenRoads.fastTravel('taizcity', 1487, 'التحرير', 0));
await scene('shot-mansoura', () => window.__yemenRoads.fastTravel('mansoura', 12350, 'المنصورة', 0));
await scene('shot-interior', () => {
  window.__yemenRoads.fastTravel('turbah', 75580, 'التربة المركز', 0);
  window.__yemenRoads.setCamMode(1);
}, 3200);
await scene('shot-drag-look', () => {
  window.__yemenRoads.setCamMode(1);
  window.__yemenRoads.dragLook(1.05, .12);
}, 0);
await scene('shot-drag-exterior', () => {
  window.__yemenRoads.setCamMode(0);
  window.__yemenRoads.dragLook(2.2, .3);
}, 0);
await page.evaluate(() => { window.__yemenRoads.dragLook(0, 0); window.__yemenRoads.setMode('menu'); });
await page.click('[data-panel="panelRegions"]');
await page.waitForTimeout(900);
await page.screenshot({ path: outDir + '/shot-regions.png' });
console.log('errors:', errors.length ? errors : 'none');
await browser.close(); server.close();
process.exit(errors.length ? 1 : 0);
