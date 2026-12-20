# Hands 機能地図

この文書は、曖昧なバグ報告や改善依頼から担当者が該当機能へ辿るための地図です。値はこのワークツリーの現行コード（起点: `origin/main` `7a4f2e3eccccd67fa24b0c588cc53cbeb3d958f8`）から静的に列挙・確認したものです。コードに存在しない機能やショートカットは記載していません。

Hands は、単一ファイルの Web UI（`index.html`）と、それを包む Electron shell（`desktop/main.js`）、Windows companion（`companion/src/*.cs`）で構成されます。Web UI は設定と画面内シミュレーションを行い、Windows companion がエクスポートされたプロファイルを読んで OS レベルでキーを送ります。

## 計測範囲と数え方

- 画面: ルーティングを持たない単一ページ画面を **1件** と数える。`index.html` 内の `<section class="panel">` は **4件**（`devicesPanel` / `outputPanel` / `rulesPanel` / 条件表示の `editor`）。
- 静的 UI コントロール: `<script>` より前の HTML マークアップに書かれた `<button>` **15件**、`<select>` **4件**、`<input>` **9件**、合計 **28件**。ルールカード、デバイスプリセット選択、ボタン picker、マクロ手順など JavaScript がデータ件数に応じて生成する可変コントロールはこの数に入れていない。
- 表示言語: `locales/manifest.json` の **8件**。各言語ファイルとも **112キー**（`node tools/build-locales.js --check` の実測出力と一致）。
- デバイスプリセット: `HC.DEVICE_PRESETS` の **4件**（Quest 3 Touch 左右、standard、generic）。
- トリガー種別: `HC.TRIGGER_KINDS` / companion `ProfileIO.TriggerKinds` に共通する **5件**。アクション種別: `HC.ACTION_KINDS` / companion `ProfileIO.ActionKinds` に共通する **3件**。
- キーボードテストボタン: `KB` 配列の **8件**（A S D F J K L ;）。これはアプリ機能を呼ぶショートカットではなく、コントローラ代わりの仮想入力ボタンとして数える。
- ショートカットキー: Web UI にメニュー操作や画面操作を呼ぶ汎用ショートカットは **0件**。例外的な明示キー操作は、キー capture 中の `Escape` キャンセル **1件** と、companion の停止コード `Ctrl+Alt+F12` **1件**。後者は Web UI のショートカットではない。
- 動作キーの quick picker: `COMMON_KEYS` の **20件**。物理キーボードから capture できるキーはこの20件に限定されない。
- companion の入力: XInput スロット **4件**（`g0`–`g3`）、ボタン index **17件**（`b0`–`b16`）。ただし `b16`（Home/Guide）は XInput から読めず、コード上常に未押下。
- companion parity vectors: `companion/tests/vectors.json` の `scenarios` **32件**。
- 初期プロファイルのルール: `starterProfile()` に **5件**。companion sample のルール: `companion/sample-profile.json` に **5件**。
- companion 機能表: companion セクションの番号付き行を **13件** と数える。
- companion 出荷ソース: `companion/src/*.cs` **9ファイル**。companion テスト用 project は **2件**（`logic` / `shipcheck`）。
- コアテスト実行結果: 2026-12-20 に `node tests/run-tests.js` を実行し **552 passed / 0 failed** を確認。

## 画面・パネル一覧（画面1件 / パネル4件）

| # | 画面・パネル | 何をするものか | UIでの到達方法 | 対応する実装ファイル・識別子 |
|---:|---|---|---|---|
| 1 | Hands 単一ページ画面 | デバイス監視、ルール編集、発火シミュレーション、プロファイル管理を1ページで行う。ブラウザで `index.html` を直接開く形と、Electron shell で開く形がある。 | ブラウザで `index.html` を開く。デスクトップでは `npm start` またはビルド済みアプリを起動する。 | `index.html`; `desktop/main.js` |
| 2 | `devicesPanel` デバイス | 接続中ゲームパッドのボタン状態・アナログ値・軸を表示し、ボタン名プリセットを切り替える。WebXR 対応時は VR セッション経由で Touch コントローラを読む。キーボードテストパッドも常時表示する。 | 画面左上パネル。ゲームパッドは接続してボタンを押すと表示される。 | `index.html` `devicesPanel`; `renderPads`; `poll`; `setupXR` |
| 3 | `outputPanel` テスト出力 | 発火したルール名と action を画面内フラッシュ・時刻付きログに出す。あくまでブラウザ内シミュレーションであり、他アプリへは送信しない。 | 画面左下パネル。 | `index.html` `outputPanel`; `handleFired`; `flash`; `logLine` |
| 4 | `rulesPanel` 割り当てルール | プロファイル選択・改名・作成・複製・削除・エクスポート・インポート・共有、companion 用送信先フィルタ、ルール一覧と追加を行う。 | 画面右上パネル。 | `index.html` `rulesPanel`; `renderRules`; `boot` 内の各イベントハンドラ |
| 5 | `editor` ルール編集 | 1つのルールについて、名前、trigger、ボタン、時間境界、action、キー/マクロを編集する。通常は非表示で、追加または編集時だけ開く。 | 「＋ ルールを追加」または各ルールの「編集」。 | `index.html` `editor`; `openEditor`; `renderEditor`; `saveRule` |

