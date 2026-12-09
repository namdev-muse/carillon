# Carillon — DEVLOG

## v0.5.1 — post-playtest fixes (2026-12-09)

The M5 live playtest (Tower 1 cleared at par+1, Rank S 2300; Tower 8 not cleared) returned NO-GO on two findings. **Menu title blank on reload** — after a browser reload the title/tagline never appeared (in the DOM, opacity stuck at 0); the staggered entrance was the only menu change since the verified M4 menu, so it is removed and the menu is back to panel pop-in only. A headless probe could not reproduce the blanking (opacity 1 after reload there), but the live observation stands and the revert returns to known-good behaviour. **Tower 8 unplayable blind** — deadlines 1..11 in strict order meant the first ring had to be exactly right; shifted +1 (2..12, budget 14, par 11 unchanged) for one learning ring. The stale-toast-after-R report also did not reproduce in the probe (toast empty + hidden right after R); no change. Smoke 256/256 + bot all gates after the shift; render-check 44/44, 0 console/page errors, re-run after the shift.

## v0.5.0 — M5 graphics & menu max-out (2026-12-09)

The PEAK pass: the square finally looks like the dusk village it is, and the menu is a showpiece instead of a panel.

**What shipped**

- **Exposure & bloom re-tuned** — tone-mapping exposure 1.12 → 0.95, bloom strength 0.32 → 0.25 and threshold 0.86 → 0.92. The M4 scorecard's headline defect was the foreground rooftops blowing out to white slabs under bloom; the snow caps are dulled too (0xf4f1e8 → 0xd6d0c2, shared across village caps, wall caps and ridge caps) so the white reads as snow, not glare.
- **Stone-course walls** — echo walls wear a procedural canvas texture (horizontal courses, offset joints, shade variation, darker grout) instead of a flat block; the M4 scorecard scored materials 1 for "flat white floor, flat brass, plain wall blocks".
- **Foreground houses pushed out and kept low** — the three front houses stood at z 7.5/8.2 and occluded the square's front row (Petra). They now stand at z 9.6/10.2, capped at ~1.9 tall with a lower roof, so the front row reads.
- **Facing arrows on a dark slate underlay** — the gold arrows (0xe8c85a) washed out on the pale paving; a 55%-opacity dark quad now sits under each arrow so the direction reads at a glance.
- **Heard listeners light a lantern** — a satisfied villager's carried lantern lights and their coat warms as they walk to the gathering spot by the tower. Progression is now visible in the 3D square, not just the listener board (the M4 scorecard's rewards gap).
- **Menu max-out** — the menu eases in piece by piece (rule → title → subtitle → tagline → actions, 40–300ms stagger) under a gently swaying title bell; panels already had the overshoot pop-in from M1.
- **M4 live-playtest polish** — pops live 2400ms and toasts 4000ms (the M4 browser could not freeze a 1500ms pop in a screenshot); `hideToast()` now clears the toast *text* from the DOM, so Try Again leaves no stale warning behind; **R restarts from the win and lose panels** (it previously did nothing on the win panel).

**Tests**

- `npm test`: smoke **256/256** + bot all gates.
- `node tests/render-check.js`: **44/44** (42 carried + 2 new M5 checks: R restarts from the complete screen, a satisfied listener lights a lantern; the stale-toast check now also asserts the toast *text* is cleared from the DOM), 0 console/page errors. Re-run after the v0.5.1 patch (menu stagger removed, Tower 8 deadlines +1): still **44/44**, 0 errors.
- `node tests/tail-check.js`: **12/12**, 0 errors.

## v0.4.0 — M4 depth systems (2026-12-09)

The two systems that were defined and locked since M1 are live in the late towers, and they change how the towers play: wind and echo decide the route, harmony decides the order, and one-strategy play fails the late game.

**What shipped**

