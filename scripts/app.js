// ===================================
// Cold Sensitivity Database
// Notion / Obsidian-style Application
// ===================================

let allArticles = [];
let allEvidence = [];
let allPapers = [];
let currentArticleId = null;
let activeTagFilter = null;

const evidenceMap = {};
const paperMap = {};
const articleMap = {};
const titleToIdMap = {};      // 記事タイトル → ID
const tagToArticleMap = {};   // タグ → 記事IDのリスト
const backlinksMap = {};      // 記事ID → 自分にリンクしている記事IDのリスト

// ===================================
// Data Loading
// ===================================
async function loadData() {
    try {
        const [articlesRes, evidenceRes, papersRes] = await Promise.all([
            fetch('data/contents/articles.json'),
            fetch('data/evidence.json'),
            fetch('data/papers.json')
        ]);

        allArticles = (await articlesRes.json()).articles;
        allEvidence = (await evidenceRes.json()).evidence;
        allPapers = (await papersRes.json()).papers;

        buildIndexes();
        initializeUI();
        renderSidebar();
        handleHashChange();
    } catch (error) {
        console.error('Error loading data:', error);
        document.getElementById('content-area').innerHTML =
            '<div class="welcome-screen"><p style="color:#a04848;">データの読み込みに失敗しました。<br>ローカルサーバー経由でアクセスしてください（例: <code>python -m http.server</code>）。</p></div>';
    }
}

// ===================================
// Build Lookup Indexes
// ===================================
function buildIndexes() {
    allEvidence.forEach(ev => { evidenceMap[ev.id] = ev; });
    allPapers.forEach(p => { paperMap[p.id] = p; });

    allArticles.forEach(article => {
        articleMap[article.id] = article;
        titleToIdMap[article.title] = article.id;

        (article.tags || []).forEach(tag => {
            if (!tagToArticleMap[tag]) tagToArticleMap[tag] = [];
            tagToArticleMap[tag].push(article.id);
        });
    });

    // バックリンクを計算
    allArticles.forEach(article => {
        const linksFound = new Set();

        // related フィールドから明示的なリンク
        (article.related || []).forEach(relId => linksFound.add(relId));

        // 本文中の [[wiki-link]] からタイトルマッチを抽出
        article.sections.forEach(sec => {
            const matches = sec.content.matchAll(/\[\[([^\]]+)\]\]/g);
            for (const m of matches) {
                const targetId = titleToIdMap[m[1]];
                if (targetId && targetId !== article.id) linksFound.add(targetId);
            }
        });

        linksFound.forEach(targetId => {
            if (!backlinksMap[targetId]) backlinksMap[targetId] = [];
            if (!backlinksMap[targetId].includes(article.id)) {
                backlinksMap[targetId].push(article.id);
            }
        });
    });
}

// ===================================
// UI Initialization
// ===================================
function initializeUI() {
    // モーダル close
    document.querySelector('.modal-close').addEventListener('click', closeModal);
    document.getElementById('evidence-modal').addEventListener('click', e => {
        if (e.target === e.currentTarget) closeModal();
    });
    document.addEventListener('keydown', e => {
        if (e.key === 'Escape') closeModal();
    });

    // 検索
    const searchInput = document.getElementById('search-input');
    searchInput.addEventListener('input', () => renderSidebar());

    // サイドバートグル（モバイル）
    document.getElementById('sidebar-toggle').addEventListener('click', () => {
        document.getElementById('sidebar-left').classList.toggle('open');
    });

    // ハッシュ変更でルーティング
    window.addEventListener('hashchange', handleHashChange);
}

// ===================================
// Routing
// ===================================
function handleHashChange() {
    const hash = window.location.hash.slice(1);

    if (hash.startsWith('article/')) {
        const id = hash.slice('article/'.length);
        if (articleMap[id]) {
            renderArticle(id);
            return;
        }
    }

    if (hash.startsWith('tag/')) {
        const tag = decodeURIComponent(hash.slice('tag/'.length));
        activeTagFilter = tag;
        renderSidebar();
        renderTagView(tag);
        return;
    }

    activeTagFilter = null;
    renderSidebar();
    renderWelcome();
}

function navigateTo(hash) {
    window.location.hash = hash;
}

// ===================================
// Sidebar Rendering
// ===================================
function renderSidebar() {
    renderPageTree();
    renderTagCloud();
}

