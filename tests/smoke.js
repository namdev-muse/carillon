// Carillon v0.5.0 — smoke tests for the pure sim (physics.js).
// Run: node tests/smoke.js
import {
  VERSION, LEVELS, NOTES, levelById, parseLevel,
  createRun, startRun, act, solve, solveFromRun, rankFor,
  listenersDone, traceWave, firstStepBlocked, bendDirection,
  listenerNotes, wantedText, countGusts, mulberry32,
} from '../physics.js';

let passed = 0;
let failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; console.log('  PASS ' + name); }
  else { failed++; console.error('  FAIL ' + name + (extra !== undefined ? ' — ' + extra : '')); }
}

console.log('smoke: Carillon ' + VERSION);
check('version is 0.5.0', VERSION === '0.5.0', VERSION);
check('12 levels defined', LEVELS.length === 12);
check('notes are C D E F G A', NOTES.join('') === 'CDEFGA');

// --- level data sanity + solver pars ----------------------------------------
const pars = [];
for (const level of LEVELS) {
  const grid = parseLevel(level);
  check(`L${level.id} ${level.name}: grid within 7x7`, grid.cols <= 7 && grid.rows <= 7, `${grid.cols}x${grid.rows}`);
  check(`L${level.id}: budget is par+3`, level.budget === level.par + 3, `budget=${level.budget} par=${level.par}`);
  const run = startRun(level.id);
  check(`L${level.id}: starting state is NOT won (no-input loses)`, run.phase === 'playing');
  check(`L${level.id}: no listeners done at start`, listenersDone(run) === 0);
  const sol = solve(level);
  check(`L${level.id}: solver finds a solution`, sol !== null);
  if (sol) {
    pars.push(sol.turns);
    check(`L${level.id}: solver turns match par ${level.par}`, sol.turns === level.par, `solver=${sol.turns} par=${level.par}`);
    check(`L${level.id}: solver turns within budget`, sol.turns <= level.budget);
    const replay = startRun(level.id);
    for (const a of sol.path) act(replay, a);
    check(`L${level.id}: replaying the solver path wins`, replay.phase === 'won', `phase=${replay.phase} turn=${replay.turn}`);
    check(`L${level.id}: replay wins in exactly par turns`, replay.turn === level.par, `turn=${replay.turn}`);
    check(`L${level.id}: optimal play ranks S`, rankFor(replay) === 'S', `rank=${rankFor(replay)}`);
    check(`L${level.id}: won run has a positive score`, replay.score > 1000, `score=${replay.score}`);
    check(`L${level.id}: score parts sum to the score`,
      replay.scoreParts.clear + replay.scoreParts.listeners + replay.scoreParts.spare === replay.score,
      JSON.stringify(replay.scoreParts) + ' vs ' + replay.score);
    check(`L${level.id}: score is 1000 + 300*listeners + 50*spare`,
      replay.score === 1000 + 300 * level.listeners.length + 50 * (level.budget - level.par),
      `score=${replay.score}`);
  }
}
check('solver pars strictly increasing (4 < 5 < ... < 13 < 15 < 16)',
  pars.length === 12 && pars.every((p, i) => i === 0 || p > pars[i - 1]), pars.join(','));
check('solver pars are the recorded pars 4..13,15,16 (chord towers cost one extra ring)',
  pars.join(',') === '4,5,6,7,8,9,10,11,12,13,15,16', pars.join(','));

