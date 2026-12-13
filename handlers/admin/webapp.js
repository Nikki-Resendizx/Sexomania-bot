const { Markup } = require('telegraf');
const { db } = require('../../config/firebase');
const { isAdmin } = require('../../config/constantes');
const { getCategorias } = require('../../config/categorias');
const { getCategoryByLabel } = require('../../config/catalogoCategorias');

const guard = ctx => isAdmin(ctx.from?.id);
const esc = value => String(value ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
const back = () => Markup.inlineKeyboard([[Markup.button.callback('⬅️ VOLVER', 'adm_webapp_menu')]]);

function menu(bot) {
  bot.action('adm_webapp_menu', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    await ctx.editMessageText(
      '🌐 PUBLICACIONES WEBAPP\n\nAgrega y administra chats del directorio. Los registros creados aquí se publican automáticamente como aprobados.',
      Markup.inlineKeyboard([
        [Markup.button.callback('➕ AGREGAR CHAT', 'adm_webapp_add')],
        [Markup.button.callback('📋 ADMINISTRAR CHATS', 'adm_webapp_list')],
        [Markup.button.callback('⬅️ PANEL PRINCIPAL', 'admin_back')]
      ])
    );
    await ctx.answerCbQuery();
  });

  bot.action('adm_webapp_add', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firestore no disponible', { show_alert: true });
    ctx.session = ctx.session || {};
    ctx.session.webappAdminCreate = { step: 'foto', data: {} };
    await ctx.reply('➕ <b>NUEVA PUBLICACIÓN WEBAPP</b>\n\n1/7 · Envía la fotografía del chat.\nSi deseas omitirla, pulsa Omitir.', {
      parse_mode: 'HTML',
      ...Markup.inlineKeyboard([[Markup.button.callback('⏭️ OMITIR FOTO', 'adm_webapp_skip_photo')], [Markup.button.callback('❌ CANCELAR', 'adm_webapp_cancel')]])
    });
    await ctx.answerCbQuery();
  });

  bot.action('adm_webapp_skip_photo', async ctx => {
    if (!guard(ctx) || !ctx.session?.webappAdminCreate) return ctx.answerCbQuery('Formulario no disponible', { show_alert: true });
    ctx.session.webappAdminCreate.data.foto = '';
    ctx.session.webappAdminCreate.step = 'nombre';
    await ctx.reply('2/7 · Escribe el nombre del grupo o canal.');
    await ctx.answerCbQuery();
  });

  bot.action('adm_webapp_cancel', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (ctx.session) delete ctx.session.webappAdminCreate;
    await ctx.editMessageText('❌ Registro cancelado.', back());
    await ctx.answerCbQuery();
  });

  bot.action(/^adm_webapp_type_(grupo|canal)$/, async ctx => {
    if (!guard(ctx) || !ctx.session?.webappAdminCreate) return ctx.answerCbQuery('Formulario no disponible', { show_alert: true });
    ctx.session.webappAdminCreate.data.tipo = ctx.match[1];
    ctx.session.webappAdminCreate.step = 'categoria';
    const cats = await getCategorias({ force: true });
    const rows = cats.map((cat, i) => [Markup.button.callback(String(cat).slice(0, 60), 'adm_webapp_cat_' + i)]);
    rows.push([Markup.button.callback('❌ CANCELAR', 'adm_webapp_cancel')]);
    await ctx.reply('6/7 · Selecciona la categoría donde aparecerá el chat:', Markup.inlineKeyboard(rows));
    await ctx.answerCbQuery();
  });

  bot.action(/^adm_webapp_cat_(\d+)$/, async ctx => {
    if (!guard(ctx) || !ctx.session?.webappAdminCreate) return ctx.answerCbQuery('Formulario no disponible', { show_alert: true });
    const cats = await getCategorias();
    const category = cats[Number(ctx.match[1])];
    if (!category) return ctx.answerCbQuery('Categoría no encontrada', { show_alert: true });
    const stableCategory = getCategoryByLabel(category);
    ctx.session.webappAdminCreate.data.seccion = stableCategory?.seccion || category;
    ctx.session.webappAdminCreate.data.categoria = stableCategory?.label || category;
    ctx.session.webappAdminCreate.data.categoriaId = stableCategory?.id || null;
    ctx.session.webappAdminCreate.step = 'descripcion';
    await ctx.reply('7/7 · Escribe la descripción que aparecerá en la WebApp. Para dejarla vacía, escribe Omitir.');
    await ctx.answerCbQuery();
  });

  bot.action('adm_webapp_list', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firestore no disponible', { show_alert: true });
    const snap = await db.collection('chats').where('creadoDesdeBotAdmin', '==', true).limit(50).get();
    const docs = snap.docs;
    const rows = docs.map(doc => {
      const d = doc.data() || {};
      const status = d.activo !== false && d.aprobado !== false ? '🟢' : '⚪';
      return [Markup.button.callback(status + ' ' + String(d.nombre || doc.id).slice(0, 48), 'adm_webapp_view_' + doc.id)];
    });
    rows.push([Markup.button.callback('🔄 ACTUALIZAR', 'adm_webapp_list')]);
    rows.push([Markup.button.callback('⬅️ VOLVER', 'adm_webapp_menu')]);
    await ctx.editMessageText('📋 CHATS AGREGADOS DESDE EL BOT\n\n' + (docs.length ? 'Selecciona una publicación para administrarla:' : 'Todavía no hay publicaciones creadas desde este apartado.'), Markup.inlineKeyboard(rows));
    await ctx.answerCbQuery();
  });

  bot.action(/^adm_webapp_view_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firestore no disponible', { show_alert: true });
    const id = ctx.match[1];
    const snap = await db.collection('chats').doc(id).get();
    if (!snap.exists) return ctx.answerCbQuery('Publicación no encontrada', { show_alert: true });
    const d = snap.data() || {};
    const visible = d.activo !== false && d.aprobado !== false;
    await ctx.editMessageText(
      '🌐 <b>PUBLICACIÓN WEBAPP</b>\n\n' +
      '📝 Nombre: ' + esc(d.nombre || 'Sin nombre') + '\n' +
      '🔗 Usuario: ' + esc(d.username || 'No indicado') + '\n' +
      '📁 Categoría: ' + esc(d.seccion || d.categoria || 'Sin categoría') + '\n' +
      '📌 Tipo: ' + esc(d.tipo || 'No indicado') + '\n' +
      '🔗 Enlace: ' + esc(d.link || d.enlace || 'No indicado') + '\n' +
      '📝 Descripción: ' + esc(d.desc || d.descripcion || 'Sin descripción') + '\n' +
      '📣 Estado: ' + (visible ? 'PUBLICADO' : 'OCULTO'),
      {
        parse_mode: 'HTML',
        ...Markup.inlineKeyboard([
          [Markup.button.callback('✏️ EDITAR', 'adm_webapp_edit_' + id)],
          [Markup.button.callback(visible ? '🙈 OCULTAR' : '👁️ REACTIVAR', 'adm_webapp_toggle_' + id)],
          [Markup.button.callback('🗑️ ELIMINAR', 'adm_webapp_delete_' + id)],
          [Markup.button.callback('⬅️ LISTA', 'adm_webapp_list')]
        ])
      }
    );
    await ctx.answerCbQuery();
  });

  bot.action(/^adm_webapp_toggle_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firestore no disponible', { show_alert: true });
    const ref = db.collection('chats').doc(ctx.match[1]);
    const snap = await ref.get();
    if (!snap.exists) return ctx.answerCbQuery('Publicación no encontrada', { show_alert: true });
    const current = snap.data() || {};
    const next = !(current.activo !== false && current.aprobado !== false);
    await ref.set({
      activo: next,
      aprobado: next,
      pendiente: false,
      estado: next ? 'aprobado' : 'oculto',
      actualizado: new Date()
    }, { merge: true });
    await ctx.answerCbQuery(next ? '✅ Publicación reactivada' : 'Publicación ocultada');
    const fresh = await ref.get();
    const d = fresh.data() || {};
    await ctx.editMessageText(
      '🌐 <b>PUBLICACIÓN WEBAPP</b>\n\n📝 ' + esc(d.nombre || fresh.id) + '\n📁 ' + esc(d.seccion || d.categoria || 'Sin categoría') + '\n📣 Estado: ' + (next ? 'PUBLICADO' : 'OCULTO'),
      { parse_mode: 'HTML', ...Markup.inlineKeyboard([
        [Markup.button.callback('✏️ EDITAR', 'adm_webapp_edit_' + fresh.id)],
        [Markup.button.callback(next ? '🙈 OCULTAR' : '👁️ REACTIVAR', 'adm_webapp_toggle_' + fresh.id)],
        [Markup.button.callback('🗑️ ELIMINAR', 'adm_webapp_delete_' + fresh.id)],
        [Markup.button.callback('⬅️ LISTA', 'adm_webapp_list')]
      ]) }
    );
  });

  bot.action(/^adm_webapp_delete_(?!confirm_)(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firestore no disponible', { show_alert: true });
    const id = ctx.match[1];
    await ctx.editMessageText('⚠️ ¿Eliminar definitivamente esta publicación?', Markup.inlineKeyboard([
      [Markup.button.callback('🗑️ SÍ, ELIMINAR', 'adm_webapp_delete_confirm_' + id)],
      [Markup.button.callback('⬅️ CANCELAR', 'adm_webapp_view_' + id)]
    ]));
    await ctx.answerCbQuery();
  });

  bot.action(/^adm_webapp_delete_confirm_(.+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (!db) return ctx.answerCbQuery('Firestore no disponible', { show_alert: true });
    await db.collection('chats').doc(ctx.match[1]).delete();
    await ctx.answerCbQuery('Publicación eliminada');
    await ctx.editMessageText('🗑️ Publicación eliminada.', Markup.inlineKeyboard([[Markup.button.callback('📋 VER PUBLICACIONES', 'adm_webapp_list')], [Markup.button.callback('⬅️ VOLVER', 'adm_webapp_menu')]]));
  });

  bot.action(/^adm_webapp_edit_(admin_[a-z0-9]+)$/, async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    const id = ctx.match[1];
    ctx.session = ctx.session || {};
    ctx.session.webappAdminEdit = { id, step: 'nombre' };
    await ctx.reply('✏️ EDITAR PUBLICACIÓN\n\nEnvía el nuevo nombre. Escribe /cancel para salir.');
    await ctx.answerCbQuery();
  });

  bot.on('message', async (ctx, next) => {
    if (!guard(ctx) || !ctx.session || !ctx.message || ctx.message.text?.startsWith('/')) return next();
    const create = ctx.session.webappAdminCreate;
    const edit = ctx.session.webappAdminEdit;

    if (create) {
      const text = typeof ctx.message.text === 'string' ? ctx.message.text.trim() : '';
      if (create.step === 'foto') {
        if (!ctx.message.photo?.length) return ctx.reply('Envía una fotografía o pulsa Omitir foto.');
        // La WebApp no puede mostrar un file_id de Telegram: se guarda base64,
        // igual que hace el panel web. Se elige un tamaño medio para no inflar Firestore.
        const sizes = [...ctx.message.photo].sort((a, b) => (a.width || 0) - (b.width || 0));
        const chosen = sizes.filter(x => (x.width || 0) <= 800).pop() || sizes[0];
        try {
          const link = await ctx.telegram.getFileLink(chosen.file_id);
          const response = await fetch(link.href || link);
          if (!response.ok) throw new Error('HTTP ' + response.status);
          const buffer = Buffer.from(await response.arrayBuffer());
          if (buffer.length > 700000) throw new Error('Foto demasiado grande');
          create.data.foto = 'data:image/jpeg;base64,' + buffer.toString('base64');
        } catch (error) {
          console.error('❌ Convirtiendo foto WebApp:', error.message);
          return ctx.reply('❌ No pude procesar esa foto. Envía una más ligera o pulsa Omitir foto.');
        }
        create.step = 'nombre';
        return ctx.reply('2/7 · Escribe el nombre del grupo o canal.');
      }
      if (!text || text.startsWith('/')) return next();
      if (create.step === 'nombre') {
        create.data.nombre = text;
        create.step = 'username';
        return ctx.reply('3/7 · Escribe el @usuario o identificador del chat. Si no tiene, escribe Omitir.');
      }
      if (create.step === 'username') {
        create.data.username = /^@/.test(text) ? text.slice(1) : (/^https?:\/\//i.test(text) ? '' : text);
        create.step = 'enlace';
        return ctx.reply('4/7 · Escribe el enlace público o de invitación. Si no tiene, escribe Omitir.');
      }
      if (create.step === 'enlace') {
        const link = /^(https?:\/\/|tg:\/\/)/i.test(text) ? text : '';
        if (text.toLowerCase() !== 'omitir' && !link) return ctx.reply('Enlace no válido. Envía un enlace https://t.me/... o escribe Omitir.');
        create.data.link = link || (create.data.username ? 'https://t.me/' + create.data.username : '');
        create.data.enlace = create.data.link;
        create.step = 'tipo';
        return ctx.reply('5/7 · Selecciona el tipo de publicación:', Markup.inlineKeyboard([
          [Markup.button.callback('👥 GRUPO', 'adm_webapp_type_grupo'), Markup.button.callback('📢 CANAL', 'adm_webapp_type_canal')],
          [Markup.button.callback('❌ CANCELAR', 'adm_webapp_cancel')]
        ]));
      }
      if (create.step === 'descripcion') {
        create.data.desc = text.toLowerCase() === 'omitir' ? '' : text;
        create.data.descripcion = create.data.desc;
        const data = create.data;
        const id = 'admin_' + Date.now().toString(36);
        const now = new Date();
        const record = {
          id,
          foto: data.foto || '',
          nombre: data.nombre,
          username: data.username || null,
          enlace: data.enlace || '',
          link: data.link || '',
          tipo: data.tipo,
          seccion: data.seccion,
          categoria: data.categoria,
          categoriaId: data.categoriaId || null,
          desc: data.desc || '',
          descripcion: data.descripcion || '',
          solicitante: ctx.from.id,
          fechaRegistro: now,
          actualizado: now,
          aprobado: true,
          activo: true,
          pendiente: false,
          estado: 'aprobado',
          baneadoAdmin: false,
          autoBaneado: false,
          isPrivate: !data.username,
          clicks: 0,
          creadoDesdeBotAdmin: true
        };
        try {
          await db.collection('chats').doc(id).set(record);
          delete ctx.session.webappAdminCreate;
          return ctx.reply(
            '✅ <b>CHAT PUBLICADO AUTOMÁTICAMENTE</b>\n\n' +
            '📝 ' + esc(record.nombre) + '\n📁 ' + esc(record.seccion) + '\n📌 Estado: <b>APROBADO Y VISIBLE</b>',
            { parse_mode: 'HTML', ...Markup.inlineKeyboard([
              [Markup.button.callback('📋 ADMINISTRAR PUBLICACIONES', 'adm_webapp_list')],
              [Markup.button.callback('➕ AGREGAR OTRO CHAT', 'adm_webapp_add')],
              [Markup.button.callback('⬅️ PANEL', 'admin_back')]
            ]) }
          );
        } catch (error) {
          console.error('❌ Error creando publicación WebApp:', error.message);
          return ctx.reply('❌ No pude guardar la publicación en Firestore. El formulario sigue disponible; intenta de nuevo o usa /cancel.');
        }
      }
    }

    if (edit) {
      const text = typeof ctx.message.text === 'string' ? ctx.message.text.trim() : '';
      if (!text || text.startsWith('/')) return next();
      try {
        const ref = db.collection('chats').doc(edit.id);
        const patch = { actualizado: new Date() };
        if (edit.step === 'nombre') {
          patch.nombre = text;
          edit.step = 'descripcion';
          await ref.set(patch, { merge: true });
          return ctx.reply('Nombre actualizado. Ahora envía la nueva descripción o escribe Omitir para conservarla.', Markup.inlineKeyboard([[Markup.button.callback('❌ CANCELAR', 'adm_webapp_edit_cancel')]]));
        }
        if (edit.step === 'descripcion') {
          if (text.toLowerCase() !== 'omitir') {
            patch.desc = text;
            patch.descripcion = text;
          }
          await ref.set(patch, { merge: true });
          delete ctx.session.webappAdminEdit;
          return ctx.reply('✅ Publicación actualizada.', Markup.inlineKeyboard([[Markup.button.callback('📋 VOLVER A PUBLICACIONES', 'adm_webapp_list')]]));
        }
      } catch (error) {
        console.error('❌ Error editando publicación:', error.message);
        return ctx.reply('❌ No pude actualizar la publicación.');
      }
    }
    return next();
  });

  bot.action('adm_webapp_edit_cancel', async ctx => {
    if (!guard(ctx)) return ctx.answerCbQuery('⛔ Sin permiso', { show_alert: true });
    if (ctx.session) delete ctx.session.webappAdminEdit;
    await ctx.answerCbQuery('Edición cancelada');
  });
}

module.exports = menu;
