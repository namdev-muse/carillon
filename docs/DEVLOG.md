# Carillon — DEVLOG

## v0.1.0 — M1 core (2026-12-09)

The tower rings for the first time. M1 is the ring-the-bell core, built locally by the Sunroot finale run: a deterministic wave sim, three hand-crafted towers, a live animated menu over the square, and the full test harness (smoke + bot + headless render check + tail check + screenshots).

**What shipped**

- **The sim (`physics.js`)** — one ring per turn; waves travel cell by cell until edge, wall, or listener; a matching note satisfies, a wrong note is absorbed; a satisfied listener joins the square so later waves pass through where they stood (the ordering rule); gusts bend cross-wind waves to follow the wind; walls block. Turn resolution is win beats late beats budget. Score is 1000 + 300/listener + 50/turn spare; S/A/B ranks per tower. An exact BFS solver (rung-mask × satisfied-mask × chord-progress) certifies pars 4/5/6, budgets par+3.
- **Depth rules defined + unit-tested, locked in the UI as "?" slots** — echo (a wall hit reverses the wave) and harmony (chord listeners need two notes) both live in `physics.js` with synthetic-level tests; M1 levels don't use them.
- **Three towers** — First Bell (a 4-listener ordering chain), Two Voices (two melodies, staggered deadlines), The First Gust (the south wind bends the low C down to the square — the gust is the only route to Marta).
- **The shell (`game.js`)** — Three.js 0.160.0, ACES tone mapping, RoomEnvironment IBL, a low warm key sun with shadows, layered mountain ridges, snow-capped village rooftops with lit windows, a stone tower with clock and wind vane, brass bells with distinct silhouettes per note (broad bass with clappers, small bright treble), villager listeners with note bubbles, golden travelling wave arcs, drifting leaves, and a live demo replaying the solver route behind the menu. Web Audio bell tones per note plus generative music that gains a voice per satisfied listener.
- **The ringer's-ledger UI** — dusk blue, brass gold, stone grey, lantern amber, snow white. Brass bell buttons, a hand-lettered listener board (note + deadline per villager), a wind-vane readout, named denials as toasts, and the WIND & ECHOES / HARMONY "?" chips.

**Design decisions worth recording**

- *The sketch vs. the gate.* The M1 sketch said Tower 1 is "1 bell, 1 listener". That is mathematically incompatible with the random-act 0/100 gate: a single correct ring is found by uniform random choice with P ≈ 15–45%, so blind ringing would win often. The towers therefore keep the sketch's identities (tutorial chain / two voices / first gust) but with a real carillon tower — 14 bells per tower, only a few of them the right ones, ordering chains through the join-the-square rule, and staggered tight deadlines — so reading the square is the skill. The gate outranks the sketch (Harborlight M1 lesson).
- *The wave stops at listeners.* The spec says the wave travels "until edge/wall/listener", so it stops at the first listener it reaches. A satisfied listener "joins the square" (GOAL.md's own words) — their cell opens, which is what makes ordering puzzles possible and is mechanically necessary for any wave-path level.
- *Deadlines are effectively par+1 for the winning ring.* The late check fires only for listeners still unsatisfied at the end of a turn past their deadline, so a ring that satisfies the last listener on the turn after its deadline still wins (win beats late). This matches the Sunroot precedent and keeps the towers forgiving for humans while the ordering + decoys keep them hard for bots.
- *Greedy bots are defined as one-strategy, not board-reading.* Ring-nearest (list order) and ring-loudest (lowest note first) both open on decoy bells — the correct bells are deliberately not first in list order and not the loudest. A "smart greedy" that rings the bell satisfying the most listeners would win Tower 1, so it is not the gate; the gate is the one-strategy bot, per the milestones.

**Tests**

- `npm test`: smoke 105/105 (solver pars 4/5/6, replay wins at par, rank S, score parts, denials, deadlines, budget, win-beats-late-beats-budget, gust bend, echo + harmony synthetic levels, solveFromRun) + bot gates all pass.
- Bot numbers: decision bot clears all 3 towers at par (4, 5, 6); no-input 0 wins; ring-nearest 0 wins; ring-loudest 0 wins; random-act 0/500 on every tower (100 seeds × 5 bases); wind-blind fails Tower 3, clears Towers 1–2.
- `npm run render-check`: menu over live demo, real canvas clicks clear Tower 1 at par 4 (score 2350, Rank S), best saved, Tower 2 unlocks, spent-bell denial named, wait/restart/pause, late loss named, music lift, a11y toggles persist — zero console/page errors.
- `npm run tail-check`: deep links `?tower=2&unlock=1` / `?unlock=1`, portrait fit, HUD overflow at 1280×720 — zero console/page errors.
- `npm run screenshots`: size sweep 1280×720 / 2560×1080 / 1080×2340, inspected by eye — no clipped or overlapping elements.

**Known issues**

- The tower holds 14 bells per tower and the HUD shows 14 brass buttons; on narrow portrait screens the button row wraps to two lines (by design — the HUD still fits, verified in tail-check).
- `node_modules` is a symlink to the copperdeep tree for local testing; the repo itself needs `npm install` for the Playwright dev dependency (CI only runs smoke + bot, which need no install).
- M1 has no Endless mode and no scorecard yet (the PEAK scorecard is an M5/M6 gate).

**What M2 should do**

- 12 hand-crafted towers with distinct layouts, wind profiles, wall placements, and strictly increasing pars from Tower 3 on.
- Plant the M4 seeds: gust cells that will later bend waves in new ways, wall placements that will later echo, deadline markers that will later turn.
- Keep the bot gates green on all 12; live FUN playtest GO on a spread of towers (early, mid, late).
