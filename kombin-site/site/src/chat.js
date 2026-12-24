// Sohbet penceresi. Yanıtta ürün kodu (MP12345) ya da ürün adı geçerse altına ürün kartı ekler.
import { parseBotUrl, detectMode, send, shopApi } from "./api.js";
import { collectContext, contextLine, parseReply } from "./asistan.js";
import { customBot } from "./baglanti.js";
import { storeBot, shoppingBot, acceptsPhoto, sendShopping, bindPhotos, shoppingCards } from "./kivrim.js";
import "./kivrim.css";
import { loadConfig } from "./config.js";
import { couponCode, money } from "./store.js";

const $ = (id) => document.getElementById(id);

export function startChat(products) {
  const byCode = new Map(products.map((p) => [p.code, p]));
  let cfg = loadConfig(), bot = null, sessionId = crypto.randomUUID(), busy = false, connecting = null;
  const setStatus = (t) => ($("chat-status").textContent = t);
  const toEnd = () => ($("log").scrollTop = $("log").scrollHeight);
  const local = () => acceptsPhoto(bot, location.origin);
  const submit = $("send").querySelector("button");
  const initialChips = [...$("chips").children];
  const photos = bindPhotos($("chat"), $("text"), () => !busy && local(), (error) => addMessage("bot error", error));
  const setEnabled = (on) => {
    $("text").disabled = submit.disabled = !on;
    photos.update(local());
  };
  let request;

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
        dispatchEvent(new CustomEvent("shop-action", { detail: a }));
        if (a.type === "sepet") { b.disabled = true; b.textContent = `${a.label} ✓`; }
      };
      return b;
    }));
    $("log").append(box);
    toEnd();
  }

  function newChat() {
    request?.abort();
    busy = false;
    photos.clear();
    $("text").value = "";
    setEnabled(!!bot);
    sessionId = crypto.randomUUID();
    $("log").replaceChildren();
    $("chips").hidden = !bot;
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
      bot = await shoppingBot(customBot(cfg.url), location.origin);
      if (!bot) { const target = parseBotUrl(cfg.url); bot = { ...target, ...(await detectMode(target, cfg.apiKey)) }; }
      setStatus("Çevrimiçi");
      const hints = ["Kombin oluştur", "750 TL altı erkek kazak", "Düğüne gideceğim, ne giysem?", "Fotoğraf yükle"];
      $("chips").replaceChildren(...(local() ? hints.map(textContent => Object.assign(document.createElement("button"), { textContent })) : initialChips));
      $("chips").hidden = false;
      setEnabled(true);
    } catch (err) {
      setStatus("Bağlantı hatası");
      addMessage("bot error", `Asistana bağlanılamadı: ${err.message}`);
    }
  }

  async function ask(text, selectedCode, photo) {
    if ((!text && !photo) || !bot || busy || (!photo && photos.pick(text))) return;
    const session = sessionId;
    busy = true;
    setEnabled(false);
    $("chips").hidden = true;
    $("text").value = "";
    if (photo) photos.clear();
    const selected = byCode.get(selectedCode);
    addMessage("me", photo ? `Fotoğraf · ${text || "Benzerini bul"}` : selected ? `${text}: ${selected.name}` : text);
    const reply = addMessage("bot typing", "");
    try {
      const context = collectContext(window.Insider, couponCode());
      if (local()) {
        const product = byCode.get($("add")?.dataset.code ?? context.product);
        if (product) {
          context.product = product.code;
          const size = product.sizes.length === 1 ? product.sizes[0] : document.querySelector("#sizes .on")?.dataset.size;
          if (product.sizes.includes(size) && !product.soldOut.includes(size)) context.product_size = size;
        }
        if (selected) context.selected_code = selected.code;
        request = new AbortController();
        const answer = await sendShopping(bot, text, session, context, photo, request.signal);
        if (session !== sessionId) return;
        if (!answer.status && !Array.isArray(answer.cards)) {
          // Older local servers return just { reply }. Keep product links, never infer a verified basket size.
          reply.textContent = parseReply(answer.reply, byCode).text.replace(/MP\d+/g, code => byCode.get(code)?.name ?? "ürün");
          addCards(answer.reply);
        } else {
          reply.textContent = answer.reply;
          shoppingCards($("log"), answer, byCode, money, ask, close);
        }
      } else {
        // Kendi sunucunuza bilgi ayrı alanda gider; Langflow tek metin aldığı için mesaja eklenir.
        const message = bot.mode === "custom" ? text : text + contextLine(context, byCode, 500 - text.length);
        const answer = await send(bot, cfg.apiKey, message, session, (t) => {
          if (session !== sessionId) return;
          reply.classList.remove("typing");
          reply.textContent = parseReply(t, byCode).text;
          toEnd();
        }, context);
        if (session !== sessionId) return;
        const { text: shown, actions } = parseReply(answer, byCode);
        reply.textContent = shown || (actions.length ? "İsterseniz aşağıdan devam edebilirsiniz." : "(boş yanıt)");
        addCards(answer);
        addActions(actions);
      }
    } catch (err) {
      if (session !== sessionId) return;
      reply.classList.add("error");
      reply.textContent = local() && (err instanceof TypeError || err.name === "TimeoutError")
        ? "Asistana ulaşamadım. Biraz sonra tekrar deneyebilir misin?" : err.message;
    }
    reply.classList.remove("typing");
    busy = false;
    setEnabled(true);
    toEnd();
    if (!$("chat").hidden) $("text").focus();
  }

  async function open() {
    $("chat").hidden = false;
    $("chat-fab").hidden = true;
    if (!bot && !connecting) connecting = connect().finally(() => (connecting = null));
    await connecting;
    $("text").focus();
  }

  function close() { $("chat").hidden = true; $("chat-fab").hidden = false; $("chat-fab").focus(); }
  $("chat-fab").onclick = open;
  $("chat-close").onclick = close;
  $("chat-reset").onclick = () => { if (connecting) return; if (bot) newChat(); else open(); };
  $("chips").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON") ask(e.target.textContent); });
  $("send").addEventListener("submit", (e) => { e.preventDefault(); ask($("text").value.trim(), undefined, photos.file); });
  $("text").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("send").requestSubmit(); }
  });
  addEventListener("ask-assistant", async (e) => { await open(); ask(local() ? "Bu ürün hakkında bilgi verir misin?" : e.detail); });
  // The store handles these events synchronously. Invalidate the old request even while the panel is closed.
  document.addEventListener("click", e => { if (e.target.closest("#logout, [data-user]")) newChat(); });
  document.addEventListener("submit", e => { if (e.target.id === "login") newChat(); });
  addEventListener("storage", e => {
    if (e.key === "shop-user" || e.key === null) newChat();
    if (e.key === "shop-bot-config" || e.key === null) {
      bot = null;
      newChat();
      if (!$("chat").hidden) open();
    }
  });
}
