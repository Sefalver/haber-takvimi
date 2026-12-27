// takvim.js — ABD resmî haber takvimi. Tarihler takvim_us.json'dan (Beyaz Saray/OMB ve Fed'in
// yayımladığı takvimler), sayılar FRED API'den gelir. Ücretsiz, yapay zekâ yok.
// "Beklenen" değer YOKTUR (özel şirket verisidir); karşılaştırma ÖNCEKİ değerle yapılır.
// Tek başına da çalışır: `node takvim.js cikti.json` (ileride zamanlanmış görev bunu kullanacak).
const fs = require('fs'), path = require('path');
const VERI = JSON.parse(fs.readFileSync(path.join(__dirname, 'takvim_us.json'), 'utf8'));
const GUN = 864e5, iso = d => d.toISOString().slice(0, 10), ekle = (g, n) => iso(new Date(Date.parse(g + 'T12:00Z') + n * GUN));

// New York saati → ISO. Yaz saatini Intl bilir.
function nyIso(gun, saat) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' }).formatToParts(new Date(gun + 'T15:00Z'));
  return `${gun}T${saat}:00${p.find(x => x.type === 'timeZoneName').value.replace('GMT', '')}`;
}
const ONEM = { High: 0, Medium: 1, Low: 2 };
const eksi = s => s.replace(/^-(0(\.0+)?)(?=\D|$)/, '$1');
const BICIM = {
  yuzde1: v => eksi(v.toFixed(1)) + '%', yuzde2: v => v.toFixed(2) + '%', bin: v => Math.round(v) + 'K', tamBin: v => Math.round(v / 1e3) + 'K',
  milyon: v => (v / 1e3).toFixed(2) + 'M', milyar: v => (v / 1e3).toFixed(1) + 'B',
};

function fred(key) {
  return async (yol, q) => {
    const u = `https://api.stlouisfed.org/fred/${yol}?${new URLSearchParams({ ...q, api_key: key, file_type: 'json' })}`;
    for (let i = 0; ; i++) {
      try {
        const r = await fetch(u, { signal: AbortSignal.timeout(12000) });
        if (r.ok) return await r.json();
        if (i >= 2 || (r.status !== 429 && r.status < 500)) throw new Error(`HTTP ${r.status}`);
      } catch (e) { if (i >= 2 || /^HTTP 4(?!29)/.test(e.message)) throw new Error(`FRED ${yol} ${q.series_id || q.release_id}: ${e.message}`); } // adreste anahtar var, loga yazılmaz
      await new Promise(s => setTimeout(s, 1500 * (i + 1)));
    }
  };
}

// Bir yayının [bas, son] aralığındaki günleri. Yılın resmî listesi yoksa FRED'in gerçek yayın günleri kullanılır.
async function gunler(y, bas, son, api, vintage) {
  const out = new Set();
  if (y.haftalik) {
    for (let g = bas; g <= son; g = ekle(g, 1)) if (new Date(g + 'T12:00Z').getUTCDay() === y.haftalik) out.add(VERI.haftalikKayma[g] || g);
    return [...out].filter(g => g >= '2027' || g > iso(new Date()) || vintage.includes(g)); // 2026'da kaymış günleri ele
  }
  for (const [yil, l] of Object.entries(y.tarih || {})) l.forEach((d, i) => d && out.add(`${yil}-${String(i + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`));
  for (const g of vintage) if (!y.tarih?.[g.slice(0, 4)] && +g.slice(8) >= (y.enErkenGun || 1)) out.add(g);
  if (y.release_id) {
    const r = await api('release/dates', { release_id: y.release_id, include_release_dates_with_no_data: true, sort_order: 'desc', limit: 6, realtime_start: bas, realtime_end: '9999-12-31' });
    for (const d of r.release_dates || []) out.add(d.date);
  }
  return [...out].filter(g => g >= bas && g <= son).sort();
}

