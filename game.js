// Carillon v0.4.0 — a 3D bell-ringing wave puzzle (Three.js).
//
// An alpine village square at dusk. The tower holds bells on a
// grid; each turn the player taps ONE bell to ring it. The ring
// sends a sound wave across the square — straight, bending with
// the wind in gust cells — and must reach every listener before
// the tune ends. A satisfied listener joins the square, so later
// waves pass through where they stood. The sim lives in
// physics.js (pure, deterministic); this file is the shell:
// scene, menu, HUD, juice, audio, and the public test hook.
//
// No oracle: no suggested bell, no preview of uncommitted rings.
// Denied rings cost nothing and always name the reason.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  VERSION, LEVELS, levelById, startRun, act, solve, solveFromRun, rankFor,
  listenersDone, listenerNotes, wantedText, countGusts,
} from './physics.js';

const $ = (id) => document.getElementById(id);

// ------------------------------------------------------------------ save
const SAVE_KEY = 'carillon-save-v1';
let save;
try {
  save = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null') || null;
} catch { save = null; }
if (!save || typeof save !== 'object') {
  save = { unlocked: 1, best: {}, settings: {} };
}
save.settings = {
  volume: 80, shake: 100, music: true, sfx: true,
  reduceFlashing: false, textSize: 'normal', contrast: false,
  ...save.settings,
};
function persistSave() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { /* private mode */ }
}
const settings = save.settings;

const params = new URLSearchParams(location.search);
const urlTower = Number(params.get('tower') || 0);
const urlUnlock = params.get('unlock') === '1';
if (urlUnlock) save.unlocked = LEVELS.length;

// ------------------------------------------------------------------ state
const state = {
  phase: 'menu', // 'menu' | 'playing' | 'complete' | 'gameover' | 'pause'
  screenStack: ['menu'],
  levelId: 1,
  run: null,
  runTime: 0,
  demo: false,
  demoLevel: 1,
  demoPath: [],
  demoIndex: 0,
  demoNextAt: 0,
  autopilot: false,
  autoPath: [],
  autoIndex: 0,
  autoNextAt: 0,
  trauma: 0,
  hitStopUntil: 0,
  paused: false,
  lastDenialAt: 0,
  wave: null, // active wave animation { path, note, t, dur }
  gatherT: 0,
  hoverBellId: null, // bell highlighted by button hover or canvas hover
  warnedDeadlines: new Set(), // listener ids already warned at due<=1
  warnedLastTurn: false, // the one-turn-left warning fired this run
  pointerX: -1, // last canvas pointer position (for hover raycast)
  pointerY: -1,
  pointerDirty: false,
};

const NOTE_FREQ = { C: 261.63, D: 293.66, E: 329.63, F: 349.23, G: 392.0, A: 440.0 };
const NOTE_SIZE = { C: 1.15, D: 1.05, E: 0.95, F: 0.9, G: 0.82, A: 0.74 }; // bass bells are broad
const CELL = 1.6;

const DENIED_TEXT = {
  spent: 'That bell has already rung this tune — the clapper needs resetting.',
  blocked: 'That bell has nowhere to send its sound — a wall (or the edge) is right in front of it.',
  none: 'That ring cannot be made.',
};
const DENIED_TITLE = {
  spent: 'Bell spent',
  blocked: 'No wave path',
  none: 'Cannot ring',
};

// ------------------------------------------------------------------ audio
let audioCtx = null;
let masterGain = null;
let musicOn = settings.music !== false;
let sfxOn = settings.sfx !== false;
let musicTimer = null;
let musicBeat = 0;
let musicPlaying = false;

function ensureAudio() {
  if (audioCtx) {
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return;
  }
  try {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    masterGain = audioCtx.createGain();
    masterGain.gain.value = settings.volume / 100 * 0.9;
    masterGain.connect(audioCtx.destination);
  } catch { audioCtx = null; }
}

// A bell tone: additive synthesis — fundamental, the hum partial
// (0.5x), the prime (2.76x) and the twelfth (5.4x), each decaying
// at its own rate. A real bell, not a sine blip.
function bellTone(note, vol = 0.5, when = 0) {
  if (!audioCtx || !sfxOn) return;
  const f = NOTE_FREQ[note] || 440;
  const t0 = audioCtx.currentTime + when;
  const partials = [
    [0.5, 0.18, 3.2], [1.0, 1.0, 2.6], [2.76, 0.42, 1.4], [5.4, 0.16, 0.7],
  ];
  for (const [mult, amp, decay] of partials) {
    const o = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    o.type = 'sine';
    o.frequency.value = f * mult;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(vol * amp, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + decay);
    o.connect(g);
    g.connect(masterGain);
    o.start(t0);
    o.stop(t0 + decay + 0.1);
  }
}

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!audioCtx || !sfxOn) return;
  const t0 = audioCtx.currentTime + delay;
  const o = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(vol, t0 + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g);
  g.connect(masterGain);
  o.start(t0);
  o.stop(t0 + dur + 0.05);
}

const SFX = {
  ring(note) { bellTone(note, 0.5); },
  satisfied(note) { bellTone(note, 0.35, 0.12); tone(880, 0.25, 'sine', 0.1, null, 0.05); },
  denied() { tone(140, 0.16, 'triangle', 0.22, 90); },
  // Wrong note: a dissonant minor second — the wave was swallowed.
  wrong() { tone(220, 0.3, 'triangle', 0.16, null, 0); tone(233.08, 0.3, 'triangle', 0.14, null, 0.02); },
  // The wave faded past the square unheard: a soft falling tone.
  miss() { tone(330, 0.4, 'sine', 0.1, 196); },
  click() { tone(660, 0.05, 'sine', 0.08); },
  win() {
    ['C', 'E', 'G', 'A'].forEach((n, i) => bellTone(n, 0.4, i * 0.16));
  },
  lose() { bellTone('C', 0.4); bellTone('C', 0.3, 0.5); tone(98, 0.9, 'sine', 0.18, 65, 0.1); },
  gust() { tone(520, 0.3, 'sine', 0.07, 780); },
  // Echo: the stone answers back — a low repeat a beat later.
  echo() { tone(196, 0.5, 'sine', 0.12, 130); tone(196, 0.4, 'sine', 0.07, 130, 0.18); },
  // Chord progress: the heard note plus a warm fifth — one more to go.
  chord(note) { bellTone(note, 0.3); tone(660, 0.2, 'sine', 0.08, null, 0.09); },
};

// Generative music: a slow dusk pad plus a pentatonic arpeggio.
// The arpeggio gains a voice for every listener satisfied — the
// tune literally fills in as the square fills in.
const MUSIC_SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
function musicVoices() {
  if (!state.run) return 1;
  return 1 + listenersDone(state.run);
}
function musicTick() {
  if (!audioCtx || !musicOn || state.paused) return;
  const beat = musicBeat++;
  const voices = musicVoices();
  // Pad: a low fifth that breathes every 8 beats.
  if (beat % 8 === 0) {
    tone(130.81, 3.4, 'sine', 0.05);
    tone(196.0, 3.4, 'sine', 0.035);
  }
  // Arpeggio: one note per beat, cycling the scale; extra voices
  // join as listeners are satisfied.
  for (let v = 0; v < voices; v++) {
    const idx = (beat + v * 2) % MUSIC_SCALE.length;
    tone(MUSIC_SCALE[idx], 0.5, 'sine', 0.045 - v * 0.008, null, v * 0.02);
  }
}
function startMusic() {
  if (musicPlaying || !musicOn) return;
  ensureAudio();
  if (!audioCtx) return;
  musicPlaying = true;
  musicTimer = setInterval(musicTick, 420);
}
function stopMusic() {
  musicPlaying = false;
  if (musicTimer) { clearInterval(musicTimer); musicTimer = null; }
}
function audioInfo() {
  return { ctx: !!audioCtx, music: musicPlaying, musicOn, sfxOn, voices: musicVoices() };
}

// ------------------------------------------------------------------ three
let renderer = null;
let composer = null;
let scene = null;
let camera = null;
let boardGroup = null;
let bellViews = []; // per bell { group, bell, plaque, arrow, base }
let listenerViews = []; // per listener { group, body, bubble, bubbleTex }
let gustViews = [];
let waveMesh = null; // travelling golden arc
let waveHead = null; // bright head at the wave front (legibility)
let waveTrail = []; // fading discs along the path
let leafPool = null;
let windVane = null; // { group, arrow }
let towerClock = null;
let camBase = new THREE.Vector3(0, 11.5, 14.5);
let camTarget = new THREE.Vector3(0, 0.5, -0.5);
let fpsSamples = [];
let webglOk = false;
let hoverBell = null;
let bellRaycaster = new THREE.Raycaster();
let pointerNdc = new THREE.Vector2();
let currentLevel = null;
const GATHER_SPOT = new THREE.Vector3(3.4, 0, -3.4); // where satisfied listeners gather

