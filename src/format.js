// Formato de textos editables, portado de utils/messageFormat.js y
// config/plantillas.js del bot Node (misma semántica verificada).

const HTML_TAG = /<(?:b|strong|i|em|u|ins|s|strike|del|code|pre|a|tg-spoiler|tg-emoji|blockquote)(?:\s|>|\/)/i;
const MARKDOWN = /(?:\*\*[^*]+\*\*|\*[^*\n]+\*|(?<![A-Za-z0-9_])_[^_\n]+_(?![A-Za-z0-9_])|`[^`\n]+`|~[^~\n]+`|```[\s\S]+?```|\[[^\]]+\]\([^)]+\))/;
export const TEMPLATE_FORMATS = ['AUTO', 'HTML', 'MARKDOWN', 'MARKDOWNV2', 'TELEGRAM', 'RICH_MESSAGE', 'OFF'];

export const escapeHtml = value => String(value ?? '').replace(/[&<>"]/g, ch => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
}[ch]));
export const escapeMarkdown = v => String(v ?? '').replace(/([_*`[])/g, '\\$1');
export const escapeMarkdownV2 = v => String(v ?? '').replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');

function safeJson(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!(trimmed.startsWith('{') && trimmed.endsWith('}'))) return null;
  try { return JSON.parse(trimmed); } catch { return null; }
}

export function decodeEscapedTelegramHtml(text) {
  let value = String(text ?? '');
  for (let pass = 0; pass < 5; pass++) {
    const next = value
      .replace(/&amp;(lt|gt|amp|quot);/gi, '&$1;')
      .replace(/&lt;a\s+href=(?:&quot;|")([^"&]+?)(?:&quot;|")&gt;/gi, (m, url) => '<a href="' + url.replace(/&amp;/g, '&') + '">')
      .replace(/&lt;tg-emoji\s+emoji-id=(?:&quot;|")([^"&]+?)(?:&quot;|")&gt;/gi, '<tg-emoji emoji-id="$1">')
      .replace(/&lt;code\s+class=(?:&quot;|")((?:language-)[A-Za-z0-9_-]+)(?:&quot;|")&gt;/gi, '<code class="$1">')
      .replace(/&lt;blockquote\s+expandable&gt;/gi, '<blockquote expandable>')
      .replace(/&lt;(\/?)(b|strong|i|em|u|ins|s|strike|del|code|pre|a|tg-spoiler|tg-emoji|blockquote)&gt;/gi, '<$1$2>');
    if (next === value) break;
    value = next;
  }
  return value;
}

export function normalizeTemplateFormat(format) {
  const value = String(format ?? 'AUTO').toUpperCase();
  return TEMPLATE_FORMATS.includes(value) ? value : 'AUTO';
}

export function resolveTemplateFormat(format, body = '') {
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

export function parseModeForFormat(format, body = '') {
  const resolved = resolveTemplateFormat(format, body);
  if (resolved === 'HTML' || resolved === 'TELEGRAM') return 'HTML';
  if (resolved === 'MARKDOWN') return 'Markdown';
  if (resolved === 'MARKDOWNV2') return 'MarkdownV2';
  return undefined;
}

// RICH_MESSAGE: se extrae html/markdown/texto plano para enviarlo como
// mensaje normal (la Bot API no tiene un parse_mode rich en sendMessage).
export function richToText(source) {
  const rich = safeJson(source);
  if (!rich) return { text: String(source ?? ''), parseMode: undefined };
  if (typeof rich.html === 'string') return { text: rich.html, parseMode: 'HTML' };
  if (typeof rich.markdown === 'string') return { text: rich.markdown, parseMode: 'Markdown' };
  if (Array.isArray(rich.blocks)) {
    const text = rich.blocks.map(b => typeof b === 'string' ? b : String(b?.text ?? b?.content ?? '')).join('');
    return { text, parseMode: undefined };
  }
  return { text: String(rich.text ?? rich.message ?? rich.content ?? ''), parseMode: undefined };
}

function valorEstrellas(chat) {
  const value = chat.estrellas ?? chat.rating ?? chat.valoracion;
  if (value === undefined || value === null || value === '') return '☆☆☆☆☆';
  if (typeof value === 'number' || /^\d+(\.\d+)?$/.test(String(value))) {
    const score = Math.max(0, Math.min(5, Number(value)));
    const full = Math.floor(score);
    return '★'.repeat(full) + (score - full >= 0.5 ? '⯨' : '') +
      '☆'.repeat(Math.max(0, 5 - full - (score - full >= 0.5 ? 1 : 0)));
  }
  return String(value);
}

// Variables de plantilla de publicación (config/plantillas.js).
export function reemplazarVariablesPlantilla(plantilla, chat = {}, formato = 'AUTO') {
  const etiquetas = Array.isArray(chat.etiquetas) ? chat.etiquetas.join(' · ') : (chat.etiquetas || chat.tags || '');
  const values = {
    emojiCat: chat.emojiCat || chat.emojiCategoria || chat.emoji || '📁',
    categoria: chat.seccion || chat.categoria || 'Sin categoría',
    nombre: chat.nombre || chat.titulo || 'Sin nombre',
    descripcion: chat.descripcion || chat.desc || chat.biografia || chat.description || 'Sin descripción',
    vistas: chat.vistas ?? chat.clicks ?? chat.visitas ?? 0,
    estrellas: valorEstrellas(chat),
    etiquetas
  };
  const source = String(plantilla || '');
  const resolved = resolveTemplateFormat(formato, source);
  const escapeFor = (value, mode) => mode === 'HTML' ? escapeHtml(value)
    : mode === 'MARKDOWNV2' ? escapeMarkdownV2(value)
    : mode === 'MARKDOWN' ? escapeMarkdown(value)
    : String(value ?? '');
  const replaceIn = (text, mode) => String(text).replace(
    /\{(emojiCat|categoria|nombre|descripcion|vistas|estrellas|etiquetas)\}/g,
    (_, key) => escapeFor(values[key], mode));
  if (resolved === 'RICH_MESSAGE') {
    try {
      const rich = JSON.parse(source);
      const walk = (value, key) => {
        if (typeof value === 'string') return replaceIn(value, key === 'html' ? 'HTML' : key === 'markdown' ? 'MARKDOWN' : 'OFF');
        if (Array.isArray(value)) return value.map(item => walk(item, key));
        if (value && typeof value === 'object') {
          return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, walk(item, k)]));
        }
        return value;
      };
      return JSON.stringify(walk(rich, ''));
    } catch {
      return source;
    }
  }
  return replaceIn(source, resolved);
}
