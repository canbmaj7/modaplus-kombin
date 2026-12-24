// Modi'nin sahnesi (kod adı: kivrim): sayfada tek 3B maskot vardır; sağ alttaki köşe ile stil sayfası arasında aynı kutu taşınır.
// Model sonradan yüklenir. WebGL yoksa ya da model gelmezse kutudaki duran resim kalır.
export function createKivrim(kutu) {
  let maskot = null, yukleme = null, sayac = 0, adimlar = ["bekle"];

  function oynat() {
    clearTimeout(sayac);
    const [ad, ms, ...kalan] = adimlar;
    maskot.setMood(ad);
    if (ms) sayac = setTimeout(() => { adimlar = kalan.length ? kalan : ["bekle"]; oynat(); }, ms);
  }

  return {
    /** ruh("al", 2200, "yerine", 6000): hareketleri sırayla oynatır, sonunda beklemeye döner. Süresiz hareket sürer. */
    ruh(...yeni) { adimlar = yeni; if (maskot) oynat(); },
    tasi(yer) { yer.append(kutu); },
    yukle() {
      return (yukleme ??= import("./maskot.js").then(async ({ createMascot }) => {
        const m = createMascot(kutu, { mood: adimlar[0] });
        try { await m.ready; } catch (err) { m.dispose(); throw err; }
        maskot = m;
        kutu.classList.add("hazir");
        oynat();
      }).catch((err) => console.warn("Maskot yüklenemedi, resimle devam ediliyor:", err.message)));
    },
  };
}
