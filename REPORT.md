# REPORT: hands-loadstore-caps

## 結論

仮説は部分的に成立した。`main 299a58f` 時点で、padPresets の件数・キー長・preset id 長、localStorage 全文長、activeId の dangling/過長に対する上限または警告は既に入っていた。一方、実測では次の残存ギャップがあった。

1. `padPresets` 本体が欠落している場合は無警告で空 object として受理され、object でない場合は無警告で空 object へ修理保存された。
2. `padPresets` の値が数値・空文字など non-empty string でない場合、entry は落とされて修理保存されるが警告が出なかった。
3. 実行時の保存側 `rememberPadPreset` は 129 文字以上の device id を保存できたが、次回 `loadStore` は同じキーを上限超過として落とすため、保存側と読込側が不一致だった。

activeId については、不正な参照・型違い・過長は既に警告付き fallback か、意図的な legacy id 修理として処理されており、今回の実装変更は不要と判断した。

## 保存側の生成しうる形と読込側の受理範囲

ここでの「保存側」は、通常の UI 操作から `saveStore` に到る経路を指す。padPresets は `rememberPadPreset`、activeId は profile 選択・新規・複製・import/share link 経路で更新される。

| データ形 | 保存側で生成しうるか | 修正前の loadStore | 修正後 / 判定 |
|---|---|---|---|
| `padPresets` キー自体がない (`undefined`) | 現行UIでは生成しない。初回コミット時点でも `saveStore` は常に `padPresets` を書いていた | 空 object として受理、警告・修理なし | object でない場合と同じ警告を出して修理保存するよう修正 |
| 128件以下、キー/preset id ともに非空文字列128文字以下 | 生成しうる | 受理、警告・修理なし | 変更なし。回帰テスト済み |
| 129件以上 | 件数上限があるため生成しない | 超過分を index 範囲付き警告で落とし、修理保存 | 既存挙動を維持 |
| 本体が文字列・配列・数値・真偽値・null | 生成しない | 空 object へ無警告で修理保存 | 警告 `padPresets: must be an object...` を出して修理保存するよう修正 |
| 値が非文字列・空文字列 | 生成しない | 無警告で entry を落として修理保存 | entry index 付き警告を出して落とすよう修正 |
| 値が129文字以上の文字列 | 現行 preset では生成しない | measured length 付き警告で落とす | 既存挙動を維持 |
| 値が未知の preset id（例: `future-preset`）で128文字以下 | 現行UIでは生成しないが、将来版との前方互換入力になりうる | 受理 | 変更なし。未知 id を現在版の既知 id に限定すると前方互換を壊す |
| device id キーが129文字以上 | 修正前は browser 由来の長い Gamepad id で生成しえた | measured length 付き警告で落とす | 保存側でも measured length 付きで保存拒否し、読込側と一致させた |
| device id キーが空文字列 | Gamepad id が空の環境では生成しうる | 受理 | 変更なし。型・長さの上限内で保存側と一致 |
| activeId が存在する profile id を指す非空文字列128文字以下 | 生成しうる | 受理、警告なし | 変更なし |
| activeId が dangling、欠落、null、数値、object などで一致しない | 生成しない / 壊れたデータ | 先頭 profile へ fallback し、警告を出す。load failure ではない | 既存挙動を維持 |
| activeId が129文字以上で一致しない | 生成しない | measured length 付き警告で先頭 profile へ fallback | 既存挙動を維持 |
| activeId が、壊れた raw profile id（数値・空文字・129文字以上など）と厳密に一致 | 正常系では生成しない。legacy/破損データのみ | raw id を再採番しつつ、その profile の選択を新 id で維持。警告は出さず修理保存 | 変更なし。壊れた型を最終状態として受理しているのではなく、選択を壊さずに id と参照を一致させる既存の意図的な修理 |
| localStorage 全文が1,000,000文字超 | 保存側も同じ上限で拒否 | parse 前に load failure、fallback state で上書きしない | 既存挙動を維持 |

