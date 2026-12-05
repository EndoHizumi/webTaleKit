# WebTaleKit ネイティブ（フレームバッファ）ランタイム

ブラウザを使わずに、Linux のフレームバッファ（`/dev/fb0`）へ直接描画して WebTaleKit のシナリオを動かすためのランタイムです。X も不要なので、VAIO Type-P（Atom Z550, メモリ 2GB）のような小さな機械でも動きます。

- エンジン本体（`Core`、`ScenarioManager`、各コマンド）は、ブラウザ版と同じコードをそのまま使います
- JavaScript は [QuickJS](https://github.com/quickjs-ng/quickjs)（quickjs-ng）で動かします
- 描画（画像の重ね合わせ・メッセージウィンドウ・選択肢・フェード）は C で書いた小さなモジュール（`wtk:fb`）が担当します
- `<chat>` タグで、ローカルの言語モデル（brain-ai）とシナリオの中で自由に会話できます

![sample](./sample/screenshot.png)

## しくみ

```
wtk-fb（C）
 ├─ QuickJS + quickjs-libc（タイマー・ファイル・キーボード・子プロセス）
 ├─ wtk:fb モジュール（レイヤー合成・文字・ウィンドウ・選択肢 → /dev/fb0）
 └─ wtk-native.js（esbuild でまとめた JS）
      ├─ src/core/index.js などエンジン本体（ブラウザ版と共通）
      └─ native/js/ … Platform の実装（Drawer の代わり、UI イベント、保存、キー入力、<chat>）
```

エンジンがブラウザに頼っていた部分は `src/core/platform.ts` の `Platform` にまとめてあり、`new Core({ platform })` で差し替えます。ブラウザでは従来どおり `browserPlatform` が使われるので、ブラウザ版の動作は変わりません。

## ビルド

```sh
npm install                 # リポジトリのトップで（esbuild を使います）
native/build.sh             # この PC 用（試す用）
native/build.sh i686        # 古い 32bit の Atom 機（Type-P）用の静的バイナリ
```

QuickJS は `native/fb/quickjs/` に固定コミットで取得されます（`QUICKJS_DIR` で既存のチェックアウトも指定可）。

## 実行

テキストコンソール（Ctrl+Alt+F1 など）で実行します。X の上では見えません。`/dev/fb0` を開くには video グループ（または root）が必要です。

```sh
native/fb/wtk-fb-i686 native/dist/wtk-native.js native/sample \
  --chat "/path/to/brainai-i686-v8 -d /path/to/brainai-50m"
```

| オプション | 意味 |
|---|---|
| `GAME_DIR` | ゲームのフォルダ（`engineConfig.json`、`src/js/*.js`、`src/resource/`） |
| `--scene NAME` | 最初のシーン（既定 `title`） |
| `--font FILE` | 日本語フォント（無ければ VLゴシック・IPA・Noto CJK などを探す） |
| `--fb DEV` | フレームバッファ（既定 `/dev/fb0`。`none` で画面なし） |
| `--chat "BIN ARGS"` | `<chat>` で使うモデル（`brainai --json` を話すプログラム） |
| `--script FILE --shots DIR` | テスト用：キーボードの代わりに手順を流し、画面を PPM で保存 |
| `--size WxH` | `--fb none` のときの画面の大きさ |

### 操作

| キー | 動作 |
|---|---|
| Enter / Space | 次へ（文字送り中は全文表示） |
| ↑↓ / 数字 / Enter | 選択肢 |
| a / s | オート / スキップの切り替え |
| Ctrl+P | 画面を保存（`--shots` か ゲームフォルダに `screen-NN.ppm`） |
| Esc / Ctrl+C | 終了 |
| `<chat>` 中 | ローマ字で入力→ひらがな、Tab で質問例、Enter で送信、Esc か終了語で抜ける |

## `<chat>` タグ

```html
<chat name="brain-ai" target="robot"
      normal="./src/resource/chara/robot.png" think="./src/resource/chara/robot_think.png"
      happy="./src/resource/chara/robot_happy.png" sorry="./src/resource/chara/robot_sorry.png"
      greet="なんでも聞いてね。" exit="またね"
      examples="東京タワーってどこにあるの？|12×34は？" />
```

- `target` の画像（`<show name="robot">` で出したもの）を、モデルの状態に合わせて差し替えます
  - 辞書を引いている間は `think`、計算・メモのあとは `happy`、見つからない・わからないときは `sorry`
- 調べている語（「〇〇をしらべています…」）をウィンドウ右上に出します。小さな機械では検索結果を読むのに時間がかかるので、その間の演出になります
- モデルの返事は生成された順に流れるので、そのまま文字送りに見えます

モデル側は 1 行 1 つの JSON を話します（brain-ai の `--json`）：`{"t":"ready"}`、`{"t":"tool","name":"search","arg":"…","result":"…"}`、`{"t":"text","s":"…"}`、`{"t":"end"}`。

## いまの対応範囲

対応：`text` `say` `show`（bg / chara / cg、x・y・pos・width・height・look・z-index・fade）`hide` `moveto` `newpage` `choice` `jump` `route` `if` `call` `wait` `save` `load` `dialog`（選択肢として表示）と、文字の `<br>` `<wait>`。

まだ：音（呼んでも無音で成功）、画像フィルタ（セピア・モノクロ・ぼかし）、HTML テンプレートの UI（`screen:load` は無視し、組み込みのウィンドウを使う）、`add` / `trigger`（DOM 前提）、装飾テキスト（色・ルビは素の文字で出す）、Pixi・Live2D・VRM・動画、HTTP 属性（`get` / `post`）。

## 設計メモ

- **描画は「保持モード」**：Core は今までどおり `displayedImages` を持ち、`NativeDrawer.show()` がそれをレイヤーの一覧にして C 側へ渡します。C 側は背景＋画像の合成結果を保持し、文字の更新ではメッセージウィンドウの部分だけを描き直します（Atom でも 1 文字ごとの更新が軽い）
- **座標は論理解像度**（`engineConfig.resolution`）。画面の大きさに合わせて拡大縮小し、縦横比が違えば黒帯を付けます
- **動的 import はブラウザ側に残す**：`importScene` / `loadResourceConfig` の既定（webpack のマジックコメント付き）は `core/index.js` に置いたままにして、バンドラの扱いを変えていません
- **`gameContainer`**：ネイティブでは DOM 要素ではなく画面を表す小さなオブジェクトです（Core が存在を確かめるため）。DOM を直接触る機能（`add` / `trigger`）は動きません
