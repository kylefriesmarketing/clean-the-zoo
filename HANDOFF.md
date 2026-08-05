# 🦁 CLEAN THE ZOO! — The Handoff Bible

**Written by Claude (Fable 5) on 2026-07-27 for Kyle (kylefriesmarketing / kfreezer666@gmail.com).**
Purpose: if this chat is ever lost, this ONE file lets Kyle — or any fresh Claude session —
recreate the project, understand every decision, and continue exactly where we left off.
It rides inside the game's own GitHub repo, so wherever the code is, this knowledge is.

---

## 1. What this is

**Clean the Zoo!** — a cozy 3D sorting game built from Kyle's 26-page design brief PDF
(`Clean_the_Zoo_Complete_Game_Design (1).pdf`, "Developer handoff v1.0" — originally a
Roblox commissioning brief). A zoo disaster scattered **1,500 miniature animals** (120
species) into a central field; the player returns each one to its **exact species section**
inside one of **ten walk-in habitats**; correct placement transforms it into a life-size
animal. Zoo Points buy four upgrade lines. The **end goal is a Roblox port** — this HTML
build is the playable reference implementation that proves the whole design.

- **LIVE:** https://kylefriesmarketing.github.io/clean-the-zoo/
- **Repo:** `kylefriesmarketing/clean-the-zoo` (GitHub Pages, main branch root; deploy = `git push origin main`)
- **Local:** `C:\Users\kylef\tools\node\node.exe serve.mjs 8414` → http://localhost:8414
  (ES modules — needs a server, not file://). Launch config `clean-the-zoo` in the
  workspace `.claude/launch.json`.
- **Workspace:** `C:\Users\kylef\Downloads\New folder\clean-the-zoo\` — the parent
  "New folder" holds many unrelated projects and its root .git is EMPTY/broken; this
  subfolder has its OWN real git repo.

## 2. Build history (one line each)

1. **2D build** (canvas top-down) — full brief scope, verified, deployed. Lives at git `9b54741`.
2. **3D conversion** — Three.js r160 (vendored `lib/three.module.js`), sim untouched.
3. **Living-zoo polish** — instancing perf pass, species motion, transformation beam,
   themed pen dressing, cloud shadows, ambient audio, title screen. (This commit.)

## 3. Architecture — the load-bearing ideas

```
index.html      all CSS + HUD/overlay DOM (title, upgrades, guide, end screen, touch)
js/data.js      ALL content & tuning: WORLD/FIELD/HABITATS layout, the 120-species
                roster (exact brief quantities — subtotals verified to 1,500),
                EMOJI_FALLBACK, UPGRADES (tiers+costs), POINTS, PLAYER, SAVE_KEY
js/main.js      the SIM + UI: world gen (seeded), pens/walls, pickup/carry/place,
                economy, save/load, tutorial, input (kb/mouse/touch), minimap, __ctz
js/render3d.js  the VIEW: Three.js scene — pure presentation, no game state
js/animals3d.js PROCEDURAL 3D ANIMALS: ~20 body-plan builders (quad/bird/penguin/
                owl/fish/ray/snake/lizard/frog/butterfly/primate/turtle/seal/crab/
                kanga/octopus/jelly/seahorse/starfish/hedgehog/ant/meerkat/squirrel)
                + a per-species param spec for all 120 → ONE vertex-colored merged
                BufferGeometry per species (feet at y=0, faces +Z, height/size =
                spec.h). Same geometry serves life-size displays AND the tiny field
                collectibles (miniScale). One shared Lambert vertexColors material.
js/audio.js     WebAudio synth sfx + per-zone ambient beds (no audio files)
serve.mjs       tiny static server
lib/three.module.js   vendored Three r160 (self-contained for GitHub Pages)
```

**Iron invariants:**
1. **The sim is 2D.** Everything gameplay lives in `(x, y)`; render3d maps it to 3D as
   `(x, elevation, y)`. The 3D layer NEVER holds game state — it reads `G` each frame.
   This is what made the 2D→3D swap safe and is what makes the Roblox port a translation.
2. **Data-driven content.** Adding a species = one line in `SPECIES` in data.js. Pens,
   signs, guide, textures, instanced meshes all derive from it. Never hardcode a species
   list anywhere else.
3. **Deterministic world.** `genWorld()` uses mulberry32(seed); spawn ids are contiguous
   per species in SPECIES order (`spStart` prefix sums in render3d rely on this). The save
   stores the seed + placed ids, not positions.
4. **Wrong placement never deletes** (brief §7). Rejection = message naming the correct
   habitat + red pen flash. Manual E in a pen auto-switches selection if a *different*
   carried animal matches (QoL, navigation still honest).
5. **Fixed camera yaw** (south of player, looking north). This is why the emoji-standee
   quads never need billboarding — one shared orientation (`STANDEE_TILT`). If you ever
   add camera rotation, every standee needs per-frame billboarding — think twice.
6. **Display cap** — max 5 life-size animals per species render; the counter always shows
   true progress (brief §6 "representative group").

## 4. The economy (all verified to the coin)

- +10/placement, +50 species complete, +250 habitat complete, +1,000 full zoo
  → total earnable per clean = **24,500**.
- Upgrade tier costs 100/350/1,000/2,500 (wrangler: 350/1,000/2,500, 3 tiers) →
  full max-out costs **15,700**. One full clean affords everything, as designed.
- Carrier 1→5 · Whistle 0/56/98/140/196 px magnet (4/7/10/14 studs × 14) ·
  Speed +0–40% · Wrangler: exact-pen auto → near-pen (130px pad) → any carried animal.
- "Scatter a Fresh Zoo" keeps points/upgrades/best (brief §9 round model).

## 5. Verification playbook (how we KNOW it works)

⚠️ `__ctz.sweep(n)` drains whatever is already in hand before it starts — without
that, a full carry at cap 1 makes the first pickup fail and the sweep silently
stops at 0 (looked like a completion bug; it was the harness).

`window.__ctz` in the console (all real code paths, no shortcuts):
- `.state()` — placed/points/upgrades/habs/errors summary
- `.tp(x,y)` `.pickNearest()` `.place()` — drive the loop
- `.sweep(n)` — teleport→pickup→teleport→place n animals through real functions
- `.buy(key)` `.give(n)` — economy; `.save()` `.hardReset()` `.enter()` (title button)
- `.meta()` — the live badges/missions state (lifetime, speciesEver, badges…)
- `.zoom(z)` — camera zoom 0.6–1.7 (persisted); `.rstats()` — render counters
- `.shot(w,h)` — offscreen screenshot (see traps §7)
- `window.__ctzErrors` — captured console/window errors; **must stay 0**

**The battery** (run after any change): pickup → cap enforced at tier 0 → wrong pen
rejects w/o deleting → correct pen +10 exactly → sweep first 18 (all Clownfish) = +230
exactly (180+50) → finish aquarium = +2,870 exactly (1,920+700+250) → buy denial/purchase/
max caps → save → reload → state identical → sweep everything + place leftovers →
complete:true, end screen, best time, every species full → "Scatter a Fresh Zoo" keeps
progress. Lifetime points after a full clean from zero = 24,500 (+ any test `give`).

## 6. What shipped beyond the basics (polish pass)

- **Species motion classes** (render3d `motions`): butterflies **fly** (hover+flutter),
  aquarium+koi/mallard/swan **swim** (glide+roll), 18 hoppy species **hop**, rest walk-bob.
  Sleepers lean (SLEEP_TILT).
- **Transformation payoff**: easeOutBack overshoot pop + newborn twirl + additive gold
  **light beam** (pool of 8) + confetti + chime.
- **Life-size tint aura** in `makeBigTex` — look-alike species (12 butterflies, 4 snakes)
  stay tellable at life size. Don't remove; it carries the exact-section design rule.
- **Themed pen dressing** (instanced): water slabs w/ opacity shimmer (aquarium+pond),
  flowers (butterfly), dry tufts (savanna/outback), green tufts (forest/jungle), hay (farm).
- **Indoor houses** (aquarium/reptile/butterfly): tall translucent glass walls (44 vs 24).
- **Cloud shadows** drifting across the ground; blob shadows under all animals/player.
- **Ambience** (audio.js `ambience(kind)`): 'outdoor' wind+songbirds, 'water' bubbles,
  'house' hush+chimes — switched on habitat change in main's update(); nodes+timers
  tracked and torn down on switch (beds must never stack).
- **Title screen** = the audio unlock (autoplay policy) — `#ov-title`, btn-enter.
- **Perf**: walls/pen frames/slabs/posts/dressing all InstancedMesh (~5 draws instead of
  ~700 meshes). Pen flash = per-instance color lerp on the slab InstancedMesh.

## 6b. The realism pipeline (2026-07-29)

Art direction is **stylised realism**, not photoreal — everything is built from
primitives, so anatomy/materials/lighting can be convincing but never photographic.
True photorealism needs sculpted or scanned meshes (Higgsfield `image_to_3d` is
~30cr per model ⇒ ~3,600cr for 120 species, plus rig/LOD work). Say so plainly
rather than over-promising.

What the renderer does now:
- **PBR + IBL**: `MeshStandardMaterial` everywhere, ACES filmic tone mapping,
  sRGB output, and a PMREM environment generated from a custom gradient **sky
  dome shader** (zenith/horizon/ground + a sun glow lobe). The env map is what
  makes materials read as lit-by-a-world.
- **Real shadow maps**: one directional key light, 2048², PCF soft. Its ortho
  shadow camera **follows the player** (±620 units) — a world-sized box would be
  mush. Blob shadows survive at low opacity purely as contact darkening.
- **Procedural surfaces**: `surface(kind)` builds a tiling colour canvas AND a
  Sobel-derived **normal map** (grass/sand/dirt/ice/straw/water/stone/jungle/
  snow/bark). Pen floors are one textured InstancedMesh **per habitat** so each
  enclosure has a real material (water is glossy + metallic-ish, ice smooth,
  straw rough).
- **Anatomy**: the quad/bird/fish plans build ribcage + loin masses, two-segment
  tapered legs with shoulder/haunch masses and feet, tapered muzzles with nose
  pads, side-set eyes with catchlights, and stripe patches laid on the flanks.

⚠️ **Exposure is the whole ball game.** Sun 1.75 + hemi 0.30 + envMapIntensity
~0.55 + `toneMappingExposure 0.78`. At 1.05 exposure the sand blew out to white.
And ground/pen albedo canvases are authored DARK on purpose — they are albedo,
not final pixels; bright paint reads as blown-out white once PBR lights it.

⚠️ Stripe hoops made of torus rings **float off** a tapered barrel — that was
tried and reverted. Stripes are flattened patches on the flanks/spine.

**Living world layer:**
- **3D grass**: ~35,000 instanced 3-triangle blades grown in TUFTS (≈5,000
  clumps × 7). Bending happens entirely in the vertex shader via a shared
  `uTime` uniform — zero CPU cost. ⚠️ two mistakes worth remembering: uniform
  scatter reads as scattered *spikes* (tuft them), and **`instanceColor`
  MULTIPLIES the material colour**, so a tinted material + tinted instances made
  blades darker than the lawn — the base material must be white. Paths are kept
  bare by distance-testing each tuft against every gate path segment.
- **Water** scrolls two texture layers (colour + normal) at different rates.
- **Walk cycle**: limbs live in pivot groups hinged at hip/shoulder; legs and
  arms counter-swing off `walkPhase` and ease back to a stand when you stop.
- **Physics audio**: `sfx.thud()` on landing (throttled 70 ms, and only within
  620 units of the player) and `sfx.rustle()` while actually shoving toys.
- **Trees** are layered: tapered trunk + boughs + 5 overlapping crown clumps
  (one sphere reads as a lollipop), conifers are 4 stacked thinning tiers.
  Foliage sways on the same `grassTimeUniform` wind clock.
- **Chest spill**: `phys.spill(x, z)` erupts every loose toy within 320 units of
  the chest — fired by `newZoo()` so a fresh scatter happens in front of you.

**Ambient life** (all free/procedural — no generated assets anywhere in this game):
- **Flyers**: 7 birds riding circular thermals (banking + wing flap by scaling
  the wing axis), 46 butterflies wandering the lawn, 26 dragonflies orbiting the
  water pens. Butterflies/dragonflies are culled to a box around the camera but
  keep wandering unseen, so the world doesn't "start" when you look at it.
- **Animal behaviour**: displays now cycle idle / walk / **graze** (head pitched
  down, bobbing) / **look** (head scanning) / sleep, and occasionally **call** —
  `sfx.call(idx)` derives pitch and shape from the species index, so every
  species has a consistent voice with no audio files. Calls only fire within 520
  units so the zoo isn't a wall of noise.
- **Particles**: footfall puffs tinted by surface (sand / habitat floor / grass),
  splash + expanding ripple ring when an animal is placed in a water pen,
  ripples trailing swimmers, and ~190 dust motes drifting in the air around the
  camera. ⚠️ untextured `PointsMaterial` draws hard SQUARES — every Points system
  uses `dotTexture()` (a soft radial sprite) or the motes read as confetti.
- `__ctz.rstats()` reports birds / butterflies / dragonflies / ripples / motes.

**Graphics quality** (`QUALITY` in render3d, cycled by the 🎚️ button):

| | grass | shadow map | DPR | mini draw distance |
|---|---|---|---|---|
| Low | none | off | 1.0 | 620 |
| Medium | 15k | 1024 | 1.25 | 1050 |
| High | 35k | 2048 | 1.5 | 1500 |

Auto-detected at first boot (`autoQuality()`: coarse pointer + small screen ⇒
Low; touch or ≤4 cores ⇒ Medium), then remembered. Grass count and shadow-map
size are baked when the world is built, so changing it prompts a reload.
⚠️ **The 1,500 minis dominate the triangle count, not the grass** — measured:
turning grass off alone only went 1.16M → 942K, but the draw-distance cut took
the entrance view to **461K**. Always tune `draw` first for low-end devices.

## 6c. Physics (`js/physics.js`)

A purpose-built solver for the 1,500 loose collectibles — no library. Everything
is ASLEEP by default and costs nothing; objects wake when the keeper wades into
them, when a neighbour shoves them, or when one is tossed, then integrate
velocity + gravity, collide with props / the field rim / each other (coarse
spatial hash rebuilt 2×/s), and sleep again once settled.
- Positions live on the spawn objects (`s.x`, `s.y`, plus `s.py` height and
  `s.spin`), so pickup/render code needed no changes. `py > 0` overrides the
  idle bob in the renderer and drives the tumble rotation.
- **Wade power is tuned by measurement**: `20 + moved*10` gives ~20-unit average
  nudges. The first version (`46 + moved*26`) flung toys 77 units from a
  brush-past — a nudge must read as a nudge.
- ⚠️ Movement over **60 units in one frame is treated as a teleport** and skipped,
  or `__ctz.tp()` (and any respawn) would fling the whole pile across the field.
- ⚠️ Loose positions are NOT saved (the save stores the seed + placed ids), so a
  reload re-scatters the pile to its seeded layout. Same as the whistle magnet;
  acceptable, but know it before "fixing" it.

## 7. ⚠️ THE TRAPS (each cost real debugging — do not relearn)

1. **Habitat rects must NEVER overlap.** A Farm/Forest overlap once put the Goose pen
   over the Gray Wolf pen and `penAt` resolved wrong (sweep died mid-forest). A boot
   assertion console.errors on overlap — keep it. Current safe layout is in data.js.
2. **The beforeunload autosave resurrects wiped saves.** Any reset must set the
   `resetting` flag before `localStorage.removeItem` (Reset button and `hardReset` do).
3. **Hidden Browser pane**: reports 0×0 canvas AND `view()` never runs (loop gates on
   `!document.hidden`), AND rAF is dead, AND timers throttle to ~1Hz. So: `__ctz.shot()`
   drives one `view(10)` frame (dt=10 snaps the camera lerp) then `toDataURL` in the SAME
   synchronous task. Screenshots: POST the dataURL to a local receiver (a port-8398 copy
   of the workspace `tools-shot-receiver.mjs`; 8399 is usually taken by another session) —
   NEVER pipe base64 through tool results.
4. **`born` grow-in looks like missing animals** in throttled hidden tabs — freshly placed
   displays are 0.3-scale specks for a few real-world seconds. Wait ~7s before shots.
5. **Whistle drags animals** toward a parked player during waits (that's the magnet
   working); don't chase "mystery strays" in tests.
6. **Emoji**: 2023+ glyphs (🫎🪿🫏🪼) and ZWJ (polar bear) may be missing — `emojiOk()`
   pixel-probes at boot, `EMOJI_FALLBACK` maps substitutes. Windows renders all current
   ones; keep the probe for other platforms.
7. **Ports**: another session often holds 8412/8399. This project = server 8414, shot
   receiver 8398.
8. **Do not re-add penFlash via materials** — slabs are ONE InstancedMesh; flashes are
   per-instance `setColorAt` + `instanceColor.needsUpdate`.
9. Parent folder's `.git` is EMPTY (no undo there!) — only `clean-the-zoo/.git` is real.
10. The wheel cycles carry ONLY when no overlay is open (guard in the wheel handler).
11. **Flat/wide species must use max-dimension normalization** (`n: 'm'` in their
    animals3d spec): butterflies, stingray, starfish, all snakes/moray, all
    lizard-plan species. Height-normalizing a flat butterfly once blew it up to a
    3-sheep wingspan. For those species `h` means "largest dimension", not height.
12. A player standing INSIDE a glasshouse renders tinted by the translucent wall
    (green keeper + lavender glass = pale). Looks like a material bug; it isn't.
13. No base discs under any animal, ever (Kyle's standing rule: toys that have
    come to life need free legs). Species identity at distance comes from the
    figurine's own colors, the pen signs, and the hover tooltip.
14. **Sign/UI icons are offscreen 3D renders** (`buildIcons` in render3d): a
    temporary WebGLRenderer renders each species' geometry at 96×96 (3/4 view,
    framed by bounding sphere), `toDataURL` read in the SAME task, then disposed.
    Signs stamp the decoded Image (async — `signCounts` remembers the last counts
    so `img.onload` can redraw); the DOM UI (carry slots, guide) uses the dataURL
    directly. The toy chest at field center is a real PROP pushed FIRST in
    `genWorld` (fixed position, consumes no rng — keep it before the rng loop).

