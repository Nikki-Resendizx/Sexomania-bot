require('dotenv').config();

const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB_PORT = Number(process.env.PORT || 3000);
const WEB_ROOT = path.join(__dirname, 'web');
const WEBAPP_URL = process.env.WEBAPP_URL || 'https://sexomania-links.vercel.app/';
const OFFICIAL_CHANNEL_URL = process.env.OFFICIAL_CHANNEL_URL || 'https://t.me/SexomaniaLinks';
const BOTONERA_URL = 'http://t.me/sexomanialinksbot';
const LISTAS_URL = 'https://t.me/SexomaniaListas_Bot';
const ADD_GROUP_URL = 'https://t.me/Sexomanialinkbot?startgroup&admin=post_messages+edit_messages+delete_messages+invite_users+pin_messages+manage_chat';
const ADD_CHANNEL_URL = 'https://t.me/Sexomanialinkbot?startchannel&admin=post_messages+edit_messages+delete_messages+invite_users+pin_messages+manage_chat';
const DEFAULT_WELCOME_TEXT = '🔥 <b>Bienvenid@ {nombre} a SEXOMANIA</b> 🔥\n\n😈 El bot más cochino de Telegram 😈';

let botRunning = false;
let webhookHandler = null;

function sendHttp(res, status, contentType, body) {
  res.writeHead(status, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer'
  });
  res.end(body);
}

const webServer = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const route = url.pathname;

  if (route === '/telegram-webhook' && req.method === 'POST' && webhookHandler) {
    return webhookHandler(req, res);
  }

  if (route === '/health' || route === '/api/health') {
    return sendHttp(res, 200, 'application/json; charset=utf-8', JSON.stringify({
      ok: botRunning, service: 'SEXOMANIA V11', bot: botRunning ? 'running' : 'starting', timestamp: new Date().toISOString()
    }));
  }

  if (route === '/api/status') {
    return sendHttp(res, 200, 'application/json; charset=utf-8', JSON.stringify({
      ok: botRunning, name: 'SEXOMANIA V11', webapp: true, bot: botRunning ? 'running' : 'starting', timestamp: new Date().toISOString()
    }));
  }

  // La WebApp real se sirve desde el proyecto original SEXOMANIA Links.
  // Render actúa como entrada HTTPS para que Telegram pueda abrirla desde el bot.
  if (route === '/' || route === '/index.html' || route === '/admin.html' || route.startsWith('/Logo.webp')) {
    const target = 'https://sexomania-links.vercel.app' + (route === '/' ? '/' : route);
    res.writeHead(302, { Location: target, 'Cache-Control': 'no-store' });
    return res.end();
  }

  const requested = route;
  const filePath = path.normalize(path.join(WEB_ROOT, requested));
  if (filePath !== WEB_ROOT && !filePath.startsWith(WEB_ROOT + path.sep)) return sendHttp(res, 403, 'text/plain; charset=utf-8', 'Forbidden');

  fs.readFile(filePath, (error, data) => {
    if (error) return sendHttp(res, 404, 'text/plain; charset=utf-8', 'Not found');
    const ext = path.extname(filePath);
    const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };
    sendHttp(res, 200, types[ext] || 'application/octet-stream', data);
  });
});

webServer.listen(WEB_PORT, '0.0.0.0', () => {
  console.log('🌐 WebApp SEXOMANIA activa en puerto ' + WEB_PORT);
});

const { Telegraf, session, Markup } = require('telegraf');
const { isAdmin, isOwner, loadAdmins } = require('./config/constantes');
const { ensureStoreTopics, sendToStore, STORE_GROUP_ID } = require('./config/telegramStore');
const { sendNotification, configureNotificationTopic } = require('./config/notificaciones');

const token = process.env.BOT_TOKEN || process.env.TOKEN_BOT;
if (!token) throw new Error('❌ Falta BOT_TOKEN/TOKEN_BOT en las variables de entorno.');

const bot = new Telegraf(token);
const crypto = require('crypto');
const WEBHOOK_SECRET = crypto.createHash('sha256').update(token).digest('hex').slice(0, 32);
webhookHandler = bot.webhookCallback('/telegram-webhook', { secretToken: WEBHOOK_SECRET });
const { prepareMessage, decodeEscapedTelegramHtml, normalizeTemplateFormat, resolveTemplateFormat, parseModeForFormat } = require('./utils/messageFormat');

