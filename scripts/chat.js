// ===================================
// Cold Sensitivity Database — Chat UI
// SSE streaming + reference linking
// ===================================

(function () {
    const fab = document.getElementById('chat-fab');
    const win = document.getElementById('chat-window');
    const closeBtn = document.getElementById('chat-close');
    const messagesEl = document.getElementById('chat-messages');
    const form = document.getElementById('chat-form');
    const input = document.getElementById('chat-input');
    const sendBtn = document.getElementById('chat-send');

    const conversation = []; // { role, content }
    let isStreaming = false;

    // ===================================
    // UI Toggle
    // ===================================
    fab.addEventListener('click', () => {
        const opening = win.classList.contains('hidden');
        win.classList.toggle('hidden');
        fab.classList.toggle('open', opening);
        if (opening) setTimeout(() => input.focus(), 100);
    });

    closeBtn.addEventListener('click', () => {
        win.classList.add('hidden');
        fab.classList.remove('open');
    });

    // Suggestion chips
    document.querySelectorAll('.chat-suggestion').forEach(btn => {
        btn.addEventListener('click', () => {
            input.value = btn.dataset.q;
            form.dispatchEvent(new Event('submit'));
        });
    });

    // ===================================
    // Submit
    // ===================================
    form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (isStreaming) return;
        const text = input.value.trim();
        if (!text) return;

        // Remove welcome screen on first message
        const welcome = messagesEl.querySelector('.chat-welcome');
        if (welcome) welcome.remove();

        appendUserMessage(text);
        conversation.push({ role: 'user', content: text });
        input.value = '';

        await streamReply();
    });

    // Enter to send (Shift+Enter for newline)
    input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            form.dispatchEvent(new Event('submit'));
        }
    });

    // ===================================
    // Render User Message
    // ===================================
    function appendUserMessage(text) {
        const wrap = document.createElement('div');
        wrap.className = 'chat-msg chat-msg-user';
        const bubble = document.createElement('div');
        bubble.className = 'chat-msg-bubble';
        bubble.textContent = text;
        wrap.appendChild(bubble);
        messagesEl.appendChild(wrap);
        scrollToBottom();
    }

    // ===================================
    // Render Assistant Message (incremental)
    // ===================================
    function appendAssistantBubble() {
        const wrap = document.createElement('div');
        wrap.className = 'chat-msg chat-msg-assistant';
        const bubble = document.createElement('div');
        bubble.className = 'chat-msg-bubble';

        // Typing indicator
        const typing = document.createElement('div');
        typing.className = 'chat-typing';
        typing.innerHTML = '<span class="chat-typing-dot"></span><span class="chat-typing-dot"></span><span class="chat-typing-dot"></span>';
        bubble.appendChild(typing);

        wrap.appendChild(bubble);
        messagesEl.appendChild(wrap);
        scrollToBottom();
        return { wrap, bubble, typing };
    }

    // ===================================
    // SSE Stream Receive
    // ===================================
    async function streamReply() {
        isStreaming = true;
        sendBtn.disabled = true;
        input.disabled = true;

        const { bubble, typing } = appendAssistantBubble();
        let fullText = '';
        let typingRemoved = false;

        try {
            const res = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ messages: conversation }),
            });

            if (!res.ok) {
                throw new Error(`Server returned ${res.status}`);
            }

            const reader = res.body.getReader();
            const decoder = new TextDecoder();
            let buf = '';

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buf += decoder.decode(value, { stream: true });
                const events = buf.split('\n\n');
                buf = events.pop() || '';

                for (const block of events) {
                    if (!block.trim()) continue;
                    const ev = parseSSE(block);
                    if (!ev) continue;

                    if (ev.event === 'delta') {
                        if (!typingRemoved) {
                            typing.remove();
                            typingRemoved = true;
                        }
                        fullText += ev.data.text || '';
                        bubble.innerHTML = renderMessage(fullText);
                        scrollToBottom();
                    } else if (ev.event === 'done') {
                        if (!typingRemoved) typing.remove();
                        bubble.innerHTML = renderMessage(fullText);
                        bindRefLinks(bubble);
                        conversation.push({ role: 'assistant', content: fullText });

                        // Show usage stats in console (debug)
                        if (ev.data.usage) {
                            console.log('[chat] tokens:', ev.data.usage);
                        }
                    } else if (ev.event === 'error') {
                        if (!typingRemoved) typing.remove();
                        showError(bubble, ev.data.message || 'エラーが発生しました');
                    }
                }
            }
        } catch (err) {
            console.error(err);
            if (!typingRemoved) typing.remove();
            showError(bubble, `通信エラー: ${err.message}`);
        } finally {
            isStreaming = false;
            sendBtn.disabled = false;
            input.disabled = false;
            input.focus();
        }
    }

    // ===================================
    // Parse a single SSE block
    // ===================================
    function parseSSE(block) {
        const lines = block.split('\n');
        let event = null, dataStr = '';
        for (const line of lines) {
            if (line.startsWith('event: ')) event = line.slice(7).trim();
            else if (line.startsWith('data: ')) dataStr += line.slice(6);
        }
        if (!event) return null;
        try {
            return { event, data: JSON.parse(dataStr) };
        } catch {
            return { event, data: {} };
        }
    }

    // ===================================
    // Render message — escape + link references
    // ===================================
    function renderMessage(text) {
        const escaped = escapeHtml(text);

        // Convert [article-xxx], [evidence-xxx], [paper-xxx] to clickable refs
        return escaped.replace(
            /\[(article-[a-z0-9-]+|evidence-[a-z0-9-]+|paper-[a-z0-9-]+)\]/g,
            (match, id) => `<a href="#" class="ref-link" data-ref="${id}">${id}</a>`
        ).replace(/\n/g, '<br>');
    }

    function bindRefLinks(scope) {
        scope.querySelectorAll('.ref-link').forEach(link => {
            link.addEventListener('click', (e) => {
                e.preventDefault();
                const id = link.dataset.ref;
                handleRefClick(id);
            });
        });
    }

    function handleRefClick(id) {
        if (id.startsWith('article-')) {
            window.location.hash = `article/${id}`;
        } else if (id.startsWith('evidence-')) {
            // Trigger evidence modal via app.js
            if (window.evidenceMap && window.evidenceMap[id]) {
                document.dispatchEvent(new CustomEvent('show-evidence', { detail: { id } }));
                // Fallback: directly call the function if available
                if (typeof showEvidenceModal === 'function') showEvidenceModal(id);
            }
        } else if (id.startsWith('paper-')) {
            // Find evidence linked to this paper, or alert
            console.log(`Paper reference: ${id}`);
        }
    }

    function showError(bubble, msg) {
        bubble.innerHTML = `<div class="chat-error">⚠ ${escapeHtml(msg)}</div>`;
    }

    function scrollToBottom() {
        messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function escapeHtml(str) {
        return String(str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }
})();
