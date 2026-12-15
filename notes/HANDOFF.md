# HANDOFF — 水ノ瀬
[再開時に貼り付ける依頼文](RESUME.md)

## 作業中の引き継ぎ　2026-12-15（第5回 Claude）

ユーザーの要望は、利用上限まで自律的に実装・試遊・改善を繰り返すこと。途中で切れたら、別モデルが現在の作業ツリーをそのまま引き継ぐ。確認が必要な項目があっても他の作業を進める。**遠くても見えるものは描く。** 主視点から見えなくても反射や影に必要なら残す。対象は昭和の日本の夏休みを歩く、写真のようなリアルタイム3Dシーン。人間の資料 [依頼](../docs/README.md) と [追加要望](../docs/REF_INFO.md) は編集しない。

### 2026-12-14 第5回（Claude）再開メモ　※随時更新

- 作業ツリーは git の初回コミット c0e2b40 から再開（未コミットの変更あり、下記）。npm test 15件成功、npm run build 成功。
- **完了（未コミット）遠景の影**　src/render/far-shadow.js（新規）。視点追従の影マップ（±30m）の外側を、谷全体 230m 四方の静的な影マップ（高 3072²・低 2048²）で補う。初回フレームに一度だけ描画（daylight.js）。sunmask.js が太陽光0番に farShadow(p,n) を掛ける（receiveShadow の物体のみ、近距離の影マップの端 .41〜.49 でフェードイン）。grove の距離で影を切る植生は userData.castsFar で遠景マップにだけ含める。効果：path カットで遠くの家の軒下・樹冠・木陰が付いた。インポスターの森と山稜は対象外（焼き込み陰影）。
- **完了（未コミット）白黒ブロックの破綻**　高設定の path/shop/farmhouse/river/mirror で HDR に -32752 の画素。原因は2つ。(1) props/wires.js の細線シェーダの被覆率が 1 を超え、ブレンドで背景を引いて負の放射輝度（ミラー位置の環境光キューブに入り谷全体へ）。clamp で修正。(2) MSAA の縁で三角形外の外挿値により farm/sugi・cotton などが巨大な負値。sunmask.js で opaque_fragment に clamp(0,6e4) と NaN 除去を追加。修正後は全カットで負画素 0。
- **完了（未コミット）泡**　water/index.js の泡を細かい流れ乗りノイズで穴あき・半透明にし、縁を柔らかく、石の周りの輪を途切れさせた（効果は小さい、悪化なし）。
- **完了（未コミット）水たまりの足踏み波紋**　walk.js で着地点が水たまり内（puddleDistance<.97）なら wader.rings に追加。水たまりのシェーダ heightAt に .022*wadeRings を加算。撮影カット splash（後ろ向きに水たまりへ入る）を capture.mjs に追加。比較 test-results/r5-before-low/splash.png → r5-after-low/splash.png。
- **完了（未コミット）反射の稲**　稲の株（field/beds.js）は視点専用なので、川・水たまりの反射とミラーのプローブでは「稲波」（meadow.js の面）だけが映る。従来は視点からの距離で稲波を .3〜.9m 沈めていたため反射でも沈んでいた。rice.js の canopyEye uniform を、meadow.js の onBeforeRender でカメラが DETAIL レイヤーを持つときだけ 1 にし、反射・プローブでは沈めない。見た目の差は小さい。
- **完了（未コミット）森の影と水面の遠景影**　grove/impostor.js のインポスター（near メッシュ）に影用の深度素材 mats.shadow と userData.castsFar を付け、遠景影マップに森のシルエットを入れる（影の撮影時はカードが太陽を向く）。water/sun.js の surfaceSun（川・田水）にも farShadow を掛ける。reverse で森の縁と林床に陰影が付いた。
- **完了（未コミット）川石の濡れ帯**　bridge.js の石のシェーダで、濡れ（暗く光沢）の範囲を水位（waterLine）から 1.2〜4cm にノイズで不揃いに限定。従来は 16cm 幅でぼやけていた。
- scripts/buffers.mjs は負画素数・最小値の座標を出力し、負画素を水色で塗る。scripts/capture.mjs に POST（撮影後に評価する JS）を追加。main.js の window.minase に sunUniforms を公開（撮影時のみ）。
- 水際の赤い縁：daylight.js の環境光キューブの近接面 .62 で解消済み。低・高とも目視で見えない。
- 接地影（ground-contact.js）は統合済み。高設定 farmhouse/yard で破綻なし。

### 最新の状態と次にやること

0. **第5回の最終確認済み**（2026-12-15）：npm test 15件、build 成功、高設定25枚・低設定19枚すべて終了コード 0、HDR 負画素 0。
1. 第5回の変更はすべて未コミット（git status で確認。ユーザーの指示がない限り commit / push しない）。比較画像は変更前 test-results/r5-high/（高）・r5-before-low/（低）、変更後 r5-after/（高）・r5-after-low/（低）、最終 r5-final/（高、歩行・入水・水たまり・四方向歩行を含む）。
2. 旧項目の「水際の赤い縁」「接地影の統合」は解決・確認済み（上記）。並行作業（src/farm/、src/field/、雲）の途中変更は HEAD に入った状態でビルド・撮影に破綻なし。
3. 次の候補：(a) 橋から見下ろすカットの白い斑点は泡ではなく雲の映り込み（泡の合成を外しても同じ）。調整するなら反射の明るさ側。(b) 森のインポスターは遠景影マップには入ったが、山稜（ridges.js の独自シェーダ）は影を受けない。(c) 歩行中のちらつきは静止画では評価できない。seq: カットか実機で確認。(d) 実機GPUのFPS、人間による音の評価は未取得。
4. 遠景影マップは初回に一度だけ描く静的なもの。軽トラなど動く物を動かす変更をしたら、far-shadow.js の render を呼び直すこと。
5. 診断の手順：BUFFERS=hdr（INSPECT_ONLY=1）で負画素数と位置、PRE で素材ごとに識別番号を埋め込む、POST でプローブを再撮影しながら二分探索（スクリプト例は worklog.md 第5回）。

