// haber-takvimi deposunun görevi (asıl kopya fa-dashboard/yayin). haberler.json'u yeniler.
// Haberler değişmediyse ve kayıt bir günden yeniyse dosyaya dokunmaz. Eksik veri gelirse eski dosya korunur, görev hata verir.
// Günde bir kez resmî tarihleri tamamlar; ekimden sonra gelecek yılı kendi ekler. Kasımda hâlâ eksikse hata verir (GitHub e-posta atar).
const fs = require('fs'), { yeniYil, yaz } = require('./yeniyil');
const DOSYA = __dirname + '/haberler.json';
(async () => {
  const s = new Date(), yil = s.getUTCFullYear(), ay = s.getUTCMonth() + 1; let uyari = '';
  if (s.getUTCHours() < 7) for (const y of ay >= 9 ? [yil, yil + 1] : [yil]) try {
    const { veri, eklenen, sorun } = await yeniYil(y);
    if (eklenen.length) { yaz(veri); console.log(y, 'eklendi:', eklenen.join(', ')); }
    if (sorun.length) console.log(y, 'eksik:', sorun.join(' | '));
    if (y > yil && ay >= 11 && sorun.some(x => !/^(Bütçe|acikis)/.test(x)) && s.getUTCDay() === 1) uyari = `${y} tarihleri eksik: ${sorun.join(' | ')}`; // haftada bir hatırlat
  } catch (e) { console.log(y, e.message); }
  const { uret } = require('./takvim'); // tarihler tamamlandıktan sonra okunur
  let eski = null; try { eski = JSON.parse(fs.readFileSync(DOSYA, 'utf8')); } catch { /* ilk çalıştırma */ }
  const yeni = await uret({ bls: process.env.BLS_API_KEY, bea: process.env.BEA_API_KEY, census: process.env.CENSUS_API_KEY }, s, { eski });
  if (!yeni.tam) throw new Error('Bazı sayılar alınamadı, eski dosya korunuyor.');
  const ayni = eski && JSON.stringify([eski.events, eski.dunya]) === JSON.stringify([yeni.events, yeni.dunya]);
  if (ayni && Date.now() - Date.parse(eski.uretildi) < 20 * 36e5) console.log('Değişiklik yok.');
  else { fs.writeFileSync(DOSYA, JSON.stringify(yeni, null, 1) + '\n'); console.log(`${yeni.events.length} ABD, ${yeni.dunya.events.length} diğer haber yazıldı (${yeni.dunya.kapsam.join(', ')}).`); }
  if (uyari) { console.error(uyari); process.exitCode = 1; }
})().catch(e => { console.error(e.message); process.exit(1); });
