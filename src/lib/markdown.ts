/**
 * Small, dependency-free Markdown renderer for card descriptions.
 * Raw HTML is always escaped, and links are limited to safe schemes.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeUrl(raw: string): boolean {
  const url = raw.replace(/&amp;/g, '&').trim();
  if (!url) return false;
  if (/^(https?:|mailto:)/i.test(url)) return true;
  if (/^(\/(?!\/)|#|\.\/|\.\.\/)/.test(url)) return true;
  return false;
}

function renderInline(raw: string): string {
  const codeSpans: string[] = [];
  let text = raw.replace(/`([^`\n]+)`/g, (_match, code: string) => {
    const index = codeSpans.length;
    codeSpans.push(`<code>${escapeHtml(code)}</code>`);
    return `\u0000CODE${index}\u0000`;
  });

  text = escapeHtml(text);

  // Links: [label](url). Unsafe schemes render as plain text.
  text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_match, label: string, url: string) => {
    if (!isSafeUrl(url)) return label;
    return `<a href="${url}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  // Bold then italic. Underscore emphasis only at word boundaries.
  text = text.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
  text = text.replace(/__([^_\n]+)__/g, '<strong>$1</strong>');
  text = text.replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
  text = text.replace(/(^|[\s(])_([^_\n]+)_(?=$|[\s).,!?:;])/g, '$1<em>$2</em>');

  text = text.replace(/\u0000CODE(\d+)\u0000/g, (_match, index: string) => codeSpans[Number(index)] ?? '');
  return text;
}

const HEADING_RE = /^(#{1,6})\s+(.*)$/;
const UL_RE = /^\s*[-*+]\s+(.*)$/;
const OL_RE = /^\s*\d+[.)]\s+(.*)$/;
const QUOTE_RE = /^\s*>\s?(.*)$/;
const FENCE_RE = /^\s*```(.*)$/;

/** Renders Markdown to sanitised HTML. Raw HTML never executes. */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n?/g, '\n').split('\n');
  const html: string[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];

    if (!line.trim()) {
      index += 1;
      continue;
    }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      if (index < lines.length) index += 1;
      html.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      html.push(`<h${level}>${renderInline(heading[2].trim())}</h${level}>`);
      index += 1;
      continue;
    }

    if (UL_RE.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = UL_RE.exec(lines[index]);
        if (!match) break;
        items.push(`<li>${renderInline(match[1].trim())}</li>`);
        index += 1;
      }
      html.push(`<ul>${items.join('')}</ul>`);
      continue;
    }

    if (OL_RE.test(line)) {
      const items: string[] = [];
      while (index < lines.length) {
        const match = OL_RE.exec(lines[index]);
        if (!match) break;
        items.push(`<li>${renderInline(match[1].trim())}</li>`);
        index += 1;
      }
      html.push(`<ol>${items.join('')}</ol>`);
      continue;
    }

    if (QUOTE_RE.test(line)) {
      const quote: string[] = [];
      while (index < lines.length) {
        const match = QUOTE_RE.exec(lines[index]);
        if (!match) break;
        quote.push(renderInline(match[1].trim()));
        index += 1;
      }
      html.push(`<blockquote>${quote.join('<br>')}</blockquote>`);
      continue;
    }

    const paragraph: string[] = [];
    while (
      index < lines.length &&
      lines[index].trim() &&
      !FENCE_RE.test(lines[index]) &&
      !HEADING_RE.test(lines[index]) &&
      !UL_RE.test(lines[index]) &&
      !OL_RE.test(lines[index]) &&
      !QUOTE_RE.test(lines[index])
    ) {
      paragraph.push(renderInline(lines[index].trim()));
      index += 1;
    }
    html.push(`<p>${paragraph.join('<br>')}</p>`);
  }

  return html.join('\n');
}

/** Plain text version for search snippets and previews. */
export function markdownToPlainText(source: string): string {
  return source
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/^\s*\d+[.)]\s+/gm, '')
    .replace(/^\s*>\s?/gm, '')
    .replace(/[*_~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