// Normaliza todos los puntos de salida de texto del bot sin alterar teclados,
// destinatarios ni opciones multimedia. Las opciones explícitas siguen teniendo prioridad.
function instalarMotorFormatoTelegram(telegram) {
  const wrapText = (method, textIndex, optionsIndex, caption = false) => {
    const original = telegram[method].bind(telegram);
    telegram[method] = (...args) => {
      const opts = args[optionsIndex] || {};
      const source = caption ? opts.caption : args[textIndex];
      if (source !== undefined && source !== null) {
        const prepared = prepareMessage(source, opts);
        if (opts.templateFormat) console.log('🎨 FORMATO', method, opts.templateFormat, 'parse_mode=', prepared.options.parse_mode, 'texto=', JSON.stringify(prepared.text.slice(0, 160)));
        if (caption) {
          const captionOptions = { ...prepared.options, caption: prepared.text };
          if (captionOptions.entities) { captionOptions.caption_entities = captionOptions.entities; delete captionOptions.entities; }
          args[optionsIndex] = captionOptions;
        }
        else {
          args[textIndex] = prepared.text;
          args[optionsIndex] = prepared.options;
        }
      }
      return original(...args);
    };
  };
  wrapText('sendMessage', 1, 2);
  wrapText('editMessageText', 3, 4);
  wrapText('sendPhoto', 2, 2, true);
  wrapText('sendVideo', 2, 2, true);
  wrapText('sendAnimation', 2, 2, true);
  wrapText('sendDocument', 2, 2, true);
  wrapText('sendAudio', 2, 2, true);
  wrapText('sendVoice', 2, 2, true);
  wrapText('editMessageCaption', 3, 4, true);
  const originalMedia = telegram.editMessageMedia.bind(telegram);
  telegram.editMessageMedia = (media, ...args) => {
    if (media?.caption) {
      const prepared = prepareMessage(media.caption, media);
      media = { ...prepared.options, ...media, caption: prepared.text };
      delete media.templateFormat;
      delete media.parse_mode;
      if (prepared.options.parse_mode) media.parse_mode = prepared.options.parse_mode;
      if (prepared.options.entities) media.caption_entities = prepared.options.entities;
    }
    return originalMedia(media, ...args);
  };
  const originalGroup = telegram.sendMediaGroup.bind(telegram);
  telegram.sendMediaGroup = (chatId, media, ...args) => {
    const normalized = Array.isArray(media) ? media.map(item => {
      if (!item?.caption) return item;
      const prepared = prepareMessage(item.caption, item);
      const result = { ...item, caption: prepared.text };
      if (prepared.options.parse_mode) result.parse_mode = prepared.options.parse_mode;
      else delete result.parse_mode;
      if (prepared.options.entities) result.caption_entities = prepared.options.entities;
      return result;
    }) : media;
    return originalGroup(chatId, normalized, ...args);
  };
}
instalarMotorFormatoTelegram(bot.telegram);
// Sesión por usuario: los callback_query a veces no traen chat y la clave
// por defecto (usuario:chat) hacía que el flujo iniciado con un botón no se
// viera al enviar el texto siguiente.
bot.use(session({ getSessionKey: ctx => ctx.from ? String(ctx.from.id) : undefined }));

