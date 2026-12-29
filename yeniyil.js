// yeniyil.js — takvim_us.json'a gelecek yılın resmî tarihlerini ekler. Yapay zekâ yok, $0.
// Belgeyi kendi bulur, okur, denetler. Bir tarih bile şüpheliyse o haberi YAZMAZ ve nedenini söyler:
// yanlış tarih, eksik tarihten kötüdür. Elle: node yeniyil.js [yıl]
const fs = require('fs'), path = require('path'), { al } = require('./kaynaklar'), pdf = require('./pdf');
const DOSYA = path.join(__dirname, 'takvim_us.json');
const SAYFA = 'https://www.whitehouse.gov/omb/information-resources/guidance/us-principal-federal-economic-indicators/';
const AYLAR = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const KISA = AYLAR.map(a => a.slice(0, 3).toUpperCase()), iki = n => String(n).padStart(2, '0');
const tarih = (y, a, g) => `${y}-${iki(a)}-${iki(g)}`, gunu = t => new Date(t + 'T12:00Z').getUTCDay(), ekle = (t, n) => new Date(Date.parse(t + 'T12:00Z') + n * 864e5).toISOString().slice(0, 10);

// Resmî tatiller (hafta sonuna gelirse kapanan iş günü)
function tatiller(y) {
  const n = (ay, gun, kac) => { let t = tarih(y, ay, 1); while (gunu(t) !== gun) t = ekle(t, 1); return ekle(t, 7 * (kac - 1)); };
  let anma = tarih(y, 5, 31); while (gunu(anma) !== 1) anma = ekle(anma, -1);
  const kay = t => gunu(t) === 6 ? ekle(t, -1) : gunu(t) === 0 ? ekle(t, 1) : t;
  return [...[[1, 1], [6, 19], [7, 4], [11, 11], [12, 25]].map(([a, g]) => kay(tarih(y, a, g))), n(1, 1, 3), n(2, 1, 3), anma, n(9, 1, 1), n(10, 1, 2), n(11, 4, 4)];
}

// OMB belgesindeki satır adları. Başlığın başı aynen böyle olmalı.
const SATIR = {
  istihdam: 'The Employment Situation', cpi: 'Consumer Price Index', ppi: 'Producer Price Index', gdp: 'Gross Domestic Product', pce: 'Personal Income and Outlays',
  perakende: 'Advance Monthly Sales for Retail', sanayi: 'Industrial Production and Capacity', insaat: 'New Residential Construction', yenikonut: 'New Residential Sales',
  dayanikli: 'Advance Report on Durable Goods', ticaret: 'U.S. International Trade in Goods and Services', ithalat: 'U.S. Import and Export Price', eci: 'Employment Cost Index',
};
const CEYREKLIK = { eci: [1, 4, 7, 10] };

// { id: [ocak..aralık gün numaraları, 0 = yok] }
function pfeiOku(buf, yil) {
  const l = pdf.parcalar(buf), out = {}; let sutun = null, bas = -1;
  if (!l.map(p => p.s).join('').replace(/\s/g, '').toUpperCase().includes('INDICATORSFOR' + yil)) throw new Error(`belge ${yil} yılına ait değil`);
  const tablolar = [];
  l.forEach((p, i) => { if (p.s.trim() === 'JAN') { const s = l.slice(i, i + 12); if (s.every((q, k) => q.s.trim() === KISA[k])) tablolar.push({ i: i + 12, x: s.map(q => q.x) }); } });
  tablolar.forEach((t, k) => {
    sutun = t.x; bas = t.i; const b = l.slice(bas, tablolar[k + 1]?.i ?? l.length), satirlar = new Map();
    for (const p of b) { if (!p.s.trim()) continue; const y = [...satirlar.keys()].find(q => Math.abs(q - p.y) < 3) ?? p.y; satirlar.set(y, [...(satirlar.get(y) || []), p]); }
    const gen = sutun[1] - sutun[0];
    for (const [, s] of satirlar) {
      const ad = s.filter(p => p.x < sutun[0] - gen).sort((a, c) => a.x - c.x).map(p => p.s).join('').replace(/\s+/g, ' ').trim();
      const id = Object.keys(SATIR).find(q => ad.startsWith(SATIR[q])); if (!id) continue;
      const g = Array(12).fill(0);
      for (const p of s) if (/^\d{1,2}$/.test(p.s.trim())) { const u = sutun.map(x => Math.abs(x - p.x)), a = u.indexOf(Math.min(...u)); if (u[a] < gen / 2) { if (g[a]) throw new Error(id + ': aynı aya iki tarih'); g[a] = +p.s; } }
      const v = JSON.stringify(g); if (out[id] && JSON.stringify(out[id]) !== v) throw new Error(id + ': belgede iki farklı satır'); // dış ticaret iki kurumda da yazar
      out[id] = g;
    }
  });
  return out;
}

