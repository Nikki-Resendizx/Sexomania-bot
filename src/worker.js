// SEXOMANIA-BOT en Cloudflare Workers (adaptación por tandas).
// Tanda 1: /start + bienvenida de Firestore, menú, Categorías -> chats
// activos -> plantilla con foto, estrellas, /admin básico.
// El código Node/Telegraf (index.js, handlers/, config/) queda intacto
// como referencia/respaldo mientras Render está pausado.

import { createFirestore } from './firestore.js';
import { createTelegram } from './telegram.js';
import { createSessions } from './sessions.js';
import {
  escapeHtml, escapeMarkdown, escapeMarkdownV2, decodeEscapedTelegramHtml,
  normalizeTemplateFormat, resolveTemplateFormat, parseModeForFormat,
  richToText, reemplazarVariablesPlantilla
} from './format.js';

const DEFAULT_WELCOME_TEXT = '🔥 <b>Bienvenid@ {nombre} a SEXOMANIA</b> 🔥\n\n😈 El bot más cochino de Telegram 😈';
const ADD_GROUP_URL = 'https://t.me/Sexomanialinkbot?startgroup&admin=post_messages+edit_messages+delete_messages+invite_users+pin_messages+manage_chat';
const ADD_CHANNEL_URL = 'https://t.me/Sexomanialinkbot?startchannel&admin=post_messages+edit_messages+delete_messages+invite_users+pin_messages+manage_chat';
const BOTONERA_URL = 'http://t.me/sexomanialinksbot';
const LISTAS_URL = 'https://t.me/SexomaniaListas_Bot';

const adminIds = env => [...new Set(String(env.ADMIN_IDS || env.ADMIN_ID || '')
  .split(',').map(v => Number(v.trim())).filter(Number.isSafeInteger))];
const isAdmin = (env, userId) => adminIds(env).includes(Number(userId));

function welcomeKeyboard(env) {
  const webappUrl = env.WEBAPP_URL || 'https://sexomania-links.vercel.app/';
  const officialUrl = env.OFFICIAL_CHANNEL_URL || 'https://t.me/SexomaniaLinks';
  return [
    [
      { text: '👥 ✚ 𝙂𝙍𝙐𝙋𝙊', url: ADD_GROUP_URL, style: 'danger' },
      { text: '📣 ✚ 𝘾𝘼𝙉𝘼𝙇', url: ADD_CHANNEL_URL, style: 'danger' }
    ],
    [
      { text: '📁 𝘾𝘼𝙏𝙀𝙂𝙊𝙍𝙄𝘼𝙎', callback_data: 'ver_categorias_user', style: 'success' },
      { text: '🗂️ 𝙈𝙄𝙎 𝘾𝙃𝘼𝙏𝙎', callback_data: 'mis_chats', style: 'success' }
    ],
    [
      { text: '🖥️ 𝙋𝘼𝙉𝙀𝙇', web_app: { url: webappUrl }, style: 'primary' },
      { text: '📢 𝘾𝘼𝙉𝘼𝙇 𝙊𝙁𝙄𝘾𝙄𝘼𝙇', url: officialUrl, style: 'primary' }
    ],
    [
      { text: '💟 𝘽𝙊𝙏𝙊𝙉𝙀𝙍𝘼', url: BOTONERA_URL, style: 'danger' },
      { text: '📝 𝙇𝙄𝙎𝙏𝘼𝙎', url: LISTAS_URL, style: 'danger' }
    ]
  ];
}

