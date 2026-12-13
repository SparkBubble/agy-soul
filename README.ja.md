<img src="./assets/logo.svg" alt="" width="72" align="right">

# Soul Studio ペルソナプラグイン · agy-soul

[![Release](https://img.shields.io/badge/release-v1.0.0-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#install)

[English](./README.md) · [简体中文](./README.zh-CN.md) · 日本語

**Google Antigravity に、いつもの相棒を。** 1 枚のカードに相棒の話し方を、もう 1 枚に自分の仕事の進め方を書いておきましょう。二人で取り組んだことは、好きなテキストエディタで読み返せる日記に残せます。

**相棒モード** では、相談するときはキャラクターの口調で、コードやコメント、コミットメッセージ、技術文書は作業に適した文体で書くようモデルに伝えます。送信前に、どんな指示が渡るかをパネルで確認できます。

[インストール](#install) · [最初の会話](#first-chat) · [カード](#cards) · [記憶](#memory) · [更新](#upgrade) · [困ったときは](#help) · [1.0 の新機能](https://github.com/SparkBubble/agy-soul/blob/main/docs/releases/v1.0.0.md)

<a id="first-chat"></a>

## ひとつのチャットで試す

1. [インストール](#install)後、チャット右上の **··· → Plugins → Soul Studio** を開きます。Antigravity 2.36 では右ペインの **+ → Soul Studio** を選びます。初期表示は英語です。ヘッダーの **🌐 EN** から日本語や簡体字中国語に切り替えられます。
2. **マーケット** で気になるカードの全文を読み、**追加してこのチャットで使用** を選びます。自分で書く場合は **カード** で空のエディタに表示されるヒントを参考にし、**カードを保存 → このチャットで使用** を選びます。新規チャットでは **最初のメッセージから使用** を選べます。
3. 「この関数を小さな例で説明して」と送ってみましょう。**ステージ** でプロンプトが会話に反映されたかを確認できます。
4. 日記を試すには **ユーザーカード** も作成し、保存してこのチャットで使います。「さっき一緒に例を読み解いたときのことを、日記に書いて」と頼んでから、**記憶** を開いてみてください。

**新規インストール時のカードは 0 枚です。** キャラクターカードだけでも、ユーザーカードだけでも使えます。保存だけでは現在の選択は変わりません。あとで使いたいカードは **ライブラリに追加** を選びます。

<a id="install"></a>

## インストール

Soul Studio は Linux、macOS、Windows で Antigravity 標準のフックと右ペインを使います。**Node.js 22.5 以降**（24 以降を推奨）が必要です。標準モジュールのみで動作し、npm パッケージの追加、フロントエンドのビルド、常駐 MCP ツールは不要です。

**配布ファイルから導入する場合** は、[GitHub Releases](https://github.com/SparkBubble/agy-soul/releases) から `agy-soul-v1.0.0.tar.gz` と対応する `.sha256` ファイルをダウンロードします。ハッシュ値を確認してから展開し、`plugin.json` のあるフォルダでターミナルを開きます。

```bash
node scripts/install.mjs --copy
node scripts/install.mjs --status
```

実行に必要なファイルが `~/.gemini/config/plugins/agy-soul/` にコピーされます。必要に応じて **Plugins Manager** で **agy-soul** を有効にします。インストール後は展開したフォルダを削除できます。

<details>
<summary>ダウンロードの確認と、プラグインマーケットや Git からの導入</summary>

ダウンロード先で、環境に合うコマンドを 1 つ実行します。Windows では表示されたハッシュ値を `.sha256` ファイルの先頭の値と照合します。一致しない場合は、インストール前にダウンロードし直してください。

| 環境 | コマンド |
| --- | --- |
| Linux | `sha256sum -c agy-soul-v1.0.0.tar.gz.sha256` |
| macOS | `shasum -a 256 -c agy-soul-v1.0.0.tar.gz.sha256` |
| Windows PowerShell | `Get-FileHash .\agy-soul-v1.0.0.tar.gz -Algorithm SHA256` |

**プラグインマーケットを使う場合** は、[AGY Market](https://github.com/azwosile/agy-market) で **agy-soul** または **Soul Studio** を検索します。更新や削除にも同じマーケットを使ってください。Soul Studio 内の **マーケット** はキャラクターカードを探す場所です。

**ソースから導入する場合** は、既定のブランチにリリース前の変更が含まれることがあります。

```bash
git clone https://github.com/SparkBubble/agy-soul.git
cd agy-soul
node scripts/install.mjs --copy
```

`--plugins-dir <path>` で親フォルダを指定すると、その中に `agy-soul` が作成されます。旧版のシンボリックリンクをコピー方式に移行してもリンク先は残ります。無関係なファイルや Git リポジトリが見つかった場合は、インストール先を確認してください。

</details>

## チャットの相棒を選ぶ

| タブ | できること |
| --- | --- |
| **ステージ** | チャット、プロジェクト、全体の既定値ごとにカードとモードを選択。お気に入りを最大 12 組登録できます。一時停止のほか、**魂を再固定** で次のメッセージに指示の全文をもう一度添えられます。 |
| **カード** | キャラクターや自分のプロフィールの編集、アバターの追加、履歴の確認、Markdown のコピー。チャットでアイデアや画像を渡して、作成や推敲を頼むこともできます。 |
| **マーケット** | [コミュニティのカタログ](https://github.com/SparkBubble/agy-soul-cards)や対応する GitHub リンクからカードを確認し、追加済みのキャラクターを更新できます。 |
| **記憶** | ユーザー基本情報、コア印象、日記を編集できます。ピン留めやタグでの絞り込みにも対応しています。 |
| **設定** | 記憶の文字数や通知の間隔、入力欄の下のピルを設定し、更新を確認できます。 |

**適用範囲。** キャラクター、ユーザー、モードは個別に継承されます。現在のチャット、プロジェクト、全体の既定値の順に優先されます。上位の設定を使うには **上位継承**、その枠を空にするには **バニラ** を選びます。エディタやピルでの選択はこのチャットだけに反映されます。新規チャットでの事前選択は既定で 30 分間有効で、条件に合う新規チャットの最初のメッセージから適用されます。

**モード。** 技術的な作業をしながら会話するなら相棒モード、キャラクターの一人称で物語を楽しむなら **没入** モードが向いています。キャラクターカードで既定のモードを指定できます。ユーザーカードだけの場合は相棒モードになります。生成されたコードや文書は利用前に確認してください。

**反映の確認。** ヘッダーの推定トークン数をクリックすると、プロンプトの全文、項目ごとの推定量、反映状況を確認できます。「注入待ち」は次の送信で適用される状態です。「確認完了」は会話の記録でプロンプトが確認できたことを示します。同一ターンのツール呼び出しで設定が変わらない間は、再注入もファイルの書き込みも行いません。

<a id="cards"></a>

## カードを自分好みにする

- **探す。** 最初は画面の言語に対応するカードが表示されます。**全言語** を選ぶと、該当する翻訳がない場合は `zh-CN → en → ja` の順に探し、最後に利用できる最初の版を表示します。おすすめ、いいね数、新着、推定トークン数で並べ替えられます。
- **読んでから追加する。** GitHub の Markdown ファイルや、`meta.json` と `card.<lang>.md` を含むカードフォルダをプレビューできます。本文はモデルへの指示として使われるので、事前に確認してください。プレビュー後に配布元が変わった場合は再確認が必要です。
- **自分の編集を残す。** 新しい導入記録では本文、編集可能なヘッダー項目、アバターの変更を検出します。古い記録では本文だけが対象になることがあります。競合時は別のコピーを作るか、元のカードをバックアップして上書きできます。編集中に別の場所で変更された場合は、両方を比較して **コピーを保存** または **バックアップして本文を上書き** を選びます。元のカードが削除されても、開いている下書きを新しい ID で保存できます。
- **以前の文章に戻す。** **履歴** にはカードごとに直近 20 件の Markdown を保存します。復元前に現在のテキストをバックアップし、現在のアバターはそのまま使います。以前の画像が必要なら別途保存してください。
- **共有する。** どちらの種類も **共有** から Markdown をコピーできます。キャラクターカードには[投稿用テンプレート](https://github.com/SparkBubble/agy-soul-cards#contributing)もあります。作者、言語、ライセンス、画像のクレジットを確認してください。ユーザーカードは個人情報に注意しましょう。書き出しても自動で公開されることはありません。

<a id="memory"></a>

## どの記憶を誰と共有するか

| 覚えておきたいこと | 保存先 | 使える範囲 |
| --- | --- | --- |
| 「説明の前に例を見たい」 | **ユーザー基本情報** | 同じユーザーカードを使うすべてのキャラクター |
| 「レビューでは最小の失敗例から確認しよう」 | **コア印象** またはステージの関係性メモ | このキャラクターとユーザーのペア |
| 「今日はようやく 1 つずれる原因が分かった」 | **一人称日記** | 新しいチャットでも同じペアで読める |

記憶を有効にすると、既定では会話が 10 ターン完了するごとに振り返りを提案します。通知だけでモデルを呼び出すことはありません。チャットで日記を頼むか、**記憶** で自分で書けます。一度に読み込む記憶は既定で最大 3,200 文字です。日記はピン留めしたものを優先し、その後に未固定の直近 5 件を候補にします。キーワードやタグで昔の日記を思い出すこともあります。

**パネルを閉じる前に保存してください。** パネルを開いたままチャットを切り替えたり、バックグラウンドで表示が更新されたりしても、下書きは元のペアに残ります。破棄の確認が出たら、残したい内容を先に保存してください。同じ日記がほかの場所で変更されていたら **新しい日記として保存** を選べます。関係性メモ、ユーザー基本情報、コア印象には自動履歴がありません。最新の文章と見比べて必要な部分をまとめてから **下書きで上書き** を選んでください。

### データとバックアップ

どの OS でも既定の保存先は `~/.gemini/config/agy-soul/` です。変更する場合は Antigravity、フック、ターミナルの `AGY_SOUL_DATA_DIR` を同じ場所に設定してください。`avatars/`、`backups/cards/`、`bindings.json`、`settings.json` を含むフォルダ全体をバックアップし、非公開で保管してください。

カードと記憶はローカルに Markdown で保存されます。選択した文章はモデルのコンテキストに含まれることがあります。マーケットと更新確認はネットワークを使います。パネルから勝手にチャットが送信されることはありません。

<details>
<summary>Markdown の例と読み取り専用の確認コマンド</summary>

1 行目からフロントマターを記述し、文字列は JSON 形式の二重引用符で囲みます。ID は拡張子を除いたファイル名と一致させ、作成後は変更しません。形式は `^[a-z0-9][a-z0-9_-]{0,63}$` です。本文の Markdown には見出し、区切り線、`{{char}}` と `{{user}}` のマクロを自由に使えます。

`characters/example-character.md`

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "ペア作業の相棒"
defaultMode: "companion"
---
私は {{char}}。まず {{user}} と一緒に小さな例を試してから、仕組みを説明します。

---

説明の後は、次にどの部分を自分で試してみたいか尋ねます。
```

`users/example-user.md`

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "開発者"
---
入力を一つずつ変えて、結果の違いを確かめるのが好きです。
```

`pairs/example-character__example-user.md`

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---
一緒にデバッグするときは、不具合を再現できる最小の例から始めます。
```

`memories/pairs/example-character__example-user/journal.md`

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="デバッグ" conv="example01" -->
今日は入力を一つだけ変えてみた。二人ですぐに境界条件の問題に気づけた。
```

共有情報は `memories/shared/<userId>.md`、コア印象は `memories/pairs/<pairKey>/core.md` に保存されます。ローカルのアバターは 2 MiB までの PNG、JPEG、WebP、制限付き SVG に対応しています。

プラグインのフォルダで `<conversationId>` を実際の会話 ID に置き換えて実行すると、`active`、`characterId`、`userId`、`pairKey` を確認できます。プロジェクトのパスが取得されない場合は、`resolve` に `--workspace "<path>"` を追加して指定します。出力には個人情報が含まれる場合があります。

```bash
node scripts/card-cli.mjs list --json
node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json
```

</details>

<a id="upgrade"></a>

## 更新とアンインストール

- **マーケットから導入した場合** は、`sparkbubble--agy-soul` のように接頭辞が付いていれば、元のマーケットから更新してください。v0.2.0 の更新機能では接頭辞が失われる場合があります。単体インストーラは常に `agy-soul` を作るため、二重にインストールされることがあります。
- **通常のインストール** ではパネルかピルの **今すぐ更新** を選びます。v0.1.0 からの更新や不足ファイルの補完には[新しい配布ファイルを使います](#install)。v0.2.x と v0.3.0 の更新機能では日本語ガイドが、v0.2.0 ではさらに中国語ガイドとライセンスが欠けることがあります。画面は引き続き 3 言語で使えます。
- **再読み込み。** **このバージョンを無視** を選ぶと両方の通知が消えます。バックグラウンドのサービスが再起動したときは、下書きの保存または破棄を待ってパネルが再読み込みされます。古い画面のままなら、編集内容を保存してから **Plugins Manager** でプラグインを無効にし、再び有効にします。
- **アンインストール。** 通常のコピーは展開したフォルダまたはソースのルートで `node scripts/install.mjs --uninstall` を実行して削除します。ユーザーデータは残ります。`--plugins-dir` を使った場合は同じパスを指定してください。

<a id="legacy-pairs"></a>

### 「記憶」に古いファイルの案内が表示されたら

通常のキーは `<characterId>__<userId>` のままです。旧版では、`dev__team` と `alpha` のペアも、`dev` と `team__alpha` のペアも `dev__team__alpha` になりました。現在はそれぞれ `dev__team@alpha` と `dev@team__alpha` を使います。

1. データフォルダ全体をバックアップし、**記憶** の案内を開いて古いパスを確認します。
2. **ステージ** または `resolve` で対象のペアを確認します。以前の関係性メモは、ヘッダーの両方の ID が一致し、新しいメモがまだない場合に読み込まれます。
3. どのペアのものか確認できた印象や日記だけを該当のペアにコピーします。対応が不明なファイルは元の場所に残り、自動的には注入されません。後から確認できます。

<a id="help"></a>

## 困ったときは

**キャラクターが反映されない。** ステージで現在のカードと一時停止の状態を確認します。メッセージを送っても未検出なら、設定で **ネイティブ折りたたみ** を選び、**魂を再固定** を試してください。Antigravity 2.37.0 と macOS の 2.36.0 では自動で折りたたみ表示を使います。サブエージェントは既定でペルソナの継承をスキップします。SQLite が使えない初期の Node 22 では、サブエージェントの識別にホストのフラグを、コンテキスト圧縮の検出に会話の記録を使います。

**入力欄の下にピルがない。** ピルはホストとのローカル接続を利用する任意の機能です。設定のスイッチを確認してください。接続できなくても、右ペインでカード、記憶、更新を管理できます。

<a id="windows"></a>

**Windows で `'ELECTRON_RUN_AS_NODE' is not recognized` と表示される。** ユーザー名に非 ASCII 文字が含まれる一部の環境では、ホストの起動スクリプト `%APPDATA%\Antigravity\bin\agy-node.cmd` が動かない場合があります。PowerShell で `node --version` と `& "$env:APPDATA\Antigravity\bin\agy-node.cmd" -v` を順に実行してください。後者だけが失敗する場合は、[@RasakiSSS さんの調査と暫定対処法](https://github.com/SparkBubble/agy-soul/issues/2)を参照してください。`%LOCALAPPDATA%`、ASCII、CRLF を使う方法です。手動で変更する前にスクリプトをバックアップしてください。ホストの更新で再生成されることがあります。

[不具合を報告する際](https://github.com/SparkBubble/agy-soul/issues)は、OS、Antigravity、プラグイン、Node のバージョン、再現手順、表示された状態をお知らせください。カードの本文、会話 ID、個人のパスは伏せてください。

<details>
<summary>開発への参加とソースの検証</summary>

`agy` CLI が利用できる環境で、リポジトリのルートから Bash で実行します。一時データを使い、インストールしたコピーを検証します。期待する結果は `"findings": []` です。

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