## UI の操作と機能

### ヘッダ・デスクトップ shell

| 機能 | 何をするものか | UIでの到達方法 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| 表示言語切替 | 日本語、英語、スペイン語、ドイツ語、フランス語、ポルトガル語、韓国語、簡体中国語の8言語に切り替え、選択を localStorage に保存する。 | ヘッダ右端の言語セレクタ。 | `index.html` `langSel`; `applyI18n`; `locales/manifest.json`; `locales/*.json` |
| 単一ファイル配信 | ネットワークアクセスなしで動く単一 HTML。CSP は `connect-src 'none'` を含み、外部通信を禁止する。 | ブラウザで `index.html` を直接開く。 | `index.html` の CSP meta; `HC.config` |
| Electron shell | 同じ `index.html` を sandboxed renderer で表示する。Node integration 無効、context isolation 有効、preload なし、新規ウィンドウ・外部遷移を抑止し、http(s) リンクだけ OS のブラウザで開く。単一インスタンス化し、許可 permission は `clipboard-sanitized-write` のみ。 | `npm start`、または electron-builder で作ったデスクトップアプリ。 | `desktop/main.js`; `createWindow`; `web-contents-created` |

### デバイス入力とモニタ

| 機能 | 何をするものか | UIでの到達方法 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| Gamepad API 監視 | `navigator.getGamepads()` を `requestAnimationFrame` でポーリングし、ボタン down/up を検出エンジンへ送る。ボタンの押下表示、アナログ value バー、軸値を更新する。 | ゲームパッドを接続してボタンを押す。 | `index.html` `poll`; `feedPad`; `updatePadVisual` |
| 接続・切断表示 | `gamepadconnected` / `gamepaddisconnected` を受け、デバイス一覧と未接続ヒントを更新する。切断時に押したままのボタンは WebXR/companion と同じく synthetic up で解放し、longpress などが後から発火しないようにする。 | コントローラを接続・切断する。 | `index.html` `gamepadconnected`; `gamepaddisconnected`; `renderPads`; `noPadHint` |
| ボタン名プリセット | Quest 3 Touch 右、Quest 3 Touch 左、Standard Gamepad、Generic の4種から表示名を選ぶ。mapping/id から初期推定し、手動変更は device id ごとに保存する。 | 各ゲームパッド見出し内のプリセット select。 | `index.html` `HC.DEVICE_PRESETS`; `HC.guessPresetId`; `store.padPresets` |
| WebXR Touch 入力 | immersive-vr 対応時だけ入口を表示し、VR セッションの `inputSources` から左右 Touch を読む。内部 pad index は left=`8`、right=`9` に固定され、表示上は pad 9/10。発火時は VR 画面を緑に flash する。VR終了・入力 source 消失時は押下を解放する。 | `xrBox` の「VR に入って読む（WebXR）」ボタン。 | `index.html` `setupXR`; `startXR`; `xrFrame`; `XR_PADS` |
| キーボードテスト入力 | A/S/D/F/J/K/L/; の8キーを `k0`–`k7` の仮想ボタンとして扱う。入力欄・select・textarea・contenteditable にフォーカスがある時は拾わず、keydown repeat も無視する。 | フォーカスが入力欄にない状態で対象キーを押す。 | `index.html` `KB`; `KB_BY_CODE`; `keydown` / `keyup` listeners |

### 出力シミュレーション

| 機能 | 何をするものか | UIでの到達方法 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| 発火フラッシュ | `keys` action はキー列、`macro` action は各手順、`none` action はルール名を大きく表示する。WebXR セッション中は VR 画面も短時間緑にする。 | 有効なルールを実入力で発火させる。 | `index.html` `handleFired`; `flash` |
| 発火ログ | 時刻、種別、ルール名、action を最大300行まで蓄積表示する。マクロは手順ごとに遅延後の行を出す。 | テスト出力パネル。 | `index.html` `logLine`; `handleFired` |
| ログ消去 | 表示中ログだけを消す。プロファイルやルールは消えない。 | 「ログを消す」。 | `index.html` `clearLogBtn` |

### プロファイル管理

