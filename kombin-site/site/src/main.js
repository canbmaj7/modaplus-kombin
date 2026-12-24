import "@fontsource-variable/nunito-sans";
import "./style.css";
import "./kivrim.css";
import { startStore } from "./store.js";
import { startChat } from "./chat.js";
import { hasTag, startInsider } from "./insider.js";
import { createInsider } from "./insider-demo.js";

// Partner bilgisi yoksa system rules siteye gömülü çalışır; varsa gerçek ins.js yüklenir.
if (!hasTag) {
  const files = import.meta.glob("../insider/system-rules/*.js", { query: "?raw", import: "default", eager: true });
  createInsider(Object.fromEntries(Object.entries(files).map(([path, body]) => [path.split("/").pop().replace(".js", ""), body])));
}

const products = await (await fetch("/products.json")).json();
startStore(products);
startChat(products); // Kıvrım: sağ alttaki köşe ve stil sayfası.
startInsider();
