const { Markup } = require('telegraf');
const { db } = require('../../config/firebase');
const { isAdmin } = require('../../config/constantes');
const { reemplazarVariablesPlantilla } = require('../../config/plantillas');
const { telegramEntitiesToHtml, TEMPLATE_FORMATS, normalizeTemplateFormat } = require('../../utils/messageFormat');

const guard = ctx => isAdmin(ctx.from?.id);
const menu = rows => Markup.inlineKeyboard([...rows, [Markup.button.callback('⬅️ VOLVER', 'admin_back')]]);
const VARIABLES = '{emojiCat} {categoria} {nombre} {descripcion} {vistas} {estrellas} {etiquetas}';

// Mismo flujo de elección de formato que Canales-Bot-Serverless:
// 1. Elige el formato. 2. El bot pide el texto.
function tecladoFormatos(prefix) {
  return Markup.inlineKeyboard([
    [{ text: 'AUTO', callback_data: prefix + 'AUTO' }, { text: 'HTML', callback_data: prefix + 'HTML' }],
    [{ text: 'Markdown', callback_data: prefix + 'MARKDOWN' }, { text: 'MarkdownV2', callback_data: prefix + 'MARKDOWNV2' }],
    [{ text: 'OFF', callback_data: prefix + 'OFF' }],
    [{ text: 'RICH_MESSAGE', callback_data: prefix + 'RICH_MESSAGE' }],
    [Markup.button.callback('⬅️ PLANTILLAS', 'admin_templates_manage')]
  ]);
}

function textoEleccionFormato(titulo) {
  return titulo + '\n\n1. Elige el formato.\n2. El bot te pedirá el texto de la plantilla.\n\n' +
    'AUTO detecta el formato, HTML usa etiquetas como <b>, Markdown usa *negrita*, ' +
    'MarkdownV2 exige escapar símbolos, OFF envía texto plano y RICH_MESSAGE espera JSON con html, markdown o blocks.\n\n' +
    'Variables: ' + VARIABLES + '\n\n/cancel para cancelar.';
}

function esRichValido(text) {
  try {
    const parsed = JSON.parse(String(text ?? ''));
    return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
      (typeof parsed.html === 'string' || typeof parsed.markdown === 'string' || Array.isArray(parsed.blocks)));
  } catch { return false; }
}

async function mostrarPlantillas(ctx) {
  if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
  const [snap, config] = await Promise.all([
    db.collection('plantillas').limit(50).get(),
    db.collection('config').doc('bot').get()
  ]);
  const activa = config.exists ? config.data()?.plantillaPublicacionActiva : null;
  const rows = snap.docs.map(doc => {
    const p = doc.data() || {};
    const marker = doc.id === activa ? '🟢 ' : '';
    return [Markup.button.callback(marker + String(p.nombre || doc.id).slice(0, 35), 'template_open_' + doc.id)];
  });
  rows.push([{text:'➕ CREAR PLANTILLA',callback_data:'template_create',style:'success'}]);
  await ctx.editMessageText(
    '📝 PLANTILLAS DE PUBLICACIÓN\n\n' +
    (snap.empty ? 'Todavía no hay plantillas guardadas.\n' : '🟢 = plantilla activa\n') +
    'La plantilla activa se aplica al seleccionar un chat en CATEGORÍAS.\n\n' +
    'Variables disponibles:\n' + VARIABLES,
    menu(rows)
  );
  await ctx.answerCbQuery();
}

