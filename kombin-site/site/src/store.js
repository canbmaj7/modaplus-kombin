// Mağaza: sayfalar (#/ adresleriyle), filtreler, favoriler ve sepet.
import { CURRENCY, pageEntries, push, toCart, toItem, toProduct } from "./insider.js";
import { searchProducts } from "./arama.js";
import { INFO, STEPS, careFor, orderStep, sizeTable } from "./bilgi.js";
import { shopApi } from "./api.js";
import { fromApi, switchUser } from "./oturum.js";
import { kuponHesapla, normalizeCode } from "./kupon.js";
import { benzerler, gecmiseEkle, gecmiseGore } from "./oneri.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const money = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " TL";

const CATS = { kadin: "Kadın", erkek: "Erkek", cocuk: "Çocuk", aksesuar: "Ayakkabı & Aksesuar", indirim: "İndirim" };
const SWATCH = {
  "Altın": "#c9a45c", "Antrasit": "#3d4248", "Bej": "#ddcdb0", "Beyaz": "#fff", "Bordo": "#6d1f31", "Fuşya": "#c2185b",
  "Gri": "#9a9da1", "Gümüş": "#c4c8cc", "Haki": "#6b6b47", "Kahverengi": "#5b3a29", "Kiremit": "#b5452c", "Krem": "#f3ead2", "Kırmızı": "#c62828",
  "Lacivert": "#1f2d4d", "Lila": "#b9a3d6", "Mavi": "#4a7fb5", "Mercan": "#ee6c5b", "Mint": "#a8d5c5", "Mor": "#6a3d7c", "Pembe": "#f09ab5",
  "Petrol": "#1d5c70", "Sarı": "#f3c52f", "Siyah": "#111", "Taba": "#a9552b", "Turkuaz": "#3fb8bd", "Turuncu": "#e8622c", "Vizon": "#a39382",
  "Yeşil": "#2f8a63", "Ten Rengi": "#e3bc9a", "Kırık Beyaz": "#f6f3ea", "Gri Melanj": "#b3b6ba", "Deniz Yeşili": "#5fb39b", "Fıstık Yeşili": "#a4c639", "Neon Yeşil": "#7bea3b", "Gül Kurusu": "#c98a8f", "Leylak": "#b58bb0", "Hardal": "#d1a02b", "Çelik": "#8d959c", "Metalik": "#a8adb2", "Bronz": "#8c6a3f", "Bakır": "#b56a43", "Çok Renkli": "conic-gradient(#f3b9b3,#1f2d4d,#f3ead2,#f3b9b3)", "Şeftali": "#f7a48b",
};
const read = (k) => { try { return JSON.parse(localStorage.getItem(k)) ?? []; } catch { return []; } };
const write = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let products = [], byCode = new Map(), favs = read("shop-favs"), cart = read("shop-cart"), orders = read("shop-orders"), toastTimer;
let gecmis = read("modi-gecmis"); // gezilen ürünler ve türler, yalnızca bu tarayıcıda
const sinyal = () => ({ gecmis, favs, cart });
function gezildi(kayit) { gecmis = gecmiseEkle(gecmis, kayit); write("modi-gecmis", gecmis); }

const parseHash = () => {
  // Smart Recommender ürün adreslerinin sonuna "#ins_sr=..." ekler; rotaya karışmasın.
  const [path, query = ""] = location.hash.replace(/^#\/?/, "").split("#")[0].split("?");
  return { parts: path.split("/").filter(Boolean).map(decodeURIComponent), params: new URLSearchParams(query) };
};
const inCat = (p, cat) => (cat === "indirim" ? !!p.oldPrice : p.category === cat);
const typesOf = (cat) => [...new Set(products.filter((p) => inCat(p, cat)).map((p) => p.type))];

// ---------- Insider veri katmanı ----------
const ctx = { origin: location.origin, cats: CATS };
const cartLines = () => cart.map((l) => ({ ...l, p: byCode.get(l.code) })).filter((l) => l.p);
const user = () => { const u = read("shop-user"); return u.email ? u : null; };
const trackPage = (page) => push(...pageEntries({ page, user: user(), cart: currentCart() }));
const trackCart = (type, { code, size }, qty) =>
  push({ type: "currency", value: CURRENCY }, { type, value: toItem(byCode.get(code), size, qty, ctx) });

function toast(html) {
  $("toast").innerHTML = html;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3500);
}

function updateCounts() {
  $("fav-count").textContent = favs.length;
  $("cart-count").textContent = cart.reduce((n, l) => n + l.qty, 0);
}

const price = (p) => p.oldPrice
  ? `<span class="price"><s>${money(p.oldPrice)}</s><b class="sale">${money(p.price)}</b><em>%${Math.round((1 - p.price / p.oldPrice) * 100)} indirim</em></span>`
  : `<span class="price"><b>${money(p.price)}</b></span>`;

const heart = (p) => `<button class="fav" data-fav="${p.code}" aria-pressed="${favs.includes(p.code)}" aria-label="${esc(p.name)} favorilere ekle"><svg viewBox="0 0 24 24"><path d="M12 20S3.5 15 3.5 9.2A4.6 4.6 0 0 1 12 6.8a4.6 4.6 0 0 1 8.5 2.4C20.5 15 12 20 12 20z"/></svg></button>`;

const sizeButtons = (p, attr) => p.sizes.map((s) =>
  `<button ${attr}="${esc(s)}" data-code="${p.code}" ${p.soldOut.includes(s) ? "disabled title='Tükendi'" : ""}>${esc(s)}</button>`).join("");

