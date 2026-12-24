// Stil sayfasındaki askılık: baktığın parçayı ve Modi'nin önerdiği parçaları yan yana asar.
import { money } from "./store.js";

const ASKI = '<svg class="aski-tel" viewBox="0 0 120 54" aria-hidden="true"><path d="M60 24c0-6 7-6 7-12a7 7 0 1 0-14 0"/><path d="M60 24 10 46q-5 4 1 4h98q6 0 1-4Z"/></svg>';
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children.filter(Boolean));
  return e;
};

/** kok: #aski. onSec(kod): başlangıç parçası seçildi. onSepet([{code,size}]): sepete ekle. onSor(metin): bota sor. */
export function createAski({ liste, alt, byCode, onSec, onSepet, onSor }) {
  function parca(code, { not, beden, dugme, yeni }) {
    const p = byCode.get(code);
    const li = el("li", { className: `parca${yeni ? " yeni" : ""}` });
    li.innerHTML = ASKI;
    const img = Object.assign(new Image(), { src: p.image, alt: "" });
    li.append(
      el("a", { className: "parca-foto", href: `#/urun/${code}`, ariaLabel: `${p.name}, ürün sayfası` }, img),
      el("div", { className: "parca-bilgi" },
        el("span", { className: "parca-not", textContent: not }),
        el("span", { className: "parca-ad", textContent: p.name }),
        el("b", { textContent: money(p.price) }), beden),
      dugme ?? "");
    return li;
  }
  const bos = (metin) => {
    const li = el("li", { className: "parca bos" });
    li.innerHTML = `${ASKI}<div class="parca-foto"></div>`;
    li.append(el("div", { className: "parca-bilgi" }, el("span", { className: "parca-not", textContent: metin })));
    return li;
  };
  const dugme = (textContent, onclick, className = "parca-dugme") => el("button", { type: "button", textContent, onclick, className });

  // Bot stoktaki bir bedeni önerir; müşteri kendi bedenini buradan seçer. Sepet düğmeleri aynı satırı okur.
  function bedenSecici(satir) {
    const p = byCode.get(satir.code), stok = p.sizes.filter((s) => !p.soldOut.includes(s));
    if (stok.length < 2) return el("span", { className: "parca-beden", textContent: satir.size === "Standart" ? "Tek beden" : `Beden ${satir.size}` });
    const sec = el("select", { onchange: () => (satir.size = sec.value) }, ...stok.map((s) => el("option", { value: s, textContent: s, selected: s === satir.size })));
    return el("label", { className: "parca-beden" }, "Beden ", sec);
  }

  function sepetDugmesi(metin, satirlar, className) {
    const b = dugme(metin, () => { onSepet(satirlar); b.disabled = true; b.textContent = "Sepete eklendi"; }, className);
    return b;
  }

  return {
    /** Henüz parça yok: başlanabilecek birkaç ürün asılır. */
    baslangic(kodlar) {
      liste.replaceChildren(...kodlar.map((code) => parca(code, { not: "Başlamak için", dugme: dugme("Bununla başla", () => onSec(code)) })));
      alt.replaceChildren();
    },
    /** Yalnızca sabit parça belli: yanında iki boş askı. */
    ana(code) {
      liste.replaceChildren(parca(code, { not: "Senin parçan" }), bos("Buraya bir öneri"), bos("Buraya bir öneri"));
      alt.replaceChildren();
    },
    /** Doğrulanmış kombin. degisen: son istekte yenilenen parça. */
    kombin({ ana, parcalar, degisen, kalan, fark }) {
      liste.replaceChildren(
        ...(byCode.has(ana) ? [parca(ana, { not: "Senin parçan" })] : []),
        ...parcalar.map((satir) => parca(satir.code, {
          not: satir.code === degisen ? "Yeni önerim" : "Önerim", beden: bedenSecici(satir), yeni: !degisen || satir.code === degisen,
          dugme: sepetDugmesi("Sepete ekle", [satir]),
        })));
      const toplam = parcalar.reduce((t, { code }) => t + Math.round(byCode.get(code).price * 100), 0) / 100;
      const ek = fark < 0 ? `${money(-fark / 100)} daha ucuz` : Number.isInteger(kalan) ? `Bütçenden ${money(kalan / 100)} kalır` : "";
      alt.replaceChildren(
        el("p", {}, el("b", { textContent: money(toplam) }), el("span", { textContent: parcalar.length > 1 ? `${parcalar.length} önerinin tutarı` : "Önerinin tutarı" }), ek && el("span", { className: "iyi", textContent: ek })),
        el("div", { className: "alt-dugmeler" },
          ...["Daha ucuz olsun", "Siyah olmasın", "İki seçenek göster", "Geri al"].map((t) => dugme(t, () => onSor(t), "ince")),
          sepetDugmesi(parcalar.length > 1 ? "Önerileri sepete ekle" : "Sepete ekle", parcalar, "dolu")));
    },
    liste,
  };
}