## 8. If you have to recreate from nothing

Everything needed is in this repo (`git clone https://github.com/kylefriesmarketing/clean-the-zoo`).
The design brief PDF is Kyle's (Downloads folder); its roster/economy/rules are fully
embedded in data.js + this file, so the PDF is NOT required to continue. The 2D build,
if ever wanted, is commit `9b54741`.

## 9. Where we left off / what's next (in rough priority)

1. ~~Retention layer~~ **DONE** — `js/meta.js`: 12 lifetime badges + 3 daily
   missions (deterministic from the calendar date, so everyone shares the day's
   set), own storage key `ctz-meta-v1`, 🏅 Awards panel (B key). Hooks live in
   `placeById` / the wrong-place branch / zoo completion. ⚠️ **every hook mutates
   META even when it returns no events** — meta is therefore saved on EVERY call
   (throttled 2s + on unload/visibility). An earlier version only saved when a
   badge fired and silently lost the last species completion on reload.
   Plus **carry waypoints**: the selected animal's pen gets a cyan ring + light
   column, a floating chevron points the way, and the minimap draws a dashed
   line to it (suppressed while the tutorial owns guidance, `G.tut < 3`).
2. **Performance** — measured, not guessed, via `__ctz.rstats()` (drawn minis,
   draw calls, triangles). The 1,500 field minis use a **low-poly LOD build**
   (`animalGeometry(key, true)` — halved segment counts; they're ~11 units tall
   so nothing is lost), which took the entrance view from **1.96M → 615K
   triangles**. A view-box cull (camera yaw is fixed, so a box is exact enough)
   removes what's behind/far from the camera — worth ~18% more mid-field, but
   note it can't help much AT the field centre because the whole disaster area
   fits on screen. Life-size displays, carried animals and UI icons keep the
   detailed geometry. Still owed: a real device test.
