# Louvre Audio Map 共同開発・AI共通ルール（AGENTS.md）

このファイルは、**Louvre Audio Map**（`https://sakai175.github.io/louvre-guide-jp/`）の設計前提・フロアマップ規約・経路探索ルール・UI制約・更新手順をまとめた **唯一の正本（Single Source of Truth）** です。
共同開発に関わるすべてのAIアシスタント（Antigravity / Codex / Claude Code / Cursor / Copilot 等）は、作業前に必ず本書の内容に従ってください。

---

## 1. コミュニケーションと言語

- ユーザー向けの応答、質問文、選択肢、確認メッセージ、アプリ内UI文言は、明示的な指定がない限り **すべて日本語** で記述する。
- 仕様や対応関係（特に階段・エレベーターの接続先など）に推測や曖昧さがある場合は、**勝手に決めず必ずユーザーへ質問して確認する**。

---

## 2. アーキテクチャと編集の正本（重要）

- 依存ライブラリなしの素の ES Modules 静的PWA（Node.js 20+ で動作）。
- **同時編集でもコンフリクトが起きないよう、UI・アプリロジック・階別マップ生成を機能・階単位でファイル分割している。**
  - 作業時は、自分の担当画面・担当階に対応するファイルだけを編集し、無関係なモジュールを触らない。
- **マップ・経路グラフの編集は `scripts/map-builder/` 配下の該当ファイルに対して行う。**
  - `src/floor-map-geo.js` と `src/navigation-graph.json` は自動生成物なので、**直接手編集しない**。
  - 変更後は必ず `npm run build:maps` で再生成する（`scripts/build-floor-maps.mjs` が全モジュールを結合して出力する）。
- 公開版（GitHub Pages）は `main` ブランチへの push をトリガーに GitHub Actions が自動テスト・自動ビルド・デプロイを行う。
- ソース変更時は、PWAキャッシュ更新のため **`public/sw.js` の `SHELL` バージョン（例：`louvre-shell-v46` → `v47`）を必ずインクリメント** する。新しくJSモジュールを追加した場合は `SHELL_ASSETS` にも必ず追記する（`test/ui-contract.mjs` が漏れを自動検知）。

### 2-1. 機能別・担当ファイル一覧（共同開発の衝突回避マップ）

#### フロントエンドUI・画面（`src/views/`）
| 編集したい機能・画面 | 担当ファイル |
|---|---|
| 課金案内画面・課金モーダル・開発者テストバー | `src/views/paywall.js` |
| 初期のコース選択画面（滞在時間・作品数・テーマ別） | `src/views/course-select.js` |
| 初回ログイン画面（Google・メールMagic Link・ゲスト開始） | `src/views/auth-gate.js` |
| マップタブ（階タブ・施設フィルタ・道に迷ったときサポート） | `src/views/map-tab.js` |
| プラン一覧タブ（コース切替・作品カード・並び替え） | `src/views/plan-tab.js` |
| 友達プラン共有モーダル・受信ポップアップ・共有中バナー（QR/URL） | `src/views/plan-share-modal.js` / `src/app/plan-share.js` |
| 音声一覧タブ（検索・絞り込み・ソート・作品行） | `src/views/audio-tab.js` |
| 案内・設定タブ（オフライン保存・文字サイズ・クレジット等） | `src/views/settings-tab.js` |
| 初回コーチマーク式使い方ガイド（スポットライト案内） | `src/views/onboarding-tour.js` |
| 作品詳細ボトムシート（背景・見どころ・個別音声再生） | `src/views/work-detail-sheet.js` |
| 常駐ミニプレイヤー・オーディオ設定モーダル | `src/views/mini-player.js` |
| 地図SVG描画・ピン配置・ズーム操作 | `src/floor-map.js` |

