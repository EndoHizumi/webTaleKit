# UIの作成

webTaleKitでは、HTML・CSS・JavaScriptを使って自由にUIを作成できます。

## UIファイルの構成

各シーンのUIは、3つのファイルで構成されます：

```
src/screen/
├── default.html    # UIの構造（HTML）
├── default.css     # UIのスタイル（CSS）
└── default.js      # UIの動作（JavaScript）
```

## デフォルトUIの構造

### HTML (default.html)

```html
<!DOCTYPE html>
<html lang="ja">
<head>
  <meta charset="UTF-8">
  <link rel="stylesheet" href="default.css">
</head>
<body>
  <!-- ゲームコンテナ -->
  <div id="game-container">
    <!-- キャンバスレイヤー（背景・キャラクター） -->
    <canvas id="game-canvas"></canvas>

    <!-- メッセージウィンドウ -->
    <div id="message-window">
      <div id="character-name"></div>
      <div id="message-text"></div>
      <div id="next-indicator">▼</div>
    </div>

    <!-- 選択肢コンテナ -->
    <div id="choice-container"></div>

    <!-- UIコントロール -->
    <div id="ui-controls">
      <button id="menu-button">Menu</button>
      <button id="skip-button">Skip</button>
      <button id="auto-button">Auto</button>
    </div>
  </div>

  <script src="default.js"></script>
</body>
</html>
```

### CSS (default.css)

```css
/* ゲームコンテナ */
#game-container {
  position: relative;
  width: 1280px;
  height: 720px;
  margin: 0 auto;
  overflow: hidden;
  background-color: #000;
}

/* キャンバス */
#game-canvas {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 100%;
  z-index: 1;
}

/* メッセージウィンドウ */
#message-window {
  position: absolute;
  bottom: 20px;
  left: 50%;
  transform: translateX(-50%);
  width: 90%;
  max-width: 1100px;
  background: rgba(0, 0, 0, 0.8);
  border: 2px solid #333;
  border-radius: 10px;
  padding: 20px;
  z-index: 10;
}

/* キャラクター名 */
#character-name {
  font-size: 20px;
  font-weight: bold;
  color: #ffcc00;
  margin-bottom: 10px;
  text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.8);
}

/* メッセージテキスト */
#message-text {
  font-size: 18px;
  line-height: 1.8;
  color: #ffffff;
  min-height: 80px;
}

/* 次へ進むインジケーター */
#next-indicator {
  position: absolute;
  bottom: 10px;
  right: 20px;
  font-size: 24px;
  color: #ffcc00;
  animation: blink 1s infinite;
}

@keyframes blink {
  0%, 50% { opacity: 1; }
  51%, 100% { opacity: 0; }
}

/* 選択肢コンテナ */
#choice-container {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 80%;
  max-width: 600px;
  z-index: 20;
  display: none;
}

.choice-item {
  background: linear-gradient(to bottom, #4a4a4a, #2a2a2a);
  border: 2px solid #666;
  border-radius: 8px;
  padding: 15px 20px;
  margin: 10px 0;
  font-size: 18px;
  color: #fff;
  cursor: pointer;
  transition: all 0.3s;
  text-align: center;
}

.choice-item:hover {
  background: linear-gradient(to bottom, #5a5a5a, #3a3a3a);
  border-color: #ffcc00;
  transform: scale(1.05);
}

.choice-item:active {
  background: linear-gradient(to bottom, #3a3a3a, #1a1a1a);
}

/* UIコントロール */
#ui-controls {
  position: absolute;
  top: 20px;
  right: 20px;
  z-index: 15;
}

#ui-controls button {
  background: rgba(0, 0, 0, 0.6);
  border: 1px solid #666;
  color: #fff;
  padding: 10px 15px;
  margin-left: 10px;
  border-radius: 5px;
  cursor: pointer;
  font-size: 14px;
  transition: all 0.3s;
}

#ui-controls button:hover {
  background: rgba(50, 50, 50, 0.8);
  border-color: #ffcc00;
}
```

### JavaScript (default.js)