3. **Mobile pass**: touch works; needs a real-device perf check (instancing helped;
   DPR capped 1.5). Consider draw-distance culling of far habitat boards.
3. **More world charm**: per-habitat props inside pens (iceberg, log, termite mound),
   day/night tint, more prop variety in the field.
4. **Zoom control** (pinch exists for nothing yet; wheel is taken by carry-cycle —
   consider +/- keys).
5. **THE ROBLOX PORT** (the end goal). The brief's §11 service map ↔ this code:
   AnimalConfig=data.js SPECIES · SpawnService=genWorld (seeded, unique ids) ·
   CarryService=pickup/carried/caps · PlacementService=placeById/tryPlaceSelected ·
   HabitatService=placedBySp/ByHab+displays · UpgradeService=buyUpgrade+UPGRADES ·
   RoundService=newZoo/complete · DataService=saveGame/loadGame · UI=ui.* · plus
   server-authority, multiplayer shared round, monetization passes (§10) — all
   deferred by design to the Roblox phase. Port sim logic first, prove the Farm
   vertical slice (brief's own milestone 1), then scale.

## 10. How a fresh Claude session should start

1. Read this file, then `README.md` (overlapping but shorter).
2. Run the local server, open the game, run the §5 battery — green before touching anything.
3. Kyle's style: batch work, verify everything headlessly (DOM/state checks over
   screenshots), never read binary assets, push to a finished verified result, deploy
   live via `git push origin main`, keep him posted in plain language.
4. After any change: battery + `__ctzErrors` must be 0 + deploy + verify the LIVE site
   boots (check `__ctz.state()` on production).

— The zoo is clean, the code is tidy, and the gate is open. 🦁