const card = (p, neden) => `
  <article class="card">
    <div class="photo">
      <a href="#/urun/${p.code}" tabindex="-1" aria-hidden="true"><img src="${p.image}" alt="" loading="lazy"></a>
      ${heart(p)}
      <div class="quick"><span>Sepete hızlı ekle</span><div>${sizeButtons(p, "data-quick")}</div></div>
    </div>
    <a class="card-info" href="#/urun/${p.code}">
      <span class="name">${esc(p.name)}</span>
      ${price(p)}
      ${typeof neden === "string" ? `<span class="neden">${esc(neden)}</span>` : ""}
      <span class="color"><i style="background:${SWATCH[p.color]}"></i>${esc(p.color)}</span>
    </a>
  </article>`;

const row = (title, list, href) => `
  <section class="shelf">
    <div class="shelf-head"><h2>${title}</h2>${href ? `<a href="${href}">Tümünü gör</a>` : ""}</div>
    <div class="grid">${list.map(card).join("")}</div>
  </section>`;
// Modi'nin rafı: her ürünün altında neden önerildiği yazar.
const modiRaf = (title, alt, list, { href, temizle } = {}) => !list.length ? "" : `
  <section class="modi-raf" aria-label="${title}">
    <div class="modi-yan">
      <div><h2>${title}</h2><p>${alt}</p></div>
      <div class="modi-dugme"><button data-kaydir="-1" aria-label="Önceki öneriler" disabled><svg viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg></button><button data-kaydir="1" aria-label="Sonraki öneriler"><svg viewBox="0 0 24 24"><path d="M9 5l7 7-7 7"/></svg></button>
        ${href ? `<a href="${href}">Tümünü gör</a>` : ""}${temizle ? '<button id="gecmis-temizle">Geçmişimi temizle</button>' : ""}</div>
      <img class="modi-bas" src="/maskot/kivrim.webp" alt="">
    </div>
    <div class="modi-serit">${list.map(({ p, neden }) => card(p, neden)).join("")}</div>
  </section>`;
// Şerit sona gelince ok söner; ürünlerin hepsi sığıyorsa oklar hiç görünmez.
function oklar() {
  document.querySelectorAll(".modi-raf").forEach((r) => {
    const s = r.querySelector(".modi-serit"), [geri, ileri] = r.querySelectorAll("[data-kaydir]"), son = s.scrollWidth - s.clientWidth;
    geri.hidden = ileri.hidden = son < 4;
    geri.disabled = s.scrollLeft < 4;
    ileri.disabled = s.scrollLeft > son - 4;
  });
}
function modiAnaSayfa() {
  const list = gecmiseGore(products, byCode, sinyal());
  if (list.length) return modiRaf("Modi'nin önerileri", "Gezdiğin ürünlere bakıp senin için seçtim.", list, { temizle: gecmis.length > 0 });
  return modiRaf("Modi'nin önerileri", "Birkaç ürüne bak, buradakileri sana göre değiştireyim.",
    ["MP900026", "MP900003", "MP900054", "MP900101"].map((c) => byCode.get(c)).filter(Boolean).map((p) => ({ p, neden: "Yanına kombin kurması kolay" })));
}
const pick = (test, n = 4) => { const out = []; for (const p of products) if (test(p) && !out.some((x) => x.type === p.type) && out.push(p) === n) break; return out; };

// ---------- Sayfalar ----------
function home() {
  const panel = (href, cls, code, label, sub) => `
    <a class="panel-link ${cls}" href="${href}"><img src="/urunler/${code}.webp" alt=""><span><b>${label}</b>${sub}</span></a>`;
  return `
    <section class="hero">
      <picture><source media="(max-width: 820px)" srcset="/vitrin/arka-mobil.webp"><img class="hero-arka" src="/vitrin/arka.webp" alt="" fetchpriority="high"></picture>
      <a class="kemer sol" href="#/kadin"><i><img src="/urunler/900026.webp" alt=""></i><b>Kadın</b></a>
      <a class="kemer sag" href="#/erkek"><i><img src="/urunler/900101.webp" alt=""></i><b>Erkek</b></a>
      <div class="hero-soz"><h1>Bir parça seç, kombinini Modi kursun</h1><button class="btn" id="modi-ac">Modi ile kombin kur</button></div>
    </section>
    ${modiAnaSayfa()}
    ${row("Yeni sezon kadın", pick((p) => p.category === "kadin"), "#/kadin")}
    <section class="trio">
      ${panel("#/kadin?tip=Elbise", "p-mint", 900056, "Elbise", "")}
      ${panel("#/erkek?tip=Jean", "p-sky", products.find((p) => p.category === "erkek" && p.type === "Jean").code.slice(2), "Jean", "")}
      ${panel("#/aksesuar?tip=Çanta", "p-clay", products.find((p) => p.type === "Çanta").code.slice(2), "Çanta", "")}
    </section>
    ${row("Yeni sezon erkek", pick((p) => p.category === "erkek"), "#/erkek")}
    <a class="band" href="#/indirim"><b>Seçili ürünlerde indirim</b><span>İndirimdeki ${products.filter((p) => p.oldPrice).length} ürünü gör</span></a>
    ${row("Çocuk", pick((p) => p.category === "cocuk"), "#/cocuk")}
    ${row("Ayakkabı & Aksesuar", pick((p) => p.category === "aksesuar"), "#/aksesuar")}`;
}

const GENDER = { kadin: "Kadın", erkek: "Erkek", cocuk: "Çocuk", unisex: "Unisex" };
const PAGE = 24;
let visible = PAGE;