const sayi = o => o && o.value !== '.' && Number.isFinite(+o.value) ? { v: +o.value, d: o.date } : null;
async function uret(key, simdi = new Date(), { geri = 10, ileri = 35 } = {}) {
  if (!key) throw new Error('FRED_API_KEY yok');
  const api = fred(key), bugun = iso(simdi), bas = ekle(bugun, -geri), son = ekle(bugun, ileri), events = [], hatalar = [];
  const gozlem = async (o, gun) => ((await api('series/observations', { series_id: o.seri, units: o.units, sort_order: 'desc', limit: 2, ...(gun && { realtime_start: gun, realtime_end: gun }) })).observations || []).map(sayi);
  const olay = (title, impact, gun, saat, previous, actual) => events.push({ title, country: 'USD', date: nyIso(gun, saat), impact, forecast: '', previous: previous || '', actual: actual || '', kiyas: 'onceki' });

  const isler = VERI.yayinlar.flatMap(y => y.olaylar.map(o => async () => {
    const v = (await api('series/vintagedates', { series_id: o.seri, sort_order: 'desc', limit: 12 })).vintage_dates || [], f = BICIM[o.format];
    const gl = await gunler(y, bas, son, api, v), guncel = gl.length ? await gozlem(o) : [];
    const ilk = gl.find(g => Date.parse(nyIso(g, y.saat)) > simdi); // "önceki" yalnız sıradaki açıklama için bilinir
    for (const g of gl) {
      if (g > bugun || Date.parse(nyIso(g, y.saat)) > simdi) { olay(o.title, o.impact, g, y.saat, g === ilk && guncel[0] && f(guncel[0].v)); continue; }
      const i = v.indexOf(g);
      if (i < 0 && y.ayniKalabilir && g < bugun) { const [a] = await gozlem(o, g); if (a) olay(o.title, o.impact, g, y.saat, f(a.v), f(a.v)); continue; } // düzeltme çıkmadı, sayı aynı kaldı
      if (i < 0) { olay(o.title, o.impact, g, y.saat, guncel[0] && g === gl.filter(x => x <= bugun).pop() ? f(guncel[0].v) : ''); continue; } // sayı henüz FRED'e düşmedi
      const [a, b] = await gozlem(o, g), once = v[i + 1] ? (await gozlem(o, v[i + 1]))[0] : null;
      const onceki = a && once && once.d === a.d ? once : b; // aynı dönemin düzeltilmiş açıklaması (GSYH) → önceki tahmin
      olay(o.title, o.impact, g, y.saat, onceki && f(onceki.v), a && f(a.v));
    }
  }));
  isler.push(async () => { // Fed faiz kararı ve üç hafta sonraki tutanaklar
    const l = (await api('series/observations', { series_id: 'DFEDTARU', sort_order: 'desc', limit: 60 })).observations.map(sayi).filter(Boolean), f = BICIM.yuzde2;
    for (const g of VERI.fomc) {
      if (g >= bas && g <= son) {
        const o = l.find(x => x.d <= g), s = l.find(x => x.d === ekle(g, 1));
        olay('Federal Funds Rate', 'High', g, '14:00', o && f(o.v), s && Date.parse(nyIso(g, '14:00')) < simdi ? f(s.v) : '');
      }
      const t = ekle(g, 21); if (t >= bas && t <= son) olay('FOMC Meeting Minutes', 'High', t, '14:00');
    }
  });
  let n = 0; await Promise.all(Array.from({ length: 4 }, async () => { while (n < isler.length) { const i = isler[n++]; try { await i(); } catch (e) { hatalar.push(e.message); } } }));
  if (hatalar.length) console.error('[takvim]', hatalar.join(' | '));
  if (!events.length || hatalar.length > isler.length / 2) throw new Error('takvim üretilemedi');
  events.sort((a, b) => new Date(a.date) - new Date(b.date) || ONEM[a.impact] - ONEM[b.impact] || (a.title < b.title ? -1 : 1));
  const sonYil = Math.max(...Object.keys(VERI.yayinlar[0].tarih).map(Number));
  if (son > `${sonYil}-12-31`) console.error(`[takvim] ${sonYil + 1} tarihleri takvim_us.json'a eklenmeli.`);
  return { surum: 1, uretildi: simdi.toISOString(), kapsam: ['USD'], tam: !hatalar.length, events };
}

// Sunucu için: 3 saatlik disk kaydı. Saati geçmiş ama sayısı gelmemiş haber varsa 10 dakikada bir yenilenir.
let suren = null, sonDeneme = 0;
async function oku(key, dosya) {
  let k = null; try { k = JSON.parse(await fs.promises.readFile(dosya, 'utf8')); } catch { /* kayıt yok */ }
  const yas = k ? Date.now() - Date.parse(k.uretildi) : Infinity;
  const bekleyen = k?.events.some(e => !e.actual && e.title !== 'FOMC Meeting Minutes' && Date.parse(e.date) < Date.now() && Date.parse(e.date) > Date.now() - 2 * GUN);
  if (yas < (bekleyen || (k && !k.tam) ? 10 : 180) * 6e4) return k;
  if (!suren && Date.now() - sonDeneme > 6e4) {
    sonDeneme = Date.now();
    suren = uret(key).then(async y => { await fs.promises.mkdir(path.dirname(dosya), { recursive: true }); await fs.promises.writeFile(dosya + '.tmp', JSON.stringify(y)); await fs.promises.rename(dosya + '.tmp', dosya); return y; })
      .catch(e => { console.error('[takvim]', e.message); return null; }).finally(() => { suren = null; });
  }
  return yas < 10 * GUN ? k : (await suren) || k; // eldeki kaydı hemen ver, yenisi arkada hazırlansın
}
module.exports = { uret, oku, nyIso };

if (require.main === module) {
  const env = fs.existsSync(path.join(__dirname, '.env')) ? fs.readFileSync(path.join(__dirname, '.env'), 'utf8') : '';
  const key = process.env.FRED_API_KEY || (/^FRED_API_KEY=["']?([^"'\s]+)/m.exec(env) || [])[1];
  uret(key).then(y => { const m = JSON.stringify(y, null, 1); if (process.argv[2]) fs.writeFileSync(process.argv[2], m); else console.log(m); }).catch(e => { console.error(e.message); process.exit(1); });
}
