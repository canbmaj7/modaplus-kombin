// Maskot hareketlerini denemek için sahte öneri motoru; LLM ve katalog API'si kullanmaz. Yanıtları gerçek bot/server.mjs üretir.
//   kombin-site içinde: node maskot/sahte-bot.mjs   ->  http://localhost:3001/chat
// "merhaba" hello | "buna ne yakışır" ok | ardından "daha ucuz olsun" ok + changed | "bütçem 1 TL" no_match | "bütçem 2 TL" error
import { readFileSync } from "node:fs";
import { createChatServer } from "../bot/server.mjs";

const bos = (p) => p.sizes.find((s) => !p.soldOut.includes(s));
const urunler = JSON.parse(readFileSync(new URL("../site/public/products.json", import.meta.url)));
const sec = (type, color) => urunler.find((p) => p.type === type && p.color === color && bos(p)) ?? urunler.find((p) => p.color === color && bos(p));
const [ana, ilk, pahali, ucuz] = [sec("Pantolon", "Siyah"), sec("Gömlek", "Bordo"), sec("Ceket", "Yeşil"), sec("Ceket", "Lacivert")];
const parca = (p) => ({ code: p.code, size: bos(p), color: p.color, in_stock: true });

async function recommend({ code, action, budgetK }) {
  await new Promise((r) => setTimeout(r, 1500)); // düşünme hareketi görünsün
  if (budgetK === 100) return { status: "no_match" };
  if (budgetK === 200) throw new Error("deneme hatası");
  const degisti = action !== "build";
  return { status: "ok", anchor: code ?? ana.code, items: [parca(ilk), parca(degisti ? ucuz : pahali)], extraK: degisti ? 90000 : 120000, totalK: degisti ? 190000 : 220000 };
}
createChatServer({ recommend, resolve: async () => ({}) }).listen(3001, "127.0.0.1", () => console.log("Sahte bot: http://localhost:3001/chat"));