| 機能 | 何をするものか | UIでの到達方法 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| プロファイル切替 | 保存済みプロファイルを切り替え、検出エンジンを再構築する。編集中パネルは閉じる。 | `profileSel` セレクタ。 | `index.html` `profileSel`; `rebuildEngine` |
| プロファイル改名 | 空でない名前に変更して保存する。空または空白だけの入力は反映しない。 | プロファイル名入力欄を変更する。 | `index.html` `profileName` |
| 新規作成 | 空ルールのプロファイルを追加し、active にする。 | 「新規」。 | `index.html` `newProfileBtn`; `freshProfileId` |
| 複製 | active プロファイルをコピーし、プロファイル id と各ルール id を新規採番して active にする。 | 「複製」。 | `index.html` `dupProfileBtn` |
| 削除 | 2段階確認（3秒で解除）の後に active プロファイルを消す。最後の1件は消せない。 | 「削除」を2回押す。 | `index.html` `delProfileBtn`; `armConfirm` |
| JSON export | active プロファイルを正規化して `{app,version,profile}` envelope の JSON としてダウンロードする。ファイル名はプロファイル名を sanitize した `hands-profile-*.json`。正規化で profile が作れない場合は理由を表示してダウンロードしない。一部ルールや target が除外された場合は書き出しつつ理由を表示する（`HC.exportProfile` は `{json, errors}` を返す）。 | 「書き出し (JSON)」。 | `index.html` `exportBtn`; `HC.exportProfile` |
| JSON import | ファイルを読み、Hands envelope または裸の profile object を検証する。ファイルは strict UTF-8 として読み、不正バイト列は U+FFFD へ置き換えず理由を表示して拒否する。テキスト長（1,000,000文字）とルール件数（1,000件）の全体上限があり、超過は理由を表示して拒否する。`profile` が作れる場合は新しいプロファイル id を付けて追加し active にする。`profile` が null の致命的な不正では理由を表示し、既存プロファイルを変えない。一部ルールや target だけ不正な場合の部分的な結果については「プロファイル JSON と id の扱い」を参照。 | 「読み込み」から `.json` を選ぶ。 | `index.html` `importBtn`; `importFile`; `HC.importProfile` |
| 共有リンク | export envelope を UTF-8 → base64url にして `#s=` fragment に載せ、URL を clipboard にコピーする。clipboard が使えなければ prompt で見せる。fragment 長の上限は8000文字。 | 「リンクで共有」。 | `index.html` `shareBtn`; `HC.encodeShareLink` |
| 共有リンク import | `#s=` 付きで開くと payload を復号し、JSON import と同じ検証を経る。base64url として読めた後のバイト列が strict UTF-8 として不正（孤立サロゲート形など）でも置換文字へ化けさせず拒否する。`profile` が作れる場合は新規プロファイルとして追加・active 化する。保存に成功した場合だけ fragment を address bar から外し、保存に失敗した場合は shared profile の残るコピーとして fragment を残しつつ保存失敗を表示する。リンク自体が壊れて `profile` が null の場合は理由を表示し何も追加しない。部分的な不正時の扱いは JSON import と同じ。 | 共有された URL を開く。 | `index.html` `consumeShareLink`; `HC.decodeShareLink` |
| target filter 入力 | companion が送信先を絞るための `titleContains` / `processName` をプロファイルに保存する。両方空なら filter なし。不正値はエラー表示して保存しない。Web UI 自身はキーを送らないため、ここではデータ編集だけを行う。 | 「送信先の絞り込み（コンパニオン用）」の2欄。 | `index.html` `targetTitle`; `targetProcess`; `applyTargetFromInputs`; `HC.normalizeTarget` |
| 永続化 | 言語、プロファイル列、active id、pad preset 選択を localStorage `hands.studio.v1` に保存する。storage が使えない場合は session 内だけの状態になる。 | 通常操作で自動保存。 | `index.html` `LS_KEY`; `saveStore`; `loadStore` |
| 破損・重複データの修理 | 保存データはプロファイル単位で正規化して読む。プロファイル id の欠落・重複は全プロファイルを残したまま新 id で修理する。rule id の重複も正規化時に解消する。 | アプリ起動時。 | `index.html` `loadStore`; `uniquifyProfileIds`; `HC.normalizeProfile` |

### ルール一覧と編集