#### アプリ共通状態・ロジック（`src/app/` および `src/`）
| 編集したいロジック | 担当ファイル |
|---|---|
| 起動処理・画面統合・共通ヘッダ／下部タブ配線 | `src/main.js` |
| 状態管理・`localStorage` 永続化・現在プラン取得 | `src/app/state.js` |
| 3プラットフォーム課金設定・RevenueCat統合・状態管理 | `src/billing-config.js` / `src/app/billing-provider.js` / `src/app/billing.js` / `.env.example` |
| 任意ログイン・Supabaseクラウド同期・1アカウント1端末制限 | `src/supabase-config.js` / `src/app/cloud-sync.js` / `supabase/schema.sql` |
| 音声再生・シーク・Media Session・オフラインキャッシュ | `src/app/audio-controller.js` |
| コース選択・マイプラン操作・到着進捗・現在地修正アクション | `src/app/plan-actions.js` |
| ルート編成ローディングオーバーレイ | `src/app/route-loader.js` |
| 共通フォーマッタ・サムネイル・トースト通知・下部タブHTML | `src/app/ui-helpers.js` |
| 多言語化エンジン・言語辞書・作品翻訳パック（日・英・仏・中・韓・西の6言語） | `src/i18n.js` / `src/locales/*.js` / `src/locales/works.*.json` |
| 多言語音声ガイド（日本語直下＋英・仏・中・韓・西サブフォルダ）と生成スクリプト | `public/audio/{en,fr,zh,ko,es}/*.mp3` / `scripts/generate-multilang-audio.py` |
| 経路探索エンジン / プラン最適化 / 検索ロジック / アプリ定数 | `src/navigation.js` / `src/my-plan.js` / `src/catalog.js` / `src/app-config.js` |

#### フロアマップ・経路グラフ生成（`scripts/map-builder/`）
| 編集したい階・データ | 担当ファイル |
|---|---|
| 2階マップ（部屋・施設・ラベル） | `scripts/map-builder/floor-2.mjs` |
| 1階マップ（部屋・施設・ラベル） | `scripts/map-builder/floor-1.mjs` |
| 0階マップ（部屋・施設・ラベル） | `scripts/map-builder/floor-0.mjs` |
| −1階マップ（部屋・施設・ラベル・休憩エリア） | `scripts/map-builder/floor-m1.mjs` |
| −2階マップ（ナポレオンホール・企画展・案内所・T/S/M/P） | `scripts/map-builder/floor-m2.mjs` |
| 全5階層の上下階接続定義（`verticalLinks` 全38系統） | `scripts/map-builder/vertical-links.mjs` |
| 経路探索用ノード・扉・エッジ生成 | `scripts/map-builder/navigation-graph.mjs` |
| GeoJSON基準投影・アンカー・共通定数 | `scripts/map-builder/geojson-base.mjs` |
| 一括ビルド実行エントリ（`npm run build:maps`） | `scripts/build-floor-maps.mjs` |

### 2-2. 共同開発のブランチ運用ルール（推奨）
- `main` に直接コミットせず、作業ごとにブランチを切る（例：`feature/audio-search`、`fix/floor-0-wc`）。
- 1つのブランチでは **1つの担当範囲（上記テーブルの1〜2ファイル）** に絞って編集する。
- `src/floor-map-geo.js` と `src/navigation-graph.json` は自動生成物のため、マップ変更のPRをマージした直後に `npm run build:maps` で再生成すればコンフリクトを簡単に解消できる。

### 標準の更新・検証手順
```bash
npm run build:maps   # マップ・経路グラフ再生成（scripts/map-builder/ を変えた場合）
npm test             # 全7テストスイート実行（必須）
npm run build        # dist/ ビルド確認
```

---

## 3. フロアマップ設計・記号定義（全5階層：2階・1階・0階・−1階・−2階）

### 3-1. 座標系と建築図面
- 全5階層は `viewBox="0 0 960 600"` の統一宮殿フレーム上に精密配置する。
  - `2階・1階・0階`：`1024×429` 建築PPT基準（`S = 912 / 1024, X0 = 24, Y0 = 108`）
  - `−1階・−2階`：`1024×505` 建築PPT基準（同一宮殿外枠へ自動スケーリング）
