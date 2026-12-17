const { db } = require('../config/firebase');

/**
 * Lee datos de la WebApp en modo SOLO LECTURA.
 * Nunca crea, actualiza ni elimina documentos en Firebase.
 */
async function obtenerChatWebApp(chatId) {
  if (!db) return null;
  const snap = await db.collection('chats').doc(String(chatId)).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() || {}) };
}

/**
 * Convierte la foto de la WebApp a una entrada que Telegram pueda enviar
 * sin crear archivos temporales ni escribir nada en Firebase.
 *
 * Soporta:
 * - file_id de Telegram
 * - URL HTTPS
 * - data:image/...;base64,...
 */
function prepararFotoTelegram(foto) {
  if (!foto || typeof foto !== 'string') return null;
  const value = foto.trim();
  if (!value) return null;

  if (/^https?:\/\//i.test(value) || /^AgAC/i.test(value)) return value;

  const match = value.match(/^data:([^;]+);base64,(.+)$/i);
  if (match) {
    return {
      source: Buffer.from(match[2], 'base64'),
      filename: 'webapp-photo.' + (match[1].includes('png') ? 'png' : match[1].includes('webp') ? 'webp' : 'jpg')
    };
  }

  // También permitimos base64 puro.
  if (/^[A-Za-z0-9+/=\s]+$/.test(value) && value.length > 100) {
    try {
      return { source: Buffer.from(value.replace(/\s/g, ''), 'base64'), filename: 'webapp-photo.jpg' };
    } catch {}
  }

  return null;
}

/**
 * Foto de perfil del chat lista para sendPhoto.
 * Telegram rechaza reenviar el file_id de ChatPhoto como Photo
 * ("can't use file of type ChatPhoto as Photo"), así que se descarga
 * y se vuelve a subir como archivo. Devuelve null si el chat no tiene foto.
 */
const fotoChatCache = new Map();
function guardarFotoChatCache(chatId, fileId) {
  if (chatId && fileId) fotoChatCache.set(String(chatId), fileId);
}
async function obtenerFotoChatTelegram(telegram, chatId) {
  const cached = fotoChatCache.get(String(chatId));
  if (cached) return cached;
  try {
    const chat = await telegram.getChat(chatId);
    const fileId = chat?.photo?.small_file_id || chat?.photo?.big_file_id;
    if (!fileId) return null;
    const link = await telegram.getFileLink(fileId);
    const res = await fetch(link.href || String(link));
    if (!res.ok) return null;
    const buffer = Buffer.from(await res.arrayBuffer());
    if (!buffer.length) return null;
    return { source: buffer, filename: 'chat-photo.jpg' };
  } catch (e) {
    console.error('❌ Foto del chat:', e.message);
    return null;
  }
}

function escaparHTML(value) {
  return String(value ?? '').replace(/[&<>"]/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
  }[ch]));
}

function crearCaptionWebApp(chat) {
  const nombre = escaparHTML(chat.nombre || 'Sin nombre');
  const seccion = escaparHTML(chat.seccion || 'Sin categoría');
  const desc = escaparHTML(chat.desc || 'Sin descripción');
  const link = String(chat.link || '').trim();

  return [
    '📋 <b>' + nombre + '</b>',
    '',
    '📁 <b>Categoría:</b> ' + seccion,
    '👁️ <b>Visitas:</b> ' + Number(chat.clicks || 0),
    '',
    '📝 ' + desc
  ].join('\n');
}

module.exports = {
  obtenerChatWebApp,
  prepararFotoTelegram,
  obtenerFotoChatTelegram,
  guardarFotoChatCache,
  crearCaptionWebApp
};
