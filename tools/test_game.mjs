// Headless smoke test: serves the game, drives each road, screenshots, reports errors.
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright-core';

const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const outDir = process.argv[2] || '/tmp/yemen-shots';
fs.mkdirSync(outDir, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.txt': 'text/plain', '.md': 'text/plain' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  const file = path.join(root, p);
  if (!file.startsWith(path.resolve(root)) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); return res.end('nf');
  }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise(r => server.listen(0, r));
const port = server.address().port;
const exe = fs.readdirSync(process.env.HOME + '/.cache/ms-playwright')
  .filter(d => d.startsWith('chromium')).sort().pop();
const exePath = `${process.env.HOME}/.cache/ms-playwright/${exe}/chrome-headless-shell-linux64/chrome-headless-shell`;
const browser = await chromium.launch({ executablePath: exePath, args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message));
await page.addInitScript(() => localStorage.setItem('yemenRoadsSave', JSON.stringify({prefs:{quality:'low'}})));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.__yemenRoads?.world, null, { timeout: 30000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: outDir + '/menu.png' });
const roads = await page.evaluate(() => window.__yemenRoads.world.road.id);
console.log('boot road:', roads);
const results = [];
const roadIds = await page.evaluate(async () => {
  const r = await fetch('./data/routes.json').then(x => x.json());
  return r.roads.map(x => x.id);
});
for (const id of roadIds) {
  await page.evaluate(id => { localStorage.clear(); window.__yemenRoads.loadRoad(id, 0); window.__yemenRoads.setMode('drive'); }, id);
  await page.waitForTimeout(1200);
  await page.keyboard.down('KeyW');
  await page.waitForFunction(() => window.__yemenRoads.playerD > 60, null, { timeout: 45000 }).catch(() => {});
  await page.keyboard.up('KeyW');
  const st = await page.evaluate(() => ({
    d: Math.round(window.__yemenRoads.playerD),
    len: Math.round(window.__yemenRoads.world.length),
    dmg: Math.round(window.__yemenRoads.damage),
    speed: document.getElementById('speed').textContent,
    chunks: window.__yemenRoads.world.chunks.size,
    traffic: window.__yemenRoads.traffic.length,
  }));
  await page.screenshot({ path: `${outDir}/drive-${id}.png` });
  results.push({ id, ...st });
  console.log(id, JSON.stringify(st));
}
// garage + panels
await page.evaluate(() => window.__yemenRoads.setMode('menu'));
await page.click('[data-panel="panelGarage"]');
await page.waitForTimeout(900);
await page.screenshot({ path: outDir + '/garage.png' });
await page.click('[data-panel="panelRegions"]');
await page.waitForTimeout(700);
await page.screenshot({ path: outDir + '/regions.png' });
await page.click('[data-panel="panelRoad"]');
await page.waitForTimeout(600);
await page.screenshot({ path: outDir + '/roads.png' });
console.log('console errors:', errors.length ? errors : 'none');
await browser.close(); server.close();
const moved = results.filter(r => r.d > 60).length;
console.log(`RESULT: ${moved}/${results.length} roads drove >60m; errors=${errors.length}`);
process.exit(errors.length || moved < results.length ? 1 : 0);