function renderPageTree() {
    const searchQuery = (document.getElementById('search-input').value || '').toLowerCase();

    const filtered = allArticles.filter(a => {
        if (!searchQuery) return true;
        const inTags = (a.tags || []).some(t => t.toLowerCase().includes(searchQuery));
        return a.title.toLowerCase().includes(searchQuery)
            || a.description.toLowerCase().includes(searchQuery)
            || inTags;
    });

    // カテゴリでグループ化
    const groups = {
        western: filtered.filter(a => a.category === 'western'),
        eastern: filtered.filter(a => a.category === 'eastern')
    };

    const groupLabels = {
        western: '西洋医学 / Western',
        eastern: '東洋医学 / Eastern'
    };

    const tree = document.getElementById('page-tree');
    tree.innerHTML = Object.keys(groups).map(cat => {
        const items = groups[cat];
        if (items.length === 0) return '';

        const isOpen = items.some(a => a.id === currentArticleId) || searchQuery;
        const children = items.map(a => `
            <a class="tree-page ${a.id === currentArticleId ? 'active' : ''}"
               href="#article/${a.id}">${escapeHtml(a.title)}</a>
        `).join('');

        return `
            <div class="tree-category ${isOpen ? 'open' : 'open'}">
                <div class="tree-category-label">${groupLabels[cat]}</div>
                <div class="tree-children">${children}</div>
            </div>
        `;
    }).join('');

    // カテゴリの開閉
    tree.querySelectorAll('.tree-category-label').forEach(label => {
        label.addEventListener('click', () => {
            label.parentElement.classList.toggle('open');
        });
    });
}

function renderTagCloud() {
    const cloud = document.getElementById('tag-cloud');
    const tagCounts = Object.entries(tagToArticleMap)
        .map(([tag, ids]) => ({ tag, count: ids.length }))
        .sort((a, b) => b.count - a.count);

    cloud.innerHTML = tagCounts.map(({ tag, count }) => `
        <span class="tag-chip ${activeTagFilter === tag ? 'active' : ''}"
              data-tag="${escapeHtml(tag)}">${escapeHtml(tag)} <span style="opacity:.6;">${count}</span></span>
    `).join('');

    cloud.querySelectorAll('.tag-chip').forEach(chip => {
        chip.addEventListener('click', () => {
            const tag = chip.dataset.tag;
            navigateTo(`tag/${encodeURIComponent(tag)}`);
        });
    });
}

// ===================================
// Welcome Screen
// ===================================
function renderWelcome() {
    currentArticleId = null;

    document.getElementById('content-area').innerHTML = `
        <div class="welcome-screen">
            <h1>冷えのデータベース</h1>
            <p>東洋医学と西洋医学の両面から、生活習慣・衣類による冷え対策を集めたエビデンスベースのナレッジベース。</p>
            <p>左のサイドバーからページを選択するか、タグから関連トピックを探索してください。</p>

            <div class="welcome-stats">
                <div class="welcome-stat">
                    <span class="welcome-stat-num">${allArticles.length}</span>
                    <span class="welcome-stat-label">Pages</span>
                </div>
                <div class="welcome-stat">
                    <span class="welcome-stat-num">${Object.keys(tagToArticleMap).length}</span>
                    <span class="welcome-stat-label">Tags</span>
                </div>
                <div class="welcome-stat">
                    <span class="welcome-stat-num">${allEvidence.length}</span>
                    <span class="welcome-stat-label">Evidence</span>
                </div>
                <div class="welcome-stat">
                    <span class="welcome-stat-num">${allPapers.length}</span>
                    <span class="welcome-stat-label">Papers</span>
                </div>
            </div>
        </div>
    `;

    clearRightSidebar();
}

