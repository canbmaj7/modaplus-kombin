// Admin panelinde girilen bağlantı ayarları (bu tarayıcının localStorage'ında).
const KEY = "shop-bot-config";

export const defaults = {
  url: "", apiKey: "", title: "Alışveriş Asistanı",
  welcome: "Merhaba! Ne arıyorsun? Kombin, beden ya da ürün önerisi için yazabilirsin.",
};

export const loadConfig = () => ({ ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") });
export const saveConfig = (cfg) => localStorage.setItem(KEY, JSON.stringify(cfg));
export const clearConfig = () => localStorage.removeItem(KEY);
