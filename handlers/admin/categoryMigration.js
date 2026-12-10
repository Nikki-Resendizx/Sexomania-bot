const { Markup } = require('telegraf');
const { db } = require('../../config/firebase');
const { isAdmin } = require('../../config/constantes');
const { resolveCategory } = require('../../config/catalogoCategorias');

module.exports = function registerCategoryMigration(bot) {
  bot.command('migrarcategorias', async ctx => {
    if (!isAdmin(ctx.from?.id)) return ctx.reply('⛔ Solo administradores.');
    if (!db) return ctx.reply('❌ Firestore no está disponible.');
    try {
      const snap = await db.collection('chats').get();
      let already = 0, eligible = 0;
      const unmatched = [];
      snap.docs.forEach(doc => {
        const data = doc.data() || {};
        if (data.categoriaId) { already++; return; }
        const category = resolveCategory(data);
        if (category) eligible++;
        else if (unmatched.length < 12) unmatched.push((data.nombre || doc.id) + ' [' + (data.seccion || data.categoria || 'sin categoría') + ']');
      });
      const totalUnmatched = snap.size - already - eligible;
      ctx.session = ctx.session || {};
      ctx.session.categoryMigrationReady = true;
      return ctx.reply(
        '🔎 <b>REVISIÓN DE CATEGORÍAS</b>\n\n' +
        'Registros revisados: <b>' + snap.size + '</b>\n' +
        'Ya identificados: <b>' + already + '</b>\n' +
        'Listos para asignar ID: <b>' + eligible + '</b>\n' +
        'Sin coincidencia segura: <b>' + totalUnmatched + '</b>\n\n' +
        (unmatched.length ? '⚠️ Ejemplos sin coincidencia:\n' + unmatched.map(x => '• ' + x).join('\n') + '\n\n' : '') +
        'La migración solo añadirá <code>categoriaId</code>. No cambiará títulos, secciones, enlaces, fotos ni estados.',
        { parse_mode: 'HTML', ...Markup.inlineKeyboard([
          [Markup.button.callback('✅ MIGRAR REGISTROS IDENTIFICADOS', 'adm_cat_migration_confirm')],
          [Markup.button.callback('❌ CANCELAR', 'adm_cat_migration_cancel')]
        ]) }
      );
    } catch (error) {
      console.error('Error preparando migración de categorías:', error);
      return ctx.reply('❌ No se pudo revisar Firestore: ' + error.message);
    }
  });

  bot.action('adm_cat_migration_cancel', async ctx => {
    if (!isAdmin(ctx.from?.id)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (ctx.session) delete ctx.session.categoryMigrationReady;
    await ctx.editMessageText('Migración cancelada. No se modificó ningún registro.');
    return ctx.answerCbQuery();
  });

  bot.action('adm_cat_migration_confirm', async ctx => {
    if (!isAdmin(ctx.from?.id)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!ctx.session?.categoryMigrationReady) return ctx.answerCbQuery('Primero ejecuta /migrarcategorias', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firestore no disponible', { show_alert: true });
    delete ctx.session.categoryMigrationReady;
    await ctx.answerCbQuery('Iniciando migración…');
    try {
      const snap = await db.collection('chats').get();
      let batch = db.batch(), pending = 0, updated = 0, skipped = 0;
      for (const doc of snap.docs) {
        const data = doc.data() || {};
        if (data.categoriaId) { skipped++; continue; }
        const category = resolveCategory(data);
        if (!category) continue;
        batch.update(doc.ref, { categoriaId: category.id });
        pending++; updated++;
        if (pending >= 450) { await batch.commit(); batch = db.batch(); pending = 0; }
      }
      if (pending) await batch.commit();
      await ctx.editMessageText(
        '✅ <b>MIGRACIÓN COMPLETADA</b>\n\nRegistros actualizados: <b>' + updated +
        '</b>\nYa tenían ID: <b>' + skipped +
        '</b>\nSin coincidencia segura: <b>' + (snap.size - updated - skipped) +
        '</b>\n\nSolo se añadió <code>categoriaId</code>; el resto de los datos quedó intacto.',
        { parse_mode: 'HTML', ...Markup.inlineKeyboard([[Markup.button.callback('⬅️ PANEL', 'admin_back')]]) }
      );
    } catch (error) {
      console.error('Error ejecutando migración de categorías:', error);
      await ctx.reply('❌ La migración se detuvo por un error: ' + error.message + '. Vuelve a ejecutar /migrarcategorias; el proceso es idempotente.');
    }
  });
};
