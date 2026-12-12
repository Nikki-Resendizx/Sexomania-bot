const { Markup } = require('telegraf');
const { db } = require('../../config/firebase');
const { getWebAppChats, getWebAppChat, getWebAppSections } = require('../../config/webappData');
const { sendToStore } = require('../../config/telegramStore');
const { isAdmin, ESTADOS_CHAT } = require('../../config/constantes');
const { getCategorias } = require('../../config/categorias');
const { getCategoryByLabel } = require('../../config/catalogoCategorias');
const { getMenuInline } = require('../../utils/keyboards');
const { prepararFotoTelegram } = require('../../utils/webappExtractor');
const { crearTextoPublicacionChat } = require('../../config/plantillas');

function guardUser(ctx) {
  return Boolean(ctx.from?.id);
}

function escapeHtmlStore(value) {
  return String(value || '').replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
}

async function editUserMenuMessage(ctx, text, keyboard, options = {}) {
  const message = ctx.callbackQuery?.message;
  if (!message) return ctx.reply(text, { ...options, ...keyboard });

  // El menú de bienvenida puede ser una foto. Telegram no permite editar
  // el texto de un mensaje multimedia con editMessageText.
  if (message.photo || message.video || message.animation) {
    if (text.length <= 900) {
      try {
        return await ctx.editMessageCaption(text, { ...options, ...keyboard });
      } catch (error) {
        console.warn('⚠️ No se pudo editar el caption del menú:', error.message);
      }
    }
    try { await ctx.deleteMessage(); } catch {}
    return ctx.reply(text, { ...options, ...keyboard });
  }

  try {
    return await ctx.editMessageText(text, { ...options, ...keyboard });
  } catch (error) {
    console.warn('⚠️ No se pudo editar el mensaje del menú:', error.message);
    return ctx.reply(text, { ...options, ...keyboard });
  }
}

