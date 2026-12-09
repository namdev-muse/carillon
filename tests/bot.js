// Carillon v0.3.0 — bot harness (anti-slop gates).
// Run: node tests/bot.js
//
// Gates:
//  - Decision bot (exact BFS search, replayed through act())
//    clears every level within budget, in exactly par rings.
//  - No-input bot (wait every turn) loses every level.
//  - Greedy bots lose every level: ring-nearest (first unspent
//    bell in list order) and ring-loudest (lowest note first,
//    tie-broken by list order) both open on decoy bells, so the
//    tight deadlines pass before the right bell is ever rung.
//  - Random-act bot (uniform random ring / wait, 100 seeds per
//    level, plus 4 extra seed bases for margin) wins 0 on every
//    level: the tower holds many bells, only a few are the right
//    ones, the ordering rule forces a sequence, and the deadlines
//    are tight — blind ringing cannot flail into a win.
//  - Wind-blind bot (the solver with gusts disabled) fails every
//    wind level (3, 5, 7, 9, 10, 12), where a gust bend is the
//    only route to at least one listener, and still clears the
//    calm levels (1, 2, 4, 6, 8, 11).
import { LEVELS, startRun, act, solve, mulberry32 } from '../physics.js';

let failed = 0;
function check(name, cond, extra) {
  if (cond) console.log('  PASS ' + name);
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

// Ring-nearest: always the first unspent bell in list order.
// A denial is skipped (a denial costs no turn in the real game,
// so a faithful bot tries the next bell), else it waits.
function playRingNearest(run) {
  while (run.phase === 'playing') {
    let acted = false;
    for (const bell of run.level.bells) {
      if (run.spent.has(bell.id)) continue;
      if (act(run, { type: 'ring', bell: bell.id })) { acted = true; break; }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

// Ring-loudest: lowest note first (the biggest bell), tie-broken
// by list order — the "ring the big one" one-strategy bot.
const NOTE_RANK = { C: 0, D: 1, E: 2, F: 3, G: 4, A: 5 };
function playRingLoudest(run) {
  while (run.phase === 'playing') {
    const avail = run.level.bells.filter((b) => !run.spent.has(b.id));
    avail.sort((a, b) => NOTE_RANK[a.note] - NOTE_RANK[b.note]);
    let acted = false;
    for (const bell of avail) {
      if (act(run, { type: 'ring', bell: bell.id })) { acted = true; break; }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

// Random-act bot, Sunroot model: each turn, up to 30 tries to
// pick a successful action — ring a random bell (0.8) or wait
// (0.2); a denial is retried, a wait always succeeds. If no
// action succeeds, wait.
function playRandom(run, rng) {
  const bells = run.level.bells;
  while (run.phase === 'playing') {
    let acted = false;
    for (let tries = 0; tries < 30 && !acted; tries++) {
      if (rng() < 0.8) {
        const bell = bells[Math.floor(rng() * bells.length)];
        acted = act(run, { type: 'ring', bell: bell.id });
      } else {
        acted = act(run, { type: 'wait' });
      }
    }
    if (!acted) act(run, { type: 'wait' });
  }
  return run;
}

for (const level of LEVELS) {
  const sol = solve(level);
  check(`L${level.id} ${level.name}: solver finds a solution`, sol !== null);
  if (sol) {
    const run = startRun(level.id);
    for (const a of sol.path) act(run, a);
    check(`L${level.id}: decision bot clears within budget`, run.phase === 'won' && run.turn <= level.budget,
      `phase=${run.phase} turn=${run.turn}/${level.budget}`);
    check(`L${level.id}: decision bot turns == par (${level.par})`, sol.turns === level.par, `solver=${sol.turns}`);
  }

  const idle = startRun(level.id);
  while (idle.phase === 'playing') act(idle, { type: 'wait' });
  check(`L${level.id}: no-input bot loses`, idle.phase === 'lost', `phase=${idle.phase} fail=${idle.failReason}`);

  const nearest = playRingNearest(startRun(level.id));
  check(`L${level.id}: ring-nearest bot loses`, nearest.phase === 'lost',
    `phase=${nearest.phase} fail=${nearest.failReason} turn=${nearest.turn}`);
  const loudest = playRingLoudest(startRun(level.id));
  check(`L${level.id}: ring-loudest bot loses`, loudest.phase === 'lost',
    `phase=${loudest.phase} fail=${loudest.failReason} turn=${loudest.turn}`);

  // Random-act bot: 100 seeds on the documented base, plus 4
  // extra bases for margin — blind ringing must fail everywhere.
  const BASES = [2000, 7000, 12000, 17000, 22000];
  let totalWins = 0;
  for (const base of BASES) {
    let wins = 0;
    for (let s = 0; s < 100; s++) {
      const rng = mulberry32(base + level.id * 317 + s);
      const run = playRandom(startRun(level.id), rng);
      if (run.phase === 'won') wins++;
    }
    console.log(`  L${level.id}: random-act bot won ${wins}/100 (seed base ${base})`);
    totalWins += wins;
  }
  check(`L${level.id}: random-act bot wins 0/500 across 5 seed bases`, totalWins === 0, `wins=${totalWins}`);

  // Wind-blind: the solver with gusts disabled. Wind levels hold
  // a listener reachable only via a gust bend; calm levels clear.
  const WIND_LEVELS = new Set([3, 5, 7, 9, 10, 12]);
  const blind = solve(level, { ignoreWind: true });
  if (WIND_LEVELS.has(level.id)) {
    check(`L${level.id}: wind-blind bot fails (a gust is the only route)`,
      blind === null || blind.turns > level.budget, blind ? `wind-blind=${blind.turns}` : 'no wind-blind solution');
  } else {
    check(`L${level.id}: wind-blind bot clears the calm level`,
      blind !== null && blind.turns <= level.budget, blind ? `wind-blind=${blind.turns}` : 'null');
  }
}

if (failed > 0) { console.error(`bot: ${failed} failure(s)`); process.exit(1); }
console.log('bot: all gates pass');