### 再開コマンド

```sh
npm test
npm run build
OUT=test-results/check npm run capture -- start lane river bridge mirror farmhouse yard shop walk wade
QUALITY=high WIDTH=1440 HEIGHT=810 OUT=test-results/high npm run capture -- start river truck reverse
BUFFERS=hdr,composite,gi,river,pools,meter OUT=test-results/layers npm run capture -- river start
```

撮影は Playwright と Chromium を使い、ビルドした dist をローカルから読む。標準コマンドで動作する環境では追加設定不要。今回の隔離環境では /tmp/qa3 が残っていれば npm run capture -- の代わりに使える。複数の検証を同時に動かす場合は個別にビルドして、flock /tmp/natsu-browser.lock env DIST=... OUT=... /tmp/qa3 start のように分ける。作業用 /tmp/natsuround4/ の before/、layers/、noenv/ に今回の比較用ファイルがあるが、この一時領域が消えても上記で撮影し直せる。古い dist/ だけで状態を判断しない。最新の作業記録は [worklog.md 末尾](worklog.md)。

## 2026-12-14 19時台の完了分

直近の変更は子どもの歩行・動く影と、橋床に隠れる水面の判定。src/walk.js、src/render/walker-shadow.js、src/render/sunmask.js、src/water/deck.js、src/water/index.js を参照。再現手順は worklog.md 末尾。

**ユーザーの最新方針**　遠くても視界に入る景物は残す。画面外や遮蔽物の裏など、結果に寄与しない描画を減らす。反射用カメラの視界は別に判定する。以下の Claude 作業記録は履歴として残す。

- 森林、稲、流水の実装を引き継ぎ、ブラウザで統合確認。山や水田、川石、砂利を区画分けし、三角形の全頂点から区画の範囲を算出。水面反射は波の余白を含む範囲に絞った。
- 畦草は4種。全株を区画に保持し、離れても同じ位置、同じ本数、同じ葉先を描く。軒下、商店、扇風機、草花、砂利、水生生物、水たまり、田水の距離制限とミラー更新の距離条件を撤去。
- 自動解像度は通常起動時のみ。撮影時や画質指定時は固定。実機GPUでの速度と音の確認は未了。建物の裏を判定する専用の遮蔽処理は未導入。
- 再現は npm test、npm run build、npm run capture -- start lane river mirror farmhouse wade の順。最新の検証結果は worklog.md 末尾を参照。

Read in this order: this file → [STATUS.md](STATUS.md) → [worklog.md](worklog.md) (newest at the bottom) → [../docs/REF_INFO.md](../docs/REF_INFO.md) (latest human feedback) → [quality-bar/README.md](quality-bar/README.md).
Human-provided material lives in docs/ and must never be edited. There is no git repository: do not assume `git diff` exists. Compare a file's mtime (`ls -lt --time-style=+%H:%M src/...`) with the timestamps recorded here.

Claude の第3回作業の依頼表は [アーカイブ](round3-archive.md) に移動済み。古い未着手表示を現在の状態と混同しないこと。

## Verify everything (do this before reporting to the human)
```
npm run build
npm run capture -- start lane river bridge farmhouse mirror truck reverse walk wade 0,22,.06,.06,45 0,22,.06,.06,62 settle:6.4,4.4,3.1416,-.5
```
Notes on the capture:
- It uses Playwright with SwiftShader, which is slow and runs on the CPU. The output goes to test-results/, and the run must exit 0 with no Chromium errors.
- A shot spec is `x,z,yaw,pitch[,seconds]`, where forward = (−sin yaw, −cos yaw).
- `settle:` runs about 16 s of fluid before the shot.
- `DIST=<dir>` captures a private build (`npx vite build --outDir <dir> --emptyOutDir`), so parallel workers don't overwrite each other.

Look at the PNGs yourself and compare them with notes/quality-bar/*.png. Report honestly: say whether it is finished or a partial check, and list what is still open.

## Shared infrastructure gotchas
- src/render/sunmask.js patches three's lights chunks so that directional light 0 is multiplied by `sunMask(vSunWorld)` (cloud × caustics) and gains an additive `glowLight`. Never replace `#include <lights_fragment_begin>`, `<lights_pars_begin>` or `<worldpos_vertex>` in an onBeforeCompile hook. Chain to an existing hook instead of overwriting it.
- src/props/sheen.js divides by `scene.environmentIntensity` (a constant .385 set in render/daylight.js). Change both together.
- The clouds are a pure function of time and `SEED` (render/cloud-*.js). Captures are deterministic.
- Audio is skipped in capture mode. ctx.sunlight = sun visibility at the camera, used by audio and fauna.
