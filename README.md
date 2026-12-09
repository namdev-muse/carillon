# Carillon

**A 3D bell-ringing wave puzzle.** An alpine village square at dusk, a tower full of brass bells, and listeners waiting for their note. Ring the bells so their sound reaches every villager before the tune ends — while the wind bends the waves across the square.

Ring one bell per turn. Its sound wave travels across the square in the direction the bell faces — straight, bending with the wind in gust cells — and must reach every listener before their deadline. A wave stops at the first villager it reaches: the right note satisfies them, the wrong note is swallowed. A satisfied villager joins the square, so later waves pass through where they stood — the villager in front must hear their note before the wave behind them can get through.

**Play it:** https://namdev-muse.github.io/carillon/

![Menu](docs/screenshots/menu-1280x720.png)
![Active play](docs/screenshots/gameplay-1280x720.png)
![Mid-tune — two listeners have joined the square](docs/screenshots/gameplay-mid-1280x720.png)
![Tower complete](docs/screenshots/complete-1280x720.png)
![Tower 3 — the first gust](docs/screenshots/tower3-1280x720.png)
![A wrong note is swallowed — the game names the listener](docs/screenshots/wrong-note-1280x720.png)

## How to play

- **One ring per turn.** Click a bell — or its brass button, or press its number key — and its wave travels the square. Each bell rings only once per tune: the clapper needs resetting. **Space** waits a turn.
- **Reach every listener** — each villager waits for one note, by their deadline — inside the turn budget.
- **The wind bends the waves.** A wave crossing a gust cell turns to follow the wind. Read the wind vane before you ring — the gauge shows how many gust cells have bent a wave this tune.
- **Stone echoes.** A wave that hits a stone wall head-on echoes back across the square. A listener standing behind a bell can only hear the echo.
- **Harmony.** Some listeners wait for two notes at once. Each wave that reaches them adds its note; their bubble shows which notes have been heard. One note is never enough.
- Denied rings cost nothing and always name the reason (spent bell, no wave path). There is **no suggested bell**: reading the square is the skill.
- Score: 1000 for clearing, 300 per listener, 50 per turn spare. Best score and rank (S within 1 ring of par · A within 4 · B any other clear) are saved per tower; clearing unlocks the next. Restart is instant.

## Towers (M2 — 12 towers)

| Tower | Name | Listeners | Par | Notes |
|---|---|---|---|---|
| 1 | First Bell | 4 | 4 | The tutorial chain: ring in order, front villager first |
| 2 | Two Voices | 5 | 5 | Two melodies, staggered deadlines |
| 3 | The First Gust | 6 | 6 | The south wind bends the low C down to the square |
| 4 | The Market Square | 7 | 7 | Two lanes + a single, interleaved deadlines |
| 5 | The South Wind | 8 | 8 | Rosa hears only the gust-bent wave |
| 6 | The Colonnade | 9 | 9 | Roof bells sing straight down; a wall blocks the low bells |
| 7 | The North Wind | 10 | 10 | The wind blows up from the valley |
| 8 | The Garden Wall | 11 | 11 | Three lanes + a pair; Stefan hears only the echo off the wall |
| 9 | The East Wind | 12 | 12 | The wave climbs the west wall, then bends east |
| 10 | The Walled Song | 13 | 13 | Wind + echo: Clara hears only the echo, once Ingrid has heard |
| 11 | The Long Evening | 14 | 15 | Four lanes, one long tune — Clara waits for D+E |
| 12 | The Full Carillon | 15 | 16 | Wind, wall, and Anya's chord (F+A) |

Pars are solver-certified (exact BFS over rung-mask × satisfied-mask × chord-progress). Budgets are par + 3. Every listener is reachable by exactly one bell per note they wait for — no second chances for blind play (asserted in `tests/smoke.js`).

## v0.3.0 — feel & juice (M3)

Every ring now answers in under a second, on the bell, in the square, and on the board at once: the bell swings, a brighter golden wave with a pulsing head rides the path and leaves a longer trail, the listener's board pip pops, the score runs live (300 per listener heard), and the generative music gains a voice per satisfied listener. A wrong note is no longer silence — the listener shakes their head, a rose burst marks the swallowed wave, and the toast names them ("Marta wanted C — the E wave was swallowed"). A wave that reaches nobody says so. Gust bends are marked where the wave turns. Hovering a brass button lights its bell in the tower, and hovering a bell lights its button. A listener one turn from their deadline warns by name, once per tune, and the last turn of the budget warns too. The hint and flow lines now sit on a dark ledger backing so they read over the white rooftops.

## v0.5.1 — post-playtest fixes (M5, 2026-12-09)

