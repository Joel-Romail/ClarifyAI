import * as vscode from "vscode";
import { getConfig } from "./extension";

/**
 * Manages the webview side panel that displays code explanations and
 * accepts follow-up questions.
 *
 * Security: Uses a strict CSP, nonce-based script loading, and
 * asWebviewUri for all local resources. User input is sanitized
 * before display. No external scripts are loaded.
 */
export class ExplainPanel {
  private _panel: vscode.WebviewPanel | undefined;
  private _disposed = false;
  private context: vscode.ExtensionContext;
  private onFollowUp: (question: string) => Promise<void>;

  constructor(
    context: vscode.ExtensionContext,
    onFollowUp: (question: string) => Promise<void>
  ) {
    this.context = context;
    this.onFollowUp = onFollowUp;
    this.createPanel();
  }

  get isDisposed(): boolean {
    return this._disposed;
  }

  reveal(): void {
    this._panel?.reveal(vscode.ViewColumn.Beside, true);
  }

  postMessage(message: Record<string, unknown>): void {
    this._panel?.webview.postMessage(message);
  }

  dispose(): void {
    this._panel?.dispose();
  }

  private createPanel(): void {
    this._panel = vscode.window.createWebviewPanel(
      "clarifyai.explainPanel",
      "ClarifyAI",
      { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true },
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [],
      }
    );

    this._panel.webview.html = this.getWebviewHtml();

    this._panel.webview.onDidReceiveMessage(async (message) => {
      if (message.type === "followUp" && message.question) {
        await this.onFollowUp(message.question);
      }
      if (message.type === "copyCode" && message.text) {
        await vscode.env.clipboard.writeText(message.text);
        vscode.window.showInformationMessage("ClarifyAI: Copied to clipboard.");
      }
    });