```javascript
// UIの初期化
document.addEventListener('DOMContentLoaded', () => {
  const messageWindow = document.getElementById('message-window');
  const characterName = document.getElementById('character-name');
  const messageText = document.getElementById('message-text');
  const nextIndicator = document.getElementById('next-indicator');
  const choiceContainer = document.getElementById('choice-container');

  // メッセージ表示関数
  window.showMessage = (name, text) => {
    if (name) {
      characterName.textContent = name;
      characterName.style.display = 'block';
    } else {
      characterName.style.display = 'none';
    }
    messageText.textContent = text;
    nextIndicator.style.display = 'block';
  };

  // 選択肢表示関数
  window.showChoices = (choices) => {
    choiceContainer.innerHTML = '';
    choiceContainer.style.display = 'block';
    messageWindow.style.display = 'none';

    choices.forEach((choice, index) => {
      const button = document.createElement('div');
      button.className = 'choice-item';
      button.textContent = choice.label;
      button.addEventListener('click', () => {
        choice.onSelect();
        choiceContainer.style.display = 'none';
        messageWindow.style.display = 'block';
      });
      choiceContainer.appendChild(button);
    });
  };

  // メニューボタン
  document.getElementById('menu-button').addEventListener('click', () => {
    // メニュー表示処理
    console.log('Menu clicked');
  });

  // スキップボタン
  document.getElementById('skip-button').addEventListener('click', () => {
    // スキップ処理
    console.log('Skip clicked');
  });

  // オートボタン
  document.getElementById('auto-button').addEventListener('click', () => {
    // オート再生処理
    console.log('Auto clicked');
  });
});
```

## カスタムUIの作成

### 1. 新しいUIファイルを作成

カスタムUIを作成する場合は、新しいファイルセットを作成します：

```
src/screen/
├── custom.html
├── custom.css
└── custom.js
```

### 2. シーンで使用するUIを指定

```html
<script>
const sceneConfig = {
  template: 'custom',  // customテンプレートを使用
  background: 'room.jpg'
}
</script>
```

## 実用的なUIの例

### ビジュアルノベル風UI

```html
<!-- visual-novel.html -->
<div id="game-container">
  <canvas id="game-canvas"></canvas>

  <div id="vn-message-box">
    <div class="name-plate">
      <span id="vn-character-name"></span>
    </div>
    <div id="vn-message-text"></div>
  </div>

  <div id="vn-choices"></div>
</div>
```

```css
/* visual-novel.css */
#vn-message-box {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.9), rgba(0, 0, 0, 0.7));
  padding: 30px;
  min-height: 150px;
}

.name-plate {
  position: absolute;
  top: -30px;
  left: 30px;
  background: #2c3e50;
  color: #ecf0f1;
  padding: 8px 20px;
  border-radius: 8px 8px 0 0;
  font-weight: bold;
}
```

### ADV風UI

```html
<!-- adv.html -->
<div id="game-container">
  <canvas id="game-canvas"></canvas>

  <div id="adv-text-box">
    <div id="adv-text"></div>
    <div class="history-button">履歴</div>
  </div>
</div>
```

```css
/* adv.css */
#adv-text-box {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 90%;
  background: rgba(255, 255, 255, 0.95);
  border: 3px solid #333;
  padding: 40px;
  font-size: 20px;
  line-height: 2;
  color: #333;
}
```

## エンジンAPIとの連携

### メッセージの表示

```javascript
// エンジンからメッセージを受け取る
engine.on('message', (data) => {
  showMessage(data.name, data.text);
});
```

### 選択肢の処理

```javascript
// エンジンから選択肢を受け取る
engine.on('choice', (data) => {
  showChoices(data.items);
});
```

### カスタムイベント

```javascript
// 独自のUIイベントを定義
document.getElementById('save-button').addEventListener('click', () => {
  engine.save(1); // スロット1にセーブ
});

document.getElementById('load-button').addEventListener('click', () => {
  engine.load(1); // スロット1からロード
});
```

### シーン遷移で画面が入れ直されるとき

`<route>` でシーンが変わるたびに、エンジンは画面テンプレートを読み直し、`#gameContainer` の中身を置き換えます。`registerCommand` などで `#gameContainer` に足した要素（3D の描画面など）も外れるので、前後に出る合図で付け直してください。

| イベント | 出るとき |
| --- | --- |
| `screen:beforeLoad` | 画面を入れ直す直前 |
| `screen:loaded` | 新しい画面の要素と背景がそろった後 |

どちらも `{ template, sceneName, isDialog }` を受け取ります。`isDialog` が `true` のとき（ダイアログの読み込み）は、`#gameContainer` の中身は置き換わりません。

