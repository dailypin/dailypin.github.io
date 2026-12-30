// Plays the game in a real browser and fails if something's broken. Runs on every pull request (.github/workflows/checks.yml).
//   node tests/check.js                         every check
//   node tests/check.js draw flow               just these
//   BASE=/path/to/main/index.html node tests/check.js     also compares the holes with that version
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), SHOTS = path.join(__dirname, 'screenshots');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };
// the game keeps everything inside one block. This lets a check look inside it
const open = html => { const a = '<script>\n{\n', i = html.lastIndexOf(a); if (i < 0) throw Error('The main script has moved: update open() in tests/check.js'); return html.slice(0, i) + a + 'window.__ev=x=>eval(x);\n' + html.slice(i + a.length); };
const read = f => open(fs.readFileSync(f, 'utf8')), GAME = process.env.GAME || path.join(ROOT, 'index.html'), BASE = process.env.BASE;
let failed = 0;
const pass = t => console.log('  ok    ' + t), fail = t => { failed++; console.log('  FAIL  ' + t); if (process.env.CI) console.log('::error::' + t); }, warn = t => { console.log('  note  ' + t); if (process.env.CI) console.log('::warning::' + t); };

/* ---- code that runs inside the game ---- */
// every kind of hole a round can have, found by asking the game, so a new kind is checked without changing this file
const KINDS = `const KINDS=(()=>{const S=new Set();for(let i=0;i<2500;i++){const p=3+i%3;S.add(pickStyle(p,rngFrom('kind'+i))+'-'+p)}for(const p of[4,5,6])S.add('city-'+p);return[...S].sort()})();`;
const hole = `const make=(k,seed)=>{const[s,p]=k.split('-');mode='check';LH=longHole(+p,rngFrom(seed),s);cur=longView();return cur};`;

// one shot, sent down the same routes as shoot() in the game. carry in metres, dir in degrees
const hit = `const hit=(carry,dir,curve=0)=>{const s={carry,ce:carry,curve,drift:0,xm:1,lh:1,spin:0,loft:0,dir,aim:dir},a=rad(dir),T0=cur.fleet?seaNow():null,R=cur.urban?(cur.fleet?seaPath(s,a,cur,T0):urbanPath(s,a,cur)):rollPath(s,a,holeSurf),e=R.path[R.path.length-1],[px,py]=cur.urban?pinXY(cur):[0,cur.pin];
  return Object.assign(s,R,{sea:T0,X:e[0],Y:e[1],side:e[0]-px,long:e[1]-py,distance:Math.hypot(e[0]-px,e[1]-py),water:!!R.water||!cur.urban&&!!inWater(cur,e[0],e[1]-cur.pin),ok:R.path.every(q=>q.every(isFinite))})};`;

