# STATUS — read this first (any model)

**If you are taking over mid-task, read [HANDOFF.md](HANDOFF.md) first.**

Human brief: [docs/README.md](../docs/README.md) (never edit docs/). Latest human feedback: [docs/REF_INFO.md](../docs/REF_INFO.md). History: [worklog.md](worklog.md). Art direction and texture prompts: [art-direction.md](art-direction.md).

## 2026-12-14 更新

遠景を距離だけで非表示にしない方針で調整。最新の作業内容は [HANDOFF.md](HANDOFF.md) 冒頭、検証記録は [worklog.md](worklog.md) 末尾を参照。

## Run / verify
- `npm run dev` → http://127.0.0.1:5173 . Click the canvas, mouse to look, WASD/arrows to walk.
- `npm run build` then `npm run capture -- start lane river ...` (Playwright + SwiftShader, serves `dist/` from disk). Shot spec `x,z,yaw,pitch[,seconds]`; forward = (−sin yaw, −cos yaw). Named shots in scripts/capture.mjs.
- Parallel agents: build to a private dir and pass it in: `npx vite build --outDir $D --emptyOutDir; DIST=$D OUT=$O node scripts/capture.mjs ...` so nobody overwrites another's `dist/`.
- `?quality=high|low`. SwiftShader auto-selects low. No real-GPU frame-time benchmark has been done yet.

## Module map (src/)
| area | files |
|---|---|
| boot, loop, capture API (`window.minase`) | main.js |
| shared terrain math (pathX, riverX, ground, fieldEdge, puddles, hamlet lots) | land.js, terrain.js, ridges.js |
| walker, colliders, head bob, `ctx.audio` hooks | walk.js |
| sky, clouds (baked `public/cumulus.gz` from scripts/cumulus.cpp), sun/shadow/probe, sunlight dimming | render/sky.js, render/daylight.js |
| HDR target, SSGI, auto exposure, bloom, lens distortion, CA, grain | render/film.js |
| stream LBM fluid (D2Q9), water/puddle shading, planar reflections | water/ |
| farmhouse, storehouse, shop, walls, yard | farm/ (textures baked by farm/bake.py) |
| trees, woodland, garden, flowers | grove/ (bake.py) |
| rice, verge grass | meadow.js |
| poles+wires, street, curve mirror, kei truck, bicycle, jizo shrine | props/ |
| insects (dragonflies, cicadas) | fauna/air*.js |
| fish, water striders | fauna/stream*.js |
| procedural WebAudio soundscape | audio/ |
| sun modulation hook (cloud shadow × caustics, + reflected glow) | render/sunmask.js |
| clouds: shapes (workers, seeded), field (pure function of time), march + shadow map | render/cloud-*.js, render/clouds.js |
| material hooks: specular IBL restore, sky tint, grime, glass | props/sheen.js |

## State (2026-12-14)
Done: terrain, track with puddles, paddies, stream with LBM flow + reflections, bridge, farmhouse/shop/hamlet, trees/forest/ridges, poles/wires, curve mirror, kei truck, bicycle with insect net, jizo shrine at the z=35 junction, sky with volumetric cumulus that drifts and dims the sun, full post chain.
Also done (Claude, 2026-12-14): fauna/air (dragonflies, cicadas, exuviae, cabbage whites), fauna/stream (60 fish steered by the LBM flow, 16 water striders with dimple shadows, a サワガニ), audio/ (procedural soundscape, starts on first click/key). Details and good shot specs: worklog.md.
Human QA pending: listen to the sound (timbre never auditioned by a human); check walking feel and frame rate on a real GPU.

## Backlog / ideas (take one, note it in worklog)
- Insect wings over the stream vanish: water pass composites after the main pass (film.js draw order). Insects are DETAIL-only, so they're absent from reflections.
- Fish are true-scale (オイカワ 9.5–13.5 cm) and hard to read in stills through refraction; they read better in motion. Bridge shot `6.6,1.7,3.1416,-.62`.
- Pole step-bolt perches in fauna/air.js duplicate positions from props/lines.js; update both together.
- Done 2026-12-14 (QA round 1): world-space evolving clouds + moving cloud shadows (render/cloud*.js), wading + LBM leg wake + caustics (water/caustics*.js, walk.js body), look-dev (film.js, props/sheen.js), Shift run. Details in worklog.
- Open: verge grass and ground texture look repetitive/CG; windows and interiors flat (hemisphere-lit); cloud interiors slightly plush; no player shadow; reflected 水明 too weak at 1 PM; real-GPU frame time unmeasured; human has not yet judged round 2.
- Real GPU benchmark and adaptive resolution (`resolution` in main.js is unused for scaling).
- Heat shimmer over the track, dust motes in shafts of light.
- More Showa details: enamel signs on the shop (enamel.webp exists), ramune/ice box, laundry, 蚊取り線香, 風鈴, kids' sandals on the engawa.
- Footstep/terrain coupling: puddle splash when stepping in a puddle.
