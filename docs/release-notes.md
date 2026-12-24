# Release notes — Siege by Trebuchet

## v0.2.0 — expansion (2026-12-24)

- **Ten new levels, 11–20**, from The Beacon Hills to The Imperial Citadel.
- **Four new kinds of ammo:** boulder (level 11), breach shot (13), quake shot (15) and
  wildfire pot (17). Breach shot flies through walls; quake shot makes stone brittle for
  the next shot.
- Keys 1–9 and 0 choose ammo. The ammo strip wraps on wide screens and scrolls on phones.
- **Fixed:** castles on hills (levels 4 and 9) slowly crept apart while the player aimed.
- Saves from v0.1.0 carry over.

Approved by the owner and released as `v0.2.0-expansion`.

## v0.1.0-mvp

**Released 2026-12-23** at <https://psylsph.github.io/castle-attack/>, tagged
`v0.1.0-mvp`. The device checks below marked *owner* are the only open items.

## Scope

Browser-based 3D physics puzzle game, MVP per the spec §22: ten JSON-defined
levels of increasing difficulty, a physics-driven trebuchet (power, angle,
counterweight, sling release), five special ammo types with unlock gating,
modular destructible castles with pooled debris, scoring with 1–3 stars and
local progression, desktop + mobile controls. Three.js rendering over Rapier
physics, TypeScript + Vite, no backend.

## Stage 7 measurements (2026-12-23)

### Performance (T7.4, T7.11)

Production build, 1280×720, headless Chrome on the desktop GPU, vsync off.
`node scripts/measure-perf.mjs` reproduces these against `vite preview` or the
deployed URL.

| Measure | Result | Target | |
|---|---|---|---|
| First load, cold cache (deployed, real network) | ready in 1490 ms, 2.48 MB, 33 requests | < 3 s | ✓ |
| First load, local preview | ready in 422 ms, 3.37 MB, 34 requests | < 3 s | ✓ |
| level_010, 5 shots (deployed) | min FPS 263, worst frame 42.9 ms, 103 draw calls, no errors | 60 FPS desktop | ✓ |
| level_010, 5 shots (local) | min FPS 1535, worst frame 12.3 ms, 102 draw calls | 60 FPS desktop | ✓ |
| level_010 debris / errors | cap never approached, no console errors | — | ✓ |
| Mobile 30–60 FPS | not measured here — needs a real phone | 30+ FPS | owner |

The deployed smoke test (T7.11, desktop) loads the level select, opens
level_010 and fires five shots without errors. The single 42.9 ms frame on the
deployed run is a load hitch, not a sustained drop (minimum stays at 263).

The lowest phone reading on record is 60 FPS on an iPhone (level 1,
2026-12-22, before the river and extra trees — see `docs/balance.md`). The
iPhone check on level 10 is still open.

### Memory (T7.6)

- Ten restarts of one level: geometry, texture and node counts return exactly
  (`tests/e2e/loop.spec.ts`).
- Two full passes over all ten levels (`tests/e2e/memory.spec.ts`): the
  geometry count rises 50 → 57–58 on the first pass, then plateaus — shared
  asset geometries upload to the GPU when a model is first drawn and are
  cached on purpose. The second pass grows nothing further, and the JS heap
  after a forced GC stays within 10% of baseline. Per-level disposal is exact.

### Test suite

- 150 unit + physics tests (`npm test`), including the stage 7 stability
  suite (`tests/physics/stability.test.ts`): 1000-step tower, no tunnelling at
  80 m/s, debris cap under a 150-block destruction storm, chain-shot joint at
  60 m/s.
- 13 browser tests (`npm run test:e2e`): full loop, both outcomes, save
  persistence, ammo economy, broken-level handling, phone viewport smoke
  (390×844, touch), cross-level memory gate.

### Browser matrix (T7.7)

| Browser | Device | Result |
|---|---|---|
| Chrome | desktop (dev machine) | 13/13 e2e tests pass — full playthrough, win + loss paths, saves, mobile viewport smoke |
| Firefox | desktop | **blocked here** — Playwright 1.66 does not support Firefox or WebKit on ubuntu20.04 (same limit as Chromium). On a supported machine: `SIEGE_BROWSER=firefox npx playwright test --browser=firefox` |
| Edge | desktop | not installed here — owner |
| Safari | macOS / iOS | cannot run on Linux — owner |
| Chrome | Android | owner |

## Known limits

- `?debug` enables the dev overlay and perf sampling, in dev and production
  alike; without it the overlay never shows.
  Deliberate: it is the only way to read FPS on a real phone. The tower
  sandbox (`?level=tower`) stays dev-only.
- The bundle warns about chunks over 500 kB (Three.js + Rapier). Not
  code-split; the load is still well under the 3 s target.
- Simulated players balance the levels; a human playthrough of 1–10 is still
  open (stage 6).

## Backlog

Anything cut from the MVP lives in [`backlog.md`](backlog.md).