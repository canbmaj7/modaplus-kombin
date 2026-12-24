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
  return ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://127.0.0.1:3010'].includes(url.origin) &&
    ['/', '/chat', '/chat/'].includes(url.pathname) && !url.search && !url.hash && !url.username && !url.password;
}

// In local development an old chat-only server can still be listening on 3000.
// Negotiate once, before the first turn. Never retry a photo against a second URL.
export async function shoppingBot(bot, origin) {
  if (!acceptsPhoto(bot, origin) || new URL(bot.url).port !== '3000') return bot;
  const shopping = 'http://127.0.0.1:3010/chat';
  try {
    const response = await fetch(`${shopping}/capabilities`, {
      credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(1000),
    });
    const info = response.ok && await response.json();
    if (info.service === 'kivrim' && info.shopping_v === 1) return { ...bot, url: shopping };
  } catch { /* Single local server: use the original endpoint. */ }
  return bot;
}

function checkPhoto(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('JPG, PNG veya WebP fotoğraf seç.');
  if (!file.size || file.size > 6 * 1024 * 1024) throw new Error('Boş olmayan, en fazla 6 MB bir fotoğraf seç.');
}

export async function sendShopping(bot, message, sessionId, { user_id = null, ...context }, file, signal) {
  if (!acceptsPhoto(bot, location.origin)) throw new Error('Bu işlem yalnızca yerel Kıvrım bağlantısıyla kullanılabilir.');
  if (file) {
    checkPhoto(file);
    if (message.length > 200) throw new Error('Fotoğraf açıklamasını 200 karakterle sınırla.');
  }
  const headers = file ? {
    'X-Kivrim-Query': encodeURIComponent(message || 'Benzerini bul'),
    'X-Kivrim-Session': sessionId, 'X-Kivrim-Shopping': '1',
    ...(user_id && { 'X-Kivrim-User': user_id }),
  } : { 'Content-Type': 'application/json' };
  const body = file || JSON.stringify({ message, session_id: sessionId, user_id, context: { ...context, shopping_v: 1 } });
  const response = await fetch(new URL(file ? '/chat/image' : '/chat', bot.url), {
    method: 'POST', credentials: 'omit', redirect: 'error', body, headers,
    signal: AbortSignal.any([AbortSignal.timeout(60000), signal].filter(Boolean)),
  });
  const result = await response.json();
  if (!response.ok || typeof result?.reply !== 'string') throw new Error(result?.error ?? 'Yanıt alınamadı. Tekrar deneyebilir misin?');
  return result;
}

const element = (tag, textContent, className = '') => Object.assign(document.createElement(tag), { textContent, className });
function button(text, onClick, label = text) {
  const b = element('button', text);
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.onclick = onClick;
  return b;
}

// Keep the file in memory only until Send or Cancel. Pasting never submits by itself.
export function bindPhotos(panel, input, enabled, showError) {
  const form = input.form;
  const picker = document.createElement('input');
  picker.type = 'file';
  picker.accept = 'image/jpeg,image/png,image/webp';
  picker.hidden = true;
  const choose = button('Fotoğraf', () => picker.click(), 'Fotoğraf yükle');
  choose.id = 'kivrim-photo';
  const preview = element('div', '', 'kivrim-preview');
  const image = new Image();
  image.alt = 'Seçilen fotoğraf';
  let file;
  function clear() {
    file = undefined;
    if (image.src) URL.revokeObjectURL(image.src);
    image.removeAttribute('src');
    preview.hidden = true;
  }
  clear();
  preview.append(image, element('span', 'Benzerini bulmak için gönder. Bu parça sende mi?'),
    button('Kombinle', () => {
      if (!file || !enabled()) return;
      input.value = `Bu bende var, kombinle. ${input.value.trim()}`.trim();
      form.requestSubmit();
    }, 'Fotoğraftaki parçayı kombinle'),
    button('✕', () => { clear(); input.focus(); }, 'Fotoğrafı kaldır'));
  form.before(preview);
  form.prepend(choose, picker);
  function receive(next) {
    if (!enabled() || !next) return;
    clear();
    try { checkPhoto(next); } catch (error) { showError(error.message); return; }
    file = next;
    image.src = URL.createObjectURL(next);
    preview.hidden = false;
    input.focus();
  }
  picker.onchange = () => { receive(picker.files[0]); picker.value = ''; };
  panel.addEventListener('paste', e => {
    if (!e.clipboardData?.files.length) return;
    e.preventDefault();
    receive(e.clipboardData.files[0]);
  });
  panel.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
  panel.addEventListener('drop', e => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    receive(e.dataTransfer.files[0]);
  });
  return {
    clear, get file() { return file; },
    update(local) { choose.hidden = !local; choose.disabled = !enabled(); },
    pick(text) {
      if (!enabled() || !/^(?:foto(?:ğraf|graf)?|görsel|gorsel|resim)\s+(?:yükle|yukle|seç|sec)$/i.test(text)) return false;
      if (input.value.trim() === text) input.value = '';
      picker.click();
      return true;
    },
  };
}

