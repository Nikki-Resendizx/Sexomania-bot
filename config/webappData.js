const { db } = require('./firebase');
const { CATEGORIAS, resolveCategory } = require('./catalogoCategorias');

async function getWebAppChats({ onlyActive = false, section = null, requesterId = null, limit = 50 } = {}) {
  if (!db) throw new Error('Fuente de datos de la WebApp no disponible.');
  let query = db.collection('chats');
  if (requesterId !== null && requesterId !== undefined) query = query.where('solicitante', '==', Number(requesterId));
  const maxItems = Number(limit) || 50;
  let docs;
  if (section && section !== '__FAVORITOS__') {
    const category = resolveCategory({ seccion: section, categoria: section });
    const queries = category
      ? [
          query.where('seccion', '==', category.seccion).limit(maxItems).get(),
          query.where('seccion', '==', section).limit(maxItems).get(),
          query.where('categoriaId', '==', category.id).limit(maxItems).get(),
          query.where('categoria', '==', section).limit(maxItems).get()
        ]
      : [
          query.where('seccion', '==', section).limit(maxItems).get(),
          query.where('categoria', '==', section).limit(maxItems).get()
        ];
    const snapshots = await Promise.all(queries);
    const unique = new Map();
    snapshots.flatMap(snap => snap.docs).forEach(doc => unique.set(doc.id, doc));
    docs = [...unique.values()].slice(0, maxItems);
  } else {
    const snap = await query.limit(maxItems).get();
    docs = snap.docs;
  }
  let items = docs.map(doc => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      ...data,
      seccion: data.seccion || data.categoria || '',
      categoria: data.categoria || resolveCategory(data)?.label || data.seccion || '',
      categoriaId: data.categoriaId || resolveCategory(data)?.id || null,
      link: /^https?:\/\//i.test(String(data.link || data.enlace || '')) ? (data.link || data.enlace) : '',
    activo: data.activo !== false && data.aprobado !== false && data.pendiente !== true && !['pendiente', 'baneado', 'caido'].includes(data.estado),
      activo: data.activo !== false && data.aprobado !== false && data.pendiente !== true && !['pendiente', 'baneado', 'caido'].includes(data.estado)
    };
  });
  if (onlyActive) items = items.filter(item => item.activo !== false);
  if (section && section !== '__FAVORITOS__') {
    const category = resolveCategory({ seccion: section, categoria: section });
    items = items.filter(item => category
      ? item.categoriaId === category.id || item.seccion === category.seccion || item.seccion === section || item.categoria === section || resolveCategory(item)?.id === category.id
      : String(item.seccion || '').trim() === String(section).trim() || String(item.categoria || '').trim() === String(section).trim());
  }
  return items;
}

async function getWebAppChat(id) {
  if (!db) throw new Error('Fuente de datos de la WebApp no disponible.');
  const snap = await db.collection('chats').doc(String(id)).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  const category = resolveCategory(data);
  return {
    id: snap.id, ...data,
    categoria: data.categoria || category?.label || data.seccion || '',
    categoriaId: data.categoriaId || category?.id || null,
    seccion: data.seccion || data.categoria || '',
    link: /^https?:\/\//i.test(String(data.link || data.enlace || '')) ? (data.link || data.enlace) : ''
  };
}

async function getWebAppSections() {
  const chats = await getWebAppChats({ onlyActive: true, limit: 500 });
  const sections = new Map();
  chats.forEach(chat => {
    const category = resolveCategory(chat);
    const key = category ? category.id : String(chat.seccion || chat.categoria || '').trim();
    const label = category ? category.label : String(chat.seccion || chat.categoria || '').trim();
    if (key && label && !sections.has(key)) sections.set(key, label);
  });
  return [...sections.values()];
}
module.exports = { getWebAppChats, getWebAppChat, getWebAppSections };