async function renderUserCategories(ctx, edit = false) {
  const categorias = await getWebAppSections();
  const rows = categorias.map((cat, i) => [
    Markup.button.callback((i + 1) + '. ' + String(cat), 'user_cat_' + i)
  ]);
  rows.push([Markup.button.callback('⬅️ INICIO', 'user_home', { style: 'danger' })]);
  const text = categorias.length
    ? '📁 CATEGORÍAS\\n\\nSelecciona una categoría con chats publicados en la WebApp:'
    : '📁 CATEGORÍAS\\n\\nTodavía no hay chats publicados en las categorías de la WebApp.';
  const keyboard = Markup.inlineKeyboard(rows);
  if (edit) await editUserMenuMessage(ctx, text, keyboard);
  else await ctx.reply(text, keyboard);
}
function setupUserHandler(bot) {
  bot.action('ver_categorias_user', async ctx => {
    if (!guardUser(ctx)) return ctx.answerCbQuery('Sesión no disponible', { show_alert: true });
    await renderUserCategories(ctx, true);
    await ctx.answerCbQuery();
  });

  bot.action(/^user_cat_(\d+)$/, async ctx => {
    if (!guardUser(ctx)) return ctx.answerCbQuery('Sesión no disponible', { show_alert: true });
    let categorias;
    try {
      categorias = await getWebAppSections();
    } catch (error) {
      console.error('❌ Error cargando categorías de la WebApp:', error.message);
      return ctx.answerCbQuery('No pude cargar las categorías publicadas.', { show_alert: true });
    }
    const categoria = categorias[Number(ctx.match[1])];
    if (!categoria) return ctx.answerCbQuery('Categoría no encontrada', { show_alert: true });

    let chats;
    try {
      chats = await getWebAppChats({ section: categoria, onlyActive: true, limit: 50 });
    } catch (error) {
      console.error('❌ Error cargando categoría:', error.message);
      await ctx.answerCbQuery('No pude cargar esta categoría. Intenta de nuevo.', { show_alert: true });
      return;
    }

    const rows = [];
    const lines = ['📁 ' + categoria, '', 'Selecciona un canal o grupo:'];
    if (!chats.length) {
      lines.push('No hay canales o grupos publicados en esta categoría.');
    } else {
      chats.forEach((chat) => {
        rows.push([Markup.button.callback(
          '📺 ' + String(chat.nombre || 'Sin nombre').slice(0, 50),
          'user_chat_' + chat.id
        )]);
      });
    }
    rows.push([Markup.button.callback('⬅️ CATEGORÍAS', 'ver_categorias_user', { style: 'danger' })]);
    rows.push([Markup.button.callback('🏠 INICIO', 'user_home', { style: 'danger' })]);
    await editUserMenuMessage(ctx, lines.join('\n'), Markup.inlineKeyboard(rows));
    await ctx.answerCbQuery();
  });

  bot.action(/^user_(chat|my_chat)_(.+)$/, async ctx => {
    if (!guardUser(ctx)) return ctx.answerCbQuery('Sesión no disponible', { show_alert: true });
    try {
      // Categorías solo muestra chats activos; Mis chats también permite
      // consultar la plantilla de los registros propios aún pendientes.
      const ownChat = ctx.match[1] === 'my_chat';
      const chat = await getWebAppChat(String(ctx.match[2]));
      if (!chat) return ctx.answerCbQuery('Publicación no encontrada', { show_alert: true });
      if (!ownChat && chat.activo === false) return ctx.answerCbQuery('Este enlace ya no está disponible', { show_alert: true });
      if (ownChat && Number(chat.solicitante) !== Number(ctx.from.id) && !isAdmin(ctx.from.id)) {
        return ctx.answerCbQuery('Este chat no pertenece a tu cuenta', { show_alert: true });
      }

      const caption = await crearTextoPublicacionChat(chat);
      const foto = prepararFotoTelegram(chat.foto);
      const rows = [[
        Markup.button.callback('1⭐', 'chat_rate_' + chat.id + '_1', { style: 'danger' }),
        Markup.button.callback('2⭐', 'chat_rate_' + chat.id + '_2', { style: 'danger' }),
        Markup.button.callback('3⭐', 'chat_rate_' + chat.id + '_3', { style: 'success' }),
        Markup.button.callback('4⭐', 'chat_rate_' + chat.id + '_4', { style: 'success' }),
        Markup.button.callback('5⭐', 'chat_rate_' + chat.id + '_5', { style: 'success' })
      ]];
      if (chat.link) rows.push([Markup.button.url('⚡ 𝙐𝙉𝙀𝙏𝙀 𝘼𝙌𝙐𝙄 ⚡', String(chat.link), { style: 'primary' })]);
      rows.push([Markup.button.callback(ownChat ? '⬅️ VOLVER A MIS CHATS' : '⬅️ VOLVER A CATEGORÍAS', ownChat ? 'mis_chats' : 'ver_categorias_user', { style: 'danger' })]);
      rows.push([Markup.button.callback('🏠 INICIO', 'user_home', { style: 'danger' })]);
      const keyboard = Markup.inlineKeyboard(rows);

      // Las data:image/base64 se convierten únicamente en memoria.
      // No se crea archivo temporal y no se escribe nada en Firebase.
      if (foto) {
        // Telegram limita a 1024 caracteres el caption de una foto.
        // Si la plantilla supera ese límite, se envía la foto y después el texto completo.
        if (caption.length <= 900) {
          await ctx.replyWithPhoto(foto, { caption, parse_mode: 'HTML', ...keyboard });
        } else {
          await ctx.replyWithPhoto(foto);
          await ctx.reply(caption, { parse_mode: 'HTML', ...keyboard });
        }
        return ctx.answerCbQuery('📸 Foto y plantilla de publicación enviadas');
      }

      await ctx.reply(caption, { parse_mode: 'HTML', ...keyboard });
      await ctx.answerCbQuery('Datos extraídos de la WebApp');
    } catch (error) {
      console.error('❌ Extracción WebApp:', error.message);
      await ctx.answerCbQuery('No pude extraer los datos', { show_alert: true });
    }
  });

  bot.action(/^chat_rate_(.+)_([1-5])$/, async ctx => {
    if (!db) return ctx.answerCbQuery('Valoraciones no disponibles', { show_alert: true });
    const chatId = String(ctx.match[1]);
    const score = Number(ctx.match[2]);
    const userId = Number(ctx.from?.id);
    try {
      const chatRef = db.collection('chats').doc(chatId);
      const chatSnap = await chatRef.get();
      if (!chatSnap.exists) return ctx.answerCbQuery('Publicación no encontrada', { show_alert: true });
      const voteRef = db.collection('chat_ratings').doc(chatId + '_' + userId);
      await voteRef.set({ chatId, userId, score, updatedAt: new Date() }, { merge: true });
      const votes = await db.collection('chat_ratings').where('chatId', '==', chatId).get();
      const total = votes.docs.reduce((sum, doc) => sum + Number(doc.data()?.score || 0), 0);
      const count = votes.size;
      const average = count ? Math.round((total / count) * 100) / 100 : 0;
      await chatRef.set({ estrellas: average, ratingCount: count, ratingUpdatedAt: new Date() }, { merge: true });
      return ctx.answerCbQuery('⭐ Valoración guardada: ' + score + '/5');
    } catch (error) {
      console.error('❌ Error guardando valoración:', error.message);
      return ctx.answerCbQuery('No pude guardar tu valoración', { show_alert: true });
    }
  });

  bot.action('mis_chats', async ctx => {
    if (!guardUser(ctx)) return ctx.answerCbQuery('Sesión no disponible', { show_alert: true });
    let chats;
    try {
      chats = await getWebAppChats({ requesterId: ctx.from.id, limit: 50 });
    } catch (error) {
      console.error('❌ Error cargando Mis chats:', error.message);
      await ctx.answerCbQuery('No pude consultar tus chats. Intenta de nuevo.', { show_alert: true });
      return;
    }

    const lines = ['🗂️ MIS GRUPOS Y CANALES', '', 'Selecciona un chat para abrir su plantilla con sus propios datos:'];
    const rows = [];
    if (!chats.length) {
      lines.push('', 'Todavía no has registrado ningún canal o grupo.');
    } else {
      chats.forEach((chat) => {
        const status = chat.estado || (chat.activo ? 'activo' : 'pendiente');
        rows.push([Markup.button.callback(
          (chat.activo ? '🟢 ' : '🟡 ') + String(chat.nombre || chat.id).slice(0, 42) + ' · ' + status,
          'user_my_chat_' + chat.id
        )]);
      });
    }
    rows.push([Markup.button.callback('➕ AGREGAR', 'agregar_chat', { style: 'primary' })]);
    rows.push([Markup.button.callback('🏠 INICIO', 'user_home')]);

    await editUserMenuMessage(ctx, lines.join('\n'), Markup.inlineKeyboard(rows));
    await ctx.answerCbQuery();
  });

  bot.action('agregar_chat', async ctx => {
    if (!guardUser(ctx)) return ctx.answerCbQuery('Sesión no disponible', { show_alert: true });
    ctx.session = ctx.session || {};
    ctx.session.userAddChat = true;
    await ctx.reply('<b>AGREGAR CANAL O GRUPO</b>\n\nReenvía aquí un mensaje del canal/grupo o escribe su ID (-100...).\n\n/cancel para cancelar.', { parse_mode: 'HTML' });
    await ctx.answerCbQuery();
  });

  bot.action('user_home', async ctx => {
    if (!guardUser(ctx)) return ctx.answerCbQuery('Sesión no disponible', { show_alert: true });
    await editUserMenuMessage(ctx, '🔥 <b>SEXOMANIA</b> 🔥\n\nSelecciona una opción:', getMenuInline(), { parse_mode: 'HTML' });
    await ctx.answerCbQuery();
  });

  bot.action(/^user_add_cat_(-?\d+)_(\d+)$/, async ctx => {
    if (!guardUser(ctx)) return ctx.answerCbQuery('Sesión no disponible', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });

    const chatId = ctx.match[1];
    const categorias = await getCategorias();
    const categoria = categorias[Number(ctx.match[2])];
    if (!categoria) return ctx.answerCbQuery('Categoría no encontrada', { show_alert: true });

    const ref = db.collection('chats').doc(chatId);
    const doc = await ref.get();
    if (!doc.exists || doc.data()?.solicitante !== ctx.from.id) {
      return ctx.answerCbQuery('Registro no encontrado', { show_alert: true });
    }

    const stableCategory = getCategoryByLabel(categoria);
    await ref.set({
      categoria: stableCategory?.label || categoria,
      categoriaId: stableCategory?.id || null,
      seccion: stableCategory?.seccion || categoria,
      actualizado: new Date(),
      aprobado: false,
      activo: false,
      pendiente: true,
      estado: ESTADOS_CHAT.PENDIENTE
    }, { merge: true });

    if (ctx.session) ctx.session.userAddChat = null;
    await ctx.editMessageText('✅ <b>Solicitud registrada</b>\n\n📁 Categoría: ' + String(categoria).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '\n\nUn administrador revisará el canal o grupo.', {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([[Markup.button.callback('🏠 INICIO', 'user_home')]])
    });
    await ctx.answerCbQuery('✅ Guardado');
  });

  bot.on('message', async (ctx, next) => {
    if (isAdmin(ctx.from?.id) || !ctx.session?.userAddChat || !ctx.message) return next();

    let chatId = ctx.message.forward_from_chat?.id || ctx.message.forward_origin?.chat?.id;
    if (!chatId && typeof ctx.message.text === 'string' && /^-100\d+$/.test(ctx.message.text.trim())) {
      chatId = Number(ctx.message.text.trim());
    }
    if (!chatId) return ctx.reply('❌ No pude identificar el canal/grupo. Reenvía un mensaje suyo o envía un ID -100...');

    if (!db) return ctx.reply('❌ Base de datos no disponible.');
    try {
      const chat = await ctx.telegram.getChat(chatId);
      const title = chat.title || chat.first_name || 'Sin nombre';
      const username = chat.username || null;
      const enlace = chat.invite_link || (username ? 'https://t.me/' + username : 'Sin enlace');
      const ref = db.collection('chats').doc(String(chatId));
      const existing = await ref.get();

      if (existing.exists && existing.data()?.solicitante && existing.data().solicitante !== ctx.from.id) {
        ctx.session.userAddChat = null;
        return ctx.reply('❌ Ese canal/grupo ya fue registrado por otro usuario.');
      }

      await ref.set({
        id: chatId,
        nombre: title,
        username,
        enlace,
        link: enlace === 'Sin enlace' ? '' : enlace,
        seccion: '',
        tipo: chat.type === 'channel' ? 'canal' : 'grupo',
        solicitante: ctx.from.id,
        fechaRegistro: existing.exists ? (existing.data()?.fechaRegistro || new Date()) : new Date(),
        aprobado: false,
        activo: false,
        pendiente: true,
        estado: ESTADOS_CHAT.PENDIENTE,
        baneadoAdmin: false,
        autoBaneado: false,
        isPrivate: !username
      }, { merge: true });

      try {
        await sendToStore(
          ctx.telegram,
          'categorias',
          '📥 <b>NUEVA SOLICITUD DE GRUPO/CANAL</b>\n\n' +
          '🆔 ID: <code>' + chatId + '</code>\n' +
          '📺 Nombre: ' + escapeHtmlStore(title) + '\n' +
          '👤 Usuario: <code>' + ctx.from.id + '</code>\n' +
          '📌 Estado: <b>PENDIENTE</b>',
          { parse_mode: 'HTML' }
        );
      } catch (storeError) {
        console.error('❌ Store solicitud:', storeError.message);
      }

      ctx.session.userAddChat = null;
      const categorias = await getCategorias();
      const rows = categorias.map((cat, i) => [
        Markup.button.callback((i + 1) + '. ' + String(cat), 'user_add_cat_' + chatId + '_' + i)
      ]);
      rows.push([Markup.button.callback('❌ CANCELAR', 'user_home')]);
      return ctx.reply('📺 <b>' + String(title).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') + '</b>\n\nSelecciona la categoría para enviar la solicitud:', {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard(rows)
      });
    } catch (error) {
      console.error('❌ Registro de chat:', error.message);
      return ctx.reply('❌ No pude acceder a ese canal/grupo. Comprueba que el bot pueda verlo.');
    }
  });
}

module.exports = setupUserHandler;
