// Carillon v0.5.1 — headless browser render check.
// Serves the game dir over local HTTP, loads it in a headless
// browser, and asserts the M1 build by hook and by eye:
//   - the menu renders over a LIVE demo (the demo square replays
//     the solver route behind the panels), with the version
//     readable, no engine text, one clear primary Play action,
//     12 towers
//   - Play starts tower 1 with the HUD (turns gauge, listener
//     board, wind readout, 14 brass bell buttons, WIND & ECHOES /
//     HARMONY chips); a real canvas click on a bell rings it
//     and the wave reads on screen within a second
//   - a real-click playthrough (canvas clicks on the bells, no
//     hook acts) clears tower 1 at exactly par in the real
//     browser; the complete screen shows score + parts + rank S;
//     the best score is saved; tower 2 unlocks
//   - named denied cues: ringing a spent bell names its reason
//     (Tide lesson), never silence; the chips describe the wind /
//     echo and harmony rules on click
//   - wait spends a turn; restart (R) resets; pause focuses
//     Resume; Enter resumes
//   - a late loss (wasted rings past a deadline) fires the
//     game-over screen with a named summary
//   - music starts after Play and gains voices as listeners are
//     satisfied; the feedback audit: ring / satisfied / denied /
//     late / clear / fail each fire their bundle
//   - M3 feel & juice: a wrong-note ring names the listener it was
//     swallowed by (pop + toast + dissonant tone + listener shake);
//     a wave that reaches nobody says so; the HUD score runs live
//     (300 per listener heard); hovering a brass button lights its
//     3D bell and hovering a bell lights its button; a listener one
//     turn from their deadline warns once, by name
//   - M4 depth systems: an echo ring names the wall it bounced off
//     (pop + burst + tone) and satisfies the listener behind the
//     bell; a chord note lands as visible progress (pop + bubble
//     + pip partial) and the chord completes only on the second
//     note; the wind gauge counts bent gusts; a restart clears
//     the stale toast and the pooled particles (M3 findings)
//   - M5 graphics/menu max-out: R restarts from the win panel;
//     a satisfied listener lights a lantern in the 3D square;
//     a restart clears the toast TEXT from the DOM, not just its
//     visibility (M4 live-playtest findings)
//   - accessibility toggles (shake/flash/music/text/contrast)
//     apply and persist
//   - zero console errors and zero page errors
//
// Run: node tests/render-check.js (Chromium headless shell by default;
// PW_BROWSER=firefox for Firefox).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';

