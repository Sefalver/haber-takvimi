// takvim.js — ABD resmî haber takvimi. Tarihler takvim_us.json'dan (Beyaz Saray/OMB ve Fed'in
// yayımladığı takvimler), sayılar asıl kurumlardan gelir (kaynaklar.js). Ücretsiz, yapay zekâ yok.
// "Beklenen" değer YOKTUR (özel şirket verisidir); karşılaştırma ÖNCEKİ değerle yapılır.
// Tek başına da çalışır: `node takvim.js cikti.json` (ileride zamanlanmış görev bunu kullanacak).
const fs = require('fs'), path = require('path'), kaynaklar = require('./kaynaklar'), dunya = require('./dunya');
const VERI = JSON.parse(fs.readFileSync(path.join(__dirname, 'takvim_us.json'), 'utf8'));
const GUN = 864e5, iso = d => d.toISOString().slice(0, 10), ekle = (g, n) => iso(new Date(Date.parse(g + 'T12:00Z') + n * GUN));

// New York saati → ISO. Yaz saatini Intl bilir.
function nyIso(gun, saat) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' }).formatToParts(new Date(gun + 'T15:00Z'));
  return `${gun}T${saat}:00${p.find(x => x.type === 'timeZoneName').value.replace('GMT', '')}`;
}
const sira = e => e.title.replace(/ m\/m$/, ' z'); // aynı haberin yıllığı aylığından önce gelir, ekran ilkini başlık yapar
const ONEM = { High: 0, Medium: 1, Low: 2 };
const eksi = s => s.replace(/^-(0(\.0+)?)$/, '$1'); // yalnız -0 ve -0.0; -0.1'in eksisi kalır
const BICIM = {
  yuzde1: v => eksi(v.toFixed(1)) + '%', yuzde2: v => v.toFixed(2) + '%', bin: v => Math.round(v) + 'K', tamBin: v => Math.round(v / 1e3) + 'K',
  milyon: v => (v / 1e3).toFixed(2) + 'M', milyar: v => (v / 1e3).toFixed(1) + 'B',
  tamMilyon: v => (v / 1e6).toFixed(2) + 'M', dolar: v => (v / 1e9).toFixed(1) + 'B', gaz: v => v + 'B',
};