// Ningún botón debe quedar girando porque el mensaje ya no se pueda editar.
bot.use(async (ctx, next) => {
  const originalEdit = ctx.editMessageText?.bind(ctx);
  if (originalEdit) ctx.editMessageText = async (...args) => {
    try { return await originalEdit(...args); }
    catch (error) {
      if (/message is not modified/i.test(error.message || '')) return null;
      try { return await ctx.reply(args[0], args[1]); } catch { return null; }
    }
  };
  // Un solo flujo a la vez: empezar uno nuevo limpia el anterior, y los
  // flujos caducan a los 30 minutos para no consumir mensajes viejos.
  const FLOW_STARTERS = /^(agregar_chat|adm_welcome_text|adm_welcome_photo|cat_add|cat_edit_|chat_cambiar_enlace_|chat_cambiar_nombre_|pub_nueva|pub_edit_content_|template_create|template_edit_|custom_command_create|custom_command_edit_|adm_webapp_add|adm_webapp_edit_|list_create|super_user_search|super_dm_|super_broadcast|super_sec_words|super_admin_add|super_admin_remove|set_principal|set_log|set_origen|set_registro)/;
  if (ctx.callbackQuery?.data && FLOW_STARTERS.test(ctx.callbackQuery.data)) {
    ctx.session = { __flowAt: Date.now() };
  } else if (ctx.session?.__flowAt && Date.now() - ctx.session.__flowAt > 30 * 60 * 1000) {
    ctx.session = {};
  }
  // En callback_query, ctx.reply puede fallar en Telegraf; enviar directo al chat.
  const callbackChatId = ctx.callbackQuery?.message?.chat?.id || ctx.from?.id;
  if (callbackChatId) {
    ctx.reply = (text, extra) => ctx.telegram.sendMessage(callbackChatId, text, extra);
    ctx.replyWithPhoto = (photo, extra) => ctx.telegram.sendPhoto(callbackChatId, photo, extra);
  }
  const originalAnswer = ctx.answerCbQuery?.bind(ctx);
  if (originalAnswer) ctx.answerCbQuery = async (...args) => {
    try { return await originalAnswer(...args); } catch { return null; }
  };
  return next();
});

const userLastMessage = new Map();
const FLOOD_INTERVAL_MS = Number(process.env.FLOOD_INTERVAL_MS || 1500);

let securityCache = { at: 0, config: {} };
async function getSecurityConfig() {
  if (Date.now() - securityCache.at < 60000) return securityCache.config;
  let config = {};
  try {
    const { db } = require('./config/firebase');
    if (db) {
      const doc = await db.collection('config').doc('security').get();
      if (doc.exists) config = doc.data() || {};
    }
  } catch {}
  securityCache = { at: Date.now(), config };
  return config;
}

bot.use(async (ctx, next) => {
  if (!ctx.from || isAdmin(ctx.from.id)) return next();
  const security = await getSecurityConfig();
  if (security.botFilter && ctx.from.is_bot) return;
  const text = String(ctx.message?.text || ctx.message?.caption || '').toLowerCase();
  const words = Array.isArray(security.forbiddenWords) ? security.forbiddenWords : [];
  if (text && words.some(word => word && text.includes(String(word).toLowerCase()))) {
    try { await ctx.deleteMessage(); } catch {}
    if (security.autoBan) {
      try {
        const { db } = require('./config/firebase');
        if (db) await db.collection('usuarios').doc(String(ctx.from.id)).set({ baneado: true, estado: 'baneado', actualizado: new Date() }, { merge: true });
      } catch {}
      return ctx.reply('🚫 Has sido baneado por contenido prohibido.');
    }
    return ctx.reply('❌ Ese contenido no está permitido.');
  }
  return next();
});

bot.use(async (ctx, next) => {
  if (!ctx.message || !ctx.from || isAdmin(ctx.from.id) || ctx.message.text?.startsWith('/')) return next();
  if ((await getSecurityConfig()).antiSpam === false) return next();
  const now = Date.now();
  const last = userLastMessage.get(ctx.from.id) || 0;
  if (now - last < FLOOD_INTERVAL_MS) return;
  userLastMessage.set(ctx.from.id, now);
  if (userLastMessage.size > 10000) userLastMessage.delete(userLastMessage.keys().next().value);
  return next();
});

bot.use(async (ctx, next) => {
  if (!ctx.message || !ctx.message.text || isAdmin(ctx.from && ctx.from.id) || Object.values(ctx.session || {}).some(Boolean)) return next();
  const text = ctx.message.text;
  const hasUrl = /(?:https?:\/\/|www\.|(?:[a-z0-9-]+\.)+(?:com|net|org|xyz|top)(?:\/|\b))/i.test(text);
  if (!text.startsWith('/') && hasUrl) {
    try { await ctx.deleteMessage(); } catch {}
    return ctx.reply('❌ No se permiten enlaces.');
  }
  return next();
});

const bannedCache = new Map();
bot.use(async (ctx, next) => {
  if (!ctx.from || isAdmin(ctx.from.id)) return next();
  const now = Date.now();
  let cached = bannedCache.get(ctx.from.id);
  if (!cached || now - cached.at > 60000) {
    let banned = false;
    try {
      const { db } = require('./config/firebase');
      if (db) {
        const doc = await db.collection('usuarios').doc(String(ctx.from.id)).get();
        banned = Boolean(doc.exists && doc.data()?.baneado);
      }
    } catch {}
    cached = { banned, at: now };
    bannedCache.set(ctx.from.id, cached);
    if (bannedCache.size > 10000) bannedCache.delete(bannedCache.keys().next().value);
  }
  if (!cached.banned) return next();
  if (ctx.callbackQuery) return ctx.answerCbQuery('🚫 Tu cuenta está baneada.', { show_alert: true });
  if (ctx.message?.chat?.type === 'private') return ctx.reply('🚫 Tu cuenta está baneada.');
  return;
});

