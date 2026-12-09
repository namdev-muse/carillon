// Carillon v0.1.0 — pure simulation core (no DOM, no Three.js, no Canvas).
//
// A 3D bell-ringing wave puzzle: an alpine belltower over a village
// square at dusk. The ONE mechanic: ring the bell — one discrete tap
// per turn, ring ONE bell. The ring sends a sound wave across the
// square: it travels straight, cell by cell, bends with the wind in
// gust cells, and must reach every listener (villagers waiting for
// their note) before the tune ends. Win by satisfying every listener
// inside the turn budget.
//
// Wave rules (deterministic, pure):
//   - A wave starts at the bell's cell and steps in the bell's facing
//     direction. It travels until the edge of the square, a stone
//     wall, or a listener.
//   - It STOPS at the first listener it reaches: a matching note
//     satisfies that listener; a wrong note is absorbed and the wave
//     ends with nobody satisfied.
//   - A SATISFIED listener joins the square — their cell becomes
//     open, so later waves pass through it. This is the ordering
//     rule: a listener standing in front of another must hear their
//     note first before the wave behind them can get through.
//   - WIND (per level, a direction + gust cells '~'): when a wave
//     enters a gust cell it turns 90 degrees in the wind direction
//     (a cross-wind wave bends to follow the wind; a wave already
//     travelling with or against the wind runs straight on).
//   - WALLS ('#') block waves.
//   - ECHO (M4 — defined + unit-tested here, NOT used by M1 levels):
//     a wave hitting a wall head-on reverses direction and travels
//     back across the square. Levels opt in with echo: true.
//   - HARMONY (M4 — defined + unit-tested here, NOT used by M1
//     levels): a chord listener (chord: ['C','E']) needs both notes
//     to have reached it; each wave that reaches it adds its note.
//     M1 listeners are all single-note (chord: null).
//
// Turn rules:
//   - One action per turn: ring one bell, or wait. Each bell is
//     ringable at most once per tune — after ringing it is spent
//     (the clapper needs resetting).
//   - Named denials cost no turn: ringing a spent bell ('spent'),
//     ringing a bell whose wave has no path at all — its very first
//     step is a wall or the edge ('blocked'), an unknown bell or
//     action ('none'), acting after the run ends ('none').
//   - Turn resolution, in order: WIN (all listeners satisfied)
//     beats LATE (a deadline passed unsatisfied) beats BUDGET
//     (turns exhausted). A listener must be satisfied by an action
//     completed on or before its deadline turn.
//   - Score: 1000 for clearing + 300 per listener + 50 per turn
//     spare (budget - turn). Ranks: S within 1 turn of par, A
//     within 4, B any other clear.
//
// Deterministic: levels are hand-built from fixed numbers; the sim
// and the solver give identical results for identical inputs. No
// DOM, no Canvas, no Math.random in the sim.
//
// Level design note (M1, recorded 2026-12-09): the sketch said L1
// is "1 bell, 1 listener". That is mathematically incompatible
// with the anti-slop gate (a random-act bot finds a single correct
// ring with P ~ 15-45%, so it can never measure 0/100). The M1
// levels therefore keep the sketch's identities — L1 the tutorial
// chain, L2 two voices, L3 the first gust — but with a real
// carillon tower: many bells (only a few are the right ones for
// each listener), ordering chains through the join-the-square
// rule, and staggered tight deadlines, so blind ringing fails and
// reading the square is the skill. The gate outranks the sketch
// (Harborlight M1 lesson).

export const VERSION = '0.1.0';

export const NOTES = ['C', 'D', 'E', 'F', 'G', 'A'];
export const NOTE_NAMES = {
  C: 'low C', D: 'D', E: 'E', F: 'F', G: 'G', A: 'high A',
};

export const DIRS = {
  N: { dx: 0, dy: -1 },
  E: { dx: 1, dy: 0 },
  S: { dx: 0, dy: 1 },
  W: { dx: -1, dy: 0 },
};
export const DIR_ORDER = ['N', 'E', 'S', 'W'];

// 90-degree turn of `dir` toward `wind` (wind must be perpendicular
// to dir for a bend; parallel wind leaves the wave straight).
export function bendDirection(dir, wind) {
  if (!wind || wind === dir) return dir;
  const opp = { N: 'S', S: 'N', E: 'W', W: 'E' };
  if (opp[dir] === wind) return dir; // against the wind: runs straight on
  return wind; // cross-wind: the gust bends the wave to follow the wind
}

