# Carillon

**A 3D bell-ringing wave puzzle.** An alpine village square at dusk, a tower full of brass bells, and listeners waiting for their note. Ring the bells so their sound reaches every villager before the tune ends — while the wind bends the waves across the square.

Ring one bell per turn. Its sound wave travels across the square in the direction the bell faces — straight, bending with the wind in gust cells — and must reach every listener before their deadline. A wave stops at the first villager it reaches: the right note satisfies them, the wrong note is swallowed. A satisfied villager joins the square, so later waves pass through where they stood — the villager in front must hear their note before the wave behind them can get through.

**Play it:** https://namdev-muse.github.io/carillon/

![Menu](docs/screenshots/menu-1280x720.png)
![Active play](docs/screenshots/gameplay-1280x720.png)
![Mid-tune — two listeners have joined the square](docs/screenshots/gameplay-mid-1280x720.png)
![Tower complete](docs/screenshots/complete-1280x720.png)
![Tower 3 — the first gust](docs/screenshots/tower3-1280x720.png)

## How to play

- **One ring per turn.** Click a bell — or its brass button, or press its number key — and its wave travels the square. Each bell rings only once per tune: the clapper needs resetting. **Space** waits a turn.
- **Reach every listener** — each villager waits for one note, by their deadline — inside the turn budget.
- **The wind bends the waves.** A wave crossing a gust cell turns to follow the wind. Read the wind vane before you ring.
- Denied rings cost nothing and always name the reason (spent bell, no wave path). There is **no suggested bell**: reading the square is the skill.
- Score: 1000 for clearing, 300 per listener, 50 per turn spare. Best score and rank (S within 1 ring of par · A within 4 · B any other clear) are saved per tower; clearing unlocks the next. Restart is instant.

## Towers (M1)

| Tower | Name | Listeners | Par | Notes |
|---|---|---|---|---|
| 1 | First Bell | 4 | 4 | The tutorial chain: ring in order, front villager first |
| 2 | Two Voices | 5 | 5 | Two melodies, staggered deadlines |
| 3 | The First Gust | 6 | 6 | The south wind bends the low C down to the square |

Pars are solver-certified (exact BFS over rung-mask × satisfied-mask). Budgets are par + 3.

## Depth systems (locked at M1, defined + unit-tested in `physics.js`)

- **Wind & Echoes** — gusts bend waves today; stone walls will echo them back across the square in a later milestone (the `echo` rule is implemented and tested, M1 levels don't use it).
- **Harmony** — one day the choir will ask for two notes at once (chord listeners are implemented and tested, M1 listeners are single-note).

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
npm run serve        # local server on :8962
```

## Bot gates (all measured, see `tests/bot.js`)

- Decision bot (exact BFS, replayed through the public ring inputs) clears every tower at par.
- No-input, ring-nearest, and ring-loudest bots lose every tower.
- Random-act bot wins **0/500** on every tower (100 seeds × 5 seed bases).
- Wind-blind bot (solver with gusts disabled) fails Tower 3 — the gust is the only route to Marta — and clears the calm Towers 1–2.

## License

MIT — see [LICENSE](LICENSE).
