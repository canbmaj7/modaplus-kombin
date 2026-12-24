import "@fontsource-variable/nunito-sans";
import "./admin.css";
import { parseBotUrl, createApiKey, detectMode } from "./api.js";
import { customBot, sendCustom } from "./baglanti.js";
import { loadConfig, saveConfig, clearConfig, defaults } from "./config.js";

const $ = (id) => document.getElementById(id);
const setStatus = (t, kind = "") => { $("status").textContent = t; $("status").className = `status ${kind}`; };

function fill() {
  const cfg = loadConfig();
  $("url").value = cfg.url;
  $("title").value = cfg.title;
  $("welcome").value = cfg.welcome;
  $("key").value = "";
  $("key-hint").textContent = cfg.apiKey
    ? `Kayıtlı anahtar: …${cfg.apiKey.slice(-4)} (değiştirmek için yenisini yazın)`
    : "Henüz anahtar kaydedilmedi.";
}

$("cfg").addEventListener("submit", async (e) => {
  e.preventDefault();
  const old = loadConfig();
  const cfg = {
    url: $("url").value.trim(),
    apiKey: $("key").value.trim() || old.apiKey,
    title: $("title").value.trim() || defaults.title,
    welcome: $("welcome").value.trim(),
  };
  try {
    const own = customBot(cfg.url);
    if (own) {
      setStatus("Test mesajı gönderiliyor…");
      const reply = await sendCustom(own, cfg.apiKey, "Merhaba", crypto.randomUUID(), () => {});
      saveConfig(cfg);
      fill();
      return setStatus(`✓ Bağlandı. Cevap: ${reply.slice(0, 120)}`, "ok");
    }
    if (!cfg.apiKey) throw new Error("Langflow için API anahtarı girin ya da sağdan oluşturun.");
    setStatus("Bağlantı test ediliyor…");
    const bot = await detectMode(parseBotUrl(cfg.url), cfg.apiKey);
    saveConfig(cfg);
    fill();
    setStatus(`✓ Bağlandı: ${bot.name} (${bot.mode === "a2a" ? "A2A" : "Run API"}). Ayarlar kaydedildi.`, "ok");
  } catch (err) {
    setStatus(`✗ ${err.message}`, "err");
  }
});

$("create").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    const { origin } = parseBotUrl($("url").value);
    setStatus("Anahtar oluşturuluyor…");
    $("key").value = await createApiKey(origin, $("user").value, $("pass").value);
    $("pass").value = "";
    $("cfg").requestSubmit();
  } catch (err) {
    setStatus(`✗ ${err.message}`, "err");
  }
});

$("clear").onclick = () => { clearConfig(); fill(); setStatus("Ayarlar silindi."); };

fill();
