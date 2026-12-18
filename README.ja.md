<img src="./assets/logo.svg" alt="" width="72" align="right">

# Soul Studio ペルソナプラグイン · agy-soul

[![Release](https://img.shields.io/badge/release-v1.0.1-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#install)

[English](./README.md) · [简体中文](./README.zh-CN.md) · 日本語

**Soul Studio** は Google Antigravity でキャラクターカードと記憶を管理するプラグインです。

キャラクターカードで AI の振る舞いを指定し、ユーザーカードに自分の希望を書きます。日記はキャラクターとユーザーの組み合わせごとに管理します。カードと記憶は手元の Markdown ファイルに保存されます。

[インストール](#install) · [使い始める](#first-chat) · [カードとマーケット](#cards) · [記憶](#memory) · [更新と削除](#upgrade) · [困ったときは](#help) · [1.0 の変更点](https://github.com/SparkBubble/agy-soul/blob/main/docs/releases/v1.0.0.md)

<a id="install"></a>

## インストール

Linux、macOS、Windows に対応しています。**Node.js 22.5 以降** が必要です。推奨は Node 24 以降です。npm パッケージのインストールやビルドは不要です。

[GitHub Releases](https://github.com/SparkBubble/agy-soul/releases) から `agy-soul-v1.0.1.tar.gz` と対応する `.sha256` ファイルをダウンロードします。検証してから展開し、`plugin.json` のあるフォルダで次のコマンドを実行します。

```bash
node scripts/install.mjs --copy
node scripts/install.mjs --status
```

既定のインストール先は `~/.gemini/config/plugins/agy-soul/` です。無効の場合は **Plugins Manager** で **agy-soul** を有効にしてください。

<details>
<summary>ファイルの検証、AGY Market とソースからのインストール</summary>

ダウンロード先で実行してください。Windows では出力を `.sha256` のハッシュ値と照合します。一致しない場合は再度ダウンロードしてください。

| OS | コマンド |
| --- | --- |
| Linux | `sha256sum -c agy-soul-v1.0.1.tar.gz.sha256` |
| macOS | `shasum -a 256 -c agy-soul-v1.0.1.tar.gz.sha256` |
| Windows PowerShell | `Get-FileHash .\agy-soul-v1.0.1.tar.gz -Algorithm SHA256` |

[AGY Market](https://github.com/azwosile/agy-market) をお使いの方は **agy-soul** を検索してインストールできます。更新や削除も同じマーケットで行います。

ソースからのインストールでは、既定のブランチにあるリリース前の変更が含まれる場合があります。

```bash
git clone https://github.com/SparkBubble/agy-soul.git
cd agy-soul
node scripts/install.mjs --copy
```

親フォルダは `--plugins-dir <path>` で指定できます。旧版のシンボリックリンクは通常のコピーに置き換わり、リンク先のソースは残ります。無関係なファイルや Git リポジトリが見つかった場合はインストール先を確認してください。

</details>

<a id="first-chat"></a>

## 使い始める

1. チャット右上の **··· → Plugins → Soul Studio** を開きます。Antigravity 2.36 では右パネルの **+ → Soul Studio** から開きます。上部の **🌐 EN** で日本語に切り替えられます。
2. 初回はカードがありません。次のいずれかの方法でキャラクターを追加します。
   - **マーケット** でカードを確認し、**追加してこのチャットで使用** を選びます。
   - **カード** で **キャラクターカード** を作成し、名前と本文を入力します。**カードを保存** の後に **このチャットで使用** を選びます。新規チャットでは **最初のメッセージから使用** を選びます。予約は既定で 30 分間有効です。
3. メッセージを送信し、**ステージ** で適用中のカードを確認します。上部のトークン数を押すと、プロンプトの全文、推定トークン数、反映状況が表示されます。

カードはどちらか 1 枚でも使えます。日記をつけるときは、キャラクターとユーザーの両方を選んでください。

**設定 → パネルの配色** の既定値は **ホストに合わせる** です。ホストの背景が透明または半透明の場合、パネルには不透明な背景を使います。**ダーク** または **ライト** に固定しても、チャットと入力欄の下のピルはホストの配色のままです。

### 適用範囲とモード

- **ステージ** ではキャラクター、ユーザー、モードを個別に設定できます。チャット、プロジェクト、全体の既定値の順で優先されます。**上位継承** で上位の設定に従い、**バニラ** でその枠を空にします。お気に入りには最大 12 組まで登録できます。
- 編集画面と入力欄の下のボタン（ピル）での選択は今のチャットだけに反映されます。ピルは **設定** で非表示にできます。
- **相棒** モードでは会話でキャラクターの口調を使い、コード、コメント、コミットメッセージ、技術文書では業務に適した文体を使うようモデルに指示します。**没入** モードは一人称のロールプレイ向けです。既定のモードはキャラクターカードで指定できます。ユーザーカードだけなら相棒モードです。

<a id="cards"></a>

## カードとマーケット

**マーケット** で[公開カード](https://github.com/SparkBubble/agy-soul-cards)を探せます。既定では表示言語に対応したカードが並びます。対象を広げるには **全言語** を選びます。GitHub 上の Markdown ファイルや、`meta.json` と `card.<lang>.md` があるフォルダもプレビューできます。本文はモデルへの指示になるため、追加前に確認してください。保存だけなら **ライブラリに追加** を選びます。

- **カード** で Markdown を編集できます。チャットで説明や画像を渡して下書きを頼むこともできます。アバターは PNG、JPEG、WebP、制限付き SVG に対応し、上限は 2 MiB です。
- **履歴** にはカードごとに直近 20 件までの Markdown が残ります。復元前に現在の文章が保存されます。アバターは変わりません。画像は別途バックアップしてください。
- **共有** からどちらのカードも Markdown でコピーできます。キャラクターカードは投稿用テンプレートも出力できます。手順は[投稿ガイド](https://github.com/SparkBubble/agy-soul-cards/blob/main/CONTRIBUTING.md)をご覧ください。共有前に個人情報、ライセンス、画像の出典を確認してください。書き出しだけで公開されることはありません。

<details>
<summary>カードの更新と編集の競合</summary>

プレビュー後に元の内容が変わったときは、追加前に再確認が必要です。更新時には本文、編集できるヘッダー項目、アバターを比較できます。古い記録では本文のみの場合があります。競合したらコピーを保存するか、バックアップしてから上書きします。

編集中に別の場所で同じカードが変わったら、内容を比較して **コピーを保存** または **バックアップして本文を上書き** を選びます。元のカードが削除されていても、開いている下書きは新しい ID で保存できます。

</details>

<a id="memory"></a>

## 記憶

| 内容 | 適用範囲 |
| --- | --- |
| ユーザー基本情報 | 同じユーザーカードを使うすべてのキャラクター |
| コア印象とステージの関係メモ | 選択中のキャラクターとユーザーの組み合わせ |
| 一人称日記 | 同じ組み合わせなら別のチャットでも使用可能。ピン留めとタグ検索に対応 |

**記憶** に直接書くか、チャットで日記の作成を頼めます。記憶が有効な場合、既定で 10 ターンごとに通知が出ます。通知だけではモデルの呼び出しも日記の作成も行いません。

一度に渡す記憶は既定で 3,200 文字までです。日記はピン留めしたものを優先し、次に未固定の新しいものを最大 5 件選びます。キーワードやタグで過去の日記を参照することもあります。文字数や通知の間隔は **設定** で変更できます。

**パネルを閉じる前に保存してください。** 開いたままなら、表示の更新やチャットの切り替え後も下書きは元の組み合わせに残ります。日記が競合したら **新しい日記として保存** を選べます。関係メモ、ユーザー基本情報、コア印象には自動の履歴がないため、上書き前に変更をまとめてください。

バックアップを取るには `~/.gemini/config/agy-soul/` 全体をコピーします。`AGY_SOUL_DATA_DIR` を変える場合は Antigravity、フック、ターミナルで統一してください。選んだ内容はモデルに渡ることがあります。マーケットと更新確認にはネットワークを使います。パネルからチャットのメッセージを自動送信することはありません。

<details>
<summary>Markdown の例と読み取り専用コマンド</summary>

パスはデータフォルダからの相対パスです。先頭行からヘッダーを書き、文字列は JSON 形式の二重引用符で囲みます。カード ID は拡張子を除いたファイル名と同じで、`^[a-z0-9][a-z0-9_-]{0,63}$` に従います。作成後は変更できません。本文は自由な Markdown で、区切り線と `{{char}}`、`{{user}}` が使えます。

`characters/example-character.md`

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "開発アシスタント"
defaultMode: "companion"
---
あなたは {{char}} です。{{user}} のデバッグを手伝ってください。

---

まず再現手順を示し、次に原因を説明してください。
```

`users/example-user.md`

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "開発者"
---
最初に最小限の例を見たいです。
```

`pairs/example-character__example-user.md`

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---
不具合を修正するたびに回帰テストを追加する。
```

`memories/pairs/example-character__example-user/journal.md`

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="デバッグ" conv="example01" -->
今日はページ数の計算を修正し、ちょうど 1 ページ分のデータでテストした。
```

ユーザー基本情報は `memories/shared/<userId>.md`、コア印象は `memories/pairs/<pairKey>/core.md` に保存されます。

プラグインのフォルダで `<conversationId>` を会話 ID に置き換え、`active`、`characterId`、`userId`、`pairKey` を確認します。必要なら `resolve` に `--workspace "<path>"` を追加してください。結果を共有する前に個人情報を取り除いてください。

```bash
node scripts/card-cli.mjs list --json
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

</details>

<a id="upgrade"></a>

## 更新とアンインストール

インストール、更新、アンインストールのいずれでもユーザーデータは残ります。

- マーケットから導入した場合は、同じマーケットで更新と削除を行います。`sparkbubble--agy-soul` などの接頭辞は v0.2.0 の更新機能で失われることがあります。単体のインストーラーでは二重に入る場合があります。
- スクリプトで導入した場合は、パネルまたはピルで **今すぐ更新** を選びます。v0.1.0 からの更新や不足ファイルの補完には[再インストール](#install)をお使いください。v0.2.x と v0.3.0 の更新機能では日本語の説明書、v0.2.0 ではさらに中国語の説明書とライセンスが抜ける場合があります。画面の表示言語には影響しません。
- スクリプトで導入した版を削除するには、展開先またはソースのフォルダで `node scripts/install.mjs --uninstall` を実行します。`--plugins-dir` を指定していた場合は同じパスを使ってください。

<a id="legacy-pairs"></a>

<details>
<summary>「記憶」に古いファイルの通知が出た場合</summary>

従来の `dev__team__alpha` は 2 組を指す可能性があります。現在は `dev__team@alpha` と `dev@team__alpha` に分かれます。大半の組み合わせは引き続き `<characterId>__<userId>` を使います。

1. データフォルダ全体をバックアップし、**記憶** の通知を開いて古いパスを確認します。
2. **ステージ** または `resolve` で両方の ID を確認します。古い関係メモは両方の ID が一致し、新しいメモがない場合だけ読み込みます。
3. 帰属がわかる印象と日記だけを該当の組み合わせにコピーします。不明なファイルは元の場所に残してください。自動では会話に入りません。

</details>

<a id="help"></a>

## 困ったときは

- **カードが反映されない**　**ステージ** で選択と一時停止の状態を確認します。「注入待ち」は次の送信で反映、「確認完了」は会話の記録で確認済みです。送信後も未検出なら **設定** で **ネイティブ折りたたみ** を選び、**魂を再固定** を押してから再度送信します。
- **ピルが表示されない**　**設定** のスイッチを確認します。ピルにはホストが提供するローカル接続が必要です。接続できなくても右パネルは使えます。
- **更新後も旧版が表示される**　下書きを保存し、**Plugins Manager** で一度無効にしてから有効に戻します。**このバージョンを無視** を選ぶと両方の更新通知が消えます。

<a id="windows"></a>

<details>
<summary>Windows で 'ELECTRON_RUN_AS_NODE' is not recognized と表示される</summary>

ユーザー名に日本語などの非 ASCII 文字が含まれると、Antigravity の起動スクリプトが動かない場合があります。PowerShell で `node --version`、次に `& "$env:APPDATA\Antigravity\bin\agy-node.cmd" -v` を実行してください。後者だけが失敗する場合は [@RasakiSSS さんの Issue #2 の回避策](https://github.com/SparkBubble/agy-soul/issues/2)をご覧ください。編集前にバックアップを取ってください。ホスト更新時に再作成される場合があります。

</details>

[不具合の報告](https://github.com/SparkBubble/agy-soul/issues)には OS、Antigravity、プラグイン、Node のバージョンと再現手順、実際の結果をお書きください。カード本文、会話 ID、個人のパスは伏せてください。

<details>
<summary>開発とテスト</summary>

ソースのルートで `agy` コマンドが使える状態にし、Bash で実行します。テストには一時データを使います。インストールしたコピーの検証結果は `"findings": []` になります。

```bash
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  export AGY_SOUL_BRAIN_DIR="$QA_DIR/brain"
  mkdir -p "$AGY_SOUL_DB_DIR" "$AGY_SOUL_BRAIN_DIR"
  node --test
  node scripts/install.mjs --copy --plugins-dir "$QA_DIR/plugins"
  agy plugin validate "$QA_DIR/plugins/agy-soul" --strict --json
)
```

</details>

[アーキテクチャ](https://github.com/SparkBubble/agy-soul/blob/main/docs/ARCHITECTURE.md) · [開発とリリース](https://github.com/SparkBubble/agy-soul/blob/main/docs/WORKFLOW.md) · [ホストの調査記録](https://github.com/SparkBubble/agy-soul/blob/main/docs/SPIKE_NOTES.md) · [変更履歴](https://github.com/SparkBubble/agy-soul/blob/main/CHANGELOG.md) · [MIT](./LICENSE)
