// Kuponlar ve koşulları.
const KUPONLAR = [
  { kod: "YILSONU20", aciklama: "Sepette %20 indirim", yuzde: 20, min: 1000, baslangic: "2026-12-01", bitis: "2026-12-31" },
  { kod: "HOSGELDIN100", aciklama: "İlk siparişe 100 TL indirim", tutar: 100, min: 750, baslangic: "2026-01-01", bitis: "2027-12-31", ilkSiparis: true },
  { kod: "YILBASI15", aciklama: "%15 indirim, en fazla 300 TL", yuzde: 15, enFazla: 300, baslangic: "2026-12-26", bitis: "2027-01-02" },
  { kod: "KASIM25", aciklama: "%25 indirim", yuzde: 25, min: 500, baslangic: "2026-11-20", bitis: "2026-11-30" },
  { kod: "GONLUNUZE10", aciklama: "%10 indirim, en fazla 250 TL", yuzde: 10, enFazla: 250, baslangic: "2026-12-01", bitis: "2027-12-31" },
];
const tl = (n) => n.toLocaleString("tr-TR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " TL";
const gun = (iso) => iso.split("-").reverse().join(".");
const yerelGun = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const normalizeCode = (s) => String(s ?? "").replace(/\s/g, "").replace(/[ıİ]/g, "I").toUpperCase();

/** { kod, indirim, aciklama } ya da { kod, indirim: 0, hata }. araToplam: kargo hariç sepet tutarı. */
export function kuponHesapla(kod, araToplam, { ilkSiparis = true, bugun = new Date() } = {}) {
  kod = normalizeCode(kod);
  const hata = (h) => ({ kod, indirim: 0, hata: h });
  const k = KUPONLAR.find((x) => x.kod === kod);
  const t = yerelGun(bugun);
  if (!kod) return hata("Kupon kodunu yazın.");
  if (!k) return hata("Bu kupon kodu tanımlı değil. Yazımı kontrol edin.");
  if (t < k.baslangic) return hata(`Bu kupon ${gun(k.baslangic)} tarihinde başlıyor.`);
  if (t > k.bitis) return hata(`Bu kuponun süresi ${gun(k.bitis)} tarihinde doldu.`);
  if (k.ilkSiparis && !ilkSiparis) return hata("Bu kupon yalnızca ilk siparişte geçerli.");
  if (araToplam < (k.min ?? 0)) return hata(`Bu kupon için sepet en az ${tl(k.min)} olmalı. ${tl(k.min - araToplam)} daha ekleyin.`);
  const ham = k.yuzde ? (araToplam * k.yuzde) / 100 : k.tutar;
  return { kod, indirim: Math.round(Math.min(ham, k.enFazla ?? ham, araToplam) * 100) / 100, aciklama: k.aciklama };
}