async function registrarUsuario(ctx) {
  if (!ctx.from || !ctx.from.id) return;

  const user = ctx.from;
  const nombre = [user.first_name, user.last_name].filter(Boolean).join(' ') || 'Sin nombre';
  const username = user.username ? '@' + user.username : 'Sin username';

  try {
    const { db } = require('./config/firebase');
    if (db) {
      const ref = db.collection('usuarios').doc(String(user.id));
      const existing = await ref.get();
      await ref.set({
        id: user.id,
        first_name: user.first_name || '',
        last_name: user.last_name || '',
        username: user.username || null,
        language_code: user.language_code || null,
        esAdmin: isAdmin(user.id),
        estado: existing.exists ? (existing.data()?.estado || 'activo') : 'activo',
        baneado: existing.exists ? Boolean(existing.data()?.baneado) : false,
        fechaIngreso: existing.exists ? (existing.data()?.fechaIngreso || new Date()) : new Date(),
        ultimaActividad: new Date()
      }, { merge: true });
    }
  } catch (dbError) {
    console.error('❌ Error guardando usuario en Firestore:', dbError.message);
  }

  const mensaje = [
    '👤 <b>REGISTRO DE USUARIO</b>',
    '',
    '🆔 ID: <code>' + user.id + '</code>',
    '👤 Nombre: ' + escapeHtml(nombre),
    '🔗 Username: ' + escapeHtml(username),
    '🌐 Idioma: ' + escapeHtml(user.language_code || 'No indicado'),
    '👑 Admin: ' + (isAdmin(user.id) ? 'Sí' : 'No'),
    '',
    '📅 Registro: ' + new Date().toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })
  ].join('\n');

  try {
    await sendToStore(ctx.telegram, 'usuarios', mensaje, { parse_mode: 'HTML' });
    await sendNotification(ctx.telegram, mensaje, { parse_mode: 'HTML' });
  } catch (storeError) {
    console.error('❌ Error registrando usuario en Telegram Store:', storeError.message);
  }
}

async function getFotoBienvenida() {
  const { db } = require('./config/firebase');
  if (!db) return null;
  try {
    const doc = await db.collection('config').doc('bot').get();
    return doc.exists ? (doc.data().welcomePhoto || null) : null;
  } catch (error) {
    console.error('❌ Error leyendo bienvenida:', error.message);
    return null;
  }
}

function ctxUserMentionSafe(nombre, userId) { return userId ? '<a href="tg://user?id=' + Number(userId) + '">' + escapeHtml(nombre) + '</a>' : escapeHtml(nombre); }

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
}