| 機能 | 何をするものか | UIでの到達方法 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| ルール一覧 | 各ルールの名前、trigger の自然文、action を表示する。発火時は対応カードを短時間強調する。 | rules パネル。 | `index.html` `renderRules`; `triggerText`; `actionText` |
| 有効・無効切替 | ルールカード左の switch で `enabled` を切り替え、保存してエンジンを再構築する。無効ルールは薄く表示され、発火しない。 | 各ルールの switch。 | `index.html` `renderRules` 内 checkbox handler |
| ルール追加・編集 | 新規 draft または既存ルールのコピーを編集パネルで開く。保存時に正規化し、同 id があれば置換、なければ追加する。 | 「＋ ルールを追加」または「編集」。 | `index.html` `addRuleBtn`; `openEditor`; `saveRule` |
| トリガー種別選択 | 5種（単押し/同時押し/長押し/二度押し/順番押し）を選ぶ。種別に必要な時間設定欄だけを表示する。 | 編集パネル「きっかけ」。 | `index.html` `edKind`; `updateKindVisibility` |
| ボタン picker | 認識済みゲームパッドボタンとキーボードテストボタンから trigger ボタンを選ぶ。press/double は1件、chord/longpress は最大10件、sequence は順序を保って最大16件。 | 編集パネルのボタン picker。 | `index.html` `renderPicker`; `pickerPick`; `knownButtonIds` |
| 実入力 learn | picker を使わず、実コントローラ/キーボードテスト入力からボタンを記録する。全ボタンが離されて700msで確定し、無入力15秒で中止する。chord は押された一意集合、sequence は押下順、press/double/longpress は最初のボタンを採用する。時間値は推定しない。learn 中はルールを発火させない。 | 編集パネル「実入力で覚える」。 | `index.html` `startLearn`; `learnFeed`; `finishLearn`; `dispatchButtonEvent` |
| trigger 時間設定 | chord の同時押し幅、longpress の保持時間、double の間隔、sequence の1手ごとの制限時間を編集する。UI上の既定値は100/500/350/800ms。小数を入れた場合は保存時に core normalization と同じ丸め（0.5 は +∞ 側）を受け、整数部だけを取り出す切り捨てはしない。 | 種別に応じて表示される数値欄。 | `index.html` `edWindow`; `edHold`; `edInterval`; `edSeqWindow` |
| action 種別選択 | `keys`（キーを押す）、`macro`（キーの並び）、`none`（発火だけ記録）を選ぶ。 | 編集パネル「動作」。 | `index.html` `edActionKind`; `renderActionArea` |
| 動作キー picker | よく使う20キーを chip として追加・削除する。`keys` action は最大8件。 | `actionKind=keys` 時の picker。 | `index.html` `COMMON_KEYS`; `renderActionArea` |
| 物理キー capture | 修飾キーと本体キーを実キーボード入力から採取する。修飾キーだけ離した場合は修飾キーだけの組合せになる。Escape は capture 中止（Esc 自体を入れるには quick picker を使う）。結果は最大8件。 | 「キー入力で指定」またはマクロ手順の「キー指定」。 | `index.html` `startCapture`; `captureKeyDown`; `captureKeyUp`; `keyTokenFromEvent` |
| マクロ編集 | 手順を追加し、各手順のキー列と delayMs を設定する。手順削除もできる。保存時には空手順を拒否する。 | `actionKind=macro` 時の「＋ 手順を追加」と各手順。 | `index.html` `addStepBtn`; `renderActionArea` |
| ルール削除 | 編集中ルールを2段階確認で削除する。新規未保存ルールの場合は編集を閉じるだけ。 | 編集パネル「このルールを削除」を2回押す。 | `index.html` `deleteRuleBtn`; `armConfirm` |
| キャンセル | 編集内容を保存せず閉じ、learn/capture も止める。 | 「キャンセル」。 | `index.html` `cancelRuleBtn`; `closeEditor` |

## トリガーとアクションの仕様（5種 / 3種）

Web UI の `HC.createEngine` と companion の `Engine` は、通常経路で受け取る正規化済みルールについて同じ判定意味論を持ち、companion 側は生成済み parity vectors で JavaScript 実装との一致を検証します。境界はすべて inclusive で、複数ルールは独立に発火し、発火順はルール定義順です。重複 down と孤立 up は無視し、イベント時刻は非減少に clamp します。なお通常経路ではどちらも profile 正規化済みの一意な rule id を受け取ります。内部 API に正規化前の重複 id を直接渡した場合だけ、JavaScript `HC.createEngine` は id ごとの状態を共有し、companion `Engine` は防御的に id を付け替えるという差がコード上存在します（詳細は「id と保存データ」）。

| 種別 id | UI表示 | 発火条件・パラメータ | 対応する実装ファイル・識別子 |
|---|---|---|---|
| `press` | 単押し | 指定1ボタンの down edge で発火する。ボタンは正規化後ちょうど1件。 | `index.html` `HC.createEngine`; `companion/src/Engine.cs` `HandleEvent` |
| `chord` | 同時押し | 2–10ボタンがすべて down になり、かつ `windowMs > 0` なら最初と最後の down 時刻差が `windowMs` 以下の時に発火する。`windowMs=0` は時間制限なしの modifier style。発火後はいずれかのメンバーが離されるまで latch する。既定 `windowMs=100`。 | 同上 |
| `longpress` | 長押し | 1–10ボタンの集合が完成した時点から `holdMs` 経過で1回発火する。早期 release は取消し、threshold ちょうどの release でも発火済みとみなす。既定 `holdMs=500`。 | `index.html` `checkLongpress`; `companion/src/Engine.cs` `CheckLongpress` |
| `double` | 二度押し | 同一1ボタンの2回目 down edge が、前回 down から `intervalMs` 以内なら発火する。発火後の次回 down は新しい pair の1回目。既定 `intervalMs=350`。 | `index.html` `HC.createEngine`; `companion/src/Engine.cs` `HandleEvent` |
| `sequence` | 順番押し | 2–16ボタンを順序どおりに down し、各 step が前の一致から `windowMs` 以内なら発火する。wrong button は進行を reset し、先頭ボタンなら新しい attempt を始める。途中経過は `windowMs` 超過で expire する。既定 `windowMs=800`。 | `index.html` `expireSequences`; `companion/src/Engine.cs` `ExpireSequences` |

| action id | 何をするものか | データ制約と実行 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| `keys` | キー列の tap。companion では列挙順に down、逆順に up を送る。Web UI では表示だけ。 | 1–8キー。重複 token は正規化で除去。 | `index.html` `HC.normalizeAction`; `companion/src/Planner.cs` `Plan` |
| `macro` | 複数 step のキー列を順に実行する。各 step ではその step の `delayMs` を待ってから tap する。Web UI では累積遅延でログ表示する。 | 1–64 step。各 step は1–8キー、`delayMs` は0–60000、既定50。 | `index.html` `HC.normalizeAction`; `handleFired`; `companion/src/Planner.cs` `Plan` |
| `none` | 発火だけを記録し、キー操作は何もしない。 | 追加データなし。 | `index.html` `HC.normalizeAction`; `companion/src/Planner.cs` `Plan` |

