// Sohbet penceresi. Yanıtta ürün kodu (MP12345) ya da ürün adı geçerse altına ürün kartı ekler.
import { parseBotUrl, detectMode, send, shopApi } from "./api.js";
import { collectContext, contextLine, parseReply } from "./asistan.js";
import { customBot } from "./baglanti.js";
import { storeBot, acceptsPhoto, sendPhoto, bindPhotos } from "./kivrim.js";
import { loadConfig } from "./config.js";
import { couponCode, money } from "./store.js";

const $ = (id) => document.getElementById(id);

export function startChat(products) {
  const byCode = new Map(products.map((p) => [p.code, p]));
  let cfg = loadConfig(), bot = null, sessionId = crypto.randomUUID(), busy = false, connecting = null;
  const setStatus = (t) => ($("chat-status").textContent = t);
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
        dispatchEvent(new CustomEvent("shop-action", { detail: a }));
        if (a.type === "sepet") { b.disabled = true; b.textContent = `${a.label} ✓`; }
      };
      return b;
    }));
    $("log").append(box);
    toEnd();
  }

  function newChat() {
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
      bot = customBot(cfg.url);
      if (!bot) { const target = parseBotUrl(cfg.url); bot = { ...target, ...(await detectMode(target, cfg.apiKey)) }; }
      setStatus("Çevrimiçi");
      $("chips").hidden = false;
      setEnabled(true);
    } catch (err) {
      setStatus("Bağlantı hatası");
      addMessage("bot error", `Asistana bağlanılamadı: ${err.message}`);
    }
  }

  const pickPhoto = bindPhotos($("chat"), $("text"), () => !busy && acceptsPhoto(bot, location.origin), ask);

  async function ask(text, photo) {
    if ((!text && !photo) || !bot || busy || (!photo && pickPhoto(text))) return;
    busy = true;
    setEnabled(false);
    $("chips").hidden = true;
    $("text").value = "";
    addMessage("me", photo ? `Fotoğraf · ${text || "Benzerini bul"}` : text);
    const reply = addMessage("bot typing", "");
    try {
      const context = collectContext(window.Insider, couponCode());
      // Kendi sunucunuza bilgi ayrı alanda gider; Langflow tek metin aldığı için mesaja eklenir.
      const message = bot.mode === "custom" ? text : text + contextLine(context, byCode, 500 - text.length);
      const answer = photo ? await sendPhoto(bot, photo, text) : await send(bot, cfg.apiKey, message, sessionId, (t) => {
        reply.classList.remove("typing");
        reply.textContent = parseReply(t, byCode).text;
        toEnd();
      }, context);
      const { text: shown, actions } = parseReply(answer, byCode);
      reply.textContent = shown || (actions.length ? "İsterseniz aşağıdan devam edebilirsiniz." : "(boş yanıt)");
      addCards(answer);
      addActions(actions);
    } catch (err) {
      reply.classList.add("error");
      reply.textContent = err.message;
    }
    reply.classList.remove("typing");
    busy = false;
    setEnabled(true);
    $("text").focus();
  }

  async function open() {
    $("chat").hidden = false;
    $("chat-fab").hidden = true;
    if (!bot && !connecting) connecting = connect().finally(() => (connecting = null));
    await connecting;
    $("text").focus();
  }

  $("chat-fab").onclick = open;
  $("chat-close").onclick = () => { $("chat").hidden = true; $("chat-fab").hidden = false; $("chat-fab").focus(); };
  $("chat-reset").onclick = () => { if (busy || connecting) return; if (bot) newChat(); else open(); };
  $("chips").addEventListener("click", (e) => { if (e.target.tagName === "BUTTON") ask(e.target.textContent); });
  $("send").addEventListener("submit", (e) => { e.preventDefault(); ask($("text").value.trim()); });
  $("text").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("send").requestSubmit(); }
  });
  addEventListener("ask-assistant", async (e) => { await open(); ask(e.detail); });
  // Admin panelinde (başka sekmede) ayar değişirse bir sonraki açılışta yeniden bağlan.
  addEventListener("storage", (e) => { if (e.key === "shop-bot-config" && !busy) { bot = null; if (!$("chat").hidden) open(); } });
}
