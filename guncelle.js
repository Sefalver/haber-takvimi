// haberler.json'u yeniler. Haberler değişmediyse ve kayıt bir günden yeniyse dosyaya dokunmaz.
// Eksik veri gelirse eski dosya korunur ve görev hata verir.
const fs = require('fs'), { uret } = require('./takvim');
const DOSYA = __dirname + '/haberler.json';
(async () => {
  let eski = null; try { eski = JSON.parse(fs.readFileSync(DOSYA, 'utf8')); } catch { /* ilk çalıştırma */ }
  const yeni = await uret(process.env.FRED_API_KEY);
  if (!yeni.tam) throw new Error('Bazı sayılar alınamadı, eski dosya korunuyor.');
  const ayni = eski && JSON.stringify(eski.events) === JSON.stringify(yeni.events);
  if (ayni && Date.now() - Date.parse(eski.uretildi) < 20 * 36e5) return console.log('Değişiklik yok.');
  fs.writeFileSync(DOSYA, JSON.stringify(yeni, null, 1) + '\n');
  console.log(`${yeni.events.length} haber yazıldı.`);
})().catch(e => { console.error(e.message); process.exit(1); });