```javascript
game.eventBus.on('screen:loaded', ({ isDialog }) => {
  if (isDialog) return
  // 描画面は作り直さず、新しい画面に差し直す
  if (!layer.isConnected) game.gameContainer.insertBefore(layer, document.getElementById('messageWindow'))
})
```

### メニューのボタン（オート・スキップ・隠す・ログ・セーブ・ロード・タイトルへ）

画面テンプレートの要素に `data-wtk-action` を付けると、エンジンがその操作につなぎます。押しても文は進みません。

```html
<div class="game-menu" data-wtk-hide>
  <button data-wtk-action="log">ログ</button>
  <button data-wtk-action="auto">オート</button>
  <button data-wtk-action="skip">スキップ</button>
  <button data-wtk-action="hide">隠す</button>
  <button data-wtk-action="save">セーブ</button>
  <button data-wtk-action="load">ロード</button>
  <button data-wtk-action="title">タイトルへ</button>
</div>
```

| 値 | 動き |
| --- | --- |
| `auto` | オート（自動で進む）を切り替える |
| `skip` | スキップ（早送り）を切り替える |
| `hide` | `#messageWindow`・`#interactiveView`・`data-wtk-hide` を付けた要素を隠し、次のクリックで戻す（そのクリックでは文を進めない） |
| `log` | 読み返しの窓（`core.getBacklog()` の内容）を開く |
| `save` | セーブの窓を開く（0.3.5〜） |
| `load` | ロードの窓を開く（0.3.5〜） |
| `title` | 確認なしでタイトルのシーン（`engineConfig.json` の `titleScene`。省略すると `title`）へ戻る。いまタイトルにいるときは何もしない（0.3.5〜） |

- オート・スキップが入っているあいだ、そのボタンには `is-active` クラスと `aria-pressed="true"` が付きます（キー操作で切り替えたときも）。オートとスキップは同時には入りません。
- ログの窓は `<dialog class="wtk-backlog">`（`showModal` で開き、Esc や窓の外のクリックでも閉じる。背景は `::backdrop`）・`.wtk-backlog-panel`・`.wtk-backlog-title`・`.wtk-backlog-list`・`.wtk-backlog-item`・`.wtk-backlog-name`・`.wtk-backlog-text`・`.wtk-backlog-close` でできています。最低限の見た目はエンジンが付けますが、テンプレートの CSS で上書きできます。ログや「隠す」のあいだはオートが止まり、閉じると戻ります。

```css
.game-menu button.is-active { background: gold; color: #222; }
.wtk-backlog-panel { background: rgba(10, 14, 40, 0.95); border: 2px solid #fff; }
```

#### セーブ・ロードの窓

`save`・`load` のボタンを押すと、エンジンが用意したセーブ・ロードの窓が開きます。

- セーブの窓では、枠を押すとそこへセーブして窓が閉じます。セーブがある枠も、確認なしで上書きします。
- ロードの窓では、セーブがある枠を押すと、窓を閉じてからロードします。空いている枠は押せません（`disabled`）。`quick` の枠にセーブがあれば（`<save slot="quick">` や `api.save.save({ slot: 'quick' })`）、先頭に「クイック」の枠が出ます。
- Esc・窓の外・閉じるボタンのどれでも、何もせずに閉じます。開いているあいだはオート・スキップが止まり、閉じると戻ります。
- 枠の数は `engineConfig.json` の `saveSlots`（省略すると 6）です。枠 *n* は `<save slot="n">`・`api.save.save({ slot: n })` と同じ場所（store の `save_n`）なので、`api.save.hasSave(1)` などでも見えます。
- 窓からのセーブは、`<save slot="n" message="false">` と同じです（「セーブしました」の文は出しません）。文のクリック待ちや選択肢を選んでいるところでセーブすると、ロードしたときはその文・選択肢から始まります。
- 窓からのロードとタイトルへは、今の文や選択肢の続きを捨てて、ロードしたところ（タイトルのシーン）からシナリオを進め直します。選択肢を選んでいるところからでもロードできます。

窓の中身は、次のクラス名の付いた HTML です。

