// Modi'nin sahnesi (kod adı: kivrim): sayfada tek 3B maskot vardır; sağ alttaki köşe ile stil sayfası arasında aynı kutu taşınır.
// Model sonradan yüklenir. WebGL yoksa ya da model gelmezse kutudaki duran resim kalır.
export function createKivrim(kutu) {
  let maskot = null, yukleme = null, sayac = 0, adimlar = ["bekle"];

  function oynat() {
    clearTimeout(sayac);
    const [ad, ms, ...kalan] = adimlar;
    maskot.setMood(ad);
    if (ms) sayac = setTimeout(() => { adimlar = kalan.length ? kalan : ["bekle"]; oynat(); }, ms);
  }

  return {
    /** ruh("al", 2200, "yerine", 6000): hareketleri sırayla oynatır, sonunda beklemeye döner. Süresiz hareket sürer. */
    ruh(...yeni) { adimlar = yeni; if (maskot) oynat(); },
    tasi(yer) { yer.append(kutu); },
    yukle() {
      return (yukleme ??= import("./maskot.js").then(async ({ createMascot }) => {
        const m = createMascot(kutu, { mood: adimlar[0] });
        try { await m.ready; } catch (err) { m.dispose(); throw err; }
        maskot = m;
        kutu.classList.add("hazir");
        oynat();
      }).catch((err) => console.warn("Maskot yüklenemedi, resimle devam ediliyor:", err.message)));
    },
  };
}

// Fotoğraflar yalnızca yerel mağazanın yerel botuna gider.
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
  if (!acceptsPhoto(bot, location.origin)) throw new Error('Fotoğraf yalnızca yerel Modi bağlantısıyla aranabilir.');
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