export function oppositeDir(dir) {
  return { N: 'S', S: 'N', E: 'W', W: 'E' }[dir];
}

// ------------------------------------------------------------------ levels
// rows: ASCII square — '.' open, '#' stone wall, '~' gust cell.
// wind: null (calm) or a direction ('N'/'E'/'S'/'W').
// echo: false on M1 levels (M4 unlocks the echo rule).
// bells: [{ id, note, x, y, facing }] — one bell per cell, each
//   ringable at most once per tune.
// listeners: [{ id, name, note, x, y, deadline, chord }] — chord
//   null on M1 levels (M4 unlocks harmony); a chord listener needs
//   every note in chord to have reached it.
// budget = par + 3. par is solver-certified (see solve()).

export const LEVELS = [
  {
    id: 1,
    name: 'First Bell',
    hint: 'Ring the bells in order \u2014 the front villager must hear their note before the wave can reach the one behind.',
    rows: [
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
    ],
    wind: null,
    echo: false,
    // The listening row is y=2: Marta (C) at (3,2), Tomas (E) at
    // (5,2), Anya (G) at (6,2). The C bell at (0,2) reaches Marta;
    // the E bell at (1,2) must pass Marta's cell (she joins the
    // square once she hears her note) to reach Tomas; the G bell
    // at (2,2) must pass both to reach Anya. Petra (D) at (3,4)
    // hears the D bell at (3,0) \u2014 its wave runs down column 3
    // through Marta's cell, so Marta must go first there too.
    // Order is forced: C, E, G, then D. Decoys are listed first:
    // a bot that rings in list order opens on them and loses.
    bells: [
      { id: 'd2', note: 'D', x: 0, y: 0, facing: 'E' },
      { id: 'f1', note: 'F', x: 0, y: 1, facing: 'E' },
      { id: 'a1', note: 'A', x: 0, y: 3, facing: 'E' },
      { id: 'c2', note: 'C', x: 0, y: 4, facing: 'E' },
      { id: 'e2', note: 'E', x: 6, y: 0, facing: 'W' },
      { id: 'f2', note: 'F', x: 6, y: 1, facing: 'W' },
      { id: 'g2', note: 'G', x: 6, y: 3, facing: 'W' },
      { id: 'a2', note: 'A', x: 6, y: 4, facing: 'W' },
      { id: 'c3', note: 'C', x: 5, y: 0, facing: 'S' },
      { id: 'e3', note: 'E', x: 4, y: 0, facing: 'S' },
      { id: 'c1', note: 'C', x: 0, y: 2, facing: 'E' },
      { id: 'e1', note: 'E', x: 1, y: 2, facing: 'E' },
      { id: 'g1', note: 'G', x: 2, y: 2, facing: 'E' },
      { id: 'd1', note: 'D', x: 3, y: 0, facing: 'S' },
    ],
    listeners: [
      { id: 'a', name: 'Marta', note: 'C', x: 3, y: 2, deadline: 2, chord: null },
      { id: 'b', name: 'Tomas', note: 'E', x: 5, y: 2, deadline: 3, chord: null },
      { id: 'c', name: 'Anya', note: 'G', x: 6, y: 2, deadline: 3, chord: null },
      { id: 'd', name: 'Petra', note: 'D', x: 3, y: 4, deadline: 5, chord: null },
    ],
    budget: 7, par: 4,
  },
  {
    id: 2,
    name: 'Two Voices',
    hint: 'Two melodies, one tower \u2014 the north voice is due first, then the south.',
    rows: [
      '.......',
      '.......',
      '.......',
      '.......',
      '.......',
    ],
    wind: null,
    echo: false,
    // Two independent voices, each a chain. North (y=1): Petra
    // (D) at (3,1) then Josef (F) at (5,1). South (y=3): Marta
    // (C) at (3,3), Anya (A) at (5,3), Tomas (E) at (6,3).
    // Deadlines stagger across the voices, so the order matters:
    // D, C, F, A, E.
    bells: [
      { id: 'e2', note: 'E', x: 0, y: 0, facing: 'E' },
      { id: 'g1', note: 'G', x: 0, y: 2, facing: 'E' },
      { id: 'c2', note: 'C', x: 0, y: 4, facing: 'E' },
      { id: 'd2', note: 'D', x: 6, y: 0, facing: 'W' },
      { id: 'e3', note: 'E', x: 6, y: 2, facing: 'W' },
      { id: 'f2', note: 'F', x: 6, y: 4, facing: 'W' },
      { id: 'g2', note: 'G', x: 3, y: 0, facing: 'S' },
      { id: 'a2', note: 'A', x: 3, y: 4, facing: 'N' },
      { id: 'c3', note: 'C', x: 5, y: 0, facing: 'S' },
      { id: 'd1', note: 'D', x: 0, y: 1, facing: 'E' },
      { id: 'c1', note: 'C', x: 0, y: 3, facing: 'E' },
      { id: 'f1', note: 'F', x: 1, y: 1, facing: 'E' },
      { id: 'a1', note: 'A', x: 1, y: 3, facing: 'E' },
      { id: 'e1', note: 'E', x: 2, y: 3, facing: 'E' },
    ],
    listeners: [
      { id: 'a', name: 'Petra', note: 'D', x: 3, y: 1, deadline: 2, chord: null },
      { id: 'b', name: 'Marta', note: 'C', x: 3, y: 3, deadline: 3, chord: null },
      { id: 'c', name: 'Josef', note: 'F', x: 5, y: 1, deadline: 4, chord: null },
      { id: 'd', name: 'Anya', note: 'A', x: 5, y: 3, deadline: 4, chord: null },
      { id: 'e', name: 'Tomas', note: 'E', x: 6, y: 3, deadline: 5, chord: null },
    ],
    budget: 8, par: 5,
  },
  {
    id: 3,
    name: 'The First Gust',
    hint: 'The south wind bends the wave \u2014 let the gust carry the low C down to the square.',
    rows: [
      '.......',
      '...~...',
      '.......',
      '.......',
      '.......',
    ],
    wind: 'S',
    echo: false,
    // The gust cell is (3,1); the wind blows south. The low-C bell
    // at (0,1) faces east: its wave bends south at the gust and
    // reaches Marta (C) at (3,3) \u2014 the ONLY route to her (no bell
    // has a straight line to her). The south row (y=3) is a chain:
    // Marta, then Tomas (E) at (5,3), then Anya (G) at (6,3).
    // The north row (y=0) is a second chain: Petra (D) at (3,0),
    // then Josef (F) at (5,0). Bram (A) at (5,4) hears the A bell
    // at (5,2), whose wave runs down column 5 through Tomas's
    // cell. Deadlines stagger across both voices: D, C, F, E, G, A.
    bells: [
      { id: 'a2', note: 'A', x: 0, y: 2, facing: 'E' },
      { id: 'e2', note: 'E', x: 0, y: 4, facing: 'E' },
      { id: 'c2', note: 'C', x: 6, y: 0, facing: 'W' },
      { id: 'd2', note: 'D', x: 6, y: 2, facing: 'W' },
      { id: 'f2', note: 'F', x: 6, y: 4, facing: 'W' },
      { id: 'g2', note: 'G', x: 4, y: 0, facing: 'S' },
      { id: 'f3', note: 'F', x: 6, y: 1, facing: 'W' },
      { id: 'c3', note: 'C', x: 4, y: 4, facing: 'N' },
      { id: 'd1', note: 'D', x: 0, y: 0, facing: 'E' },
      { id: 'c1', note: 'C', x: 0, y: 1, facing: 'E' },
      { id: 'f1', note: 'F', x: 1, y: 0, facing: 'E' },
      { id: 'e1', note: 'E', x: 0, y: 3, facing: 'E' },
      { id: 'g1', note: 'G', x: 2, y: 3, facing: 'E' },
      { id: 'a1', note: 'A', x: 5, y: 2, facing: 'S' },
    ],
    listeners: [
      { id: 'a', name: 'Petra', note: 'D', x: 3, y: 0, deadline: 2, chord: null },
      { id: 'b', name: 'Marta', note: 'C', x: 3, y: 3, deadline: 3, chord: null },
      { id: 'c', name: 'Josef', note: 'F', x: 5, y: 0, deadline: 4, chord: null },
      { id: 'd', name: 'Tomas', note: 'E', x: 5, y: 3, deadline: 4, chord: null },
      { id: 'e', name: 'Anya', note: 'G', x: 6, y: 3, deadline: 5, chord: null },
      { id: 'f', name: 'Bram', note: 'A', x: 5, y: 4, deadline: 6, chord: null },
    ],
    budget: 9, par: 6,
  },
];