## キーボード操作・ショートカット

| キー | 用途 | 有効条件 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| A / S / D / F / J / K / L / ; | それぞれ `k0`–`k7` の仮想テストボタンを down/up する。アプリ機能のショートカットではない。 | Web UI で、フォーカスが入力欄・select・textarea・contenteditable にないこと。keydown repeat は無視。capture 中は capture が優先。 | `index.html` `KB`; `KB_BY_CODE`; window `keydown` / `keyup` |
| Escape | キー capture をキャンセルする。 | `captureKeysBtn` またはマクロ step の capture が待機中。 | `index.html` `captureKeyDown` |
| Ctrl+Alt+F12 | companion の panic chord。別アプリにフォーカスがあっても companion を停止する。 | Windows companion のポーリング中。 | `companion/src/Program.cs` `PollLoop` |

上記以外に、Web UI 独自の保存・削除・編集などを呼ぶキーボードショートカットはコードに存在しません。ブラウザや OS 標準のキー操作はここでは数えていません。

## プロファイル JSON と id の扱い

### ファイル構造

export が作る通常形は次の envelope です。`version` は現行 **1** です。

```json
{
  "app": "hands",
  "version": 1,
  "profile": {
    "id": "profile-id",
    "name": "Profile name",
    "target": { "titleContains": "Notepad", "processName": "notepad" },
    "rules": [
      {
        "id": "rule-id",
        "name": "Rule name",
        "enabled": true,
        "trigger": { "kind": "press", "buttons": ["g0b0"] },
        "action": { "kind": "keys", "keys": ["Space"] }
      }
    ]
  }
}
```

`target` は optional です。import はこの envelope に加えて、`{"id":...,"name":...,"rules":[...]}` 形の裸の profile object も受け取ります。`rules` は省略時空配列として扱いますが、指定されている場合は配列だけを受け取ります。envelope らしき入力で `app` が `hands` ではない場合、または `version` が1より新しい場合は拒否します。`version` が数値でない場合（文字列 `"99"` など）も、検査をすり抜けさせず拒否します。

プロファイル全体にも上限があります（`HC.MAX_PROFILE_RULES` / `HC.IMPORT_MAX_TEXT_LENGTH`、companion は `ProfileIO.MaxProfileRules` / `ProfileIO.ImportMaxTextLength`）。import テキストが1,000,000文字を超える場合は parse 前に `json: input is too large` で拒否し、`rules` が1,000件を超える場合は `rules: too many rules` でプロファイル全体を拒否します（切り詰めはしません。共有リンクが超過を拒否する流儀と同じです）。上限の根拠: ネストしたコレクションには全て件数上限があり（steps 1..64、ボタン最大16、キー1..8）、プロファイル全体だけが無制限でした。手作りプロファイルはマッピング先ハードウェア（ボタン約17個・trigger 5種）に縛られ、starter は5件なので1,000件は約200倍の余裕です。件数はエンジンがイベントごとに全ルールを走査する実行時コストの上限でもあります。テキスト上限は最大規模プロファイル自身の export（1,000件で約0.35M文字）の十分上に置き、parse がメモリを使い切ってタブごと死ぬ規模（実測で約100M文字級）より十分下に置いています。

### 正規化エラーと部分プロファイル

`normalizeProfile` / `importProfile` は、root object 自体が読めれば `profile` を返しつつ、不正なルールを落として `errors` に理由を入れます。例外はプロファイル全体の上限（テキスト長とルール件数、上記）で、この場合はファイル全体の性質なので `profile` は null になり理由だけが返ります。`rules` が配列でない場合も `rules: must be an array` を `errors` に入れ、ルールを推測で作りません。不正な `target` もプロファイル全体を null にはせず、target なしの profile になります。Web UI の JSON import と共有リンク import は `res.profile` が作れる場合この部分プロファイルを取り込みますが、`errors` があれば警告として理由を表示します。localStorage 読込でも同じ正規化結果の `errors` を `profiles[<index>]: ` 付きで集め、起動時に警告として理由を表示します。

対照的に companion は起動時に `loaded.Errors.Count > 0` を拒否するため、Web UI では部分的に取り込めるファイルでも companion が起動しない場合があります。companion は有効なルールだけを適用する partial start をしません。

### trigger データ制約

| trigger kind | `buttons` の制約 | 追加フィールド | 省略時既定 |
|---|---|---|---|
| `press` | 入力配列は最大4件で、重複除去・正規化後ちょうど1件 | なし | なし |
| `chord` | 2–10件。重複は除去 | `windowMs`: 0–60000 | 100 |
| `longpress` | 1–10件。重複は除去 | `holdMs`: 10–60000 | 500 |
| `double` | 入力配列は最大4件で、重複除去・正規化後ちょうど1件 | `intervalMs`: 10–60000 | 350 |
| `sequence` | 2–16件。順序と重複を保持 | `windowMs`: 10–60000 | 800 |