- **Echo (Towers 8 + 10)** — a wave that hits a stone wall head-on now reverses and travels back across the square. Each echo tower hides a listener behind a bell, where no direct wave can ever reach them: Tower 8's Stefan stands at (0,4) behind the E bell at (1,4), and only the echo off the wall at (3,4) reaches him; Tower 10's Clara stands at (1,2) behind the G bell at (4,2), and her echo off the wall at (5,2) only sings once Ingrid has heard her wind note (an unheard Ingrid swallows the returning wave). The echo is marked where it happens: an "Echo off the stone!" pop, a cool burst at the wall, a low repeat tone, and the wave animation now shows the whole journey — bell, stone, and back — instead of starting at the wall.
- **Harmony (Towers 11 + 12)** — Clara (Tower 11) waits for D+E, Anya (Tower 12) for F+A. Each wave that reaches them adds its note; their bubble lights the heard notes, their board pip reads as half-heard, and the lane behind them stays blocked until the chord is complete. A chord costs two rings for one listener, so the chord towers run one ring over their listener count (pars 15 and 16, budgets 18 and 19). The second chord note arrives by a dedicated bell: Tower 11's E bell at (6,4) faces north straight down column 6 to Clara, Tower 12's A bell at (6,0) faces south straight down column 6 to Anya.
- **Wind gauge** — the HUD wind readout now counts the wind's strength: direction, how many gust cells the square holds, and how many have bent a wave this tune, with a thin brass bar that fills as gusts are used. The gusts keep working after they are counted — the gauge is state, not a resource.
- **Stale-state fixes (M3 live-playtest findings)** — a fresh tune no longer inherits the last tune's toast (hidden + timer cleared on restart, win, and loss), leftover pops are cleared, and the pooled particles are deactivated on restart and on quitting to the menu, so win bursts no longer drift into the next run or the menu backdrop.
- **Chips unlocked** — the WIND & ECHOES and HARMONY chips now describe the live rules on click instead of saying "locked", and the how-to panel teaches both systems.

**Tests**

- `npm test`: smoke **256/256** + bot all gates.
- `node tests/render-check.js`: **42/42** (33 carried + 9 new M4 checks: echo satisfies + names the wall, echo trauma, chord partial pop + pip, chord clear at par 15 / score 5350, wind gauge 0/1 → 1/1, restart clears toast + particles), 0 console/page errors.
- `node tests/tail-check.js`: **12/12**, 0 errors.

**Design decisions worth recording**

- *An echo-only listener must stand behind the bell.* The return leg retraces cells the direct wave already passed, so any listener on it (except behind the bell) is directly reachable. The design rule is now written in `physics.js`: bell, wall one or two cells ahead, listener one or two cells behind the bell, and no other bell of that note with a line to them.
- *A wall first-step is a bounce, not a denial — but only with echo.* Tower 10's echo bell faces its wall one cell away, so the old `firstStepBlocked` denied the ring. The rule now takes the level's echo flag: a wall first-step bounces (a real ring, costs a turn), the edge is still blocked. The echo-blind solver clone (echo: false) still denies it, which is what makes the echo-blind gate work.
- *A chord's second note needs a dedicated bell whose path matches nobody else.* The smoke invariant is chord-aware now (one bell per note waited for; a bell matches at most one listener). The first chord designs failed it: a second note borrowed from another listener's bell always matched two listeners geometrically, so both chord towers use a dedicated column bell whose note no other listener in that column waits for (E for Clara — Anya/Bram/Greta want G/A/C; A for Anya — Bram/Greta/Otto want C/G/F).
- *The wind gauge counts use, not a resource.* Gusts bend every wave that crosses them and never run out; inventing a depleting gust would have changed the solver's state space for a display. The gauge shows direction + total gust cells + bent-so-far, which is honest state and still makes the wind countable.

## v0.3.0 — M3 feel & juice (2026-12-09)

Every event now fires its full feedback bundle within ~100ms, and no event is silent anymore. The highest-value fixes from the M1/M2 playtests land here: wrong rings read, waves read, the score runs live, buttons and bells are one instrument, and deadlines explain themselves at the moment they matter.

**What shipped**

