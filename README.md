# 冷えのデータベース

冷えに関する科学的根拠のある情報を、東洋医学と西洋医学の両面から提供する Notion/Obsidian 風のナレッジベース + AIチャット相談機能。

## 特徴

- **3カラム構成**: ページツリー / 本文 / バックリンク・関連
- **Wikiリンク**: `[[キーワード]]` で記事間を相互リンク
- **AIチャット相談**: Claude（Opus 4.7）がデータベース内のエビデンスのみに基づいて回答
- **エビデンスベース**: 各記事に査読済み論文の引用を最低2件以上付与
- **トンマナ統一**: washio-japan.com に準拠した白基調 × ナチュラルカラー
- **Zen Kaku Gothic New** フォントで和文の表現力向上

## ディレクトリ構成

```
cold-sensitivity-db/
├── index.html              # メインページ
├── server.js               # チャット用 Node.js サーバー (Express + Claude API)
├── package.json
├── .env                    # API キー（要作成、git 管理外）
├── .env.example
├── styles/style.css
├── scripts/
│   ├── app.js              # メインアプリ（記事表示・wikiリンク・バックリンク）
│   └── chat.js             # チャット UI（SSE ストリーミング受信）
├── fonts/                  # Zen Kaku Gothic New (5ウェイト)
└── data/
    ├── papers.json         # 論文情報（10件）
    ├── evidence.json       # エビデンス情報（10件）
    └── contents/articles.json  # 記事コンテンツ（7記事）
```

## セットアップと起動

### 1. 依存関係のインストール

```bash
cd cold-sensitivity-db
npm install
```

### 2. API キーを設定

[Anthropic Console](https://console.anthropic.com/settings/keys) で API キーを取得し、`.env` を作成：

```bash
cp .env.example .env
# エディタで .env を開いて ANTHROPIC_API_KEY を設定
```

### 3. サーバー起動

```bash
npm start
```

ブラウザで `http://localhost:3000` を開く。

## チャット機能

右下の浮動ボタン（💬）をクリックでチャットウィンドウが開きます。

### 動作の特徴

- **RAGベース**: データベース全体（記事・エビデンス・論文）を Claude のコンテキストに渡し、その範囲内のみで回答
- **ストリーミング**: SSE で逐次表示
- **プロンプトキャッシング**: 知識ベース部分（システムプロンプト）をキャッシュし、2回目以降のリクエストは ~90% コスト削減
- **適応型思考**: `thinking: { type: "adaptive" }` で Claude が必要に応じて思考を深める
- **引用埋め込み**: 回答中の `[article-xxx]` `[evidence-xxx]` `[paper-xxx]` をクリックで該当ページ・モーダルへ遷移
- **データベース外の質問は回答しない**: 推測やハルシネーションを抑制

### 使用モデル

`claude-opus-4-7` — 最も賢く、日本語・長文文脈・引用処理に強い。

## データスキーマ

### 記事 (Article)
```json
{
  "id": "article-xxx",
  "title": "タイトル",
  "category": "western | eastern",
  "subcategory": "muscle | organ",
  "tags": ["タグ1", "タグ2"],
  "related": ["related-article-id"],
  "description": "概要",
  "sections": [
    {
      "heading": "見出し",
      "content": "本文 [[インラインWikiリンク]] を含む",
      "evidence": ["evidence-xxx"]
    }
  ]
}
```

### エビデンス
```json
{
  "id": "evidence-xxx",
  "type": "experiment | review | clinical_trial",
  "title": "...",
  "paper_id": "paper-xxx",
  "conclusion": "...",
  "experiment_level": {
    "sample_size": 50,
    "methodology": "...",
    "confidence": "high | medium | low"
  }
}
```

### 論文
```json
{
  "id": "paper-xxx",
  "title": "...",
  "authors": ["..."],
  "year": 2023,
  "journal": "...",
  "doi": "...",
  "verified": true
}
```

## 今後の拡張予定

- [ ] 編集UI（管理画面）
- [ ] ユーザー履歴（localStorage / Cloud DB）
- [ ] グラフビュー（Obsidian 風のノードリンク可視化）
- [ ] バックエンドの本番デプロイ（Vercel / Cloudflare Workers）
- [ ] ユーザー認証
- [ ] iOS/Android アプリ化

## 免責事項

本サイトの情報は教育目的で提供されています。具体的な医学的助言や治療については、医療専門家にご相談ください。

---

**バージョン**: 0.3.0 (Chat Integration)