時間値は丸めて整数 ms にします。`chord.windowMs` だけ 0 が意味を持つため 0–60000 で、それ以外の trigger 時間は10–60000です。

### action データ制約

| action kind | 必須データ | 制約 |
|---|---|---|
| `keys` | `keys` | 1–8個の非空文字列。重複は除去。 |
| `macro` | `steps` | 1–64 step。各 step は `keys` 1–8個と `delayMs` 0–60000。`delayMs` 省略時は50。時間値は trigger と同じく丸めて整数 ms にする。 |
| `none` | なし | 発火だけを記録。 |

### target データ制約

| フィールド | 意味 | 制約 |
|---|---|---|
| `titleContains` | foreground window title に含まれるべき文字列。case-insensitive substring。 | JavaScript `trim()` と同じ whitespace set で trim 後1–256文字。 |
| `processName` | foreground window の owning process 名。case-insensitive、末尾 `.exe` は無視。 | JavaScript `trim()` と同じ whitespace set で trim し `.exe` を除去した bare name が1–128文字。path separator と wildcard 相当文字（`\`、`/`、`:`、`*`、`?`、`"`、`<`、`>`、縦棒）は拒否。 |

`target` 自体がない、または null の場合は filter なし（全ウィンドウ対象）です。`target` object がある場合は少なくとも一方が必要で、両方ある時は AND です。

### id と保存データ

- rule の `id` は省略・非文字列・空文字列なら採番されます。`enabled` は省略時（null も省略扱い）true ですが、boolean でない値（文字列 `"false"` や `0`）が指定された場合は黙って true に化けさせず、そのルールを理由付きで落とします（JS / companion 共通）。`name` は省略または非文字列なら空文字列です。profile の `id` も省略・非文字列・空文字列なら採番、`name` は省略・非文字列・空文字列時 `Profile` になります。
- rule id の重複: `HC.normalizeProfile` と companion `ProfileIO.NormalizeProfile` は、ルールを落とさず、最初の出現の id を保ち、後続の重複だけ衝突しない新 id へ付け替えます。companion `Engine` も同じ invariant を持ち、重複 id による状態共有を防ぎます。JavaScript 側の新 id は `rule-<counter>-<random>` 形、companion 側は `rule-auto-N` 形で、両者が保証するのは一意性であり同一文字列ではありません。JavaScript `HC.createEngine` 自体は raw rule 列の id を再採番しないため、正規化を通さず重複 id を直接渡す内部利用では状態共有が起こります。製品の通常経路では、localStorage 読込・JSON import・共有リンク import・companion 起動が profile 正規化を通り、UI からのルール保存も個々の rule 正規化を通ります。
- profile id の重複: Web UI の `loadStore` は、object として読める保存済みプロファイルを残し、欠落・重複した id を `profile-<timestamp>-<random>` 形に修理します（配列やプリミティブなど profile object にならない保存値は除外されます）。import / share link から取り込むプロファイルには、元の id ではなく現在の store 内で一意な新 id を付けます。
- localStorage のキーは `hands.studio.v1` で、保存形は `{v:1, lang, profiles, activeId, padPresets}` です。保存データの総量にも上限があります（`HC.MAX_PAD_PRESET_ENTRIES` / `HC.STORAGE_MAX_TEXT_LENGTH`）。pad preset は128件までで、超過分は index 範囲付きの警告で落として修理保存します。padPresets キー欠落や object ではない保存値は警告付きで空 object に修理し、non-empty string ではない preset id は警告付きで落とします。UI 上の preset 変更でも129件目の新規 device entry は保存せず、更新だけは既存 entry に許します。129文字以上の device id も保存せず、理由を表示します。localStorage JSON 全体は1,000,000文字までで、超過している保存値は parse 前に measured length 付きの load failure として拒否し、fallback state で上書きしません。session 内の変更を serialize した結果が同じ上限を超える場合も書き込まず、何が保存されなかったか分かる save failure を表示します。
- 共有リンクは `#s=` に export envelope JSON を UTF-8 エンコードし base64url 化したものを載せます。`s=...` 本体の上限は8000文字で、超過時は link 化を拒否します。

### ボタン id とキー token

| 種別 | 形式 | 意味と接続可否 | 対応する実装ファイル・識別子 |
|---|---|---|---|
| キーボードテスト | `k0`–`k7` | Web UI 専用の仮想入力。companion はこの入力を発生させないため、これらに束縛したルールは companion では発火しない。 | `index.html` `KB`; `companion/README.md` |
| ゲームパッド | `g<pad>b<button>` | Web UI では browser Gamepad index、WebXR では left/right が固定で `g8`/`g9`。companion では XInput slot 0–3 が `g0`–`g3` になり、standard mapping index に変換される。`g0`–`g3` + standard mapping が UI と companion の実接点。 | `index.html` `feedPad`; `companion/src/XInput.cs` |
| WebXR 専用 | `g8b*` / `g9b*` | studio の VR セッション専用。companion では読める入力がないため、ルールは load できても発火しない。 | `index.html` `XR_PADS`; `companion/README.md` |
| アクションキー | `KeyboardEvent.key` ベースの token | UI capture は `Control`→`Ctrl`、空白→`Space`、`Escape`→`Esc`、1文字は大文字化する。companion は scan code に変換し、US layout punctuation と左修飾キー前提で送る。 | `index.html` `keyTokenFromEvent`; `companion/src/KeyMap.cs` |