- **Wrong-note readability** — a ring that reaches a listener who wanted another note used to look like nothing happened. Now the listener shakes their head, a rose burst marks the swallowed wave, a "Wrong note!" pop lands on them, the toast names them ("Marta wanted C — the E wave was swallowed"), and a dissonant minor-second tone sounds. Trauma 0.18, no hit-stop.
- **Wave legibility** — the travelling arc is thicker (tube 0.09 → 0.14), carries a bright pulsing head at the front, and leaves brighter, longer-lived trail discs. Gust bends are marked where the wave turns: a cool burst plus a "Wind bends the wave" pop, on top of the existing whoosh.
- **Live score** — the HUD score was 0 until the tune ended. It now runs live at 300 per listener heard (the clear + spare bonuses still land only on a win), with a "+300" pop on every satisfied listener and a one-time pop animation on the board pip that flips.
- **Button↔bell hover link** — hovering a brass button grows its bell's note plaque and brightens its facing arrow; hovering a bell on the canvas lights its button. One shared hover state, both directions, keyboard focus included.
- **Deadline explanation** — the first time a listener is one turn from their deadline, a toast names them and their deadline ("Marta must hear C by turn 2 — one turn left!") plus a "by turn 2!" pop on the villager, once per listener per tune. A one-turn-left budget warning fires the same way. Listener pips carry a full "waits for X, by turn N" tooltip. Nothing here is an oracle: it names the listener and the deadline, never the bell to ring.
- **Hint contrast** — the hint and flow lines washed out over the white foreground rooftops; both now sit on a dark ledger backing.
- **Feedback tiers, completed** — ring (small: tone + swing + note pop + wave + trauma 0.16), satisfied (medium: burst + "Heard! +300" + tone + trauma 0.30 + 0.05s hit-stop + flash), denied per reason (small: named toast + pop + button shake + trauma 0.08, still costs no turn), missed wave (small: soft falling tone + toast + pop + trauma 0.06), late/clear/fail as before (clear 0.55 + 0.12s hit-stop + flash; fail 0.40). Chord and echo tiers stay locked for M4 — their sim rules exist, no level uses them yet.
- **Music lift, verified** — the generative pad + pentatonic arpeggio already gained a voice per satisfied listener (M1); the render check now asserts voices 1 → 2 after the first satisfy, and the satisfied bell tone doubles as the lift flourish.

**Tests**

- `npm test`: smoke **235/235** + bot all gates (unchanged sim — M3 is shell-only).
- `node tests/render-check.js`: **33/33** (26 carried + 7 new M3 checks: wrong-note naming, wrong-note trauma, nobody-heard, button→bell hover, bell→button hover, live score 300, deadline warning by name), 0 console/page errors.
- `node tests/tail-check.js`: **12/12**, 0 errors.

**Design decisions worth recording**

- *Wrong rings are the teaching moment.* In the M1/M2 playtests the most confusing second in the game was ringing E first on Tower 1 and watching the wave die at Marta with no explanation. The fix names the listener and the note they wanted — the player learns the ordering rule from the failure itself, which is exactly the itch.io "learn by rehearsal" pattern.
- *The deadline warning is state, not an oracle.* It fires from the listener's own deadline and the current turn — the same information the board already shows — just surfaced at the moment it becomes urgent. It never names a bell.
- *Hover is one state, not two.* The button row and the 3D tower share `state.hoverBellId`; either side sets it, the animate loop mirrors it to the other side. That keeps the two directions from ever disagreeing.

## v0.2.0 — M2 level craft (2026-12-09)

Twelve towers now stand in the square. M2 adds nine hand-crafted towers (pars 7–15, solver-certified, strictly increasing from Tower 3 on), each with its own layout, wind profile, wall placement, and par — no bigger-numbers scaling, new shapes instead.

**What shipped**

