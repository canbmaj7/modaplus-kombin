// C rolü, v1: ürün tipi yuvaya yerleştirilir; bu liste bir kombin kuralı değildir.
// Her ad ancak katalogda gözlendiyse DB'ye ilişki olarak yazılır.
export const slots = [
  ['one_piece', 'Tek parça', ['Elbise', 'Tulum']],
  ['outfit_set', 'Giyim takımı', ['Takım Elbise']],
  ['top', 'Üst', ['Bluz', 'Gömlek', 'Kazak', 'Sweatshirt', 'Tişört', 'Tunik']],
  ['bottom', 'Alt', ['Eşofman Altı', 'Etek', 'Jean', 'Kapri', 'Pantolon', 'Şort', 'Tayt']],
  ['outerwear', 'Dış giyim', ['Ceket', 'Mont & Palto', 'Yağmurluk', 'Yelek']],
  ['footwear', 'Ayak giyimi', ['Ayakkabı', 'Bot', 'Sandalet & Terlik']],
  ['bag', 'Çanta', ['Çanta', 'Sırt Çantası']],
  ['jewelry', 'Takı', ['Bileklik', 'Kolye', 'Küpe', 'Takı Seti', 'Yüzük']],
  ['watch', 'Saat', ['Saat']],
  ['eyewear', 'Gözlük', ['Güneş Gözlüğü']],
  ['belt', 'Kemer', ['Kemer']],
  ['headwear', 'Baş aksesuarı', ['Şapka']],
  ['neckwear', 'Boyun aksesuarı', ['Kravat', 'Şal & Fular']],
  ['small_accessory', 'Küçük aksesuar', ['Cüzdan', 'Kol Düğmesi']],
];

// Yalnız açık tip ifadesinde eşit anahtar araması için; serbest metin çıkarımı değil.
export function aliasKey(value) {
  return value.trim().toLocaleLowerCase('tr').normalize('NFD')
    .replace(/\p{M}/gu, '').replaceAll('ı', 'i').replace(/\s+/gu, ' ');
}

// Türkçe yazım/ifade önerileri, katalog sorgu loglarından veya kullanıcı verisinden gelmez.
export const lexicalAliases = [
  ['Jean', 'kot pantolon', 'Açık tip ifadesi; tek başına kot kumaş da anlatabilir.'],
  ['Jean', 'jeans', 'Katalog etiketi Jean için yaygın alternatif yazım.'],
  ['Tişört', 't-shirt', 'Alternatif yazım.'],
  ['Tişört', 'tshirt', 'Alternatif yazım.'],
  ['Sweatshirt', 'sweat shirt', 'Alternatif yazım.'],
  ['Sırt Çantası', 'sırtçantası', 'Boşluksuz yazım.'],
];

export const ambiguousPhrases = [
  ['aksesuar', 'Mağaza bölümü; tek bir katalog tipi değildir.'],
  ['takı', 'Kolye, küpe, bileklik, yüzük veya takı seti olabilir.'],
  ['kot', 'Jean tipi veya kumaş ifadesi olabilir.'],
  ['gözlük', 'Güneş gözlüğü olduğu kesin değil.'],
  ['sandalet', 'Katalog Sandalet & Terlik etiketinde iki alt ifadeyi ayırmıyor.'],
  ['terlik', 'Katalog Sandalet & Terlik etiketinde iki alt ifadeyi ayırmıyor.'],
  ['spor ayakkabı', 'Ayakkabı altında ayrı bir doğrulanmış tip değil.'],
];

// Format çıkarımı katalog tipine bağlıdır; sayılar arasında birim/beden dönüşümü yoktur.
export function sizeFamily(type, size) {
  if (size === 'Standart') return 'standard';
  if (/^(XS|S|M|L|XL|XXL)$/.test(size)) return 'letter';
  if (/^\d+-\d+ Yaş$/.test(size)) return 'child_age';
  if (!/^\d+$/.test(size)) return 'unknown';
  if (['Ayakkabı', 'Bot', 'Sandalet & Terlik'].includes(type)) return 'shoe_number';
  if (['Jean', 'Pantolon'].includes(type)) return 'trouser_number';
  if (type === 'Kemer') return 'belt_number';
  return 'unknown';
}

// Ürün yerleştirme önerisi, katalog olgusu değil. Sadece Pilot / Prompt-C v2.
export const pilot = {
  id: 'dress_shoe_necklace_v1',
  anchor: 'Elbise',
  gender: 'kadin',
  ageGroup: 'yetiskin',
  targets: [['footwear', 'Ayakkabı'], ['jewelry', 'Kolye']],
  provenance: 'Prompt-C-v2-Kivrim.md:7; kapsam: katalogdaki tip/yaş/hedef grup kesişimi',
  confidence: 'catalog_feasibility_only',
};