## Windows companion の機能と UI との接続点

companion はプロファイル編集 UI を持たず、studio が export した JSON を読む実行側です。startup は strict で、不正なルール、未対応キー、engine 側エラー、XInput 不在のいずれかがあれば理由を列挙して起動しません。

| # | 機能 | 何をするものか | 到達方法・接続点 | 対応する実装ファイル・識別子 |
|---:|---|---|---|---|
| 1 | ビルド | Windows に同梱される .NET Framework `csc.exe` で `src/*.cs` を `hands-companion.exe` にビルドする。外部ダウンロードなし。 | `companion/Build.bat`。CI では `nopause` 引数付き。 | `companion/Build.bat` |
| 2 | 起動とプロファイル解決 | positional 引数の JSON、なければ exe と同じ場所の `profile.json` を読む。`Start-HandsCompanion.bat` は drag-and-drop または既定 `profile.json` で起動する。 | studio で export した JSON を渡す。 | `companion/src/Program.cs` `Run`; `companion/Start-HandsCompanion.bat` |
| 3 | プロファイル検証 | ファイルを strict UTF-8 として読み、RFC の数値文法に従う strict JSON parser で読む。不正バイト列や `01` / `1.` / `.5` などの非JSON数値は黙って解釈せず起動を拒否する。`ImportProfile` が envelope/bare profile を正規化し、コンパニオンが送れないキー token を含む場合も起動前に拒否する。 | 起動時に自動。 | `companion/src/Json.cs`; `companion/src/Profile.cs`; `companion/src/KeyMap.cs` `ValidateProfileKeys` |
| 4 | CLI 補助 | `--dry-run` は送信せず送るはずの scan-code 操作をログに出す。`--selftest-send` は harmless な Shift tap を1回送って SendInput 可否を報告して終了する。`--help` / `-h` / `/?` は usage を表示する。 | コマンドライン引数。 | `companion/src/Program.cs` `Run`; `RunSelfTest`; `PrintUsage` |
| 5 | XInput 入力 | `xinput1_4.dll`、だめなら `xinput9_1_0.dll` を probe し、slot 0–3 を約250Hzで poll する。A/B/X/Y、LB/RB、LT/RT、View/Menu、L3/R3、D-Pad を standard mapping index `b0`–`b15` に対応付け、trigger は30/255超で押下扱い。`b16` は常に false。 | XInput 対応コントローラを接続して companion を起動する。 | `companion/src/XInput.cs`; `Program.PollLoop` |
| 6 | 切断時の解放 | コントローラ切断時に、engine 内で down のまま残っているボタンを synthetic up する。chord latch や longpress の遅発火を防ぐ。 | コントローラを抜く・切断する。 | `companion/src/Program.cs` `PollLoop` |
| 7 | 検出エンジン | `Engine` は `HC.createEngine` の C# port。raw rule JSON を同じ手順で正規化し、enabled なルールだけを判定する。不正ルールは error として集め、valid rule だけの部分適用は startup が拒否する。 | プロファイル読込後、全入力イベントに対して自動。 | `companion/src/Engine.cs`; `Program.ExtractRawRules` |
| 8 | キー操作 planner | `keys` を down順/up逆順の tap に、`macro` を delay 付き step 列に、`none` を空操作列に変換する。platform 非依存で単体テスト可能な純粋ロジック。 | ルール発火ごと。 | `companion/src/Planner.cs` `Plan` |
| 9 | target filter | プロファイルの `target` に一致しない foreground window では送信せず、foreground title/process と要求条件を含む理由をログに出す。判定は送信ごとに行う。title または process を読めない場合は表示用の sentinel を判定入力に使わず、空値として fail closed する。 | studio の「送信先の絞り込み」で JSON に保存した値。 | `companion/src/TargetFilter.cs`; `Program.HandleFired`; `WindowsSender.ForegroundTitleForFilter`; `WindowsSender.ForegroundProcessName` |
| 10 | SendInput 注入 | 計画済み操作を scan code (`KEYEVENTF_SCANCODE`) で送る。delay があれば batch を flush して sleep する。一部でも拒否された場合は、win32 error と foreground window title を含む injection problem をログに出す。 | target filter 通過後、`--dry-run` でないこと。 | `companion/src/Sender.cs` `WindowsSender.Send` |
| 11 | キー token 変換 | UI が保存する token を PS/2 set-1 scan code に変換する。Ctrl/Alt/Shift は左修飾、Meta は左 Windows key。punctuation は US layout。raw の `Escape`/`Control`/空白 spelling や小文字1文字も受け付けるが、scan-code equivalent がないキーは startup error。 | プロファイル検証と送信計画時。 | `companion/src/KeyMap.cs` |
| 12 | ログ | console と exe 横の `hands-companion.log` に同じ行を追記する。起動時には active rules、input/output 形態、target filter、停止方法を出す。 | companion 起動中に自動。 | `companion/src/Program.cs` `Log` |
| 13 | 停止 | Ctrl+C、ウィンドウを閉じる、または panic chord `Ctrl+Alt+F12` で停止する。 | companion 実行中。 | `companion/src/Program.cs` `Run`; `PollLoop` |