- 2階にはドゥノン翼の展示室が存在しないため、**2階マップに「ドゥノン翼」ラベルは出さない**。
- 展示室の部屋番号は **全室均一サイズ（`uniformRoomLabels: true`）** で表示し、サイズ混在を避ける。
- 作品ピンは部屋番号と絶対に重ならないよう自動回避配置を維持する（`test/map-contract.mjs` で検証）。
- マップ左上のHUDカード（階表示＋凡例）は宮殿外枠の左上空白内（`x+w <= 202, y+h <= 440`）に収め、宮殿ポリゴンと重ねない。

### 3-2. 施設・エリアの色と記号ルール（PPT元図 ↔ アプリ実装）

| 元図の記号 | 意味 | アプリ内の `type` | 備考 |
|---|---|---|---|
| オレンジ丸 | トイレ | `wc` | 施設フィルタ（WC強調）対応 |
| 紫丸 | エレベーター | `elevator` | 紫の角丸四角＋`EV`（停車階のみ配置・常時表示） |
| カエル | エスカレーター | `escalator` | ローズの横長カプセル＋`ES`（リシュリュー中央−1F〜2F・常時表示） |
| 緑 `>>>` | 下り階段（下の階へ） | `stairs-down` | 緑の下向き五角形＋白`↓`（常時表示） |
| 黄 `>>>` | 上り階段（上の階へ） | `stairs-up` | 青の上向き五角形＋白`↑`（常時表示） |
| 黒 `>>>` | **上下階段（上にも下にも進める階段）** | `stairs-both` | 上青`▲`・下緑`▼`の縦長ツートン（常時表示） |
| （特例：1F 535室） | 同階階段（隣室への段差移動のみ） | `stairs` | グレー丸＋段差（1F 535室のみ維持・常時表示） |
| 赤丸 | 案内所（−2F） | `information` | 赤バッジ `i` |
| `T` | チケット売り場（−2F） | `ticket` | バッジ `T` |
| `S` | ショップ（−2F） | `shop` | バッジ `S` |
| `M` | メトロ（−2F） | `metro` | バッジ `M` |
| `P` | パーキング（−2F） | `parking` | バッジ `P` |
| 黄色エリア（斜線） | **工事中（閉鎖）** | `underConstruction: true` | 1F: 564・558 / 0F: 418・417・415 / −1F: 180・181・179・175・174 |
| 緑エリア（−1F） | ステュディオ（休憩エリア） | `restAreas` | 休憩エリアとして表示 |
| 青エリア（−2F） | 企画展（特別展示） | `exhibitionAreas` | 企画展として表示 |

### 3-3. 工事中エリア・部屋番号の特記事項
- **工事中（閉鎖）エリア内の施設（トイレ・EV・階段等）はすべて非表示にする**（1F 564室トイレ、0F 418/417室EV・階段、−1F 180〜174室WC・EV・階段）。
- 0階の部屋番号：`234` は地図上ラベルを表示しない（作品ピン用アンカーのみ維持）、`306` ではなく **`305`**、`324` ではなく **`327`** を表示する。
- 0階ドゥノン翼西端：`424・422・427` 室＋西端連絡部を含む（`400–427室`）。
- −1階シュリー連絡通路の北側・南側：北が **`131`室**、南が **`130`室**（`130–137室`）。
- 施設アイコン同士は中心間 `>= 13px` を保ち、重なりを防ぐ。

