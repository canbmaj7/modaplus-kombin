// bot/server.mjs öneri motorunu buradan yükler. Şu an bot/stilist; başka bir motor hazır olunca yalnızca bu satır değişir.
export { recommend } from '../stilist/index.mjs';
// Oturum adımları (dolap, bütçe onayı, geri al, iki seçenek, ortam değişimi) aynı motorun seçeneklerini kullanır.
export * as stil from '../stilist/tur.mjs';