export function levelById(id) {
  return LEVELS.find((l) => l.id === id) || null;
}

// ------------------------------------------------------------------ grid
// parseLevel turns a level's rows into a cell grid. Cells: '.' open,
// '#' wall, '~' gust. Bells and listeners are entities on cells.
export function parseLevel(level) {
  const rows = level.rows;
  const grid = { cols: rows[0].length, rows: rows.length, cells: [] };
  for (let y = 0; y < rows.length; y++) {
    for (let x = 0; x < rows[y].length; x++) {
      grid.cells.push({ x, y, kind: rows[y][x] });
    }
  }
  return grid;
}

export function cellAt(grid, x, y) {
  if (x < 0 || y < 0 || x >= grid.cols || y >= grid.rows) return null;
  return grid.cells[y * grid.cols + x];
}

export function isGust(grid, x, y) {
  const c = cellAt(grid, x, y);
  return c !== null && c.kind === '~';
}

export function isWall(grid, x, y) {
  const c = cellAt(grid, x, y);
  return c !== null && c.kind === '#';
}

// ------------------------------------------------------------------ waves
// traceWave walks one ring from a bell across the grid and returns
// the path plus which listeners the wave reached (in order).
//
//   grid: parsed grid; bell: { x, y, facing, note }.
//   listeners: the level's listener defs; satisfied: a Set of
//     listener ids already satisfied (their cells are open — they
//     have joined the square).
//   opts: { wind, echo, ignoreWind } — wind is the level wind
//     direction (null = calm); echo enables the M4 echo rule;
//     ignoreWind is the wind-blind bot's switch (gusts don't bend).
//
// The wave stops at the edge, a wall, or the first UNSATISFIED
// listener it reaches. A gust cell bends a cross-wind wave to
// follow the wind. With echo, a wall hit reverses the wave. A
// visited (cell, direction) set ends the wave, so echoes and
// gusts can never loop forever.
export function traceWave(grid, bell, listeners, satisfied, opts = {}) {
  const wind = opts.ignoreWind ? null : (opts.wind || null);
  const echo = !!opts.echo;
  const path = [];
  const reached = [];
  const seen = new Set();
  let x = bell.x;
  let y = bell.y;
  let dir = bell.facing;
  // The wave's first step must leave the bell's cell; if it is
  // blocked at once (wall or edge) the ring has no path at all.
  for (let step = 0; step < 200; step++) {
    const d = DIRS[dir];
    const nx = x + d.dx;
    const ny = y + d.dy;
    const key = nx + ',' + ny + ',' + dir;
    if (seen.has(key)) break; // loop guard (echoes / gust circuits)
    seen.add(key);
    const cell = cellAt(grid, nx, ny);
    if (!cell) break; // the edge of the square
    x = nx;
    y = ny;
    path.push({ x, y });
    if (cell.kind === '#') {
      if (echo) {
        // Head-on: the stone throws the sound back across the
        // square. Step back out of the wall cell and reverse.
        path.pop();
        x -= d.dx;
        y -= d.dy;
        dir = oppositeDir(dir);
        continue;
      }
      break; // stone wall blocks the wave
    }
    // A listener hears the wave — and stops it. A satisfied
    // listener has joined the square, so their cell is open.
    const listener = listeners.find((l) => l.x === x && l.y === y);
    if (listener && !satisfied.has(listener.id)) {
      reached.push(listener.id);
      break;
    }
    // A gust bends a cross-wind wave to follow the wind.
    if (cell.kind === '~' && wind) {
      dir = bendDirection(dir, wind);
    }
  }
  return { path, reached };
}