// ===================================
// Article View
// ===================================
function renderArticle(id) {
    const article = articleMap[id];
    if (!article) {
        renderWelcome();
        return;
    }

    currentArticleId = id;
    activeTagFilter = null;

    const categoryLabel = article.category === 'western' ? 'Western 西洋医学' : 'Eastern 東洋医学';
    const subcategoryLabel = article.subcategory === 'muscle' ? '筋肉系' : '内臓系';

    const sectionsHtml = article.sections.map((section, idx) => {
        const sectionId = `section-${idx}`;
        const evidenceHtml = section.evidence.map(evId => {
            const ev = evidenceMap[evId];
            const label = ev ? evidenceTypeLabel(ev.type) : evId;
            return `<span class="evidence-item" data-evidence="${evId}">${label}</span>`;
        }).join('');

        return `
            <div class="article-section" id="${sectionId}">
                <h2>${escapeHtml(section.heading)}</h2>
                <p class="section-content">${parseInlineLinks(section.content)}</p>
                ${evidenceHtml ? `
                    <div class="evidence-list">
                        <span class="evidence-label">Evidence</span>
                        ${evidenceHtml}
                    </div>
                ` : ''}
            </div>
        `;
    }).join('');

    document.getElementById('content-area').innerHTML = `
        <div class="article-view">
            <div class="article-breadcrumb">
                ${categoryLabel}<span>/</span>${subcategoryLabel}
            </div>
            <h1 class="article-title">${escapeHtml(article.title)}</h1>
            <div class="article-meta">
                <span class="meta-badge ${article.category}">${article.category === 'western' ? 'Western' : 'Eastern'}</span>
                <span class="meta-badge">${article.subcategory === 'muscle' ? 'Muscle' : 'Organ'}</span>
            </div>
            <p class="article-description">${escapeHtml(article.description)}</p>
            ${sectionsHtml}
        </div>
    `;

    bindWikiLinks();
    bindEvidenceItems();

    renderTOC(article);
    renderRelated(article);
    renderBacklinks(article);
    renderPageTags(article);

    renderSidebar(); // active状態を更新

    // スクロール位置をリセット
    document.querySelector('.main-content').scrollTop = 0;
}

// ===================================
// Tag View — タグでフィルタしたページ一覧
// ===================================
function renderTagView(tag) {
    currentArticleId = null;
    const articles = (tagToArticleMap[tag] || []).map(id => articleMap[id]);

    const list = articles.map(a => `
        <a class="related-item" href="#article/${a.id}" style="display:block; margin-bottom:12px;">
            <div class="related-item-title">${escapeHtml(a.title)}</div>
            <div class="related-item-meta">${a.category === 'western' ? 'Western' : 'Eastern'} · ${a.subcategory === 'muscle' ? 'Muscle' : 'Organ'}</div>
        </a>
    `).join('');

    document.getElementById('content-area').innerHTML = `
        <div class="article-view">
            <div class="article-breadcrumb">Tag</div>
            <h1 class="article-title">#${escapeHtml(tag)}</h1>
            <p class="article-description">このタグが付いたページ一覧（${articles.length}件）</p>
            ${list || '<p style="color:#888;">該当するページがありません。</p>'}
        </div>
    `;

    clearRightSidebar();
}

// ===================================
// Inline Wiki-link Parser
// ===================================
function parseInlineLinks(text) {
    const escaped = escapeHtml(text);
    return escaped.replace(/\[\[([^\]]+)\]\]/g, (match, term) => {
        const targetId = titleToIdMap[term];
        if (targetId) {
            return `<a class="wiki-link" href="#article/${targetId}" data-link="${term}">${term}</a>`;
        }
        return `<span class="wiki-link broken" title="ページがまだ存在しません">${term}</span>`;
    });
}

function bindWikiLinks() {
    // hrefのデフォルト挙動でルーティングが動くため、追加バインドは不要
}

function bindEvidenceItems() {
    document.querySelectorAll('.evidence-item').forEach(item => {
        item.addEventListener('click', () => showEvidenceModal(item.dataset.evidence));
    });
}

