# 単体テスト（jest）が確かめていること

エンジンの単体テストが**何を守っているか**を、ファイルごとにまとめた表です。
「テストが通っているからマージしてよいか」を判断するとき、**テストが見ていない所**を知るために使います。

- 調べた日：2026-12-17（41 ファイル・319 件、すべて成功）
- 「足した PR」が「—」のものは、それ以前からあるテスト（11 ファイル・125 件）です

## 回し方

```bash
npm test                                  # 全部回す（約 10 秒）
npx jest --json --outputFile=out.json     # ファイルごとの件数と名前（assertionResults）
npx jest --listTests                      # 対象のファイル
```

- jest が見るのは `*.test.ts` だけです（`jest.config.js`）。
- PR と `main` への push のたびに、GitHub Actions（`.github/workflows/test.yml`）が `npm test` を回します。
  PR に付くほかのチェック（GitGuardian・Vercel のプレビュー）は、テストを回していません。
- e2e（`tests/e2e/*.spec.js`、2 本）は Playwright 用で、`@playwright/test` が依存に無いため**どこでも回っていません**。

## ファイルごとの中身

| ファイル | 件数 | 足した PR | 確かめていること |
| --- | --- | --- | --- |
| `parser/checker.test.ts` | 40 | — | `.scene` の構文チェッカー：親子関係の誤り（`<item>` が `<choice>` の外など）はエラー、知らない属性は警告、グローバル属性（`if`・`get` など）は警告しない |
| `parser/compile.test.ts` | 4 | #263・#321 | `wtc`：`.scene` を `.js` に書き出す、`--watch` で変更を拾う、構文エラーなら前の `.js` を残す、`<trigger style="glow">` の値が変換で消えない |
| `src/commands/AddHandler.test.ts` | 1 | — | `<add>` を DOM 操作に渡す |
| `src/commands/Backlog.test.ts` | 7 | #268・#293 | ログ：表示した順に名前付きで残す、<span v-pre>`{{…}}`</span> は展開しタグは除く、**文を出し始める前に入る**、`log: false` は残さない、上限、`snapshot`・`restore`、`<br>` を改行にする |
| `src/commands/ChoiceHandler.test.ts` | 6 | #247・#275・#301 | `<item if>` が false の項目を出さない、元のシナリオを書き換えない、label の <span v-pre>`{{…}}`</span> は実行のたびに展開する、出せる項目が無いときは選択肢を飛ばす（止まらない） |
| `src/commands/DialogHandler.test.ts` | 4 | #287・#302 | `<action if>` が false のボタンを出さない、開き直すたびに選び直す、出さない action の id を渡す（テンプレートに書いたボタンを取り除くため） |
| `src/commands/JumpHandler.test.ts` | 10 | #251 | `<label>`・`<jump to>`：前後どちらにも飛べる、ループで分岐が積み重ならない、選択肢の中のラベルへは前向きだけ、無いラベルはわかるエラー、`index` 指定はこれまでどおり、検証で飛び先の無いラベルを警告 |
| `src/commands/LoadHandler.test.ts` | 6 | #248・#325 | ロードで履歴を置き換える（入れ子にならない、何度ロードしても増えない）、`sceneConfig.name` とファイル名が違うシーンも、セーブの `sceneFile` から読み直す（古いセーブは `sceneName`） |
| `src/commands/RemoveHandler.test.ts` | 1 | — | `<remove>` を DOM 操作に渡す |
| `src/commands/SaveHandler.test.ts` | 5 | #270・#321 | `<save>` で要約をセーブデータに入れる、`message="false"`（文字列）で完了の文を出さない |
| `src/commands/ShowHide.test.ts` | 13 | #321 | `<show>` が画像を持つキー（cutin・chara は `name`、無ければファイル名）、`<hide mode="cutin">`・`<hide mode="cg">` は `name` 無しで消せる、CG を 2 回続けて出しても元の画面に戻る、足りないときのエラー |
| `src/commands/SaveLoadImages.test.ts` | 10 | #321 | セーブ → ロードで立ち絵・カットインが戻る（`src`・重ね順・`mode`・効果の sepia／mono／blur／opacity を掛けた順で）、CG を出したままセーブしてもロード後に `<hide mode="cg">` で元の背景と立ち絵に戻る、古いセーブは背景だけ戻る |
| `src/commands/SaveLoadScenario.test.ts` | 2 | #250 | 選択肢の分岐の途中でセーブしても、同じ位置から続く |
| `src/commands/SoundHandler.test.ts` | 3 | #259 | `src` の無い BGM で落ちず、前の BGM を止めて無音にする |
| `src/commands/TextHandler.test.ts` | 3 | #289 | 話者名の <span v-pre>`{{…}}`</span> を展開する |
| `src/commands/TriggerHandler.test.ts` | 18 | — | `<trigger>`：必須属性の検査、発火で子要素を差し込む、`once`・`cooldown`、`<untrigger>`、`rect` のホットスポット、マウスオーバーの見た目、id の自動採番（続けて書いても重ならない） |
| `src/core/CommandRegistry.test.ts` | 16 | — | タグの登録・上書き・削除、`type` で呼び分け（無ければ `text`、大小文字を区別しない、知らないタグは例外）、組み込みタグが全部登録される、`<untrigger>`、`isTruthyAttr` |
| `src/core/autoWait.test.ts` | 5 | #298 | オートの待ち：1.5 秒で進む、途中でオートが切れたら進めずクリック待ちへ移る（オートが戻れば進む）、スキップですぐ進む、時間を指定した待ちはそのまま |
| `src/core/clickWait.test.ts` | 1 | #274 | クリック待ちの合図（`clickWait:start`・`clickWait:end`） |
| `src/core/commandHooks.test.ts` | 4 | #274 | `hookCommand`：before → 本体 → after の順、例外でも after を呼ぶ、外せる、`register` で上書きしてもフックは残る |
| `src/core/dialogActions.test.ts` | 5 | #271 | `<action>` の image・note・badge の組み立て（展開とエスケープ）、`disabled` の値の読み方 |
| `src/core/drawer.test.ts` | 16 | #261・#262・#297・#325 | 画像の重なり順（z-index）、フェードで対象の画像だけ透明度が変わる、拡大縮小を `translate`・`scale` に入れる（演出の `transform` を潰さない）、空の選択肢の欄がクリックを奪わない、話者名を文字として描く（HTML として解釈しない）、フェードの最初のフレームの時刻が始まりより前でも透明度を 0〜1 に収める（#324） |
| `src/core/padNav.test.ts` | 16 | #276・#294 | 押した向きでいちばん近いボタンを選ぶ（DOM 順ではなく位置で）、端での回り込み、十字キーとスティックの読み取り（小さな傾きは無視）、長押しのくり返し、パッドが抜けたとき・`stop()` のときに、押したままの Control を離す |
| `src/core/resourceCache.test.ts` | 1 | #285 | あったファイルは 2 回目から確認しない |
| `src/core/scenarioManager.test.ts` | 11 | — | `snapshot`・`restore`（ディープコピー、戻したあとも続けられる）、`setScenario` の複製、`next`・`hasNext` の端 |
| `src/core/sceneBinding.test.ts` | 10 | #252・#295 | タグで書き換えた変数と `<script>` の関数で同じ値が見える（`__wtkAssign`）、`const` は届かない、古いシーンはこれまでどおり、エンジンが入れる値（HTTP の応答など）もモジュールに届く |
| `src/core/screenEvents.test.ts` | 3 | #260 | `screen:beforeLoad`・`screen:loaded` の順番、ダイアログでは `isDialog: true` |
| `src/core/templateLoader.test.ts` | 3 | #296 | 画面テンプレートの取得：同じ URL は一度だけ、無ければ例外（失敗は覚えない）、予備のある画面では空の HTML を返す |
| `src/core/uiActions.test.ts` | 39 | #269・#277・#299・#80・#316・#325 | `data-wtk-action`：オート・スキップ（同時に入らない、札が付く、文は進まない）、隠す、ログの窓（`<dialog>` で開き、Esc や枠の外で閉じる、そのあいだオートを止める）、画面の入れ替え後も状態を写す、ボタンの上の Enter では文を進めない、マウスで押したあとはフォーカスをゲームへ戻す、id に結んだ挙動（関数・エンジンの操作の名前、中身を押しても動く、あとから結んでも効く、関数が落ちても続く、id が `data-wtk-action` に勝つ）、マウスで開いたログを閉じたらフォーカスをゲームへ戻す（キーボードで開いたときは戻さない）。セーブ・ロードの窓（`wtk-saveload wtk-save`・`wtk-load`、枠の数、空きは薄く・ロードでは `disabled`、`quick` を先頭に、押すと閉じてからセーブ・ロード、ロードの失敗は `console.warn`、閉じ方、キーが文を進めない、キーボードで開いたら最初の押せる枠にフォーカス、ログと同時に開かない）、タイトルへ、口の無い呼び出し元では何もしない、要約の選び方とエスケープ |
| `src/core/textPaging.test.ts` | 16 | #136 | 窓に入りきらない文のページ送り：次のページへ送る文字を先に見せない、いっぱいになったら待って窓を消し、続きを出す。行の頭で切る（禁則で前の文字ごと落ちたらその文字から）、色つきは次のページで作り直す、ルビは割らない、一気に出してもページの終わりで止まる、1 文字も入らない窓では送り続けない、絵文字を割らない、ページの頭に半角スペースを持ち越さない、`data-wtk-overflow="scroll"` で切れる。`Core.waitPage`：クリックの受け口を元に戻す、`clickWait:start` に `page` が付く、スキップ中は待たない |
| `src/core/bindUi.test.ts` | 4 | #80・#325 | `core.bindUi`・`unbindUi`：id と挙動の対応を覚える（`#` 付きでも同じ）、結び直すと置き換わる、id が空や知らない名前はその場でエラー、`save`・`load`・`title` も結べる |
| `src/core/saveLoadUi.test.ts` | 12 | #325 | engineConfig の `saveSlots`・`titleScene`（省略時 6・`title`）、窓からのセーブ（1 と "1" で同じ枠、タグの途中なら今の文・選択肢からやり直す位置、今の文はログから外す）、タイトルへ（`<route>` と同じ処理、タイトルにいるときは何もしない）、窓からのロード（`<load>` と同じ処理、セーブの無い枠では何もしない、失敗しても回し直す）、前のシーンのクリック待ち・ループを捨てる |
| `src/editor/domParserAdapter.test.ts` | 2 | — | エディタ用のパーサ（テキストとスクリプトの混在、自己終了タグ） |
| `src/utils/dialogContent.test.ts` | 5 | #253 | `<dialog>` のプロンプト（`<text>` で包んでも `[object Object]` にならない）、開き直すとボタンの文字を作り直す |
| `src/utils/eventBus.test.ts` | 14 | — | `on`・`emit`・`off`（登録順に呼ぶ、非同期を順に待つ、戻り値を配列で返す） |
| `src/utils/expandContent.test.ts` | 4 | #277 | 本文の <span v-pre>`{{…}}`</span> を**文字列 1 つにつき 1 回だけ**展開する、形は変えない、失敗した文字列は残す |
| `src/utils/saveSlots.test.ts` | 5 | #270 | セーブ枠の一覧（新しい順、壊れたデータは外す）、要約（`summary` 属性 → `saveSummary()` → null の順） |
| `src/utils/attr.test.ts` | 2 | #321 | 属性の `"false"`（文字列）と `false` を偽とみなす |
| `src/utils/sceneConfig.test.ts` | 4 | #300 | シーンを切り替えたときの `sceneConfig`：`bgm` を省いたら前の曲を引き継がない、ほかの項目は引き継ぐ |
| `src/utils/sceneVariables.test.ts` | 9 | #249・#295 | シーン変数の保存（JSON にできる値だけ、循環参照は除く）と復元（参照を保ったまま中身を入れ替える、関数は上書きしない）、セーブ→変更→ロードの往復、古いセーブ、ロードで戻した `const` が元に戻らない、`<save>` の前にモジュールの変数を取り込む |
| `src/utils/validateScenario.test.ts` | 14 | — | シナリオの検証：空・知らない `type`・`item` の無い `choice` はエラー、範囲外の `jump` は警告、HTML のエスケープ、ログへの出し方 |
| `tests/logger.test.ts` | 6 | — | ログ出力（スタックトレース付き、レベルの既定値） |

## テストが見ていない所

- **テストの無い変更**：#272（`setConfig` の設定をタイトルと解像度に使う）、#273（画面の入れ替えで消す `<style>` をエンジンのものだけにする）。
- **padNav はほぼ計算だけ**：向きの選び方・長押しなどの関数と、パッドが抜けたときにキーを離すところ（DOM の代わりを置いたテスト）は見ていますが、`installPadNav` を本物の DOM に付けて実際にボタンが押されるところは見ていません。
- **テストの無いタグ**（`src/commands`）：`<call>`（HTTP）、`<hide>`、`<if>`、`<moveto>`、`<newpage>`、`<route>`、`<say>`、`<show>`、`<wait>`。
  `<say>` は `<text>` を通るので、TextHandler のテストが一部を見ています。
- **画面に出るもの**：文字送り・フェード・立ち絵の位置などの見た目は、どのテストも見ていません
  （`testEnvironment: 'node'`。DOM が要るテストは、自前の簡易スタブで済ませています）。
- **e2e は回っていません**（上の「回し方」）。
