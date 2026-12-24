// Admin panelinde girilen bağlantı ayarları (bu tarayıcının localStorage'ında).
const KEY = "shop-bot-config";

export const defaults = {
  // Yerelde bot/server.mjs 3000 portunda çalışır; admin sayfasından değiştirilebilir.
  url: /^(localhost|127\.0\.0\.1)$/.test(globalThis.location?.hostname ?? "") ? "http://localhost:3000/chat" : "", apiKey: "", title: "Kıvrım",
  welcome: "Merhaba, ben Kıvrım. Sevdiğin bir parçayı seç, yanına yakışanları askıya asayım.",
};

export const loadConfig = () => ({ ...defaults, ...JSON.parse(localStorage.getItem(KEY) || "{}") });
export const saveConfig = (cfg) => localStorage.setItem(KEY, JSON.stringify(cfg));
export const clearConfig = () => localStorage.removeItem(KEY);