### 3-4. 作品ピンのまとめ表示（クラスタリング）と拡大率の保持
- 作品ピンは元の **1.3倍（`PIN_SCALE`）** で描き、ピンの番号が部屋番号（9.5px）より少し大きくなるようにする。ピンは部屋番号と同じく、地図と一緒に拡大・縮小する（`src/floor-map.js`）。
- ピンが重なってしまう近くの部屋は、**1つの「N件」マーカー（`data-pin-kind="cluster"`）にまとめる**。まとめる距離は `CLUSTER_DISTANCE`（地図座標で 22）。
- **目的地のピン（赤）は絶対にまとめない。** マイプランの番号付きピンはまとめてよい（まとめた間は番号は出ない）。
- 「N件」マーカーの色：マイプランの作品を含めば青、すべて鑑賞済みなら緑、それ以外は金色。広げている間は濃い紺。
- 「N件」マーカーを **タップすると、拡大はせずにその場で中のピンを円形に広げる**（各ピンから本当の部屋の位置へ点線を引く）。もう一度タップするか、地図の何もないところをタップするか、Esc で閉じる。広げたまま拡大・移動してもよい。
- **マップの拡大率と表示位置は、作品詳細の開閉や階層切り替え（例：0階↔1階）で画面が描き直されてもリセットせず全階層共通で保持する**（「全体」ボタンで100%に戻る）。
- 作品ピンの層は施設アイコンの層より上に描く。
- アクティブなルート線＋進行方向矢印（`layer-route-active`）とルート案内コールアウト（「現在地」・階移動バッジ「↑/↓EV ○階へ」：`layer-route-callouts`、`pointer-events: none`）は作品ピン・部屋番号より上層に描き、ルート進行方向・部屋番号・互いの位置を避けて自動配置する。作品ピンは本来の部屋位置から横ずらしせず、アクティブなルートやコールアウトと重なる非目的地ピンのみ半透明（`is-route-yielding`）にして視認性を譲る。コールアウトと方向矢印はズーム倍率に応じて `--callout-scale` で肥大化を抑える。
- 「N件」マーカーも部屋番号と重ならないこと、どの作品もちょうど1つのマーカーから選べること、広げたときにまとまりの全作品のピンが出ることを `test/map-contract.mjs` で検証する。

---

## 4. 上下階リンク（`verticalLinks`）と経路探索の厳格ルール

### 4-1. 経路安全性ルール（厳守）
- **行き先・接続先が不明な階段やエレベーターは、マップ上にアイコン表示しても「移動経路グラフ（`navigation-graph.json`）には絶対に組み込まない」。**
  - 例（現在未接続のまま保持）：`−1F 105室西(黄)`、`−1F 132/137境(EV)`、`0F 321–327間(緑・EV)`、`0F 327–328間(緑)`、`0F 337西(EV)`、`−2F ピラミッド直下中央(EV)`。
- **すべての上下階移動エッジは、`floorGeoData.verticalLinks` に登録された確認済みリンクのみを使用する**（`test/navigation.mjs` が自動検証し、未確認エッジが混入するとテストが落ちる）。

### 4-2. エレベーターの停車ルール
- 原則として、エレベーターは **紫ドットがある階すべてに停車** し、**紫ドットがない階には停車しない**（階によって座標が多少ずれていても対応シャフトとして紐づける）。
- 特例として明確に確認済みの限定エレベーター：
  - `ev-denon-center-nw` / `ev-denon-center-ne`（−1F ドゥノン広間北側2基 ↔ 0F 403–406間北側2基）：**0階と−1階のみ移動**。
  - `ev-hall-napoleon-east`（−2F 企画展南西 ↔ −1F 中央東通路）：**−2階と−1階のみ移動**。
- **エレベーター優先モード（`preferElevator: true`）** では、階段（`stairs`）だけでなく **エスカレーター（`escalator`）にも強いペナルティを与え、エレベーター経路を優先する**（`src/navigation.js`）。

### 4-3. 確認済み上下階リンク構成（全38系統）
- **エレベーター（14系統）**
  - 4階貫通（−1F〜2F）：`ev-richelieu-nw`（102↔218↔557↔855）、`ev-richelieu-center`（−1F中央↔0F中央↔500↔800）、`ev-sully-west`（−1F北灰↔300↔601↔902）
  - 3階貫通：`ev-sully-north`（0F〜2F）、`ev-sully-sw`（0F〜2F）、`ev-denon-west`（−1F〜1F）、`ev-denon-center-w`（−1F〜1F）、`ev-denon-center-e`（−1F〜1F）
  - 2階間：`ev-sully-ne`（0F↔1F）、`ev-sully-se`（−1F 134南↔0F 327–328間）、`ev-denon-farwest`（0F↔1F）、`ev-denon-center-nw`（−1F↔0F限定）、`ev-denon-center-ne`（−1F↔0F限定）、`ev-hall-napoleon-east`（−2F↔−1F限定）
