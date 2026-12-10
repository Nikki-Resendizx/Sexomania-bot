const { Markup } = require('telegraf');
const { db } = require('../../config/firebase');
const { extraerInfoChat } = require('../../utils/extractor');
const { getDetallesChatKeyboard } = require('../../utils/keyboards');
const { ESTADOS_CHAT, isAdmin } = require('../../config/constantes');
const { getCategorias } = require('../../config/categorias');
const { getCategoryByLabel } = require('../../config/catalogoCategorias');

function setupChatsHandler(bot) {
  const guard = ctx => isAdmin(ctx.from?.id);

  // /info chat
  bot.command('info', async (ctx) => {
    if (!guard(ctx)) return ctx.reply('⛔ Solo administradores.');
    if (!db) return ctx.reply('❌ Base de datos no configurada.');
    let args = (ctx.message.text || '').trim().split(/\s+/);
    let chatId = args[1] || ctx.message.reply_to_message?.forward_from_chat?.id || ctx.message.reply_to_message?.forward_origin?.chat?.id;
    if (!chatId) return ctx.reply('Uso: /info <ID del chat> o responde a un mensaje del canal/grupo.');
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    let doc = await db.collection('chats').doc(chatId).get();
    if (!doc.exists) return ctx.reply('❌ Chat no encontrado en DB');

    let data = doc.data();
    let infoExtra = await extraerInfoChat(ctx, chatId, data.solicitante);

    let texto = `**📋 INFORMACIÓN DEL CHAT**\n\n`+
      `🖼️ Foto: ${infoExtra?.foto? 'Sí' : 'No'}\n`+
      `📝 Nombre: ${infoExtra?.nombre || data.nombre}\n`+
      `📖 Biografía: ${(infoExtra?.biografia || data.descripcion || 'Sin bio').substring(0,300)}\n`+
      `🆔 ID: \`${chatId}\`\n`+
      `📁 Categoría: ${data.categoria || 'Sin categoría'}\n`+
      `🔗 Tipo: ${data.tipo || infoExtra?.tipo}\n`+
      `👥 Miembros: ${infoExtra?.miembros || data.miembros || 0}\n`+
      `👤 Solicitante: \`${data.solicitante}\`\n`+
      `📅 Registro: ${data.fechaRegistro?.toDate?.() || data.fechaRegistro}\n`+
      `✅ Estado: ${data.estado || (data.aprobado? 'aprobado' : 'pendiente')}\n\n`+
      `🔗 Enlace: ${data.enlace}\n\n`+
      `📊 Estados: baneado:${data.baneadoAdmin} auto:${data.autoBaneado} botExp:${data.botExpulsado} expulsadoSolic:${data.expulsadoSolicitante} privado:${data.isPrivate || false}`;

    await ctx.reply(texto, { parse_mode: 'Markdown',...getDetallesChatKeyboard(chatId) });
  });

  // Detalle con 5 botones - 1 Cambiar enlace, 2 AutoBan, 3 Cambiar nombre, 4 Cambiar cat, 5 Aprobar
  bot.action(/chat_cambiar_enlace_(.+)/, async (ctx) => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    let chatId = ctx.match[1];
    ctx.session = ctx.session || {};
    ctx.session.cambiandoEnlace = chatId;
    await ctx.reply(`🔗 Envíame el nuevo enlace para \`${chatId}\``, { parse_mode: 'Markdown' });
    await ctx.answerCbQuery();
  });

  bot.action(/chat_cambiar_nombre_(.+)/, async (ctx) => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    let chatId = ctx.match[1];
    ctx.session = ctx.session || {};
    ctx.session.cambiandoNombre = chatId;
    await ctx.reply(`✏️ Envíame el nuevo nombre para \`${chatId}\``);
    await ctx.answerCbQuery();
  });

  bot.action(/chat_cambiar_cat_(.+)/, async (ctx) => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Base de datos no disponible', { show_alert: true });
    let chatId = ctx.match[1];
    let cats = await getCategorias({ force: true });
    if (!cats.length) return ctx.answerCbQuery('No hay categorías', true);

    let botones = cats.map((c, i) => [Markup.button.callback(c, `set_cat_${chatId}_${i}`)]);
    botones.push([Markup.button.callback('⬅️ Volver', `detalles_chat_${chatId}`)]);
    await ctx.editMessageReplyMarkup({ inline_keyboard: botones });
    await ctx.answerCbQuery();
  });

  bot.action(/set_cat_(-?\d+)_(\d+)/, async (ctx) => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    let chatId = ctx.match[1];
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const cats = await getCategorias();
    const cat = cats[Number(ctx.match[2])];
    if (!cat) return ctx.answerCbQuery('Categoría no encontrada', { show_alert: true });
    const stableCategory = getCategoryByLabel(cat);
    await db.collection('chats').doc(chatId).update({
      categoria: stableCategory?.label || cat,
      categoriaId: stableCategory?.id || null,
      seccion: stableCategory?.seccion || cat,
      actualizado: new Date()
    });
    await ctx.answerCbQuery(`Categoría cambiada a ${cat}`);
    let doc = await db.collection('chats').doc(chatId).get();
    await ctx.reply(`✅ Categoría actualizada: ${cat}`, getDetallesChatKeyboard(chatId));
  });

  bot.action(/chat_autoban_(.+)/, async (ctx) => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    let chatId = ctx.match[1];
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    await db.collection('chats').doc(chatId).update({ autoBaneado: true, baneadoAdmin: true, activo: false, estado: ESTADOS_CHAT.BANEADO, actualizado: new Date() });
    await ctx.answerCbQuery('🚫 AutoBan activado');
    await ctx.reply(`🚫 Chat \`${chatId}\` baneado por AutoBan`, { parse_mode: 'Markdown' });
  });

  bot.action(/chat_aprobar_(.+)/, async (ctx) => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    let chatId = ctx.match[1];
    let info = await extraerInfoChat(ctx, chatId);
    let update = {
      aprobado: true,
      activo: true,
      pendiente: false,
      estado: ESTADOS_CHAT.APROBADO,
      baneadoAdmin: false,
      autoBaneado: false,
      isPrivate: Boolean(info?.isPrivate)
    };

    // Si era privado y se aprueba, ya deja de ser privado
    if (info) {
      update.nombre = info.nombre;
      update.miembros = info.miembros;
      update.enlace = info.enlace;
    }

    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    await db.collection('chats').doc(chatId).update({ ...update, actualizado: new Date() });
    await ctx.answerCbQuery('✅ Aprobado');
    await ctx.reply(`✅ Chat \`${chatId}\` aprobado y publicado`, { parse_mode: 'Markdown',...getDetallesChatKeyboard(chatId) });
  });

  bot.action(/detalles_chat_(.+)/, async (ctx) => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    let chatId = ctx.match[1];
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    let doc = await db.collection('chats').doc(chatId).get();
    if (!doc.exists) return ctx.answerCbQuery('No existe');
    let data = doc.data();
    await ctx.editMessageText(`Chat: ${data.nombre}\nID: ${chatId}\nEstado: ${data.estado}`, getDetallesChatKeyboard(chatId));
  });
}

module.exports = setupChatsHandler;
