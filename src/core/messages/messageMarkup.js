import { escapeHtml } from './messageDecorator.js';

/**
 * Protects Markdown code before the HTML parser sees it. Raw HTML regions and
 * attributes are opaque, so backticks in CSS, SVG and existing code stay intact.
 */
export function prepareMessageHtml(text = '') {
  const tokens = /<!--[\s\S]*?(?:-->|$)|<(pre|code|style|script|textarea|svg)\b(?:"[^"]*"|'[^']*'|[^'">])*?>[\s\S]*?<\/\1\s*>|<\/?[a-zA-Z][\w:-]*(?:"[^"]*"|'[^']*'|[^'">])*>|(`{3,}|~{3,})([^\r\n`~]*)\r?\n([\s\S]*?)(?:\r?\n[ \t]*\2(?![`~])|$)|(`+)([^\r\n]*?)\5(?!`)/gi;
  return String(text).replace(tokens, (full, rawTag, fence, info, code, inlineFence, inlineCode) => {
    if (rawTag || full.startsWith('<')) return full;
    if (fence) {
      const language = (info.trim().split(/\s+/)[0] || 'text').replace(/[^a-zA-Z0-9_+-]/g, '');
      return `<pre class="bb-decorator-codeblock__pre"><code class="language-${language}">${escapeHtml(code)}</code></pre>`;
    }
    if (inlineFence) {
      return `<code class="bb-decorator-inline-code">${escapeHtml(inlineCode)}</code>`;
    }
    return full;
  });
}