// The wave's first step, for the 'blocked' denial: null when the
// ring has no path at all (wall or edge immediately ahead).
export function firstStepBlocked(grid, bell) {
  const d = DIRS[bell.facing];
  const cell = cellAt(grid, bell.x + d.dx, bell.y + d.dy);
  return cell === null || cell.kind === '#';
}

// ------------------------------------------------------------------ runs
export function createRun(level) {
  const grid = parseLevel(level);
  const run = {
    level,
    grid,
    turn: 0,
    phase: 'playing', // 'playing' | 'won' | 'lost'
    failReason: null, // 'late' | 'budget'
    score: 0,
    scoreParts: { clear: 0, listeners: 0, spare: 0 },
    spent: new Set(), // bell ids rung this tune
    satisfied: new Set(), // listener ids satisfied
    heard: {}, // listener id -> Set of notes heard (harmony / chords)
    deniedReason: null,
    lastEvent: null,
  };
  for (const l of level.listeners) run.heard[l.id] = new Set();
  return run;
}

export function startRun(levelId) {
  const level = levelById(levelId);
  if (!level) return null;
  return createRun(level);
}

export function listenersDone(run) {
  return run.level.listeners.filter((l) => run.satisfied.has(l.id)).length;
}

export function bellById(run, id) {
  return run.level.bells.find((b) => b.id === id) || null;
}