The M5 live playtest returned NO-GO on two findings, both fixed here without changing the game: the staggered menu entrance could leave the title/tagline blank after a browser reload, so the stagger is removed (the menu is back to the verified M1–M4 behaviour — panel pop-in only, elements visible by default; the swaying title bell stays); and Tower 8's strict 1–11 deadline sequence was unplayable blind (the first ring had to be exactly right), so its deadlines shift +1 (2–12, budget still 14, par still 11) to give one learning ring. The stale-toast-after-R report did not reproduce in a headless probe (toast text is empty and hidden right after R); no change made. The physics.js header comment that still said v0.4.0 is fixed.

## v0.5.0 — graphics & menu max-out (M5, PEAK bar)

The square finally looks like the dusk village it is. **Exposure and bloom re-tuned** (1.12 → 0.95, bloom 0.32/0.86 → 0.25/0.92) so the snow caps and pale paving stop blowing out to white; the snow itself is dulled to a colder grey. **Echo walls wear a stone-course texture** instead of flat blocks, and the **foreground houses were pushed out and kept low** so they no longer occlude the square's front row. **Facing arrows sit on a dark slate underlay** so the gold reads on the pale paving. **Heard listeners light a lantern they carry** and warm as they gather by the tower — progression you can see in the square, not just on the board. The **menu eases in piece by piece** (rule, title, subtitle, tagline, actions) under a gently swaying title bell. And the three M4 live-playtest polish items are fixed: pops and toasts live long enough to read (2400ms / 4000ms), Try Again no longer leaves the old warning text in the DOM, and **R restarts from the win and lose panels** too.

## v0.4.0 — depth systems (M4)

The two locked systems are live in the late towers. **Wind & Echoes:** stone walls now throw the sound back — a wave that hits a wall head-on reverses and travels back across the square. Towers 8 and 10 each hide a listener behind a bell, where only the echo can reach them (Tower 10's echo only sings once Ingrid has heard her wind note). The echo is marked where it happens ("Echo off the stone!" + a cool burst + a low repeat tone), and the wind gauge counts how many gust cells have bent a wave this tune. **Harmony:** Towers 11 and 12 each hold a chord listener — Clara waits for D+E, Anya for F+A. Each wave that reaches them adds its note; their bubble lights the heard notes, their board pip reads as half-heard, and the tune only counts them when both notes have landed. A chord costs two rings for one listener, so the chord towers run one ring over their listener count (pars 15 and 16). Also fixed: a fresh tune no longer inherits the last tune's toast, and win particles no longer drift into the next run or the menu.

## Depth systems (live at M4)

- **Wind & Echoes** — gusts bend waves, and stone walls echo them back across the square (live in Towers 8 and 10). The wind gauge shows how many gust cells have bent a wave this tune.
- **Harmony** — the choir asks for two notes at once (live in Towers 11 and 12): Clara waits for D+E, Anya for F+A. A chord listener blocks its lane until both notes have been heard.

## Tech

- Three.js 0.160.0 via pinned jsdelivr import map, no build step, static files on GitHub Pages.
- Pure deterministic sim in `physics.js` (no DOM, no Three.js, no `Math.random`); an exact solver certifies every par.
- Web Audio bell tones per note (additive synthesis) plus generative music that gains a voice per satisfied listener.
- Desktop-first 1920×1080, mouse + keyboard, discrete taps only — no holds.

## Development

```bash
npm test            # smoke + bot harness (anti-slop gates)
npm run render-check # headless browser: menu, real-click playthrough, denials, a11y
npm run tail-check   # deep links, a11y toggles, portrait, HUD overflow
npm run screenshots  # size sweep + docs/screenshots copies
npm run sweep-remainder # the 2560x1080 / 1080x2340 / gameover shots (needs a non-swiftshader browser)
npm run serve        # local server on :8962
```

## Bot gates (all measured, see `tests/bot.js`)

- Decision bot (exact BFS, replayed through the public ring inputs) clears every tower at par (4–13, 15, 16).
- No-input, ring-nearest, and ring-loudest bots lose every tower.
- Random-act bot wins **0/500** on every tower (100 seeds × 5 seed bases).
- Wind-blind bot (solver with gusts disabled) fails the wind Towers 3, 5, 7, 9, 10, 12 — a gust bend is the only route to at least one listener there — and clears the calm Towers 1, 2, 4, 6, 8, 11.
- Harmony-blind bot (solver with chord requirements disabled, replayed through the real rules) fails the chord Towers 11 and 12 — one note is never enough — and clears the single-note Towers 1–10 at par.
- Echo-blind bot (solver on a clone with echo disabled) fails the echo Towers 8 and 10 — only the wall's echo reaches the listener behind the bell — and clears the non-echo towers at par.

## License

MIT — see [LICENSE](LICENSE).
