// Insider Web SDK (v2, InsiderQueue) veri katmanı. Sözleşme ve kurulum: insider/README.md
// Sıra: currency, user, cart, sayfa, init. Sayfa her rota değişiminde yeniden gönderilir (SPA).
export const CURRENCY = "TRY";
export const shippingFor = (total) => (total === 0 || total >= 1000 ? 0 : 59.99);
const round = (n) => Math.round(n * 100) / 100;

export const toProduct = (p, { origin, cats }) => ({
  id: p.code,
  name: p.name,
  taxonomy: [cats[p.category], p.type],
  unit_price: p.oldPrice ?? p.price,
  unit_sale_price: p.price,
  url: `${origin}/#/urun/${p.code}`,
  product_image_url: origin + p.image,
  stock: p.sizes.some((s) => !p.soldOut.includes(s)) ? 1 : 0,
  color: p.color,
  groupcode: p.code,
});
export const toItem = (p, size, quantity, ctx) => ({ ...toProduct(p, ctx), size, quantity });

// lines: [{ p, size, qty }]. Kargo sınırı kupon indiriminden önceki tutara bakar.
export function toCart(lines, ctx, discount = 0) {
  const sub = round(lines.reduce((n, l) => n + l.p.price * l.qty, 0));
  const shipping = shippingFor(sub);
  return { total: round(sub - discount + shipping), shipping_cost: shipping, items: lines.map((l) => toItem(l.p, l.size, l.qty, ctx)) };
}

export function toUser(user) {
  const value = { language: "tr_TR", gdpr_optin: true };
  if (!user?.email) return value;
  return { ...value, ...(user.uuid && { uuid: user.uuid }), email: user.email, name: user.name, surname: user.surname, ...(user.phone && { phone_number: user.phone }),
    email_optin: !!user.emailOptin, sms_optin: !!user.smsOptin };
}

/** Bir sayfa görüntülemesinin tüm girdileri. Sepet ve onay sayfası kendi sayfa tipini zaten yazar. */
export function pageEntries({ page, user, cart }) {
  const entries = [{ type: "currency", value: CURRENCY }, { type: "user", value: toUser(user) }];
  if (page.type !== "purchase") entries.push({ type: "cart", value: cart });
  if (page.type !== "cart") entries.push(page);
  return [...entries, { type: "init" }];
}

export const push = (...entries) => {
  window.InsiderQueue = window.InsiderQueue || [];
  entries.forEach((e) => window.InsiderQueue.push(e));
};

// ---------- Insider Tag ----------
const { VITE_INSIDER_PARTNER: partner, VITE_INSIDER_ID: id } = import.meta.env ?? {};
export const hasTag = !!(partner && id);
const CONSENT = "shop-consent";

function loadTag() {
  const s = document.createElement("script");
  s.async = true;
  s.src = `https://${partner}.api.useinsider.com/ins.js?id=${id}`;
  document.head.append(s);
}

/** Etiket yalnızca hesap bilgisi tanımlıysa ve ziyaretçi onay verdiyse yüklenir. */
export function startInsider() {
  if (!hasTag) return;
  const choice = localStorage.getItem(CONSENT);
  if (choice === "yes") return loadTag();
  if (choice === "no") return;
  const bar = document.createElement("div");
  bar.id = "consent";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Çerez tercihi");
  bar.innerHTML = `<p>Size uygun ürünler gösterebilmek için Insider çerezlerini kullanmak istiyoruz.</p>
    <button class="btn line" data-v="no">Reddet</button><button class="btn" data-v="yes">Kabul et</button>`;
  bar.addEventListener("click", (e) => {
    const v = e.target.dataset.v;
    if (!v) return;
    localStorage.setItem(CONSENT, v);
    bar.remove();
    if (v === "yes") loadTag();
  });
  document.body.append(bar);
}