```html
<dialog class="wtk-saveload wtk-save">  <!-- ロードの窓では wtk-load -->
  <div class="wtk-saveload-panel">
    <div class="wtk-saveload-title">セーブ</div>
    <div class="wtk-saveload-list">
      <!-- ロードの窓で quick にセーブがあるときだけ、先頭にこの枠が出る -->
      <button type="button" class="wtk-slot is-quick" data-slot="quick">…</button>
      <button type="button" class="wtk-slot" data-slot="1">
        <span class="wtk-slot-no">No.1</span>
        <span class="wtk-slot-date">2026/12/19 14:30</span>
        <span class="wtk-slot-summary">3日目　所持金¥120</span>
      </button>
      <button type="button" class="wtk-slot is-empty" data-slot="2">
        <span class="wtk-slot-no">No.2</span>
        <span class="wtk-slot-empty">空き</span>
      </button>
      <!-- 枠の数だけ続く -->
    </div>
    <button type="button" class="wtk-saveload-close">閉じる</button>
  </div>
</dialog>
```

- `.wtk-slot-date` は、セーブした日時（その端末の時刻）です。
- `.wtk-slot-summary` は、セーブの要約（`<save summary="…">` か、シーンの `saveSummary()` の戻り値。文字列か数のとき）です。無ければ `<save name="…">` で付けた名前、それも無ければセーブしたシーンの名前を出します。
- 最低限の見た目（中央に 80% の大きさの窓、枠は 2 列、空いている枠は薄く）はエンジンが付けますが、`:where()` で付けているので、テンプレートの CSS がいつも勝ちます。セーブとロードで見た目を変えたいときは、`.wtk-save`・`.wtk-load` を使います。

```css
.wtk-saveload-panel { background: rgba(32, 32, 32, 0.9); border: 4px solid #b0771f; }
.wtk-save .wtk-saveload-title { color: #ffb347; }
.wtk-load .wtk-saveload-title { color: #8fd18f; }
.wtk-slot.is-empty { border-style: dashed; }
```

### 要素の id に挙動を結ぶ（bindUi）

セーブやタイトルへ戻るボタンのように、エンジンが用意していない操作は、要素の id に関数を結びます。

```html
<button id="saveButton">セーブ</button>
<button id="titleButton">タイトルへ</button>
<button id="autoButton">オート</button>
```

```javascript
const game = new Core()
game.bindUi('saveButton', () => game.save(1))
game.bindUi('titleButton', ({ element, event }) => backToTitle())
game.bindUi('autoButton', 'auto') // エンジンの操作（auto・skip・hide・log・save・load・title）も結べる
game.start()
```

- 結んだ要素を押しても、文は進みません（`data-wtk-action` と同じ）。ボタンの中の要素を押しても、ボタンに結んだ挙動が動きます。
- 対応は id で覚えます。`start()` の前に結んでよく、シーン遷移で画面テンプレートが入れ替わっても結び直しは要りません。あとから作った要素にも効きます。
- 関数には `{ element, event }` が渡ります。関数の中でエラーが起きたら、コンソールに出して続けます。
- 同じ id にもう一度結ぶと、あとの挙動に置き換わります。外すときは `game.unbindUi('saveButton')`。
- 同じ要素に `data-wtk-action` も付いているときは、id に結んだほうが優先です。
- `auto`・`skip` を結んだ要素にも、`is-active` クラスと `aria-pressed` が付きます。
- ゲームパッドの X・Y・LB は `data-wtk-action` のボタンを探して押します。パッドからも押したいオート・隠す・ログのボタンには、`data-wtk-action` を使ってください。
- `customUI: true`（標準の UI を使わない）のときは効きません。

### ゲームパッドと十字キー（padNav）

`installPadNav` を呼ぶと、ゲームパッドと矢印キーで遊べるようになります。

```javascript
import { installPadNav } from 'webtalekit/src/core/padNav'

installPadNav({
  container: game.gameContainer,
  layers: ['#myConfirm'], // エンジンの窓より手前に調べる、ゲーム独自の窓（省略可）
  start: '#menu [data-sys="title"]', // Start で押すボタン（省略可）
})
```

| パッド | 動き |
| --- | --- |
| A | 決定・文を進める（Enter） |
| B | 閉じる（Escape。`<dialog>` は閉じ、ほかの窓は `[data-close]`・`[data-no]` のボタンを押す） |
| 十字キー・左スティック | 窓の中のボタンを選ぶ（矢印キー） |
| X / Y / LB | `data-wtk-action` の `auto`・`hide`・`log` のボタンを押す |
| RB | 押しているあいだスキップ |
| Start | `start` で指定したボタンを押す |

