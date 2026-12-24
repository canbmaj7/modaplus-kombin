// Stil sayfasını denemek için sahte öneri motoru; LLM ve katalog API'si kullanmaz. Yanıtları gerçek bot/server.mjs üretir.
//   kombin-site içinde: node maskot/sahte-bot.mjs   ->  http://localhost:3001/chat
// "merhaba" hello | "buna ne yakışır" ok | ardından "daha ucuz olsun" ok + changed | "bütçem 1 TL" no_match | "bütçem 2 TL" error
import { readFileSync } from "node:fs";
import { createChatServer } from "../bot/server.mjs";

const bos = (p) => p.sizes.find((s) => !p.soldOut.includes(s));
const kurus = (p) => Math.round(p.price * 100);
const urunler = JSON.parse(readFileSync(new URL("../site/public/products.json", import.meta.url)));
const byCode = new Map(urunler.map((p) => [p.code, p]));
const sec = (type, gender, color, sira = 0) => urunler.filter((p) => p.type === type && p.gender === gender && p.color === color && bos(p)).sort((a, b) => b.price - a.price).at(sira);
const setler = {
  kadin: [sec("Bot", "kadin", "Siyah") ?? sec("Ayakkabı", "kadin", "Siyah"), sec("Çanta", "kadin", "Kahverengi"), sec("Çanta", "kadin", "Kahverengi", -1)],
  erkek: [sec("Ayakkabı", "erkek", "Kahverengi"), sec("Gömlek", "erkek", "Mavi"), sec("Gömlek", "erkek", "Mavi", -1)],
};
const parca = (p) => ({ code: p.code, size: bos(p), color: p.color, in_stock: true });

async function recommend({ code, action, budgetK }) {
  await new Promise((r) => setTimeout(r, 1500)); // düşünme hareketi görünsün
  if (budgetK === 100) return { status: "no_match" };
  if (budgetK === 200) throw new Error("deneme hatası");
  const ana = byCode.get(code) ?? byCode.get("MP900026");
  const [ilk, pahali, ucuz] = setler[ana.gender] ?? setler.kadin;
  const secim = [ilk, action === "build" ? pahali : ucuz], extraK = secim.reduce((t, p) => t + kurus(p), 0);
  if (budgetK !== null && extraK > budgetK) return { status: "no_match" };
  return { status: "ok", anchor: ana.code, items: secim.map(parca), extraK, totalK: extraK + kurus(ana) };
}
for (const [g, s] of Object.entries(setler)) console.log(g, s.map((p) => `${p.code} ${p.name} ${p.price}`).join(" | "));
createChatServer({ recommend, resolve: async () => ({}) }).listen(3001, "127.0.0.1", () => console.log("Sahte bot: http://localhost:3001/chat"));