// --- one bell per listener note (M2 design invariant, M4 chord-aware) ---------
// For each bell, trace its wave with ALL listeners satisfied (every
// cell open) to get its full geometric path. A bell matches a
// listener when the bell's note is one of the notes the listener
// waits for (their single note, or one of their chord notes); a
// bell may match at most one listener, and each listener must be
// reachable by exactly one bell per note they wait for — otherwise
// the solver state space and the bot gates lose their teeth (a
// second route is a second chance for blind play). A chord listener
// therefore has two correct bells (one per chord note). A bell
// whose first step is a wall is blocked — unless the level has
// echo, where the wall bounces the wave back (M4).
// No bell may be first-step blocked: a blocked ring costs no turn,
// so it cannot serve as a decoy.
{
  for (const level of LEVELS) {
    const grid = parseLevel(level);
    const allSat = new Set(level.listeners.map((l) => l.id));
    const bellPath = new Map();
    let ok = true;
    for (const b of level.bells) {
      if (firstStepBlocked(grid, b, level.echo)) { ok = false; console.error(`    L${level.id}: bell ${b.id} is first-step blocked`); }
      const tr = traceWave(grid, b, level.listeners, allSat, { wind: level.wind, echo: level.echo });
      const inPath = level.listeners.filter((l) => tr.path.some((c) => c.x === l.x && c.y === l.y));
      const matching = inPath.filter((l) => listenerNotes(l).includes(b.note));
      if (matching.length > 1) { ok = false; console.error(`    L${level.id}: bell ${b.id} matches ${matching.length} listeners`); }
      bellPath.set(b.id, { inPath, matching });
    }
    let nCorrect = 0;
    const nChord = level.listeners.filter((l) => l.chord).length;
    for (const l of level.listeners) {
      const reachers = level.bells.filter((b) => {
        const bp = bellPath.get(b.id);
        return bp.inPath.some((x) => x.id === l.id) && listenerNotes(l).includes(b.note);
      });
      for (const note of listenerNotes(l)) {
        const byNote = reachers.filter((b) => b.note === note);
        if (byNote.length !== 1) { ok = false; console.error(`    L${level.id}: listener ${l.id} has ${byNote.length} bells for note ${note}`); }
      }
      if (reachers.length !== listenerNotes(l).length) { ok = false; console.error(`    L${level.id}: listener ${l.id} reachable by ${reachers.length} bells, needs ${listenerNotes(l).length}`); }
    }
    for (const bp of bellPath.values()) if (bp.matching.length === 1) nCorrect++;
    if (nCorrect !== level.listeners.length + nChord) { ok = false; console.error(`    L${level.id}: ${nCorrect} correct bells, expected ${level.listeners.length + nChord}`); }
    check(`L${level.id}: one bell per listener note (${nCorrect} correct bells, rest pure decoys)`, ok);
  }
}

// --- L1: the tutorial chain, step by step -----------------------------------
{
  const run = startRun(1);
  check('L1: ringing the low C satisfies Marta (turn 1)',
    act(run, { type: 'ring', bell: 'c1' }) && run.satisfied.has('a') && run.turn === 1,
    `turn=${run.turn} satisfied=${[...run.satisfied]}`);
  check('L1: the wave reached Marta at (3,2)',
    run.lastEvent && run.lastEvent.path.some((c) => c.x === 3 && c.y === 2),
    JSON.stringify(run.lastEvent && run.lastEvent.path));
  check('L1: ringing the E bell satisfies Tomas (turn 2)',
    act(run, { type: 'ring', bell: 'e1' }) && run.satisfied.has('b') && run.turn === 2,
    `satisfied=${[...run.satisfied]}`);
  check('L1: the E wave passed Marta\'s vacated cell (join-the-square)',
    run.lastEvent && run.lastEvent.path.some((c) => c.x === 3 && c.y === 2) &&
    run.lastEvent.path.some((c) => c.x === 5 && c.y === 2),
    JSON.stringify(run.lastEvent && run.lastEvent.path));
  check('L1: ringing the G bell satisfies Anya (turn 3)',
    act(run, { type: 'ring', bell: 'g1' }) && run.satisfied.has('c') && run.turn === 3,
    `satisfied=${[...run.satisfied]}`);
  check('L1: ringing the D bell satisfies Petra and wins (turn 4, par)',
    act(run, { type: 'ring', bell: 'd1' }) && run.phase === 'won' && run.turn === 4,
    `phase=${run.phase} turn=${run.turn}`);
  check('L1: the D wave ran down column 3 through Marta\'s vacated cell',
    run.lastEvent && run.lastEvent.path.some((c) => c.x === 3 && c.y === 2) &&
    run.lastEvent.path.some((c) => c.x === 3 && c.y === 4),
    JSON.stringify(run.lastEvent && run.lastEvent.path));
  check('L1: win score is 1000 + 1200 + 50*3 = 2350', run.score === 2350, `score=${run.score}`);
  const after = act(run, { type: 'wait' });
  check('L1: acting after the run ends is denied (named reason)', after === false && run.deniedReason === 'none');
}

