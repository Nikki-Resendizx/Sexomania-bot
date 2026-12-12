const { db } = require('./firebase');

const OWNER_ID = 8695673050;
const ADMIN_IDS = [...new Set([OWNER_ID, ...(process.env.ADMIN_IDS || process.env.ADMIN_ID || '')
  .split(',')
  .map(v => Number(v.trim()))
  .filter(Number.isSafeInteger)])];

const TIPOS_CANALES = new Set(['principal', 'log', 'origen', 'registro_privado']);

let CACHE_CANALES = {
  principal: null,
  log: null,
  origen: null,
  registro_privado: null
};

const DYNAMIC_ADMIN_IDS = new Set();

async function loadAdmins() {
  if (!db) return [...DYNAMIC_ADMIN_IDS];
  try {
    const snap = await db.collection('config').doc('admins').get();
    const ids = snap.exists && Array.isArray(snap.data()?.ids) ? snap.data().ids : [];
    ids.map(Number).filter(Number.isSafeInteger).forEach(id => DYNAMIC_ADMIN_IDS.add(id));
  } catch (error) {
    console.error('❌ Error cargando administradores persistentes:', error.message);
  }
  return [...DYNAMIC_ADMIN_IDS];
}

const isOwner = userId => Number(userId) === OWNER_ID;
const isAdmin = userId => isOwner(userId) || ADMIN_IDS.includes(Number(userId)) || DYNAMIC_ADMIN_IDS.has(Number(userId));

async function getCanales() {
  if (!db) return { ...CACHE_CANALES };
  try {
    const doc = await db.collection('config').doc('canales').get();
    if (doc.exists) CACHE_CANALES = { ...CACHE_CANALES, ...doc.data() };
  } catch (error) {
    console.error('❌ Error leyendo config/canales:', error.message);
  }
  return { ...CACHE_CANALES };
}

async function setCanal(tipo, id) {
  if (!TIPOS_CANALES.has(tipo)) throw new Error(`Tipo de canal no válido: ${tipo}`);
  const numericId = Number(id);
  if (!Number.isSafeInteger(numericId)) throw new Error('ID de canal inválido');
  CACHE_CANALES[tipo] = numericId;
  if (db) {
    await db.collection('config').doc('canales').set(
      { [tipo]: numericId, updatedAt: new Date() },
      { merge: true }
    );
  }
  return { ...CACHE_CANALES };
}

async function getCanal(tipo) {
  if (!TIPOS_CANALES.has(tipo)) return null;
  if (CACHE_CANALES[tipo] === null) await getCanales();
  return CACHE_CANALES[tipo];
}

module.exports = {
  OWNER_ID, ADMIN_IDS, DYNAMIC_ADMIN_IDS, loadAdmins, isAdmin, isOwner, TIPOS_CANALES, getCanales, setCanal, getCanal, CACHE_CANALES,
  ESTADOS_CHAT: {
    PENDIENTE: 'pendiente', APROBADO: 'aprobado', BANEADO: 'baneado',
    EXPULSADO_BOT: 'expulsado_bot', EXPULSADO_SOLICITANTE: 'expulsado_solicitante',
    PRIVADO: 'privado'
  },
  ESTADOS_USUARIO: { ACTIVO: 'activo', BANEADO: 'baneado' }
};
