# 🦁 Clean the Zoo! — HTML build (3D)

Browser build of the full **Clean the Zoo!** design brief (the 26-page PDF, v1.0).
This is the playable proof of the whole design; the **Roblox port is the end goal**
and this build is its reference implementation.

**3D (2026-07-27):** the renderer is Three.js r160 (vendored in `lib/`) — a
walkable 3D zoo with fenced walk-in habitats (translucent "glass" walls on the
indoor houses), standee-style collectibles and life-size animals (per-species
emoji canvas textures on instanced quads), a procedural zookeeper, follow camera
with FIXED yaw (so standees never need billboarding), painted ground texture,
live 3D counter signs per pen, floating habitat banners, and 3D particles.
**The sim never changed**: it stays 2D `(x, y) → 3D (x, elevation, y)` in
`js/main.js`; `js/render3d.js` is a pure view layer. All `__ctz` tests pass
identically in 3D.

**Run it:**
```
C:\Users\kylef\tools\node\node.exe serve.mjs 8414
```
then open http://localhost:8414 (ES modules — needs the server, not file://).

## What's in (vs the brief)

- **The full roster** — exactly 120 species / 1,500 collectibles, per-species
  quantities straight from the brief (§5, all subtotals verified). Data-driven:
  adding a species is one line in `js/data.js`.
- **The map** (§3) — central disaster field + ten walk-in habitats placed per the
  brief's table (Top: Aquarium, Reptile House · Left: Outback, Jungle · Right:
  Savanna, Arctic, Farm · Bottom: Butterfly House, Entrance Pond, Forest), each
  with fences, a gate facing the field, and labeled species sections.
- **The loop** (§2) — search the field, pick up (E / click / tap), carry 1–5,
  read the name + habitat hint, walk it in, place in the **exact species pen**.
  Wrong pen = soft red rejection naming the right habitat; never deletes (§7).
- **The payoff** — correct placement transforms the mini into a life-size animal
  that wanders its pen (display cap 5; counters always show true progress, §6).
- **Economy** (§8) — Zoo Points: +10/place, +50/species, +250/habitat, +1000/zoo
  (total 24,500). Four upgrade lines at 100/350/1,000/2,500 per tier: Carrier
  (1→5), Whistle (off→4/7/10/14 studs ≈ 56–196 px magnet), Speed (+10%..+40%),
  Wrangler (exact-pen auto-place → near-pen → any carried). Total cost 15,700 —
  one full clean affords a max-out, as designed.
- **Saving** (§9) — localStorage: seed + placed spawn IDs (deterministic world
  regen), points, upgrades, timer, best time, tutorial state. Autosave 8s +
  beforeunload. "Scatter a Fresh Zoo" keeps points/upgrades/best.
- **Onboarding** (§15) — guaranteed Farm chicken at the entrance, arrow to the
  Farm, pen pulse, then hands-off.
- **HUD** (§12) — zoo % + timer top center, habitat progress top left, points +
  upgrades right, carry slots bottom, guide (full species directory), minimap,
  hover tooltips, end screen with time/best.
- **Audio** — WebAudio synth: pop / correct chime / gentle wrong cue /
  transformation flourish / habitat fanfare / full-zoo finale. Mute + particle
  toggles (accessibility, §7).
- Touch controls (joystick + action buttons), keyboard, mouse.

## Deferred to the Roblox phase

Multiplayer/shared server state, monetization passes (§10), daily missions,
badges/leaderboards, server-authoritative security (§11). The architecture maps
1:1 onto the brief's service list (SpawnService = seeded `genWorld`,
PlacementService = `placeById`/`tryPlaceSelected`, UpgradeService = `buyUpgrade`,
DataService = `saveGame`/`loadGame`), so the port is a translation, not a redesign.

## Testing

`window.__ctz` in the console: `.state()`, `.sweep(n)` (drives the REAL
pickup/place paths), `.buy(key)`, `.tp(x,y)`, `.hardReset()`, `.shot(w,h)`
(offscreen screenshot for the hidden Browser pane — POST it to a shot receiver).
`window.__ctzErrors` collects console/window errors. Verified: 1,500 unique IDs,
point ledger exact (24,590 incl. +90 test grant), save round-trip, full
completion → end screen + best time, upgrade caps, whistle/wrangler live.

## Gotchas (learned the hard way)

- **Habitat rects must never overlap** — a Farm/Forest overlap once put the
  Goose pen over the Gray Wolf pen and `penAt` resolved wrong. A boot-time
  assertion now console.errors on any overlap. Keep it.
- **The beforeunload autosave resurrects wiped saves** — any reset must set the
  `resetting` flag first (the Reset button and `__ctz.hardReset` do).
- The hidden Browser pane reports a 0×0 canvas AND never runs `view()` — so
  `__ctz.shot()` drives one frame with `dt=10` (snaps the camera lerp) before
  rendering + reading pixels in one synchronous task (same trick as Age of Toys).
- Newer emoji (🫎🪿🫏🪼, ZWJ polar bear) are pixel-probed at boot and swapped to
  fallbacks from `EMOJI_FALLBACK` when missing.