const CHECKS = {
  // each kind of hole draws, in 3D, with something in the picture
  async draw(page) {
    const r = await page.ev(`(()=>{${KINDS}${hole}window.requestAnimationFrame=()=>0;LSset('dp_howto','2');practice=true;const bad=[],cv=document.createElement('canvas');cv.id='fc';cv.style.cssText='width:390px;height:844px;position:fixed;left:0;top:0';document.getElementById('fc')?.remove();document.body.append(cv);
      for(const k of KINDS){try{make(k,'draw'+k);D3=true;for(const[t,y]of[[0,-30],[.5,50]]){render3D(cv,{carry:150,ce:150,curve:0,drift:0,side:0,long:150-cur.pin,aim:0,dir:0},t,y);const w=cv.width,h=cv.height,d=cv.getContext('2d').getImageData(0,h>>1,w,h>>2).data,S=new Set();for(let i=0;i<d.length;i+=388)S.add(d[i]>>4<<8|d[i+1]>>4<<4|d[i+2]>>4);if(S.size<6)bad.push(k+': the picture is almost blank')}}catch(e){bad.push(k+': '+e.message)}}
      return{n:KINDS.length,kinds:KINDS.join(' '),bad,gl:!!L3}})()`);
    r.gl ? pass('the 3D ground compiles') : fail('the 3D ground does not compile, so players would get the plain green view');
    r.bad.forEach(fail); if (!r.bad.length) pass(r.n + ' kinds of hole draw: ' + r.kinds);
  },
  // switching to the map from the tee and from along the hole, on several of each kind. Only the drawing code runs: painting the ground is skipped to save time
  async zoom(page) {
    const r = await page.ev(`(()=>{${KINDS}${hole}window.requestAnimationFrame=()=>0;LSset('dp_howto','2');practice=true;D3=true;start3D();if(L3)L3.gl.drawArrays=()=>{};let T=performance.now(),n=0,mid=0;performance.now=()=>T;const bad={},cv=$('fc');
      for(const k of KINDS)for(let i=0;i<3;i++){try{make(k,'zoom'+k+i)}catch(e){bad[k+': '+e.message]=1;continue}
        for(const y of[-30,cur.pin*.5,cur.pin*.95]){const s={carry:cur.pin,ce:cur.pin,curve:0,drift:0,side:3,long:2,aim:0,dir:0},end=y>0?1:0;try{topView=false;renderFlight(cv,s,end,y);T+=9e3;renderFlight(cv,s,end,y);topView=true;for(let j=0;j<11;j++){n++;renderFlight(cv,s,end,y);T+=130;if(zNow>.2&&zNow<.8)mid++}}catch(e){bad[k+': '+e.message]=1}topView=false}}
      return{n,mid,bad:Object.keys(bad)}})()`);
    r.bad.forEach(fail); if (!r.mid) fail('the zoom never ran, so this check needs updating'); else if (!r.bad.length) pass(r.n + ' steps of zooming to the map');
  },
  // following the caddie gets you to the green on every kind of hole, and nothing comes out as nonsense
  async play(page) {
    const r = await page.ev(`(()=>{${KINDS}${hole}${hit}practice=true;D3=true;const r=rngFrom('play'),N=()=>(r()+r()+r()-1.5)/1.5,bad=[];let shots=0,holes=0;
      for(const k of KINDS)for(let i=0;i<4;i++){try{make(k,'play'+k+i);holes++;let g=0;while(!LH.over&&LH.lie!='green'&&g++<20){cur=longView();const c=cur.need||cur.pin,s=hit(c*(1+N()*.05),(cur.aim0||0)+N()*2.5,N()*5);shots++;
        if(!s.ok){bad.push(k+': the ball goes to nowhere');break}longDone(s)}
        if(g>=20)bad.push(k+' (seed play'+k+i+'): still not on the green after 20 shots')}catch(e){bad.push(k+': '+e.message)}}
      return{shots,holes,bad:[...new Set(bad)]}})()`);
    r.bad.forEach(fail); if (!r.bad.length) pass(r.holes + ' holes played to the green in ' + r.shots + ' shots');
  },
  // the daily hole for the next 60 days can be built and played
  async days(page) {
    const r = await page.ev(`(()=>{${hit}const bad=[],kinds={};practice=true;for(let i=0;i<60;i++){const d=new Date(Date.now()+864e5*i).toISOString().slice(0,10);try{const c=dayHole(d);cur=c;const k=c.train?'train':c.fleet?'sea':c.urban?'city':c.place||c.style||'park';kinds[k]=(kinds[k]||0)+1;if(!(c.pin>30&&c.pin<420)||!c.wind.every(isFinite))bad.push(d+': a pin at '+c.pin+' m');if(!hit(c.pin,0).ok)bad.push(d+': the ball goes to nowhere')}catch(e){bad.push(d+': '+e.message)}}return{bad,kinds:Object.entries(kinds).map(q=>q.join(' ')).join(', ')}})()`);
    r.bad.forEach(fail); if (!r.bad.length) pass('the next 60 daily holes work: ' + r.kinds);
  },
  // compared with main: rounds already being played must keep their holes. A daily hole that changes is only pointed out
  async same(page, other) {
    if (!BASE) return pass('nothing to compare with (no BASE)');
    const old = await other(read(BASE));
    const gen = await old.ev('MT_GEN'), now = await page.ev('MT_GEN');
    // only what the old version has is compared, so adding something new to a hole is fine
    const holes = `JSON.stringify((()=>{const o={};for(let v=1;v<=${gen};v++)for(let i=0;i<45;i++){const p=3+i%3,k=pickStyle(p,rngFrom('p'+i),[],v);o['version '+v+', '+k+' par '+p+' (q'+i+')']=longHole(p,rngFrom('q'+i),k,v)}for(let i=0;i<6;i++)o['city '+i]=longHole(4+i%2,rngFrom('c'+i),'city',${gen});return o})())`;
    const days = `JSON.stringify((()=>{const o={};for(let i=0;i<14;i++){const d=new Date(Date.now()+864e5*i).toISOString().slice(0,10),c=dayHole(d);o[d]={pin:c.pin,wind:c.wind,style:c.style,place:c.place,water:c.water,bend:c.bend,off:c.off,gx:c.gx,gy:c.gy,urban:!!c.urban,fleet:!!c.fleet,fx:c.fx}}return o})())`;
    const diff = (a, b) => a && typeof a == 'object' ? !b || typeof b != 'object' || Object.keys(a).some(k => diff(a[k], b[k])) : a !== b;
    const [A, B, C, D] = (await Promise.all([old.ev(holes), page.ev(holes), old.ev(days), page.ev(days)])).map(x => JSON.parse(x));
    const bad = Object.keys(A).filter(k => diff(A[k], B[k]));
    bad.length ? fail(`${bad.length} holes changed in rounds already being played, e.g. ${bad.slice(0, 3).join('; ')}. Add one to MT_GEN and keep the old way for older versions`) : pass(`rounds already going keep their holes (${Object.keys(A).length} compared, version ${gen}${now != gen ? ', now ' + now : ''})`);
    const ch = Object.keys(C).filter(k => diff(C[k], D[k]));
    ch.length ? warn('Daily holes that change with this: ' + ch.join(', ') + (ch[0] == new Date().toISOString().slice(0, 10) ? ". That includes today's, which people may have played" : '')) : pass('the next 14 daily holes are the same as on main');
  },
  // a player's way through: the tabs, then starting a day's shot, hitting it and seeing the result
  async flow(page) {
    const P = page.p, see = async () => (await P.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ');
    await page.ev("LSset('dp_howto','2')");
    for (const [t, want] of [['rnd', 'Rounds'], ['prac', 'Practice'], ['set', 'Settings'], ['day', 'Daily pin']]) { const b = P.locator(`[data-tb=${t}]`); if (!await b.count()) { fail('there is no ' + want + ' tab'); continue; } await b.first().click(); await P.waitForTimeout(500); (await see()).includes(want) ? pass(want + ' opens') : fail(want + ' does not open'); }
    await P.goto(P.url().split('?')[0] + '?demo&day=' + new Date(Date.now() + 864e5).toISOString().slice(0, 10)); await P.waitForFunction(() => window.__ev && document.querySelector('#go'));
    await P.locator('#go').click(); await P.waitForTimeout(1500); (await P.locator('#cgo').count()) ? pass('the shot starts') : fail('tapping Start does not get you to the clubs. On screen: ' + (await see()).slice(0, 160));
    const step = async (done, n = 70) => { for (let i = 0; i < n; i++) { if (done.test(await see())) return true; for (const c of ['#pf', '#cgo', '.main']) { const b = P.locator(c).first(); if (await b.isVisible().catch(() => false)) { await b.click({ timeout: 400 }).catch(() => {}); break; } } await P.waitForTimeout(400); } return false; };
    (await step(/Watch/)) ? pass('a shot is hit and has a result') : fail("the shot never gets a result. Last on screen: " + (await see()).slice(0, 160));
    await P.screenshot({ path: path.join(SHOTS, 'result.png') });
  }
};

(async () => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const srv = http.createServer((q, r) => { const f = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/\/$/, '/index.html')); if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); });
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${srv.address().port}/index.html?demo`, browser = await chromium.launch(), html = read(GAME);
  const start = async (src, errs) => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } }); p.setDefaultTimeout(20000);
    p.on('pageerror', e => errs.push(e.message)); p.on('console', m => /3D land/.test(m.text()) && errs.push(m.text().slice(0, 300)));
    // a phone held still, as its motion sensors would report it
    await p.addInitScript(() => setInterval(() => dispatchEvent(new DeviceMotionEvent('devicemotion', { acceleration: { x: .02, y: .02, z: .02 }, accelerationIncludingGravity: { x: .03 * Math.sin(Date.now() / 100), y: -7.6, z: 6.2 }, rotationRate: { alpha: .2, beta: .1, gamma: .1 }, interval: 16 })), 16));
    await p.route(u => u.hostname != '127.0.0.1', r => r.abort()); await p.route('**/index.html*', r => r.fulfill({ contentType: 'text/html', body: src }));
    await p.goto(url, { waitUntil: 'domcontentloaded' }); await p.waitForFunction(() => window.__ev && document.querySelector('[data-tb]'));
    return { p, ev: x => p.evaluate(x => window.__ev(x), x) };
  };
  const names = process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(CHECKS);
  for (const n of names) {
    const t = Date.now(), errs = []; console.log('\n' + n);
    try { const page = await start(html, errs); await CHECKS[n](page, src => start(src, [])); await page.p.close(); } catch (e) { fail(n + ' stopped: ' + e.message.split('\n')[0]); }
    [...new Set(errs)].forEach(e => fail('error in the game: ' + e)); console.log('  ' + ((Date.now() - t) / 1000).toFixed(0) + ' s');
  }
  await browser.close(); srv.close(); console.log(failed ? `\n${failed} failed` : '\nAll good'); process.exit(failed ? 1 : 0);
})();
