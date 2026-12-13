const { Markup } = require('telegraf');

// Mismo flujo de elección de formato que Canales-Bot-Serverless:
// 1. Elige el formato. 2. El bot pide el texto.
function tecladoFormatos(prefix, volverCallback, volverTexto = '⬅️ VOLVER') {
  return Markup.inlineKeyboard([
    [{ text: 'AUTO', callback_data: prefix + 'AUTO' }, { text: 'HTML', callback_data: prefix + 'HTML' }],
    [{ text: 'Markdown', callback_data: prefix + 'MARKDOWN' }, { text: 'MarkdownV2', callback_data: prefix + 'MARKDOWNV2' }],
    [{ text: 'OFF', callback_data: prefix + 'OFF' }],
    [{ text: 'RICH_MESSAGE', callback_data: prefix + 'RICH_MESSAGE' }],
    [Markup.button.callback(volverTexto, volverCallback)]
  ]);
}

function textoEleccionFormato(titulo, variables) {
  return titulo + '\n\n1. Elige el formato.\n2. El bot te pedirá el texto.\n\n' +
    'AUTO detecta el formato, HTML usa etiquetas como <b>, Markdown usa *negrita*, ' +
    'MarkdownV2 exige escapar símbolos, OFF envía texto plano y RICH_MESSAGE espera JSON con html, markdown o blocks.' +
    (variables ? '\n\nVariables: ' + variables : '') +
    '\n\n/cancel para cancelar.';
}

function esRichValido(text) {
  try {
    const parsed = JSON.parse(String(text ?? ''));
    return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed) &&
      (typeof parsed.html === 'string' || typeof parsed.markdown === 'string' || Array.isArray(parsed.blocks)));
  } catch { return false; }
}

module.exports = { tecladoFormatos, textoEleccionFormato, esRichValido };
