import http from 'http'; import fs from 'fs'; import path from 'path';
import { chromium } from 'playwright-core';
const root='/home/hatch/workspace/yemen-driving-game';
const MIME={'.html':'text/html','.js':'text/javascript','.json':'application/json'};
const server=http.createServer((req,res)=>{let p=decodeURIComponent(req.url.split('?')[0]); if(p==='/')p='/index.html'; const f=path.join(root,p); if(!fs.existsSync(f)){res.writeHead(404);return res.end();} res.writeHead(200,{'Content-Type':MIME[path.extname(f)]||'application/octet-stream'}); fs.createReadStream(f).pipe(res);});
await new Promise(r=>server.listen(0,r)); const port=server.address().port;
const exe=fs.readdirSync(process.env.HOME+'/.cache/ms-playwright').filter(d=>d.startsWith('chromium')).sort().pop();
const browser=await chromium.launch({executablePath:`${process.env.HOME}/.cache/ms-playwright/${exe}/chrome-headless-shell-linux64/chrome-headless-shell`,args:['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox']});
const page=await browser.newPage({viewport:{width:640,height:360}});
page.on('pageerror',e=>console.log('ERR',e.message));
await page.addInitScript(q=>localStorage.setItem('yemenRoadsSave',JSON.stringify({prefs:{quality:q}})), process.env.Q||'med');
await page.goto(`http://127.0.0.1:${port}/`);
await page.waitForFunction(()=>window.__yemenRoads?.world,null,{timeout:30000});
for(const [id,d] of [['taizcity',400],['hayjat',600],['turbah',52008]]){
  await page.evaluate(([id,d])=>{window.__yemenRoads.loadRoad(id,d);window.__yemenRoads.setMode('drive');},[id,d]);
  await page.waitForTimeout(1500);
  await page.keyboard.down('KeyW');
  const fps=await page.evaluate(()=>new Promise(res=>{let n=0;const t0=performance.now();const f=()=>{n++;if(performance.now()-t0<4000)requestAnimationFrame(f);else res(Math.round(n/((performance.now()-t0)/1000)*10)/10)};requestAnimationFrame(f);}));
  await page.keyboard.up('KeyW');
  const info=await page.evaluate(()=>({d:Math.round(window.__yemenRoads.playerD),chunks:window.__yemenRoads.world.chunks.size}));
  const ri=await page.evaluate(()=>({calls:window.__yemenRoads.renderInfo.calls,tris:window.__yemenRoads.renderInfo.triangles})); console.log(id,'FPS',fps,JSON.stringify({...info,...ri}));
}
await browser.close();server.close();