function listing(title, base, params, crumb, note = "") {
  const get = (k) => params.getAll(k);
  const filters = { tip: (p) => [p.type], beden: (p) => p.sizes.filter((s) => !p.soldOut.includes(s)), renk: (p) => [p.color], cinsiyet: (p) => [p.gender] };
  const BANDS = { "0-500": "500 TL'ye kadar", "500-800": "500 – 800 TL", "800-1200": "800 – 1.200 TL", "1200-99999": "1.200 TL ve üzeri" };
  const inBand = (p, b) => { const [a, z] = b.split("-").map(Number); return p.price >= a && p.price < z; };
  let list = base.filter((p) => Object.entries(filters).every(([k, f]) => !get(k).length || f(p).some((v) => get(k).includes(v)))
    && (!get("fiyat").length || get("fiyat").some((b) => inBand(p, b))));
  const sort = params.get("sirala") ?? "";
  if (sort === "artan") list = [...list].sort((a, b) => a.price - b.price);
  if (sort === "azalan") list = [...list].sort((a, b) => b.price - a.price);
  if (sort === "indirim") list = [...list].sort((a, b) => (b.oldPrice ? 1 - b.price / b.oldPrice : 0) - (a.oldPrice ? 1 - a.price / a.oldPrice : 0));

  const group = (label, key, values, text = (v) => v) => values.length < 2 ? "" : `
    <details ${(key === "tip" && innerWidth > 820) || get(key).length ? "open" : ""}><summary>${label}</summary><div class="opts ${key}">
      ${values.map((v) => `<label><input type="checkbox" name="${key}" value="${esc(v)}" ${get(key).includes(v) ? "checked" : ""}>${key === "renk" ? `<i style="background:${SWATCH[v]}"></i>` : ""}<span>${esc(text(v))}</span></label>`).join("")}
    </div></details>`;
  const uniq = (f) => [...new Set(base.flatMap(f))];
  const any = ["tip", "cinsiyet", "beden", "renk", "fiyat"].some((k) => get(k).length);
  return `
    <div class="crumbs"><a href="#/">Ana sayfa</a> / ${crumb ?? esc(title)}</div>
    <div class="list-head">
      <h1>${esc(title)} <small>${list.length} ürün</small></h1>
      <label>Sırala <select id="sort">
        ${[["", "Önerilen"], ["artan", "Fiyat: düşükten yükseğe"], ["azalan", "Fiyat: yüksekten düşüğe"], ["indirim", "İndirim oranı"]]
          .map(([v, t]) => `<option value="${v}" ${v === sort ? "selected" : ""}>${t}</option>`).join("")}
      </select></label>
    </div>
    ${note ? `<p class="list-note">${note}</p>` : ""}
    <div class="list">
      <form class="filters" id="filters">
        ${group("Ürün tipi", "tip", uniq((p) => [p.type]))}
        ${group("Cinsiyet", "cinsiyet", uniq((p) => [p.gender]), (v) => GENDER[v])}
        ${group("Beden", "beden", uniq((p) => p.sizes))}
        ${group("Renk", "renk", uniq((p) => [p.color]).sort((a, b) => a.localeCompare(b, "tr")))}
        ${group("Fiyat", "fiyat", Object.keys(BANDS).filter((b) => base.some((p) => inBand(p, b))), (b) => BANDS[b])}
        ${any ? `<button type="button" id="clear-filters">Filtreleri temizle</button>` : ""}
      </form>
      ${list.length ? `<div><div class="grid">${list.slice(0, visible).map(card).join("")}</div>
        ${list.length > visible ? `<div class="more"><p>${list.length} üründen ${visible} tanesi gösteriliyor</p><button class="btn line" id="more">Daha fazla göster</button></div>` : ""}</div>`
        : `<div class="empty"><h2>Bu seçimle eşleşen ürün yok</h2><p>Filtreleri azaltmayı ya da farklı bir kelime aramayı deneyin.</p><a class="btn" href="#/">Ana sayfaya dön</a></div>`}
    </div>`;
}

const sizeDetails = (p) => {
  const t = sizeTable(p);
  return t ? `<details><summary>Beden tablosu</summary><table><thead><tr><th>Beden</th><th>${t.olcu}</th></tr></thead>
    <tbody>${t.rows.map(([b, v]) => `<tr><td>${b}</td><td>${v}</td></tr>`).join("")}</tbody></table><p class="note">Genel beden tablosudur, kalıba göre değişebilir.</p></details>` : "";
};

const notifyBox = (p) => p.soldOut.length ? `
  <details class="notify"><summary>Bedeniniz tükendi mi? Gelince haber verelim</summary>
    <form id="notify" data-code="${p.code}">
      <label>Beden<select name="size">${p.soldOut.map((s) => `<option>${esc(s)}</option>`).join("")}</select></label>
      <label>E-posta<input name="email" type="email" required autocomplete="email" value="${esc(user()?.email ?? "")}"></label>
      <button class="btn line">Haber ver</button>
      <p class="note">Demo: isteğiniz 30 gün saklanır, e-posta gönderilmez.</p>
    </form></details>` : "";

