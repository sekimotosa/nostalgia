# 水ノ瀬 制作ログ

## 2026-12-14

- Input lives in [docs/README.md](../docs/README.md). Keep human material untouched. Code uses ES modules, Y-up, metres, forward down the path is −Z, the stream flows +Z. Initial view (0, 1.251, 22), vertical FOV 61°. The village and names are fictional.
- Composition and original texture prompts are in [art-direction.md](art-direction.md). Reference searches included the [Oyama location library](https://compe.japandesign.ne.jp/ofca/location.html) for stream-side paths, [summer cloud photo essay](https://www.fnn.jp/articles/-/909334) for the relative sizes of the trees, fields, lines and sky, and [Miyama tourist map](https://miyamanavi.com/files/user/kayabukinosato-walkingmap.pdf) for thatch. No downloaded photographs ship as scenery.
- First Chromium passes exposed an obstructed mirror, sub-pixel power lines, displaced wall moss, overly tall ridges, excessive haze, a shader variable name collision and the upper end of a stream blocked by a hillside. These led to position, material, altitude, shader and fluid-grid corrections.
- A 21,000-step river run (756 simulated seconds) stayed finite after moving the inlet and outlet inside the valley. With the original channel extents, the loss of net downstream velocity became evident after several thousand steps. Check this again if terrain or lattice parameters change.
- Local harness uses Playwright routing to serve Vite build artefacts directly from disk. Start, walk (5.76 m forward), shoulder, tarmac, car, farmhouse, bridge, mirror, sky and noon cloud were reviewed in Chromium using ANGLE SwiftShader. This is a CPU renderer. A real GPU frame-time benchmark remains a separate check.

## 2026-12-14 (Claude takeover)

- Codex stopped (usage limit) right after adding the jizo shrine (props/wayside.js); verified it builds and renders cleanly from shot `2.6,35.2,1.6,-.12`.
- Added notes/STATUS.md as the entry point for any model. capture.mjs now honours `DIST=` so parallel agents can build to private dirs.
- Wired empty modules fauna/air.js, fauna/stream.js, audio/index.js into main.js (audio is skipped in capture mode). Sub-agents are filling them in.
- audio/ done (sub-agent): all sound is synthesised in a Web Worker (bank.js → worker.js), played through scape.js (equalpower panners, compressor + limiter, MASTER .5). Layers: 12 trunk cicadas (ミンミン/アブラ) + hill chorus + one ツクツクボウシ, 9 riffle emitters + one emitter tracking the nearest bank, wind (ties to ctx.sunlight), surface-aware footsteps (surface.js: bridge concrete, water, puddle, asphalt z<4.5, gravel, yard dirt, grass), 風鈴 at the eaves (−10.28, 2.1, −8.53), occasional トンビ and a faint kei truck. Offline render: mix RMS ≈ −21 dBFS, peak −5.8 dBFS, no NaN. debug.js (OfflineAudioContext render) is not imported by the app. Timbre has NOT been listened to by a human yet.
- fauna/air done (sub-agent): 29 dragonflies (8 シオカラ on river beats + 3 over puddles, 15 ウスバキ-like + 6 アキアカネ-like over paddies, 4 perch on pole step bolts copied from props/lines.js), 19 cicadas raycast onto real bark (hero trunk ≈ (−2.93, 19.19), second (9.46, 10.3)), 6 exuviae, 4 cabbage whites. 6 instanced draws, ~55k tris, all DETAIL layer, no shadows. Flight pose is a pure function of ctx.time; only the cicada flee/return keeps state. Known: translucent wings over the stream vanish because the water pass composites after the main pass (fix needs film.js/water draw order); no perching on grass tips; pole bolt positions duplicated from lines.js. Good shots: `-2.35,19.98,.64,.11,5`, `0,22,.06,.044,17`, `0.15,21.3,.585,-.86,40`, `4.0,15.5,-1.57,-.3,6`.
- fauna/stream done (sub-agent): stream-field.js (6 cm grid along the channel: bed, stone tops from scene meshes, clearance fields, bilinear LBM velocity, bridge shade), stream-fish.js (60 fish in 9 schools of オイカワ/カワムツ/メダカ, 1 instanced draw, swim vector vs. water velocity → rheotaxis, homes in slack water behind boulders, scatter at ~1.9 m from a walker), stream-striders.js (16), stream-shadows.js (multiplied bed decals: refracted fish shadows, strider dimples), stream-crab.js. `ctx.streamLife` exposes state for tests. Headless 6000-step check: 0 violations, 52/60 facing upstream.
- Integration review (Claude): fish lengths raised to adult size (オイカワ .095–.135, カワムツ .09–.13 m). In water/index.js the finest ripple octave dropped .17 → .07: it broke the refracted fish into pixel noise without adding visible detail to the river. The pale spiky thing in front of the hero trunk at `-2.35,19.98,.64,.11,5` is an エノコログサ head (grove/wildflowers), not a bug. Default capture set passes with no Chromium errors; start view 837 draws / 4.72M tris (was 828 / 4.66M).

## 2026-12-14 (human QA round 1 → Claude)

Human verdict: audio "passable". Requests: wade into the river and see shimmering 水明; better cloud shapes; cloud shadows that travel across the field ("the shade is coming this way") instead of a global dimming; overall look too CG — roughness contrast, lens distortion, film grain, gritty live-action feel; Shift to run.
- Shift+move runs (walk.js `run`: ×2.15 speed, longer stride, heavier bob).
- New shared hook src/render/sunmask.js: patches three's chunks so directional light 0 is multiplied by `sunMask(vSunWorld) = cloudMask(p)*causticsMask(p)`; owners call `registerSunMask(name, glsl, uniforms)` before main.js calls `installSunMask(scene)` (after build, before the first frame). Custom ShaderMaterials paste `sunMaskGLSL()`. Gotchas found: the light loop is unrolled (use `#if UNROLLED_LOOP_INDEX == 0`, not `i`); includes are unresolved in onBeforeCompile, so the hook replaces `#include <lights_pars_begin>`; each patched material keeps its own customProgramCacheKey + '|sunmask'. Verified with a striped test mask.
- Sub-agents launched in parallel: (1) world-space evolving clouds + cloud shadow map (sky.js, daylight.js, ridges.js, render/cloud*), (2) wading + leg obstacle in the LBM + caustics/reflected shimmer (walk.js, water/, bridge shimmer), (3) look-dev (film.js + material files).
- Look-dev pass done (sub-agent). film.js finish rewritten: Hable-style shoulder, slight cool lifted blacks, warm/cool split grade, resolution-independent 2-scale film grain at 24 fps, halation, barrel distortion (the old one was actually pincushion), edge-only lateral CA, corner softness, veiling glare toward the sun, depth-based aerial perspective; ev .94. New src/props/sheen.js material hooks: `sheen()` restores specular IBL by dividing out scene.environmentIntensity (couples to daylight.js!) and tints indirect light cool from above / warm from below; `skylight()` same tint for Lambert; `weather()` world-space grime (splash at wall feet, rain/rust streaks, dust); `glassy()` premultiplied glass. Applied in props/, farm/mesh.js, terrain.js (wet glossy mud around puddles, matte dry dirt), bridge.js, meadow.js (waxy rice, dark-mirror paddy water), grove/materials.js (backlit leaf translucency). Draw counts unchanged. Before/after: scratchpad cmp/. Known: shop interiors are lit flat by the hemisphere light (CG tell), cloud reflections in puddles blow out (water/), ground texture lacks resolution, the cooler shadow skylight belongs in daylight.js.
- My read of the before/after: more film-like, but a bit grey and less summery than it should be at 1 PM in August. Retune exposure and saturation after the cloud and water work lands, against notes/quality-bar/.
- Wading + 水明 done (sub-agent). walk.js `footing(x,z)` (bridge deck / ground / stone tops from stream-field; step-up limit ~.24 m), half speed and jog in water, heavier bob, head leans ~.1 m forward when looking down; a simple eye-only body (legs, shorts, vest) — no shadow. `ctx.wader` shares legs, speed, depth and step ripples. channel.js: legs as sub-cell drag discs (r .05) with lateral jiggle → meandering wake; a 16×1 float texture of legs + 12 ripple sources feeds the water shader (bow wave, trough, V wake, foam) and caustics. Caustics: water/caustics*.js bake 2 depth sets into a 128²×64 3D texture in a worker (mean 1, peak ~3.6); `causticsMask` traces the refracted sun ray to the surface and advects with the flow. sunmask.js gained a third part `registerSunMask('glow', 'float glowLight(vec3 p, vec3 n)')` added to indirectDiffuse (reflected 水明 on banks and the bridge; too weak to see at 1 PM, `.06*lit` in caustics.js). Fish avoid legs and approach a still wader after ~6 s. capture.mjs: `settle:x,z,yaw,pitch` (runs ~16 s of flow first) and `wade`. Best: `settle:6.4,4.4,3.1416,-.5`, `settle:6.2,7.5,-1.57,-1.2`.
- My read: the in-stream views are convincing; the body looking straight down reads as a dark blob (shorts) — revisit.
- Clouds + cloud shadows done (sub-agent). New render/cloud-shapes.js, cloud-field.js, cloud-glsl.js, clouds.js, cloud-worker.js; sky.js and daylight.js rewritten; public/cumulus.gz, scripts/cumulus.cpp, clouds.sh deleted; `npm run clouds` = scripts/clouds.mjs (prints shadow timeline). 7 volumes generated in workers at load (3 入道雲 towers, 1 congestus, 3 fair-weather; ~85 ms each + 200 ms detail noise). Layout is a pure function of time: 8 towers 20–38 km out, 55 cumulus bases 1.4–1.5 km, life 12–24 min, wind (2.3, 8.4) m/s. Eye view: half-res march pass composited by the sky dome; reflections and the probe use a cheaper in-shader march. Shadow map 512² over 4 km along the sun, redrawn every .5 s, penumbra 10–30 m. Built-ins via registerSunMask('cloud'); ridges, water, stream-shadows paste `cloudMaskGLSL`/`cloudMaskUniforms` from clouds.js (not sunMaskGLSL, whose caustics part defines wade* functions that clash in the water shader). daylight.js: sun fixed at 4.65, ctx.sunlight = CPU sun visibility at the camera, environmentIntensity constant .385, fill .79 with sky 0xc8ddff. Start-view timeline: shade crosses far ridge ~5 s, farmhouse/bridge ~55 s (half the field dark), start shaded 60–145 s, next ~345–500 s. Cost: +10–35% per SwiftShader frame.
- Integration review (Claude): all modules build and capture with no Chromium errors. Good: real cumulus towers, the shade sweep reads. Bad: bead-stack turrets and dark mushroom bases; blocky pixel-noise glints over the whole stream from bridge/bank (regression); body blob when looking down; flat grey lighting with weak sun/shade contrast. Round 2 sent to the same three agents; daylight.js intensities/colours handed to look-dev, cloud code stays with the cloud agent.
- Round 2 water (sub-agent): the blocky glints came from `cross(dFdx(wpos),dFdy(wpos))` normals, constant per 2×2 quad and aliasing once bright clouds were reflected. Now `heightAt(p,suv)` is sampled at p, p+e·x and p+e·z with e from fwidth (.004–.12 m); the sin swell fades with distance; low-res reflections get a 4-tap blur. Puddle reflectance is `min(.8, .07+fresnel)`. Body: faded navy cotton shorts, slimmer, with more neck/hip bend when looking down (eye up to .17 m forward). Shots in scratchpad shots-r2/. My read: the stream from the bridge is smooth again. Looking down, the shorts hem shows as a pale band; acceptable for now.
- Round 2 look (sub-agent, film.js only): the grey came from the finish, not the lights (sunlit dirt to contact shadow measured ≈ 8:1). The old curve put mid-grey .18 at .13, glow picked up the whole sky, and the haze reference distance (520 m) greyed shaded mid-distance trees. Now: a log-logistic negative/print curve (sunlit dirt ≈ .74 sRGB, contact shadow ≈ .24) with a softplus shoulder; auto-exposure compensation exponent .39 → .5 (cap 2.2) so cloud shade recovers; ev .84; haze distance 1400 m, desaturation .3; glow threshold back to .45 at ~60%; a polariser-like deepening of blue sky only (×.78 luminance, ×1.18 saturation); half the foliage desaturation. Before/after in scratchpad cmp/. My read: it now looks like a clear August noon; the bright yard dirt is slightly chalky (lower ground albedo rather than ev if needed).
- Round 2 clouds (sub-agent): cloud-shapes.js mostly rewritten. Each cloud is one smooth-union mass (body, tapered core, turret columns) instead of stacked spheres; the widest part sits at the base, so no mushroom overhang; cauliflower knobs only on the real surface and more of them higher up; one ANVIL on the biggest far tower (32° azimuth, 26 km). Everything is a pure function of `SEED`, which is passed to the workers explicitly; two loads are byte-identical (the look agent's "nondeterminism" was a mid-edit tree). Shader: detail noise only on sunlit tops, frayed downwind edges, SDF-gradient normals, brighter ground bounce on the bases, more multiple scattering, more haze on far towers. Start shade now ~55–145 s. Not done: tower shadows on the far ridges (geometrically out of reach; the ridges sit within 1.4 km).
- Final integrated check (Claude, 1280×720, scratchpad r2final/): no Chromium errors. It reads as a clear August noon, with vivid but natural colour, real towering cumulus, the shade sweep, a smooth stream, and convincing in-stream caustics. Remaining: clouds still a little plush/cotton; verge grass and ground texture repetitive and CG; slightly chalky sunlit yard; body hem band; windows and interiors flat; no player shadow; real-GPU frame time unmeasured.

## 2026-12-14 (human QA round 2 → Claude)

Human verdict on round 2: approaching cloud shade and wading/looking down are good; the overall atmosphere still needs work. New feedback is in docs/REF_INFO.md:
- Distant mountains and forest should use GTA6-style octahedral tree impostors (a Godot sliced-impostor memo, and the three.js TSL tutorial at 3dnchu).
- A GTA6-like water reference.
- Cull what isn't visible.
- Paddy water isn't treated as water.
- The river looks static.
- The rice is identical everywhere and low quality.

Round 3 runs as three parallel sub-agents:
- (1) Octahedral impostors for hill and mountain forests: grove/woodland.js, ridges.js, grove/impostor*.
- (2) Visible river flow (flow-map advection, foam, flotsam) and a real paddy-water surface, moved to water/paddy*.
- (3) Rice and verge-grass rebuild with variants and LODs: meadow.js except the paddy water.

Culling and performance follow after these land.

## 2026-12-14 Codex 再開後

- 遠景の景物を維持する方針を HANDOFF.md に記録。畦草は4種の株を12m区画で管理。反射用の視点からも独立に判定。山、水田、川石、砂利の区画分けと反射の描画領域調整を実施。
- npm run build 成功。node tests/world.test.js で6件合格。流水の単体計算も21,000ステップで発散なし。
- Playwright + SwiftShader の low で撮影。開始位置の0.3秒時点は距離制限撤去直後 3,748,093 三角形、畦草の遠景の葉を簡略化後 2,900,377。引き継ぎ時の同一条件 2,541,299 より負荷は増加。実機GPUのFPSは未計測。
- [開始地点](review/start.webp)・[農道](review/lane.webp)・[ミラー](review/mirror.webp)・[農家](review/farmhouse.webp)・[川](review/river.webp)・[入水](review/wade.webp)・[田水](review/paddy.webp)。田水の撮影指定は -2.8,10,1.65,-.65。次は実機で歩行時の葉の切り替わりや水面のちらつきを確認する。

## 2026-12-14 歩行と橋の遮蔽

- 子どもの足首と接地、衣服の開口、前後左右の歩行、足先、水中の足の深さを更新。足の位置を水流・波紋・日影で共有。影は太陽方向に投影した関節ごとの近似形状で、静的な影マップの更新を待たずに動く。
- npm run capture -- feet shadow stride walk wade で足元、橋、四方向の移動、農道歩行、入水を再現できる。stride はキーを押している途中の4枚を出力。
- 橋床の内側に視線が通る川の区間のみを反射用領域の算出から外す。橋の端から見える川を残す。建物や樹木への一般化はしていない。
- 橋上で足元を向く shadow 撮影の反射パスが837,846から452,724三角形に減った。橋の外を見る [橋上](review/bridge.webp)、[川岸](review/river.webp)、[入水時](review/wade.webp)、[足元](review/feet.webp)、[子どもの影](review/shadow.webp) を目視確認。
- 横歩きの足の開きすぎを調整。node tests/world.test.js 9件成功、npm run build 成功。影は手足・胴・頭を近似したもの。斜面上や方向転換中の厳密な足の固定、実機GPUでの計測は未検証。
- 調整後の[四方向の歩行](review/stride.png)を再撮影。上段が左右、下段が後退と前進。

## 2026-12-14 20:02 JST　高画質での再検証を開始

- 高設定 1440×810 の開始時、集落、影、川など18カットを撮影。初期状態の start は初回約663万三角形、river は約215万。SwiftShader なので実機 FPS との比較はしない。
- scripts/capture.mjs の BUFFERS 指定で各描画段階を記録。低設定で川岸の水際を検証。HDRの段階で赤い帯が存在し、環境マップを外す対照実験で消失。環境光側の対処が必要。
- 農家・商店・塀・庭の配置に合わせて地形の間接光を落とすテクスチャを追加。物体ごとの追加の描画は不要。統合画像はこれから確認。

## 2026-12-14 第5回（Claude）遠景の影と負の放射輝度

- 開始時の HEAD を高設定 1440×810 で18カット撮影（test-results/r5-high/）。
- 遠景の影：src/render/far-shadow.js。近距離の影マップ（視点の7m先 ±30m）の外では家・木・塀が影なしで平板だった。230m 四方の静的影マップを初回に一度だけ描き、sunmask の太陽光に掛ける。WebGLShadowMap.render は renderer.render の内部状態が必要なため、1画素の描画中に onBeforeRender から呼ぶ。
- 白黒のブロック：BUFFERS=hdr の負画素検査（buffers.mjs を拡張）と、素材ごとに識別番号を埋め込む診断（PRE）、プローブを再撮影しながらメッシュを二分探索する診断（POST）で特定。細線シェーダ（自転車のスポーク）の被覆率超過と、MSAA の縁での外挿。wires.js の clamp と、組み込み素材の最終出力の clamp・NaN 除去で負画素 0。
- 泡：穴あき・半透明・縁を柔らかく（高設定 river と settle:6.4,4.4,3.1416,-.5 で比較、効果は小さい）。
- 水たまりの足踏み波紋：walk.js が水たまり内の着地を wader.rings に積み、水たまりの heightAt に入水と同じ wadeRings を加算（係数 .022。.0065 では見えず、.065 では強すぎた）。撮影カット splash を追加。
- 高設定 1440×810 の変更後18カット test-results/r5-after/（BUFFERS=hdr の検査画像つき、全カット負画素 0）。低設定の変更前後 test-results/r5-before-low/ と r5-after-low/。
- 反射の稲：稲波の沈み込みを視点（DETAIL レイヤーのカメラ）だけに限定。反射とミラーでは株がないため全高で映す。
- 森の影：インポスターに影用の深度素材を付け、遠景影マップにだけ入れる。水面（川・田水）の日照にも遠景影を掛ける。高設定 reverse で森の縁と林床の陰影を確認、負画素 0、テスト15件成功。
- 川石：濡れ帯を水位から数cmに限定（bridge.js）。橋から見下ろす 6.5,1.18,3.14,-.49 で比較。
- 診断の再現：素材識別は PRE で各素材の dithering_fragment の後に `if(負 or NaN) gl_FragColor=vec4(1000.,id,0.,1.)` を挿入し、POST で film.hdr を読み G/R*1000 で id を復元（MSAA で値が薄まるため比で読む）。プローブの原因は POST で probe.update を繰り返しつつメッシュの半分を非表示にする二分探索。
- 橋から見下ろした川の白い斑点：泡の合成を外しても残るため雲の映り込みと判明。
- 最終確認（第5回）：npm test 15件成功、npm run build 成功。高設定 1440×810 の25枚 test-results/r5-final/、低設定 960×540 の19枚 test-results/r5-final-low/（walk・wade・splash・stride を含む）。すべて終了コード 0、Chromium エラーなし、HDR の負画素・非有限画素 0。未コミット。