function register(bot) {
  bot.action('admin_templates_manage', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    return mostrarPlantillas(ctx);
  });

  bot.action('template_create', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    ctx.session = ctx.session || {};
    ctx.session.templateCreate = { step: 'name' };
    await ctx.reply('➕ NUEVA PLANTILLA\n\nEnvía el nombre de la plantilla.\n\n/cancel para cancelar.');
    await ctx.answerCbQuery();
  });

  bot.action(/^template_open_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const snap = await db.collection('plantillas').doc(ctx.match[1]).get();
    if (!snap.exists) return ctx.answerCbQuery('Plantilla no encontrada', { show_alert: true });
    const p = snap.data() || {};
    const config = await db.collection('config').doc('bot').get();
    const activa = config.exists && config.data()?.plantillaPublicacionActiva === snap.id;
    const rows = [
      [{text:activa?'🟢 PLANTILLA ACTIVA':'✅ ACTIVAR',callback_data:'template_activate_'+snap.id,style:'success'}],
      [Markup.button.callback('✏️ EDITAR CONTENIDO', 'template_edit_' + snap.id)],
      [Markup.button.callback('🔗 ASIGNAR A UN CHAT', 'template_assign_' + snap.id)],
      [Markup.button.callback('👁️ VISTA PREVIA', 'template_preview_' + snap.id)],
      [{text:'🗑️ ELIMINAR',callback_data:'template_delete_'+snap.id,style:'danger'}],
      [Markup.button.callback('⬅️ PLANTILLAS', 'admin_templates_manage')]
    ];
    const content = String(p.contenido || '').slice(0, 2500);
    await ctx.editMessageText('📝 ' + String(p.nombre || snap.id) + '\n\n' +
      (activa ? '🟢 ACTIVA\n' : '⚪ Inactiva\n') +
      '🎨 Formato: ' + normalizeTemplateFormat(p.formato || p.format) + '\n\n' +
      content + '\n\nVariables: ' + VARIABLES, Markup.inlineKeyboard(rows));
    await ctx.answerCbQuery();
  });

  bot.action(/^template_activate_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const id = ctx.match[1];
    const ref = db.collection('plantillas').doc(id);
    const snap = await ref.get();
    if (!snap.exists) return ctx.answerCbQuery('Plantilla no encontrada', { show_alert: true });
    const todas = await db.collection('plantillas').limit(100).get();
    const batch = db.batch();
    todas.docs.forEach(d => batch.set(d.ref, { activa: d.id === id, actualizadoAt: new Date() }, { merge: true }));
    await batch.commit();
    await db.collection('config').doc('bot').set({ plantillaPublicacionActiva: id }, { merge: true });
    await ctx.answerCbQuery('🟢 Plantilla activada');
    return mostrarPlantillas(ctx);
  });

  bot.action(/^template_edit_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const id = ctx.match[1];
    const snap = await db.collection('plantillas').doc(id).get();
    if (!snap.exists) return ctx.answerCbQuery('Plantilla no encontrada', { show_alert: true });
    ctx.session = ctx.session || {};
    ctx.session.templateEdit = { id, step: 'format' };
    await ctx.reply(textoEleccionFormato('✏️ EDITAR PLANTILLA: ' + String(snap.data()?.nombre || id)),
      tecladoFormatos('template_format_edit_' + id + '_'));
    await ctx.answerCbQuery();
  });

  bot.action(/^template_format_create_(AUTO|HTML|MARKDOWN|MARKDOWNV2|OFF|RICH_MESSAGE)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    const flow = ctx.session?.templateCreate;
    if (!flow || flow.step !== 'format') return ctx.answerCbQuery('Empieza de nuevo desde PLANTILLAS', { show_alert: true });
    flow.formato = ctx.match[1];
    flow.step = 'content';
    await ctx.reply('🎨 Formato: ' + flow.formato + '\n\n📝 Ahora envía el contenido de la plantilla como texto o como caption de una foto/video.\n\nVariables:\n' + VARIABLES + '\n\n/cancel para cancelar.');
    await ctx.answerCbQuery();
  });

  bot.action(/^template_format_edit_(.+)_(AUTO|HTML|MARKDOWN|MARKDOWNV2|OFF|RICH_MESSAGE)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    const flow = ctx.session?.templateEdit;
    if (!flow || typeof flow !== 'object' || flow.id !== ctx.match[1] || flow.step !== 'format') {
      return ctx.answerCbQuery('Empieza de nuevo desde PLANTILLAS', { show_alert: true });
    }
    flow.formato = ctx.match[2];
    flow.step = 'content';
    await ctx.reply('🎨 Formato: ' + flow.formato + '\n\n✏️ Envía el nuevo contenido de la plantilla.\n\nVariables:\n' + VARIABLES + '\n\n/cancel para cancelar.');
    await ctx.answerCbQuery();
  });

  bot.action(/^template_assign_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const templateId = ctx.match[1];
    const template = await db.collection('plantillas').doc(templateId).get();
    if (!template.exists) return ctx.answerCbQuery('Plantilla no encontrada', { show_alert: true });

    const chats = await db.collection('chats').limit(50).get();
    const rows = chats.docs.map(doc => {
      const chat = doc.data() || {};
      const assigned = chat.plantillaId === templateId;
      return [Markup.button.callback(
        (assigned ? '🟢 ' : '▫️ ') + String(chat.nombre || doc.id).slice(0, 38),
        'template_assign_chat_' + templateId + '_' + doc.id
      )];
    });
    rows.push([Markup.button.callback('⬅️ VOLVER A PLANTILLA', 'template_open_' + templateId)]);
    await ctx.editMessageText(
      '🔗 ASIGNAR PLANTILLA: ' + String(template.data()?.nombre || templateId) +
      '\n\nSelecciona el chat. La asignación se guardará en ese registro y tendrá prioridad sobre la plantilla general.\n🟢 = ya asignada.',
      Markup.inlineKeyboard(rows)
    );
    await ctx.answerCbQuery();
  });

  bot.action(/^template_assign_chat_(.+)_(-?\d+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const templateId = ctx.match[1];
    const chatId = ctx.match[2];
    const [template, chat] = await Promise.all([
      db.collection('plantillas').doc(templateId).get(),
      db.collection('chats').doc(chatId).get()
    ]);
    if (!template.exists) return ctx.answerCbQuery('Plantilla no encontrada', { show_alert: true });
    if (!chat.exists) return ctx.answerCbQuery('Chat no encontrado', { show_alert: true });
    await db.collection('chats').doc(chatId).set({
      plantillaId: templateId,
      actualizado: new Date()
    }, { merge: true });
    await ctx.answerCbQuery('✅ Plantilla guardada para este chat');
    const rows = [
      [Markup.button.callback('🔗 ASIGNAR A OTRO CHAT', 'template_assign_' + templateId)],
      [Markup.button.callback('⬅️ VOLVER A PLANTILLA', 'template_open_' + templateId)]
    ];
    await ctx.editMessageText(
      '✅ PLANTILLA ASIGNADA\n\n' +
      String(chat.data()?.nombre || chatId) + '\n' +
      'Plantilla: ' + String(template.data()?.nombre || templateId) +
      '\n\nAl abrir este chat desde CATEGORÍAS o MIS CHATS se utilizará esta plantilla.',
      Markup.inlineKeyboard(rows)
    );
  });

  bot.action(/^template_preview_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const snap = await db.collection('plantillas').doc(ctx.match[1]).get();
    if (!snap.exists) return ctx.answerCbQuery('Plantilla no encontrada', { show_alert: true });
    const sample = {
      emojiCat: '🔥', categoria: 'Grupos VIP', nombre: 'SEXOMANIA DEMO',
      descripcion: 'Descripción de ejemplo para comprobar el diseño de la publicación.',
      vistas: 1250, estrellas: 4.5, etiquetas: ['VIP', 'Amigos', '18+']
    };
    const formato = normalizeTemplateFormat(snap.data()?.formato || snap.data()?.format);
    const text = reemplazarVariablesPlantilla(snap.data()?.contenido || '', sample, formato);
    await ctx.reply(text || 'Plantilla vacía.', { templateFormat: formato });
    await ctx.answerCbQuery('Vista previa enviada');
  });

  bot.action(/^template_delete_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firebase no disponible', { show_alert: true });
    const id = ctx.match[1];
    await db.collection('plantillas').doc(id).delete();
    const configRef = db.collection('config').doc('bot');
    const config = await configRef.get();
    if (config.exists && config.data()?.plantillaPublicacionActiva === id) {
      await configRef.set({ plantillaPublicacionActiva: null }, { merge: true });
    }
    await ctx.answerCbQuery('🗑️ Plantilla eliminada');
    return mostrarPlantillas(ctx);
  });

  bot.on('message', async (ctx, next) => {
    if (!guard(ctx) || !ctx.session || !db || !ctx.message || ctx.message.text?.startsWith('/')) return next();

    // Acepta mensajes de texto y captions de fotos/videos reenviados.
    // Se guarda el contenido textual; la foto del chat se toma del registro del chat.
    const rawContent = typeof ctx.message.text === 'string'
      ? ctx.message.text
      : (typeof ctx.message.caption === 'string' ? ctx.message.caption : '');
    const entities = Array.isArray(ctx.message.entities) ? ctx.message.entities : (Array.isArray(ctx.message.caption_entities) ? ctx.message.caption_entities : []);
    const text = rawContent.trim();
    const formattedContent = telegramEntitiesToHtml(rawContent, entities);

    if (ctx.session.templateCreate?.step === 'name') {
      if (!text || text.startsWith('/')) return next();
      ctx.session.templateCreate.name = text.slice(0, 80);
      ctx.session.templateCreate.step = 'format';
      return ctx.reply(textoEleccionFormato('📝 PLANTILLA: ' + ctx.session.templateCreate.name),
        tecladoFormatos('template_format_create_'));
    }

    if (ctx.session.templateCreate?.step === 'content') {
      if (!text || text.startsWith('/')) {
        return ctx.reply('⚠️ No detecté texto de plantilla. Envía un mensaje de texto o una foto/video con caption.');
      }
      const flow = ctx.session.templateCreate;
      const formato = normalizeTemplateFormat(flow.formato);
      if (formato === 'RICH_MESSAGE' && !esRichValido(rawContent)) {
        return ctx.reply('⚠️ RICH_MESSAGE debe ser JSON válido con html, markdown o blocks. Ejemplo: {"html":"<b>{nombre}</b>"}');
      }
      const contenido = (formato === 'AUTO' || formato === 'HTML') ? formattedContent : rawContent;
      const id = 'tpl_' + Date.now();
      try {
        await db.collection('plantillas').doc(id).set({
          nombre: flow.name,
          contenido,
          formato,
          activa: false,
          creadoPor: ctx.from.id,
          creadoAt: new Date(),
          actualizadoAt: new Date(),
          origen: ctx.message.caption ? 'caption' : 'texto'
        });
        ctx.session.templateCreate = null;
        return ctx.reply('✅ Plantilla guardada correctamente en Firebase con formato ' + formato + '. Puedes activarla o asignarla a un chat desde PLANTILLAS.', menu([
          [Markup.button.callback('📝 ABRIR PLANTILLAS', 'admin_templates_manage')]
        ]));
      } catch (error) {
        console.error('❌ Error guardando plantilla:', error);
        return ctx.reply('❌ No se pudo guardar la plantilla. El proceso sigue abierto; vuelve a enviar el contenido.');
      }
    }

    if (ctx.session.templateEdit && typeof ctx.session.templateEdit === 'object' && ctx.session.templateEdit.step === 'content') {
      if (!text || text.startsWith('/')) return next();
      const flow = ctx.session.templateEdit;
      const formato = normalizeTemplateFormat(flow.formato);
      if (formato === 'RICH_MESSAGE' && !esRichValido(rawContent)) {
        return ctx.reply('⚠️ RICH_MESSAGE debe ser JSON válido con html, markdown o blocks. Ejemplo: {"html":"<b>{nombre}</b>"}');
      }
      const contenido = (formato === 'AUTO' || formato === 'HTML') ? formattedContent : rawContent;
      try {
        await db.collection('plantillas').doc(flow.id).set({
          contenido,
          formato,
          actualizadoAt: new Date()
        }, { merge: true });
        ctx.session.templateEdit = null;
        return ctx.reply('✅ Plantilla actualizada con formato ' + formato + '.', menu([
          [Markup.button.callback('📝 VER PLANTILLAS', 'admin_templates_manage')]
        ]));
      } catch (error) {
        console.error('❌ Error actualizando plantilla:', error);
        return ctx.reply('❌ No se pudo actualizar la plantilla. Vuelve a enviar el contenido.');
      }
    }
    return next();
  });
}
module.exports = register;