function detail(p) {
  const benzer = benzerler(p, products, byCode, sinyal(), { para: (n) => `${n.toLocaleString("tr-TR")} TL` });
  const gezilen = gecmis.some((g) => g.c !== p.code) ? gecmiseGore(products, byCode, { ...sinyal(), gecmis: gecmis.filter((g) => g.c !== p.code) }, { adet: 4, haric: [p.code, ...benzer.map((x) => x.p.code)] }) : [];
  return `
    <div class="crumbs"><a href="#/">Ana sayfa</a> / <a href="#/${p.category}">${CATS[p.category]}</a> / <a href="#/${p.category}?tip=${encodeURIComponent(p.type)}">${esc(p.type)}</a></div>
    <div class="pdp">
      <div class="gallery">
        <figure><img src="${p.image}" alt="${esc(p.name)}, ${esc(p.color)}"></figure>
        <figure class="zoom"><img src="${p.image}" alt="${esc(p.name)} yakın plan"></figure>
      </div>
      <div class="buy">
        <div class="buy-head"><h1>${esc(p.name)}</h1>${heart(p)}</div>
        <p class="code">Ürün kodu: ${p.code}</p>
        ${price(p)}
        <p class="pick">Renk: <b>${esc(p.color)}</b></p>
        <i class="swatch" style="background:${SWATCH[p.color]}"></i>
        <p class="pick">Beden: <b id="size-label">${p.sizes.length === 1 ? esc(p.sizes[0]) : "Seçiniz"}</b></p>
        <div class="sizes" id="sizes">${sizeButtons(p, "data-size")}</div>
        ${notifyBox(p)}
        <button class="btn wide" id="add" data-code="${p.code}">Sepete ekle</button>
        <button class="btn line wide" data-ask="${p.code}">Bu ürünü Modi'ye sor</button>
        <details open><summary>Ürün açıklaması</summary><p>${esc(p.description)}</p></details>
        ${sizeDetails(p)}
        ${p.category === "aksesuar" ? "" : `<details><summary>Bakım</summary><p>${careFor(p)}</p></details>`}
        <details><summary>Teslimat ve iade</summary><p>1.000 TL ve üzeri siparişlerde kargo ücretsizdir. Ürünler teslimden sonra 30 gün içinde iade edilebilir. <a href="#/bilgi/teslimat">Teslimat</a> ve <a href="#/bilgi/iade">iade koşulları</a></p></details>
      </div>
    </div>
    ${modiRaf("Modi'nin önerileri: buna benzeyenler", "Rengi, tarzı ve fiyatı bu ürüne en yakın parçalar.", benzer, { href: `#/${p.category}?tip=${encodeURIComponent(p.type)}` })}
    ${modiRaf("Gezdiklerine göre", "Daha önce baktıklarını da unutmadım.", gezilen)}`;
}

function cartPage() {
  const lines = cart.map((l, i) => ({ ...l, i, p: byCode.get(l.code) })).filter((l) => l.p);
  if (!lines.length) return `<div class="empty page"><h1>Sepetiniz boş</h1><p>Beğendiğiniz ürünleri ekleyin, burada görünsün.</p><a class="btn" href="#/kadin">Alışverişe başla</a></div>`;
  return `
    <div class="list-head"><h1>Sepetim</h1></div>
    <div class="cart">
      <div>${lines.map(({ p, size, qty, i }) => `
        <div class="line-item">
          <a href="#/urun/${p.code}"><img src="${p.image}" alt=""></a>
          <div><a href="#/urun/${p.code}">${esc(p.name)}</a><small>Renk: ${esc(p.color)}, Beden: ${esc(size)}</small>
            <div class="qty"><button data-qty="${i}" data-d="-1" aria-label="Azalt">−</button><span>${qty}</span><button data-qty="${i}" data-d="1" aria-label="Artır">+</button>
            <button class="remove" data-remove="${i}">Kaldır</button></div></div>
          <b>${money(p.price * qty)}</b>
        </div>`).join("")}</div>
      ${cartSummary()}
    </div>`;
}

// ---------- Kupon ve özet ----------
const couponState = () => {
  const { code } = read("shop-coupon");
  if (!code) return { indirim: 0 };
  const sub = cartLines().reduce((n, l) => n + l.p.price * l.qty, 0);
  return kuponHesapla(code, sub, { ilkSiparis: !orders.length });
};
export const couponCode = () => (couponState().indirim ? couponState().kod : "");
const currentCart = () => toCart(cartLines(), ctx, couponState().indirim);

const couponBox = (c, error = c.hata) => c.indirim
  ? `<div class="coupon coupon-applied"><p><span><b>${esc(c.kod)}</b> uygulandı: ${esc(c.aciklama)}</span><button type="button" id="remove-coupon">Kaldır</button></p></div>`
  : `<form class="coupon" id="coupon"><label for="coupon-code">Kupon kodu</label>
      <div><input id="coupon-code" name="code" value="${esc(c.kod ?? "")}" autocomplete="off" autocapitalize="characters" ${error ? 'aria-invalid="true" aria-describedby="coupon-error"' : ""}><button id="apply-coupon">Uygula</button></div>
      ${error ? `<p class="coupon-error" id="coupon-error" role="alert">${esc(error)}</p>` : ""}</form>`;

const couponRow = (o) => o.discount ? `<p class="sale"><span>Kupon (${esc(o.coupon)})</span><span>−${money(o.discount)}</span></p>` : "";

function cartSummary(error) {
  const lines = cartLines(), c = couponState(), o = currentCart();
  const total = lines.reduce((n, l) => n + l.p.price * l.qty, 0);
  const full = lines.reduce((n, l) => n + (l.p.oldPrice ?? l.p.price) * l.qty, 0);
  return `
      <aside class="summary"><h2>Sipariş özeti</h2>
        <p><span>Ara toplam</span><span>${money(full)}</span></p>
        ${full > total ? `<p class="sale"><span>İndirim</span><span>−${money(full - total)}</span></p>` : ""}
        ${couponRow({ discount: c.indirim, coupon: c.kod })}
        <p><span>Kargo</span><span>${o.shipping_cost ? money(o.shipping_cost) : "Ücretsiz"}</span></p>
        <p class="total"><span>Toplam</span><span>${money(o.total)}</span></p>
        ${couponBox(c, error)}
        <a class="btn wide" href="#/odeme">Alışverişi tamamla</a></aside>`;
}

const summary = (o, extra = "") => `
  <aside class="summary"><h2>Sipariş özeti</h2>
    ${o.items.map((i) => `<p><span>${esc(i.name)} (${esc(i.size)}) × ${i.quantity}</span><span>${money(i.unit_sale_price * i.quantity)}</span></p>`).join("")}
    ${couponRow(o)}
    <p><span>Kargo</span><span>${o.shipping_cost ? money(o.shipping_cost) : "Ücretsiz"}</span></p>
    <p class="total"><span>Toplam</span><span>${money(o.total)}</span></p>${extra}</aside>`;
const checkoutSummary = (error) => {
  const c = couponState();
  return summary({ ...currentCart(), coupon: c.kod, discount: c.indirim }, couponBox(c, error));
};

// Yalnızca özeti yeniler; teslimat formuna yazılanlar silinmez.
function setCoupon(code) {
  write("shop-coupon", code ? { code: normalizeCode(code) } : {});
  const checkout = parseHash().parts[0] === "odeme";
  const error = code === "" ? "Kupon kodunu yazın." : undefined;
  document.querySelector("aside.summary").outerHTML = checkout ? checkoutSummary(error) : cartSummary(error);
  $(couponState().indirim ? "remove-coupon" : "coupon-code")?.focus();
  push({ type: "cart", value: currentCart() }, ...(checkout ? [{ type: "other", value: { name: "Checkout" } }] : []));
}

function checkoutPage() {
  const lines = cartLines();
  if (!lines.length) return cartPage();
  const u = user() ?? {};
  const field = (name, label, attrs, value = "") => `<label>${label}<input name="${name}" value="${esc(value)}" required ${attrs}></label>`;
  return `
    <div class="list-head"><h1>Teslimat bilgileri</h1></div>
    <div class="cart">
      <form class="checkout" id="checkout">
        <div class="two">${field("name", "Ad", 'autocomplete="given-name"', u.name)}${field("surname", "Soyad", 'autocomplete="family-name"', u.surname)}</div>
        ${field("email", "E-posta", 'type="email" autocomplete="email"', u.email)}
        ${field("phone", "Cep telefonu", 'type="tel" autocomplete="tel" placeholder="05xx xxx xx xx" pattern="(\\+?90|0)?[ ]?5[0-9]{2}[ ]?[0-9]{3}[ ]?[0-9]{2}[ ]?[0-9]{2}" title="05xx xxx xx xx"', u.phone)}
        ${field("city", "İl", 'autocomplete="address-level1"')}
        <label>Adres<textarea name="address" rows="3" required autocomplete="street-address"></textarea></label>
        <label class="check"><input type="checkbox" name="emailOptin" ${u.emailOptin ? "checked" : ""}>Kampanyalardan e-posta ile haberdar olmak istiyorum.</label>
        <label class="check"><input type="checkbox" name="smsOptin" ${u.smsOptin ? "checked" : ""}>Kampanyalardan SMS ile haberdar olmak istiyorum.</label>
        <p class="note">Deneme siparişi: ödeme alınmaz, ürün gönderilmez. Adınız, e-postanız ve telefonunuzun son 4 hanesi sunucuda 30 gün saklanır; adresiniz kaydedilmez.</p>
        <button class="btn wide">Siparişi onayla</button>
      </form>
      ${checkoutSummary()}
    </div>`;
}

const orderDate = (o) => o.createdAt ? new Date(o.createdAt).toLocaleDateString("tr-TR") : "";
const stepOf = (o) => orderStep(o.createdAt ?? Date.now());
const orderPage = (o, isNew) => `
    <div class="list-head"><h1>${isNew ? "Siparişiniz oluşturuldu" : "Sipariş detayı"}</h1></div>
    <div class="cart">
      <div><p>Sipariş numaranız: <b>${esc(o.order_id)}</b></p>${orderDate(o) ? `<p>Sipariş tarihi: ${orderDate(o)}</p>` : ""}
        <ol class="steps">${STEPS.map((t, i) => `<li class="${i <= stepOf(o) ? "done" : ""}" ${i === stepOf(o) ? 'aria-current="step"' : ""}>${t}</li>`).join("")}</ol>
        <p class="note">Deneme siparişi: ödeme alınmadı, ürün gönderilmeyecek. Durum, geçen süreye göre örnek olarak ilerler.</p>
        <p class="actions"><a class="btn" href="#/">Alışverişe devam et</a><a class="btn line" href="#/hesabim">Siparişlerim</a></p></div>
      ${summary(o)}
    </div>`;

const myOrders = () => { const u = user(); return u ? orders.filter((o) => !o.email || o.email === u.email) : []; };

let demoUsers = [];
function setUser(next) {
  const s = switchUser(next);
  ({ cart, favs, orders } = s);
  for (const [k, v] of Object.entries({ "shop-user": s.user, "shop-cart": cart, "shop-favs": favs, "shop-coupon": s.coupon, "shop-orders": orders })) write(k, v);
  gecmis = [];
  write("modi-gecmis", gecmis); // başka hesabın gezdikleri karışmasın
  updateCounts();
  render();
}

function accountPage() {
  const u = user();
  if (!u) return `
    <div class="list-head"><h1>Giriş yap</h1></div>
    <section class="demo-users"><h2>Demo kullanıcı seç</h2><div>${demoUsers.map((d) => `<button class="btn line" data-user="${esc(d.uuid)}">${esc(d.name)} ${esc(d.surname)}</button>`).join("") || "Kullanıcılar yükleniyor…"}</div></section>
    <h2>Ya da kendi bilgilerinle devam et</h2>
    <form class="checkout narrow" id="login">
      <div class="two"><label>Ad<input name="name" required autocomplete="given-name"></label><label>Soyad<input name="surname" required autocomplete="family-name"></label></div>
      <label>E-posta<input name="email" type="email" required autocomplete="email"></label>
      <p class="note">Demo hesabı: şifre istenmez, bilgileriniz yalnızca bu tarayıcıda saklanır.</p>
      <button class="btn wide">Devam et</button>
    </form>`;
  const list = myOrders();
  return `
    <div class="list-head"><h1>Merhaba, ${esc(u.name)}</h1><button class="link" id="logout">Çıkış yap</button></div>
    <div class="account-page"><h2>Siparişlerim</h2>
      ${list.length ? `<ul class="orders">${list.map((o) => `<li><a href="#/siparis/${esc(o.order_id)}"><b>${esc(o.order_id)}</b><span>${orderDate(o)}</span><span>${o.items.reduce((n, i) => n + i.quantity, 0)} ürün</span><span>${STEPS[stepOf(o)]}</span><b>${money(o.total)}</b></a></li>`).join("")}</ul>`
        : `<p>Henüz siparişiniz yok. <a href="#/kadin">Alışverişe başlayın</a></p>`}
      <h2>Bilgilerim</h2><p>${esc(u.name)} ${esc(u.surname)}<br>${esc(u.email)}${u.phone ? `<br>${esc(u.phone)}` : ""}</p>
      <button class="link" id="wipe">Verilerimi sil</button></div>`;
}

const infoPage = (key) => `
    <div class="crumbs"><a href="#/">Ana sayfa</a> / Yardım</div>
    <div class="info"><nav aria-label="Yardım">${Object.entries(INFO).map(([k, [t]]) => `<a href="#/bilgi/${k}" ${k === key ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav>
      <article><h1>${INFO[key][0]}</h1>${INFO[key][1].map(([t, body]) => `<h2>${t}</h2><p>${body}</p>`).join("")}</article></div>`;

// Sunucudan gelen siparişi ekranda ve Insider'da kullanılan biçime çevirir.
const fromServer = (o, email) => ({ order_id: o.id, createdAt: o.createdAt, email, coupon: o.coupon, discount: o.discount, shipping_cost: o.shipping, total: o.total, tracked: false,
  items: o.lines.filter((l) => byCode.has(l.code)).map((l) => ({ ...toItem(byCode.get(l.code), l.size, l.qty, ctx), unit_sale_price: l.price })) });

const formError = (form, message) => {
  form.querySelector(".form-error")?.remove();
  form.querySelector("button:last-of-type").insertAdjacentHTML("beforebegin", `<p class="form-error" role="alert">${esc(message)}</p>`);
};

async function placeOrder(form) {
  const f = Object.fromEntries(new FormData(form));
  const phone = "+90" + f.phone.replace(/\D/g, "").slice(-10), email = f.email.trim().toLowerCase();
  const button = form.querySelector("button:last-of-type");
  button.disabled = true;
  try {
    const c = couponState();
    // Adres sunucuya gönderilmez: demo siparişi kargolanmaz.
    const res = await shopApi("orders", { name: f.name, email, phone, coupon: c.indirim ? c.kod : null, lines: cartLines().map(({ code, size, qty }) => ({ code, size, qty })) });
    const order = fromServer(await res.json(), email);
    write("shop-user", { uuid: user()?.uuid, name: f.name.trim(), surname: f.surname.trim(), email, phone, emailOptin: !!f.emailOptin, smsOptin: !!f.smsOptin });
    orders = [order, ...orders].slice(0, 20);
    write("shop-orders", orders);
    cart = [];
    write("shop-cart", cart);
    write("shop-coupon", {});
    updateCounts();
    location.hash = `#/siparis/${order.order_id}`;
  } catch (err) {
    formError(form, err.message);
    button.disabled = false;
  }
}

const trackOrderPage = () => `
    <div class="list-head"><h1>Sipariş takibi</h1></div>
    <form class="checkout narrow" id="track">
      <label>Sipariş numarası<input name="orderId" required placeholder="MP-12345678" autocomplete="off"></label>
      <label>Telefonun son 4 hanesi<input name="phone4" required inputmode="numeric" pattern="[0-9]{4}" maxlength="4" title="4 rakam" autocomplete="off"></label>
      <button class="btn wide">Siparişi göster</button>
    </form>`;

async function trackOrder(form, data) {
  try {
    const o = fromServer(await (await shopApi("orders/lookup", { id: data.orderId, phone4: data.phone4 })).json());
    $("view").innerHTML = orderPage(o);
    scrollTo(0, 0);
  } catch (err) { formError(form, err.message); }
}

function render(scroll = true) {
  if (scroll) visible = PAGE;
  const { parts, params } = parseHash();
  const [page, arg] = parts;
  let title = "Online Alışveriş", html, tracked = { type: "other", value: { name: "Not Found" } };
  if (!page) { html = home(); tracked = { type: "home" }; }
  else if (page === "urun" && byCode.has(arg)) { title = byCode.get(arg).name; html = detail(byCode.get(arg)); tracked = { type: "product", value: toProduct(byCode.get(arg), ctx) }; }
  else if (page === "sepet") { title = "Sepetim"; html = cartPage(); tracked = { type: "cart" }; }
  else if (page === "odeme") { title = "Teslimat bilgileri"; html = checkoutPage(); tracked = { type: "other", value: { name: "Checkout" } }; }
  else if (page === "siparis" && orders.some((o) => o.order_id === arg)) {
    const o = orders.find((x) => x.order_id === arg);
    title = o.tracked ? "Sipariş detayı" : "Siparişiniz oluşturuldu";
    html = orderPage(o, !o.tracked);
    // Satış bir kez gönderilir; sayfa yenilenirse tekrar sayılmasın.
    tracked = o.tracked ? { type: "other", value: { name: "Order Detail" } }
      : { type: "purchase", value: { order_id: o.order_id, total: o.total, shipping_cost: o.shipping_cost, items: o.items } };
    if (!o.tracked) { o.tracked = true; write("shop-orders", orders); }
  }
  else if (page === "hesabim") { title = "Hesabım"; html = accountPage(); tracked = { type: "other", value: { name: "Account" } }; }
  else if (page === "siparis-takip") { title = "Sipariş takibi"; html = trackOrderPage(); tracked = { type: "other", value: { name: "Order Tracking" } }; }
  else if (page === "bilgi" && Object.hasOwn(INFO, arg ?? "")) { title = INFO[arg][0]; html = infoPage(arg); tracked = { type: "other", value: { name: "Info" } }; }
  else if (page === "favoriler") {
    title = "Favorilerim";
    tracked = { type: "other", value: { name: "Wishlist" } };
    html = favs.length ? listing(title, favs.map((c) => byCode.get(c)).filter(Boolean), params)
      : `<div class="empty page"><h1>Favori ürününüz yok</h1><p>Ürünlerdeki kalp simgesine dokunarak buraya ekleyin.</p><a class="btn" href="#/kadin">Ürünlere göz at</a></div>`;
  } else if (page === "ara") {
    const { list, approximate } = searchProducts(products, arg ?? "");
    title = `"${arg ?? ""}" araması`;
    tracked = { type: "other", value: { name: "Search", custom: { search_query: arg ?? "" } } };
    html = listing(title, list, params, "Arama", approximate ? `"${esc(arg)}" için birebir sonuç yok, benzer ürünleri gösteriyoruz.` : "");
  } else if (CATS[page]) {
    const tips = params.getAll("tip");
    title = tips.length === 1 ? `${CATS[page]} ${tips[0]}` : CATS[page];
    const shown = products.filter((p) => inCat(p, page) && (!tips.length || tips.includes(p.type)));
    tracked = { type: "category", value: { breadcrumb: tips.length === 1 ? [CATS[page], tips[0]] : [CATS[page]],
      products: shown.slice(0, 50).map((p) => toProduct(p, ctx)) } };
    html = listing(title, products.filter((p) => inCat(p, page)), params, tips.length === 1 ? `<a href="#/${page}">${esc(CATS[page])}</a> / ${esc(tips[0])}` : null);
  } else html = `<div class="empty page"><h1>Sayfa bulunamadı</h1><p>Aradığınız sayfa taşınmış ya da kaldırılmış olabilir.</p><a class="btn" href="#/">Ana sayfaya dön</a></div>`;

  const open = [...document.querySelectorAll("#filters details[open] summary")].map((s) => s.textContent);
  $("view").innerHTML = html;
  oklar();
  if (!scroll) document.querySelectorAll("#filters details").forEach((d) => { if (open.includes(d.firstElementChild.textContent)) d.open = true; });
  document.body.dataset.page = page ?? "home";
  document.title = `${title} | modaplus`;
  document.querySelectorAll("#menu > div > a").forEach((a) => a.classList.toggle("active", a.hash === `#/${page}`));
  if (scroll) {
    scrollTo(0, 0);
    $("q").value = page === "ara" ? arg ?? "" : "";
    $("toast").classList.remove("show");
    trackPage(tracked);
    const tipler = params.getAll("tip");
    if (page === "urun" && byCode.has(arg)) gezildi({ c: arg });
    else if (CATS[page] && tipler.length === 1) gezildi({ k: page, tip: tipler[0] });
  }
}

// ---------- Etkileşim ----------
function addToCart(code, size) {
  const line = cart.find((l) => l.code === code && l.size === size);
  line ? line.qty++ : cart.push({ code, size, qty: 1 });
  write("shop-cart", cart);
  trackCart("add_to_cart", { code, size }, 1);
  updateCounts();
  toast(`${esc(byCode.get(code).name)} (${esc(size)}) sepete eklendi. <a href="#/sepet">Sepete git</a>`);
}

function setParams(mutate) {
  const { params } = parseHash();
  mutate(params);
  const q = params.toString();
  visible = PAGE;
  history.replaceState(null, "", location.hash.split("?")[0] + (q ? `?${q}` : ""));
  render(false);
}

export function startStore(list) {
  products = list;
  byCode = new Map(list.map((p) => [p.code, p]));
  favs = favs.filter((c) => byCode.has(c));
  cart = cart.filter((l) => byCode.has(l.code));

  $("menu").innerHTML = Object.entries(CATS).map(([k, label]) => `
    <div><a href="#/${k}" class="${k}">${label}</a>
      <div class="mega"><ul>${typesOf(k).map((t) => `<li><a href="#/${k}?tip=${encodeURIComponent(t)}">${t}</a></li>`).join("")}<li><a href="#/${k}"><b>Tümünü gör</b></a></li></ul>
      ${products.filter((p) => inCat(p, k)).slice(0, 3).map((p) => `<a class="mega-img" href="#/urun/${p.code}"><img src="${p.image}" alt="" loading="lazy">${p.name}</a>`).join("")}</div></div>`).join("");
  $("footer-cols").innerHTML = ["kadin", "erkek", "cocuk", "aksesuar"].map((k) =>
    `<div><b>${CATS[k]}</b>${typesOf(k).slice(0, 6).map((t) => `<a href="#/${k}?tip=${encodeURIComponent(t)}">${t}</a>`).join("")}</div>`).join("")
    + `<div><b>Yardım</b>${Object.entries(INFO).map(([k, [t]]) => `<a href="#/bilgi/${k}">${t}</a>`).join("")}<a href="#/siparis-takip">Sipariş takibi</a><a href="#/hesabim">Siparişlerim</a></div>`;

  document.addEventListener("scroll", (e) => { if (e.target.classList?.contains("modi-serit")) oklar(); }, { capture: true, passive: true });
  addEventListener("resize", oklar);
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (e.target.closest("#menu a")) document.activeElement?.blur();
    if (!b) return;
    const d = b.dataset;
    if (b.id === "modi-ac") $("chat-fab").click();
    else if (d.kaydir) { const s = b.closest(".modi-raf").querySelector(".modi-serit"); s.scrollBy({ left: d.kaydir * s.clientWidth * 0.8, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); }
    else if (b.id === "gecmis-temizle") { gecmis = []; write("modi-gecmis", gecmis); render(false); toast("Gezinme geçmişin silindi."); }
    else if (d.fav) {
      favs = favs.includes(d.fav) ? favs.filter((c) => c !== d.fav) : [...favs, d.fav];
      write("shop-favs", favs);
      updateCounts();
      document.querySelectorAll(`[data-fav="${d.fav}"]`).forEach((x) => x.setAttribute("aria-pressed", favs.includes(d.fav)));
      if (parseHash().parts[0] === "favoriler") render(false);
    } else if (d.quick) addToCart(d.code, d.quick);
    else if (d.size) {
      document.querySelectorAll("#sizes button").forEach((x) => x.classList.toggle("on", x === b));
      $("size-label").textContent = d.size;
      $("sizes").classList.remove("need");
    } else if (b.id === "add") {
      const p = byCode.get(d.code);
      const size = p.sizes.length === 1 ? p.sizes[0] : document.querySelector("#sizes .on")?.dataset.size;
      if (size) addToCart(p.code, size);
      else { $("sizes").classList.add("need"); $("size-label").textContent = "Lütfen beden seçin"; }
    } else if (d.ask) {
      const p = byCode.get(d.ask);
      dispatchEvent(new CustomEvent("ask-assistant", { detail: `${p.name} (${p.code}, ${p.color}, ${money(p.price)}) hakkında bilgi verir misin?` }));
    } else if (d.qty) {
      const l = cart[d.qty];
      l.qty += Number(d.d);
      if (l.qty < 1) cart.splice(d.qty, 1);
      trackCart(Number(d.d) > 0 ? "add_to_cart" : "remove_from_cart", l, 1);
      write("shop-cart", cart); updateCounts(); render(false);
      push({ type: "cart", value: currentCart() }); // kargo ve kupon dahil kesin tutar
    } else if (d.remove) { const [l] = cart.splice(d.remove, 1); trackCart("remove_from_cart", l, l.qty); write("shop-cart", cart); updateCounts(); render(false); push({ type: "cart", value: currentCart() }); }
    else if (b.id === "remove-coupon") setCoupon(null);
    else if (b.id === "more") {
      const first = visible;
      visible += PAGE;
      render(false);
      document.querySelectorAll(".grid .card-info")[first]?.focus({ preventScroll: true });
    } else if (d.user) setUser(demoUsers.find((u) => u.uuid === d.user));
    else if (b.id === "logout") setUser(null);
    else if (b.id === "wipe") {
      ["shop-user", "shop-orders", "shop-coupon", "shop-cart", "shop-favs", "shop-consent"].forEach((k) => localStorage.removeItem(k));
      favs = []; cart = []; orders = [];
      updateCounts(); render(); toast("Bu tarayıcıdaki bilgileriniz silindi.");
    }
    else if (b.id === "clear-filters") setParams((q) => ["tip", "cinsiyet", "beden", "renk", "fiyat"].forEach((k) => q.delete(k)));
  });
  document.addEventListener("change", (e) => {
    if (e.target.id === "sort") setParams((q) => (e.target.value ? q.set("sirala", e.target.value) : q.delete("sirala")));
    if (e.target.closest("#filters")) {
      const { name, value, checked } = e.target;
      setParams((q) => {
        const rest = q.getAll(name).filter((v) => v !== value);
        q.delete(name);
        (checked ? [...rest, value] : rest).forEach((v) => q.append(name, v));
      });
    }
  });
  $("search").addEventListener("submit", (e) => {
    e.preventDefault();
    const q = $("q").value.trim();
    if (q) location.hash = `#/ara/${encodeURIComponent(q)}`;
  });
  document.addEventListener("submit", (e) => {
    if (!["checkout", "coupon", "login", "notify", "track"].includes(e.target.id)) return;
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.target));
    if (e.target.id === "login") {
      write("shop-user", { name: data.name.trim(), surname: data.surname.trim(), email: data.email.trim() });
      return render();
    }
    if (e.target.id === "notify") {
      const form = e.target;
      shopApi("alerts", { code: form.dataset.code, size: data.size, email: data.email })
        .then(() => { form.innerHTML = `<p role="status">${esc(data.size)} bedeni için isteğiniz kaydedildi. Demo olduğu için e-posta gönderilmez.</p>`; })
        .catch((err) => formError(form, err.message));
      return;
    }
    if (e.target.id === "track") trackOrder(e.target, data);
    else if (e.target.id === "coupon") setCoupon(e.target.elements.code.value.trim());
    else placeOrder(e.target);
  });
  // Asistanın önerdiği ve müşterinin bastığı işlemler (asistan.js içinde doğrulanır).
  addEventListener("shop-action", ({ detail: a }) => {
    if (a.type === "sepet") { addToCart(a.code, a.size); if (["sepet", "odeme"].includes(parseHash().parts[0])) render(); }
    else if (a.type === "sayfa") location.hash = `#/${a.page}`;
    else if (a.type === "kupon") {
      if (cart.length && ["sepet", "odeme"].includes(parseHash().parts[0])) setCoupon(a.code);
      else { write("shop-coupon", { code: a.code }); location.hash = "#/sepet"; }
    }
  });
  addEventListener("hashchange", () => render());
  updateCounts();
  render();
  fetch("/demo-users.json").then((r) => r.json()).then((data) => {
    demoUsers = data.map(fromApi);
    if (parseHash().parts[0] === "hesabim" && !user()) render(false);
  }).catch((err) => console.error("Demo kullanıcılar yüklenemedi:", err.message));
}