export function canAdd(card, product) {
  return !!product && card.code === product.code && Number.isSafeInteger(card.priceK) && card.priceK >= 0 &&
    card.priceK / 100 === product.price && typeof card.size === 'string' && product.sizes.includes(card.size) &&
    !product.soldOut.includes(card.size);
}

// Never parse action tokens or infer product IDs from conversational text.
export function shoppingCards(log, answer, byCode, money, ask, close) {
  const box = element('div', '', 'chat-cards kivrim-cards');
  const cards = Array.isArray(answer.cards) ? answer.cards : [];
  const outfit = cards.some(card => card?.role === 'item');
  if (outfit) box.classList.add('kivrim-outfit');
  cards.forEach((card, i) => {
    const product = byCode.get(card?.code);
    if (!product || !Number.isSafeInteger(card.priceK) || card.priceK < 0) return;
    const item = element('article', '');
    const link = document.createElement('a');
    link.href = `#/urun/${product.code}`;
    link.onclick = close;
    const image = Object.assign(new Image(), { src: product.image, alt: '' });
    const label = card.changed ? ' · Yeni' : card.role === 'anchor' ? ' · Sabit' : '';
    const size = card.size && card.size !== 'Standart' ? ` · ${card.size}` : '';
    link.append(image, element('b', `${i + 1}${label}`, 'kivrim-number'), element('span', product.name),
      element('span', product.color + size), element('b', money(card.priceK / 100)));
    item.append(link);
    if (!outfit && card.role !== 'anchor') {
      const actions = element('div', '');
      actions.append(button('Seç', () => ask('Bunu seç', card.code), `${i + 1}. ürünü seç`),
        button('Sabitle', () => ask('Bunu sabitle', card.code), `${i + 1}. ürünü sabitle`));
      const combine = button('Kombinle', () => ask('Bunu kombinle', card.code), `${i + 1}. ürünü kombinle`);
      combine.className = 'kivrim-combine';
      item.append(actions, combine);
    }
    if (answer.status === 'ok' && canAdd(card, product)) {
      const add = button('Sepete ekle', () => {
        if (add.disabled || !canAdd(card, product)) return;
        add.disabled = true;
        add.textContent = 'Eklendi ✓';
        dispatchEvent(new CustomEvent('shop-action', { detail: { type: 'sepet', code: card.code, size: card.size } }));
      }, `Sepete ekle: ${product.name} (${card.size})`);
      item.append(add);
    }
    box.append(item);
  });
  if (box.childElementCount) log.append(box);
  if (Array.isArray(answer.suggestions)) {
    const suggestions = element('div', '', 'chips kivrim-suggestions');
    for (const text of answer.suggestions) {
      if (typeof text === 'string' && text.trim()) suggestions.append(button(text, () => ask(text)));
    }
    if (suggestions.childElementCount) log.append(suggestions);
  }
}