// --- ordering: ringing out of order wastes the bell -------------------------
{
  const run = startRun(1);
  // Ring the E bell first: its wave is absorbed by Marta (wrong
  // note, she stands in the way) and the bell is spent.
  check('L1: ringing E first reaches Marta but satisfies nobody',
    act(run, { type: 'ring', bell: 'e1' }) && run.satisfied.size === 0 && run.turn === 1,
    `satisfied=${[...run.satisfied]} reached=${JSON.stringify(run.lastEvent.reached)}`);
  check('L1: the E bell is spent after the wasted ring', run.spent.has('e1'));
  // Marta can still be satisfied, but Tomas can never hear his
  // note now — the run is doomed to a late loss (his deadline is
  // 3, so the loss lands at the end of turn 4).
  act(run, { type: 'ring', bell: 'c1' });
  act(run, { type: 'ring', bell: 'g1' });
  check('L1: out-of-order play is still alive at turn 3 (deadline not yet passed)',
    run.phase === 'playing' && run.turn === 3, `phase=${run.phase} turn=${run.turn}`);
  act(run, { type: 'wait' });
  check('L1: out-of-order play loses late (Tomas never hears E)',
    run.phase === 'lost' && run.failReason === 'late', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
}

// --- named denials (cheap failure: no turn spent, reason named) -------------
{
  const run = startRun(1);
  const t0 = run.turn;
  check('denial: ringing a spent bell names spent', (() => {
    act(run, { type: 'ring', bell: 'c1' });
    return act(run, { type: 'ring', bell: 'c1' }) === false && run.deniedReason === 'spent';
  })());
  check('denial: ringing an unknown bell names none',
    act(run, { type: 'ring', bell: 'nope' }) === false && run.deniedReason === 'none');
  check('denial: unknown action names none',
    act(run, { type: 'dance' }) === false && run.deniedReason === 'none');
  check('denials cost no turns', run.turn === t0 + 1, `turn=${run.turn}`);
  check('startRun rejects unknown level', startRun(999) === null);
  // A bell facing straight off the square has no wave path.
  const level = {
    id: 90, name: 'Blocked Test', hint: '', rows: ['...', '...'],
    wind: null, echo: false,
    bells: [{ id: 'w1', note: 'C', x: 0, y: 0, facing: 'W' }],
    listeners: [{ id: 'a', name: 'Marta', note: 'C', x: 2, y: 0, deadline: 9, chord: null }],
    budget: 4, par: 1,
  };
  const r2 = createRun(level);
  check('denial: ringing a bell with no wave path names blocked',
    act(r2, { type: 'ring', bell: 'w1' }) === false && r2.deniedReason === 'blocked' && r2.turn === 0);
  check('firstStepBlocked: off-square first step is blocked',
    firstStepBlocked(r2.grid, level.bells[0]) === true);
  check('firstStepBlocked: an open first step is not blocked',
    firstStepBlocked(parseLevel(levelById(1)), levelById(1).bells[0]) === false);
}

// --- wait is a real turn -----------------------------------------------------
{
  const run = startRun(1);
  check('wait consumes a turn and changes nothing else', act(run, { type: 'wait' }) === true && run.turn === 1 && listenersDone(run) === 0);
}

// --- deadlines: late loss ----------------------------------------------------
{
  const run = startRun(2);
  // Burn turns doing nothing useful: Petra's deadline (2) must be
  // lost once the turn passes 2.
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  check('L2: passing a listener deadline loses as late', run.phase === 'lost' && run.failReason === 'late', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
  check('L2: lost run scores satisfied listeners only', run.scoreParts && run.scoreParts.listeners === run.score);
}

// --- budget exhaustion -------------------------------------------------------
{
  // A synthetic level whose deadlines sit past the budget, so the
  // budget — not a deadline — ends it.
  const level = {
    id: 91, name: 'Budget Test', hint: '', rows: ['...', '...'],
    wind: null, echo: false,
    bells: [{ id: 'c1', note: 'C', x: 0, y: 0, facing: 'E' }],
    listeners: [{ id: 'a', name: 'Marta', note: 'C', x: 2, y: 0, deadline: 99, chord: null }],
    budget: 3, par: 1,
  };
  const run = createRun(level);
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  act(run, { type: 'wait' });
  check('budget exhaustion loses with named reason', run.phase === 'lost' && run.failReason === 'budget', `phase=${run.phase} fail=${run.failReason} turn=${run.turn}`);
}

// --- turn resolution: win beats late beats budget ---------------------------
{
  // Satisfy the last listener exactly on its deadline turn: win,
  // not late.
  const level = {
    id: 92, name: 'Win Beats Late', hint: '', rows: ['...', '...'],
    wind: null, echo: false,
    bells: [{ id: 'c1', note: 'C', x: 0, y: 0, facing: 'E' }],
    listeners: [{ id: 'a', name: 'Marta', note: 'C', x: 2, y: 0, deadline: 1, chord: null }],
    budget: 4, par: 1,
  };
  const run = createRun(level);
  act(run, { type: 'ring', bell: 'c1' });
  check('win on the deadline turn beats late', run.phase === 'won', `phase=${run.phase} turn=${run.turn}`);
  // Late beats budget: the deadline passes on the same turn the
  // budget runs out.
  const level2 = {
    id: 93, name: 'Late Beats Budget', hint: '', rows: ['...', '...'],
    wind: null, echo: false,
    bells: [{ id: 'c1', note: 'C', x: 0, y: 0, facing: 'E' }],
    listeners: [{ id: 'a', name: 'Marta', note: 'C', x: 2, y: 0, deadline: 1, chord: null }],
    budget: 2, par: 1,
  };
  const run2 = createRun(level2);
  act(run2, { type: 'wait' });
  act(run2, { type: 'wait' });
  check('late beats budget on the same turn', run2.phase === 'lost' && run2.failReason === 'late', `phase=${run2.phase} fail=${run2.failReason}`);
}

// --- ranks -------------------------------------------------------------------
{
  const mk = (extraTurns) => {
    const run = startRun(1);
    const sol = solve(run.level);
    for (const a of sol.path) act(run, a);
    run.turn = run.level.par + extraTurns;
    return run;
  };
  check('rank S: par turns', rankFor(mk(0)) === 'S');
  check('rank S: par+1 turns', rankFor(mk(1)) === 'S');
  check('rank A: par+2 turns', rankFor(mk(2)) === 'A');
  check('rank A: par+4 turns', rankFor(mk(4)) === 'A');
  check('rank B: par+5 turns', rankFor(mk(5)) === 'B');
  check('rank null when not won', rankFor(startRun(1)) === null);
}

// --- determinism ---------------------------------------------------------------
{
  const a = startRun(2);
  const b = startRun(2);
  const sol = solve(a.level);
  for (const actn of sol.path) { act(a, actn); act(b, actn); }
  check('same inputs, same outcome', a.phase === b.phase && a.turn === b.turn && a.score === b.score);
  const r1 = mulberry32(42);
  const r2 = mulberry32(42);
  check('mulberry32 is deterministic', r1() === r2() && r1() === r2());
}

// --- wind & gusts (M1 live rule) ----------------------------------------------
{
  check('bendDirection: cross-wind bends to the wind', bendDirection('E', 'S') === 'S' && bendDirection('N', 'E') === 'E');
  check('bendDirection: with-wind runs straight', bendDirection('S', 'S') === 'S');
  check('bendDirection: against-wind runs straight', bendDirection('W', 'E') === 'W');
  check('bendDirection: calm never bends', bendDirection('E', null) === 'E');
  const l3 = levelById(3);
  const grid = parseLevel(l3);
  const c1 = l3.bells.find((b) => b.id === 'c1');
  const trace = traceWave(grid, c1, l3.listeners, new Set(), { wind: l3.wind });
  check('L3: the low-C wave bends south at the gust (3,1)',
    trace.path.some((c) => c.x === 3 && c.y === 1) && trace.path.some((c) => c.x === 3 && c.y === 2),
    JSON.stringify(trace.path));
  check('L3: the bent wave reaches Marta at (3,3)', trace.reached.includes('b'), JSON.stringify(trace.reached));
  const traceCalm = traceWave(grid, c1, l3.listeners, new Set(), { wind: l3.wind, ignoreWind: true });
  check('L3: without the wind the same wave runs straight past the square and reaches nobody',
    traceCalm.reached.length === 0 && traceCalm.path.every((c) => c.y === 1), JSON.stringify(traceCalm.path));
  check('L3: the wind-blind solver finds no solution (the gust is required)',
    solve(l3, { ignoreWind: true }) === null);
  check('calm levels: the wind-blind solver still clears them',
    [1, 2, 4, 6, 8, 11].every((id) => solve(levelById(id), { ignoreWind: true }) !== null));
  check('wind levels: the wind-blind solver finds no solution',
    [3, 5, 7, 9, 10, 12].every((id) => solve(levelById(id), { ignoreWind: true }) === null));
}

// --- walls block waves ----------------------------------------------------------
{
  const level = {
    id: 94, name: 'Wall Test', hint: '', rows: ['.#.', '...'],
    wind: null, echo: false,
    bells: [{ id: 'c1', note: 'C', x: 0, y: 0, facing: 'E' }],
    listeners: [{ id: 'a', name: 'Marta', note: 'C', x: 2, y: 0, deadline: 9, chord: null }],
    budget: 4, par: 1,
  };
  const grid = parseLevel(level);
  const trace = traceWave(grid, level.bells[0], level.listeners, new Set(), { wind: null });
  check('a wall stops the wave before the listener', trace.reached.length === 0 && trace.path.length === 1, JSON.stringify(trace.path));
  check('the solver finds no solution past a wall', solve(level) === null);
}

// --- echo (M4 — live in Towers 8 and 10) --------------------------------------
{
  // A bell faces a wall; the listener stands BEHIND the bell. With
  // echo the wave reverses off the wall and satisfies them.
  const level = {
    id: 95, name: 'Echo Test', hint: '', rows: ['...#', '....'],
    wind: null, echo: true,
    bells: [{ id: 'c1', note: 'C', x: 1, y: 0, facing: 'E' }],
    listeners: [{ id: 'a', name: 'Marta', note: 'C', x: 0, y: 0, deadline: 9, chord: null }],
    budget: 4, par: 1,
  };
  const grid = parseLevel(level);
  const trace = traceWave(grid, level.bells[0], level.listeners, new Set(), { wind: null, echo: true });
  check('echo: the wave reverses off the wall and reaches the listener behind',
    trace.reached.includes('a'), JSON.stringify(trace.path));
  check('echo: the trace names the wall it bounced off',
    trace.bounces.length === 1 && trace.bounces[0].x === 3 && trace.bounces[0].y === 0, JSON.stringify(trace.bounces));
  check('echo: the path shows the whole journey (out to the stone and back)',
    trace.path.length === 5 && trace.path[1].x === 3 && trace.path[4].x === 0, JSON.stringify(trace.path));
  const traceNoEcho = traceWave(grid, level.bells[0], level.listeners, new Set(), { wind: null, echo: false });
  check('echo: without the echo rule the same wave stops at the wall',
    traceNoEcho.reached.length === 0, JSON.stringify(traceNoEcho.path));
  check('echo: the solver certifies the echo level at par 1', (() => {
    const sol = solve(level);
    return sol !== null && sol.turns === 1;
  })());
  check('echo: exactly Towers 8 and 10 opt in',
    LEVELS.filter((l) => l.echo).map((l) => l.id).join(',') === '8,10',
    LEVELS.filter((l) => l.echo).map((l) => l.id).join(','));
  // A wall first-step bounces with echo, and is blocked without it.
  // (The test bell stands next to the wall: its first step IS the wall.)
  const wallBell = { id: 'w1', note: 'C', x: 2, y: 0, facing: 'E' };
  check('echo: a wall first-step bounces (not a denial) when the level echoes',
    firstStepBlocked(grid, wallBell, true) === false);
  check('echo: the same wall first-step is blocked without echo',
    firstStepBlocked(grid, wallBell, false) === true);
  // Tower 8, live: the E bell at (1,4) rings the echo to Stefan.
  const r8 = startRun(8);
  act(r8, { type: 'ring', bell: 'b1_4' });
  check('echo: Tower 8 rings the echo on turn 1 and satisfies Stefan',
    r8.satisfied.has('j') && r8.turn === 1, `satisfied=${[...r8.satisfied]}`);
  check('echo: Tower 8 lastEvent names the wall it bounced off',
    r8.lastEvent.bounces.length === 1 && r8.lastEvent.bounces[0].x === 3 && r8.lastEvent.bounces[0].y === 4,
    JSON.stringify(r8.lastEvent.bounces));
  check('echo: the echo-blind solver finds no Tower 8 solution', (() => {
    const clone = { ...levelById(8), echo: false };
    return solve(clone) === null;
  })());
  // Tower 10, live: the echo only sings once Ingrid has heard.
  const r10 = startRun(10);
  act(r10, { type: 'ring', bell: 'b4_2' });
  check('echo: Tower 10 rings the echo too early — Ingrid swallows it, Clara waits',
    r10.satisfied.size === 0 && r10.turn === 1, `satisfied=${[...r10.satisfied]}`);
  act(r10, { type: 'ring', bell: 'b0_0' });
  check('echo: Tower 10 Ingrid hears the wind note on turn 2',
    r10.satisfied.has('a'), `satisfied=${[...r10.satisfied]}`);
  check('echo: the echo-blind solver finds no Tower 10 solution', (() => {
    const clone = { ...levelById(10), echo: false };
    return solve(clone) === null;
  })());
}

// --- harmony (M4 — defined + unit-tested, NOT used by M1 levels) ----------------
{
  // A chord listener needs C and E. One note is not enough.
  const level = {
    id: 96, name: 'Chord Test', hint: '', rows: ['....', '....'],
    wind: null, echo: false,
    bells: [
      { id: 'c1', note: 'C', x: 0, y: 0, facing: 'E' },
      { id: 'e1', note: 'E', x: 0, y: 1, facing: 'E' },
    ],
    listeners: [{ id: 'a', name: 'Choir', note: 'C', x: 3, y: 0, deadline: 9, chord: ['C', 'E'] }],
    budget: 5, par: 2,
  };
  const run = createRun(level);
  act(run, { type: 'ring', bell: 'c1' });
  check('harmony: one chord note does not satisfy the choir',
    run.satisfied.size === 0 && run.phase === 'playing', `satisfied=${[...run.satisfied]}`);
  // The E bell faces east along row 1 — it never reaches the choir
  // at (3,0). Move it: a second C/E pair is needed on row 0. Use a
  // fresh level where both bells share the choir's row.
  const level2 = {
    id: 97, name: 'Chord Test 2', hint: '', rows: ['....', '....'],
    wind: null, echo: false,
    bells: [
      { id: 'c1', note: 'C', x: 0, y: 0, facing: 'E' },
      { id: 'e1', note: 'E', x: 1, y: 0, facing: 'E' },
    ],
    listeners: [{ id: 'a', name: 'Choir', note: 'C', x: 3, y: 0, deadline: 9, chord: ['C', 'E'] }],
    budget: 5, par: 2,
  };
  const run2 = createRun(level2);
  act(run2, { type: 'ring', bell: 'c1' });
  check('harmony: the first chord note is heard but not enough', run2.satisfied.size === 0 && [...run2.heard.a].includes('C'));
  act(run2, { type: 'ring', bell: 'e1' });
  check('harmony: the second chord note completes the chord and satisfies',
    run2.satisfied.has('a') && run2.phase === 'won', `phase=${run2.phase}`);
  check('harmony: the solver certifies the chord level at par 2', (() => {
    const sol = solve(level2);
    return sol !== null && sol.turns === 2;
  })());
  check('harmony: exactly two chord listeners live — Clara (Tower 11, D+E) and Anya (Tower 12, F+A)',
    LEVELS.flatMap((l) => l.listeners.filter((li) => li.chord).map((li) => l.id + ':' + li.name + ':' + li.chord.join('+'))).join(',') === '11:Clara:D+E,12:Anya:F+A',
    LEVELS.flatMap((l) => l.listeners.filter((li) => li.chord).map((li) => l.id + ':' + li.name)).join(','));
  check('harmony: wantedText reads the chord (D+E) and a single note (C)',
    wantedText(levelById(11).listeners.find((l) => l.id === 'n')) === 'D+E' &&
    wantedText(levelById(1).listeners.find((l) => l.id === 'a')) === 'C');
  check('harmony: listenerNotes returns the chord or the single note',
    listenerNotes(levelById(12).listeners.find((l) => l.id === 'i')).join('') === 'FA' &&
    listenerNotes(levelById(1).listeners.find((l) => l.id === 'a')).join('') === 'C');
  // Tower 12, live: Anya's chord arrives one note at a time.
  const r12 = startRun(12);
  const sol12 = solve(r12.level);
  let partials = 0;
  let firstNote = null;
  for (const a of sol12.path) {
    act(r12, a);
    if (r12.lastEvent.chordPartial) {
      partials++;
      firstNote = r12.lastEvent.chordPartial.heard.join('+');
    }
    if (r12.satisfied.has('i')) break;
  }
  check('harmony: Tower 12 Anya hears one chord note first (partial, not satisfied)',
    partials === 1 && firstNote !== null && r12.satisfied.has('i'), `partials=${partials} first=${firstNote}`);
  check('harmony: the harmony-blind solver finds a shorter path (it cheats the chord)',
    solve(levelById(12), { ignoreChord: true }).turns === 15, `ignoreChord=${JSON.stringify(solve(levelById(12), { ignoreChord: true }))}`);
  check('harmony: replaying the harmony-blind path through the real rules does NOT win', (() => {
    const blind = solve(levelById(12), { ignoreChord: true });
    const run = startRun(12);
    for (const a of blind.path) act(run, a);
    while (run.phase === 'playing') act(run, { type: 'wait' });
    return run.phase === 'lost';
  })());
  check('harmony: the harmony-blind solver still clears the non-chord towers',
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].every((id) => {
      const s = solve(levelById(id), { ignoreChord: true });
      return s !== null && s.turns === levelById(id).par;
    }));
}

// --- wind gauge (M4 — gust strength the player has used) ----------------------
{
  check('wind gauge: countGusts counts the gust cells per level',
    countGusts(levelById(3)) === 1 && countGusts(levelById(5)) === 1 &&
    countGusts(levelById(1)) === 0 && countGusts(levelById(12)) === 1);
  const run = startRun(3);
  check('wind gauge: no gusts bent before any ring', run.gustsBent.size === 0);
  act(run, { type: 'ring', bell: 'c1' });
  check('wind gauge: the low-C ring bends the gust at (3,1)',
    run.gustsBent.has('3,1') && run.gustsBent.size === 1, [...run.gustsBent].join(','));
  act(run, { type: 'ring', bell: 'd1' });
  check('wind gauge: a straight ring bends no gust',
    run.gustsBent.size === 1, [...run.gustsBent].join(','));
  const fresh = startRun(3);
  check('wind gauge: a fresh tune starts with no gusts bent', fresh.gustsBent.size === 0);
}

// --- wrong-note listeners absorb the wave ---------------------------------------
{
  const l1 = levelById(1);
  const grid = parseLevel(l1);
  const c3 = l1.bells.find((b) => b.id === 'c3'); // C bell at (5,0) facing S
  const trace = traceWave(grid, c3, l1.listeners, new Set(), { wind: null });
  check('a wrong-note listener absorbs the wave (Tomas hears C, not E)',
    trace.reached.includes('b') && trace.path[trace.path.length - 1].x === 5 && trace.path[trace.path.length - 1].y === 2,
    JSON.stringify(trace.path));
  const run = startRun(1);
  act(run, { type: 'ring', bell: 'c3' });
  check('ringing the wrong-note bell satisfies nobody', run.satisfied.size === 0 && run.turn === 1);
}

// --- solveFromRun recovers mid-run --------------------------------------------
{
  const run = startRun(2);
  act(run, { type: 'ring', bell: 'd1' });
  const sol = solveFromRun(run);
  check('solveFromRun finds a path from a mid-run state', sol !== null);
  if (sol) {
    for (const a of sol.path) act(run, a);
    check('solveFromRun path wins from the mid-run state', run.phase === 'won', `phase=${run.phase}`);
  }
  check('solveFromRun returns null once the run is over', (() => {
    const r2 = startRun(1);
    for (let i = 0; i < 7; i++) act(r2, { type: 'wait' });
    return solveFromRun(r2) === null;
  })());
  check('solveFromRun returns null when the mid-run state is doomed', (() => {
    const r3 = startRun(1);
    act(r3, { type: 'ring', bell: 'e1' }); // wasted the E bell
    return solveFromRun(r3) === null;
  })());
}

console.log(`smoke: ${passed}/${passed + failed} passed`);
if (failed > 0) process.exit(1);
