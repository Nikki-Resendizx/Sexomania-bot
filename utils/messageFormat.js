/**
 * Motor de formato unificado para textos editables de SEXOMANIA.
 * Acepta HTML, Markdown, MarkdownV2 explícito y RichMessage.
 */
const HTML_TAG = /<(?:b|strong|i|em|u|ins|s|strike|del|code|pre|a|tg-spoiler|blockquote)(?:\s|>|\/)/i;
const MARKDOWN = /(?:\*\*[^*]+\*\*|\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~|\x60[^\x60]+\x60|\[[^\]]+\]\([^)]+\))/;

function safeJson(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!(trimmed.startsWith('{') && trimmed.endsWith('}'))) return null;
  try { return JSON.parse(trimmed); } catch { return null; }
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"]/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[ch]));
}
function richBlocksToHtml(blocks) {
  return blocks.map(block => {
    if (typeof block === 'string') return escapeHtml(block);
    if (!block || typeof block !== 'object') return '';
    const content = escapeHtml(block.text ?? block.content ?? '');
    switch (String(block.type || '').toLowerCase()) {
      case 'bold': case 'strong': return '<b>' + content + '</b>';
      case 'italic': case 'em': return '<i>' + content + '</i>';
      case 'underline': return '<u>' + content + '</u>';
      case 'strike': case 'strikethrough': return '<s>' + content + '</s>';
      case 'code': return '<code>' + content + '</code>';
      case 'link': return block.url ? '<a href="' + escapeHtml(block.url) + '">' + content + '</a>' : content;
      case 'mention': return block.userId ? '<a href="tg://user?id=' + encodeURIComponent(block.userId) + '">' + content + '</a>' : content;
      case 'newline': return '\n';
      default: return content;
    }
  }).join('');
}
function normalizeRichMessage(input) {
  let value = input;
  if (typeof value === 'string') value = safeJson(value);
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value.blocks)) return { text: richBlocksToHtml(value.blocks), parse_mode: 'HTML' };
  const text = value.text ?? value.message ?? value.content;
  if (typeof text !== 'string') return null;
  const result = { text };
  if (Array.isArray(value.entities)) result.entities = value.entities;
  if (value.parse_mode || value.parseMode) result.parse_mode = value.parse_mode || value.parseMode;
  return result;
}
function detectParseMode(text, explicitMode) {
  if (explicitMode) return explicitMode;
  const value = String(text ?? '');
  if (/^\[\[(?:HTML|TELEGRAM_HTML)\]\]/i.test(value)) return 'HTML';
  if (/^\[\[MARKDOWNV2\]\]/i.test(value)) return 'MarkdownV2';
  if (/^\[\[MARKDOWN\]\]/i.test(value)) return 'Markdown';
  if (HTML_TAG.test(value)) return 'HTML';
  if (MARKDOWN.test(value)) return 'Markdown';
  return undefined;
}
function prepareMessage(input, options = {}) {
  const rich = normalizeRichMessage(input);
  let text = rich ? rich.text : String(input ?? '');
  const result = { ...options };
  if (rich?.entities) {
    result.entities = rich.entities;
    delete result.parse_mode;
  } else {
    const mode = detectParseMode(text, rich?.parse_mode || result.parse_mode);
    if (mode) result.parse_mode = mode;
    else delete result.parse_mode;
  }
  text = text.replace(/^\[\[(?:HTML|TELEGRAM_HTML|MARKDOWNV2|MARKDOWN)\]\]\s*/i, '');
  return { text, options: result };
}
module.exports = { prepareMessage, detectParseMode, normalizeRichMessage };