// Şüpheli tarihi yakala: hafta sonu, resmî tatil, eksik ay, önceki yıldan çok uzak gün
function denetle(id, g, yil, onceki) {
  const T = tatiller(yil), ay = CEYREKLIK[id] || [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  for (let a = 1; a <= 12; a++) {
    const d = g[a - 1]; if (!ay.includes(a)) { if (d) return `${AYLAR[a - 1]} ayında beklenmeyen tarih`; continue; }
    if (!d) return `${AYLAR[a - 1]} eksik`;
    const t = tarih(yil, a, d); if (d > 31 || t.slice(5, 7) !== new Date(t + 'T12:00Z').toISOString().slice(5, 7)) return t + ' geçersiz';
    if ([0, 6].includes(gunu(t))) return t + ' hafta sonu'; if (T.includes(t)) return t + ' resmî tatil';
    if (onceki?.[a - 1] && Math.abs(onceki[a - 1] - d) > 12) return `${t} önceki yıldan çok uzak`;
  }
  return null;
}

function fomcOku(html, yil) {
  const b = html.split(/(?=<h4[^>]*>(?:<a[^>]*>)?\s*\d{4} FOMC Meetings)/).find(x => new RegExp(`^<h4[^>]*>(?:<a[^>]*>)?\\s*${yil} FOMC Meetings`).test(x)); if (!b) return null;
  const l = [];
  for (const m of b.matchAll(/fomc-meeting__month[^>]*>([\s\S]*?)<\/div>[\s\S]*?fomc-meeting__date[^>]*>([\s\S]*?)<\/div>/g)) {
    const duz = s => s.replace(/<[^>]+>/g, '').trim(), ay = duz(m[1]).split('/').pop().slice(0, 3).toUpperCase(), g = /^(\d{1,2})-(\d{1,2})\*?$/.exec(duz(m[2]));
    if (g && KISA.includes(ay)) l.push(tarih(yil, KISA.indexOf(ay) + 1, +g[2])); // karar ikinci gün açıklanır
  }
  if (l.length !== 8 || l.some((t, i) => [0, 6].includes(gunu(t)) || (i && Date.parse(t) - Date.parse(l[i - 1]) < 20 * 864e5))) throw new Error('Fed toplantıları okunamadı (' + l.length + ')');
  return l;
}

// Hazine: her aylık raporun sonunda gelecek raporların tarihleri yazar.
function butceOku(buf, yil) {
  const t = pdf.metin(buf), g = Array(12).fill(0), A = AYLAR.join('|');
  for (const m of t.matchAll(new RegExp(`(?:${A}) \\d{4} ?(${A}) (\\d{1,2}), ${yil}(?!\\d)`, 'g'))) g[AYLAR.indexOf(m[1])] = +m[2];
  return g;
}

function bocOku(html, yil) {
  const t = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' '), b = new RegExp(`interest rate announcements for ${yil} are as follows:((?: \\w+, [A-Z][a-z]+ \\d{1,2}(?!\\d))+)`).exec(t);
  const l = b ? [...b[1].matchAll(/(\w+), ([A-Z][a-z]+) (\d{1,2})/g)].map(m => tarih(yil, AYLAR.indexOf(m[2]) + 1, +m[3])) : [];
  if (l.length !== 8 || l.some((x, i) => [0, 6].includes(gunu(x)) || (i && Date.parse(x) - Date.parse(l[i - 1]) < 20 * 864e5))) throw new Error('günler okunamadı (' + l.length + ')');
  return l;
}

