const CATEGORIAS = [
  { id: 'cat_canales_adultos', seccion: 'CANALES ADULTOS', label: '🔞 𝐂𝐚𝐧𝐚𝐥𝐞𝐬 𝐃𝐞 𝐀𝐩𝐨𝐫𝐭𝐞𝐬 𝐗𝐗𝐗 🔞', aliases: ['canales adultos'] },
  { id: 'cat_grupos_adultos', seccion: 'GRUPOS ADULTOS', label: '🔞 𝐆𝐫𝐮𝐩𝐨𝐬 𝐃𝐞 𝐀𝐩𝐨𝐫𝐭𝐞𝐬 𝐗𝐗𝐗 🔞', aliases: ['grupos adultos'] },
  { id: 'cat_ventas_mas18', seccion: 'VENTAS +18', label: '💸 𝐆𝐫𝐮𝐩𝐨𝐬 𝐃𝐞 𝐕𝐞𝐧𝐭𝐚𝐬 ✚𝟏𝟖 💸', aliases: ['VENTAS', 'ventas +18'] },
  { id: 'cat_publicitarios', seccion: 'PUBLICITARIOS', label: '📢 𝐂𝐚𝐧𝐚𝐥𝐞𝐬 & 𝐆𝐫𝐮𝐩𝐨𝐬 𝐏𝐮𝐛𝐥𝐢𝐜𝐢𝐭𝐚𝐫𝐢𝐨𝐬 📢', aliases: ['publicitarios'] },
  { id: 'cat_entretenimiento', seccion: 'ENTRETENIMIENTO', label: '🍿 𝐂 & 𝐆 𝐃𝐞 𝐄𝐧𝐭𝐫𝐞𝐭𝐞𝐧𝐢𝐦𝐢𝐞𝐧𝐭𝐨🍿', aliases: ['entretenimiento', '(C & G) De Entretenimiento'] },
  { id: 'cat_arte', seccion: 'ARTE', label: '🎨 𝐂𝐚𝐧𝐚𝐥𝐞𝐬 & 𝐆𝐫𝐮𝐩𝐨𝐬 𝐃𝐞 𝐀𝐫𝐭𝐞𝐬 🎨', aliases: ['arte'] },
  { id: 'cat_venta_articulos', seccion: 'VENTA ARTICULOS', label: '💰𝐂 & 𝐆 𝐃𝐞 𝐕𝐞𝐧𝐭𝐚𝐬 𝐃𝐞 𝐀𝐫𝐭𝐢𝐜𝐮𝐥𝐨𝐬💰', aliases: ['Venta de Articulos', 'VENTA ARTICULOS'] },
  { id: 'cat_bots', seccion: 'BOTS', label: '🤖 𝐋𝐨𝐬 𝐌𝐞𝐣𝐨𝐫𝐞𝐬 𝐁𝐎𝐓𝐒 🤖', aliases: ['bots'] }
];

function normalizar(valor) {
  return String(valor || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}
function getCategoryById(id) {
  return CATEGORIAS.find(cat => cat.id === String(id || '')) || null;
}
function getCategoryByLabel(label) {
  const value = normalizar(label);
  return CATEGORIAS.find(cat => normalizar(cat.label) === value ||
    normalizar(cat.seccion) === value || cat.aliases.some(alias => normalizar(alias) === value)) || null;
}
function resolveCategory(data = {}) {
  const section = String(data.seccion || '').trim();
  const bySection = CATEGORIAS.find(cat => cat.seccion.toLowerCase() === section.toLowerCase() ||
    cat.aliases.some(alias => alias.toLowerCase() === section.toLowerCase()));
  return getCategoryById(data.categoriaId) || bySection || getCategoryByLabel(data.categoria) || getCategoryByLabel(section);
}
module.exports = { CATEGORIAS, getCategoryById, getCategoryByLabel, resolveCategory };
