# HANDOFF — 水ノ瀬
[再開時に貼り付ける依頼文](RESUME.md)

## 作業中の引き継ぎ　2026-12-14 20:02 JST

ユーザーの要望は、利用上限まで自律的に実装・試遊・改善を繰り返すこと。途中で切れたら、別モデルが現在の作業ツリーをそのまま引き継ぐ。確認が必要な項目があっても他の作業を進める。**遠くても見えるものは描く。** 主視点から見えなくても反射や影に必要なら残す。対象は昭和の日本の夏休みを歩く、写真のようなリアルタイム3Dシーン。人間の資料 [依頼](../docs/README.md) と [追加要望](../docs/REF_INFO.md) は編集しない。

### 最新の状態と次にやること

1. 前回の歩行・影・橋床の修正は9件のテストと低設定の撮影で確認。今回の開始時に高設定 1440×810 で18カット撮影した。画面比較には [目標](quality-bar/README.md) と [前回の確認画像](review/) を使う。
2. **検証中**　水際の赤い縁は scene.environment を一時的に外すと消える。src/render/daylight.js の環境光用キューブにカーブミラーのオレンジの裏面が写り込んでいる可能性が高い。照明を維持して自己映り込みだけを修正する。scripts/buffers.mjs（新規）で開始位置の HDR 無効画素を検出。低設定 960×540 の座標 (7,397)。原因を追っている。
3. **統合待ち**　建物の足元の接地影を src/render/ground-contact.js、src/terrain.js、src/main.js に追加。tests/ground.test.js の2件成功。建物側は ctx.footprints に形状を渡す。農家・店・塀・庭の実画面で検証する。
4. **並行作業中**　村の建物は src/farm/、稲と畦草は src/field/ と src/meadow.js、雲は src/render/cloud*.js と sky.js。担当別のメモがあれば notes/village.md、fields.md、clouds.md を確認。中断後の再開時には各担当の変更が途中である可能性あり。全体ビルドと画像確認を行う。
5. 次の改善候補は石と泡の質感、足を入れた水たまりの波紋、反射更新、ちらつき対策と描画負荷。実機GPUのFPSと人間による音の評価は未取得。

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
