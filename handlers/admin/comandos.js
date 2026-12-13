const { Markup } = require('telegraf');
const { db } = require('../../config/firebase');
const { isAdmin } = require('../../config/constantes');

const guard = ctx => isAdmin(ctx.from?.id);
const collection = () => db.collection('comandos_personalizados');
const kb = rows => Markup.inlineKeyboard([...rows, [Markup.button.callback('⬅️ PANEL', 'admin_back')]]);
const RESERVED = new Set(['start','admin','ayuda','cancel','info','infouser','canales','setcanal','setfoto','setnotificaciones','vincular','migrarcategorias']);

async function renderList(ctx) {
  if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
  const snap = await collection().orderBy('nombre').limit(50).get().catch(() => collection().limit(50).get());
  const rows = snap.docs.map(doc => {
    const data = doc.data() || {};
    return [Markup.button.callback((data.activo === false ? '⚪ ' : '🟢 ') + '/' + doc.id, 'custom_command_open_' + doc.id)];
  });
  rows.push([{text:'➕ CREAR COMANDO',callback_data:'custom_command_create',style:'success'}]);
  await ctx.editMessageText('🤖 COMANDOS PERSONALIZADOS\n\nCrea comandos /nombre con respuestas editables y HTML, Markdown, MarkdownV2 o RichMessage.\n🟢 Activo · ⚪ Desactivado', kb(rows));
  await ctx.answerCbQuery();
}

