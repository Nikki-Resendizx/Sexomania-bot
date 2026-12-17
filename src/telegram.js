// Cliente mínimo de la Bot API por fetch (sin Telegraf).

export function createTelegram(env) {
  const token = env.BOT_TOKEN;

  async function api(method, body = {}) {
    if (!token) throw new Error('Falta BOT_TOKEN');
    const res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw new Error('Telegram ' + method + ': ' + (data.description || res.status));
    return data.result;
  }

  // Sube una foto como archivo multipart (bytes ya descargados).
  async function sendPhotoBytes(chatId, bytes, { caption, parseMode, keyboard, filename = 'chat.jpg' } = {}) {
    if (!token) throw new Error('Falta BOT_TOKEN');
    const form = new FormData();
    form.append('chat_id', String(chatId));
    form.append('photo', new Blob([bytes], { type: 'image/jpeg' }), filename);
    if (caption) form.append('caption', caption);
    if (parseMode) form.append('parse_mode', parseMode);
    if (keyboard) form.append('reply_markup', JSON.stringify({ inline_keyboard: keyboard }));
    const res = await fetch('https://api.telegram.org/bot' + token + '/sendPhoto', {
      method: 'POST',
      body: form
    });
    const data = await res.json().catch(() => ({}));
    if (!data.ok) throw new Error('Telegram sendPhoto: ' + (data.description || res.status));
    return data.result;
  }

  // Descarga un archivo de Telegram por file_id (para re-subir la ChatPhoto,
  // que Telegram no acepta reenviar como Photo).
  async function downloadFile(fileId) {
    const file = await api('getFile', { file_id: fileId });
    if (!file?.file_path) throw new Error('getFile sin file_path');
    const res = await fetch('https://api.telegram.org/file/bot' + token + '/' + file.file_path);
    if (!res.ok) throw new Error('Descarga de archivo ' + res.status);
    return new Uint8Array(await res.arrayBuffer());
  }

  return { api, sendPhotoBytes, downloadFile, configured: Boolean(token) };
}