- **Nine new towers** — The Market Square (two lanes + a single, interleaved deadlines), The South Wind (Rosa hears only the gust-bent wave), The Colonnade (roof bells sing straight down a column lane; a wall at (3,1) blocks the low bells), The North Wind (the gust lifts the low A up from the valley), The Garden Wall (three lanes + a pair; walls as M4 echo seeds), The East Wind (the wave climbs the west wall, then bends east), The Walled Song (wind + wall: Ingrid's corner is gust-only), The Long Evening (four lanes, one long tune — pure ordering), The Full Carillon (wind-lane + two lanes + a walled single reached only by a roof bell that must pass three already-satisfied listeners + a four-voice lane).
- **One bell per listener, asserted.** A new permanent smoke check traces every bell's wave with all listeners satisfied and proves each listener is reachable by exactly one bell and each correct bell matches exactly one listener (decoys match none). The probe caught real design slips during the build — W-facing decoys placed on the third listener's cell, E-bells at x=6 whose first step leaves the board, decoys whose first step is a wall, and a wind bell that could also reach the four-voice lane's first listener — all fixed in the levels, never by weakening the check.
- **Bot gates green on all 12** — decision bot clears every tower at par (4–15); no-input / ring-nearest / ring-loudest lose everywhere; random-act 0/500 on every tower; wind-blind fails the six wind towers (3, 5, 7, 9, 10, 12) and clears the six calm ones. Slowest solver time: ~3ms per tower.
- **No game-code changes needed** — `game.js` builds every tower from `LEVELS` (grid, bells, listeners, wind, walls), so the nine new towers render and play with zero shell changes. Render-check 26/26, tail-check 12/12, zero console/page errors.

**Design decisions worth recording**

- *Lanes are the level grammar.* A lane is one row: three bells facing east, three listeners behind a one-cell gap, notes distinct within the lane. Chains force order through the join-the-square rule; deadlines interleave lanes into one global order. Wind lanes put the first listener in the gap column, reachable only by a gust bend; wall lanes block the straight bells so a roof (column) bell is the only route; the finale's walled single is reached by a roof bell whose wave must pass three already-satisfied listeners. Every variant is the same grammar, recombined — which is why the solver stays at ~3ms and the uniqueness check holds.
- *Decoys are load-bearing.* Every level lists 12–19 decoys first, so list-order greedy opens on them and the tight deadlines (deadline = intended turn) end the tune before the right bell is ever rung. A decoy must waste a turn: first step open, note mismatching every listener in its path — a blocked bell is a free skip, not a decoy.
- *The M1 subagent failed before writing anything* (token cap, no files changed) — the M2 run implemented the levels directly, with a scratch probe (`/tmp/m2-probe.mjs`) as the design loop: write, probe, fix, re-probe until green, then fold the probe's checks into `tests/smoke.js` permanently.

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
- `npm run screenshots`: 1280×720 set (menu / gameplay / mid-tune / complete / tower 3) inspected by eye — no clipped or overlapping elements. The 2560×1080, 1080×2340 and gameover-late shots are **not captured**: the swiftshader compositor cannot produce them (both capture paths time out 3/3, DSF 1 and 2). `tests/sweep-remainder.js` (`npm run sweep-remainder`) exists to capture them on a non-swiftshader browser. Responsive behavior is covered by the tail-check's portrait-500×900 and HUD-overflow checks.

**Known issues**

- **Raycast race after Play/replay (fixed).** Rebuilt bell meshes kept an identity `matrixWorld` until the next render, so a fast click right after Play/replay raycast the bells at the origin and missed. Fixed with `boardGroup.updateMatrixWorld(true)` at the end of `buildLevelView`.
- **Screenshot capture under swiftshader (infra).** CDP `captureScreenshot` can spin the GPU process forever — it is now raced against a 30 s timeout with a `page.screenshot` fallback and 3 attempts in all shot helpers. Orphaned `chrome-headless-shell` processes from killed runs accumulate and starve swiftshader — kill them by PID before a capture run. The 2560×1080 / 1080×2340 / gameover-late shots remain uncaptured for this reason (see Tests above).
- The tower holds 14 bells per tower and the HUD shows 14 brass buttons; on narrow portrait screens the button row wraps to two lines (by design — the HUD still fits, verified in tail-check).
- `node_modules` is a symlink to the copperdeep tree for local testing; the repo itself needs `npm install` for the Playwright dev dependency (CI only runs smoke + bot, which need no install).
- M1 has no Endless mode and no scorecard yet (the PEAK scorecard is an M5/M6 gate).

**What M2 should do**

- 12 hand-crafted towers with distinct layouts, wind profiles, wall placements, and strictly increasing pars from Tower 3 on.
- Plant the M4 seeds: gust cells that will later bend waves in new ways, wall placements that will later echo, deadline markers that will later turn.
- Keep the bot gates green on all 12; live FUN playtest GO on a spread of towers (early, mid, late).