function register(bot) {
  bot.action('custom_commands_menu', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    return renderList(ctx);
  });

  bot.action('custom_command_create', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    ctx.session = ctx.session || {};
    ctx.session.customCommandFlow = { step: 'name' };
    await ctx.reply('➕ NUEVO COMANDO\n\nEscribe el nombre sin / (ejemplo: reglas).\nSolo letras, números y guion bajo; máximo 32 caracteres.\n/cancel para cancelar.');
    await ctx.answerCbQuery();
  });

  bot.action(/^custom_command_open_([a-z0-9_]{1,32})$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const snap = await collection().doc(ctx.match[1]).get();
    if (!snap.exists) return ctx.answerCbQuery('Comando no encontrado', { show_alert: true });
    const item = snap.data() || {};
    await ctx.editMessageText('🤖 /' + snap.id + '\n\nEstado: ' + (item.activo === false ? 'Desactivado' : 'Activo') + '\n\n' + String(item.respuesta || '').slice(0, 2500),
      kb([
        [Markup.button.callback('✏️ EDITAR RESPUESTA', 'custom_command_edit_' + snap.id)],
        [Markup.button.callback(item.activo === false ? '🟢 ACTIVAR' : '⚪ DESACTIVAR', 'custom_command_toggle_' + snap.id)],
        [Markup.button.callback('🗑️ ELIMINAR', 'custom_command_delete_' + snap.id)],
        [Markup.button.callback('⬅️ COMANDOS', 'custom_commands_menu')]
      ]));
    await ctx.answerCbQuery();
  });

  bot.action(/^custom_command_edit_([a-z0-9_]{1,32})$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    ctx.session = ctx.session || {};
    ctx.session.customCommandFlow = { step: 'response', name: ctx.match[1], editing: true };
    await ctx.reply('✏️ Envía la nueva respuesta de /' + ctx.match[1] + '. Se detectan HTML, Markdown, MarkdownV2 y RichMessage (JSON).\n/cancel para cancelar.');
    await ctx.answerCbQuery();
  });

  bot.action(/^custom_command_toggle_([a-z0-9_]{1,32})$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const ref = collection().doc(ctx.match[1]);
    const snap = await ref.get();
    if (!snap.exists) return ctx.answerCbQuery('Comando no encontrado', { show_alert: true });
    const active = snap.data()?.activo === false;
    await ref.set({ activo: active, actualizadoAt: new Date() }, { merge: true });
    await ctx.answerCbQuery(active ? 'Comando activado' : 'Comando desactivado');
    return ctx.editMessageText('✅ Estado actualizado.', kb([[Markup.button.callback('🤖 VOLVER A COMANDOS', 'custom_commands_menu')]]));
  });

  bot.action(/^custom_command_delete_([a-z0-9_]{1,32})$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    await ctx.editMessageText('🗑️ ¿Eliminar /' + ctx.match[1] + '?', kb([
      [Markup.button.callback('🗑️ SÍ, ELIMINAR', 'custom_command_delete_confirm_' + ctx.match[1])],
      [Markup.button.callback('⬅️ VOLVER', 'custom_command_open_' + ctx.match[1])]
    ]));
    await ctx.answerCbQuery();
  });

  bot.action(/^custom_command_delete_confirm_([a-z0-9_]{1,32})$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    await collection().doc(ctx.match[1]).delete();
    await ctx.answerCbQuery('Comando eliminado');
    return renderList(ctx);
  });

  bot.on('message', async (ctx, next) => {
    const flow = ctx.session?.customCommandFlow;
    if (!guard(ctx) || !flow || !ctx.message?.text || ctx.message.text.startsWith('/') || !db) return next();
    const value = ctx.message.text.trim();
    if (!value || value.startsWith('/')) return next();
    if (flow.step === 'name') {
      const name = value.replace(/^\//, '').toLowerCase();
      if (!/^[a-z0-9_]{1,32}$/.test(name)) return ctx.reply('❌ Nombre inválido. Usa letras, números o guion bajo (1–32 caracteres).');
      if (RESERVED.has(name)) return ctx.reply('❌ Ese nombre ya lo usa un comando interno del bot. Elige otro.');
      const exists = await collection().doc(name).get();
      if (exists.exists) return ctx.reply('Ese comando ya existe. Elige otro nombre.');
      flow.name = name;
      flow.step = 'response';
      return ctx.reply('📝 Envía el texto de respuesta para /' + name + '. Puedes usar HTML, Markdown, MarkdownV2 o RichMessage (JSON).');
    }
    if (flow.step === 'response') {
      if (value.length > 4096) return ctx.reply('❌ La respuesta supera 4096 caracteres y Telegram la rechazaría. Acórtala y envíala de nuevo.');
      try {
        await collection().doc(flow.name).set({
          nombre: flow.name,
          respuesta: value,
          ...(flow.editing ? {} : { activo: true }),
          actualizadoAt: new Date(),
          ...(flow.editing ? {} : { creadoPor: ctx.from.id, creadoAt: new Date() })
        }, { merge: true });
        delete ctx.session.customCommandFlow;
        return ctx.reply('✅ Comando /' + flow.name + ' guardado.', kb([[Markup.button.callback('🤖 VER COMANDOS', 'custom_commands_menu')]]));
      } catch (error) {
        console.error('❌ Error guardando comando personalizado:', error.message);
        return ctx.reply('❌ No pude guardar el comando. El formulario sigue abierto.');
      }
    }
    return next();
  });

  // Los comandos personalizados se resuelven sin interferir con otros comandos registrados.
  bot.on('text', async (ctx, next) => {
    if (!db || !ctx.message?.text || ctx.session?.customCommandFlow) return next();
    const match = ctx.message.text.trim().match(/^\/([a-z0-9_]{1,32})(?:@[a-z0-9_]+)?$/i);
    if (!match) return next();
    const name = match[1].toLowerCase();
    const snap = await collection().doc(name).get();
    if (!snap.exists || snap.data()?.activo === false) return next();
    const response = String(snap.data()?.respuesta || '');
    if (!response) return next();
    try {
      return await ctx.reply(response);
    } catch (error) {
      console.error('❌ Error enviando comando /' + name + ':', error.message);
      return ctx.reply(response, { disable_web_page_preview: true });
    }
  });
}
module.exports = register;
