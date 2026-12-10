const { db } = require('./firebase');

async function getPlantillaPublicacionActiva() {
  if (!db) return null;
  const config = await db.collection('config').doc('bot').get();
  const id = config.exists ? config.data()?.plantillaPublicacionActiva : null;
  if (!id) return null;
  const snap = await db.collection('plantillas').doc(String(id)).get();
  if (!snap.exists || snap.data()?.activa === false) return null;
  return { id: snap.id, ...(snap.data() || {}) };
}

function escaparVariable(value) {
  return String(value ?? '').replace(/[&<>"]/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
  }[ch]));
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
    descripcion: chat.descripcion || chat.desc || 'Sin descripción',
    vistas: chat.vistas ?? chat.clicks ?? chat.visitas ?? 0,
    estrellas: valorEstrellas(chat),
    etiquetas
  };
  return String(plantilla || '')
    .replace(/\{(emojiCat|categoria|nombre|descripcion|vistas|estrellas|etiquetas)\}/g,
      (_, key) => escaparVariable(values[key]));
}

async function crearTextoPublicacionChat(chat) {
  const activa = await getPlantillaPublicacionActiva();
  const plantilla = activa?.contenido || activa?.texto ||
    '📌 <b>{nombre}</b>\n\n{emojiCat} <b>{categoria}</b>\n\n📝 {descripcion}\n\n👁️ {vistas} vistas\n⭐ {estrellas}\n🏷️ {etiquetas}';
  return reemplazarVariablesPlantilla(plantilla, chat);
}

module.exports = {
  getPlantillaPublicacionActiva,
  reemplazarVariablesPlantilla,
  crearTextoPublicacionChat
};