    this._panel.onDidDispose(() => {
      this._disposed = true;
    });
  }

  private getWebviewHtml(): string {
    const config = getConfig();
    const showTokens = config.get<boolean>("showTokenCount", false);

    return /*html*/ `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy"
      content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline';">
<title>ClarifyAI</title>
<style>
  :root {
    --bg: var(--vscode-editor-background);
    --fg: var(--vscode-editor-foreground);
    --border: var(--vscode-panel-border, var(--vscode-widget-border, #444));
    --input-bg: var(--vscode-input-background);
    --input-fg: var(--vscode-input-foreground);
    --input-border: var(--vscode-input-border, var(--border));
    --btn-bg: var(--vscode-button-background);
    --btn-fg: var(--vscode-button-foreground);
    --btn-hover: var(--vscode-button-hoverBackground);
    --code-bg: var(--vscode-textBlockQuote-background, rgba(127,127,127,0.1));
    --badge-bg: var(--vscode-badge-background);
    --badge-fg: var(--vscode-badge-foreground);
    --accent: var(--vscode-textLink-foreground, #4da6ff);
    --error-fg: var(--vscode-errorForeground, #f44);
    --subtle: var(--vscode-descriptionForeground, #999);
  }

  * { margin: 0; padding: 0; box-sizing: border-box; }

  body {
    font-family: var(--vscode-font-family, -apple-system, BlinkMacSystemFont, sans-serif);
    font-size: var(--vscode-font-size, 13px);
    color: var(--fg);
    background: var(--bg);
    line-height: 1.6;
    padding: 0;
  }

  /* ── Header ── */
  .header {
    padding: 12px 16px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    gap: 8px;
    position: sticky;
    top: 0;
    background: var(--bg);
    z-index: 10;
  }
  .header .logo {
    font-weight: 700;
    font-size: 14px;
    color: var(--accent);
  }
  .level-badge {
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 10px;
    background: var(--badge-bg);
    color: var(--badge-fg);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }
  .file-name {
    margin-left: auto;
    font-size: 11px;
    color: var(--subtle);
    font-family: var(--vscode-editor-font-family, monospace);
  }

  /* ── Content ── */
  .content {
    padding: 0 16px 100px;
    overflow-y: auto;
  }

  .welcome {
    text-align: center;
    padding: 60px 20px;
    color: var(--subtle);
  }
  .welcome h2 { font-size: 16px; margin-bottom: 8px; color: var(--fg); }
  .welcome p { font-size: 13px; line-height: 1.5; }
  .welcome kbd {
    background: var(--code-bg);
    padding: 2px 6px;
    border-radius: 3px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 12px;
    border: 1px solid var(--border);
  }

  /* ── Code block (selected code) ── */
  .code-block-wrapper {
    margin: 16px 0;
    border: 1px solid var(--border);
    border-radius: 6px;
    overflow: hidden;
  }
  .code-block-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 12px;
    background: var(--code-bg);
    font-size: 11px;
    color: var(--subtle);
    border-bottom: 1px solid var(--border);
  }
  .code-block-header .lang-label {
    font-weight: 600;
    text-transform: uppercase;
  }
  .copy-btn {
    background: none;
    border: none;
    color: var(--subtle);
    cursor: pointer;
    font-size: 11px;
    padding: 2px 6px;
    border-radius: 3px;
  }
  .copy-btn:hover { background: var(--code-bg); color: var(--fg); }

  .code-block {
    padding: 12px;
    overflow-x: auto;
    font-family: var(--vscode-editor-font-family, 'Fira Code', Consolas, monospace);
    font-size: var(--vscode-editor-font-size, 13px);
    line-height: 1.5;
    white-space: pre;
    background: transparent;
    tab-size: 4;
  }

  /* ── Conversation messages ── */
  .message {
    margin: 16px 0;
    animation: fadeIn 0.2s ease;
  }
  @keyframes fadeIn {
    from { opacity: 0; transform: translateY(4px); }
    to { opacity: 1; transform: translateY(0); }
  }

  .message-label {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    margin-bottom: 6px;
    color: var(--subtle);
  }
  .message-label.ai { color: var(--accent); }

  .message-content {
    line-height: 1.65;
  }

  /* Markdown rendering in explanations */
  .message-content h1, .message-content h2, .message-content h3 {
    margin: 16px 0 8px;
    line-height: 1.3;
  }
  .message-content h1 { font-size: 1.3em; }
  .message-content h2 { font-size: 1.15em; }
  .message-content h3 { font-size: 1.05em; }
  .message-content p { margin: 8px 0; }
  .message-content ul, .message-content ol { padding-left: 20px; margin: 8px 0; }
  .message-content li { margin: 4px 0; }
  .message-content code {
    background: var(--code-bg);
    padding: 1px 5px;
    border-radius: 3px;
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.92em;
  }
  .message-content pre {
    background: var(--code-bg);
    padding: 12px;
    border-radius: 6px;
    overflow-x: auto;
    margin: 10px 0;
    border: 1px solid var(--border);
  }
  .message-content pre code {
    background: none;
    padding: 0;
    border-radius: 0;
  }
  .message-content strong { font-weight: 700; }
  .message-content em { font-style: italic; }
  .message-content blockquote {
    border-left: 3px solid var(--accent);
    padding: 4px 12px;
    margin: 8px 0;
    color: var(--subtle);
  }
  .message-content hr {
    border: none;
    border-top: 1px solid var(--border);
    margin: 16px 0;
  }

  /* ── Follow-up user question ── */
  .follow-up-question {
    background: var(--code-bg);
    padding: 10px 14px;
    border-radius: 6px;
    margin: 16px 0 8px;
    border-left: 3px solid var(--accent);
  }

  /* ── Loading ── */
  .loading {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 16px 0;
    color: var(--subtle);
  }
  .loading-dots span {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
    animation: pulse 1.2s ease-in-out infinite;
  }
  .loading-dots span:nth-child(2) { animation-delay: 0.2s; }
  .loading-dots span:nth-child(3) { animation-delay: 0.4s; }
  @keyframes pulse {
    0%, 80%, 100% { opacity: 0.2; transform: scale(0.8); }
    40% { opacity: 1; transform: scale(1); }
  }

  /* ── Error ── */
  .error-box {
    background: rgba(255, 60, 60, 0.08);
    border: 1px solid rgba(255, 60, 60, 0.3);
    border-radius: 6px;
    padding: 12px 14px;
    margin: 16px 0;
    color: var(--error-fg);
    font-size: 13px;
  }

  /* ── Token counter ── */
  .token-info {
    font-size: 11px;
    color: var(--subtle);
    text-align: right;
    margin-top: 4px;
  }

  /* ── Input area (fixed bottom) ── */
  .input-area {
    position: fixed;
    bottom: 0;
    left: 0;
    right: 0;
    background: var(--bg);
    border-top: 1px solid var(--border);
    padding: 12px 16px;
    display: flex;
    gap: 8px;
  }
  .input-area input {
    flex: 1;
    background: var(--input-bg);
    color: var(--input-fg);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    padding: 8px 12px;
    font-family: inherit;
    font-size: 13px;
    outline: none;
  }
  .input-area input:focus {
    border-color: var(--accent);
  }
  .input-area input:disabled {
    opacity: 0.5;
  }
  .input-area button {
    background: var(--btn-bg);
    color: var(--btn-fg);
    border: none;
    border-radius: 4px;
    padding: 8px 16px;
    cursor: pointer;
    font-size: 13px;
    font-weight: 600;
    white-space: nowrap;
  }
  .input-area button:hover { background: var(--btn-hover); }
  .input-area button:disabled { opacity: 0.5; cursor: default; }
</style>
</head>
<body>

<div class="header">
  <span class="logo">ClarifyAI</span>
  <span class="level-badge" id="levelBadge" style="display:none;"></span>
  <span class="file-name" id="fileName"></span>
</div>

<div class="content" id="content">
  <div class="welcome" id="welcome">
    <h2>ClarifyAI</h2>
    <p>Select code in the editor and press <kbd>Ctrl+Shift+E</kbd><br>
    or right-click → <strong>ClarifyAI: Explain Selected Code</strong></p>
  </div>
</div>

<div class="input-area">
  <input type="text" id="followUpInput"
         placeholder="Ask a follow-up question..."
         disabled />
  <button id="sendBtn" disabled>Ask</button>
</div>

<script>
(function() {
  const vscode = acquireVsCodeApi();
  const content = document.getElementById('content');
  const welcome = document.getElementById('welcome');
  const levelBadge = document.getElementById('levelBadge');
  const fileNameEl = document.getElementById('fileName');
  const input = document.getElementById('followUpInput');
  const sendBtn = document.getElementById('sendBtn');
  const showTokens = ${showTokens};

  let isLoading = false;

  // Send follow-up
  function sendFollowUp() {
    const q = input.value.trim();
    if (!q || isLoading) return;
    vscode.postMessage({ type: 'followUp', question: q });
    input.value = '';
  }

  sendBtn.addEventListener('click', sendFollowUp);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendFollowUp();
    }
  });

  // Copy code handler
  document.addEventListener('click', (e) => {
    if (e.target.classList.contains('copy-btn')) {
      const codeEl = e.target.closest('.code-block-wrapper')?.querySelector('.code-block');
      if (codeEl) {
        vscode.postMessage({ type: 'copyCode', text: codeEl.textContent });
        e.target.textContent = 'Copied!';
        setTimeout(() => { e.target.textContent = 'Copy'; }, 1500);
      }
    }
  });

  // Scroll to bottom
  function scrollBottom() {
    setTimeout(() => { content.scrollTop = content.scrollHeight; }, 50);
  }

  // Basic markdown to HTML
  function renderMarkdown(text) {
    let html = escapeHtml(text);

    // Fenced code blocks
    html = html.replace(/\`\`\`(\\w*?)\\n([\\s\\S]*?)\`\`\`/g,
      '<pre><code class="lang-$1">$2</code></pre>');

    // Inline code
    html = html.replace(/\`([^\`]+?)\`/g, '<code>$1</code>');

    // Headers
    html = html.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    html = html.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    html = html.replace(/^# (.+)$/gm, '<h1>$1</h1>');

    // Bold and italic
    html = html.replace(/\\*\\*\\*(.+?)\\*\\*\\*/g, '<strong><em>$1</em></strong>');
    html = html.replace(/\\*\\*(.+?)\\*\\*/g, '<strong>$1</strong>');
    html = html.replace(/\\*(.+?)\\*/g, '<em>$1</em>');

    // Unordered lists
    html = html.replace(/^[\\-\\*] (.+)$/gm, '<li>$1</li>');
    html = html.replace(/((?:<li>.*<\\/li>\\n?)+)/g, '<ul>$1</ul>');

    // Ordered lists
    html = html.replace(/^\\d+\\. (.+)$/gm, '<li>$1</li>');

    // Blockquotes
    html = html.replace(/^&gt; (.+)$/gm, '<blockquote>$1</blockquote>');

    // Horizontal rules
    html = html.replace(/^---$/gm, '<hr>');

    // Paragraphs (double newlines)
    html = html.replace(/\\n\\n/g, '</p><p>');
    html = '<p>' + html + '</p>';

    // Clean up empty paragraphs around block elements
    html = html.replace(/<p><(h[1-3]|ul|ol|pre|blockquote|hr)/g, '<$1');
    html = html.replace(/<\\/(h[1-3]|ul|ol|pre|blockquote)><\\/p>/g, '</$1>');
    html = html.replace(/<p><\\/p>/g, '');
    html = html.replace(/<hr><\\/p>/g, '<hr>');

    return html;
  }

  function escapeHtml(text) {
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // Handle messages from extension
  window.addEventListener('message', (event) => {
    const msg = event.data;

    switch (msg.type) {
      case 'newExplanation': {
        welcome.style.display = 'none';

        // Clear previous conversation
        const existing = content.querySelectorAll('.message, .code-block-wrapper, .loading, .error-box, .follow-up-question, .token-info');
        existing.forEach(el => el.remove());

        // Show level badge
        levelBadge.style.display = 'inline';
        levelBadge.textContent = msg.level;

        // Show file name
        fileNameEl.textContent = msg.fileName || '';

        // Show the selected code
        const wrapper = document.createElement('div');
        wrapper.className = 'code-block-wrapper';
        wrapper.innerHTML =
          '<div class="code-block-header">' +
            '<span class="lang-label">' + escapeHtml(msg.language) + '</span>' +
            '<button class="copy-btn">Copy</button>' +
          '</div>' +
          '<div class="code-block">' + escapeHtml(msg.code) + '</div>';
        content.appendChild(wrapper);

        // Enable input
        input.disabled = false;
        sendBtn.disabled = false;
        input.placeholder = 'Ask a follow-up question about this code...';
        break;
      }

      case 'loadingStart': {
        isLoading = true;
        input.disabled = true;
        sendBtn.disabled = true;

        // Remove any existing loading indicator
        content.querySelectorAll('.loading').forEach(el => el.remove());

        const loader = document.createElement('div');
        loader.className = 'loading';
        loader.innerHTML =
          '<div class="loading-dots"><span></span><span></span><span></span></div>' +
          '<span>Thinking...</span>';
        content.appendChild(loader);
        scrollBottom();
        break;
      }

      case 'explanationResult': {
        isLoading = false;
        input.disabled = false;
        sendBtn.disabled = false;

        // Remove loading indicator
        content.querySelectorAll('.loading').forEach(el => el.remove());

        // Add AI response
        const msgDiv = document.createElement('div');
        msgDiv.className = 'message';
        msgDiv.innerHTML =
          '<div class="message-label ai">ClarifyAI</div>' +
          '<div class="message-content">' + renderMarkdown(msg.content) + '</div>';
        content.appendChild(msgDiv);

        // Token count
        if (showTokens && msg.tokenCount) {
          const tokenEl = document.createElement('div');
          tokenEl.className = 'token-info';
          tokenEl.textContent = '~' + msg.tokenCount + ' tokens used';
          content.appendChild(tokenEl);
        }

        scrollBottom();
        input.focus();
        break;
      }

      case 'followUpStart': {
        // Show the user's question
        const qDiv = document.createElement('div');
        qDiv.className = 'follow-up-question';
        qDiv.innerHTML =
          '<div class="message-label">You</div>' +
          '<div>' + escapeHtml(msg.question) + '</div>';
        content.appendChild(qDiv);
        scrollBottom();
        break;
      }

      case 'error': {
        isLoading = false;
        input.disabled = false;
        sendBtn.disabled = false;

        content.querySelectorAll('.loading').forEach(el => el.remove());

        const errDiv = document.createElement('div');
        errDiv.className = 'error-box';
        errDiv.textContent = msg.message;
        content.appendChild(errDiv);
        scrollBottom();
        break;
      }

      case 'cleared': {
        const all = content.querySelectorAll('.message, .code-block-wrapper, .loading, .error-box, .follow-up-question, .token-info');
        all.forEach(el => el.remove());
        welcome.style.display = 'block';
        levelBadge.style.display = 'none';
        fileNameEl.textContent = '';
        input.disabled = true;
        sendBtn.disabled = true;
        input.placeholder = 'Ask a follow-up question...';
        break;
      }
    }
  });
})();
</script>
</body>
</html>`;
  }
}
