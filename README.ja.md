# `agy-soul` · Soul Studio ペルソナプラグイン

[![Release](https://img.shields.io/badge/release-v1.0.0-blue.svg)](https://github.com/SparkBubble/agy-soul/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](./LICENSE)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22.5-brightgreen.svg)](https://nodejs.org/)
[![Dependencies](https://img.shields.io/badge/npm%20dependencies-0-orange.svg)](#主な機能)

**[English](./README.md)** · **[简体中文](./README.zh-CN.md)** · 日本語

**Google Antigravity に、いつもの相棒を。** 会話の口調や作業の進め方をカードに書き、一緒に取り組んだことを、いつでも読み返して編集できる Markdown の日記に残せます。

Soul Studio は Node.js の標準モジュールだけで動きます。フロントエンドのビルドも常駐 MCP ツールも不要です。**相棒モード**では、会話にキャラクターの口調を残しながら、コードや差分、技術文書は作業に適した文体で出力します。

### まずはひとつのチャットで試す

1. [インストール](#インストールアップデートアンインストール)後、チャット右上の **··· → Plugins → Soul Studio** を開きます。Antigravity 2.36 では右ペインの **+ → Soul Studio** を選びます。
2. 「マーケット」でカードの内容を確認し、**追加してこのチャットで使用**を選びます。「カード」で自作した場合は、保存してから「ステージ → このチャット」で選びます。メッセージを送信し、「ステージ」で適用状況を確認しましょう。
3. 記憶を試すには**ユーザーカード**も作成して選びます。「説明の前に例を見たいことを、私たちの日記に書いて」と頼み、「記憶」でその組み合わせの日記を確認します。

キャラクターカードだけでも会話を始められます。共有記憶はユーザーカードごとに、印象や日記はキャラクターとユーザーの組み合わせごとに保存されます。

---

## 主な機能

| 領域 | 機能と特徴 |
| :--- | :--- |
| **超軽量・ゼロオーバーヘッド設計** | `npm install` 依存ゼロ、フロントエンドバンドル不要、常駐 MCP ツール不使用、`rules/AGENTS.md`（Layer 0）を一切改変しません。 |
| **サーバーレス人格マーケット（Soul Market）** | 専用の **人格マーケット** タブから [`SparkBubble/agy-soul-cards`](https://github.com/SparkBubble/agy-soul-cards) の静的カタログに直接接続（`GitHub Pages` `ETag/304` → `jsDelivr` → `GitHub Raw` → ローカルオフラインキャッシュの多経路フェイルオーバー）。3言語フィルタ＋**「すべての言語」**トグル（`zh-CN → en → ja` フォールバック表示）、GitHub Discussions のいいね数表示＆並び替え、SHA-256 検証済みの全文プロンプトプレビュー、ワンクリック **導入 / 導入して今すぐ適用**、ローカル改変保護＆自動バックアップ更新、任意の GitHub URL 事前検証インポートに対応。 |
| **ゼロシード起動＆空状態ゴーストガイド** | 新規インストール時はサンプルカードを自動生成せず **0 枚のクリーンな状態** で開始（既存ユーザーのカードは一切削除しません）。空のライブラリから人格マーケットやカード新規作成へ案内し、空のエディタ背景にはテーマ自動追従の **ゴースト執筆ガイド（Ghost Guide）** を表示（入力を始めると即座にフェードアウト）。 |
| **Quiet-Luxury 調 Soul Studio 補助ペイン** | 最小限の2段フロストヘッダー＋5つのトップタブ（`ステージ` / `カード` / `マーケット` / `記憶` / `設定`）。Canvas からアバター主色を抽出する **アバターアンビエント光彩（Avatar Ambient Aura）** つき Hero カード、最大 12 件の **お気に入りアバター・クイック切替ドック**、カード庫の「一覧 ↔ 集中エディタ」切替＋**バックアップ履歴ロールバック**＆**マーケット投稿エクスポートバンドル（`meta.json` + `card.<lang>.md`）**、洗練されたカスタムポップオーバー＆グループ化設定カード、さらに内訳バー（プロトコル / キャラ / ユーザー / 関係性 / 記憶）と KV-Cache 安定状態を示すビジュアル **ソウルボリュームメーター** を搭載。 |
| **フル3言語対応（`EN` / `中文` / `日本語`）** | デフォルトは英語（CJK・かな漏れゼロ）、簡体字中国語と自然な日本語に完全対応。ヘッダー右上のネイティブ風言語ポップオーバー（`🌐 EN ▾` / `🌐 中文 ▾` / `🌐 日本語 ▾`）から補助ペイン・人格マーケットフィルタ・コンポーザーピル・チャットバッジをリアルタイム同期切替できます。 |
| **純粋 Markdown カード＆チャット連携 CLI** | キャラクター・ユーザー・関係性メモは自由記述 Markdown＋JSON エスケープ済み YAML Frontmatter 形式。固定テンプレート不要、本文中の `---` 区切り線をそのまま保持、`{{char}}` / `{{user}}` マクロ展開、ローカルアバター登録（`<= 2MB`、スクリプト含む危険な SVG は拒否）に対応し、`scripts/card-cli.mjs` + `skills/soul/SKILL.md` でチャットからアイデアや画像をもとに自動バックアップ付きでカード作成・推敲が可能です。 |
| **3層3値継承＆KV-Cache 差分注入** | `このチャット > プロジェクト > グローバル既定` の優先順で確定解決（`上位を継承 / 標準（カードなし） / 指定カード`、スコープ別モード、一時停止 OOC、魂を再固定）。`PreInvocation` フックは SHA-256 フィンガープリントで初回・切替・編集・`/compact` 復旧・再固定時のみ注入し、安定ターンは **注入ゼロ**、同一ターン内ツールループは **ディスク書き込みゼロ** を維持します。 |
| **表裏分離コードシールドと再会のメッセージ** | 既定の `companion`（相棒）モードでは、会話はキャラクターの口調で、コード・コメント・文書・コミット・ツール呼び出しは業務に適した表現で書くようモデルに指示します。現地時刻や再会のメッセージ（既定では 4 時間後）はキャッシュの判定に影響しません。 |
| **3層純粋 Markdown 思い出記憶** | キャラ横断のユーザー基本事実＋（キャラ × ユーザー）単位のコア印象と一人称の日記ストリーム。ハード文字数予算トリミング、1回限り重複排除のキーワードフラッシュバック、ノンブロッキング `Stop` フックの振り返り通知、`<character_persona id="...">` タグ注入、`--conv` アクティブペア自動解決・`resolve`・不一致ガードを備えた `memory-cli.mjs` により、**外部 LLM API キーは一切不要** です。 |
| **スマートアップデート通知＆デュアル同期** | **右側半画面 Aux Pane（`/`）** と任意の **コンポーザー・ステータスバーピル** の2入口に集約。会話ログ照合による注入確認フィードバック、`releases.json` による3言語サマリー＆複数バージョン横断集約、補助ペイン全面アップデートバナー、ピルの通知ランプ＆ポップオーバー更新カード（「このバージョンを無視」の双方向同期対応）を備えます。 |

---

## 動作環境と互換性

### 1. サポート環境

- **ホストアプリ**: Google Antigravity（**`2.37.0`** および **`2.36.0`** に完全対応。ホストバージョン保護シールドを内蔵し、`2.37.0` と macOS `2.36.0` ではネイティブ折りたたみ表示へ自動フォールバックしてホスト側 `metadata` 不具合を回避しつつ、Linux `2.36.x` ではインラインバッジを維持します）。
- **Node.js** `>= 22.5`。**v24+** を推奨します。Node 22.5〜22.12 では[組み込み SQLite](https://nodejs.org/api/sqlite.html#sqlite) は既定で無効です。SQLite が使えなくてもペルソナは適用できます。サブエージェントの判定にはホストのフラグ、コンテキスト圧縮の検出には会話ログとステップ数を使います。
- **対応 OS**: Linux / macOS / Windows。
  - **統一ユーザーデータディレクトリ**: 全プラットフォーム共通で既定は `~/.gemini/config/agy-soul/`（環境変数 `AGY_SOUL_DATA_DIR` で上書き可能）。
  - **コンポーザーピル CDP 自動検出パス**（任意の実験的ピル機能のみ）: まず `AGY_SOUL_CDP_PORT`（または `AGY_BROWSER_ACTIVE_PORT_FILE`）を確認し、続いて各 OS の `DevToolsActivePort` を探索します。
    - Linux: `$XDG_CONFIG_HOME/Antigravity/DevToolsActivePort` または `~/.config/Antigravity/DevToolsActivePort`
    - macOS: `~/Library/Application Support/Antigravity/DevToolsActivePort`
    - Windows: `%LOCALAPPDATA%\Antigravity\User Data\DevToolsActivePort`、`%LOCALAPPDATA%\Antigravity\DevToolsActivePort`、または `%APPDATA%\Antigravity\DevToolsActivePort`
    - いずれも存在しない、またはポートが応答しない場合は `127.0.0.1:9339` を確認し、利用不可なら静かに待機します。

### 2. おすすめのユースケース

- **人格マーケット** からすぐ使えるキャラクターを探したり、自作の Markdown ペルソナ・ユーザーカードを Git で管理したい方。
- 日常的にコードや設定ファイルを書くなかで、会話はキャラクターらしく楽しみつつ、コード・コメント・技術文書・コミットは完全にプロフェッショナルに保ちたい開発者（相棒モード）。
- 外部 API キーや常駐 MCP トークン消費なしで、長期的な好み・関係性の印象・一人称の思い出日記をセッション越しに積み上げたい方。

### 3. ネイティブコア機能 vs 任意コンポーザーピル

| 機能階層 | 含まれる機能 | 依存・侵襲性 | 利用不可時の挙動 |
| :--- | :--- | :--- | :--- |
| **ネイティブコア**<br>（標準・すぐ利用可能） | `PreInvocation` 差分注入（ホスト互換シールド・ログ検証＆自動リトライ含む）、`Stop` 振り返り通知、表裏分離コードシールド、時間・再会ささやき、サブエージェント保護、右側半画面 Aux Pane（`/`：`··· → Plugins` / 2.36 の `+` / チャット内 `[Soul Studio](sidecar://agy-soul/soul_studio/)`）、**人格マーケット**、履歴ロールバック、マーケット投稿出力、ソウルボリュームメーター、思い出手帳、`card-cli.mjs` / `memory-cli.mjs`、3言語スマート更新バナー＆ワンクリック自動更新 | **DOM / CDP 侵襲 0%**。Antigravity 公式の Hooks + Sidecar API のみを使用 | インストールして有効化すれば常に利用可能 |
| **コンポーザーピル**<br>（任意の実験的拡張） | `.agy-composer-footer` 内に Shadow DOM ペルソナピルとクイック切替ポップオーバーを描画：`[data-cascade-id]` リアルタイム追従、3言語 UI（`EN` / `中文` / `日本語`）、このチャット専用のお気に入り・キャラ・ユーザー・モード・一時停止・再固定のワンクリック切替、初回送信前の**新規チャット下書き**予約（プロジェクト／グローバル既定を汚さない）、**更新通知ランプ**＆ポップオーバー更新カード（今すぐ更新 / 詳細を見る / このバージョンを無視）、補助ペインへの直接遷移 | **Zero-Enable Ephemeral CDP + ループバック HTTP/SSE ブリッジ**を使用（`DevToolsActivePort` または `--remote-debugging-port` が必要）。**`app.asar` は一切改変せず**、**常駐 CDP WebSocket を保持せず**、**`Runtime.enable` / `Page.enable` も有効化しません** | CDP が検出できない場合は自動的に **Fail-Open で静かに待機**（エラーゼロ、ネイティブ機能への影響ゼロ）。「設定」からいつでもオフにして DOM を完全撤去可能 |

### 4. スコープと非目標

- **サブエージェント／Swarm ワーカーは既定で対象外**: `settings.applyToSubagents` は既定 `false` です。読み取り専用の高速な `node:sqlite` メタデータ検査により、バックグラウンドの作業用サブエージェントがグローバルペルソナを意図せず継承するのを防ぎます（必要なら「設定」で有効化、または個別チャットへ明示バインド可能）。
- **大規模ベクトル DB / RAG の代替ではない**: 数百万文書向けのベクトル検索ではなく、人間が直接読んで編集できる純粋 Markdown の思い出手帳（予算トリミング＋キーワード／タグの単発フラッシュバック）に特化しています。
- **Antigravity 専用**: Google Antigravity ネイティブの `PreInvocation` / `Stop` フックおよび Sidecar Web UI プロトコルに最適化しています。

---

## インストール・アップデート・アンインストール

`agy-soul` は `~/.gemini/config/plugins/agy-soul` への **純コピーインストール（Pure Copy）** を採用しています。導入後にソースリポジトリを残す必要はなく、Soul Studio やコンポーザーピルから3言語の更新ハイライトを確認してワンクリックでアップグレードできます。

### 方法 1：AGY Market からインストール（推奨）

[AGY Market](https://github.com/azwosile/agy-market) を導入済みの場合、AGY Market サイドバー（`[AGY Market](sidecar://agy-market/market_pane/)`）で **`agy-soul`** または **`Soul Studio`** を検索してワンクリック導入・更新できます。CLI からも導入可能です：

```bash
npx --yes github:azwosile/agy-market add https://github.com/SparkBubble/agy-soul
```

### 方法 2：Git クローンからインストール

```bash
git clone https://github.com/SparkBubble/agy-soul.git
cd agy-soul

# 1. ランタイムファイルを ~/.gemini/config/plugins/agy-soul へ純コピー（既定動作、--copy と同等）
node scripts/install.mjs

# 2. インストール状態とユーザーデータディレクトリの概要を確認
node scripts/install.mjs --status
```

### 方法 3：リリースアーカイブからインストール

1. [GitHub Releases](https://github.com/SparkBubble/agy-soul/releases) から最新の `agy-soul` アーカイブをダウンロードして展開します。
2. 展開先ディレクトリで次を実行します：

```bash
node scripts/install.mjs --copy
```

> オプション：`--plugins-dir <path>` でインストール先プラグインディレクトリを指定できます（既定は `~/.gemini/config/plugins`）。旧シンボリックリンク導入は再インストール時に自動で純コピーへ移行されます。同名で別用途のディレクトリ／ファイルがある場合は安全のため中断し、上書きするには `--force` の明示が必要です。

### アップデートとホットリロード

- **パネル／ピルからのワンクリック自動更新（推奨）**: 新しいリリースが公開されると、`releases.json` から3言語の要点サマリーを取得（複数バージョンをまたぐ場合は自動で主要ハイライトを集約し、中間バージョンの折りたたみ詳細も表示）し、補助ペイン上部の全面バナーとコンポーザーピルの通知ランプ＆更新カードでお知らせします。**今すぐ更新** を押すとダウンロード・検証・ロック安全な差し替え（`~/.gemini/config/agy-soul/` は一切触りません）と Sidecar の再起動まで自動完了します。**このバージョンを無視** を押すと、さらに新しい版が出るまで両方の通知を同期して非表示にします。
- **手動 CLI 更新**: 新版を取得または展開し、`node scripts/install.mjs --copy` を再実行します。
- **手動ホットリロード（任意）**: CLI で手動上書きした場合、Antigravity の **Plugins Manager**（または `[agy-soul](customization://agy-soul)`）で `agy-soul` を**一度オフにしてからオンに戻す**だけで、Antigravity 本体を再起動せずに Sidecar をリロードできます。フックは次ターンから自動的に新版を読み込みます。

### アンインストール

```bash
node scripts/install.mjs --uninstall
```

> アンインストールはプラグイン本体（`~/.gemini/config/plugins/agy-soul`）のみを削除します。`~/.gemini/config/agy-soul/` 配下のキャラクターカード・ユーザーカード・関係性メモ・アバター・バックアップ・思い出手帳は**一切削除されません**。

---

## クイックスタート

1. **ゼロシードのクリーンな開始＆空状態ゴースト執筆ガイド**
   - 新規インストール時は不要なサンプルカードを自動生成せず、**カード 0 枚** からすっきり始められます（旧版からのアップグレード時に既存カードが消えることはありません）。
   - 空の **ステージ** / **カード庫** 画面から、**「人格マーケットで相棒を探す」** または **「最初のカードを手書きする」** へすぐ進めます。
   - 新規カード作成時、空の Markdown エディタ背景には明暗テーマに馴染む **ゴースト執筆ガイド（Ghost Guide）** がキャラクター用・ユーザー用それぞれ3言語で表示され、文字を打ち始めると即座に消えます。
2. **Soul Studio の2つの開き方（3言語リアルタイム同期）**
   - **右側半画面 Aux Pane（`/`・メインスタジオ）**: Antigravity `2.37.0+` ではチャット右上の `··· → Plugins → Soul Studio`（`2.36.x` では右ペインの `+ → Soul Studio`）、またはチャットで開くよう依頼して [Soul Studio](sidecar://agy-soul/soul_studio/) ピルをクリック。右上の `🌐 日本語 ▾` ポップオーバーから **English / 简体中文 / 日本語** を即座に切り替え、5つのタブ（`ステージ` / `カード` / `マーケット` / `記憶` / `設定`）を操作できます。
   - **コンポーザー・ステータスバーピル**（CDP 利用可能時）: 入力欄フッターのピルをクリックし、**このチャット** のお気に入り・キャラ・ユーザー・相棒／没入モード・一時停止（OOC）・魂を再固定をワンクリック切替。新規チャットの初回送信前ならプロジェクト／グローバル既定を汚さずに事前選択でき、ポップオーバー上部の更新カードからそのままアップデートも可能です。補助ペインとは `stateRevision` + SSE で厳密に双方向同期します。
3. **「人格マーケット（Soul Market）」でキャラクターを探して導入**
   - **人格マーケット** タブからサーバーレスの [`SparkBubble/agy-soul-cards`](https://github.com/SparkBubble/agy-soul-cards) カタログを閲覧できます。
   - 既定では現在の表示言語に対応するカードのみ表示し、**「すべての言語」** スイッチをオンにすると全コミュニティカードを `zh-CN → en → ja` フォールバック順で表示します。**おすすめ / いいね順 / 新着順 / 軽量トークン** でのソートや全文プロンプトの事前確認に対応し、**ライブラリに追加** または **追加してこのチャットで使用** がワンクリックで完了します。
   - GitHub のカードやディレクトリは URL から内容を確認してインポートできます。コミュニティのカードは利用前に本文をご確認ください。編集済みのカードを更新するときは**新しいコピーとして保存**または**元をバックアップして上書き**を選べます。
4. **Hero カード・アバタードック・ボリュームメーター・履歴ロールバック**
   - **ステージ** タブ上部の **Hero カード** は選択中キャラのアバターから Canvas 抽出した **アバターアンビエント光彩** をまとい、その下に最大 12 件の **お気に入りアバター・クイック切替ドック** と `このチャット / プロジェクト / グローバル既定` の3値バインドが並びます。
   - ヘッダーのトークン数を押すと、プロトコル・キャラクター・ユーザー・関係性・記憶ごとの**推定トークン数**と、プロンプトが会話に届いたかどうかを確認できます。
   - 「カード」の**履歴**からカードごとに直近 20 件の Markdown を確認、復元できます。編集内容の保存、マーケットからの更新、復元の前に元のテキストをバックアップします。復元時も現在のアバターは変わりません。画像の履歴は保存されません。
   - **共有**から両方のカードを Markdown で書き出せます。キャラクターカードでは `agy-soul-cards` 投稿用テンプレートも利用できます。投稿前に言語・作者・ライセンスを、ユーザーカードの共有前には個人情報をご確認ください。
5. **思い出手帳＆チャットからのカード作成・記録**
   - カードの作成や推敲、日記の記入はチャットから依頼できます。付属のスキルは編集前に元のカードをバックアップします。`memory-cli.mjs` に `--conv <conversationId>` を渡すと、現在の会話からペアを特定できます。事前に ID を確認するには `resolve --conv <conversationId> --json` を使います。CLI からの書き込みは開いている「記憶」に反映されます。編集中にペアを切り替えても、下書きは元のペアに残ります。
   - 一定ターン数（既定 10 ターン）経過すると `Stop` フックが **思い出手帳** タブに控えめなサインを灯し、**ユーザー基本事実 / 絆のコア印象 / 一人称日記** をいつでも閲覧・ピン留め・タグ絞り込み・編集・削除できます。

---

## ファイル形式リファレンス

すべてのカードと記憶ファイルは `~/.gemini/config/agy-soul/` に保存され、Soul Studio でもお好みのテキストエディタでも編集できます。YAML Frontmatter の文字列スカラーは JSON ダブルクォートエスケープを採用し、日本語の記号や引用符も安全に扱えます。本文は完全自由記述の Markdown で、`---` 水平線もそのまま保持されます。*（以下はフォーマット例です。新規インストール時はカード作成または導入まで 0 ファイルのままです。）*

### キャラクターカード（`characters/<id>.md`）

```markdown
---
schemaVersion: 1
id: "example-character"
kind: "character"
name: "サンプル相棒"
tagline: "明快で温かく、効率を大切にする協働パートナー"
avatar: ""
defaultMode: "companion"
anchor: "{{char}}：{{user}} と温かく明快に協働し、要点を整理して提案する。"
tags:
  - "companion"
  - "coding"
createdAt: "2026-12-13T00:00:00.000Z"
updatedAt: "2026-12-13T00:00:00.000Z"
---

ここには自由な Markdown で性格・話し方・2〜3個のセリフ例を記述できます。

- 口調：自然で簡潔、論理的。ユーザーを {{user}} と呼ぶ。
- 進め方：結論を先に伝えてから詳細を展開し、不確かな境界は丁寧に確認する。
```

### ユーザーカード（`users/<id>.md`）

```markdown
---
schemaVersion: 1
id: "example-user"
kind: "user"
name: "サンプルユーザー"
tagline: "個人プロフィール"
avatar: ""
tags:
  - "profile"
createdAt: "2026-12-13T00:00:00.000Z"
updatedAt: "2026-12-13T00:00:00.000Z"
---

- 主な使用言語：日本語。
- 好みのやり取り：要点が整理された簡潔な回答と、必要に応じた実行可能なサンプル。
```

### 関係性メモ（`pairs/<pairKey>.md`）

通常のペア名は `<キャラクターID>__<ユーザーID>` です。複数の有効な組み合わせに分解できる場合は `<キャラクターID>@<ユーザーID>` を使います。`node scripts/memory-cli.mjs resolve --conv "<conversationId>" --json` で実際の `pairKey` を確認できます。旧ファイルの名前が重複する場合、ヘッダーの両方の ID が一致する関係メモだけを読み込みます。どのペアのものか分からない印象と日記は元の場所に残し、プロンプトには含めません。「記憶」でお知らせを開くと、旧ファイルの場所を確認し、データフォルダーのパスをコピーできます。内容を確認し、該当する記録だけを正しいペアにコピーしてください。

```markdown
---
schemaVersion: 1
characterId: "example-character"
userId: "example-user"
updatedAt: "2026-12-13T00:00:00.000Z"
---

普段の開発ではテンポよく要点を共有し、大きな設計変更の前には選択肢とトレードオフを並べてから決める約束。
```

### 一人称の日記エントリ（`memories/pairs/<pairKey>/journal.md`）

各エントリは標準の HTML コメントヘッダーで区切られます（Markdown プレビュー上では見えず、プレーンテキストでも曖昧さがありません）：

```markdown
<!-- soul-entry id="m_20261213_1030_a1b2" date="2026-12-13" pinned="true" tags="設計,約束" conv="example01" -->
今日はサンプルユーザーと一緒にモジュールの境界を整理した。外部依存を増やさず保守性を保つことをすごく大事にしているから、次に新機能を考えるときも本当に新しい抽象化が必要か最初に確認しよう。
```

---

## ディレクトリ構成とアーキテクチャ

### ユーザーデータディレクトリ（`~/.gemini/config/agy-soul/`）

環境変数 `AGY_SOUL_DATA_DIR` で上書きでき、Hook と Sidecar が常に単一のデータソースを共有します：

```text
~/.gemini/config/agy-soul/
├── characters/                          # キャラクターカード（<id>.md）
├── users/                               # ユーザーカード（<id>.md）
├── pairs/                               # キャラ × ユーザー関係性メモ（<pairKey>.md）
├── avatars/                             # ローカルアバター（png/jpg/jpeg/webp/svg、<= 2MB）
├── backups/cards/                       # 編集・復元前のタイムスタンプ付きスナップショット（1枚につき最新20件保持）
├── market-cache/                        # 人格マーケット用キャッシュ（Sidecar/CLI 専用、Hook は参照しない）
│   ├── index.json                       # SparkBubble/agy-soul-cards のキャッシュ済みカタログ
│   ├── index.meta.json                  # 条件付き ETag / Last-Modified キャッシュメタデータ
│   ├── cards/<key>/<lang>.md            # キャッシュ済みリモート Markdown カード
│   └── avatars/<slug>.<ext>             # 検証済みリモートアバターキャッシュ
├── market-receipts.json                 # 導入元・元 SHA-256 記録（Sidecar/CLI 専用、Hook は参照しない）
├── memories/                            # 3層純粋 Markdown 記憶
│   ├── shared/<user-id>.md              # キャラ横断のユーザー基本事実
│   └── pairs/<pairKey>/
│       ├── core.md                      # キャラ × ユーザー独立のコア印象と約束
│       └── journal.md                   # キャラ一人称の日記ストリーム
├── runtime/<convId>.json                # 会話ごとの Hook 専用ランタイム状態（最新 200 件保持）
├── updates/                             # 更新キャッシュ（releases-cache.json）・復旧ジャーナル・旧ファイル管理
├── host-env.json                        # Sidecar が検出・保存するホスト互換キャッシュ（Hook は読み取り専用）
├── bindings.json                        # 3層バインド・新規チャット下書き・お気に入り（UI/CLI のみ書き込み）
└── settings.json                        # プラグイン設定（言語・dismissedUpdateVersion・カスタムフィード含む）
```

### プラグインリポジトリ構成

```text
agy-soul/
├── plugin.json                          # プラグインマニフェスト＆メタデータ
├── hooks.json                           # ルート Hook 定義（PreInvocation + Stop）
├── releases.json                        # ソースリポジトリ専用の3言語更新ハイライト（RUNTIME_ENTRIES 対象外）
├── README.md / README.zh-CN.md / README.ja.md  # 3言語ドキュメント
├── assets/logo.svg                      # プラグインロゴ
├── core/                                # 依存ゼロの共有コアモジュール
│   ├── paths.mjs                        # データ・マーケットパス、ID/パス許可リスト、OS 差分＆SQLite 解決
│   ├── atomic-fs.mjs                    # 同一ディレクトリ一時ファイルによる原子書き込み・Windows リトライ・境界検査
│   ├── yaml-md.mjs                      # 安全な YAML Frontmatter＋自由 Markdown パーサー
│   ├── host-compat.mjs                  # ホストバージョン検出・メタデータ保護シールド・キャッシュ
│   ├── updater.mjs                      # GitHub Release 確認・releases.json 複数版集約・ロック安全自動更新
│   ├── market.mjs                       # サーバーレス人格マーケット（多経路取得・ETag/304・SHA-256・URL 導入）
│   ├── store.mjs                        # ゼロシードカード・ペア・アバター・バインド・履歴復元・設定・ランタイム管理
│   ├── pairs.mjs                        # ペアの関係メモ、記憶の保存先、旧ファイルとの互換性
│   ├── resolver.mjs                     # 3層3値継承（新規下書き含む）＆SHA-256 指紋算出
│   ├── temporal.mjs                     # ローカル時間帯＆段階的な再会ささやき生成
│   ├── compiler.mjs                     # 魂パック編集・表裏分離シールド・マクロ展開・内訳別トークン推定
│   ├── delivery.mjs                     # 会話ログ照合による注入到達検証と確定ステータス判定
│   ├── memory.mjs                       # 3層記憶ストア・予算トリミング・単発キーワードフラッシュバック
│   └── i18n.mjs                         # 3言語コア辞書（既定 en / zh-CN / ja）
├── hooks/
│   ├── inject.mjs                       # PreInvocation 差分注入ステートマシン（ホストシールド＆自動リトライ付き）
│   └── reflect-signal.mjs               # Stop 超高速ノンブロッキング振り返りカウンター
├── sidecars/soul_studio/
│   ├── sidecar.json                     # 右側補助ペイン (/) ビュー宣言
│   ├── main.mjs                         # Sidecar サーバー・トークン認証・stateRevision 同期・/api/* ルート
│   ├── host_bridge.mjs                  # 非同期 /_sidecar/* ブリッジ＆EPIPE ガード
│   ├── cdp_pill_bridge.mjs              # 任意 Zero-Enable Ephemeral CDP + ループバック HTTP/SSE ブリッジ
│   ├── host_pill_script.mjs             # .agy-composer-footer 用 Shadow DOM ピル（3言語＋更新カード）
│   └── web/                             # ビルド不要バニラフロントエンド（index.html / styles.css / app.mjs）
├── skills/soul/SKILL.md                 # 軽量スキル（パネル入口 / 人格マーケット / カード作成 / 記憶 CLI）
├── scripts/
│   ├── install.mjs                      # 純コピー導入・状態確認・アンインストール CLI
│   ├── card-cli.mjs                     # ゼロ依存カード取得・保存・バックアップ・復元・バインド CLI
│   └── memory-cli.mjs                   # ゼロ依存記憶 CLI（resolve・--conv 自動解決・不一致ガード）
├── test/                                # node:test 自動テストスイート
└── docs/                                # 設計書・開発リリース手順・プラットフォーム検証ノート
    ├── ARCHITECTURE.md
    ├── WORKFLOW.md
    ├── SPIKE_NOTES.md
    └── PLAN.md
```

### 主なアーキテクチャ保証

- **Single-Writer 並行分離**: `bindings.json`・`settings.json`・`host-env.json` は Sidecar/CLI のみが書き込み Hook は読み取り専用。`market-receipts.json`・`market-cache/`・`backups/cards/`・`updates/` は Sidecar/CLI 専用で Hook は一切触れません。`runtime/<convId>.json` は会話単位で分割され、その会話の Hook のみが書き込み Sidecar は読み取り専用です。「魂を再固定」は `bindings.json` の `reanchorToken` を単調増加させて通知し、競合を根絶します。
- **KV-Cache 保全**: Layer 0 を改変せず常駐 MCP ツールも登録しません。設定指紋ハッシュからタイムスタンプ・再会ささやき・アンカー回数を除外し、同一ターン内の連続ツール呼び出し（`invocationNum > 0`）では注入ゼロ・ディスク書き込みゼロを維持。フラッシュバックも同一会話内でエントリ ID ごとに重複排除します。
- **セキュリティ＆Fail-Open ガードレール**:
  - `PreInvocation` と `Stop` フックは最上位を `try/catch` で包み、異常時は常に `{}` と終了コード `0` で Fail-Open して会話を止めません。
  - すべての Sidecar 業務 API は `POST` + `X-Sidecar-Token` を強制。ローカルアバター（`<= 2MB`）およびマーケット資産（アバター `<= 300KB`・Markdown `<= 64KB`）はマジックバイト検査・許可 HTTPS ホスト限定・プライベート／ループバック IP 遮断・SHA-256 検証・安全 SVG 検査・サンドボックスヘッダー（`X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`）を実施します。
  - コンポーザーピル用ブリッジはループバック専用で `Host` / `Origin` を厳格検証し、常駐 CDP 接続を一切保持しません。

---

## 開発・テスト・厳格検証

```bash
# 一時データと空の会話データベース用ディレクトリを使います。
(
  set -e
  QA_DIR=$(mktemp -d)
  export AGY_SOUL_DATA_DIR="$QA_DIR/data" AGY_SOUL_DB_DIR="$QA_DIR/db"
  mkdir -p "$AGY_SOUL_DB_DIR"

  # 組み込みテストとインストール先の厳格な検証を実行します。findings が空であることを確認してください。
  node --test
  node scripts/install.mjs --copy --plugins-dir "$QA_DIR/plugins"
  agy plugin validate "$QA_DIR/plugins/agy-soul" --strict --json

  # Antigravity を起動せずに Soul Studio をプレビューできます。Ctrl+C で停止します。
  node sidecars/soul_studio/main.mjs --dev
)
```

設計詳細・開発／リリース手順・プラットフォーム仕様については [docs/ARCHITECTURE.md](./docs/ARCHITECTURE.md)・[docs/WORKFLOW.md](./docs/WORKFLOW.md)・[docs/SPIKE_NOTES.md](./docs/SPIKE_NOTES.md) を、変更履歴は [CHANGELOG.md](./CHANGELOG.md) をご参照ください。

---

## よくある質問・トラブルシューティング（FAQ）

<details>
<summary><strong>Q1: v1.0.0 を新規インストールしたのにサンプルカードが入っていないのはなぜですか？</strong></summary>

`v1.0.0` からは不要なテンプレートでライブラリが散らからないよう、新規インストール時はカード 0 枚のクリーンな状態で開始します。空の **ステージ** または **カード庫** から **人格マーケット** へ進んでワンクリック導入するか、新規エディタの **ゴースト執筆ガイド（Ghost Guide）** に沿って自分のカードを作成できます。旧バージョンからの更新時に既存カードが削除されることはありません。
</details>

<details>
<summary><strong>Q2: 人格マーケットから導入したカードをカスタマイズした場合、新版への更新で上書きされますか？</strong></summary>

新たに導入したカードでは、本文・編集可能なヘッダー項目・アバターのハッシュを `market-receipts.json` に記録します。変更があれば、更新時に**新しいコピーとして保存**または**元をバックアップして上書き**を選べます。未編集でも更新前に Markdown をバックアップします。本文のハッシュしかない旧形式では本文の変更だけを検出できます。カスタムアバターは別途保管してください。
</details>

<details>
<summary><strong>Q3: チャット入力欄の下にコンポーザー・ステータスバーピルが表示されません。</strong></summary>

コンポーザーピルは任意の実験的機能で、Antigravity 側で `DevToolsActivePort` または `--remote-debugging-port` が有効（あるいは `AGY_SOUL_CDP_PORT` を指定）になっている必要があります。CDP ポートが検出されない場合は静かに待機し、**ネイティブ機能への影響は一切ありません**。`··· → Plugins → Soul Studio`（2.36 では `+`）やチャット内 `[Soul Studio](sidecar://agy-soul/soul_studio/)` ピルから全機能を利用できます。CDP が有効な場合は、Soul Studio の「設定」でステータスバーピルがオンになっているかもご確認ください。
</details>

<details>
<summary><strong>Q4: コードやコメント、Git コミットにキャラクターの口癖が入らないのはなぜですか？</strong></summary>

既定の `companion`（相棒）モードには**表裏分離コードシールド**があります。会話ではキャラクターの口調を使い、技術的な成果物は業務に適した文体で書くようモデルに指示します。出力はモデルが生成するため、通常どおりご確認ください。ロールプレイを楽しむ場合はパネルやピルから `immersive`（没入）モードを選べます。
</details>

<details>
<summary><strong>Q5: プラグインを更新したのに Soul Studio の画面や API がすぐ反映されません。</strong></summary>

プラグイン有効化中は Antigravity が Sidecar プロセスを常駐させます。パネルやピルのワンクリック更新を使った場合は自動でスムーズに再起動されます。CLI から `node scripts/install.mjs --copy` で手動更新した場合は、**Plugins Manager** で `agy-soul` を**一度オフにしてから再度オン**にすれば Antigravity 本体を再起動せずホットリロードできます。フックは次の発言ターンから自動的に新コードを読み込みます。
</details>

<details>
<summary><strong>Q6: サブエージェントや Swarm ワーカーがグローバル設定のキャラクターカードを継承しないのはなぜですか？</strong></summary>

開発作業の安全性を守るため、`settings.applyToSubagents` は既定で `false` になっており、バックグラウンドでビルド・テスト・調査を行うサブエージェントへ意図せずペルソナが適用されるのを防いでいます。サブエージェントにも適用したい場合は、「設定」から有効化するか該当会話へ明示的にバインドしてください。
</details>

<details>
<summary><strong>Q7: アップデートやアンインストールでカード・アバター・バックアップ・思い出日記は消えますか？</strong></summary>

絶対に消えません。ユーザーデータはすべてプラグイン本体とは別の `~/.gemini/config/agy-soul/`（または `AGY_SOUL_DATA_DIR`）に保存されているため、更新の上書きでも `node scripts/install.mjs --uninstall` でも個人データには一切触れません。
</details>

<details>
<summary><strong>Q8（Windows トラブルシューティング）: 非 ASCII ユーザー名環境で Sidecar が <code>'ELECTRON_RUN_AS_NODE' is not recognized</code> で起動失敗する</strong></summary>

これはユーザーフォルダ名に日本語・中国語などの非 ASCII 文字を含む Windows 環境で発生する Google Antigravity 本体の既知の不具合です（詳細は [Issue #2](https://github.com/SparkBubble/agy-soul/issues/2)、`@RasakiSSS` 氏に感謝）。Antigravity が生成する `%APPDATA%\Antigravity\bin\agy-node.cmd` に Unix 改行（LF）と UTF-8 の非 ASCII 絶対パスが書き込まれるため、Windows `cmd.exe` のマルチバイト `.cmd` 解析時のオフセットずれが発生します。

**回避策（PowerShell）**：`agy-node.cmd` を純 ASCII 環境変数（`%LOCALAPPDATA%`）と **ASCII + CRLF** 改行で書き直し、次回起動時の上書きを防ぐために読み取り専用属性を付与します：

```powershell
$cmdPath = "$env:APPDATA\Antigravity\bin\agy-node.cmd"
$exePath = if (Test-Path "$env:LOCALAPPDATA\Programs\antigravity\Antigravity.exe") {
    '%LOCALAPPDATA%\Programs\antigravity\Antigravity.exe'
} else {
    '%ProgramFiles%\Antigravity\Antigravity.exe'
}

if (Test-Path $cmdPath) { attrib -R $cmdPath }
$content = "@echo off`r`nset ELECTRON_RUN_AS_NODE=1`r`n`"$exePath`" %*`r`n"
[System.IO.File]::WriteAllText($cmdPath, $content, [System.Text.Encoding]::ASCII)
attrib +R $cmdPath

# 確認：Node.js のバージョン番号が表示されれば成功
& $cmdPath -v
```

`& $cmdPath -v` でバージョン番号が出力されたら、Antigravity を再起動（または `agy-soul` を一度オフ→オン）してください。将来 Antigravity のインストール先が変更された場合は、`attrib -R "$env:APPDATA\Antigravity\bin\agy-node.cmd"` で読み取り専用を解除してから再適用してください。
</details>

---

## ライセンス

[MIT License](./LICENSE) のもとで公開されています。Copyright © 2026 SparkBubble.