- **エスカレーター（1系統）**
  - `escalator-richelieu-center`：**−1F ↔ 0F ↔ 1F ↔ 2F の4階貫通**（リシュリュー中央グレー部）
- **階段（23系統）**
  - 4階貫通（−1F〜2F）：`stairs-sully-west-n`、`stairs-sully-west-s`
  - 3階貫通：`stairs-richelieu-nw`（0F〜2F）、`stairs-richelieu-se`（−1Fステュディオ東↔0F 236右↔1F 531東）、`stairs-sully-n-west`（0F〜2F）、`stairs-sully-n-east`（0F〜2F）、`stairs-sully-se`（0F〜2F）、`stairs-daru`（−1F 170東↔0Fダリュ西・東↔1Fダリュ踊り場）、`stairs-denon-west`（−1F 164西↔0Fドゥノン西↔1Fドゥノン西）
  - 2階間：`stairs-sully-ne`（1F↔2F）、`stairs-sully-ne-lower`（0F北東・316東↔1F北東）、`stairs-denon-farwest`（0F↔1F）、`stairs-richelieu-102-n`（−1F 102北西↔0F 218下北）、`stairs-richelieu-102-s`（−1F 102南西↔0F 218下南）、`stairs-sully-338`（−1F 133南［338記載］↔0F 338室［339側・337側］）、`stairs-denon-403-e`（−1F 160–広間↔0F 403東）、`stairs-denon-406-w`（−1F 広間–170↔0F 406西）、`stairs-denon-402-s`（−1F 169内↔0F 402南）、`stairs-denon-405-n`（−1F 183北↔0F 405北）、`stairs-denon-405-s`（−1F 183南外↔0F 405南）、`stairs-pyramid-n` / `stairs-pyramid-e` / `stairs-pyramid-s`（−2F↔−1F ピラミッド北・東・南）

### 4-4. ルート自動編成・最適化アルゴリズムと「最適」の定義

初期画面の「滞在時間＋作品数」選択および「マイプランの最短順並び替え」は、事前ハードコードではなく **ブラウザ上で毎回リアルタイムに探索・最適化計算を実行** している（`src/my-plan.js` / `src/navigation.js`）。
また、**マイプランへの作品追加・削除、最短距離↔エレベーター優先の切替、現在地修正（道に迷ったとき）** など巡回順が変わり得る操作でも、鑑賞済み作品の履歴を保ったまま未鑑賞ルートを自動で最短順へ再最適化する（`optimizeRemainingWorks`）。
（※テーマ別コース・プラン一覧のプリセット切替は `src/routes.json` の作品リストを参照するが、作品間の館内経路は同様に毎回リアルタイム計算する。）

#### 計算の3ステップ
1. **作品選出（`buildTimedRouteWorks`）**：展示室座標が登録済みの作品プールから、①知名度ランク（超有名 → 有名 → 傑作）→ ②おすすめ順（`catalogRank`）の順に、指定作品数ぶんを選出する。
2. **全地点間の最短経路算出（`shortestPath`）**：確認済みの全5階層の廊下・扉・階段・エスカレーター・エレベーターで構成されるグラフ（`src/navigation-graph.json`）上で **ダイクストラ法（Dijkstra's algorithm）** を実行し、全ペア間の最小コスト経路を算出する。
3. **巡回順の最適化（`optimizeWorkOrder`）**：同じ展示室の作品を1グループにまとめた上で、−2階ピラミッド中央入口（`entrance:pyramid:fm2`）始点で巡回セールスマン問題（TSP）を解く。
   - **展示室グループ数 14以下**：**ビットDP（Held–Karp法）** により数学的に厳密な最小コスト順（完全最適解）を求める。
   - **展示室グループ数 15以上**：全始点候補からの **最近傍法 ＋ 2-opt 局所改善法** により交差・往復を除いた準最適解を求める。

