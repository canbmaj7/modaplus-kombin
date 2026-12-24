const $ = selector => document.querySelector(selector);
const form = $('#settings');
const fields = form.elements;
const format = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const tl = k => `${format.format(k / 100)} TL`;
const labels = { anchor: 'Elbise · Sabit', footwear: 'Ayakkabı', jewelry: 'Kolye' };
let dresses, current, dirty = false, busy = false, hasVision = false;

function note(text, warning = false) {
  $('#status').textContent = text;
  $('#status').classList.toggle('warn', warning);
}
function controls() {
  $('fieldset').disabled = busy;
  $('#cards').querySelectorAll('button').forEach(button => { button.disabled = busy || dirty; });
}
function sizes() {
  const dress = dresses.find(d => d.code === fields.code.value);
  fields.size.replaceChildren(...dress.sizes.map(s => new Option(s, s)));
  if (dress.sizes.includes('M')) fields.size.value = 'M';
}
function card(item) {
  const node = $('#card').content.firstElementChild.cloneNode(true);
  const img = node.querySelector('img');
  img.src = item.image;
  img.alt = item.name;
  node.querySelector('.label').textContent = labels[item.slot];
  node.querySelector('h2').textContent = item.name;
  node.querySelector('p').textContent = `${item.code} · ${item.size} · ${item.color}`;
  node.querySelector('strong').textContent = tl(item.priceK);
  if (item.slot === 'anchor') node.querySelector('.actions').remove();
  for (const button of node.querySelectorAll('button')) {
    if (!hasVision && button.dataset.intent === 'swap') button.textContent = 'Değiştir';
    button.setAttribute('aria-label', `${labels[item.slot]}: ${button.textContent}`);
    button.onclick = () => execute({ intent: button.dataset.intent, slot: item.slot, id: current.id });
  }
  return node;
}
function summary(label, amount) {
  const wrapper = document.createElement('div');
  const value = document.createElement('strong');
  value.textContent = tl(amount);
  wrapper.append(label, value);
  return wrapper;
}
function display(result, slot) {
  const { budget } = result.constraints;
  const remaining = budget.limitK - (budget.scope === 'all' ? result.totalK : result.extraK);
  const changed = result.items.find(item => item.slot === slot);
  const before = current?.items.find(item => item.slot === slot);
  const difference = result.deltaK < 0 ? `Ek tutar ${tl(-result.deltaK)} azaldı.` :
    result.deltaK > 0 ? `Ek tutar ${tl(result.deltaK)} arttı.` : 'Ek tutar değişmedi.';
  note(changed ? `${labels[slot]} değişti. ${difference} Diğer iki parça sabit.` : 'Üç ürünün de fiyatı ve seçili beden stoğu doğrulandı.');
  $('#cards').replaceChildren(...[result.anchor, ...result.items].map(card));
  $('#totals').replaceChildren(summary('Ek tutar', result.extraK), summary('Elbise dahil', result.totalK),
    summary(budget.scope === 'extra' ? 'Kalan ek bütçe' : 'Kalan bütçe', remaining));
  $('#totals').hidden = false;
  const similarity = changed?.similarity == null ? '' : ` · FashionCLIP kosinüsü: ${changed.similarity.toFixed(3).replace('.', ',')} (görsel yakınlık)`;
  $('#detail').textContent = `${changed ? before.code + ' → ' + changed.code : 'Katalog ve mağaza eşleşti'}${similarity} · B + C: ${result.elapsed} ms`;
  current = result;
  dirty = false;
  const toggle = $('#toggle');
  toggle.textContent = `Seçimler · ${result.anchor.size} / ${result.items[0].size} · ${tl(budget.limitK)}`;
  if (toggle.offsetWidth && toggle.getAttribute('aria-expanded') === 'true') toggle.focus();
  toggle.setAttribute('aria-expanded', 'false');
}
async function execute(body) {
  if (busy) return;
  busy = true;
  controls();
  note('Fiyat ve bedenler kontrol ediliyor…');
  try {
    const response = await fetch('/recommend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const result = await response.json();
    if (result.status === 'ok') return display(result, body.slot);
    const messages = {
      no_match: body.intent === 'cheaper' ? 'Bu koşullarda daha ucuz alternatif bulunamadı.' : 'Bu koşullara uygun seçenek bulunamadı. Bedeni, rengi veya bütçeyi kontrol et.',
      expired: 'Önceki sonuç zaman aşımına uğradı. Kombini yeniden oluştur.',
      invalid: 'Seçimlerini ve bütçe biçimini kontrol et.', mismatch: 'Katalog ile mağaza eşleşmedi. Tekrar dene.',
    };
    throw new Error(messages[result.status] ?? result.question ?? 'Fiyat ve stok doğrulanamadı. Tekrar dene.');
  } catch (error) {
    const message = error instanceof TypeError ? 'Sunucuya bağlanılamadı. Tekrar dene.' : error.message;
    note(message + (current ? ' Önceki sonuç gösteriliyor.' : ''), true);
    if (!current) $('#cards').replaceChildren();
  } finally { busy = false; controls(); }
}
$('#toggle').onclick = event => {
  const button = event.currentTarget;
  button.setAttribute('aria-expanded', String(button.getAttribute('aria-expanded') !== 'true'));
};
form.onsubmit = event => {
  event.preventDefault();
  execute({ intent: 'build', ...Object.fromEntries(new FormData(form)) });
};
form.oninput = () => {
  dirty = true;
  controls();
  note('Seçimler değişti. Güncel sonuç için kombini yeniden oluştur.', true);
};
fields.code.onchange = sizes;
async function init() {
  const response = await fetch('/catalog');
  const info = await response.json();
  dresses = info.dresses;
  hasVision = info.vectors > 0;
  $('#catalog').textContent = `Yerel katalog · ${info.count.toLocaleString('tr-TR')} ürün`;
  $('#vision').textContent = hasVision ? `FashionCLIP · ${info.vectors.toLocaleString('tr-TR')} görsel · Değişimde aynı türü karşılaştırır.` : 'Görsel indeks yok · Kurallı sıralama';
  fields.code.replaceChildren(...dresses.map(d => new Option(`${d.code} · ${d.name}`, d.code)));
  if (dresses.some(d => d.code === 'MP10500')) fields.code.value = 'MP10500';
  sizes();
  controls();
  form.requestSubmit();
}
init().catch(() => {
  $('#cards').replaceChildren();
  $('#catalog').textContent = 'Katalog çevrimdışı';
  note('Katalog yüklenemedi. Sunucuyu kontrol edip sayfayı yenile.', true);
});