async function getWelcome(db, nombre, userId) {
  let template = DEFAULT_WELCOME_TEXT;
  let formato = 'AUTO';
  let foto = null;
  try {
    const doc = await db.getDoc('config', 'bot');
    if (doc?.welcomeText) {
      template = doc.welcomeText;
      formato = normalizeTemplateFormat(doc.welcomeFormat);
    }
    foto = doc?.welcomePhoto || null;
  } catch (e) {
    console.error('Error leyendo bienvenida:', e.message);
  }
  template = decodeEscapedTelegramHtml(template);
  const resolved = resolveTemplateFormat(formato, template);
  const valuesFor = mode => ({
    nombre: mode === 'HTML' ? escapeHtml(nombre)
      : mode === 'MARKDOWN' ? escapeMarkdown(nombre)
      : mode === 'MARKDOWNV2' ? escapeMarkdownV2(nombre)
      : String(nombre ?? ''),
    mention: !userId ? (mode === 'HTML' ? escapeHtml(nombre) : String(nombre ?? ''))
      : mode === 'HTML' ? '<a href="tg://user?id=' + Number(userId) + '">' + escapeHtml(nombre) + '</a>'
      : mode === 'MARKDOWN' ? '[' + escapeMarkdown(nombre) + '](tg://user?id=' + Number(userId) + ')'
      : mode === 'MARKDOWNV2' ? '[' + escapeMarkdownV2(nombre) + '](tg://user?id=' + Number(userId) + ')'
      : String(nombre ?? '')
  });
  const replaceIn = (text, mode) => {
    const values = valuesFor(mode);
    return String(text).replace(/\{nombre\}/g, values.nombre).replace(/\{mention\}/g, values.mention);
  };
  if (resolved === 'RICH_MESSAGE') {
    const rich = richToText(template);
    return { text: replaceIn(rich.text, rich.parseMode === 'HTML' ? 'HTML' : 'OFF'), parseMode: rich.parseMode, foto };
  }
  return { text: replaceIn(template, resolved), parseMode: parseModeForFormat(formato, template), foto };
}

const esActivo = chat => chat.activo !== false && chat.aprobado !== false && chat.pendiente !== true &&
  !['pendiente', 'baneado', 'caido'].includes(chat.estado);
const linkDe = chat => /^https?:\/\//i.test(String(chat.link || chat.enlace || '')) ? (chat.link || chat.enlace) : '';

async function chatsActivos(db) {
  const chats = await db.listDocs('chats');
  return chats
    .map(c => ({ ...c, seccion: c.seccion || c.categoria || '', link: linkDe(c) }))
    .filter(esActivo);
}

async function crearPublicacion(db, chat) {
  let plantilla = null;
  const individualId = chat.plantillaId || chat.templateId || chat.plantillaPublicacionId;
  try {
    if (individualId) plantilla = await db.getDoc('plantillas', String(individualId));
    if (!plantilla) {
      const config = await db.getDoc('config', 'bot');
      const id = config?.plantillaPublicacionActiva;
      if (id) {
        const activa = await db.getDoc('plantillas', String(id));
        if (activa && activa.activa !== false) plantilla = activa;
      }
    }
  } catch (e) {
    console.error('Error leyendo plantilla:', e.message);
  }
  const contenido = plantilla?.contenido || plantilla?.texto ||
    '📌 <b>{nombre}</b>\n\n{emojiCat} <b>{categoria}</b>\n\n📝 {descripcion}\n\n👁️ {vistas} vistas\n⭐ {estrellas}\n🏷️ {etiquetas}';
  const formato = plantilla?.formato || plantilla?.format || 'AUTO';
  const text = reemplazarVariablesPlantilla(decodeEscapedTelegramHtml(contenido), chat, formato);
  if (resolveTemplateFormat(formato, text) === 'RICH_MESSAGE') return richToText(text);
  return { text, parseMode: parseModeForFormat(formato, text) };
}