## 是正内容と根拠

- `index.html`
  - `normalizePadPresets` が欠落または object でない本体を空 object へ直す時に、理由付き警告を返すようにした。
  - non-empty string でない preset id entry を落とす時に、値そのものではなく index 付きの bounded な警告を返すようにした。
  - `rememberPadPreset` で 128 文字を超える device id を保存しないようにし、読込側と同じ measured length/cap 形式で理由を返すようにした。
- `tests/run-tests.js`
  - 上記3点の回帰テストを追加し、valid entries が無警告であることも固定した。
- `FEATURE-MAP.md`
  - 実挙動と core test 件数を同期した。

根拠: 既存の上限の作法は「落とす/拒否する場合は、値本体をコピーせず、測定した長さ・件数・index と上限を示し、修理できるものは警告付きで修理保存する」だった。今回の修正はその作法に揃えたもので、ストア形式や他実装との parity は変更していない。

## 検証

実施済み:

- baseline（修正前）: `node tests/run-tests.js` → **438 passed / 0 failed**
- 対象検証（`/tmp/target-loadstore-caps.js`、padPresets/activeId の35 assertion）: **35 passed / 0 failed**
- 全走（Web core suite）: `node tests/run-tests.js` → **454 passed / 0 failed**
- CI の single-file チェック相当:
  - `grep -Eo 'src="http|href="http|url\(http|@import' index.html` → 該当なし
  - `grep -q "connect-src 'none'" index.html` → 合格
- `git diff --check` → 合格

修正前の実測では、null/配列の `padPresets` は `repairWrites:1` かつ `warnings:[]`、不正値を含む entries も `warnings:[]`、129文字 device id は `rememberPadPreset` が空文字列（成功）を返して保存された。missing key についても修正前コードは `changed:false` で警告なく空 object として受理していた。修正後の同じ probe では、それぞれ警告付きになり、129文字 device id は保存拒否された。

## 未検証

- Electron UI test (`tests/ui-main.js`) は未実行。`node_modules/electron` がなく、今回の変更は抽出した persistence logic で検証した。
- companion tests は未実行。`dotnet` がこの環境に無く、companion 側ファイルも変更していない。
- 実機 Gamepad / WebXR ハードウェアでは検証していない。

## ループへの還元

- ストア上限レーンでは、load 側の上限だけでなく、同じレーンで write-side boundary（今回は `rememberPadPreset`）が同じ上限を守るかを確認するとよい。今回の不一致は load 側だけ先に上限が入ったことで生じていた。
- 「上限があるか」だけでなく、「修復時に警告が出るか」を保存形マトリクスで点検すると、今回の object 形状/entry 型のような silent repair を拾いやすい。
- github-rsi の next_focus は既に main へ取り込まれた上限を指している場合があるため、種を作る時に直近 merge（今回は 1c93485 / a340237）の既存テスト名まで照合すると重複を減らせる。

## 選ばなかった案と理由

- **変更なしで閉じる**: 却下。全体サイズ上限だけでは、1,000,000文字以内の malformed `padPresets` が無警告で修理保存されることを実測で確認した。
- **activeId の型違いを一律エラー化する**: 却下。一致しない型違いは既に警告付き fallback であり、壊れた raw profile id と一致する場合は選択を保ったまま id を修理する意図的な既存挙動だった。一律エラー化はユーザー選択を失わせ、既存の修理設計を壊す。
- **未知の preset id を現在の `DEVICE_PRESETS` に限定する**: 却下。`future-preset` を保持する既存テストがあり、将来版の保存データを読む前方互換を狭める。型と長さの上限は守られている。
- **ストア形式の version を上げる / 形式を変える**: 却下。レーン指示で禁止されており、今回の問題は形式変更なしで警告と write-side 上限の整合で解消できた。
- **サロゲートペアをまたぐ切り詰め挙動の変更**: 対象外。parity を変えるため、指示どおり触れていない。