#### 「最適」の目的関数（移動コスト定義）
最適の定義は **「ピラミッド入口から全作品を巡り終えるまでの合計移動コスト（`totalCost`）の最小化」** である（`scripts/map-builder/navigation-graph.mjs` / `src/navigation.js` の `edgeWeight`）。

| 移動エッジ種別 | 通常「最短距離」モード | 「エレベーター優先」モード（`preferElevator: true`） |
|---|---|---|
| 廊下・展示室間の徒歩（`corridor`） | 実距離に応じた重み（目安 `2〜20`） | 同じ |
| 展示室内の作品アクセス（`room-access`） | `4` | 同じ |
| エスカレーター（`escalator`） | `16`（最も負担が軽い設定） | `cost + 10,000`（極力回避） |
| 階段（`stairs`） | `18` | `cost + 10,000`（極力回避） |
| エレベーター（`elevator`） | `22`（待ち時間ぶんやや重め） | `cost × 0.7`（優先的に採用） |

- 行き先不明の階段・EVはグラフへ登録しないため、確認済みの実在経路のみを用いて最適化する。
- 現状の定義は純粋に「知名度上位からの選出 ＋ 移動コスト最小化」であり、混雑度・ジャンル嗜好・休憩立ち寄り・遠方作品の差し替え（知名度と距離の同時最適化）は未導入（今後の拡張候補）。

---

## 5. UI・UXの固定方針（ユーザー合意済み・勝手に戻さないこと）

- アプリ名は **`Louvre Audio Map`**（`src/app-config.js`）。
- 下部4タブ固定（片手操作）：`マップ` / `プラン一覧` / `音声一覧` / `案内・設定`。
- マップタブは **最上部に `map-frame` を配置**し、大きな案内カード（`navigationPanel`）は置かない。
- **入れない機能（ユーザー方針により不採用）**：
  - 自動ズームボタン（`data-focus-destination`）
  - 作品メモ機能（`data-work-note`）
  - マップタブの別階ジャンプバナー（`.floor-jump-banner` / 「次の目的地は○階（○室）にあります」表示）
  - 60分コース（90・120・150・180分＋カスタム時間・作品数選択を提供）
  - 地図上の不要なダミー矢印や「概略・検証用」コピー、音声一覧の冗長な導入文
  - マップ下部の「ピンをタップすると…」という常時表示の操作説明
- **必須機能**：
  - スプラッシュ画面のモナ・リザ額縁ポップアップ
  - スプラッシュ画面は作品名・英語の補助見出し・キャッチコピー・小さなアプリアイコンを表示せず、画像とアプリ名を中心にする
  - スプラッシュ後は独立した言語選択画面、次にルート選択画面を表示する。言語選択は縦スクロール一覧で英語・フランス語・日本語を先頭に表示し、ルート選択画面に言語一覧を置かない
  - コース選択画面のブランド行、作品数の推奨・上限チップ、ペースバッジは表示しない
  - コース選択画面のSTEP 1・STEP 2見出しは、どちらも選択用の白枠の外に置く
  - プラン一覧の「作品を追加」は、先に「ルートに組み込む」か「時間が余れば見る」を選ぶ。前者は位置が確認できる作品のみを対象とし、時間指定・テーマ別コースとマイプランの既存作品を含めて巡回順を再計算する。後者は現在のプランの一番最後に延長プランとして追加し、複数ある場合は出口（−2階）へ向かう一方向動線になるよう必須プラン終了時の階を基準に「現在階 → 上階（昇順） → 下階（降順）」で階層グルーピングした上で、各階グループ内で最短順へ最適化する（既存プランと視覚的に区別して表示し、ルートへの昇格・削除も可能）
  - プラン一覧の「まとめて保存」は作品を選ぶ画面を開き、選択した未保存の音声だけを端末に保存する。ボタンを押しただけでコース全件を保存しない
  - ルート編成中は簡潔な読み込み表示を使い、図解・擬似的な工程や進捗バーを表示しない。通常の表示時間は従来より約2秒長くする
  - 最短 vs エレベーター優先トグル（`data-prefer-elevator`）
  - マップ階タブ上での「次の作品」がある階の赤強調＋「次の作品」バッジ表示（`has-destination` / `.floor-next-badge`、別階ジャンプバナーは使わない）
  - トイレ（`wc`）・カフェ（`cafe`）のピックアップ強調モード
  - Spotify風常駐ミニプレイヤー（前へ・再生/停止・次へ・シークバー・速度調整・閉じる・Media Session API）
  - GPSに頼らない手動現在地修正（部屋番号入力）と音声再生連動の進捗更新
  - 固定コースは階の上下戻り（vertical backtracking）を発生させない