// Bir yayının [bas, son] aralığındaki günleri: [{ g: gün, d: açıklanan dönem }]
const ayOnce = (g, n) => { const t = +g.slice(0, 4) * 12 + +g.slice(5, 7) - 1 - n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
const ceyrek = g => { const t = +g.slice(0, 4) * 4 + Math.floor((+g.slice(5, 7) - 1) / 3) - 1; return `${Math.floor(t / 4)}-Q${t % 4 + 1}`; };
function gunler(y, bas, son) {
  let l = [];
  if (y.haftalik) { for (let g = bas; g <= son; g = ekle(g, 1)) if (new Date(g + 'T12:00Z').getUTCDay() === y.haftalik) { const k = (y.kayma || VERI.haftalikKayma)[g] || g; l.push(Array.isArray(k) ? { g: k[0], d: k[0], saat: k[1] } : { g: k, d: k }); } }
  else if (y.gunler) l = Object.entries(y.gunler).map(([g, d]) => ({ g, d }));
  else for (const [yil, a] of Object.entries(y.tarih)) a.forEach((n, i) => { if (n) { const g = `${yil}-${String(i + 1).padStart(2, '0')}-${String(n).padStart(2, '0')}`; l.push({ g, d: y.donem === 'ceyrek' ? ceyrek(g) : ayOnce(g, y.donem) }); } });
  return l.filter(x => x.g >= bas && x.g <= son).sort((a, b) => a.g < b.g ? -1 : 1);
}

// eski: son yayımlanan takvim. Açıklanmış haberin ilk sayıları oradan korunur (kurumlar sonradan düzeltir).
async function uret(anahtar, simdi = new Date(), { geri = 10, ileri = 35, eski = null } = {}) {
  const bugun = iso(simdi), bas = ekle(bugun, -geri), son = ekle(bugun, ileri), events = [];
  const { seri, hatalar, konusma = [] } = await kaynaklar.hepsi(anahtar || {}, simdi, gunler({ haftalik: 4 }, bas, bugun).filter(x => Date.parse(nyIso(x.g, '08:30')) < simdi).map(x => x.g));
  const kayitli = new Map((eski?.kaynak === 'resmi' ? eski.events : []).map(e => [e.title + e.date, e]));
  const olay = (title, impact, gun, saat, previous, actual) => {
    const date = nyIso(gun, saat), e = kayitli.get(title + date), gecti = Date.parse(date) < simdi, k = gecti && e;
    events.push({ title, country: 'USD', date, impact, forecast: '', previous: (k && k.previous) || previous || (e && e.previous) || '', actual: (k && k.actual) || actual || '', kiyas: 'onceki' });
  };
  for (const y of VERI.yayinlar) for (const o of y.olaylar) {
    const gl = gunler(y, bas, son), l = seri[o.seri], f = BICIM[o.format], ilk = gl.find(x => Date.parse(nyIso(x.g, x.saat || y.saat)) > simdi);
    for (const x of gl) {
      if (!l) { olay(o.title, o.impact, x.g, x.saat || y.saat); continue; }
      if (Date.parse(nyIso(x.g, x.saat || y.saat)) > simdi) { olay(o.title, o.impact, x.g, x.saat || y.saat, x === ilk && f(l[0].v)); continue; } // "önceki" yalnız sıradaki açıklama için bilinir
      const i = l.findIndex(z => z.d === x.d && (!z.yayin || z.yayin >= x.g)), once = l.find(z => z.d < x.d); // yayin: aynı çeyreğin yeni tahmini henüz gelmediyse gösterme
      olay(o.title, o.impact, x.g, x.saat || y.saat, (i >= 0 && l[i].onceki && f(l[i].onceki)) || (once && f(once.v)), i >= 0 && f(l[i].v));
    }
  }
  const kararlar = VERI.fomc.filter(g => g >= bas && g <= son), f = BICIM.yuzde2;
  for (const g of kararlar) { // Fed faiz kararı
    const o = seri.FEDHEDEF?.find(x => x.d <= g); let a = '';
    if (Date.parse(nyIso(g, '14:00')) < simdi) try { const v = await kaynaklar.karar(g); a = v == null ? '' : f(v); } catch (e) { hatalar.push(e.message); }
    olay('Federal Funds Rate', 'High', g, '14:00', o && f(o.v), a);
  }
  for (const g of VERI.fomc) { const t = ekle(g, 21); if (t >= bas && t <= son) olay('FOMC Meeting Minutes', 'High', t, '14:00'); }
  for (const k of konusma) if (k.g >= bas && k.g <= son) olay(k.title, k.baskan ? 'Medium' : 'Low', k.g, k.saat);
  const dis = await dunya.uret(BICIM, bas, son, simdi, VERI.merkez, eski?.dunya); // ayrı alanda: eski uygulama sürümleri yalnız `events` okur
  if (hatalar.length) console.error('[takvim]', hatalar.join(' | '));
  if (!events.length || !Object.keys(seri).length) throw new Error('takvim üretilemedi');
  events.sort((a, b) => new Date(a.date) - new Date(b.date) || ONEM[a.impact] - ONEM[b.impact] || (sira(a) < sira(b) ? -1 : 1));
  const sonYil = Math.max(...Object.keys(VERI.yayinlar[0].tarih).map(Number));
  if (son > `${sonYil}-12-31`) console.error(`[takvim] ${sonYil + 1} tarihleri takvim_us.json'a eklenmeli.`);
  return { surum: 1, kaynak: 'resmi', uretildi: simdi.toISOString(), kapsam: ['USD'], tam: !hatalar.length, events, dunya: dis };
}

// Sunucu için: 3 saatlik disk kaydı. Saati geçmiş ama sayısı gelmemiş haber varsa 10 dakikada bir yenilenir.
let suren = null, sonDeneme = 0;
async function oku(key, dosya) {
  let k = null; try { k = JSON.parse(await fs.promises.readFile(dosya, 'utf8')); } catch { /* kayıt yok */ }
  const yas = k ? Date.now() - Date.parse(k.uretildi) : Infinity;
  const bekleyen = [...(k?.events || []), ...(k?.dunya?.events || [])].some(e => !e.actual && e.previous && Date.parse(e.date) < Date.now() && Date.parse(e.date) > Date.now() - 2 * GUN);
  if (yas < (bekleyen || (k && !k.tam) ? 10 : 180) * 6e4) return k;
  if (!suren && Date.now() - sonDeneme > 6e4) {
    sonDeneme = Date.now();
    suren = uret(key, new Date(), { eski: k }).then(async y => { await fs.promises.mkdir(path.dirname(dosya), { recursive: true }); await fs.promises.writeFile(dosya + '.tmp', JSON.stringify(y)); await fs.promises.rename(dosya + '.tmp', dosya); return y; })
      .catch(e => { console.error('[takvim]', e.message); return null; }).finally(() => { suren = null; });
  }
  return yas < 10 * GUN ? k : (await suren) || k; // eldeki kaydı hemen ver, yenisi arkada hazırlansın
}
module.exports = { uret, oku, nyIso };

if (require.main === module) {
  const env = fs.existsSync(path.join(__dirname, '.env')) ? fs.readFileSync(path.join(__dirname, '.env'), 'utf8') : '';
  const al = n => process.env[n] || (new RegExp(`^${n}=["']?([^"'\\s]+)`, 'm').exec(env) || [])[1], key = { bls: al('BLS_API_KEY'), bea: al('BEA_API_KEY'), census: al('CENSUS_API_KEY') };
  uret(key).then(y => { const m = JSON.stringify(y, null, 1); if (process.argv[2]) fs.writeFileSync(process.argv[2], m); else console.log(m); }).catch(e => { console.error(e.message); process.exit(1); });
}
