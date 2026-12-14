# Historical handoff before the Codex integration

## Archived Claude round: QA round 3 (started 2026-12-14 ~18:20 JST)

Three Claude sub-agents were working in parallel when this file was written. If Claude stopped (usage limit), their work may be **half-finished in the shared tree**. For each workstream, check the files listed and the acceptance criteria, then finish or repair it.

| # | Workstream | Files it owns | Done when |
|---|---|---|---|
| 1 | Distant forest and mountains as GTA6-style octahedral impostors (REF_INFO: Godot sliced-impostor memo; three.js TSL tutorial https://3dnchu.com/archives/octahedral-impostors-tutorial-in-three-js-tsl/, port it to GLSL; we use WebGLRenderer, not WebGPU) | src/grove/woodland.js, src/ridges.js, new src/grove/impostor*.js or src/render/impostor*.js, the wiring line in src/grove/index.js | Mountains read as real forested slopes (cedar stands and broadleaf) at 200 m–3 km; no card edges or popping; cloud shadows still land on them (paste `cloudMaskGLSL`/`cloudMaskUniforms` from src/render/clouds.js into custom shaders); draws and tris not worse |
| 2 | The river visibly flows (flow-map advection from the LBM velocity, foam lines, floating leaves); the paddy water becomes real water (reflections, wind ripples, fresnel) | src/water/*, new src/water/paddy*.js and flotsam*.js, only the 田水 (paddy-water) lines in src/meadow.js `fieldSurface()`, scripts/capture.mjs additions | A short frame sequence clearly shows the surface and debris moving toward +Z; paddy water reflects the sky and clouds between the rice; the LBM stays finite (headless check, as in the worklog water entries) |
| 3 | Rice rebuilt: 6–10 hill variants, per-instance variation, rows, panicles, coherent 稲波 wind waves, LODs; verge and levee grass with a species mix | src/meadow.js except the 田水 lines, new src/meadow*.js or src/field/* | No two neighbouring hills look the same; believable from 0.5 m to 300 m; tris not higher than before (start view ≈ 840 draws / 4.7M tris on low) |

Not started yet; take it after 1–3: **culling and performance** (REF_INFO "見えていない範囲も描画されている"). Most of the 4.7M tris/frame come from the extra passes, not the eye pass: the shadow map, the river and puddle planar reflections, and the probe. Measure per pass first (`renderer.info` around each pass in render/film.js and water/), then:
- chunk the large merged batches so frustum culling works;
- limit what goes into the reflection and shadow passes (layers in src/render/layers.js);
- consider occlusion culling for the houses.

Also measure on a real GPU if possible.