- ボタンの番号は、ブラウザの標準配置（`Gamepad.mapping === "standard"`）のものです。
- 矢印キーで選ぶのは、いちばん手前に開いている窓の中のボタンです。窓は `layers`、`.wtk-backlog`、`dialog[open]`（セーブ・ロードの窓もこれ）、`#interactiveView`（選択肢）の順に探します。押した向きにある、いちばん近いボタンへ移ります。
- 選んでいるボタンには `wtk-pad-focus` の class が付きます（マウスやタッチを使うと外れます）。
- ゲームパッドの機能は、安全な接続（HTTPS か localhost）でしか使えません。

### 組み込みタグの前後に処理を足す（hookCommand）

`registerCommand` で組み込みのタグを上書きしなくても、`hookCommand` でタグの前後に処理を足せます。元の処理はエンジンのものがそのまま動きます。

```javascript
// コルネイユの台詞のあいだだけ口パクさせる
const off = game.hookCommand('say', {
  before(cmd) {
    if (cmd.name === 'コルネイユ') lipSync.start(cmd.content)
  },
  after() {
    lipSync.stop()
  },
})
// off() で外せる
```

- `before`・`after` は `(command, context)` を受け取ります。Promise を返すと、終わるまで待ちます。
- `after` は、タグの処理が例外で止まっても呼ばれます。
- 同じタグに複数足すと、`before` は足した順、`after` はその逆の順に呼ばれます。
- `if` 属性で飛ばされたタグでは、どちらも呼ばれません。
- `<say>` は中で `<text>` の処理を通るので、`text` に足したフックは台詞のときも呼ばれます。

### クリック待ちに入ったことを知る

文を出し終えてクリックを待っているあいだ、`game.isClickWaiting` が `true` になります。待ちに入るときに `clickWait:start`、抜けるときに `clickWait:end` が出ます。

```javascript
game.eventBus.on('clickWait:start', () => indicator.classList.add('ready'))
game.eventBus.on('clickWait:end', () => indicator.classList.remove('ready'))
```

長い文が窓に入りきらず、途中でページ送りを待っているときは、`clickWait:start` に `{ page: true }` が付きます（`game.isPageWaiting` も `true`）。文の終わりの待ちと印を変えたいときに使えます。

```javascript
game.eventBus.on('clickWait:start', ({ page }) => indicator.classList.toggle('more', page))
```

### 背景の canvas

背景とキャラクターを描く canvas には `backgroundCanvas` の class が付いています（フェード用は `fadeCanvas`）。

```javascript
const bg = game.gameContainer.querySelector(':scope > canvas.backgroundCanvas')
```

## レスポンシブ対応

### 自動スケーリング

エンジンは `#gameContainer` を、ウィンドウに合わせて自動で拡大縮小・中央寄せします。使うのは CSS の個別プロパティ `scale` と `translate` で、`transform` は使いません。`#gameContainer` やその中の要素の `transform` は、揺れや回転などの演出に自由に使えます（演出の `transform` は論理解像度の px のまま効きます）。今の倍率は CSS 変数 `--wtk-scale` で読めます。

```css
#game-container {
  width: 1280px;
  height: 720px;
  transform-origin: top left;
}

@media (max-width: 1280px) {
  #game-container {
    transform: scale(0.8);
  }
}

@media (max-width: 1024px) {
  #game-container {
    transform: scale(0.6);
  }
}
```

### モバイル対応

```css
@media (max-width: 768px) {
  #message-window {
    width: 95%;
    padding: 15px;
  }

  #message-text {
    font-size: 16px;
  }

  #ui-controls {
    bottom: 180px;
    right: 10px;
  }

  #ui-controls button {
    padding: 8px 12px;
    font-size: 12px;
  }
}
```

## ベストプラクティス

### 1. 一貫性のあるデザイン

同じゲーム内では、統一されたデザイン言語を使用しましょう。

### 2. アクセシビリティ

- 十分なコントラスト比を確保
- フォントサイズは読みやすいサイズに
- ボタンは十分な大きさとクリック領域を確保

### 3. パフォーマンス

- 不要なアニメーションは避ける
- 画像は適切なサイズに最適化
- CSSのtransitionを活用

### 4. テスト

複数のブラウザとデバイスでテストしましょう：
- Chrome
- Firefox
- Edge
- モバイルブラウザ

## 次のステップ

- [プロジェクト構造](/guide/project-structure) - UIファイルの配置場所
- [シーンファイル](/guide/scene-files) - UIとシナリオの連携
- [チュートリアル](/guide/tutorial-images) - 実際に作ってみる
