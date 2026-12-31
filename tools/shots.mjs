// Visual QA screenshots: same scenes as v1 review + Safiah market spawn.
import http from 'http'; import fs from 'fs'; import path from 'path';
import { fileURLToPath } from 'url';
import { chromium } from 'playwright-core';
const root = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const outDir = process.argv[2] || '/tmp/yemen-shots-v11';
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
const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
await page.addInitScript(() => localStorage.setItem('yemenRoadsSave', JSON.stringify({ prefs: { quality: 'med' } })));
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(() => window.__yemenRoads?.world, null, { timeout: 30000 });
async function scene(id, d, name, driveMs = 3500) {
  await page.evaluate(([id, d]) => { window.__yemenRoads.loadRoad(id, d); window.__yemenRoads.setMode('drive'); }, [id, d]);
  await page.waitForTimeout(1800);
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(driveMs);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(400);
  const info = await page.evaluate(() => ({
    d: Math.round(window.__yemenRoads.playerD),
    calls: window.__yemenRoads.renderInfo.calls,
    tris: window.__yemenRoads.renderInfo.triangles,
  }));
  await page.screenshot({ path: `${outDir}/${name}.png` });
  console.log(name, JSON.stringify(info));
}
await scene('taizcity', 400, 'shot-taiz-city');
await scene('hayjat', 1750, 'shot-hayjat');
await scene('turbah', 52008, 'shot-safiah');
await scene('thirah', 1700, 'shot-thirah');
// regions panel landscape + portrait
await page.evaluate(() => window.__yemenRoads.setMode('menu'));
await page.click('[data-panel="panelRegions"]');
await page.waitForTimeout(800);
await page.screenshot({ path: outDir + '/shot-regions.png' });
await page.setViewportSize({ width: 360, height: 640 });
await page.waitForTimeout(700);
await page.screenshot({ path: outDir + '/shot-regions-portrait.png' });
console.log('errors:', errors.length ? errors : 'none');
await browser.close(); server.close();
