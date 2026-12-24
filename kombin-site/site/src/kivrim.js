// Local store bridge only. Do not send images to arbitrary admin-configured bots.
const localStores = new Set(['http://localhost:5173', 'http://127.0.0.1:5173']);
const chatUrl = 'http://127.0.0.1:3000/chat';
export function storeBot(config, origin) {
  if (!localStores.has(origin) || config.url) return config;
  return { ...config, url: chatUrl, apiKey: '' };
}

export function acceptsPhoto(bot, origin) {
  if (!localStores.has(origin) || bot?.mode !== 'custom' || !URL.canParse(bot.url)) return false;
  const url = new URL(bot.url);
  return ['http://localhost:3000', 'http://127.0.0.1:3000'].includes(url.origin) &&
    ['/', '/chat', '/chat/'].includes(url.pathname) && !url.search && !url.hash && !url.username && !url.password;
}

export async function sendPhoto(bot, file, query) {
  if (!acceptsPhoto(bot, location.origin)) throw new Error('Fotoğraf yalnızca yerel Kıvrım bağlantısıyla aranabilir.');
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('JPG, PNG veya WebP fotoğraf seç.');
  if (!file.size || file.size > 6 * 1024 * 1024) throw new Error('Boş olmayan, en fazla 6 MB bir fotoğraf seç.');
  if (query.length > 200) throw new Error('Fotoğraf açıklamasını 200 karakterle sınırla.');
  const response = await fetch(`${chatUrl}/image`, {
    method: 'POST', credentials: 'omit', redirect: 'error', body: file,
    headers: { 'X-Kivrim-Query': encodeURIComponent(query) }, signal: AbortSignal.timeout(60000),
  });
  const body = await response.json();
  if (!response.ok || typeof body.reply !== 'string') throw new Error(body.error ?? 'Fotoğraf aranamadı.');
  return body.reply;
}

export function bindPhotos(panel, input, enabled, submit) {
  function receive(event, transfer) {
    if (!transfer?.files.length) return;
    event.preventDefault();
    if (enabled()) submit(input.value.trim(), transfer.files[0]);
  }
  panel.addEventListener('paste', e => receive(e, e.clipboardData));
  panel.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  panel.addEventListener('drop', e => receive(e, e.dataTransfer));
  // Use the native picker without adding controls to the store's chat panel.
  return text => {
    if (!enabled() || !/^(?:foto(?:ğraf|graf)?|görsel|gorsel|resim)\s+(?:yükle|yukle|seç|sec)$/i.test(text)) return false;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = 'image/jpeg,image/png,image/webp';
    picker.onchange = () => { if (enabled() && picker.files[0]) submit('', picker.files[0]); };
    picker.click();
    return true;
  };
}