// Foto de la publicación: primero la guardada (URL/file_id/base64); si no hay
// usable, la foto de perfil del chat descargada y re-subida como archivo
// (Telegram rechaza el file_id de ChatPhoto en sendPhoto).
async function enviarPublicacion(tg, chatId, chat, publicacion, keyboard) {
  const captionOk = publicacion.text.length <= 1024;
  const enviarTexto = () => tg.api('sendMessage', {
    chat_id: chatId, text: publicacion.text, parse_mode: publicacion.parseMode,
    reply_markup: { inline_keyboard: keyboard }
  });
  const foto = typeof chat.foto === 'string' ? chat.foto.trim() : '';
  try {
    if (/^https?:\/\//i.test(foto) || /^AgAC/i.test(foto)) {
      await tg.api('sendPhoto', {
        chat_id: chatId, photo: foto,
        caption: captionOk ? publicacion.text : undefined,
        parse_mode: captionOk ? publicacion.parseMode : undefined,
        reply_markup: captionOk ? { inline_keyboard: keyboard } : undefined
      });
      if (!captionOk) await enviarTexto();
      return true;
    }
    const base64 = foto.match(/^data:[^;]+;base64,(.+)$/i)?.[1] ||
      (/^[A-Za-z0-9+/=\s]+$/.test(foto) && foto.length > 100 ? foto.replace(/\s/g, '') : null);
    if (base64) {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
      await tg.sendPhotoBytes(chatId, bytes, {
        caption: captionOk ? publicacion.text : undefined,
        parseMode: captionOk ? publicacion.parseMode : undefined,
        keyboard: captionOk ? keyboard : undefined
      });
      if (!captionOk) await enviarTexto();
      return true;
    }
    const target = await tg.api('getChat', { chat_id: chat.id });
    const fileId = target?.photo?.small_file_id || target?.photo?.big_file_id;
    if (!fileId) throw new Error('El chat no tiene foto');
    const bytes = await tg.downloadFile(fileId);
    await tg.sendPhotoBytes(chatId, bytes, {
      caption: captionOk ? publicacion.text : undefined,
      parseMode: captionOk ? publicacion.parseMode : undefined,
      keyboard: captionOk ? keyboard : undefined
    });
    if (!captionOk) await enviarTexto();
    return true;
  } catch (e) {
    console.error('Foto publicación, enviando solo texto:', e.message);
    await enviarTexto();
    return false;
  }
}

function tecladoPublicacion(chat, volver) {
  const rows = [[
    { text: '1⭐', callback_data: 'chat_rate_' + chat.id + '_1', style: 'danger' },
    { text: '2⭐', callback_data: 'chat_rate_' + chat.id + '_2', style: 'danger' },
    { text: '3⭐', callback_data: 'chat_rate_' + chat.id + '_3', style: 'success' },
    { text: '4⭐', callback_data: 'chat_rate_' + chat.id + '_4', style: 'success' },
    { text: '5⭐', callback_data: 'chat_rate_' + chat.id + '_5', style: 'success' }
  ]];
  if (chat.link) rows.push([{ text: '⚡ 𝙐𝙉𝙀𝙏𝙀 𝘼𝙌𝙐𝙄 ⚡', url: String(chat.link), style: 'primary' }]);
  rows.push([{ text: volver === 'mis_chats' ? '⬅️ VOLVER A MIS CHATS' : '⬅️ VOLVER A CATEGORÍAS', callback_data: volver, style: 'danger' }]);
  rows.push([{ text: '🏠 INICIO', callback_data: 'user_home', style: 'danger' }]);
  return rows;
}

async function mostrarChat(env, db, tg, chatId, chat, volver) {
  const publicacion = await crearPublicacion(db, chat);
  return enviarPublicacion(tg, chatId, chat, publicacion, tecladoPublicacion(chat, volver));
}

async function registrarUsuario(db, from) {
  try {
    const existing = await db.getDoc('usuarios', String(from.id));
    if (!existing) {
      await db.setDoc('usuarios', String(from.id), {
        id: Number(from.id),
        nombre: from.first_name || '',
        username: from.username ? '@' + from.username : 'Sin @',
        fechaIngreso: new Date().toISOString(),
        estado: 'ACTIVO'
      });
    }
  } catch (e) {
    console.error('Error registrando usuario:', e.message);
  }
}

