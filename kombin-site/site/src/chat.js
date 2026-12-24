// Modi: sağ alttaki köşe ve stil sayfası (askılık + sohbet). Yanıtta ürün kodu (MP12345) ya da ürün adı geçerse altına ürün kartı ekler.
import { parseBotUrl, detectMode, send, shopApi } from "./api.js";
import { createAski } from "./aski.js";
import { collectContext, contextLine, parseReply, parseStil, ruhSec } from "./asistan.js";
import { customBot } from "./baglanti.js";
import { loadConfig } from "./config.js";
import { createKivrim, storeBot, acceptsPhoto, sendPhoto, bindPhotos } from "./kivrim.js";
import { couponCode, money } from "./store.js";

const $ = (id) => document.getElementById(id);
const BASLANGIC = ["MP900026", "MP900003", "MP900054"]; // sepet boşken askıda duran parçalar
const HAZIR_SORULAR = ["Kışlık mont önerir misin?", "750 TL altı erkek kazak", "Siparişim nerede?", "İade koşulları neler?"];

export function startChat(products) {
  const byCode = new Map(products.map((p) => [p.code, p]));
  let cfg = loadConfig(), bot = null, sessionId = crypto.randomUUID(), busy = false, connecting = null;
  const setStatus = (t) => ($("chat-status").textContent = t);
  const kivrim = createKivrim($("kivrim"));
  let sabit = null; // kombinin etrafında kurulduğu parça
  const context = () => collectContext(window.Insider, couponCode());
  const soz = (metin) => ($("sahne-soz").textContent = metin);
  const sepeteEkle = (satirlar) => {
    for (const { code, size } of satirlar) dispatchEvent(new CustomEvent("shop-action", { detail: { type: "sepet", code, size } }));
    kivrim.ruh("al", 2500);
  };
  const aski = createAski({
    liste: $("aski"), alt: $("sahne-alt"), byCode, onSepet: sepeteEkle, onSor: (t) => ask(t),
    onSec: (code) => { if (busy || !bot) return; sabitle(code); ask(`${code} ile ne yakışır?`, `${byCode.get(code).name} ile ne yakışır?`); },
  });
  // Botun yazdığı ürün kodlarını müşteriye adıyla gösterir.
  const adlandir = (metin) => metin.replace(/MP\d+/g, (c) => byCode.get(c)?.name ?? c).replace(/ {2,}/g, " ");

  function sabitle(code) { sabit = code; aski.ana(code); soz("Güzel parça. Yanına ne yakışır, bakalım."); }

  function askiyiKur() {
    const { product, cart } = context(), sepet = [...new Set(cart.map((l) => l.code))].filter((c) => byCode.has(c));
    if (byCode.has(product)) return sabitle(product);
    sabit = null;
    aski.baslangic((sepet.length ? sepet : BASLANGIC.filter((c) => byCode.has(c))).slice(0, 3));
    soz(sepet.length ? "Sepetindekilerden birini seç, tamamlayalım." : "Hangi parçayla başlayalım?");
  }

  function sorulariKur() {
    const sorular = bot?.mode !== "custom" ? HAZIR_SORULAR
      : sabit ? ["Buna ne yakışır?", "Ofis için tamamla", "Bütçem 2.000 TL", ["Bu parça bende", `${sabit} bende`]] : ["Siyah elbisem var", "Dolabım"];
    $("chips").replaceChildren(...sorular.map((s) => {
      const [t, metin = t] = [s].flat();
      return Object.assign(document.createElement("button"), { type: "button", textContent: t, onclick: () => ask(metin, t) });
    }));
    $("chips").hidden = !bot || !sorular.length;
  }

  // Doğrulanmış kombini askıya asar; asamadıysa false döner ve öneriler sohbette kart olarak görünür.
  function kombiniAs(stil, actions) {
    const parcalar = actions.filter((a) => a.type === "sepet").map(({ code, size }) => ({ code, size }));
    if (stil?.status !== "ok" || !parcalar.length) return false;
    sabit = byCode.has(stil.anchor) ? stil.anchor : sabit;
    aski.kombin({ ana: sabit, parcalar, degisen: stil.changed, kalan: stil.remainingK, fark: stil.deltaK });
    soz(stil.changed ? "Bunu değiştirdim, yenisi askıda." : "Bunun yanına bunları astım.");
    return true;
  }
  const toEnd = () => ($("log").scrollTop = $("log").scrollHeight);
  const setEnabled = (on) => { $("text").disabled = !on; $("send").querySelector("button").disabled = !on; };

  function addMessage(who, text) {
    const el = document.createElement("div");
    el.className = `msg ${who}`;
    el.textContent = text;
    $("log").append(el);
    toEnd();
    return el;
  }

  function addCards(answer) {
    // Kod varsa yalnızca kodlara bak: bazı ürün adları birden fazla kategoride geçiyor.
    const codes = [...new Set(answer.match(/MP\d+/g) ?? [])];
    const lower = answer.toLocaleLowerCase("tr-TR");
    const found = (codes.length ? codes.map((c) => products.find((p) => p.code === c)).filter(Boolean)
      : products.filter((p) => lower.includes(p.name.toLocaleLowerCase("tr-TR")))).slice(0, 6);
    if (!found.length) return;
    const box = document.createElement("div");
    box.className = "chat-cards";
    box.append(...found.map((p) => {
      const a = document.createElement("a");
      a.href = `#/urun/${p.code}`;
      const img = Object.assign(new Image(), { src: p.image, alt: "" });
      const name = Object.assign(document.createElement("span"), { textContent: p.name });
      const price = Object.assign(document.createElement("b"), { textContent: money(p.price) });
      a.append(img, name, price);
      return a;
    }));
    $("log").append(box);
    toEnd();
  }

  function addActions(actions) {
    if (!actions.length) return;
    const box = document.createElement("div");
    box.className = "chat-actions";
    box.append(...actions.map((a) => {
      const b = Object.assign(document.createElement("button"), { type: "button", textContent: a.label });
      b.onclick = () => {
        if (a.type === "sor") return ask(a.metin, a.label);
        dispatchEvent(new CustomEvent("shop-action", { detail: a }));
        if (a.type === "sepet") { b.disabled = true; b.textContent = `${a.label} ✓`; }
      };
      if (a.type === "sor") b.dataset.sor = "";
      return b;
    }));
    $("log").append(box);
    toEnd();
  }

  function newChat() {
    sessionId = crypto.randomUUID();
    $("log").replaceChildren();
    askiyiKur();
    sorulariKur();
    kivrim.ruh("selam", 2500);
    if (cfg.welcome) addMessage("bot", cfg.welcome);
  }

  async function connect() {
    cfg = storeBot(loadConfig(), location.origin);
    bot = null;
    setEnabled(false);
    $("chat-title").textContent = cfg.title;
    newChat();
    if (!cfg.url) {
      setStatus("Ayarlanmadı");
      addMessage("bot", "Asistan şu an bağlı değil. Bağlamak için /admin.html sayfasını açın.");
      return;
    }
    try {
      setStatus("Bağlanıyor…");
      bot = customBot(cfg.url);
      if (!bot) { const target = parseBotUrl(cfg.url); bot = { ...target, ...(await detectMode(target, cfg.apiKey)) }; }
      setStatus("Çevrimiçi");
      sorulariKur();
      setEnabled(true);
    } catch (err) {
      setStatus("Bağlantı hatası");
      kivrim.ruh("alma", 3000);
      addMessage("bot error", `Asistana bağlanılamadı: ${err.message}`);
    }
  }

  const pickPhoto = bindPhotos($("chat"), $("text"), () => !busy && acceptsPhoto(bot, location.origin),
    (text, photo) => ask(text, text, photo));

  // shown: müşterinin balonunda görünen metin; bota text gider.
  async function ask(text, shown = text, photo = null) {
    if ((!text && !photo) || !bot || busy || (!photo && pickPhoto(text))) return;
    busy = true;
    setEnabled(false);
    $("chips").hidden = true;
    for (const b of $("log").querySelectorAll("[data-sor]")) b.disabled = true; // eski soruların cevabı artık geçmez
    $("text").value = "";
    addMessage("me", photo ? `Fotoğraf · ${text || "Benzerini bul"}` : shown);
    const reply = addMessage("bot typing", "");
    kivrim.ruh("dusun");
    soz("Yanına ne yakışır, bakıyorum…");
    try {
      const ctx = context();
      if (bot.mode === "custom") ctx.stylist_v = 2; // cevabın sonuna durum işareti ister
      // Kendi sunucunuza bilgi ayrı alanda gider; Langflow tek metin aldığı için mesaja eklenir.
      const message = bot.mode === "custom" ? text : text + contextLine(ctx, byCode, 500 - text.length);
      const answer = photo ? await sendPhoto(bot, photo, text) : await send(bot, cfg.apiKey, message, sessionId, (t) => {
        reply.classList.remove("typing");
        reply.textContent = parseReply(t, byCode).text;
        toEnd();
      }, ctx);
      setStatus("Çevrimiçi");
      const { text: metin, actions } = parseReply(answer, byCode), stil = parseStil(answer);
      reply.textContent = adlandir(metin) || (actions.length ? "İsterseniz aşağıdan devam edebilirsiniz." : "(boş yanıt)");
      kivrim.ruh(...ruhSec(stil, actions));
      if (kombiniAs(stil, actions)) addActions(actions.filter((a) => a.type !== "sepet"));
      else {
        soz({ hello: "Hangi parçayla başlayalım?", clarify: "Bir şey daha sorayım.", no_match: "Buna uygun bir parça bulamadım.", error: "Şu an bakamadım, tekrar dener misin?" }[stil?.status] ?? "Cevabım yanda.");
        addCards(answer.replace(/\[\[sor:[^\]\n]*\]\]/g, "")); // düğmedeki kod kart açmasın
        addActions(actions);
      }
      toEnd();
    } catch (err) {
      reply.classList.add("error");
      reply.textContent = err.message;
      setStatus("Bağlantı hatası");
      kivrim.ruh("alma", 3000);
      soz("Bağlantı koptu, tekrar dener misin?");
    }
    reply.classList.remove("typing");
    busy = false;
    setEnabled(true);
    odaklan();
  }

  // Dokunmatikte klavye kendiliğinden açılıp askılığı kapatmasın.
  const odaklan = () => { if (matchMedia("(pointer: fine)").matches) $("text").focus({ preventScroll: true }); else toEnd(); };
  const arka = () => [document.querySelector(".site-header"), $("view"), document.querySelector(".site-footer"), $("kose")];

  async function open() {
    if ($("chat").hidden) {
      $("chat").hidden = false;
      document.documentElement.classList.add("stil-acik");
      for (const e of arka()) e.inert = true;
      kivrim.tasi($("sahne-kivrim"));
      kivrim.yukle();
      history.pushState({ kivrim: true }, ""); // geri tuşu mağazaya döndürsün
      // Kapalıyken başka bir ürüne geçildiyse askıyı o ürünle yenile.
      const { product } = context();
      if (bot && byCode.has(product) && product !== sabit) { sabitle(product); sorulariKur(); }
      if (bot) kivrim.ruh("selam", 2500);
      $("chat-close").focus({ preventScroll: true }); // sayfa daha ekran dışındayken tarayıcı ona doğru kaydırmasın
    }
    if (!bot && !connecting) connecting = connect().finally(() => (connecting = null));
    await connecting;
    odaklan();
  }

  function kapat() {
    if ($("chat").hidden) return;
    $("chat").hidden = true;
    document.documentElement.classList.remove("stil-acik");
    for (const e of arka()) e.inert = false;
    // Modi sayfayla birlikte kayıp gider, köşeye kapanış bitince döner. Bu arada yeniden açılırsa yerinde kalır.
    Promise.allSettled($("chat").getAnimations().map((a) => a.finished)).then(() => { if ($("chat").hidden) kivrim.tasi($("kose-yer")); });
    kivrim.ruh("bekle");
    $("chat-fab").focus({ preventScroll: true });
  }

  // Köşedeki balon: sayfaya göre konuşur, kapatılırsa bu oturumda bir daha çıkmaz.
  let balonSayfa = null, balonSayaci = 0;
  function balonuKur() {
    const { page, product, cart } = context();
    const anahtar = `${page}:${product ?? ""}`;
    if (anahtar === balonSayfa) return;
    balonSayfa = anahtar;
    $("balon-ac").textContent = page === "ürün" ? "Bunun yanına ne yakışır? Göstereyim."
      : page === "sepet" && cart.length ? "Sepetindekini kombine çevirelim mi?" : document.body.dataset.page === "home" ? "Merhaba, ben Modi!" : "Merhaba, ben Modi! Birlikte kombin kuralım mı?";
    $("balon").hidden = sessionStorage.getItem("kivrim-balon") === "kapali" || ["odeme", "onay"].includes(document.body.dataset.page);
    if ($("chat").hidden) kivrim.ruh("selam", 3200);
    // Dar ekranda ürün seçeneklerinin üstünde kalmasın.
    clearTimeout(balonSayaci);
    if (matchMedia("(max-width: 820px)").matches) balonSayaci = setTimeout(() => ($("balon").hidden = true), 6000);
  }

  // Kaydırınca balon ürünlerin üstünden çekilir; Modi köşede kalır, yeni sayfada yine konuşur.
  addEventListener("scroll", () => { if (scrollY > 250) $("balon").hidden = true; }, { passive: true });
  $("chat-fab").onclick = $("balon-ac").onclick = open;
  $("balon-kapat").onclick = () => { sessionStorage.setItem("kivrim-balon", "kapali"); $("balon").hidden = true; $("chat-fab").focus(); };
  $("kose").addEventListener("pointerenter", () => { if ($("chat").hidden) kivrim.ruh("selam", 2500); });
  $("chat-close").onclick = () => { if (history.state?.kivrim) history.back(); else kapat(); };
  $("chat").addEventListener("keydown", (e) => { if (e.key === "Escape") $("chat-close").click(); });
  addEventListener("popstate", () => { if (!history.state?.kivrim) kapat(); });
  addEventListener("hashchange", () => { kapat(); setTimeout(balonuKur, 50); });
  setTimeout(balonuKur, 50);
  (window.requestIdleCallback ?? setTimeout)(() => kivrim.yukle(), { timeout: 2500 });
  $("chat-reset").onclick = () => { if (busy || connecting) return; if (bot) newChat(); else open(); };
  $("send").addEventListener("submit", (e) => { e.preventDefault(); ask($("text").value.trim()); });
  $("text").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("send").requestSubmit(); }
  });
  // Ürün metnindeki fiyat bütçe sanılmasın.
  addEventListener("ask-assistant", async (e) => { await open(); ask(bot?.mode === "custom" ? e.detail.replace(/, [\d.,]+ TL\)/, ")") : e.detail); });
  // Admin panelinde (başka sekmede) ayar değişirse bir sonraki açılışta yeniden bağlan.
  addEventListener("storage", (e) => { if (e.key === "shop-bot-config" && !busy) { bot = null; if (!$("chat").hidden) open(); } });
}
