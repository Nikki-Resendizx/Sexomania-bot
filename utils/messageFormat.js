/**
 * Motor de formato unificado para textos editables de SEXOMANIA.
 * Acepta HTML, Markdown, MarkdownV2 explícito y RichMessage.
 */
const HTML_TAG = /<(?:b|strong|i|em|u|ins|s|strike|del|code|pre|a|tg-spoiler|tg-emoji|blockquote)(?:\s|>|\/)/i;
const MARKDOWN = /(?:\*\*[^*]+\*\*|\*[^*\n]+\*|(?<![A-Za-z0-9_])_[^_\n]+_(?![A-Za-z0-9_])|\x60[^\x60\n]+\x60|~[^~\n]+~|\x60\x60\x60[\s\S]+?\x60\x60\x60|\[[^\]]+\]\([^)]+\))/;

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

function telegramEntitiesToHtml(text, entities = []) {
  const source = String(text ?? '');
  if (!Array.isArray(entities) || !entities.length) return source;
  const events = new Map();
  const add = (offset, event) => {
    if (!events.has(offset)) events.set(offset, []);
    events.get(offset).push(event);
  };
  const escapeAttr = value => escapeHtml(value).replace(/'/g, '&#39;');
  for (const entity of entities) {
    const start = Number(entity.offset);
    const end = start + Number(entity.length);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end > source.length || end <= start) continue;
    let open = '', close = '';
    switch (entity.type) {
      case 'bold': open = '<b>'; close = '</b>'; break;
      case 'italic': open = '<i>'; close = '</i>'; break;
      case 'underline': open = '<u>'; close = '</u>'; break;
      case 'strikethrough': open = '<s>'; close = '</s>'; break;
      case 'spoiler': open = '<tg-spoiler>'; close = '</tg-spoiler>'; break;
      case 'code': open = '<code>'; close = '</code>'; break;
      case 'pre':
        open = entity.language ? '<pre><code class="language-' + escapeAttr(entity.language) + '">' : '<pre>';
        close = entity.language ? '</code></pre>' : '</pre>';
        break;
      case 'blockquote': open = '<blockquote>'; close = '</blockquote>'; break;
      case 'expandable_blockquote': open = '<blockquote expandable>'; close = '</blockquote>'; break;
      case 'text_link':
        if (!entity.url) continue;
        open = '<a href="' + escapeAttr(entity.url) + '">'; close = '</a>'; break;
      case 'text_mention':
        if (!entity.user?.id) continue;
        open = '<a href="tg://user?id=' + Number(entity.user.id) + '">'; close = '</a>'; break;
      case 'url':
        { const url = source.slice(start, end); open = '<a href="' + escapeAttr(url) + '">'; close = '</a>'; }
        break;
      case 'email':
        { const email = source.slice(start, end); open = '<a href="mailto:' + escapeAttr(email) + '">'; close = '</a>'; }
        break;
      case 'custom_emoji':
        if (!entity.custom_emoji_id) continue;
        open = '<tg-emoji emoji-id="' + escapeAttr(entity.custom_emoji_id) + '">'; close = '</tg-emoji>'; break;
      default: continue;
    }
    add(start, { kind: 'open', html: open, end });
    add(end, { kind: 'close', html: close, start });
  }
  if (!events.size) return source;
  let output = '';
  let cursor = 0;
  for (const offset of [...events.keys()].sort((a, b) => a - b)) {
    output += escapeHtml(source.slice(cursor, offset));
    const at = events.get(offset);
    at.sort((a, b) => a.kind === b.kind ? (a.kind === 'close' ? b.start - a.start : b.end - a.end) : (a.kind === 'close' ? -1 : 1));
    for (const event of at) output += event.html;
    cursor = offset;
  }
  return output + escapeHtml(source.slice(cursor));
}