// ===================================
// Right Sidebar Sections
// ===================================
function renderTOC(article) {
    const toc = document.getElementById('toc');
    toc.innerHTML = article.sections.map((sec, idx) =>
        `<a class="toc-item" data-target="section-${idx}">${escapeHtml(sec.heading)}</a>`
    ).join('');

    toc.querySelectorAll('.toc-item').forEach(item => {
        item.addEventListener('click', () => {
            const target = document.getElementById(item.dataset.target);
            if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
    });
}

function renderRelated(article) {
    const list = document.getElementById('related-list');
    const relatedIds = article.related || [];

    if (relatedIds.length === 0) {
        list.innerHTML = '<div class="empty-state">関連ページはありません</div>';
        return;
    }

    list.innerHTML = relatedIds.map(rid => {
        const a = articleMap[rid];
        if (!a) return '';
        return `
            <a class="related-item" href="#article/${a.id}">
                <div class="related-item-title">${escapeHtml(a.title)}</div>
                <div class="related-item-meta">${a.category === 'western' ? 'Western' : 'Eastern'}</div>
            </a>
        `;
    }).join('');
}

function renderBacklinks(article) {
    const list = document.getElementById('backlinks-list');
    const ids = backlinksMap[article.id] || [];

    if (ids.length === 0) {
        list.innerHTML = '<div class="empty-state">このページへのリンクはまだありません</div>';
        return;
    }

    list.innerHTML = ids.map(id => {
        const a = articleMap[id];
        if (!a) return '';
        return `
            <a class="backlink-item" href="#article/${a.id}">
                <div class="backlink-item-title">${escapeHtml(a.title)}</div>
                <div class="backlink-item-meta">${a.category === 'western' ? 'Western' : 'Eastern'}</div>
            </a>
        `;
    }).join('');
}

function renderPageTags(article) {
    const tags = article.tags || [];
    const container = document.getElementById('page-tags');

    if (tags.length === 0) {
        container.innerHTML = '<div class="empty-state">タグなし</div>';
        return;
    }

    container.innerHTML = tags.map(t =>
        `<span class="tag-chip" data-tag="${escapeHtml(t)}">${escapeHtml(t)}</span>`
    ).join('');

    container.querySelectorAll('.tag-chip').forEach(chip => {
        chip.addEventListener('click', () => navigateTo(`tag/${encodeURIComponent(chip.dataset.tag)}`));
    });
}

function clearRightSidebar() {
    document.getElementById('toc').innerHTML = '<div class="empty-state">ページを選択してください</div>';
    document.getElementById('related-list').innerHTML = '<div class="empty-state">—</div>';
    document.getElementById('backlinks-list').innerHTML = '<div class="empty-state">—</div>';
    document.getElementById('page-tags').innerHTML = '<div class="empty-state">—</div>';
}

// ===================================
// Evidence Modal
// ===================================
function showEvidenceModal(evidenceId) {
    const evidence = evidenceMap[evidenceId];
    if (!evidence) return;
    const paper = paperMap[evidence.paper_id];

    const typeLabel = {
        'experiment': 'Experiment / 実験研究',
        'review': 'Systematic Review / 体系的レビュー',
        'clinical_trial': 'Clinical Trial / 臨床試験'
    }[evidence.type];

    let experimentHtml = '';
    if (evidence.experiment_level) {
        const { sample_size, methodology, confidence } = evidence.experiment_level;
        const confLabel = confidence === 'high' ? '高' : confidence === 'medium' ? '中' : '低';
        experimentHtml = `
            <div class="evidence-meta">
                <p><strong>サンプルサイズ</strong> &mdash; ${sample_size ? sample_size + ' 名' : 'メタアナリシス'}</p>
                <p><strong>方法論</strong> &mdash; ${escapeHtml(methodology)}</p>
                <p><strong>信頼度</strong> &mdash; <span class="confidence-${confidence}">${confLabel}</span></p>
            </div>
        `;
    }

    let paperHtml = '';
    if (paper) {
        const doiUrl = paper.doi ? `https://doi.org/${paper.doi}` : paper.url;
        paperHtml = `
            <h3>Reference</h3>
            <div class="evidence-meta">
                <p><strong>${escapeHtml(paper.title)}</strong>${paper.verified ? '<span class="verified-tag">VERIFIED</span>' : ''}</p>
                <p>${escapeHtml(paper.authors.join(', '))}</p>
                <p>${escapeHtml(paper.journal)} (${paper.year})</p>
            </div>
            <a href="${doiUrl}" target="_blank" rel="noopener" class="paper-link">VIEW PAPER &rarr;</a>
        `;
    }

    document.getElementById('evidence-detail').innerHTML = `
        <h2>${escapeHtml(evidence.title)}</h2>
        <p style="color:#888; font-size:0.72rem; letter-spacing:0.15em; text-transform:uppercase; margin-bottom:14px;">${typeLabel}</p>

        <h3>Conclusion</h3>
        <p>${escapeHtml(evidence.conclusion)}</p>

        <h3>Experiment Detail</h3>
        ${experimentHtml}
        ${paperHtml}
    `;

    document.getElementById('evidence-modal').classList.remove('hidden');
}

function closeModal() {
    document.getElementById('evidence-modal').classList.add('hidden');
}

// ===================================
// Utilities
// ===================================
function evidenceTypeLabel(type) {
    return {
        'experiment': '実験研究',
        'review': 'レビュー',
        'clinical_trial': '臨床試験'
    }[type] || type;
}

function escapeHtml(str) {
    if (str == null) return '';
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#039;');
}

// ===================================
// Expose for chat.js integration
// ===================================
window.showEvidenceModal = showEvidenceModal;

// ===================================
// Initialize
// ===================================
document.addEventListener('DOMContentLoaded', loadData);