async function getWelcomeText(nombre, userId) {
  const { db } = require('./config/firebase');
  let template = DEFAULT_WELCOME_TEXT;
  let formato = 'AUTO';
  if (db) {
    try {
      const doc = await db.collection('config').doc('bot').get();
      if (doc.exists && doc.data().welcomeText) {
        template = doc.data().welcomeText;
        formato = normalizeTemplateFormat(doc.data().welcomeFormat);
      }
    } catch (error) { console.error('❌ Error leyendo texto de bienvenida:', error.message); }
  }
  template = decodeEscapedTelegramHtml(template);
  const resolved = resolveTemplateFormat(formato, template);
  console.log('🎨 BIENVENIDA formato=', formato, 'resuelto=', resolved, 'texto=', JSON.stringify(template.slice(0, 160)));
  const escapeMarkdown = v => String(v ?? '').replace(/([_*`[])/g, '\\$1');
  const escapeMarkdownV2 = v => String(v ?? '').replace(/([_*[\]()~`>#+\-=|{}.!\\])/g, '\\$1');
  const valuesFor = mode => ({
    nombre: mode === 'HTML' ? escapeHtml(nombre)
      : mode === 'MARKDOWN' ? escapeMarkdown(nombre)
      : mode === 'MARKDOWNV2' ? escapeMarkdownV2(nombre)
      : String(nombre ?? ''),
    mention: !userId ? (mode === 'HTML' ? escapeHtml(nombre) : String(nombre ?? ''))
      : mode === 'HTML' ? ctxUserMentionSafe(nombre, userId)
      : mode === 'MARKDOWN' ? '[' + escapeMarkdown(nombre) + '](tg://user?id=' + Number(userId) + ')'
      : mode === 'MARKDOWNV2' ? '[' + escapeMarkdownV2(nombre) + '](tg://user?id=' + Number(userId) + ')'
      : String(nombre ?? '')
  });
  const replaceIn = (text, mode) => {
    const values = valuesFor(mode);
    return String(text).replace(/\{nombre\}/g, values.nombre).replace(/\{mention\}/g, values.mention);
  };
  let text;
  if (resolved === 'RICH_MESSAGE') {
    try {
      const rich = JSON.parse(template);
      const walk = (value, key) => {
        if (typeof value === 'string') {
          return replaceIn(value, key === 'html' ? 'HTML' : key === 'markdown' ? 'MARKDOWN' : 'OFF');
        }
        if (Array.isArray(value)) return value.map(item => walk(item, key));
        if (value && typeof value === 'object') {
          return Object.fromEntries(Object.entries(value).map(([k, item]) => [k, walk(item, k)]));
        }
        return value;
      };
      text = JSON.stringify(walk(rich, ''));
    } catch {
      text = replaceIn(template, 'OFF');
    }
  } else {
    text = replaceIn(template, resolved);
  }
  return { text, formato };
}

function getWelcomeKeyboard() {
  return Markup.inlineKeyboard([
    [
      { text: '👥 ✚ 𝙂𝙍𝙐𝙋𝙊', url: ADD_GROUP_URL, style: 'danger' },
      { text: '📣 ✚ 𝘾𝘼𝙉𝘼𝙇', url: ADD_CHANNEL_URL, style: 'danger' }
    ],
    [
      { text: '📁 𝘾𝘼𝙏𝙀𝙂𝙊𝙍𝙄𝘼𝙎', callback_data: 'ver_categorias_user', style: 'success' },
      { text: '🗂️ 𝙈𝙄𝙎 𝘾𝙃𝘼𝙏𝙎', callback_data: 'mis_chats', style: 'success' }
    ],
    [
      { text: '🖥️ 𝙋𝘼𝙉𝙀𝙇', web_app: { url: WEBAPP_URL }, style: 'primary' },
      { text: '📢 𝘾𝘼𝙉𝘼𝙇 𝙊𝙁𝙄𝘾𝙄𝘼𝙇', url: OFFICIAL_CHANNEL_URL, style: 'primary' }
    ],
    [
      { text: '💟 𝘽𝙊𝙏𝙊𝙉𝙀𝙍𝘼', url: BOTONERA_URL, style: 'danger' },
      { text: '📝 𝙇𝙄𝙎𝙏𝘼𝙎', url: LISTAS_URL, style: 'danger' }
    ]
  ]);
}

bot.start(async ctx => {
  try {
    const payload = String(ctx.startPayload || '');
    const match = payload.match(/^c_([A-Za-z0-9_-]{1,60})$/);
    if (match) {
      const { getWebAppChat } = require('./config/webappData');
      const { prepararFotoTelegram, obtenerFotoChatTelegram } = require('./utils/webappExtractor');
      const { crearPublicacionChat } = require('./config/plantillas');
      try { await sendToStore(ctx.telegram, 'inicio_webapp', '🟢 <b>INICIO DE LA WEBAPP</b>\n\n👤 Usuario: <code>' + ctx.from.id + '</code>\n🔗 Publicación: <code>' + escapeHtml(match[1]) + '</code>', { parse_mode: 'HTML' }); } catch (logError) { console.error('❌ Registro de inicio WebApp:', logError.message); }
      const chat = await getWebAppChat(match[1]);
      if (!chat || chat.activo === false) return ctx.reply('❌ Esta publicación ya no está disponible.');
      const rows = [[
        { text: '1⭐', callback_data: 'chat_rate_' + chat.id + '_1', style: 'danger' },
        { text: '2⭐', callback_data: 'chat_rate_' + chat.id + '_2', style: 'danger' },
        { text: '3⭐', callback_data: 'chat_rate_' + chat.id + '_3', style: 'success' },
        { text: '4⭐', callback_data: 'chat_rate_' + chat.id + '_4', style: 'success' },
        { text: '5⭐', callback_data: 'chat_rate_' + chat.id + '_5', style: 'success' }
      ]];
      if (chat.link) rows.push([{ text: '⚡ 𝙐𝙉𝙀𝙏𝙀 𝘼𝙌𝙐𝙄 ⚡', url: String(chat.link), style: 'primary' }]);
      const publicacion = await crearPublicacionChat(chat);
      const caption = publicacion.text;
      const foto = prepararFotoTelegram(chat.foto) || await obtenerFotoChatTelegram(ctx.telegram, chat.id);
      if (foto) {
        try {
          if (caption.length <= 900) return await ctx.replyWithPhoto(foto, { caption, templateFormat: publicacion.formato, parse_mode: publicacion.parse_mode, reply_markup: { inline_keyboard: rows } });
          await ctx.replyWithPhoto(foto);
        } catch (photoError) {
          console.error('❌ Foto publicación WebApp, enviando solo texto:', photoError.message);
        }
      }
      return ctx.reply(caption, { templateFormat: publicacion.formato, parse_mode: publicacion.parse_mode, reply_markup: { inline_keyboard: rows } });
    }
    await registrarUsuario(ctx);
    try { await sendToStore(ctx.telegram, 'inicio_bot', '🟢 <b>INICIO DEL BOT</b>\n\n👤 Usuario: <code>' + ctx.from.id + '</code>\n📛 Nombre: ' + escapeHtml([ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ') || 'Sin nombre') + '\n🔗 Username: ' + escapeHtml(ctx.from.username ? '@' + ctx.from.username : 'Sin username'), { parse_mode: 'HTML' }); } catch (logError) { console.error('❌ Registro de inicio del bot:', logError.message); }
    const nombre = ctx.from.first_name || 'bebé';
    const foto = await getFotoBienvenida();
    const keyboard = getWelcomeKeyboard();
    const bienvenida = await getWelcomeText(nombre, ctx.from.id);
    if (foto) await ctx.replyWithPhoto(foto, { caption: bienvenida.text, templateFormat: bienvenida.formato, parse_mode: parseModeForFormat(bienvenida.formato, bienvenida.text), ...keyboard });
    else await ctx.reply(bienvenida.text, { templateFormat: bienvenida.formato, reply_markup: keyboard.reply_markup });
  } catch (e) {
    console.error('❌ Error en /start:', e);
    await ctx.reply('🔥 Bienvenid@ a SEXOMANIA.');
  }
});

bot.action('add_group_channel', async ctx => {
  await ctx.editMessageText('👥 ✚ GRUPO / CANAL\n\nSelecciona dónde quieres agregar SEXOMANIA:', Markup.inlineKeyboard([
    [{ text: '👥 AGREGAR A GRUPO', url: ADD_GROUP_URL, style: 'primary' }],
    [{ text: '📣 AGREGAR A CANAL', url: ADD_CHANNEL_URL, style: 'success' }],
    [{ text: '⬅️ VOLVER', callback_data: 'start_menu', style: 'danger' }]
  ]));
  await ctx.answerCbQuery();
});

bot.action('start_menu', async ctx => {
  const nombre = ctx.from?.first_name || 'bebé';
  const foto = await getFotoBienvenida();
  const keyboard = getWelcomeKeyboard();
  const bienvenida = await getWelcomeText(nombre, ctx.from?.id);
  try {
    if (foto) await ctx.editMessageMedia({ type: 'photo', media: foto, caption: bienvenida.text, templateFormat: bienvenida.formato, parse_mode: parseModeForFormat(bienvenida.formato, bienvenida.text) }, keyboard);
    else await ctx.editMessageText(bienvenida.text, { templateFormat: bienvenida.formato, reply_markup: keyboard.reply_markup });
  } catch {
    try { await ctx.reply(bienvenida.text, { templateFormat: bienvenida.formato, reply_markup: keyboard.reply_markup }); } catch {}
  }
  await ctx.answerCbQuery();
});


bot.command('vincular', async ctx => {
  if (!isOwner(ctx.from?.id)) return ctx.reply('⛔ Este comando está reservado al propietario del bot.');
  await ctx.reply('⏳ Comprobando el Telegram Store y vinculando los temas...');
  try {
    const result = await ensureStoreTopics(bot);
    const created = result.createdTopics || []; const existing = result.existingTopics || []; const errors = result.errors || [];
    const lines = ['🧵 <b>RESULTADO DE VINCULACIÓN</b>', '', '📁 Grupo: <code>' + STORE_GROUP_ID + '</code>', '🟢 Creados: ' + created.length, '♻️ Ya vinculados: ' + existing.length, '❌ Errores: ' + errors.length, ''];
    if (created.length) lines.push('<b>CREADOS</b>', ...created.map(t => '• ' + escapeHtml(t.name) + ' — <code>' + t.threadId + '</code>'), '');
    if (existing.length) lines.push('<b>YA EXISTÍAN</b>', ...existing.map(t => '• ' + escapeHtml(t.name) + ' — <code>' + t.threadId + '</code>'), '');
    if (errors.length) lines.push('<b>ERRORES</b>', ...errors.map(t => '• ' + escapeHtml(t.name) + ': ' + escapeHtml(t.message)));
    if (!errors.length) lines.push('✅ <b>Los 12 temas están vinculados correctamente.</b>');
    await ctx.reply(lines.join('\n'), { parse_mode: 'HTML' });
  } catch (error) { console.error('❌ /vincular:', error); await ctx.reply('❌ No se pudo vincular el Telegram Store.\n\n' + escapeHtml(error.message)); }
});

bot.command('ayuda', async ctx => {
  try { await sendToStore(ctx.telegram, 'soporte', '⚠️ <b>SOLICITUD DE AYUDA DEL SOPORTE</b>\n\n👤 Usuario: <code>' + ctx.from.id + '</code>\n📛 Nombre: ' + escapeHtml([ctx.from.first_name, ctx.from.last_name].filter(Boolean).join(' ') || 'Sin nombre') + '\n🔗 Username: ' + escapeHtml(ctx.from.username ? '@' + ctx.from.username : 'Sin username'), { parse_mode: 'HTML' }); }
  catch (error) { console.error('❌ Registro de solicitud de soporte:', error.message); }
  return ctx.reply('🆘 Describe tu problema o contacta con el equipo de soporte. Tu solicitud quedó registrada si el Telegram Store está disponible.');
});

bot.command('cancel', async ctx => {
  if (ctx.session) ['esperandoCanal','cambiandoEnlace','cambiandoNombre','adminCategoryAction','publicacion','publicacionEdit','userAddChat','adminWelcomeText','adminWelcomePhoto','superAdminAction','superSearch','superDM','superBroadcast','superWords','listCreate','templateCreate','templateEdit','customCommandFlow','webappAdminCreate','webappAdminEdit','categoryMigrationReady'].forEach(k => delete ctx.session[k]);
  await ctx.reply('✅ Operación cancelada.');
});

bot.command('setnotificaciones', async ctx => {
  if (!isAdmin(ctx.from && ctx.from.id)) return ctx.reply('⛔ Solo administradores.');
  try {
    const result = await configureNotificationTopic(ctx);
    await ctx.reply('✅ GRUPO DE NOTIFICACIONES CONFIGURADO\n\n' +
      '📣 Grupo: ' + result.groupTitle + '\n' +
      '🧵 Tema ID: ' + result.threadId + '\n\n' +
      'A partir de ahora las alertas del bot se enviarán a este tema.');
    await sendNotification(ctx.telegram, '🟢 <b>NOTIFICACIONES ACTIVADAS</b>\n\nEste tema quedó configurado para recibir alertas de SEXOMANIA.', { parse_mode: 'HTML' });
  } catch (error) {
    console.error('❌ /setnotificaciones:', error.message);
    await ctx.reply('❌ No se pudo configurar el grupo de notificaciones.\n\n' + error.message);
  }
});

bot.command('setfoto', async ctx => {
  if (!isAdmin(ctx.from && ctx.from.id)) return ctx.reply('❌ Solo administradores.');
  const { db } = require('./config/firebase');
  if (!db) return ctx.reply('❌ Firebase no está configurado.');
  let nuevaFoto = null;
  if (ctx.message.reply_to_message && ctx.message.reply_to_message.photo && ctx.message.reply_to_message.photo.length) {
    nuevaFoto = ctx.message.reply_to_message.photo[ctx.message.reply_to_message.photo.length - 1].file_id;
  } else {
    const args = ctx.message.text.trim().split(/\s+/);
    if (args[1]) nuevaFoto = args[1];
  }
  if (!nuevaFoto) return ctx.reply('Responde a una foto con /setfoto o proporciona una URL.');
  try {
    await db.collection('config').doc('bot').set({ welcomePhoto: nuevaFoto }, { merge: true });
    await ctx.reply('✅ Foto de bienvenida actualizada.');
  } catch (error) {
    console.error('❌ /setfoto:', error);
    await ctx.reply('❌ No pude guardar la foto.');
  }
});

require('./handlers/admin/panel').register(bot);
const canalesHandler = require('./handlers/admin/canales');
canalesHandler.setupCanalesHandler(bot);
bot.use(canalesHandler.canalesMiddleware());
require('./handlers/admin/chats')(bot);
require('./handlers/admin/users')(bot);
require('./handlers/admin/publicaciones')(bot);
require('./handlers/admin/advanced')(bot);
require('./handlers/admin/plantillas')(bot);
require('./handlers/admin/comandos')(bot);
require('./handlers/admin/webapp')(bot);
require('./handlers/admin/categoryMigration')(bot);
require('./handlers/admin/super')(bot);
require('./handlers/user/menu')(bot);

bot.action('ayuda', async ctx => {
  try { await sendToStore(ctx.telegram, 'soporte', '⚠️ <b>SOLICITUD DE AYUDA DEL SOPORTE</b>\n\n👤 Usuario: <code>' + ctx.from.id + '</code>\n🔗 Username: ' + escapeHtml(ctx.from.username ? '@' + ctx.from.username : 'Sin username'), { parse_mode: 'HTML' }); }
  catch (error) { console.error('❌ Registro de solicitud de soporte:', error.message); }
  await ctx.reply('🆘 Usa /start para volver al menú o /ayuda para registrar una solicitud de soporte.');
});

bot.catch((error, ctx) => {
  console.error('❌ Error no controlado:', {
    updateId: ctx && ctx.update && ctx.update.update_id,
    userId: ctx && ctx.from && ctx.from.id,
    message: error && error.message,
    stack: error && error.stack
  });
});

console.log('✅ Handlers cargados. Seguridad y panel activos.');

(async () => {
  try {
    await loadAdmins();
    await ensureStoreTopics(bot);
  } catch (error) {
    console.error('⚠️ Inicialización parcial (el bot continuará sin completar Telegram Store):', error.message);
  }
  const failStartup = error => {
    botRunning = false;
    console.error('❌ No se pudo iniciar el bot:', error);
    webServer.close(() => process.exit(1));
    setTimeout(() => process.exit(1), 5000).unref();
  };
  try {
    // launch() en modo polling no se resuelve hasta que el bot se detiene,
    // así que primero se valida el token y luego se deja corriendo.
    await bot.telegram.getMe();
    botRunning = true;
    console.log('🔥 SEXOMANIA V11 encendido.');
    const launchWithRetry = async (attempt = 1) => {
      try {
        await bot.launch();
      } catch (error) {
        const conflict = error?.response?.error_code === 409 || /409|Conflict/i.test(error?.message || '');
        if (!conflict || attempt >= 20) return failStartup(error);
        console.error('⚠️ Otra instancia del bot está en polling (409). Reintentando en 15s, intento ' + attempt + '/20.');
        setTimeout(() => launchWithRetry(attempt + 1), 20000);
      }
    };
    const externalUrl = process.env.RENDER_EXTERNAL_URL || process.env.WEBHOOK_URL;
    if (externalUrl) {
      // Webhook: Telegram entrega los updates solo a esta instancia y
      // cualquier otra en polling con el mismo token deja de recibirlos.
      await bot.telegram.setWebhook(externalUrl.replace(/\/$/, '') + '/telegram-webhook', { secret_token: WEBHOOK_SECRET });
      console.log('🔗 Webhook activo en ' + externalUrl.replace(/\/$/, '') + '/telegram-webhook');
    } else {
      setTimeout(() => launchWithRetry(), 25000);
    }
  } catch (error) {
    failStartup(error);
  }
})();

process.once('SIGINT', () => { botRunning = false; bot.stop('SIGINT'); webServer.close(); });
process.once('SIGTERM', () => { botRunning = false; bot.stop('SIGTERM'); webServer.close(); });