async function handleStart(env, db, tg, message, payload) {
  const chatId = message.chat.id;
  const from = message.from || {};
  const nombre = from.first_name || 'bebé';

  const deepLink = String(payload || '').match(/^c_([A-Za-z0-9_-]{1,60})$/);
  if (deepLink) {
    const chat = await db.getDoc('chats', deepLink[1]).catch(() => null);
    if (!chat || !esActivo(chat)) {
      return tg.api('sendMessage', { chat_id: chatId, text: '❌ Esta publicación ya no está disponible.' });
    }
    return mostrarChat(env, db, tg, chatId, { ...chat, link: linkDe(chat) }, 'ver_categorias_user');
  }

  await registrarUsuario(db, from);
  const bienvenida = await getWelcome(db, nombre, from.id);
  const keyboard = welcomeKeyboard(env);
  if (bienvenida.foto && bienvenida.text.length <= 1024) {
    try {
      return await tg.api('sendPhoto', {
        chat_id: chatId, photo: bienvenida.foto, caption: bienvenida.text,
        parse_mode: bienvenida.parseMode, reply_markup: { inline_keyboard: keyboard }
      });
    } catch (e) {
      console.error('Foto bienvenida, enviando texto:', e.message);
    }
  }
  return tg.api('sendMessage', {
    chat_id: chatId, text: bienvenida.text, parse_mode: bienvenida.parseMode,
    reply_markup: { inline_keyboard: keyboard }
  });
}

