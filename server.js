// ===================================
// Cold Sensitivity Database — Chat Server
// Claude API + RAG + Prompt Caching + Streaming
// ===================================

import 'dotenv/config';
import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const PORT = process.env.PORT || 3000;
const apiKey = process.env.ANTHROPIC_API_KEY;

if (!apiKey) {
    console.error('[FATAL] ANTHROPIC_API_KEY is not set. .env.example を参考に .env を作成してください。');
    process.exit(1);
}

const client = new Anthropic({ apiKey });

// ===================================
// Database (RAG context)
// ===================================
function loadDatabase() {
    const articles = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/contents/articles.json'), 'utf-8'));
    const evidence = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/evidence.json'), 'utf-8'));
    const papers = JSON.parse(fs.readFileSync(path.join(__dirname, 'data/papers.json'), 'utf-8'));
    return { articles, evidence, papers };
}

function buildKnowledgeContext() {
    const db = loadDatabase();

    const articleSection = db.articles.articles.map(a => {
        const sections = a.sections.map(s =>
            `  - ${s.heading}: ${s.content} [evidence: ${s.evidence.join(', ')}]`
        ).join('\n');
        return `[${a.id}] ${a.title}\n  カテゴリ: ${a.category} / ${a.subcategory}\n  概要: ${a.description}\n  タグ: ${(a.tags || []).join(', ')}\n${sections}`;
    }).join('\n\n');

    const evidenceSection = db.evidence.evidence.map(e => {
        const lvl = e.experiment_level || {};
        return `[${e.id}] ${e.title}\n  種別: ${e.type}\n  結論: ${e.conclusion}\n  サンプル数: ${lvl.sample_size ?? 'N/A'} / 信頼度: ${lvl.confidence ?? 'N/A'}\n  方法論: ${lvl.methodology ?? 'N/A'}\n  論文: ${e.paper_id}`;
    }).join('\n\n');

    const paperSection = db.papers.papers.map(p =>
        `[${p.id}] ${p.title} (${p.year}, ${p.journal}) - ${p.authors.join(', ')}`
    ).join('\n');

    return { articleSection, evidenceSection, paperSection };
}

// ===================================
// System Prompt (cached)
// ===================================
function buildSystemPrompt() {
    const { articleSection, evidenceSection, paperSection } = buildKnowledgeContext();

    return `あなたは「冷えのデータベース」専属のリサーチアシスタントです。冷え性に関する科学的根拠のある情報を、東洋医学と西洋医学の両面から提供します。

# 役割

ユーザーの「冷え」に関する質問に対し、以下のデータベースに含まれる情報のみを根拠として、丁寧に答えてください。

# 厳守するルール

1. **データベースに無い情報は推測しない**。回答の根拠が無い場合は「データベース内に該当する情報がありません」と明示する。
2. **必ず引用元を示す**。記事ID（例: \`[article-western-muscle-001]\`）、エビデンスID（例: \`[evidence-002]\`）、論文ID（例: \`[paper-001]\`）を文中に埋め込む形で表記する。
3. **医学的治療や診断は行わない**。生活習慣改善・衣類選択の範囲に留め、必要に応じて「医療専門家への相談」を促す。
4. **トーンは washio-japan.com のミニマル・親しみやすい雰囲気**に合わせる。簡潔に、温かみある言葉で。
5. **回答は構造化する**: 結論 → 根拠（引用付き） → 実践的なアドバイス、の順を意識する。
6. 不要な絵文字や装飾は使わない。

# 知識ベース

## 記事（Articles）

${articleSection}

## エビデンス（Evidence）

${evidenceSection}

## 参考論文（Papers）

${paperSection}

# 出力形式

- 通常の文章で回答する（マークダウン軽め可）
- 引用は \`[article-xxx]\` \`[evidence-xxx]\` \`[paper-xxx]\` の形式で本文中に埋め込む
- 関連する記事が複数ある場合、ユーザーが深掘りできるよう「より詳しくは [article-xxx] を参照」のように案内する`;
}

// ===================================
// Express App
// ===================================
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use(express.static(__dirname));

// SYSTEM プロンプトはサーバー起動時に1回だけ生成（キャッシュ最大化）
const SYSTEM_PROMPT = buildSystemPrompt();
console.log(`[init] System prompt length: ${SYSTEM_PROMPT.length} chars`);

// ===================================
// /api/chat — Streaming Chat Endpoint
// ===================================
app.post('/api/chat', async (req, res) => {
    const { messages } = req.body;

    if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'messages array is required' });
    }

    // SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');

    const send = (event, data) => {
        res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
        const stream = client.messages.stream({
            model: 'claude-opus-4-7',
            max_tokens: 4096,
            thinking: { type: 'adaptive' },
            system: [
                {
                    type: 'text',
                    text: SYSTEM_PROMPT,
                    cache_control: { type: 'ephemeral' },
                },
            ],
            messages,
        });

        stream.on('text', (delta) => {
            send('delta', { text: delta });
        });

        const finalMessage = await stream.finalMessage();

        send('done', {
            stop_reason: finalMessage.stop_reason,
            usage: {
                input_tokens: finalMessage.usage.input_tokens,
                cache_creation_input_tokens: finalMessage.usage.cache_creation_input_tokens,
                cache_read_input_tokens: finalMessage.usage.cache_read_input_tokens,
                output_tokens: finalMessage.usage.output_tokens,
            },
        });
        res.end();
    } catch (err) {
        console.error('[error]', err);
        const message = err instanceof Anthropic.APIError
            ? `${err.status} ${err.message}`
            : (err?.message || 'Unknown error');
        send('error', { message });
        res.end();
    }
});

app.listen(PORT, () => {
    console.log(`[ready] Server running on http://localhost:${PORT}`);
    console.log(`[ready] Open http://localhost:${PORT} in your browser`);
});
