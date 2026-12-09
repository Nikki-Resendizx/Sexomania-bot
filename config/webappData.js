const { db } = require('./firebase');

async function getWebAppChats({ onlyActive = false, section = null, requesterId = null, limit = 50 } = {}) {
  if (!db) throw new Error('Fuente de datos de la WebApp no disponible.');
  let query = db.collection('chats');

  if (requesterId !== null && requesterId !== undefined) query = query.where('solicitante', '==', Number(requesterId));

  const maxItems = Number(limit) || 50;
  let docs;
  if (section && section !== '__FAVORITOS__') {
    const [current, legacy] = await Promise.all([
      query.where('seccion', '==', section).limit(maxItems).get(),
      query.where('categoria', '==', section).limit(maxItems).get()
    ]);
    const unique = new Map();
    [...current.docs, ...legacy.docs].forEach(doc => unique.set(doc.id, doc));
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
      link: /^https?:\/\//i.test(String(data.link || data.enlace || '')) ? (data.link || data.enlace) : '',
      activo: data.activo !== false && data.aprobado !== false && data.pendiente !== true && !['pendiente', 'baneado', 'caido'].includes(data.estado)
    };
  });

  if (onlyActive) items = items.filter(item => item.activo !== false);
  if (section && section !== '__FAVORITOS__') items = items.filter(item => String(item.seccion || '').trim() === String(section).trim());

  return items;
}

async function getWebAppChat(id) {
  if (!db) throw new Error('Fuente de datos de la WebApp no disponible.');
  const snap = await db.collection('chats').doc(String(id)).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  return { id: snap.id, ...data, seccion: data.seccion || data.categoria || '', link: data.link || data.enlace || '' };
}

async function getWebAppSections() {
  const chats = await getWebAppChats({ onlyActive: true, limit: 500 });
  return [...new Set(chats.map(c => String(c.seccion || c.categoria || '').trim()).filter(Boolean))];
}

module.exports = { getWebAppChats, getWebAppChat, getWebAppSections };