async function handleCallback(env, db, tg, sessions, callback) {
  const data = String(callback.data || '');
  const chatId = callback.message?.chat?.id || callback.from.id;
  const answer = (text, alert = false) => tg.api('answerCallbackQuery', {
    callback_query_id: callback.id, text, show_alert: alert
  }).catch(() => {});

  if (data === 'user_home') {
    await answer();
    return handleStart(env, db, tg, { chat: { id: chatId }, from: callback.from }, '');
  }

  if (data === 'ver_categorias_user') {
    const chats = await chatsActivos(db);
    const categorias = [...new Set(chats.map(c => String(c.seccion || '').trim()).filter(Boolean))];
    // El índice viaja en callback_data; la lista se guarda en sesión D1 para
    // que el índice no dependa de que Firestore devuelva el mismo orden.
    await sessions.set(callback.from.id, { categorias }).catch(e => console.error('Sesión:', e.message));
    const rows = categorias.map((cat, i) => [{ text: (i + 1) + '. ' + cat, callback_data: 'user_cat_' + i }]);
    rows.push([{ text: '⬅️ INICIO', callback_data: 'user_home', style: 'danger' }]);
    await tg.api('sendMessage', {
      chat_id: chatId,
      text: categorias.length
        ? '📁 CATEGORÍAS\n\nSelecciona una categoría con chats publicados en la WebApp:'
        : '📁 CATEGORÍAS\n\nTodavía no hay chats publicados en las categorías de la WebApp.',
      reply_markup: { inline_keyboard: rows }
    });
    return answer();
  }

  const catMatch = data.match(/^user_cat_(\d+)$/);
  if (catMatch) {
    const session = await sessions.get(callback.from.id).catch(() => null);
    const chats = await chatsActivos(db);
    const categorias = session?.categorias?.length
      ? session.categorias
      : [...new Set(chats.map(c => String(c.seccion || '').trim()).filter(Boolean))];
    const categoria = categorias[Number(catMatch[1])];
    if (!categoria) return answer('Categoría no encontrada', true);
    const deCategoria = chats.filter(c => String(c.seccion || '').trim() === categoria).slice(0, 50);
    const rows = deCategoria.map(chat => [{
      text: '📺 ' + String(chat.nombre || 'Sin nombre').slice(0, 50),
      callback_data: 'user_chat_' + chat.id
    }]);
    rows.push([{ text: '⬅️ CATEGORÍAS', callback_data: 'ver_categorias_user', style: 'danger' }]);
    rows.push([{ text: '🏠 INICIO', callback_data: 'user_home', style: 'danger' }]);
    await tg.api('sendMessage', {
      chat_id: chatId,
      text: '📁 ' + categoria + '\n\n' + (deCategoria.length
        ? 'Selecciona un canal o grupo:'
        : 'No hay canales o grupos publicados en esta categoría.'),
      reply_markup: { inline_keyboard: rows }
    });
    return answer();
  }

  const chatMatch = data.match(/^user_(chat|my_chat)_(.+)$/);
  if (chatMatch) {
    const chat = await db.getDoc('chats', chatMatch[2]).catch(() => null);
    if (!chat) return answer('Publicación no encontrada', true);
    const propio = chatMatch[1] === 'my_chat';
    if (!propio && !esActivo(chat)) return answer('Este enlace ya no está disponible', true);
    if (propio && Number(chat.solicitante) !== Number(callback.from.id) && !isAdmin(env, callback.from.id)) {
      return answer('Este chat no pertenece a tu cuenta', true);
    }
    const conFoto = await mostrarChat(env, db, tg, chatId, { ...chat, link: linkDe(chat) },
      propio ? 'mis_chats' : 'ver_categorias_user');
    return answer(conFoto ? '📸 Foto y plantilla de publicación enviadas' : 'Plantilla enviada sin foto');
  }

  if (data === 'mis_chats') {
    const todos = await db.listDocs('chats');
    const mios = todos.filter(c => Number(c.solicitante) === Number(callback.from.id)).slice(0, 50);
    const rows = mios.map(chat => [{
      text: '📺 ' + String(chat.nombre || 'Sin nombre').slice(0, 50),
      callback_data: 'user_my_chat_' + chat.id
    }]);
    rows.push([{ text: '🏠 INICIO', callback_data: 'user_home', style: 'danger' }]);
    await tg.api('sendMessage', {
      chat_id: chatId,
      text: mios.length ? '🗂️ MIS CHATS\n\nSelecciona uno de tus chats:' : '🗂️ MIS CHATS\n\nTodavía no tienes chats registrados.',
      reply_markup: { inline_keyboard: rows }
    });
    return answer();
  }

  const rateMatch = data.match(/^chat_rate_(.+)_([1-5])$/);
  if (rateMatch) {
    const chatIdDoc = String(rateMatch[1]);
    const score = Number(rateMatch[2]);
    const userId = Number(callback.from.id);
    const chat = await db.getDoc('chats', chatIdDoc).catch(() => null);
    if (!chat) return answer('Publicación no encontrada', true);
    if (!esActivo(chat)) return answer('Esta publicación ya no está disponible', true);
    const voteId = chatIdDoc + '_' + userId;
    const vote = await db.getDoc('chat_ratings', voteId).catch(() => null);
    const legacyVotes = chat.ratingVotes && typeof chat.ratingVotes === 'object' ? { ...chat.ratingVotes } : {};
    const previous = vote ? Number(vote.score || 0) : Number(legacyVotes['tg_' + userId] || 0);
    if (previous === score && vote) return answer('⭐ Ya tenías esa valoración: ' + score + '/5');
    const previousCount = Number(chat.ratingCount || 0);
    const previousTotal = Number(chat.ratingTotal || 0);
    const count = previous ? previousCount : previousCount + 1;
    const total = previousTotal - previous + score;
    const average = count ? Math.round((total / count) * 100) / 100 : 0;
    await db.setDoc('chat_ratings', voteId, {
      chatId: chatIdDoc, userId, score, updatedAt: new Date().toISOString()
    });
    const update = {
      estrellas: average, ratingCount: count, ratingTotal: total,
      ratingUpdatedAt: new Date().toISOString()
    };
    if ('tg_' + userId in legacyVotes) {
      delete legacyVotes['tg_' + userId];
      update.ratingVotes = legacyVotes;
    }
    await db.setDoc('chats', chatIdDoc, update);
    return answer('⭐ Valoración guardada: ' + score + '/5');
  }

  return answer();
}

async function handleMessage(env, db, tg, sessions, message) {
  const text = String(message.text || '').trim();
  const chatId = message.chat.id;
  if (!text.startsWith('/')) return;
  const [command, ...rest] = text.split(/\s+/);
  const cmd = command.split('@')[0].toLowerCase();

  if (cmd === '/start') return handleStart(env, db, tg, message, rest[0] || '');
  if (cmd === '/cancel') {
    await sessions.clear(message.from.id).catch(() => {});
    return tg.api('sendMessage', { chat_id: chatId, text: '✅ Cancelado.' });
  }
  if (cmd === '/admin' || cmd === '/panel') {
    if (!isAdmin(env, message.from.id)) return; // panel oculto para no admins
    return tg.api('sendMessage', {
      chat_id: chatId,
      text: '🛠️ <b>PANEL SEXOMANIA (Cloudflare)</b>\n\n' +
        'Migración por tandas en curso. Ya funciona: bienvenida, categorías, ' +
        'plantilla con foto y estrellas.\n\n' +
        'Pendiente de migrar: panel admin completo, editor de plantillas, ' +
        'comandos personalizados, difusión, listas, usuarios/baneos y respaldo. ' +
        'Detalle en README-CLOUDFLARE.md del repo.',
      parse_mode: 'HTML'
    });
  }
}