function canvasTexture(size, draw) {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

// Dusk sky: deep blue at the top, amber at the horizon, with stars.
function skyTexture() {
  return canvasTexture(1024, (g, s) => {
    const grad = g.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, '#0d1526');
    grad.addColorStop(0.45, '#1b2740');
    grad.addColorStop(0.72, '#3a4a70');
    grad.addColorStop(0.88, '#8a6d4a');
    grad.addColorStop(1, '#c98f4a');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    // Stars in the upper sky.
    for (let i = 0; i < 220; i++) {
      const x = Math.random() * s;
      const y = Math.random() * s * 0.5;
      const r = Math.random() * 1.4 + 0.3;
      g.globalAlpha = 0.25 + Math.random() * 0.6;
      g.fillStyle = '#f4f1e8';
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    g.globalAlpha = 1;
    // The moon, low and warm.
    g.fillStyle = '#f4e8c8';
    g.beginPath();
    g.arc(s * 0.78, s * 0.2, 34, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(200, 190, 160, 0.5)';
    g.beginPath();
    g.arc(s * 0.77, s * 0.19, 8, 0, Math.PI * 2);
    g.arc(s * 0.8, s * 0.22, 5, 0, Math.PI * 2);
    g.fill();
  });
}

// Stone paving with courses and wear — the square floor.
function floorTexture(seed) {
  return canvasTexture(512, (g, s) => {
    g.fillStyle = '#484b52';
    g.fillRect(0, 0, s, s);
    const rows = 8;
    for (let r = 0; r < rows; r++) {
      const y = (r / rows) * s;
      const h = s / rows;
      for (let c = 0; c < 4; c++) {
        const w = s / 4;
        const off = (r % 2) * w * 0.5;
        const x = ((c * w + off) % s) - w * 0.5;
        const shade = 62 + ((seed * 37 + r * 13 + c * 7) % 22);
        g.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 8})`;
        g.fillRect(x + 2, y + 2, w - 4, h - 4);
        // Wear: a lighter top edge where feet pass.
        g.fillStyle = 'rgba(244, 241, 232, 0.08)';
        g.fillRect(x + 2, y + 2, w - 4, 3);
      }
    }
    // Moss in the cracks.
    g.fillStyle = 'rgba(123, 160, 91, 0.16)';
    for (let i = 0; i < 40; i++) {
      g.fillRect(Math.random() * s, Math.random() * s, 6 + Math.random() * 14, 2);
    }
  });
}

// Stone courses for the echo walls: horizontal courses with
// offset joints and shade variation, so the walls read as built
// stone instead of flat blocks (M5 materials pass).
function wallTexture() {
  return canvasTexture(256, (g, s) => {
    g.fillStyle = '#3a3f47';
    g.fillRect(0, 0, s, s);
    const rows = 5;
    for (let r = 0; r < rows; r++) {
      const y = (r / rows) * s;
      const h = s / rows;
      for (let c = 0; c < 2; c++) {
        const w = s / 2;
        const off = (r % 2) * w * 0.5;
        const x = ((c * w + off) % s) - w * 0.5;
        const shade = 82 + ((r * 17 + c * 11) % 22);
        g.fillStyle = `rgb(${shade}, ${shade + 2}, ${shade + 6})`;
        g.fillRect(x + 2, y + 2, w - 4, h - 4);
        g.fillStyle = 'rgba(244, 241, 232, 0.07)';
        g.fillRect(x + 2, y + 2, w - 4, 3);
      }
    }
  });
}

// A chord bubble: two small brass discs side by side, one per
// note the listener waits for. A note already heard is lit gold;
// a note still missing stays dark. The bubble is the chord's
// progress bar — the player reads it at a glance, never as a hint
// about which bell to ring.
function chordTexture(notes, heard) {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  const r = 52;
  notes.forEach((note, i) => {
    const cx = w * (0.5 + (i - (notes.length - 1) / 2) * 0.48);
    const cy = h / 2;
    const isHeard = heard && heard.has(note);
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fillStyle = isHeard ? '#7ba05b' : '#efe6cf';
    g.fill();
    g.lineWidth = 7;
    g.strokeStyle = isHeard ? '#4a6a3a' : '#8a6d1f';
    g.stroke();
    g.fillStyle = isHeard ? '#f4f1e8' : '#2a2416';
    g.font = `bold ${r}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(note, cx, cy + 2);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

// A note plaque: a brass disc with the note letter, for bells and
// listener bubbles.
function noteTexture(note, opts = {}) {
  const size = opts.size || 128;
  return canvasTexture(size, (g, s) => {
    g.clearRect(0, 0, s, s);
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.46, 0, Math.PI * 2);
    g.fillStyle = opts.bg || '#c9a227';
    g.fill();
    g.lineWidth = s * 0.05;
    g.strokeStyle = opts.ring || '#8a6d1f';
    g.stroke();
    g.fillStyle = opts.fg || '#2a2416';
    g.font = `bold ${s * 0.52}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(note, s / 2, s * 0.54);
  });
}

function cellToWorld(x, y) {
  const level = currentLevel || LEVELS[0];
  const cols = level.rows[0].length;
  const rows = level.rows.length;
  return {
    x: (x - (cols - 1) / 2) * CELL,
    z: (y - (rows - 1) / 2) * CELL,
  };
}

function initThree() {
  const container = $('game-container');
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    $('webgl-error').classList.remove('hidden');
    return false;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x1b2740);
  scene.fog = new THREE.Fog(0x1b2740, 26, 60);

  camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 120);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  // Environment light (IBL) + dusk hemisphere + low warm key sun.
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const hemi = new THREE.HemisphereLight(0x3a4a70, 0x1a1410, 0.55);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xf5b942, 1.5);
  sun.position.set(-12, 7, 6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.camera.left = -14;
  sun.shadow.camera.right = 14;
  sun.shadow.camera.top = 14;
  sun.shadow.camera.bottom = -14;
  sun.shadow.camera.far = 40;
  scene.add(sun);
  const lanternLight = new THREE.PointLight(0xf5b942, 12, 14, 1.8);
  lanternLight.position.set(4.5, 2.6, 3.5);
  scene.add(lanternLight);
  const lanternLight2 = new THREE.PointLight(0xf5b942, 8, 12, 1.8);
  lanternLight2.position.set(-4.5, 2.6, -3.5);
  scene.add(lanternLight2);

  // Sky dome.
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(55, 24, 16),
    new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, fog: false }),
  );
  scene.add(sky);

  buildBackdrop();
  buildVillage();
  buildTower();
  // M5: the echo walls wear the stone-course texture (flat
  // wallMat read as a plain white block in the M4 scorecard).
  wallMat.map = wallTexture();
  wallMat.needsUpdate = true;

  // Post: mild bloom so lanterns and windows glow, never the style.
  // M5: strength down and threshold up — the old 0.32/0.86 blew the
  // snow caps and pale floor out to white.
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(
    new THREE.Vector2(window.innerWidth, window.innerHeight), 0.25, 0.5, 0.92,
  );
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  boardGroup = new THREE.Group();
  scene.add(boardGroup);

  // The travelling wave: a golden arc that rides the path, with a
  // bright head so the front reads at a glance (M3 wave legibility).
  waveMesh = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.14, 10, 32, Math.PI * 1.5),
    new THREE.MeshBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0 }),
  );
  waveMesh.rotation.x = -Math.PI / 2;
  waveMesh.rotation.z = Math.PI * 0.75;
  scene.add(waveMesh);
  waveHead = new THREE.Mesh(
    new THREE.SphereGeometry(0.22, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffe9a8, transparent: true, opacity: 0 }),
  );
  scene.add(waveHead);

  // Drifting leaves, blown by the wind.
  leafPool = buildLeaves(46);

  window.addEventListener('resize', onResize);
  renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    state.paused = true;
  });
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    state.paused = false;
  });
  webglOk = true;
  return true;
}

function onResize() {
  if (!renderer) return;
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  frameCamera();
}

function frameCamera() {
  // Keep the whole square framed at any aspect: pull back on
  // narrow screens, settle on wide ones.
  const aspect = window.innerWidth / window.innerHeight;
  const dist = aspect < 1 ? 20.5 : aspect < 1.6 ? 16.5 : 14.5;
  camBase.set(0, 11.5 * (dist / 14.5), dist);
  if (state.phase === 'menu' || state.demo) {
    camera.position.copy(camBase);
    camera.lookAt(camTarget);
  }
}

// Layered mountain ridges: two ranges, near dark, far pale.
function buildBackdrop() {
  const ridgeMat = new THREE.MeshStandardMaterial({ color: 0x2c3a5c, roughness: 1, flatShading: true });
  const ridgeMatFar = new THREE.MeshStandardMaterial({ color: 0x4a5a80, roughness: 1, flatShading: true });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xc4beb0, roughness: 0.9, flatShading: true });
  const mkRidge = (z, heights, mat) => {
    const group = new THREE.Group();
    let x = -34;
    for (const h of heights) {
      const w = 9 + Math.random() * 5;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(w * 0.62, h, 5), mat);
      peak.position.set(x + w / 2, h / 2 - 1.2, z);
      peak.rotation.y = Math.random() * Math.PI;
      group.add(peak);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(w * 0.3, h * 0.32, 5), snowMat);
      cap.position.set(x + w / 2, h - 1.2 - h * 0.16, z);
      cap.rotation.y = peak.rotation.y;
      group.add(cap);
      x += w * 0.85;
    }
    scene.add(group);
  };
  mkRidge(-30, [13, 17, 11, 19, 14, 16, 12], ridgeMatFar);
  mkRidge(-22, [9, 12, 8, 11, 9], ridgeMat);
}

// Village rooftops ringing the square: stone houses, snow caps,
// windows that glow amber at dusk.
function buildVillage() {
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x6b6f78, roughness: 0.95 });
  const stoneMat2 = new THREE.MeshStandardMaterial({ color: 0x7d7468, roughness: 0.95 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.9 });
  const snowMat = new THREE.MeshStandardMaterial({ color: 0xc4beb0, roughness: 0.85 });
  const winMat = new THREE.MeshStandardMaterial({ color: 0x2a2416, emissive: 0xf5b942, emissiveIntensity: 1.6 });
  const spots = [
    [-9.5, -5.5, 0.4], [-9.5, 0.5, -0.3], [-9.5, 5.5, 0.2],
    [9.5, -5.5, -0.5], [9.5, 0.5, 0.3], [9.5, 5.5, -0.2],
    // M5: the foreground houses stood at z 7.5/8.2 and occluded the
    // square's front row (Petra) — pushed out and kept low.
    [-6, 9.6, 0.1], [6, 9.6, -0.15], [0, 10.2, 0.5],
  ];
  for (const [x, z, ry] of spots) {
    const house = new THREE.Group();
    const w = 3 + Math.random() * 1.2;
    const d = 2.6 + Math.random() * 0.8;
    const front = z > 7;
    const h = front ? 1.5 + Math.random() * 0.4 : 2 + Math.random() * 0.9;
    const roofH = front ? 1.0 : 1.4;
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), Math.random() > 0.5 ? stoneMat : stoneMat2);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    house.add(body);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, roofH, 4), roofMat);
    roof.position.y = h + roofH / 2;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    house.add(roof);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * (front ? 0.55 : 0.8), 0.5, 4), snowMat);
    cap.position.y = h + roofH - 0.15;
    cap.rotation.y = Math.PI / 4;
    house.add(cap);
    // Two lit windows facing the square.
    for (const wx of [-w * 0.22, w * 0.22]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.6), winMat);
      win.position.set(wx, h * 0.55, d / 2 + 0.01);
      house.add(win);
    }
    house.position.set(x, 0, z);
    house.rotation.y = ry;
    scene.add(house);
  }
  // Lantern posts at the square corners.
  const postMat = new THREE.MeshStandardMaterial({ color: 0x2a2416, roughness: 0.8 });
  const lampMat = new THREE.MeshStandardMaterial({ color: 0x3a2c14, emissive: 0xf5b942, emissiveIntensity: 2.2 });
  for (const [x, z] of [[-6.4, -4.6], [6.4, -4.6], [-6.4, 4.6], [6.4, 4.6]]) {
    const post = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.09, 2.6, 8), postMat);
    pole.position.y = 1.3;
    pole.castShadow = true;
    post.add(pole);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.44, 0.34), lampMat);
    lamp.position.y = 2.75;
    post.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.24, 4), postMat);
    cap.position.y = 3.05;
    cap.rotation.y = Math.PI / 4;
    post.add(cap);
    post.position.set(x, 0, z);
    scene.add(post);
  }
}

// The tower: stone, arched belfry, clock face, wind vane.
function buildTower() {
  const tower = new THREE.Group();
  const stone = new THREE.MeshStandardMaterial({ color: 0x7d7468, roughness: 0.95 });
  const stoneDark = new THREE.MeshStandardMaterial({ color: 0x5d6068, roughness: 0.95 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a227, metalness: 0.85, roughness: 0.35 });
  const shaft = new THREE.Mesh(new THREE.BoxGeometry(4.4, 9, 3.2), stone);
  shaft.position.y = 4.5;
  shaft.castShadow = true;
  shaft.receiveShadow = true;
  tower.add(shaft);
  // Stone courses: thin darker bands up the shaft.
  for (let i = 1; i < 5; i++) {
    const band = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.14, 3.3), stoneDark);
    band.position.y = i * 1.8;
    tower.add(band);
  }
  // Belfry: an open arch with a dark mouth and a big bell inside.
  const belfry = new THREE.Mesh(new THREE.BoxGeometry(5, 2.6, 3.8), stoneDark);
  belfry.position.y = 10.2;
  belfry.castShadow = true;
  tower.add(belfry);
  const mouth = new THREE.Mesh(
    new THREE.PlaneGeometry(3.2, 1.9),
    new THREE.MeshStandardMaterial({ color: 0x0d1526, roughness: 1 }),
  );
  mouth.position.set(0, 10.1, 1.92);
  tower.add(mouth);
  const bigBell = makeBellMesh('C', 1.5);
  bigBell.position.set(0, 10.6, 1.2);
  tower.add(bigBell);
  // Clock face below the belfry.
  const clockTex = canvasTexture(256, (g, s) => {
    g.fillStyle = '#f4f1e8';
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.48, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#2a2416';
    g.lineWidth = 6;
    g.stroke();
    g.fillStyle = '#2a2416';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.beginPath();
      g.arc(s / 2 + Math.sin(a) * s * 0.4, s / 2 - Math.cos(a) * s * 0.4, 5, 0, Math.PI * 2);
      g.fill();
    }
    // Hands: dusk, about 7 o'clock — the hour the bells ring.
    g.strokeStyle = '#2a2416';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(s / 2, s / 2);
    g.lineTo(s / 2 - s * 0.22, s / 2 + s * 0.18);
    g.stroke();
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(s / 2, s / 2);
    g.lineTo(s / 2 + s * 0.05, s / 2 - s * 0.34);
    g.stroke();
  });
  const clock = new THREE.Mesh(
    new THREE.CircleGeometry(0.85, 32),
    new THREE.MeshStandardMaterial({ map: clockTex, roughness: 0.6 }),
  );
  clock.position.set(0, 7.6, 1.62);
  tower.add(clock);
  towerClock = clock;
  // Roof + wind vane.
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.4, 2.2, 4), new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.9 }));
  roof.position.y = 12.6;
  roof.rotation.y = Math.PI / 4;
  roof.castShadow = true;
  tower.add(roof);
  const vane = new THREE.Group();
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 6), brass);
  rod.position.y = 0.8;
  vane.add(rod);
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.7, 8), brass);
  arrow.rotation.z = -Math.PI / 2;
  arrow.position.set(0.35, 1.35, 0);
  vane.add(arrow);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.02), brass);
  tail.position.set(-0.4, 1.35, 0);
  vane.add(tail);
  vane.position.y = 13.6;
  tower.add(vane);
  windVane = vane;
  tower.position.set(0, 0, -8.2);
  scene.add(tower);
}

// A bell: lathed brass profile, distinct silhouette per note
// (broad bass with a clapper, small bright treble), on a pivot
// so it can swing when rung.
function makeBellMesh(note, scale = 1) {
  const size = NOTE_SIZE[note] * scale;
  const group = new THREE.Group();
  const brass = new THREE.MeshStandardMaterial({
    color: note === 'C' || note === 'D' ? 0xb08a1e : 0xc9a227,
    metalness: 0.85, roughness: 0.32,
  });
  const brassDark = new THREE.MeshStandardMaterial({ color: 0x8a6d1f, metalness: 0.8, roughness: 0.45 });
  const profile = [];
  const r = size * 0.5;
  profile.push(new THREE.Vector2(0.01, 0));
  profile.push(new THREE.Vector2(r * 0.34, 0));
  profile.push(new THREE.Vector2(r * 0.42, size * 0.12));
  profile.push(new THREE.Vector2(r * 0.5, size * 0.42));
  profile.push(new THREE.Vector2(r * 0.72, size * 0.72));
  profile.push(new THREE.Vector2(r * 0.98, size * 0.92));
  profile.push(new THREE.Vector2(r * 1.0, size * 0.98));
  profile.push(new THREE.Vector2(r * 0.92, size * 1.0));
  const bell = new THREE.Mesh(new THREE.LatheGeometry(profile, 20), brass);
  bell.castShadow = true;
  group.add(bell);
  // Rim band + crown.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r * 0.98, r * 0.07, 8, 20), brassDark);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = size * 0.97;
  group.add(rim);
  const crown = new THREE.Mesh(new THREE.SphereGeometry(r * 0.3, 10, 8), brassDark);
  crown.position.y = size * 1.06;
  group.add(crown);
  // Bass bells carry a visible clapper.
  if (note === 'C' || note === 'D') {
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, size * 0.5, 6), brassDark);
    rod.position.y = size * 0.68;
    group.add(rod);
    const ball = new THREE.Mesh(new THREE.SphereGeometry(size * 0.14, 10, 8), brassDark);
    ball.position.y = size * 0.42;
    group.add(ball);
  }
  return group;
}

// Drifting leaves: small quads that ride the wind across the
// square and loop back.
function buildLeaves(count) {
  const geo = new THREE.PlaneGeometry(0.16, 0.1);
  const mat = new THREE.MeshBasicMaterial({ color: 0xc9a227, side: THREE.DoubleSide, transparent: true, opacity: 0.85 });
  const mat2 = new THREE.MeshBasicMaterial({ color: 0x7ba05b, side: THREE.DoubleSide, transparent: true, opacity: 0.8 });
  const pool = [];
  for (let i = 0; i < count; i++) {
    const leaf = new THREE.Mesh(geo, i % 3 === 0 ? mat2 : mat);
    leaf.position.set((Math.random() - 0.5) * 14, 0.3 + Math.random() * 2.4, (Math.random() - 0.5) * 11);
    leaf.rotation.set(Math.random() * Math.PI, Math.random() * Math.PI, 0);
    leaf.userData = { speed: 0.4 + Math.random() * 0.7, spin: (Math.random() - 0.5) * 2, phase: Math.random() * Math.PI * 2 };
    scene.add(leaf);
    pool.push(leaf);
  }
  return pool;
}

// ------------------------------------------------------------------ level view
const squareMat = new THREE.MeshStandardMaterial({ roughness: 0.95, envMapIntensity: 0.3 });
const gustMat = new THREE.MeshStandardMaterial({ color: 0x3a4a70, roughness: 0.9, transparent: true, opacity: 0.85 });
const wallMat = new THREE.MeshStandardMaterial({ color: 0x5d6068, roughness: 0.95 });
const standMat = new THREE.MeshStandardMaterial({ color: 0x8a6d1f, metalness: 0.7, roughness: 0.45 });
const woodMat = new THREE.MeshStandardMaterial({ color: 0x4a3a30, roughness: 0.9 });

function clearBoardGroup() {
  if (!boardGroup) return;
  boardGroup.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
  });
  while (boardGroup.children.length) boardGroup.remove(boardGroup.children[0]);
  bellViews = [];
  listenerViews = [];
  gustViews = [];
}

function buildLevelView(level) {
  currentLevel = level;
  clearBoardGroup();
  const cols = level.rows[0].length;
  const rows = level.rows.length;
  squareMat.map = floorTexture(level.id * 7 + 3);
  squareMat.needsUpdate = true;

  // The square floor + a stone border.
  const floor = new THREE.Mesh(new THREE.BoxGeometry(cols * CELL + 0.8, 0.24, rows * CELL + 0.8), squareMat);
  floor.position.y = -0.12;
  floor.receiveShadow = true;
  boardGroup.add(floor);
  const border = new THREE.Mesh(
    new THREE.BoxGeometry(cols * CELL + 1.1, 0.1, rows * CELL + 1.1),
    new THREE.MeshStandardMaterial({ color: 0x3a3f47, roughness: 0.95 }),
  );
  border.position.y = -0.28;
  boardGroup.add(border);

  // Walls + gust cells.
  for (let y = 0; y < rows; y++) {
    for (let x = 0; x < cols; x++) {
      const kind = level.rows[y][x];
      const w = cellToWorld(x, y);
      if (kind === '#') {
        const wall = new THREE.Mesh(new THREE.BoxGeometry(CELL * 0.94, 1.5, CELL * 0.94), wallMat);
        wall.position.set(w.x, 0.75, w.z);
        wall.castShadow = true;
        wall.receiveShadow = true;
        boardGroup.add(wall);
        const cap = new THREE.Mesh(new THREE.BoxGeometry(CELL * 1.0, 0.16, CELL * 1.0), snowMatShared());
        cap.position.set(w.x, 1.56, w.z);
        boardGroup.add(cap);
      } else if (kind === '~') {
        const gust = new THREE.Mesh(new THREE.CircleGeometry(CELL * 0.46, 24), gustMat);
        gust.rotation.x = -Math.PI / 2;
        gust.position.set(w.x, 0.02, w.z);
        boardGroup.add(gust);
        // Swirling leaves mark the gust.
        const swirl = new THREE.Group();
        for (let i = 0; i < 7; i++) {
          const leaf = new THREE.Mesh(
            new THREE.PlaneGeometry(0.16, 0.1),
            new THREE.MeshBasicMaterial({ color: i % 2 ? 0xc9a227 : 0x7ba05b, side: THREE.DoubleSide, transparent: true, opacity: 0.9 }),
          );
          const a = (i / 7) * Math.PI * 2;
          leaf.position.set(Math.cos(a) * 0.4, 0.12 + (i % 3) * 0.12, Math.sin(a) * 0.4);
          leaf.rotation.set(0.4, a, 0.4);
          swirl.add(leaf);
        }
        swirl.position.set(w.x, 0, w.z);
        swirl.userData.spin = 0.8 + Math.random() * 0.4;
        boardGroup.add(swirl);
        gustViews.push(swirl);
      }
    }
  }

  // Bells: each on a brass stand above its cell, with a note
  // plaque and a facing arrow on the paving.
  for (const bell of level.bells) {
    const w = cellToWorld(bell.x, bell.y);
    const group = new THREE.Group();
    // Stand: two posts + a crossbeam.
    for (const dx of [-0.42, 0.42]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.07, 1.5, 8), standMat);
      post.position.set(dx, 0.75, 0);
      post.castShadow = true;
      group.add(post);
    }
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.0, 8), standMat);
    beam.rotation.z = Math.PI / 2;
    beam.position.y = 1.52;
    group.add(beam);
    // The bell hangs from the beam on a pivot (for the swing).
    const pivot = new THREE.Group();
    pivot.position.y = 1.52;
    const bellMesh = makeBellMesh(bell.note);
    bellMesh.position.y = -NOTE_SIZE[bell.note] * 1.02;
    pivot.add(bellMesh);
    group.add(pivot);
    // Note plaque above the bell.
    const plaque = new THREE.Mesh(
      new THREE.PlaneGeometry(0.62, 0.62),
      new THREE.MeshBasicMaterial({ map: noteTexture(bell.note), transparent: true, side: THREE.DoubleSide }),
    );
    plaque.position.y = 2.05;
    group.add(plaque);
    // Facing arrow on the paving: the direction the wave travels.
    // A dark slate underlay so the gold reads on the pale paving
    // (M5: the yellow-on-white contrast fix).
    const arrow = new THREE.Group();
    const under = new THREE.Mesh(
      new THREE.PlaneGeometry(0.52, 1.05),
      new THREE.MeshBasicMaterial({ color: 0x1a2027, transparent: true, opacity: 0.55 }),
    );
    under.rotation.x = -Math.PI / 2;
    under.position.set(0, 0.015, 0.32);
    arrow.add(under);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.02, 0.55), new THREE.MeshBasicMaterial({ color: 0xe8c85a }));
    shaft.position.z = 0.28;
    arrow.add(shaft);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.34, 4), new THREE.MeshBasicMaterial({ color: 0xe8c85a }));
    head.rotation.x = Math.PI / 2;
    head.position.z = 0.68;
    arrow.add(head);
    arrow.position.y = 0.03;
    arrow.rotation.y = { N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 }[bell.facing];
    group.add(arrow);
    group.position.set(w.x, 0, w.z);
    boardGroup.add(group);
    bellViews.push({ bell, group, pivot, bellMesh, plaque, arrow, swingT: 0, spent: false });
  }

  // Listeners: villagers with a note bubble and a deadline tick.
  const villagerColors = [0x7ba05b, 0xc96a5e, 0x4a6a8a, 0x8a6d9e, 0xb08954, 0x5e8a7a];
  level.listeners.forEach((listener, i) => {
    const w = cellToWorld(listener.x, listener.y);
    const group = new THREE.Group();
    const coat = villagerColors[i % villagerColors.length];
    const body = new THREE.Mesh(
      new THREE.ConeGeometry(0.34, 0.95, 10),
      new THREE.MeshStandardMaterial({ color: coat, roughness: 0.85 }),
    );
    body.position.y = 0.48;
    body.castShadow = true;
    group.add(body);
    const head = new THREE.Mesh(
      new THREE.SphereGeometry(0.2, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xe8c4a0, roughness: 0.7 }),
    );
    head.position.y = 1.12;
    head.castShadow = true;
    group.add(head);
    const hat = new THREE.Mesh(
      new THREE.ConeGeometry(0.24, 0.34, 10),
      new THREE.MeshStandardMaterial({ color: 0x2a2416, roughness: 0.9 }),
    );
    hat.position.y = 1.38;
    group.add(hat);
    // Note bubble: the note they wait for, and the deadline turn.
    // A chord listener shows both notes side by side — the bubble
    // is the chord's progress bar (heard notes light up).
    const isChord = !!listener.chord;
    const bubbleTex = isChord
      ? chordTexture(listenerNotes(listener), new Set())
      : noteTexture(listener.note, { size: 128, bg: '#efe6cf', ring: '#8a6d1f' });
    const bubble = new THREE.Mesh(
      new THREE.PlaneGeometry(isChord ? 1.0 : 0.66, isChord ? 0.5 : 0.66),
      new THREE.MeshBasicMaterial({ map: bubbleTex, transparent: true, side: THREE.DoubleSide }),
    );
    bubble.position.y = 1.95;
    group.add(bubble);
    // Deadline tick: a small brass ring that empties as the tune runs.
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.3, 0.035, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xe8c85a }),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.04;
    group.add(ring);
    // A carried lantern, dark until the listener hears their note
    // — then it lights, so the square visibly gathers light as the
    // tune completes (M5: world-visible progression in the 3D scene,
    // not just the listener board).
    const lantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.09, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.95 }),
    );
    lantern.position.set(0.42, 1.05, 0.1);
    lantern.visible = false;
    group.add(lantern);
    group.position.set(w.x, 0, w.z);
    boardGroup.add(group);
    listenerViews.push({ listener, group, body, bubble, bubbleTex, ring, lantern, gathered: false, walkT: 0, shakeT: 0, chordKey: '', home: new THREE.Vector3(w.x, 0, w.z) });
  });

  // Wind vane points at the level wind (or rests north when calm).
  if (windVane) {
    const dirAngle = { N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 }[level.wind || 'N'];
    windVane.rotation.y = dirAngle;
  }
  frameCamera();

  // Update world matrices NOW: the raycast for bell clicks reads
  // mesh.matrixWorld, which the renderer only refreshes on the next
  // frame. A fast click right after Play/replay would otherwise raycast
  // against identity matrices (bells tested at the origin) and miss —
  // under swiftshader the next frame can be seconds away.
  boardGroup.updateMatrixWorld(true);
}

let _snowMat = null;
function snowMatShared() {
  if (!_snowMat) _snowMat = new THREE.MeshStandardMaterial({ color: 0xc4beb0, roughness: 0.85 });
  return _snowMat;
}

// ------------------------------------------------------------------ particles
const particlePool = [];
function spawnBurst(x, y, z, count, color, speed = 1.6, size = 0.09) {
  for (let i = 0; i < count; i++) {
    let p = particlePool.find((q) => !q.active);
    if (!p) {
      if (particlePool.length >= 240) return;
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(size, 6, 5),
        new THREE.MeshBasicMaterial({ color, transparent: true }),
      );
      scene.add(mesh);
      p = { mesh, active: false, vel: new THREE.Vector3(), life: 0, maxLife: 1 };
      particlePool.push(p);
    }
    p.active = true;
    p.mesh.visible = true;
    p.mesh.material.color.setHex(color);
    p.mesh.position.set(x, y, z);
    const a = Math.random() * Math.PI * 2;
    const up = Math.random() * 1.4 + 0.6;
    p.vel.set(Math.cos(a) * speed * 0.6, up * speed * 0.6, Math.sin(a) * speed * 0.6);
    p.life = 0;
    p.maxLife = 0.5 + Math.random() * 0.5;
    p.mesh.scale.setScalar(1);
  }
}
function updateParticles(dt) {
  for (const p of particlePool) {
    if (!p.active) continue;
    p.life += dt;
    if (p.life >= p.maxLife) {
      p.active = false;
      p.mesh.visible = false;
      continue;
    }
    p.vel.y -= 2.4 * dt;
    p.mesh.position.addScaledVector(p.vel, dt);
    if (p.mesh.position.y < 0.03) p.mesh.position.y = 0.03;
    const k = 1 - p.life / p.maxLife;
    p.mesh.material.opacity = k;
    p.mesh.scale.setScalar(0.5 + k * 0.7);
  }
}

// ------------------------------------------------------------------ waves
// Animate the wave along its path: a golden arc rides cell to cell
// (~90ms per cell, so the whole wave reads in under a second),
// leaving a fading golden disc on each cell it crosses.
function startWaveAnimation(path, note) {
  if (!path || path.length === 0) return;
  state.wave = { path, note, t: 0, dur: Math.max(0.45, path.length * 0.09) };
  waveMesh.material.opacity = 0.95;
  waveMesh.material.color.setHex(0xf5b942);
  waveHead.material.opacity = 1;
}
function updateWave(dt) {
  if (!state.wave) return;
  const w = state.wave;
  w.t += dt;
  const k = Math.min(1, w.t / w.dur);
  const idx = Math.min(w.path.length - 1, Math.floor(k * w.path.length));
  const cell = w.path[idx];
  const wp = cellToWorld(cell.x, cell.y);
  waveMesh.position.set(wp.x, 0.12, wp.z);
  waveMesh.material.opacity = 0.95 * (1 - k * 0.5);
  // The head rides the front and pulses as the wave arrives.
  waveHead.position.set(wp.x, 0.22, wp.z);
  const pulse = 0.8 + 0.35 * Math.sin(w.t * 22);
  waveHead.scale.setScalar(Math.max(0.6, pulse));
  waveHead.material.opacity = 1 - k * 0.4;
  // Trail discs on crossed cells.
  if (w.lastIdx !== idx) {
    for (let i = (w.lastIdx === undefined ? 0 : w.lastIdx + 1); i <= idx; i++) {
      const c = w.path[i];
      const p = cellToWorld(c.x, c.y);
      const disc = new THREE.Mesh(
        new THREE.CircleGeometry(0.5, 20),
        new THREE.MeshBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0.7, side: THREE.DoubleSide }),
      );
      disc.rotation.x = -Math.PI / 2;
      disc.position.set(p.x, 0.03, p.z);
      scene.add(disc);
      waveTrail.push({ mesh: disc, life: 0 });
    }
    w.lastIdx = idx;
  }
  if (k >= 1) {
    state.wave = null;
    waveMesh.material.opacity = 0;
    waveHead.material.opacity = 0;
  }
}
function updateWaveTrail(dt) {
  for (let i = waveTrail.length - 1; i >= 0; i--) {
    const t = waveTrail[i];
    t.life += dt;
    t.mesh.material.opacity = Math.max(0, 0.7 - t.life * 0.75);
    if (t.life > 0.95) {
      scene.remove(t.mesh);
      t.mesh.geometry.dispose();
      t.mesh.material.dispose();
      waveTrail.splice(i, 1);
    }
  }
}
// Clear any in-flight wave when a new tune starts (restart / new level).
function clearWaveFx() {
  state.wave = null;
  if (waveMesh) waveMesh.material.opacity = 0;
  if (waveHead) waveHead.material.opacity = 0;
  for (const t of waveTrail) {
    scene.remove(t.mesh);
    t.mesh.geometry.dispose();
    t.mesh.material.dispose();
  }
  waveTrail.length = 0;
}

// ------------------------------------------------------------------ feedback
function addTrauma(amount) {
  state.trauma = Math.min(1, state.trauma + amount * (settings.shake / 100));
}
function hitStop(seconds) {
  state.hitStopUntil = Math.max(state.hitStopUntil, performance.now() + seconds * 1000);
}
function flash() {
  if (settings.reduceFlashing) return;
  const el = $('hit-flash');
  el.classList.add('on');
  setTimeout(() => el.classList.remove('on'), 110);
}
function toast(text, ms = 4000) {
  const el = $('hud-toast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
  $('sr-status').textContent = text;
}
// Hide the toast at once (a fresh tune must not inherit the last
// tune's words — the M3 live-playtest stale-toast finding).
function hideToast() {
  clearTimeout(toast._t);
  // M5: clear the text too — the M4 live playtest found the old
  // warning still sitting in the DOM after Try Again.
  $('hud-toast').textContent = '';
  $('hud-toast').classList.add('hidden');
}
// Deactivate every pooled particle (a win burst must not float
// into the next tune or the menu backdrop — M3 finding).
function clearParticles() {
  for (const p of particlePool) {
    p.active = false;
    p.mesh.visible = false;
  }
}
function popAt(screenX, screenY, text, kind = '') {
  const pops = $('pops');
  const el = document.createElement('div');
  el.className = 'pop ' + kind;
  el.textContent = text;
  el.style.left = screenX + 'px';
  el.style.top = screenY + 'px';
  pops.appendChild(el);
  // 2400ms: long enough to read (M5 — the M4 live playtest found
  // the 1500ms pops unreadable at browser-tooling latency), short
  // enough to stay a pop.
  setTimeout(() => el.remove(), 2400);
}
function screenOf(world) {
  const v = new THREE.Vector3(world.x, world.y, world.z).project(camera);
  return { x: (v.x * 0.5 + 0.5) * window.innerWidth, y: (-v.y * 0.5 + 0.5) * window.innerHeight };
}
function feelInfo() {
  return { trauma: state.trauma, hitStop: performance.now() < state.hitStopUntil, wave: !!state.wave, hover: state.hoverBellId, particles: particlePool.filter((p) => p.active).length };
}

// ------------------------------------------------------------------ game flow
function showScreen(name) {
  const ids = ['menu', 'levels', 'howto', 'settings', 'complete', 'gameover', 'pause'];
  for (const id of ids) $(id).classList.toggle('hidden', id !== name);
  state.screenStack = state.screenStack.filter((s) => s !== name);
  state.screenStack.push(name);
  const focusMap = {
    menu: 'btn-play', levels: 'btn-levels-back', howto: 'btn-howto-close',
    settings: 'btn-settings-close', complete: 'btn-next', gameover: 'btn-retry', pause: 'btn-resume',
  };
  const btn = $(focusMap[name]);
  if (btn) btn.focus();
  $('hud').classList.toggle('hidden', name === 'menu' || name === 'levels' || name === 'howto' || name === 'settings');
}
function closeTopScreen() {
  if (state.screenStack.length <= 1) return;
  state.screenStack.pop();
  const top = state.screenStack[state.screenStack.length - 1];
  if (state.phase === 'playing' && top === 'menu') { showScreen('pause'); return; }
  showScreen(top);
}

function startDemoLevel(id) {
  state.demo = true;
  state.demoLevel = id;
  const level = levelById(id);
  if (!level) return;
  state.run = startRun(id);
  state.levelId = id;
  buildLevelView(level);
  const sol = solve(level);
  state.demoPath = sol ? sol.path : [];
  state.demoIndex = 0;
  state.demoNextAt = performance.now() + 900;
  syncLevelView(true);
  $('hud').classList.add('hidden');
}

function startLevelById(id, opts = {}) {
  const level = levelById(id);
  if (!level) return false;
  if (id > save.unlocked && !opts.force) return false;
  state.demo = false;
  state.autopilot = false;
  state.run = startRun(id);
  state.levelId = id;
  state.runTime = 0;
  state.phase = 'playing';
  state.paused = false;
  state.hoverBellId = null;
  state.warnedDeadlines = new Set();
  state.warnedLastTurn = false;
  clearWaveFx();
  // A fresh tune starts clean: no stale toast, no leftover pops,
  // no win particles drifting in from the last tune (M3 findings).
  hideToast();
  $('pops').innerHTML = '';
  clearParticles();
  buildLevelView(level);
  buildBellButtons(level);
  syncLevelView(true);
  showScreen(null);
  $('hud').classList.remove('hidden');
  $('hud-hint').textContent = level.hint;
  updateHud();
  if (!opts.silent) SFX.click();
  startMusic();
  return true;
}

function doRing(bellId, via) {
  if (!state.run || state.phase !== 'playing' || state.demo) return false;
  ensureAudio();
  const bell = state.run.level.bells.find((b) => b.id === bellId);
  if (!bell) return false;
  const ok = act(state.run, { type: 'ring', bell: bellId });
  if (!ok) {
    const reason = state.run.deniedReason || 'none';
    SFX.denied();
    addTrauma(0.08);
    state.lastDenialAt = performance.now();
    toast(`${DENIED_TITLE[reason] || 'Cannot ring'} — ${DENIED_TEXT[reason] || DENIED_TEXT.none}`);
    const view = bellViews.find((v) => v.bell.id === bellId);
    if (view) {
      const s = screenOf(new THREE.Vector3(view.group.position.x, 2.2, view.group.position.z));
      popAt(s.x - 30, s.y - 20, DENIED_TITLE[reason] || 'Cannot ring', 'bad');
    }
    // The brass button shakes its head too — the denial reads on
    // both the bell and the button.
    const btn = document.querySelector(`.bell-btn[data-bell="${bellId}"]`);
    if (btn) {
      btn.classList.remove('denied');
      void btn.offsetWidth; // restart the shake animation
      btn.classList.add('denied');
      setTimeout(() => btn.classList.remove('denied'), 350);
    }
    syncLevelView();
    return false;
  }
  const ev = state.run.lastEvent;
  const view = bellViews.find((v) => v.bell.id === bellId);
  if (view) {
    view.swingT = 0.0001; // start the swing
    view.spent = true;
    const s = screenOf(new THREE.Vector3(view.group.position.x, 2.2, view.group.position.z));
    popAt(s.x - 10, s.y - 30, bell.note, '');
  }
  SFX.ring(bell.note);
  addTrauma(0.16);
  if (ev && ev.path && ev.path.length) {
    // An echo wave's path starts at the wall it bounced off —
    // prepend the bell's cell so the animation shows the whole
    // journey (bell, stone, and back) instead of starting at the wall.
    const animPath = (ev.bounces && ev.bounces.length)
      ? [{ x: bell.x, y: bell.y }, ...ev.path]
      : ev.path;
    startWaveAnimation(animPath, bell.note);
    const first = animPath[0];
    const wp = cellToWorld(first.x, first.y);
    spawnBurst(wp.x, 0.4, wp.z, 6, 0xf5b942, 1.2, 0.08);
  }
  // Gust bend: the wave turns where it crosses a gust cell — mark
  // the bend so the wind reads, don't just whoosh.
  const grid = state.run.grid;
  const bendCell = ev && ev.path && ev.path.find((c) => grid.cells[c.y * grid.cols + c.x].kind === '~');
  if (bendCell) {
    SFX.gust();
    const bp = cellToWorld(bendCell.x, bendCell.y);
    spawnBurst(bp.x, 0.5, bp.z, 8, 0x9fb0cc, 1.4, 0.09);
    const bs = screenOf(new THREE.Vector3(bp.x, 0.8, bp.z));
    popAt(bs.x - 40, bs.y - 30, 'Wind bends the wave', '');
  }
  // Echo: the wave hit stone head-on and came back. Mark the
  // wall it bounced off, so the return leg reads as an echo —
  // not as a second wave from nowhere.
  if (ev && ev.bounces && ev.bounces.length) {
    SFX.echo();
    addTrauma(0.12);
    for (const b of ev.bounces) {
      const bp = cellToWorld(b.x, b.y);
      spawnBurst(bp.x, 0.9, bp.z, 10, 0x9fb0cc, 1.5, 0.09);
      const bs = screenOf(new THREE.Vector3(bp.x, 1.0, bp.z));
      popAt(bs.x - 44, bs.y - 30, 'Echo off the stone!', '');
    }
  }
  // Wrong note: the wave reached a listener who wanted another
  // note and was swallowed. Name them, show it, sound it — a
  // wasted ring must never look like nothing happened. (A chord
  // note that lands is NOT a wrong note — it is progress, and
  // the chord block below handles it.)
  if (ev && ev.reached && ev.reached.length && (!ev.satisfied || !ev.satisfied.length) && !ev.chordPartial) {
    const absorbed = state.run.level.listeners.find((l) => l.id === ev.reached[0]);
    const lv = absorbed && listenerViews.find((v) => v.listener.id === absorbed.id);
    if (lv) {
      lv.shakeT = 0.0001;
      const wp = new THREE.Vector3(lv.group.position.x, 1.2, lv.group.position.z);
      spawnBurst(wp.x, 1.2, wp.z, 10, 0xc96a5e, 1.4, 0.09);
      const s = screenOf(wp);
      popAt(s.x - 30, s.y - 40, 'Wrong note!', 'bad');
    }
    if (absorbed) {
      toast(`${absorbed.name} wanted ${wantedText(absorbed)} — the ${bell.note} wave was swallowed.`);
    }
    SFX.wrong();
    addTrauma(0.18);
  }
  // Chord progress: one note of the chord landed, but the chord
  // is not complete. Name what is still missing — the bubble
  // shows it too. This is progress, not a wrong note.
  if (ev && ev.chordPartial) {
    const cp = ev.chordPartial;
    const listener = state.run.level.listeners.find((l) => l.id === cp.listener);
    const missing = cp.chord.filter((n) => !cp.heard.includes(n));
    if (listener && missing.length) {
      SFX.chord(bell.note);
      addTrauma(0.12);
      const lv = listenerViews.find((v) => v.listener.id === cp.listener);
      if (lv) {
        const s = screenOf(new THREE.Vector3(lv.group.position.x, 1.9, lv.group.position.z));
        popAt(s.x - 44, s.y - 40, `${bell.note} heard — ${missing.join(' + ')} to go`, 'good');
      }
    }
  }
  // The wave faded past the square unheard.
  if (ev && (!ev.reached || !ev.reached.length) && (!ev.satisfied || !ev.satisfied.length)) {
    SFX.miss();
    addTrauma(0.06);
    toast('The wave faded past the square — no listener heard it.');
    if (ev.path && ev.path.length) {
      const last = ev.path[ev.path.length - 1];
      const lp = cellToWorld(last.x, last.y);
      const s = screenOf(new THREE.Vector3(lp.x, 0.8, lp.z));
      popAt(s.x - 34, s.y - 30, 'No one heard it', 'bad');
    }
  }
  if (ev && ev.satisfied && ev.satisfied.length) {
    for (const lid of ev.satisfied) {
      const lv = listenerViews.find((v) => v.listener.id === lid);
      if (lv) {
        const wp = new THREE.Vector3(lv.group.position.x, 1.2, lv.group.position.z);
        spawnBurst(wp.x, 1.2, wp.z, 14, 0xe8c85a, 1.8, 0.1);
        const s = screenOf(wp);
        popAt(s.x - 24, s.y - 40, 'Heard! +300', 'good');
      }
    }
    SFX.satisfied(bell.note);
    addTrauma(0.3);
    hitStop(0.05);
    flash();
  }
  syncLevelView();
  // The update right after a ring suppresses the deadline/last-turn
  // warnings: the ring's own toast (wrong note, nobody heard, ...)
  // must be readable first. The warnings fire on the next periodic
  // HUD tick instead (within a second), still once per tune.
  updateHud(true);
  // The listener board pulses on the pip that just flipped.
  if (ev && ev.satisfied && ev.satisfied.length) {
    for (const lid of ev.satisfied) {
      const pip = document.querySelector(`.listener-pip[data-listener="${lid}"]`);
      if (pip) pip.classList.add('pulse');
    }
  }
  checkRunEnd();
  return true;
}

function doWait() {
  if (!state.run || state.phase !== 'playing' || state.demo) return false;
  ensureAudio();
  act(state.run, { type: 'wait' });
  SFX.click();
  syncLevelView();
  updateHud();
  checkRunEnd();
  return true;
}

function checkRunEnd() {
  const run = state.run;
  if (!run || run.phase === 'playing') return;
  if (run.phase === 'won') {
    state.phase = 'complete';
    const rank = rankFor(run);
    const best = save.best[run.level.id];
    const isBest = !best || run.score > best.score;
    if (isBest) save.best[run.level.id] = { score: run.score, rank };
    if (run.level.id < LEVELS.length && save.unlocked < run.level.id + 1) {
      save.unlocked = run.level.id + 1;
    }
    persistSave();
    SFX.win();
    addTrauma(0.55);
    hitStop(0.12);
    flash();
    const parts = run.scoreParts;
    $('complete-score').textContent = `Score ${run.score}`;
    $('complete-parts').textContent = `Clear 1000 · listeners ${parts.listeners} · turns spare ${parts.spare}`;
    $('complete-detail').textContent =
      `Every listener heard their note in ${run.turn} rings (par ${run.level.par}).` +
      (run.level.id < LEVELS.length ? ` Tower ${run.level.id + 1} is unlocked.` : ' That was the last tower.');
    $('complete-rank').textContent = `Rank ${rank}${isBest ? ' — a new best!' : ` · best ${best.score} (Rank ${best.rank})`}`;
    $('btn-next').textContent = run.level.id < LEVELS.length ? 'Next Tower' : 'Main Menu';
    hideToast();
    showScreen('complete');
  } else {
    state.phase = 'gameover';
    SFX.lose();
    addTrauma(0.4);
    const reason = run.failReason === 'late'
      ? `A listener's deadline passed unheard — the tune moved on without them.`
      : `The turn budget ran out with listeners still waiting.`;
    $('gameover-detail').textContent = `${reason} ${listenersDone(run)} of ${run.level.listeners.length} listeners heard their note. Restart is instant.`;
    hideToast();
    showScreen('gameover');
  }
  updateHud();
}

function restartLevel() {
  if (!state.run) return;
  ensureAudio();
  SFX.click();
  startLevelById(state.levelId, { silent: true });
}

function syncLevelView(instant = false) {
  const run = state.run;
  if (!run) return;
  for (const view of bellViews) {
    view.spent = run.spent.has(view.bell.id);
    view.plaque.material.opacity = view.spent ? 0.35 : 1;
    view.plaque.material.transparent = true;
  }
  for (const lv of listenerViews) {
    const done = run.satisfied.has(lv.listener.id);
    if (done && !lv.gathered) {
      lv.gathered = true;
      lv.walkT = 0.0001;
      // The lantern lights as they gather: warm light in the
      // square, not just a pip on the board (M5).
      lv.lantern.visible = true;
      lv.body.material.emissive.setHex(0x2a1f08);
      // The bubble becomes a golden check: the note is heard.
      // A chord bubble is wide (two notes); swap it back to the
      // square check so the mark stays round.
      if (lv.listener.chord) {
        lv.bubble.geometry.dispose();
        lv.bubble.geometry = new THREE.PlaneGeometry(0.66, 0.66);
      }
      lv.bubble.material.map = noteTexture('✓', { size: 128, bg: '#7ba05b', ring: '#4a6a3a', fg: '#f4f1e8' });
      lv.bubble.material.needsUpdate = true;
    }
    // A chord listener's bubble is its progress bar: redraw it
    // when a new chord note lands (heard notes light up).
    if (!done && lv.listener.chord) {
      const heard = run.heard[lv.listener.id] || new Set();
      const key = [...heard].sort().join('');
      if (key !== lv.chordKey) {
        lv.chordKey = key;
        lv.bubble.material.map = chordTexture(listenerNotes(lv.listener), heard);
        lv.bubble.material.needsUpdate = true;
      }
    }
    const due = lv.listener.deadline - run.turn;
    lv.ring.material.color.setHex(done ? 0x7ba05b : due <= 1 ? 0xc96a5e : 0xe8c85a);
  }
  for (const view of bellViews) {
    const btn = document.querySelector(`.bell-btn[data-bell="${view.bell.id}"]`);
    if (btn) btn.classList.toggle('spent', view.spent);
  }
}

function updateHud(suppressWarnings = false) {
  const run = state.run;
  if (!run) return;
  const level = run.level;
  $('hud-level').textContent = `Tower ${level.id} — ${level.name}`;
  const mins = Math.floor(state.runTime / 60);
  const secs = Math.floor(state.runTime % 60).toString().padStart(2, '0');
  $('hud-time').textContent = `Time ${mins}:${secs}`;
  // Live score: 300 per listener already heard (the clear bonus and
  // spare-turn bonus land only on a win, so mid-play this is the
  // running total — the M1 "mid-play score" item).
  $('hud-score').textContent = `Score ${run.phase === 'won' ? run.score : 300 * run.satisfied.size}`;
  $('hud-score').title = '300 per listener heard · 1000 for clearing · 50 per turn spare';
  $('hud-actions').textContent = `Rings ${run.turn} · par ${level.par}`;
  const left = level.budget - run.turn;
  $('hud-turns').textContent = `TURNS ${left}`;
  $('hud-turns-fill').style.width = `${Math.max(0, (left / level.budget) * 100)}%`;
  // Listener board: note + deadline per villager. A chord
  // listener shows both notes; a half-heard chord reads as
  // partial (the pip's title names the notes already heard).
  const pips = $('hud-listeners-pips');
  pips.innerHTML = '';
  for (const l of level.listeners) {
    const done = run.satisfied.has(l.id);
    const due = l.deadline - run.turn;
    const heard = run.heard[l.id] ? [...run.heard[l.id]] : [];
    const partial = !!l.chord && !done && heard.length > 0;
    const span = document.createElement('span');
    span.className = 'listener-pip' + (done ? ' done' : due <= 1 ? ' late' : '') + (partial ? ' partial' : '');
    span.dataset.listener = l.id;
    span.title = done ? `${l.name} heard their ${wantedText(l)}` : `${l.name} waits for ${wantedText(l)}${partial ? ` (heard ${heard.join(', ')})` : ''}, by turn ${l.deadline}`;
    span.innerHTML = `<span class="note">${done ? '✓' : wantedText(l)}</span> ${l.name} <span class="due">${done ? 'heard' : 'by ' + l.deadline}</span>`;
    pips.appendChild(span);
    // Deadline explanation, at the moment it matters: the first
    // time a listener is one turn from their deadline, say so —
    // once per listener per tune, never an oracle (it names the
    // listener and their deadline, not the bell to ring). Suppressed
    // on the update right after a ring, so the ring's own toast
    // is readable first.
    if (!suppressWarnings && !done && due === 1 && run.phase === 'playing' && !state.warnedDeadlines.has(l.id)) {
      state.warnedDeadlines.add(l.id);
      toast(`${l.name} must hear ${wantedText(l)} by turn ${l.deadline} — one turn left!`);
      const lv = listenerViews.find((v) => v.listener.id === l.id);
      if (lv) {
        const s = screenOf(new THREE.Vector3(lv.group.position.x, 1.9, lv.group.position.z));
        popAt(s.x - 30, s.y - 30, `by turn ${l.deadline}!`, 'bad');
      }
    }
  }
  // Tune end: one turn left in the budget (same suppression as
  // the deadline warnings — the ring's toast reads first).
  if (!suppressWarnings && run.phase === 'playing' && left === 1 && !state.warnedLastTurn) {
    state.warnedLastTurn = true;
    toast('One turn left — the tune ends after the next ring.');
  }
  // Wind vane readout + wind gauge: the direction, how many
  // gust cells the square holds, and how many have bent a wave
  // this tune (state, not an oracle — the gusts keep working).
  const wind = level.wind;
  const gustTotal = countGusts(level);
  const gustBent = run.gustsBent ? run.gustsBent.size : 0;
  $('hud-wind-vane').textContent = wind
    ? { N: '↑ N', E: '→ E', S: '↓ S', W: '← W' }[wind] + (gustTotal ? ` · gusts ${gustBent}/${gustTotal}` : ' · gust')
    : 'calm';
  $('hud-wind-vane').title = wind
    ? `Wind ${wind} — ${gustBent} of ${gustTotal} gust cell${gustTotal === 1 ? '' : 's'} has bent a wave this tune`
    : 'No wind on this tower';
  const gaugeFill = $('hud-wind-gauge-fill');
  if (gaugeFill) gaugeFill.style.width = gustTotal ? `${(gustBent / gustTotal) * 100}%` : '0%';
  // Best line on the menu.
  const best = save.best[level.id];
  $('menu-best').textContent = best ? `Tower ${level.id} best: ${best.score} (Rank ${best.rank})` : '';
}

function buildBellButtons(level) {
  const wrap = $('bell-buttons');
  wrap.innerHTML = '';
  const keyFor = (i) => (i < 9 ? String(i + 1) : i === 9 ? '0' : '');
  level.bells.forEach((bell, i) => {
    const btn = document.createElement('button');
    btn.className = 'bell-btn';
    btn.type = 'button';
    btn.dataset.bell = bell.id;
    btn.setAttribute('aria-label', `Ring the ${bell.note} bell`);
    const key = keyFor(i);
    btn.innerHTML = `${bell.note}${key ? `<span class="key">${key}</span>` : ''}`;
    btn.addEventListener('click', () => doRing(bell.id, 'button'));
    // Hover link: hovering a brass button lights up its bell in
    // the tower (and vice versa) — the button and the bell are
    // the same instrument.
    btn.addEventListener('mouseenter', () => setHoverBell(bell.id));
    btn.addEventListener('mouseleave', () => setHoverBell(null));
    btn.addEventListener('focus', () => setHoverBell(bell.id));
    btn.addEventListener('blur', () => setHoverBell(null));
    wrap.appendChild(btn);
  });
}

// One hover state for both directions: the button row and the 3D
// tower share it, so either side lights the other.
function setHoverBell(bellId) {
  if (state.hoverBellId === bellId) return;
  state.hoverBellId = bellId;
  for (const btn of document.querySelectorAll('.bell-btn')) {
    btn.classList.toggle('hover', btn.dataset.bell === bellId);
  }
}
function onPointerMove(ev) {
  if (!renderer || state.phase !== 'playing') return;
  state.pointerX = ev.clientX;
  state.pointerY = ev.clientY;
  state.pointerDirty = true;
}
// Once per frame at most, raycast the last pointer position and
// mirror the hovered bell onto its button.
function updateHover() {
  if (!state.pointerDirty || !renderer || !bellViews.length) return;
  state.pointerDirty = false;
  const view = pointerToBell({ clientX: state.pointerX, clientY: state.pointerY });
  setHoverBell(view ? view.bell.id : null);
}

function buildLevelGrid() {
  const grid = $('level-grid');
  grid.innerHTML = '';
  for (const level of LEVELS) {
    const locked = level.id > save.unlocked;
    const best = save.best[level.id];
    const card = document.createElement('button');
    card.className = 'track-card';
    card.type = 'button';
    card.disabled = locked;
    card.innerHTML =
      `<span class="t-name">Tower ${level.id} — ${level.name}</span>` +
      `<span class="t-meta">${level.listeners.length} listeners · par ${level.par} · ${level.wind ? 'wind ' + level.wind : 'calm'}</span>` +
      `<span class="t-rank">${locked ? '🔒 locked — clear the previous tower' : best ? `Best ${best.score} · Rank ${best.rank}` : 'Not yet rung'}</span>`;
    card.addEventListener('click', () => { SFX.click(); startLevelById(level.id); });
    grid.appendChild(card);
  }
  $('levels-hint').textContent = `Unlocked: ${save.unlocked} of ${LEVELS.length} towers.`;
}

// ------------------------------------------------------------------ input
function pointerToBell(ev) {
  if (!renderer || !bellViews.length) return null;
  const rect = renderer.domElement.getBoundingClientRect();
  pointerNdc.set(
    ((ev.clientX - rect.left) / rect.width) * 2 - 1,
    -((ev.clientY - rect.top) / rect.height) * 2 + 1,
  );
  bellRaycaster.setFromCamera(pointerNdc, camera);
  const meshes = [];
  for (const v of bellViews) {
    v.group.traverse((o) => { if (o.isMesh) meshes.push(o); });
  }
  const hits = bellRaycaster.intersectObjects(meshes, false);
  if (!hits.length) return null;
  // Walk up from the hit mesh to its bell view.
  let obj = hits[0].object;
  while (obj) {
    const view = bellViews.find((v) => v.group === obj || v.pivot === obj);
    if (view) return view;
    obj = obj.parent;
  }
  return null;
}

function onPointerDown(ev) {
  if (state.phase !== 'playing' || state.demo) return;
  ensureAudio();
  const view = pointerToBell(ev);
  if (view) doRing(view.bell.id, 'canvas');
}

function onKeyDown(ev) {
  if (ev.repeat) return;
  const tag = (ev.target && ev.target.tagName) || '';
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  const k = ev.key;
  if (k === 'Escape') {
    if (state.phase === 'playing') { pauseGame(); return; }
    closeTopScreen();
    return;
  }
  if (state.phase === 'menu' && (k === 'Enter' || k === ' ')) {
    startLevelById(Math.min(save.unlocked, urlTower || 1) || 1);
    return;
  }
  if (state.phase === 'playing') {
    if (k === 'p' || k === 'P') { pauseGame(); return; }
    if (k === 'm' || k === 'M') { toggleMute(); return; }
    if (k === 'r' || k === 'R') { restartLevel(); return; }
    if (k === ' ') { ev.preventDefault(); doWait(); return; }
    const idx = k === '0' ? 9 : Number(k) - 1;
    if (Number.isInteger(idx) && idx >= 0 && state.run && state.run.level.bells[idx]) {
      doRing(state.run.level.bells[idx].id, 'key');
    }
  } else if (state.phase === 'pause' && (k === 'p' || k === 'P' || k === 'Enter')) {
    resumeGame();
  } else if (state.phase === 'complete' || state.phase === 'gameover') {
    // R restarts from the win/lose panels too (M5: the M4 live
    // playtest found R did nothing on the win panel).
    if (k === 'r' || k === 'R') { restartLevel(); return; }
    if (k === 'Enter') {
      if (state.phase === 'complete') nextLevel();
      else restartLevel();
    }
  }
}

function pauseGame() {
  if (state.phase !== 'playing') return;
  state.phase = 'pause';
  state.paused = true;
  showScreen('pause');
}
function resumeGame() {
  if (state.phase !== 'pause') return;
  state.phase = 'playing';
  state.paused = false;
  showScreen(null);
  $('hud').classList.remove('hidden');
}
function nextLevel() {
  const next = state.levelId + 1;
  if (next <= LEVELS.length && next <= save.unlocked) startLevelById(next);
  else toMenu();
}
function toMenu() {
  state.phase = 'menu';
  state.run = null;
  state.demo = false;
  stopMusic();
  hideToast();
  clearParticles();
  buildLevelGrid();
  updateHud();
  showScreen('menu');
  startDemoLevel(state.demoLevel || 1);
}
function toggleMute() {
  settings.music = !settings.music;
  settings.sfx = settings.music;
  musicOn = settings.music;
  sfxOn = settings.sfx;
  persistSave();
  syncMuteButtons();
  if (musicOn) startMusic(); else stopMusic();
}
function syncMuteButtons() {
  const label = settings.music ? 'Sound: On' : 'Sound: Off';
  $('btn-mute-menu').textContent = label;
  $('btn-mute-hud').textContent = label;
  $('btn-mute-pause').textContent = label;
}

// ------------------------------------------------------------------ demo + autopilot
function updateDemo(now) {
  if (!state.demo || !state.run) return;
  if (now < state.demoNextAt) return;
  state.demoNextAt = now + 700;
  if (state.demoIndex < state.demoPath.length && state.run.phase === 'playing') {
    const mv = state.demoPath[state.demoIndex++];
    const ok = act(state.run, mv);
    if (ok) {
      const ev = state.run.lastEvent;
      const view = bellViews.find((v) => v.bell.id === mv.bell);
      if (view) { view.swingT = 0.0001; view.spent = true; }
      if (ev && ev.path && ev.path.length) startWaveAnimation(ev.path, ev.note);
      // Satisfied listeners gather via syncLevelView below — it
      // lights their lanterns too (M5); don't pre-set gathered
      // here or the lantern branch never fires.
      syncLevelView();
    }
  } else {
    const next = (state.demoLevel % LEVELS.length) + 1;
    startDemoLevel(next);
  }
}

function updateAutopilot(now) {
  if (!state.autopilot || !state.run) return;
  if (now < state.autoNextAt) return;
  if (state.autoIndex >= state.autoPath.length) {
    state.autopilot = false;
    return;
  }
  const mv = state.autoPath[state.autoIndex++];
  state.autoNextAt = now + 420;
  doRing(mv.bell, 'autopilot');
}

// ------------------------------------------------------------------ animate
let lastT = performance.now();
let fpsTimer = 0;
function animate(now) {
  requestAnimationFrame(animate);
  const rawDt = Math.min(0.1, (now - lastT) / 1000 || 0.016);
  lastT = now;
  const dt = now < state.hitStopUntil ? 0 : rawDt;
  if (state.run && state.phase === 'playing' && !state.demo) state.runTime += rawDt;

  updateDemo(now);
  updateAutopilot(now);
  updateHover();
  updateWave(dt);
  updateWaveTrail(dt);
  updateParticles(dt);

  // Bell swings: a pendulum decay after each ring.
  for (const view of bellViews) {
    if (view.swingT > 0) {
      view.swingT += dt;
      const t = view.swingT;
      view.pivot.rotation.z = Math.sin(t * 9) * 0.32 * Math.exp(-t * 2.2);
      if (t > 2.4) { view.swingT = 0; view.pivot.rotation.z = 0; }
    }
    // Spent bells sit a little lower, their plaque dimmed.
    const targetY = view.spent ? -0.06 : 0;
    view.pivot.position.y += (1.52 + targetY - view.pivot.position.y) * Math.min(1, dt * 6);
    // Hover link: the hovered bell's plaque grows and its facing
    // arrow brightens, so the button and the bell read as one.
    const hovered = state.hoverBellId === view.bell.id;
    const targetScale = hovered ? 1.35 : 1;
    const s = view.plaque.scale.x + (targetScale - view.plaque.scale.x) * Math.min(1, dt * 10);
    view.plaque.scale.setScalar(s);
    for (const part of view.arrow.children) {
      part.material.color.setHex(hovered ? 0xffe9a8 : 0xe8c85a);
    }
  }
  // Gust swirls spin; plaques always face the camera.
  for (const swirl of gustViews) swirl.rotation.y += dt * swirl.userData.spin;
  for (const view of bellViews) {
    view.plaque.lookAt(camera.position);
  }
  for (const lv of listenerViews) {
    lv.bubble.lookAt(camera.position);
    // Wrong-note shake: the listener shakes their head at the
    // swallowed wave, then settles.
    if (lv.shakeT > 0) {
      lv.shakeT += dt;
      const t = lv.shakeT;
      lv.group.rotation.z = Math.sin(t * 28) * 0.09 * Math.exp(-t * 5);
      if (t > 0.6) { lv.shakeT = 0; lv.group.rotation.z = 0; }
    }
    // Satisfied listeners walk to the gathering spot by the tower.
    if (lv.gathered && lv.walkT > 0) {
      lv.walkT += dt;
      const k = Math.min(1, lv.walkT / 1.1);
      const ease = 1 - Math.pow(1 - k, 3);
      const target = GATHER_SPOT.clone().add(new THREE.Vector3((lv.listener.x - 3) * 0.5, 0, (lv.listener.y - 2) * 0.4));
      lv.group.position.lerpVectors(lv.home, target, ease);
      lv.group.position.y = Math.abs(Math.sin(k * Math.PI * 3)) * 0.08;
      if (k >= 1) { lv.walkT = 0; lv.group.position.y = 0; }
    }
  }
  // Leaves ride the wind; calm air lets them drift down slowly.
  const wind = currentLevel && currentLevel.wind;
  const windVec = wind ? { N: [0, -1], E: [1, 0], S: [0, 1], W: [-1, 0] }[wind] : [0, 0];
  for (const leaf of leafPool) {
    const u = leaf.userData;
    leaf.position.x += windVec[0] * u.speed * dt * 2.2;
    leaf.position.z += windVec[1] * u.speed * dt * 2.2;
    leaf.position.y += Math.sin(now * 0.001 + u.phase) * 0.12 * dt + (wind ? 0 : -0.05 * dt);
    leaf.rotation.x += u.spin * dt;
    leaf.rotation.y += u.spin * 0.7 * dt;
    if (leaf.position.x > 8 || leaf.position.x < -8 || leaf.position.z > 7 || leaf.position.z < -7 || leaf.position.y < 0.15) {
      leaf.position.set((Math.random() - 0.5) * 14, 0.3 + Math.random() * 2.4, (Math.random() - 0.5) * 11);
    }
  }
  // Camera: trauma shake decays in real time, never moves colliders.
  if (camera) {
    state.trauma = Math.max(0, state.trauma - rawDt * 1.4);
    const shake = state.trauma * state.trauma;
    camera.position.copy(camBase);
    if (shake > 0.0005) {
      camera.position.x += (Math.random() - 0.5) * shake * 0.5;
      camera.position.y += (Math.random() - 0.5) * shake * 0.35;
    }
    camera.lookAt(camTarget);
  }
  // FPS sampling for the settings readout.
  fpsSamples.push(1 / Math.max(rawDt, 0.001));
  if (fpsSamples.length > 60) fpsSamples.shift();
  fpsTimer += rawDt;
  if (fpsTimer > 1) {
    fpsTimer = 0;
    const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
    $('perf-readout').textContent = `Performance: ${Math.round(avg)} fps`;
    if (state.run && state.phase === 'playing') updateHud();
  }

  if (composer) composer.render();
  else if (renderer) renderer.render(scene, camera);
}

// ------------------------------------------------------------------ test hook
window.__carillon = {
  version: VERSION,
  levels() { return LEVELS.map((l) => ({ id: l.id, name: l.name, par: l.par, budget: l.budget })); },
  info() {
    const run = state.run;
    const base = {
      levelId: state.levelId,
      phase: state.phase,
      demo: state.demo,
      run: run ? {
        turn: run.turn, phase: run.phase, failReason: run.failReason,
        score: run.score, scoreParts: { ...run.scoreParts },
        bells: run.level.bells.map((b) => ({ id: b.id, note: b.note, x: b.x, y: b.y, facing: b.facing, spent: run.spent.has(b.id) })),
        listeners: run.level.listeners.map((l) => ({ id: l.id, name: l.name, note: l.note, x: l.x, y: l.y, deadline: l.deadline, done: run.satisfied.has(l.id), chord: l.chord || null, heard: [...(run.heard[l.id] || [])] })),
        deniedReason: run.deniedReason,
        lastEvent: run.lastEvent,
        wind: run.level.wind,
        echo: run.level.echo,
        gusts: { total: countGusts(run.level), bent: run.gustsBent ? run.gustsBent.size : 0 },
      } : null,
    };
    if (run) {
      Object.assign(base, {
        turn: run.turn, turnsLeft: run.level.budget - run.turn,
        failReason: run.failReason, score: run.score,
        par: run.level.par, budget: run.level.budget,
        deniedReason: run.deniedReason,
        listeners: base.run.listeners,
        bells: base.run.bells,
      });
    }
    return base;
  },
  state: {
    get phase() { return state.phase; },
    get demo() { return state.demo; },
    get levelId() { return state.levelId; },
    get demoLevel() { return state.demoLevel; },
    get screenStack() { return [...state.screenStack]; },
  },
  ring(bellId) { return doRing(bellId, 'hook'); },
  // M5 hook: 3D listener views — gathered state + lantern, for
  // the render check's world-visible-progression assertion.
  views() {
    return listenerViews.map((lv) => ({ id: lv.listener.id, gathered: lv.gathered, lantern: lv.lantern ? lv.lantern.visible : false }));
  },
  wait() { return doWait(); },
  startLevel(id) { return startLevelById(id); },
  solution(id) {
    const level = levelById(id);
    if (!level) return null;
    const sol = solve(level);
    return sol ? { turns: sol.turns, path: sol.path } : null;
  },
  autopilot(id) {
    const level = levelById(id);
    if (!level) return false;
    startLevelById(id);
    const sol = solve(level);
    if (!sol) return false;
    state.autopilot = true;
    state.autoPath = sol.path;
    state.autoIndex = 0;
    state.autoNextAt = performance.now() + 350;
    return true;
  },
  save: {
    get data() { return JSON.parse(JSON.stringify(save)); },
    get settings() { return JSON.parse(JSON.stringify(save.settings)); },
    get unlocked() { return save.unlocked; },
    get best() { return JSON.parse(JSON.stringify(save.best)); },
  },
  feel() { return feelInfo(); },
  audio() { return audioInfo(); },
  bellScreen(id) {
    const view = bellViews.find((v) => v.bell.id === id);
    if (!view || !camera) return null;
    return screenOf(new THREE.Vector3(view.group.position.x, 1.0, view.group.position.z));
  },
  cellScreen(x, y) {
    const w = cellToWorld(x, y);
    return screenOf(new THREE.Vector3(w.x, 0.4, w.z));
  },
  setShake(v) { settings.shake = Math.round(v * 100); persistSave(); },
  setFlash(v) { settings.reduceFlashing = v; persistSave(); document.body.classList.toggle('reduce-flashing', !!v); },
  setMusic(v) { settings.music = v; musicOn = v; if (v) startMusic(); else stopMusic(); persistSave(); syncMuteButtons(); },
  setTextSize(v) {
    settings.textSize = v; persistSave();
    document.body.classList.toggle('text-large', v === 'large');
    document.body.classList.toggle('text-xlarge', v === 'xlarge');
  },
  setContrast(v) { settings.contrast = v; persistSave(); document.body.classList.toggle('high-contrast', !!v); },
};

// ------------------------------------------------------------------ init
function applySettings() {
  document.body.classList.toggle('reduce-flashing', !!settings.reduceFlashing);
  document.body.classList.toggle('text-large', settings.textSize === 'large');
  document.body.classList.toggle('text-xlarge', settings.textSize === 'xlarge');
  document.body.classList.toggle('high-contrast', !!settings.contrast);
  $('volume-range').value = settings.volume;
  $('volume-value').textContent = `${settings.volume}%`;
  $('shake-range').value = settings.shake;
  $('shake-value').textContent = `${settings.shake}%`;
  $('music-toggle').checked = settings.music !== false;
  $('sfx-toggle').checked = settings.sfx !== false;
  $('reduce-flashing').checked = !!settings.reduceFlashing;
  $('text-size-select').value = settings.textSize;
  $('high-contrast-toggle').checked = !!settings.contrast;
  syncMuteButtons();
}

function bindUi() {
  $('btn-play').addEventListener('click', () => {
    ensureAudio();
    SFX.click();
    startLevelById(Math.min(save.unlocked, urlTower || 1) || 1);
  });
  $('btn-levels').addEventListener('click', () => { SFX.click(); buildLevelGrid(); showScreen('levels'); });
  $('btn-levels-back').addEventListener('click', () => { SFX.click(); showScreen('menu'); });
  $('btn-howto').addEventListener('click', () => { SFX.click(); showScreen('howto'); });
  $('btn-howto-close').addEventListener('click', () => { SFX.click(); showScreen('menu'); });
  $('btn-settings').addEventListener('click', () => { SFX.click(); showScreen('settings'); });
  $('btn-settings-close').addEventListener('click', () => { SFX.click(); showScreen(state.phase === 'playing' ? 'pause' : 'menu'); });
  $('btn-next').addEventListener('click', () => { SFX.click(); nextLevel(); });
  $('btn-replay').addEventListener('click', () => { SFX.click(); restartLevel(); });
  $('btn-menu-complete').addEventListener('click', () => { SFX.click(); toMenu(); });
  $('btn-retry').addEventListener('click', () => { SFX.click(); restartLevel(); });
  $('btn-menu-gameover').addEventListener('click', () => { SFX.click(); toMenu(); });
  $('btn-resume').addEventListener('click', () => { SFX.click(); resumeGame(); });
  $('btn-restart').addEventListener('click', () => { SFX.click(); restartLevel(); });
  $('btn-quit').addEventListener('click', () => { SFX.click(); toMenu(); });
  $('btn-mute-menu').addEventListener('click', toggleMute);
  $('btn-mute-hud').addEventListener('click', toggleMute);
  $('btn-mute-pause').addEventListener('click', toggleMute);
  $('btn-pause').addEventListener('click', pauseGame);
  $('chip-wind').addEventListener('click', () => {
    toast('Wind & Echoes — a wave that crosses a gust cell turns to follow the wind; a wave that hits stone head-on echoes back across the square. Read the vane before you ring.');
  });
  $('chip-harmony').addEventListener('click', () => {
    toast('Harmony — some listeners wait for two notes at once. Each wave that reaches them adds its note; the chord is complete only when both have been heard.');
  });
  $('volume-range').addEventListener('input', (e) => {
    settings.volume = Number(e.target.value);
    $('volume-value').textContent = `${settings.volume}%`;
    if (masterGain) masterGain.gain.value = settings.volume / 100 * 0.9;
    persistSave();
  });
  $('shake-range').addEventListener('input', (e) => {
    settings.shake = Number(e.target.value);
    $('shake-value').textContent = `${settings.shake}%`;
    persistSave();
  });
  $('music-toggle').addEventListener('change', (e) => {
    settings.music = e.target.checked;
    musicOn = settings.music;
    if (musicOn) startMusic(); else stopMusic();
    persistSave();
    syncMuteButtons();
  });
  $('sfx-toggle').addEventListener('change', (e) => {
    settings.sfx = e.target.checked;
    sfxOn = settings.sfx;
    persistSave();
  });
  $('reduce-flashing').addEventListener('change', (e) => {
    settings.reduceFlashing = e.target.checked;
    document.body.classList.toggle('reduce-flashing', settings.reduceFlashing);
    persistSave();
  });
  $('text-size-select').addEventListener('change', (e) => {
    settings.textSize = e.target.value;
    document.body.classList.toggle('text-large', settings.textSize === 'large');
    document.body.classList.toggle('text-xlarge', settings.textSize === 'xlarge');
    persistSave();
  });
  $('high-contrast-toggle').addEventListener('change', (e) => {
    settings.contrast = e.target.checked;
    document.body.classList.toggle('high-contrast', settings.contrast);
    persistSave();
  });
  document.addEventListener('keydown', onKeyDown);
  if (renderer) {
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
  }
}

function boot() {
  applySettings();
  const ok = initThree();
  bindUi();
  buildLevelGrid();
  if (ok) {
    // Deep link: ?tower=N starts that tower (if unlocked, or with
    // ?unlock=1); otherwise the menu demo runs behind the panels.
    if (urlTower && urlTower >= 1 && urlTower <= LEVELS.length && urlTower <= save.unlocked) {
      startLevelById(urlTower);
    } else {
      showScreen('menu');
      startDemoLevel(1);
    }
  } else {
    showScreen('menu');
  }
  requestAnimationFrame(animate);
}

boot();
