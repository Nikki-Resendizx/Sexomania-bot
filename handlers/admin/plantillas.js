const { Markup } = require('telegraf');
const { db } = require('../../config/firebase');
const { isAdmin } = require('../../config/constantes');
const { reemplazarVariablesPlantilla } = require('../../config/plantillas');

const guard = ctx => isAdmin(ctx.from?.id);
const menu = rows => Markup.inlineKeyboard([...rows, [Markup.button.callback('⬅️ VOLVER', 'admin_back')]]);
const VARIABLES = '{emojiCat} {categoria} {nombre} {descripcion} {vistas} {estrellas} {etiquetas}';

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
  rows.push([Markup.button.callback('➕ CREAR PLANTILLA', 'template_create', { style: 'success' })]);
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
      [Markup.button.callback(activa ? '🟢 PLANTILLA ACTIVA' : '✅ ACTIVAR', 'template_activate_' + snap.id, { style: 'success' })],
      [Markup.button.callback('✏️ EDITAR CONTENIDO', 'template_edit_' + snap.id)],
      [Markup.button.callback('👁️ VISTA PREVIA', 'template_preview_' + snap.id)],
      [Markup.button.callback('🗑️ ELIMINAR', 'template_delete_' + snap.id, { style: 'danger' })],
      [Markup.button.callback('⬅️ PLANTILLAS', 'admin_templates_manage')]
    ];
    const content = String(p.contenido || '').slice(0, 2500);
    await ctx.editMessageText('📝 ' + String(p.nombre || snap.id) + '\n\n' +
      (activa ? '🟢 ACTIVA\n\n' : '⚪ Inactiva\n\n') +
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
    await ref.set({ activa: true, actualizadoAt: new Date() }, { merge: true });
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
    ctx.session.templateEdit = id;
    await ctx.reply('✏️ Envía el nuevo contenido de la plantilla. Puedes usar formato HTML de Telegram y estas variables:\n' + VARIABLES + '\n\n/cancel para cancelar.');
    await ctx.answerCbQuery();
  });

  bot.action(/^template_preview_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    const snap = await db.collection('plantillas').doc(ctx.match[1]).get();
    if (!snap.exists) return ctx.answerCbQuery('Plantilla no encontrada', { show_alert: true });
    const sample = {
      emojiCat: '🔥', categoria: 'Grupos VIP', nombre: 'SEXOMANIA DEMO',
      descripcion: 'Descripción de ejemplo para comprobar el diseño de la publicación.',
      vistas: 1250, estrellas: 4.5, etiquetas: ['VIP', 'Amigos', '18+']
    };
    const text = reemplazarVariablesPlantilla(snap.data()?.contenido || '', sample);
    await ctx.reply(text || 'Plantilla vacía.', { parse_mode: 'HTML' });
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
    if (!guard(ctx) || !ctx.session || !db || !ctx.message?.text) return next();
    const text = ctx.message.text.trim();
    if (!text || text.startsWith('/')) return next();

    if (ctx.session.templateCreate?.step === 'name') {
      ctx.session.templateCreate.name = text.slice(0, 80);
      ctx.session.templateCreate.step = 'content';
      return ctx.reply('📝 Ahora envía el contenido completo de la plantilla.\n\nPuedes usar HTML de Telegram y estas variables:\n' + VARIABLES);
    }
    if (ctx.session.templateCreate?.step === 'content') {
      const flow = ctx.session.templateCreate;
      const id = 'tpl_' + Date.now();
      await db.collection('plantillas').doc(id).set({
        nombre: flow.name, contenido: text, activa: false,
        creadoPor: ctx.from.id, creadoAt: new Date(), actualizadoAt: new Date()
      });
      ctx.session.templateCreate = null;
      return ctx.reply('✅ Plantilla guardada. Para usarla, entra a PLANTILLAS y pulsa ACTIVAR.', menu([
        [Markup.button.callback('📝 ABRIR PLANTILLAS', 'admin_templates_manage')]
      ]));
    }
    if (ctx.session.templateEdit) {
      const id = ctx.session.templateEdit;
      await db.collection('plantillas').doc(id).set({ contenido: text, actualizadoAt: new Date() }, { merge: true });
      ctx.session.templateEdit = null;
      return ctx.reply('✅ Contenido de la plantilla actualizado.', menu([
        [Markup.button.callback('📝 VER PLANTILLAS', 'admin_templates_manage')]
      ]));
    }
    return next();
  });
}
module.exports = register;