// Espejo a BOT-CEREBRO Control Bots: copia no bloqueante del mensaje entrante.
// Se autentica con el hash SHA-256 del token (nunca el token). Si falla o el
// bot no está vinculado en el Cerebro, este bot sigue respondiendo igual.
async function espejarACerebro(env, update) {
  try {
    const token = String(env.BOT_TOKEN || '').trim();
    if (!token || !(update.message || update.channel_post)) return;
    const hash = [...new Uint8Array(await crypto.subtle.digest(
      'SHA-256', new TextEncoder().encode(token)))]
      .map(x => x.toString(16).padStart(2, '0')).join('');
    const init = { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token_hash: hash, bot_id: token.split(':')[0], update }) };
    const r = env.CEREBRO
      ? await env.CEREBRO.fetch('https://bot-cerebro/api/espejo', init)
      : await fetch(env.CEREBRO_URL || 'https://bot-cerebro.nikrezx5.workers.dev/api/espejo', init);
    const d = await r.json().catch(() => ({}));
    if (!d.ok) console.error('Espejo Cerebro rechazado:', r.status, d.reason || 'sin razon');
  } catch (e) { console.error('Espejo Cerebro error:', e?.message || e); }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const db = createFirestore(env);
    const tg = createTelegram(env);
    const sessions = createSessions(env);

    if (request.method === 'GET' && url.pathname === '/health') {
      const checks = {
        bot_token: tg.configured,
        firestore: db.configured,
        sessions_d1: sessions.configured,
        admin_ids: adminIds(env).length > 0,
        webhook_secret: Boolean(env.WEBHOOK_SECRET),
        setup_secret: Boolean(env.SETUP_SECRET)
      };
      const ok = checks.bot_token && checks.firestore && checks.sessions_d1;
      return Response.json({
        ok,
        service: 'sexomania-bot-cloudflare',
        checks,
        error: ok ? undefined
          : 'Falta configuración: ' + Object.entries(checks).filter(([, v]) => !v).map(([k]) => k).join(', ')
      }, { status: ok ? 200 : 503 });
    }

    if (request.method === 'GET' && url.pathname === '/setup') {
      if (!env.SETUP_SECRET || url.searchParams.get('secret') !== env.SETUP_SECRET) {
        return new Response('Unauthorized', { status: 401 });
      }
      const webhookUrl = env.WEBHOOK_URL || url.origin + '/telegram';
      const body = { url: webhookUrl, drop_pending_updates: true };
      if (env.WEBHOOK_SECRET) body.secret_token = env.WEBHOOK_SECRET;
      const result = await tg.api('setWebhook', body);
      return Response.json({ ok: true, webhookUrl, result });
    }

    if (url.pathname !== '/telegram') return new Response('Not found', { status: 404 });
    if (request.method !== 'POST') return new Response('Method Not Allowed', { status: 405 });
    if (env.WEBHOOK_SECRET &&
        request.headers.get('x-telegram-bot-api-secret-token') !== env.WEBHOOK_SECRET) {
      return new Response('Unauthorized', { status: 401 });
    }

    try {
      const update = await request.json();
      if (ctx?.waitUntil) ctx.waitUntil(espejarACerebro(env, update));
      else espejarACerebro(env, update);
      if (update.callback_query) await handleCallback(env, db, tg, sessions, update.callback_query);
      else if (update.message) await handleMessage(env, db, tg, sessions, update.message);
    } catch (e) {
      console.error('Webhook error:', e.message);
    }
    return new Response('OK');
  }
};
