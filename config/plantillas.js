const { db } = require('./firebase');
const { detectParseMode } = require('../utils/messageFormat');

async function getPlantillaPublicacionActiva() {
  if (!db) return null;
  const config = await db.collection('config').doc('bot').get();
  const id = config.exists ? config.data()?.plantillaPublicacionActiva : null;
  if (!id) return null;
  const snap = await db.collection('plantillas').doc(String(id)).get();
  if (!snap.exists || snap.data()?.activa === false) return null;
  return { id: snap.id, ...(snap.data() || {}) };
}

// Permite una plantilla compartida para todos los chats y, opcionalmente,
// una plantilla alternativa asignada a un chat concreto.
async function getPlantillaPublicacionParaChat(chat = {}) {
  if (!db) return null;
  const individualId = chat.plantillaId || chat.templateId || chat.plantillaPublicacionId;
  if (individualId) {
    const individual = await db.collection('plantillas').doc(String(individualId)).get();
    // La asignación explícita a un chat tiene prioridad aunque la plantilla
    // no esté marcada como activa globalmente.
    if (individual.exists) {
      return { id: individual.id, ...(individual.data() || {}) };
    }
  }
  return getPlantillaPublicacionActiva();
}

function escaparVariable(value) {
  return String(value ?? '').replace(/[&<>"]/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
  }[ch]));
}

function escaparMarkdown(value) {
  return String(value ?? '').replace(/([_*\x60\[])/g, '\\$1');
}
function escaparMarkdownV2(value) {
  return String(value ?? '').replace(/([_*\[\]()~\x60>#+\-=|{}.!\\])/g, '\\$1');
}

function valorEstrellas(chat) {
  const value = chat.estrellas ?? chat.rating ?? chat.valoracion;
  if (value === undefined || value === null || value === '') return '☆☆☆☆☆';
  if (typeof value === 'number' || /^\d+(\.\d+)?$/.test(String(value))) {
    const score = Math.max(0, Math.min(5, Number(value)));
    const full = Math.floor(score);
    return '★'.repeat(full) + (score - full >= 0.5 ? '⯨' : '') + '☆'.repeat(Math.max(0, 5 - full - (score - full >= 0.5 ? 1 : 0)));
  }
  return String(value);
}

function reemplazarVariablesPlantilla(plantilla, chat = {}) {
  const etiquetas = Array.isArray(chat.etiquetas)
    ? chat.etiquetas.join(' · ')
    : (chat.etiquetas || chat.tags || '');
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
  const mode = detectParseMode(source);
  return source.replace(/\{(emojiCat|categoria|nombre|descripcion|vistas|estrellas|etiquetas)\}/g,
    (_, key) => mode === 'HTML'
      ? escaparVariable(values[key])
      : mode === 'MarkdownV2'
        ? escaparMarkdownV2(values[key])
        : mode === 'Markdown'
          ? escaparMarkdown(values[key])
          : String(values[key] ?? ''));
}

async function crearTextoPublicacionChat(chat) {
  const activa = await getPlantillaPublicacionParaChat(chat);
  const plantilla = activa?.contenido || activa?.texto ||
    '📌 <b>{nombre}</b>\n\n{emojiCat} <b>{categoria}</b>\n\n📝 {descripcion}\n\n👁️ {vistas} vistas\n⭐ {estrellas}\n🏷️ {etiquetas}';
  return reemplazarVariablesPlantilla(plantilla, chat);
}

module.exports = {
  getPlantillaPublicacionActiva,
  getPlantillaPublicacionParaChat,
  reemplazarVariablesPlantilla,
  crearTextoPublicacionChat
};