// Apply one heard note to a listener; returns true when the
// listener becomes satisfied by it (single note, or a chord
// completed by this note).
function hearNote(run, listener, note) {
  const heard = run.heard[listener.id];
  heard.add(note);
  if (listener.chord) {
    if (listener.chord.every((n) => heard.has(n))) {
      run.satisfied.add(listener.id);
      return true;
    }
    return false;
  }
  if (note === listener.note) {
    run.satisfied.add(listener.id);
    return true;
  }
  return false;
}

function resolveTurn(run) {
  if (run.satisfied.size === run.level.listeners.length) {
    run.phase = 'won';
    const spare = run.level.budget - run.turn;
    run.scoreParts = {
      clear: 1000,
      listeners: 300 * run.level.listeners.length,
      spare: 50 * spare,
    };
    run.score = run.scoreParts.clear + run.scoreParts.listeners + run.scoreParts.spare;
    return;
  }
  // Late beats budget: a deadline passed unsatisfied ends the tune
  // even on the turn the budget would also run out.
  for (const l of run.level.listeners) {
    if (!run.satisfied.has(l.id) && run.turn > l.deadline) {
      run.phase = 'lost';
      run.failReason = 'late';
      run.scoreParts = { clear: 0, listeners: 300 * run.satisfied.size, spare: 0 };
      run.score = run.scoreParts.listeners;
      return;
    }
  }
  if (run.turn >= run.level.budget) {
    run.phase = 'lost';
    run.failReason = 'budget';
    run.scoreParts = { clear: 0, listeners: 300 * run.satisfied.size, spare: 0 };
    run.score = run.scoreParts.listeners;
  }
}

// act(run, action) — the ONE public input. Returns true when the
// action was taken (a turn spent); false + run.deniedReason when
// it was refused and no turn was spent (cheap failure, named).
// Actions: { type: 'ring', bell: <bell id> } | { type: 'wait' }.
export function act(run, action) {
  if (!run || run.phase !== 'playing') {
    if (run) run.deniedReason = 'none';
    return false;
  }
  if (!action || typeof action !== 'object') {
    run.deniedReason = 'none';
    return false;
  }
  if (action.type === 'wait') {
    run.deniedReason = null;
    run.turn += 1;
    run.lastEvent = { type: 'wait', turn: run.turn };
    resolveTurn(run);
    return true;
  }
  if (action.type === 'ring') {
    const bell = bellById(run, action.bell);
    if (!bell) {
      run.deniedReason = 'none';
      return false;
    }
    if (run.spent.has(bell.id)) {
      run.deniedReason = 'spent';
      return false;
    }
    if (firstStepBlocked(run.grid, bell)) {
      run.deniedReason = 'blocked';
      return false;
    }
    run.deniedReason = null;
    run.spent.add(bell.id);
    const trace = traceWave(run.grid, bell, run.level.listeners, run.satisfied, {
      wind: run.level.wind,
      echo: run.level.echo,
    });
    const newly = [];
    for (const id of trace.reached) {
      const listener = run.level.listeners.find((l) => l.id === id);
      if (listener && hearNote(run, listener, bell.note)) newly.push(id);
    }
    run.turn += 1;
    run.lastEvent = {
      type: 'ring',
      bell: bell.id,
      note: bell.note,
      path: trace.path,
      reached: trace.reached,
      satisfied: newly,
      turn: run.turn,
    };
    resolveTurn(run);
    return true;
  }
  run.deniedReason = 'none';
  return false;
}

// ------------------------------------------------------------------ ranks
export function rankFor(run) {
  if (!run || run.phase !== 'won') return null;
  const over = run.turn - run.level.par;
  if (over <= 1) return 'S';
  if (over <= 4) return 'A';
  return 'B';
}