// Al guardar un texto que ya venía formateado en Telegram, las etiquetas HTML
// escritas a mano (<b>, <blockquote>, ...) quedan escapadas como &lt;b&gt; y
// luego se ven literales. Se restauran solo las etiquetas que Telegram admite.
function decodeEscapedTelegramHtml(text) {
  // Textos guardados varias veces pueden quedar doble o triple escapados
  // (&amp;amp;lt;b&amp;amp;gt;). Se desescapa hasta que ya no cambie.
  let value = String(text ?? '');
  for (let pass = 0; pass < 5; pass++) {
    const next = value
      .replace(/&amp;(lt|gt|amp|quot);/gi, '&$1;')
      .replace(/&lt;a\s+href=(?:&quot;|")([^"&]+?)(?:&quot;|")&gt;/gi, (m, url) => '<a href="' + url.replace(/&amp;/g, '&') + '">')
      .replace(/&lt;tg-emoji\s+emoji-id=(?:&quot;|")([^"&]+?)(?:&quot;|")&gt;/gi, '<tg-emoji emoji-id="$1">')
      .replace(/&lt;code\s+class=(?:&quot;|")(language-[A-Za-z0-9_-]+)(?:&quot;|")&gt;/gi, '<code class="$1">')
      .replace(/&lt;blockquote\s+expandable&gt;/gi, '<blockquote expandable>')
      .replace(/&lt;(\/?)(b|strong|i|em|u|ins|s|strike|del|code|pre|a|tg-spoiler|tg-emoji|blockquote)&gt;/gi, '<$1$2>');
    if (next === value) break;
    value = next;
  }
  return value;
}

function normalizeRichMessage(input) {
  let value = input;
  if (typeof value === 'string') value = safeJson(value);
  if (!value || typeof value !== 'object') return null;
  if (Array.isArray(value.blocks)) return { text: richBlocksToHtml(value.blocks), parse_mode: 'HTML' };
  if (typeof value.html === 'string') return { text: value.html, parse_mode: 'HTML' };
  if (typeof value.markdown === 'string') return { text: value.markdown, parse_mode: 'Markdown' };
  const text = value.text ?? value.message ?? value.content;
  if (typeof text !== 'string') return null;
  const result = { text };
  if (Array.isArray(value.entities)) result.entities = value.entities;
  if (value.parse_mode || value.parseMode) result.parse_mode = value.parse_mode || value.parseMode;
  return result;
}
const TEMPLATE_FORMATS = ['AUTO', 'HTML', 'MARKDOWN', 'MARKDOWNV2', 'OFF', 'RICH_MESSAGE'];

function normalizeTemplateFormat(format) {
  const value = String(format ?? 'AUTO').toUpperCase();
  return TEMPLATE_FORMATS.includes(value) ? value : 'AUTO';
}

// Mismo criterio que Canales-Bot-Serverless: el formato elegido manda y
// AUTO detecta RichMessage JSON, HTML, MarkdownV2 escapado o Markdown.
function resolveTemplateFormat(format, body = '') {
  const selected = normalizeTemplateFormat(format);
  if (selected !== 'AUTO') return selected;
  const source = decodeEscapedTelegramHtml(String(body ?? ''));
  const rich = safeJson(source);
  if (rich && typeof rich === 'object' && !Array.isArray(rich) &&
      (typeof rich.html === 'string' || typeof rich.markdown === 'string' || Array.isArray(rich.blocks))) {
    return 'RICH_MESSAGE';
  }
  if (HTML_TAG.test(source)) return 'HTML';
  if (source.includes('\\_') || source.includes('\\.') || source.includes('\\!') || source.includes('\\-')) return 'MARKDOWNV2';
  if (MARKDOWN.test(source)) return 'MARKDOWN';
  return 'OFF';
}

function parseModeForFormat(format, body = '') {
  const resolved = resolveTemplateFormat(format, body);
  if (resolved === 'HTML') return 'HTML';
  if (resolved === 'MARKDOWN') return 'Markdown';
  if (resolved === 'MARKDOWNV2') return 'MarkdownV2';
  return undefined;
}

function detectParseMode(text, explicitMode) {
  const value = String(text ?? '');
  // Un formato elegido explícitamente manda, igual que en Canales.
  if (explicitMode) {
    const mode = String(explicitMode);
    if (/^(off|rich_message)$/i.test(mode)) return undefined;
    return mode;
  }
  // Sin elección, un texto mixto con etiquetas HTML reales va como HTML
  // aunque traiga marcador Markdown; si no, se ven <b> y &amp; literales.
  if (HTML_TAG.test(value)) return 'HTML';
  if (/^\[\[(?:HTML|TELEGRAM_HTML)\]\]/i.test(value)) return 'HTML';
  if (/^\[\[MARKDOWNV2\]\]/i.test(value)) return 'MarkdownV2';
  if (/^\[\[MARKDOWN\]\]/i.test(value)) return 'Markdown';
  if (MARKDOWN.test(value)) return 'Markdown';
  return undefined;
}
function prepareMessage(input, options = {}) {
  const rich = normalizeRichMessage(input);
  let text = decodeEscapedTelegramHtml(rich ? rich.text : String(input ?? ''));
  const result = { ...options };
  if (rich?.entities) {
    result.entities = rich.entities;
    delete result.parse_mode;
  } else if (result.templateFormat) {
    const mode = resolveTemplateFormat(result.templateFormat, String(input ?? '')) === 'RICH_MESSAGE'
      ? (rich?.parse_mode || parseModeForFormat(result.templateFormat, text))
      : parseModeForFormat(result.templateFormat, text);
    delete result.templateFormat;
    if (mode) result.parse_mode = mode;
    else delete result.parse_mode;
  } else {
    const mode = detectParseMode(text, rich?.parse_mode || result.parse_mode);
    if (mode) result.parse_mode = mode;
    else delete result.parse_mode;
  }
  text = text.replace(/^\[\[(?:HTML|TELEGRAM_HTML|MARKDOWNV2|MARKDOWN)\]\]\s*/i, '');
  return { text, options: result };
}
module.exports = { prepareMessage, decodeEscapedTelegramHtml, detectParseMode, normalizeRichMessage, telegramEntitiesToHtml, TEMPLATE_FORMATS, normalizeTemplateFormat, resolveTemplateFormat, parseModeForFormat };
