// Yardım sayfaları ve beden tabloları.
export const INFO = {
  teslimat: ["Teslimat ve kargo", [
    ["Teslimat süresi", "Siparişler iş günlerinde 24 saat içinde kargoya verilir. Teslimat büyükşehirlerde 1-3 iş günü, diğer illerde 2-5 iş günü sürer. Kampanya dönemlerinde bu süre 2 iş günü uzayabilir."],
    ["Kargo ücreti", "1.000 TL ve üzeri siparişlerde kargo ücretsizdir. 1.000 TL altındaki siparişlerde kargo ücreti 59,99 TL'dir. Yurt dışına gönderim yapılmaz."]]],
  iade: ["İade ve iptal", [
    ["İade koşulları", "Ürünler teslim tarihinden itibaren 30 gün içinde iade edilebilir. Ürün kullanılmamış, yıkanmamış ve etiketi üzerinde olmalıdır. İç giyim, çorap ve kulak takısı gibi hijyen ürünleri iade alınmaz. İade kargosu ücretsizdir."],
    ["İade nasıl yapılır", "Sipariş numaranızla destek talebi açın; iade kargo kodu size iletilir. Ürün depoya ulaştıktan sonra 3 iş günü içinde incelenir, onaylanırsa ödeme 14 gün içinde aynı yönteme yapılır."],
    ["Değişim", "Doğrudan beden ya da renk değişimi yoktur. Ürünü iade edip istediğiniz beden için yeni sipariş verebilirsiniz."],
    ["Sipariş iptali", "Sipariş “Hazırlanıyor” durumundayken iptal edilebilir. Kargoya verilen sipariş teslim alındıktan sonra iade edilebilir."],
    ["Hasarlı ya da yanlış ürün", "Teslimden sonraki 3 gün içinde fotoğrafla birlikte destek talebi açın. Ürün ücretsiz yenilenir ya da ücreti iade edilir."]]],
  odeme: ["Ödeme", [
    ["Ödeme yöntemleri", "Kredi kartı ve banka kartı ile ödeme yapılabilir. Kapıda ödeme ve havale kabul edilmez."],
    ["Taksit", "Kredi kartına 6 aya kadar taksit vardır; en düşük sepet tutarı 1.500 TL'dir."],
    ["Demo notu", "Bu demo mağazada ödeme adımı yoktur, ücret alınmaz."]]],
  gizlilik: ["Gizlilik", [
    ["Hangi bilgiler tutulur", "Hesap, sepet ve favoriler yalnızca bu tarayıcıda saklanır. Sipariş verdiğinizde ürünler, adınız, e-postanız ve telefonunuzun son 4 hanesi; stok bildirimi istediğinizde e-postanız mağaza sunucusunda 30 gün tutulur, sonra silinir. Adresiniz sunucuya gönderilmez."],
    ["Bilgilerimi nasıl silerim", "Hesabım sayfasındaki “Verilerimi sil” düğmesi bu tarayıcıdaki mağaza bilgilerinizi siler. Sunucudaki kayıtlar 30 gün sonra kendiliğinden silinir."],
    ["Demo notu", "Bu metin demo içindir; KVKK aydınlatma metni yerine geçmez."]]],
  iletisim: ["İletişim", [
    ["Müşteri hizmetleri", "Temsilciler hafta içi 09.00-18.00 arasında çalışır. Bu saatler dışında açılan taleplere bir sonraki iş günü dönüş yapılır."]]],
};

const UST = {
  kadin: [["XS", "82'ye kadar"], ["S", "82-88"], ["M", "88-94"], ["L", "94-102"], ["XL", "102-110"]],
  erkek: [["S", "94'e kadar"], ["M", "94-102"], ["L", "102-110"], ["XL", "110-118"], ["XXL", "118-126"]],
};
const ALT = {
  kadin: [["26", "66'ya kadar"], ["27", "66-69"], ["28", "69-71"], ["29", "71-74"], ["30", "74-77"], ["32", "77-82"]],
  erkek: [["30", "77'ye kadar"], ["31", "77-80"], ["32", "80-83"], ["33", "83-85"], ["34", "85-88"], ["36", "88-93"]],
};
const COCUK = [["4-5 Yaş", "110'a kadar"], ["6-7 Yaş", "110-122"], ["8-9 Yaş", "122-134"], ["10-11 Yaş", "134-146"], ["12-13 Yaş", "146-158"]];

/** { olcu, rows } ya da null. Tablo yalnızca ürünün gerçek bedenleriyle eşleşiyorsa döner. */
export function sizeTable(p) {
  const [olcu, rows] = p.category === "cocuk" ? ["Boy (cm)", COCUK] : /^\d+$/.test(p.sizes[0]) ? ["Bel (cm)", ALT[p.category]] : ["Göğüs (cm)", UST[p.category]];
  // Göğüs tablosu alt giyimde anlamlı değil.
  if (!rows || ["Etek", "Şort", "Eşofman Altı", "Tayt", "Kapri"].includes(p.type) && p.category !== "cocuk") return null;
  return p.sizes.every((s) => rows.some(([b]) => b === s)) ? { olcu, rows: rows.filter(([b]) => p.sizes.includes(b)) } : null;
}

export const careFor = (p) => /Kazak/.test(p.type) ? "30 derecede, ters çevirerek yıkayın; sererek kurutun."
  : p.type === "Jean" ? "İlk yıkamada renk verebilir, ayrı yıkayın."
  : /Şişme/.test(p.name) ? "30 derecede hassas programda yıkayın, ütülemeyin." : "Ürünün kendi etiketindeki talimatı izleyin.";

// Demo sipariş durumu: geçen zamandan hesaplanır.
export const STEPS = ["Hazırlanıyor", "Kargoda", "Teslim edildi"];
export function orderStep(createdAt, now = Date.now()) {
  const days = (now - createdAt) / 864e5;
  return days < 1 ? 0 : days < 4 ? 1 : 2;
}