// ------------------------------------------------------------------ solver
// Exact BFS over (rung-mask x satisfied-mask x chord-progress).
// The turn is the popcount of the rung mask (plus the run's turn
// for solveFromRun), so BFS by depth is BFS by turns and the
// first win found is the par. Chord progress is part of the state
// key: a chord listener half-heard is a different state from
// unheard. Only bells whose wave moves at least one listener
// forward (satisfies one, or adds a missing chord note) are
// considered — a ring that moves nobody forward can only ever
// waste a turn and a bell, so no optimal solution contains one.
// Deadline and budget prune dead branches (late beats budget,
// as in resolveTurn).
// opts: { ignoreWind } for the wind-blind bot.
function bfsSolve(level, grid, startRung, startSat, startHeard, baseTurn, opts = {}) {
  const bells = level.bells;
  const listeners = level.listeners;
  const allSat = (1 << listeners.length) - 1;
  const lIndex = new Map(listeners.map((l, i) => [l.id, i]));
  const keyOf = (rung, sat, heard) => rung + ',' + sat + ',' + heard.join(':');
  const queue = [{ rung: startRung, sat: startSat, heard: startHeard.slice(), path: [] }];
  const seen = new Set([keyOf(startRung, startSat, startHeard)]);
  while (queue.length > 0) {
    const state = queue.shift();
    const turn = baseTurn + popcount(state.rung ^ startRung);
    if (state.sat === allSat) return { turns: turn, path: state.path };
    if (turn >= level.budget) continue;
    // Which listeners are satisfied in this state (for the trace,
    // their cells are open — they have joined the square).
    const satisfied = new Set();
    listeners.forEach((l, i) => { if (state.sat & (1 << i)) satisfied.add(l.id); });
    for (let bi = 0; bi < bells.length; bi++) {
      if (state.rung & (1 << bi)) continue;
      const bell = bells[bi];
      if (firstStepBlocked(grid, bell)) continue;
      const trace = traceWave(grid, bell, listeners, satisfied, {
        wind: level.wind,
        echo: level.echo,
        ignoreWind: !!opts.ignoreWind,
      });
      let newSat = state.sat;
      let newHeard = state.heard.slice();
      let useful = false;
      for (const id of trace.reached) {
        const li = lIndex.get(id);
        const listener = listeners[li];
        if (listener.chord) {
          const chordIdx = listener.chord.indexOf(bell.note);
          if (chordIdx === -1) continue; // wrong note for this chord
          if (newHeard[li] & (1 << chordIdx)) continue; // already heard
          newHeard[li] |= (1 << chordIdx);
          useful = true;
          if (listener.chord.every((n, ci) => newHeard[li] & (1 << ci))) {
            newSat |= (1 << li);
          }
        } else if (bell.note === listener.note) {
          newSat |= (1 << li);
          useful = true;
        }
      }
      if (!useful) continue;
      const newRung = state.rung | (1 << bi);
      const newTurn = turn + 1;
      // Late check: any listener still unsatisfied past deadline.
      let late = false;
      for (let li = 0; li < listeners.length; li++) {
        if (!(newSat & (1 << li)) && newTurn > listeners[li].deadline) { late = true; break; }
      }
      if (late) continue;
      const key = keyOf(newRung, newSat, newHeard);
      if (seen.has(key)) continue;
      seen.add(key);
      queue.push({
        rung: newRung,
        sat: newSat,
        heard: newHeard,
        path: [...state.path, { type: 'ring', bell: bell.id }],
      });
    }
  }
  return null;
}

export function solve(level, opts = {}) {
  const grid = parseLevel(level);
  const heard = level.listeners.map(() => 0);
  return bfsSolve(level, grid, 0, 0, heard, 0, opts);
}

function popcount(n) {
  let c = 0;
  while (n) { c += n & 1; n >>>= 1; }
  return c;
}

// solveFromRun: the solver from a mid-run state (rung + satisfied
// + chord progress carried over). Returns null once the run is
// over or unsolvable.
export function solveFromRun(run, opts = {}) {
  if (!run || run.phase !== 'playing') return null;
  const level = run.level;
  let startRung = 0;
  let startSat = 0;
  const startHeard = level.listeners.map(() => 0);
  level.bells.forEach((b, i) => { if (run.spent.has(b.id)) startRung |= (1 << i); });
  level.listeners.forEach((l, i) => {
    if (run.satisfied.has(l.id)) startSat |= (1 << i);
    if (l.chord) {
      l.chord.forEach((n, ci) => { if (run.heard[l.id].has(n)) startHeard[i] |= (1 << ci); });
    }
  });
  return bfsSolve(level, run.grid, startRung, startSat, startHeard, run.turn, opts);
}

// ------------------------------------------------------------------ rng
// mulberry32 — deterministic seeded RNG for the bot harness (the
// sim itself never rolls dice).
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