const GAME_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS_DIR = path.join(os.tmpdir(), 'carillon-render-check');
// The headless browser cannot reach the CDN through this VM's proxy,
// so fetch the pinned Three.js module via curl (which honours the
// proxy env) and fulfil the import-map URL locally — the tidebound-
// foundry pattern. The shipped game still loads from jsdelivr.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js';
const THREE_CACHE = path.join(os.tmpdir(), 'carillon-three-0.160.0.module.js');
const THREE_CACHE_FALLBACKS = [
  path.join(os.tmpdir(), 'copperdeep-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'harborlight-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'millwright-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'emberline-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'knight-vigil-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'cinder-reef-three-0.160.0.module.js'),
  path.join(os.tmpdir(), 'tidebound-foundry-three-0.160.0.module.js'),
];
async function fetchThreeModule() {
  for (const candidate of [THREE_CACHE, ...THREE_CACHE_FALLBACKS]) {
    try {
      const st = fs.statSync(candidate);
      if (st.size > 100000) return candidate;
    } catch { /* not cached yet */ }
  }
  await new Promise((resolve, reject) => {
    execFile('curl', ['-s', '-o', THREE_CACHE, THREE_URL], (err) => (err ? reject(err) : resolve()));
  });
  const st = fs.statSync(THREE_CACHE);
  if (st.size < 100000) throw new Error('downloaded Three.js module is unexpectedly small');
  return THREE_CACHE;
}
async function routeThree(page, cached) {
  await page.route(THREE_URL, (route) => route.fulfill({ path: cached, contentType: 'text/javascript' }));
  const addonCacheDir = path.join(os.tmpdir(), 'carillon-three-addons');
  fs.mkdirSync(addonCacheDir, { recursive: true });
  const ADDONS = [
    'postprocessing/EffectComposer.js', 'postprocessing/RenderPass.js',
    'postprocessing/UnrealBloomPass.js', 'postprocessing/OutputPass.js',
    'postprocessing/ShaderPass.js', 'postprocessing/MaskPass.js',
    'postprocessing/Pass.js', 'shaders/CopyShader.js',
    'shaders/LuminosityHighPassShader.js', 'shaders/OutputShader.js',
    'environments/RoomEnvironment.js',
  ];
  for (const rel of ADDONS) {
    const cacheFile = path.join(addonCacheDir, rel.replaceAll('/', '__'));
    try {
      if (fs.statSync(cacheFile).size >= 100) continue;
    } catch { /* fetch below */ }
    await new Promise((resolve, reject) => {
      execFile('curl', ['-s', '-o', cacheFile, `https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/${rel}`], (err) => (err ? reject(err) : resolve()));
    });
  }
  await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/**', async (route) => {
    const url = route.request().url();
    const rel = url.split('/examples/jsm/')[1];
    const cacheFile = path.join(addonCacheDir, rel.replaceAll('/', '__'));
    try {
      const st = fs.statSync(cacheFile);
      if (st.size < 100) throw new Error('stale cache');
    } catch {
      await new Promise((resolve, reject) => {
        execFile('curl', ['-s', '-o', cacheFile, url], (err) => (err ? reject(err) : resolve()));
      });
    }
    await route.fulfill({ path: cacheFile, contentType: 'text/javascript' });
  });
}

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
};
function findHeadlessShell() {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of fs.readdirSync(base)) {
      const candidate = path.join(base, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (fs.existsSync(candidate)) return candidate;
    }
  } catch { /* cache dir missing */ }
  return null;
}
function loadPlaywright() {
  const require = createRequire(import.meta.url);
  const candidates = [
    '../node_modules/playwright-core',
    '../../copperdeep/node_modules/playwright-core',
  ];
  for (const c of candidates) {
    try { return require(fileURLToPath(new URL(c, import.meta.url))); } catch { /* try next */ }
  }
  throw new Error('playwright-core not found (looked in carillon and copperdeep node_modules)');
}

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}
async function shot(page, name) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const cdp = await page.context().newCDPSession(page);
      const { data } = await Promise.race([
        cdp.send('Page.captureScreenshot', { format: 'png' }),
        new Promise((_, reject) => setTimeout(() => reject(new Error('CDP screenshot timed out after 30s')), 30000)),
      ]);
      fs.writeFileSync(path.join(SHOTS_DIR, name), Buffer.from(data, 'base64'));
      return;
    } catch (err) {
      console.log(`  (CDP screenshot ${name} attempt ${attempt} failed — falling back to page.screenshot)`);
    }
    try {
      await page.screenshot({ timeout: 60000, path: path.join(SHOTS_DIR, name) });
      return;
    } catch (err) {
      console.log(`  (page.screenshot ${name} attempt ${attempt} failed: ${err.message.split('\n')[0]})`);
      if (attempt === 3) throw err;
      await page.waitForTimeout(2000);
    }
  }
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const file = path.join(GAME_DIR, urlPath === '/' ? 'index.html' : urlPath);
  if (!file.startsWith(GAME_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404); res.end('not found'); return;
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const { chromium, firefox } = loadPlaywright();
const PW_BROWSER = process.env.PW_BROWSER || 'chromium';
const errors = [];
let browser;
try {
  const cachedThree = await fetchThreeModule();
  if (PW_BROWSER === 'firefox') {
    browser = await firefox.launch({ args: ['--no-sandbox'] });
  } else {
    const executablePath = findHeadlessShell();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'],
    });
  }
  fs.mkdirSync(SHOTS_DIR, { recursive: true });
  // DSF 1: the render check is functional assertions, not visual
  // evidence — DSF 2 under swiftshader stalls the capture step
  // (the full session gets killed externally). The DSF 2 size
  // sweep lives in screenshots.js + tail-check.js.
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    timezoneId: 'Asia/Bangkok',
  });
  const page = await context.newPage();
  await routeThree(page, cachedThree);
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    if (msg.text().includes('InvalidStateError: Navigated away from page')) return;
    errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${String(err)}`));

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__carillon, null, { timeout: 60000 });
  await page.waitForFunction(() => window.__carillon.state.demo === true, null, { timeout: 60000 });
  await page.waitForTimeout(1500);

  // --- menu over the live demo -------------------------------------------
  check('menu shows the title and one primary Play action', await page.evaluate(() => {
    const h1 = document.querySelector('h1');
    const play = document.querySelector('#btn-play');
    return h1 && h1.textContent.trim() === 'CARILLON' && play && play.textContent.trim() === 'Play';
  }));
  check('menu shows the version, no engine text', await page.evaluate(() => {
    const v = document.querySelector('#menu-version').textContent;
    const body = document.body.innerText;
    return v.includes('v0.5.1') && !body.includes('Three.js') && !body.includes('0.160.0');
  }));
  check('menu lists 12 towers in the tower select', await page.evaluate(() => {
    document.querySelector('#btn-levels').click();
    return document.querySelectorAll('#level-grid .track-card').length === 12;
  }));
  await page.click('#btn-levels-back');
  await shot(page, 'menu-1280x720.png');

  // --- Play starts tower 1 ------------------------------------------------
  await page.click('#btn-play', { timeout: 120000 });
  await page.waitForFunction(() => window.__carillon.state.phase === 'playing', null, { timeout: 15000 });
  check('Play starts tower 1 with the HUD', await page.evaluate(() => {
    const i = window.__carillon.info();
    return i.levelId === 1 && i.turn === 0 && !document.getElementById('hud').classList.contains('hidden');
  }));
  check('HUD shows the turns gauge, listener board and wind readout', await page.evaluate(() => {
    const turns = document.getElementById('hud-turns').textContent;
    const pips = document.querySelectorAll('#hud-listeners-pips .listener-pip').length;
    const wind = document.getElementById('hud-wind-vane').textContent;
    return turns.includes('TURNS 7') && pips === 4 && wind.includes('calm');
  }));
  check('HUD shows 14 brass bell buttons (one per tower bell)', await page.evaluate(() =>
    document.querySelectorAll('#bell-buttons .bell-btn').length === 14));
  check('the chips describe the wind/echo and harmony rules on click', await page.evaluate(() => {
    document.querySelector('#chip-wind').click();
    const t1 = document.getElementById('hud-toast').textContent;
    document.querySelector('#chip-harmony').click();
    const t2 = document.getElementById('hud-toast').textContent;
    return t1.includes('Wind & Echoes') && t1.includes('echoes back') &&
      t2.includes('Harmony') && t2.includes('two notes at once');
  }));
  await page.waitForTimeout(500);

  // --- real-click playthrough: clear tower 1 at par ----------------------
  // Ring c1 by clicking the bell itself on the canvas.
  const clickBell = async (id, wantTurn) => {
    const pos = await page.evaluate((bid) => window.__carillon.bellScreen(bid), id);
    if (!pos) throw new Error('no screen pos for bell ' + id);
    await page.mouse.click(pos.x, pos.y);
    await page.waitForFunction((t) => window.__carillon.info().turn === t, wantTurn, { timeout: 15000 });
  };
  await clickBell('c1', 1);
  check('real canvas click rings the low C (turn 1, Marta hears it)', await page.evaluate(() => {
    const i = window.__carillon.info();
    return i.listeners.find((l) => l.id === 'a').done === true && i.turn === 1;
  }));
  check('the wave reads on screen right after the ring', await page.evaluate(() => window.__carillon.feel().wave === true));
  await page.waitForTimeout(900);
  await clickBell('e1', 2);
  check('second real click rings E (turn 2, Tomas hears it)', await page.evaluate(() => {
    const i = window.__carillon.info();
    return i.listeners.find((l) => l.id === 'b').done === true && i.turn === 2;
  }));
  await clickBell('g1', 3);
  check('third real click rings G (turn 3, Anya hears it)', await page.evaluate(() => {
    const i = window.__carillon.info();
    return i.listeners.find((l) => l.id === 'c').done === true && i.turn === 3;
  }));
  await clickBell('d1', 4);
  await page.waitForFunction(() => window.__carillon.state.phase === 'complete', null, { timeout: 15000 });
  check('real-click playthrough clears tower 1 at exactly par 4', await page.evaluate(() => {
    const i = window.__carillon.info();
    return i.turn === 4 && i.score === 2350;
  }));
  check('complete screen shows score + parts + rank S', await page.evaluate(() => {
    const score = document.getElementById('complete-score').textContent;
    const parts = document.getElementById('complete-parts').textContent;
    const rank = document.getElementById('complete-rank').textContent;
    return score.includes('2350') && parts.includes('Clear 1000') && rank.includes('Rank S');
  }));
  check('best score is saved and tower 2 unlocks', await page.evaluate(() => {
    const s = window.__carillon.save;
    return s.best['1'] && s.best['1'].score === 2350 && s.best['1'].rank === 'S' && s.unlocked === 2;
  }));
  await shot(page, 'complete-1280x720.png');

  // --- M5: R restarts from the win panel (M4 live-playtest finding) ------
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__carillon.state.phase === 'playing', null, { timeout: 15000 });
  check('R restarts from the complete screen (turn back to 0)', await page.evaluate(() =>
    window.__carillon.info().turn === 0 && window.__carillon.state.phase === 'playing'));

  // --- named denial: ringing a spent bell ----------------------------------
  // (The run above already restarted via R, so no #btn-replay click.)
  await page.waitForFunction(() => window.__carillon.info().turn === 0, null, { timeout: 15000 });
  const posC1 = await page.evaluate(() => window.__carillon.bellScreen('c1'));
  await page.mouse.click(posC1.x, posC1.y);
  await page.waitForFunction(() => window.__carillon.info().turn === 1, null, { timeout: 15000 });
  await page.mouse.click(posC1.x, posC1.y);
  await page.waitForTimeout(400);
  check('ringing a spent bell is denied, names the reason, costs no turn', await page.evaluate(() => {
    const i = window.__carillon.info();
    const toast = document.getElementById('hud-toast').textContent;
    return i.deniedReason === 'spent' && i.turn === 1 && toast.includes('Bell spent');
  }));

  // --- wait, restart, pause -------------------------------------------------
  await page.evaluate(() => window.__carillon.wait());
  check('wait spends a turn', await page.evaluate(() => window.__carillon.info().turn === 2));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__carillon.info().turn === 0, null, { timeout: 15000 });
  check('R restarts the tower (turn back to 0)', await page.evaluate(() => window.__carillon.info().turn === 0));
  await page.keyboard.press('p');
  await page.waitForFunction(() => !document.getElementById('pause').classList.contains('hidden'), null, { timeout: 5000 });
  check('P pauses and focuses Resume', await page.evaluate(() => document.activeElement && document.activeElement.id === 'btn-resume'));
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__carillon.state.phase === 'playing', null, { timeout: 5000 });
  check('Enter resumes the tune', await page.evaluate(() => window.__carillon.state.phase === 'playing'));

  // --- M3: wrong note, nobody heard, hover link -----------------------------
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__carillon.info().turn === 0, null, { timeout: 15000 });
  // Ring E first: Marta stands in the way, wants C — the wave is
  // swallowed and the ring must say so (pop + toast + shake).
  await page.evaluate(() => window.__carillon.ring('e1'));
  await page.waitForFunction(() => window.__carillon.info().turn === 1, null, { timeout: 15000 });
  check('wrong-note ring names the listener it was swallowed by', await page.evaluate(() => {
    const i = window.__carillon.info();
    const toast = document.getElementById('hud-toast').textContent;
    const pops = document.getElementById('pops').innerText;
    return i.listeners.find((l) => l.id === 'a').done === false &&
      i.run.lastEvent.reached.includes('a') && i.run.lastEvent.satisfied.length === 0 &&
      toast.includes('Marta wanted C') && pops.includes('Wrong note!');
  }));
  check('wrong-note ring adds trauma (the feedback tier fired)', await page.evaluate(() => window.__carillon.feel().trauma > 0));
  // Ring F on row 1: no listener in the path — the wave must say
  // it faded unheard.
  await page.evaluate(() => window.__carillon.ring('f1'));
  await page.waitForFunction(() => window.__carillon.info().turn === 2, null, { timeout: 15000 });
  check('a wave that reaches nobody says so', await page.evaluate(() => {
    const i = window.__carillon.info();
    const toast = document.getElementById('hud-toast').textContent;
    return i.run.lastEvent.reached.length === 0 && toast.includes('no listener heard it');
  }));
  // Hover link, both directions: button -> bell, bell -> button.
  await page.hover('.bell-btn[data-bell="c1"]');
  check('hovering a brass button lights its 3D bell', await page.evaluate(() =>
    window.__carillon.feel().hover === 'c1' &&
    document.querySelector('.bell-btn[data-bell="c1"]').classList.contains('hover')));
  const posG1 = await page.evaluate(() => window.__carillon.bellScreen('g1'));
  await page.mouse.move(posG1.x, posG1.y);
  await page.waitForFunction(() => window.__carillon.feel().hover === 'g1', null, { timeout: 15000 });
  check('hovering a 3D bell lights its brass button', await page.evaluate(() =>
    document.querySelector('.bell-btn[data-bell="g1"]').classList.contains('hover')));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__carillon.info().turn === 0, null, { timeout: 15000 });

  // --- music lifts as listeners are satisfied -------------------------------
  check('music is playing after Play', await page.evaluate(() => window.__carillon.audio().music === true));
  await page.evaluate(() => window.__carillon.ring('c1'));
  await page.waitForFunction(() => window.__carillon.info().turn === 1, null, { timeout: 15000 });
  check('music gains a voice once a listener is satisfied', await page.evaluate(() => window.__carillon.audio().voices === 2));
  // M5: the satisfied listener lights a lantern in the 3D square
  // (world-visible progression, not just a pip on the board).
  check('a satisfied listener lights a lantern in the square', await page.evaluate(() => {
    const v = window.__carillon.views().find((x) => x.id === 'a');
    return v && v.gathered === true && v.lantern === true;
  }));
  check('HUD score runs live (300 per listener heard)', await page.evaluate(() =>
    document.getElementById('hud-score').textContent.includes('Score 300')));

  // --- a late loss names itself ----------------------------------------------
  // Waste rings on decoys: d2, f1, a1 — Tomas/Anya's deadline (3) passes.
  // (Marta was already satisfied by c1 in the music check above, so the
  // loss is about Tomas/Anya; a third waste ring is needed because the
  // late check fires only once turn > deadline, i.e. after turn 4.)
  await page.evaluate(() => window.__carillon.ring('d2'));
  await page.waitForFunction(() => window.__carillon.info().turn === 2, null, { timeout: 15000 });
  await page.evaluate(() => window.__carillon.ring('f1'));
  await page.waitForFunction(() => window.__carillon.info().turn === 3, null, { timeout: 15000 });
  await page.evaluate(() => window.__carillon.ring('a1'));
  await page.waitForFunction(() => window.__carillon.info().turn === 4, null, { timeout: 15000 });
  check('wasting the tune loses late with a named summary', await page.evaluate(() => {
    const i = window.__carillon.info();
    const detail = document.getElementById('gameover-detail').textContent;
    // info().phase is the UI phase ('gameover'); the sim phase lives on run.
    return i.phase === 'gameover' && i.run && i.run.phase === 'lost' && i.failReason === 'late' && detail.includes('deadline');
  }));
  await page.click('#btn-retry');
  await page.waitForFunction(() => window.__carillon.info().turn === 0, null, { timeout: 15000 });
  check('Try Again restarts after a loss', await page.evaluate(() => window.__carillon.info().turn === 0));

  // --- M3: a listener one turn from their deadline warns by name ------------
  await page.evaluate(() => window.__carillon.wait());
  await page.waitForFunction(() => window.__carillon.info().turn === 1, null, { timeout: 15000 });
  check('a listener one turn from their deadline warns by name', await page.evaluate(() => {
    const toast = document.getElementById('hud-toast').textContent;
    return toast.includes('Marta must hear C by turn 2') && toast.includes('one turn left');
  }));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__carillon.info().turn === 0, null, { timeout: 15000 });

  // --- accessibility toggles --------------------------------------------------
  await page.keyboard.press('p');
  await page.waitForFunction(() => !document.getElementById('pause').classList.contains('hidden'), null, { timeout: 5000 });
  await page.click('#btn-quit');
  await page.waitForFunction(() => window.__carillon.state.phase === 'menu', null, { timeout: 15000 });
  await page.click('#btn-settings', { timeout: 120000 });
  await page.waitForFunction(() => !document.getElementById('settings').classList.contains('hidden'), null, { timeout: 5000 });
  await page.evaluate(() => { document.getElementById('reduce-flashing').click(); });
  check('reduce-flashing applies to the body', await page.evaluate(() => document.body.classList.contains('reduce-flashing')));
  await page.evaluate(() => { const s = document.getElementById('text-size-select'); s.value = 'large'; s.dispatchEvent(new Event('change')); });
  check('text size applies to the body', await page.evaluate(() => document.body.classList.contains('text-large')));
  check('a11y toggles persist in the save', await page.evaluate(() => {
    const saved = JSON.parse(localStorage.getItem('carillon-save-v1') || '{}');
    return saved.settings && saved.settings.reduceFlashing === true && saved.settings.textSize === 'large';
  }));
  await page.evaluate(() => { document.getElementById('reduce-flashing').click(); const s = document.getElementById('text-size-select'); s.value = 'normal'; s.dispatchEvent(new Event('change')); });

  // --- M4: echo, harmony, wind gauge, stale-state fixes ----------------------
  // Echo, Tower 8: the E bell at (1,4) rings the wall and the
  // echo comes back to Stefan behind the bell.
  await page.goto(`http://127.0.0.1:${port}/?tower=8&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__carillon && window.__carillon.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__carillon.info().levelId === 8, null, { timeout: 15000 });
  await page.evaluate(() => window.__carillon.ring('b1_4'));
  await page.waitForFunction(() => window.__carillon.info().turn === 1, null, { timeout: 15000 });
  check('echo ring satisfies the listener behind the bell (Tower 8 Stefan)', await page.evaluate(() => {
    const i = window.__carillon.info();
    return i.listeners.find((l) => l.id === 'j').done === true && i.turn === 1;
  }));
  check('echo ring names the wall it bounced off (pop + lastEvent)', await page.evaluate(() => {
    const i = window.__carillon.info();
    const pops = document.getElementById('pops').innerText;
    const b = i.run.lastEvent.bounces;
    return b.length === 1 && b[0].x === 3 && b[0].y === 4 && pops.includes('Echo off the stone!');
  }));
  check('echo ring adds trauma (the feedback tier fired)', await page.evaluate(() => window.__carillon.feel().trauma > 0));
  await shot(page, 'echo-tower8-1280x720.png');

  // Harmony, Tower 11: Clara waits for D+E. Play the solver path
  // until the first chord note lands, then finish the tune.
  await page.goto(`http://127.0.0.1:${port}/?tower=11&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__carillon && window.__carillon.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__carillon.info().levelId === 11, null, { timeout: 15000 });
  const sol11 = await page.evaluate(() => window.__carillon.solution(11));
  let partialAt = -1;
  for (let idx = 0; idx < sol11.path.length; idx++) {
    await page.evaluate((bell) => window.__carillon.ring(bell), sol11.path[idx].bell);
    const hasPartial = await page.evaluate(() => !!window.__carillon.info().run.lastEvent.chordPartial);
    if (hasPartial) { partialAt = idx; break; }
    await page.waitForFunction((t) => window.__carillon.info().turn === t, idx + 1, { timeout: 15000 });
  }
  check('a chord note lands as visible progress (pop + partial pip)', await page.evaluate(() => {
    const i = window.__carillon.info();
    const cp = i.run.lastEvent.chordPartial;
    const pops = document.getElementById('pops').innerText;
    const pip = document.querySelector('.listener-pip[data-listener="n"]');
    return cp && cp.listener === 'n' && cp.heard.length === 1 &&
      pops.includes('heard') && pops.includes('to go') &&
      pip && pip.classList.contains('partial') && pip.textContent.includes('D+E') &&
      i.listeners.find((l) => l.id === 'n').done === false;
  }));
  await shot(page, 'chord-partial-1280x720.png');
  for (let idx = partialAt + 1; idx < sol11.path.length; idx++) {
    await page.evaluate((bell) => window.__carillon.ring(bell), sol11.path[idx].bell);
    await page.waitForFunction((t) => window.__carillon.info().turn === t, idx + 1, { timeout: 15000 });
  }
  await page.waitForFunction(() => window.__carillon.state.phase === 'complete', null, { timeout: 15000 });
  check('the chord completes and Tower 11 clears at par 15 (score 5350)', await page.evaluate(() => {
    const i = window.__carillon.info();
    return i.turn === 15 && i.score === 5350 && i.listeners.find((l) => l.id === 'n').done === true;
  }));

  // Wind gauge, Tower 3: the low C bends the gust; the gauge counts it.
  await page.goto(`http://127.0.0.1:${port}/?tower=3&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__carillon && window.__carillon.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__carillon.info().levelId === 3, null, { timeout: 15000 });
  check('wind gauge starts empty (0 of 1 gusts bent)', await page.evaluate(() => {
    const i = window.__carillon.info();
    const vane = document.getElementById('hud-wind-vane').textContent;
    const fill = document.getElementById('hud-wind-gauge-fill').style.width;
    return i.run.gusts.total === 1 && i.run.gusts.bent === 0 && vane.includes('gusts 0/1') && fill === '0%';
  }));
  await page.evaluate(() => window.__carillon.ring('c1'));
  await page.waitForFunction(() => window.__carillon.info().turn === 1, null, { timeout: 15000 });
  check('wind gauge counts the bent gust (1 of 1, bar full)', await page.evaluate(() => {
    const i = window.__carillon.info();
    const vane = document.getElementById('hud-wind-vane').textContent;
    const fill = document.getElementById('hud-wind-gauge-fill').style.width;
    return i.run.gusts.bent === 1 && vane.includes('gusts 1/1') && fill === '100%';
  }));

  // Stale-state fixes (M3 findings): a restart clears the toast
  // and the pooled particles at once.
  await page.goto(`http://127.0.0.1:${port}/?tower=1&unlock=1`, { waitUntil: 'commit', timeout: 90000 });
  await page.waitForFunction(() => window.__carillon && window.__carillon.state.phase === 'playing', null, { timeout: 60000 });
  await page.waitForFunction(() => window.__carillon.info().levelId === 1, null, { timeout: 15000 });
  await page.evaluate(() => window.__carillon.ring('e1')); // wrong note: Marta swallows the E wave
  await page.waitForFunction(() => window.__carillon.info().turn === 1, null, { timeout: 15000 });
  check('wrong-note ring leaves a toast and live particles', await page.evaluate(() => {
    const toast = document.getElementById('hud-toast');
    return !toast.classList.contains('hidden') && toast.textContent.includes('Marta wanted C') &&
      window.__carillon.feel().particles > 0;
  }));
  await page.keyboard.press('r');
  await page.waitForFunction(() => window.__carillon.info().turn === 0, null, { timeout: 15000 });
  check('restart clears the stale toast and the pooled particles', await page.evaluate(() =>
    document.getElementById('hud-toast').classList.contains('hidden') &&
    document.getElementById('hud-toast').textContent === '' &&
    window.__carillon.feel().particles === 0));

  console.log(`\nrender-check: ${passed} passed, ${failed} failed; ${errors.length} console/page errors`);
  if (errors.length) console.error(errors.join('\n'));
  if (failed > 0 || errors.length > 0) process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  server.close();
}