## テストの所在と実行方法

| 対象 | 場所 | 実行方法 | カバー範囲 |
|---|---|---|---|
| Web core tests | `tests/run-tests.js` | `node tests/run-tests.js`（npm script では `npm test`） | `index.html` の `HANDS CORE` を抽出し、5 trigger、action normalization、share link、target、rule id uniqueness、localStorage 復元警告、エンジン境界条件を実行。現行計測では552 passed / 0 failed。 |
| Web UI test | `tests/ui-main.js` | `xvfb-run -a <electron-binary> tests/ui-main.js --no-sandbox`（Linux の例。Electron binary が必要） | 実際の `index.html` を Electron で開き、starter profile、キーボードテスト入力、prototype-chain 名の keyboard code、editor、capture、永続化、export/share link、言語切替、fake WebXR、通常 gamepad の切断時解放、strict UTF-8 import、import/share 時の保存失敗表示、保存失敗時の share fragment 保持、数値入力の丸め、selector 上特殊な rule id、localStorage 復元警告、重複 profile id 修理を確認。`docs/screenshot-main.png` も更新する。 |
| locale freshness | `tools/build-locales.js` | `node tools/build-locales.js --check` | `locales/manifest.json` の8言語がそろい、各112キー・placeholder・`index.html` 埋め込み bundle が最新か確認。更新時は `--check` なしで実行。 |
| companion parity vectors | `companion/tools/gen-vectors.js`; `companion/tests/vectors.json` | `node companion/tools/gen-vectors.js` | `HANDS CORE` に scripted scenario を通し、32 scenario の期待発火列を生成する。通常は生成済み JSON をテストが読む。 |
| companion logic tests | `companion/tests/logic/Tests.cs`; `companion/tests/logic/logic.csproj` | `dotnet run --project companion/tests/logic -- companion/tests/vectors.json companion/sample-profile.json` | strict JSON parser・UTF-8 decoding、normalization、KeyMap、Planner、32 parity vectors、sample profile end-to-end、loader refusal、target filter、JavaScript `trim()` との whitespace parity、title 取得不可時の fail closed、rule id uniqueness。 |
| companion shipped-source compile check | `companion/tests/shipcheck/shipcheck.csproj` | `dotnet build companion/tests/shipcheck` | Windows-only entry point と P/Invoke を含む出荷ソース全体が C# 5 で compile できること。 |
| CI | `.github/workflows/ci.yml`; `.github/workflows/companion.yml` | GitHub Actions | Web 側は core tests と単一ファイル/外部参照禁止チェック。companion 側は Windows runner で `Build.bat` による exe build と logic/parity tests。 |

## 件数の突き合わせ

| 対象 | コード側の列挙 | 地図側 | 結果 |
|---|---:|---:|---|
| 単一ページ画面（`index.html`） | 1 | 1 | 一致 |
| UIパネル（`<section class="panel">`） | 4 | 4 | 一致 |
| 静的 UI コントロール（button/select/input） | 15 / 4 / 9（計28） | 15 / 4 / 9（計28） | 一致 |
| 表示言語 / 言語キー数 | 8 / 各112 | 8 / 各112 | 一致 |
| デバイスプリセット | 4 | 4 | 一致 |
| トリガー種別 | 5 | 5 | 一致 |
| アクション種別 | 3 | 3 | 一致 |
| キーボードテストボタン | 8 | 8 | 一致 |
| Web UI 汎用ショートカット | 0 | 0 | 一致 |
| 明示的な例外キー操作（capture Escape / companion panic chord） | 2 | 2 | 一致 |
| 動作キー quick picker（`COMMON_KEYS`） | 20 | 20 | 一致 |
| XInput slots / button indices | 4 / 17 | 4 / 17 | 一致 |
| companion parity scenarios | 32 | 32 | 一致 |
| companion 機能表の行数 | 13 | 13 | 一致 |
| starter / companion sample のルール数 | 5 / 5 | 5 / 5 | 一致 |
| companion 出荷ソース / test projects | 9 / 2 | 9 / 2 | 一致 |

## 実測できなかった・コード上条件付きの項目

- Gamepad API、WebXR、XInput、SendInput の実ハードウェア/OS 結果は環境依存です。この地図はコード上の接続点と意味論を記載したもので、実機での入力応答を新たに証明するものではありません。
- companion の README には、XInput polling と SendInput path が実 Windows マシンで未検証である旨が明示されています。logic/parity はテスト済みでも、実機確認は別途 `companion/README.md` の check procedure が必要です。
- `b16`（Home/Guide）は standard mapping 上は存在しますが、XInput の `XInputGetState` では読めず companion では常に未押下です。
- Web UI はブラウザの制約上、他アプリへキーを送りません。`keys`/`macro` の画面内表示はシミュレーションであり、OS への実送信は companion 側だけです。
- `sample-profile.json` は改行を含まない1行 JSON のため `wc -l` では0行に見えますが、有効な JSON で、5ルールを持ちます。