### 5-1. 絶対遵守の開発ルール：3プラットフォーム共通設計（Web / iOS / Android）
本アプリは **「Webサイト（PC/スマホブラウザ）」「iOS（App Store）」「Android（Google Play）」** の3環境すべてで1つのコードベースから展開する。今後すべての機能追加・修正において、以下のルールを必ず厳守する。

1. **マルチプラットフォーム対応（Capacitor前提）**
   - Web標準技術で実装し、Capacitor で iOS / Android アプリ化してもそのまま動作するコードにする（ブラウザ固有機能のみに依存せず、必要に応じて Capacitor プラグインや `detectBillingPlatform()` 等の環境判定で分岐させる）。
   - すべての画面・モーダル・カード・地図UIは、**PCの横長画面とスマホの縦長画面の両方で見やすく操作しやすいレスポンシブデザイン**を維持する。
2. **課金システム（RevenueCat 3環境統合・3段階パス・現地通貨自動表示）**
   - 課金基盤は **RevenueCat**（iOS/Android：`@revenuecat/purchases-capacitor`、Web：`@revenuecat/purchases-js` / Stripe Adaptive Pricing）を前提とし、実行環境（`ios` / `android` / `web`）を自動判定して決済フローを切り替える（`src/billing-config.js` / `src/app/billing-provider.js` / `src/app/billing.js`）。
   - 3段階パスモデルを維持する：**1日パス（24時間・非更新型・基準¥1,000）** / **3日パス（72時間・非更新型・基準¥1,800）** / **年間パス（1年間・自動更新・基準¥2,800）**。
   - 価格はハードコードせず、RevenueCat Offering の `priceString`（現地通貨自動変換）を動的に表示する（未接続・オフライン開発時のみ参考価格をフォールバック表示）。
   - App Store / Google Play 審査必須の **「購入を復元する（Restore Purchases）」** 機能を課金画面・課金モーダル・設定画面に維持する。
   - **既存コアロジックの保持**：`src/my-plan.js` の 90〜180分コース生成・作品数調整ロジックには課金分岐を混入させず純粋な計算として保持し、権限判定は `BillingService` と UI/アクション層で行う。
   - **無料（未課金）ユーザー**：滞在時間は 45分コース（3〜5作品）のみ（90〜180分は黒反転ロック表示 `.is-locked-dark`）、音声ガイドは現在選択中の45分コース内の3〜5作品すべてを解放、プラン外作品の再生・保存・編集・テーマ別コース・マイプラン作成はロック表示とする。
3. **同時ログイン制限（1アカウント1端末ルール）**
   - 同じアカウントの使い回しを防ぐため、**同時ログイン端末数は1台に制限**する（`supabase/schema.sql` の `user_profiles.active_device_id`、`src/app/cloud-sync.js` の `claimActiveDevice` / `verifyActiveDevice`）。
   - アプリ起動時・フォアグラウンド復帰時（`visibilitychange` / `focus` / Capacitor `appStateChange`）・音声ガイド再生開始時（`src/app/audio-controller.js`）にサーバー側のアクティブ端末IDと照合し、別端末ログインによる不一致を検知した場合は**古い端末を強制ログアウト＋ロック状態へ復帰**させ、「別の端末でログインされたためログアウトしました」と通知する（オフライン時は誤ログアウトしない）。