async function yeniYil(yil, { veri = JSON.parse(fs.readFileSync(DOSYA, 'utf8')) } = {}) {
  const eklenen = [], sorun = [], Y = Object.fromEntries(veri.yayinlar.map(y => [y.id, y])), dene = async (ad, f) => { try { await f(); } catch (e) { sorun.push(`${ad}: ${e.message}`); } };
  await Promise.all([
    Object.keys(SATIR).some(id => !Y[id].tarih[yil]) && dene('OMB belgesi', async () => {
      const html = await al(SAYFA), adres = [...html.matchAll(/href="(https:\/\/www\.whitehouse\.gov\/[^"]+\.pdf)"/gi)].map(m => m[1]).filter(u => u.includes(String(yil)) && !u.includes('/' + yil + '/')); // "/2026/10/FY2027-PFEI.pdf": yıl dosya adında
      if (!adres.length) throw new Error(`${yil} belgesi henüz yayımlanmamış`);
      const o = pfeiOku(await al(adres[0], {}, undefined, true), yil);
      for (const id of Object.keys(SATIR)) { const h = o[id] ? denetle(id, o[id], yil, Y[id].tarih[yil - 1]) : 'belgede bulunamadı'; if (h) sorun.push(`${id}: ${h}`); else { Y[id].tarih[yil] = o[id]; eklenen.push(id); } }
      veri._kaynak[yil] = adres[0];
    }),
    !veri.fomc.some(t => t.startsWith(yil + '-')) && dene('Fed', async () => {
      const l = fomcOku(await al('https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm'), yil); if (!l) throw new Error(`${yil} toplantıları henüz yok`);
      veri.fomc.push(...l); eklenen.push('fomc');
    }),
    !veri.merkez.CAD.some(t => t.startsWith(yil + '-')) && dene('Kanada faiz', async () => { // temmuzda duyurulur, adresini sitenin araması verir
      const u = new RegExp(`https://www\\.bankofcanada\\.ca/20\\d\\d/\\d\\d/[a-z0-9-]*${yil}-schedule[a-z0-9-]*/`).exec(await al('https://www.bankofcanada.ca/?s=' + yil + '+schedule+policy+interest+rate+announcements'));
      if (!u) throw new Error(`${yil} günleri henüz yok`);
      veri.merkez.CAD.push(...bocOku(await al(u[0]), yil)); eklenen.push('Kanada faiz');
    }),
    yil > +veri.merkez.GBP.at(-1).slice(0, 4) && sorun.push(`İngiltere faiz: ${yil} günleri takvim_us.json merkez.GBP alanına elle eklenmeli`), // BoE sitesinin metni açık lisanslı değil
    dene('Bütçe', async () => {
      const s = new Date(); s.setUTCDate(1); s.setUTCMonth(s.getUTCMonth() - 1); let b = null; // son rapor bir ya da iki ay geriden gelir
      for (let i = 0; i < 2 && !b; i++, s.setUTCMonth(s.getUTCMonth() - 1)) try { b = await al(`https://fiscaldata.treasury.gov/static-data/published-reports/mts/MonthlyTreasuryStatement_${s.getUTCFullYear()}${iki(s.getUTCMonth() + 1)}.pdf`, {}, undefined, true); } catch (e) { if (!/HTTP 40[34]/.test(e.message)) throw e; }
      if (!b) throw new Error('rapor bulunamadı');
      const g = butceOku(b, yil), T = tatiller(yil), e = Y.butce.tarih[yil] || []; if (g.some((d, i) => d && ([0, 6].includes(gunu(tarih(yil, i + 1, d))) || T.includes(tarih(yil, i + 1, d))))) throw new Error('şüpheli tarih');
      const y = g.map((d, i) => d || e[i] || 0); if (y.some(Boolean) && JSON.stringify(y) !== JSON.stringify(e)) { Y.butce.tarih[yil] = y; eklenen.push('butce'); }
    }),
  ]);
  // Perşembe günü tatilse haftalık haberler çarşambaya, salı ya da çarşamba tatilse doğalgaz cumaya kayar (EIA kuralı).
  for (const t of tatiller(yil)) {
    const g = gunu(t), per = ekle(t, 4 - g);
    if (g === 4) { veri.haftalikKayma[t] ??= ekle(t, -1); Y.dogalgaz.kayma[t] ??= [ekle(t, -1), '12:00']; }
    if (g === 2 || g === 3) Y.dogalgaz.kayma[per] ??= [ekle(per, 1), '10:30'];
  }
  if (!Object.keys(Y.acikis.gunler).some(t => t.startsWith(yil + '-') && t.slice(5) > '02-15')) sorun.push('acikis: BLS sayfası programa kapalı, elle eklenmeli');
  return { veri, eklenen, sorun };
}

function yaz(veri, dosya = DOSYA) {
  const s = JSON.stringify(veri, null, 1).replace(/\[\s+([\d,\s]+?)\s+\]/g, (_, x) => '[' + x.replace(/\s+/g, ' ') + ']').replace(/\{\s+("title"[^{}]*?)\s+\}/g, (_, x) => '{ ' + x.replace(/\s+/g, ' ') + ' }');
  fs.writeFileSync(dosya + '.tmp', s + '\n'); fs.renameSync(dosya + '.tmp', dosya);
}
module.exports = { yeniYil, yaz, pfeiOku, denetle, fomcOku, bocOku, butceOku, tatiller, SATIR };

if (require.main === module) yeniYil(+process.argv[2] || new Date().getUTCFullYear() + 1).then(({ veri, eklenen, sorun }) => {
  if (eklenen.length) yaz(veri); console.log('Eklenen:', eklenen.join(', ') || 'yok'); if (sorun.length) console.log('Eksik:\n  ' + sorun.join('\n  '));
}).catch(e => { console.error(e.message); process.exit(1); });