4. **開発者用テストボタンの維持とフラグ制御**
   - 課金画面・課金モーダル・右下デバッグバーの開発者用課金テストボタン（無料⇔有料切替、1日・3日・年間パス切替テスト、未課金リセット）は **絶対に削除せず維持** する。
   - ストア審査提出・本番公開時は、環境変数 **`VITE_ENABLE_DEBUG_BILLING=false`**（または `src/billing-config.js` の `ENABLE_DEBUG_BILLING = false`）の**フラグ1つで全画面から一括非表示**にできる状態を常に保つ。

### 5-2. Cloudflare R2 音声配信・言語フォルダ自動マッチング・一括同期ルール
- **バケット構成（1バケット・6言語日本語フォルダ）**：
  - 公開ベースURL既定値：`https://pub-1a08689c58af4e748238d558d67d4c8f.r2.dev`（`VITE_R2_AUDIO_BASE_URL` で上書き可能）
  - 言語フォルダ対応（`src/app/r2-audio.js` の `R2_LANG_FOLDERS`）：
    - `en` → `英語/` / `es` → `スペイン語/` / `fr` → `フランス語/` / `de` → `ドイツ語/` / `it` → `イタリア語/` / `ja` → `日本語/`
- **音声URL解決・エンコード・フォールバック（`src/app/r2-audio.js` / `src/app/state.js` / `src/app/audio-controller.js`）**：
  - 日本語フォルダ名・日本語／アクセント付き作品名は `encodeR2ObjectKey()` でパスセグメント単位に URL エンコードする（二重エンコード防止済み）。
  - 解決優先順位：① `src/r2-audio-manifest.json` の R2 マッピング → ② `work.audioUrls[lang]` → ③ 既存4言語（`en` / `es` / `fr` / `ja`）のローカル音声 → ④ 未追加（`de` / `it` 等）は `{available: false, status: 'coming_soon'}` としてクラッシュせず「準備中」無効ボタン＋案内表示へ安全フォールバックする。
- **今後の音声一括反映・照合ワークフロー**：
  - ユーザーから「オーディオを追加・同期・更新して」と依頼された際は、`npm run sync:r2-audio`（`scripts/sync-r2-audio.mjs`）を使用してバケット内の全オブジェクトキーを取得・全200作品と「言語 × 作品名」で自動照合し、`src/r2-audio-manifest.json` を更新する。
  - `.env` に R2 読み取り用 S3 互換キー（`R2_ACCOUNT_ID` / `R2_BUCKET_NAME` / `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`）がある場合は直接 R2 バケットをスキャンし、手元ファイル一覧から反映する場合は `--from-file <path>` または `--keys "日本語/モナ・リザ.mp3,..." --merge` を使用する。

---

## 6. テスト・安全運用

- 変更を加えたら、**コミット前に必ず `npm test`（全13本）と `npm run build` を通す**。
  - `test/map-contract.mjs`：全5階層の形状・部屋番号・施設数・重なり防止・HUD余白・38系統リンク検証
  - `test/navigation.mjs`：経路探索・EV優先・未確認階段/EVの経路混入禁止・縦戻り禁止
  - `test/route-progress.mjs` / `test/location-support.mjs` / `test/my-plan.mjs` / `test/ui-contract.mjs` / `test/catalog.mjs` / `test/i18n.mjs` / `test/cloud-sync.mjs` / `test/plan-share.mjs` / `test/bulk-save.mjs` / `test/billing.mjs`（3プラットフォーム3段階課金・通貨表示・1端末制限・デバッグフラグ検証）/ `test/r2-audio.mjs`（R2 6言語フォルダ自動照合・URLエンコード・準備中フォールバック検証）
- 既存の音声ファイル（`public/audio/`）・作品画像（`public/images/`）・元Excel（`data/`）を無断で削除・上書きしない。
- 新しい仕様変更や例外ルールを決めた場合は、コードと同時に **この `AGENTS.md` も更新してGitHubへ共有する**。
