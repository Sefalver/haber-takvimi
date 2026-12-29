// kaynaklar.js — ABD haber sayılarını asıl yayımlayan kurumlardan okur (FRED yerine, bkz. docs/appstore/appstore.md).
// Her seri [{ d: '2026-11', v: sayı }] döner, en yenisi başta. Kurum sayfasına değil, yayımladığı veri ucuna gidilir.
// Hazır: BLS (anahtar .env'de), Fed (anahtarsız). BEA ve Census anahtarı yoksa o haberler sayısız görünür. 
// İşsizlik başvurusu, doğalgaz, bütçe ve konuşmalar da anahtarsızdır.
const pdf = require('./pdf');
async function al(url, ayar = {}, ad = new URL(url).hostname, ikili = false) {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { ...ayar, headers: { 'User-Agent': 'economic-calendar-bot/1.0', ...ayar.headers }, signal: AbortSignal.timeout(20000) });
      if (r.ok) return ikili ? Buffer.from(await r.arrayBuffer()) : await r.text();
      if (i >= 2 || (r.status !== 429 && r.status < 500)) throw new Error(`HTTP ${r.status}`);
    } catch (e) { if (i >= 2 || /^HTTP 4(?!29)/.test(e.message)) throw new Error(`${ad}: ${e.message}`); } // adreste anahtar olabilir, loga yazılmaz
    await new Promise(s => setTimeout(s, 1500 * (i + 1)));
  }
}
const oncekiAy = (d, n) => { const [y, m] = d.split('-').map(Number), t = y * 12 + m - 1 - n; return `${Math.floor(t / 12)}-${String(t % 12 + 1).padStart(2, '0')}`; };
// Aylık seviye → açıklanan biçim. Karşılaştırılacak ay eksikse (2025 sonundaki kapanma gibi) o ay atlanır.
const DONUS = { lin: () => 0, chg: () => 1, pch: () => 1, pc1: () => 12 };
function donustur(l, birim) {
  const m = new Map(l.map(x => [x.d, x.v]));
  return l.map(x => {
    const n = DONUS[birim](), o = n ? m.get(oncekiAy(x.d, n)) : 0;
    if (o == null) return null;
    return { d: x.d, v: birim === 'lin' ? x.v : birim === 'chg' ? x.v - o : (x.v / o - 1) * 100 };
  }).filter(Boolean);
}

// ad: [BLS serisi, birim]
const BLS = {
  CES0000000001: ['CES0000000001', 'chg'], LNS14000000: ['LNS14000000', 'lin'], CES0500000003: ['CES0500000003', 'pc1'], JTS000000000000000JOL: ['JTS000000000000000JOL', 'lin'],
  CUSR0000SA0: ['CUSR0000SA0', 'pc1'], CPI_AYLIK: ['CUSR0000SA0', 'pch'], CUSR0000SA0L1E: ['CUSR0000SA0L1E', 'pc1'], CEKIRDEK_AYLIK: ['CUSR0000SA0L1E', 'pch'],
  WPSFD4: ['WPSFD4', 'pch'], CEKIRDEK_UFE: ['WPSFD49104', 'pch'], ITHALAT: ['EIUIR', 'pch'], ECI: ['CIS1010000000000Q', 'lin'], // ECI zaten çeyreklik yüzde olarak yayımlanır
};
async function bls(anahtar, simdi = new Date()) {
  if (!anahtar) throw new Error('BLS_API_KEY yok');
  const y = simdi.getUTCFullYear(), j = JSON.parse(await al('https://api.bls.gov/publicAPI/v2/timeseries/data/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ seriesid: [...new Set(Object.values(BLS).map(x => x[0]))], startyear: String(y - 2), endyear: String(y), registrationkey: anahtar }) }));
  if (j.status !== 'REQUEST_SUCCEEDED') throw new Error('api.bls.gov: ' + j.status);
  const ham = {}, out = {};
  for (const s of j.Results.series) ham[s.seriesID] = s.data.filter(x => /^(M(0\d|1[0-2])|Q0[1-4])$/.test(x.period) && x.value !== '-' && Number.isFinite(+x.value))
    .map(x => ({ d: `${x.year}-${x.period[0] === 'Q' ? 'Q' + x.period[2] : x.period.slice(1)}`, v: +x.value })).sort((a, b) => a.d < b.d ? 1 : -1);
  for (const [ad, [seri, birim]] of Object.entries(BLS)) {
    if (!ham[seri]?.length) throw new Error('api.bls.gov: ' + seri + ' gelmedi');
    out[ad] = donustur(ham[seri], birim);
  }
  return out;
}

// Sanayi üretimi: Fed'in düz metin dosyası. Satır: "B50001" 2026 ocak … aralık
async function sanayi() {
  const t = await al('https://www.federalreserve.gov/releases/g17/ipdisk/ip_sa.txt'), l = [];
  for (const s of t.matchAll(/^"?B50001"?\s+(\d{4})\s+(.+)$/gm)) s[2].trim().split(/\s+/).forEach((v, i) => Number.isFinite(+v) && l.push({ d: `${s[1]}-${String(i + 1).padStart(2, '0')}`, v: +v }));
  if (l.length < 24) throw new Error('federalreserve.gov: sanayi üretimi okunamadı');
  return { B50001: donustur(l.sort((a, b) => a.d < b.d ? 1 : -1), 'pch') };
}
// Fed faizi: hedef aralığın üst sınırı ve yürürlüğe girdiği gün
async function faiz() {
  const t = await al('https://www.federalreserve.gov/monetarypolicy/openmarket.htm'), l = [];
  for (const b of t.split(/<h4>(?=\d{4}<\/h4>)/).slice(1)) for (const s of b.matchAll(/<tr>\s*<td[^>]*>\s*([A-Z][a-z]+ \d{1,2})\s*<\/td>[\s\S]*?(\d+\.\d+)\s*<\/td>\s*<\/tr>/g)) {
    const g = new Date(`${s[1]}, ${b.slice(0, 4)} 12:00 UTC`); if (!isNaN(g)) l.push({ d: g.toISOString().slice(0, 10), v: +s[2] });
  }
  if (!l.length || l.some(x => x.v < 0 || x.v > 25)) throw new Error('federalreserve.gov: faiz okunamadı');
  return { FEDHEDEF: l.sort((a, b) => a.d < b.d ? 1 : -1) };
}
// Karar günü açıklanan faiz, Fed'in basın açıklamasından. Açıklama henüz yoksa null.
const kesir = s => { const m = /^(\d+)(?:-(\d)\/(\d))?$/.exec(s) || /^()(\d)\/(\d)$/.exec(s); return m ? +(m[1] || 0) + (m[2] ? m[2] / m[3] : 0) : NaN; };
function kararOku(html) {
  const t = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[\u2010-\u2015\u2011]|&#82(?:09|11);|&ndash;/g, '-').replace(/\s+/g, ' ');
  const m = /target range for the federal funds rate[^.]{0,60}? (?:at|to) ([\d/-]+) to ([\d/-]+) percent/i.exec(t), v = m && kesir(m[2]);
  if (!(v > 0 && v < 25)) throw new Error('federalreserve.gov: karar metni okunamadı');
  return v;
}
async function karar(gun) {
  try { return kararOku(await al(`https://www.federalreserve.gov/newsevents/pressreleases/monetary${gun.replace(/-/g, '')}a.htm`)); } catch (e) { if (/HTTP 404/.test(e.message)) return null; throw e; }
}

const jsonOku = (t, ad) => { try { return JSON.parse(t); } catch { throw new Error(`${ad}: beklenmeyen yanıt, anahtar geçersiz olabilir`); } };
// BEA: büyüme (çeyreklik, yıllıklandırılmış %) ve çekirdek PCE fiyat endeksi
async function bea(anahtar, simdi = new Date()) {
  const y = simdi.getUTCFullYear(), out = {};
  for (const [ad, tablo, sik, satir, birim] of [['BEA_GDP', 'T10101', 'Q', /^Gross domestic product$/i, 'lin'], ['BEA_PCE', 'T20804', 'M', /^PCE excluding food and energy$/i, 'pc1']]) {
    const j = jsonOku(await al('https://apps.bea.gov/api/data?' + new URLSearchParams({ UserID: anahtar, method: 'GetData', datasetname: 'NIPA', TableName: tablo, Frequency: sik, Year: [y - 2, y - 1, y].join(','), ResultFormat: 'JSON' })), 'apps.bea.gov');
    const r = j.BEAAPI?.Results, d = (Array.isArray(r) ? r[0] : r)?.Data;
    if (!d) throw new Error('apps.bea.gov: ' + tablo + ' okunamadı');
    const l = d.filter(x => satir.test(x.LineDescription.trim())).map(x => ({ d: x.TimePeriod.replace(/^(\d{4})M?(?=\d|Q)/, '$1-'), v: +x.DataValue.replace(/,/g, '') })).filter(x => Number.isFinite(x.v)).sort((a, b) => a.d < b.d ? 1 : -1);
    if (l.length < 4) throw new Error('apps.bea.gov: ' + tablo + ' satırı bulunamadı');
    out[ad] = donustur(l, birim);
    const son = /LastRevised:?\s*([A-Z][a-z]+ \d{1,2}, \d{4})/i.exec(JSON.stringify(j.BEAAPI)); // aynı çeyrek üç kez açıklanır, hangisi olduğunu bu tarih söyler
    if (son && out[ad][0]) out[ad][0].yayin = new Date(son[1] + ' 12:00 UTC').toISOString().slice(0, 10);
  }
  return out;
}
// Census: [ad, veri kümesi, kategori, veri türü, birim]
const CENSUS = [['CENSUS_PERAKENDE', 'marts', '44X72', 'SM', 'pch'], ['CENSUS_INSAAT', 'resconst', 'ASTARTS', 'TOTAL', 'lin'], ['CENSUS_YENIKONUT', 'ressales', 'ASOLD', 'TOTAL', 'lin'], ['CENSUS_DAYANIKLI', 'advm3', 'MDM', 'NO', 'pch'], ['CENSUS_TICARET', 'ftd', 'BOPGS', 'BAL', 'lin']];
async function census(anahtar, simdi = new Date()) {
  const out = {};
  await Promise.all(CENSUS.map(async ([ad, kume, kat, tur, birim]) => {
    const j = jsonOku(await al(`https://api.census.gov/data/timeseries/eits/${kume}?` + new URLSearchParams({ get: 'cell_value,data_type_code,category_code,seasonally_adj,time_slot_id', time: `from ${simdi.getUTCFullYear() - 1}-01`, for: 'us:*', category_code: kat, data_type_code: tur, seasonally_adj: 'yes', key: anahtar })), 'api.census.gov');
    const b = j[0], iv = b.indexOf('cell_value'), it = b.indexOf('time'), l = j.slice(1).map(x => ({ d: x[it], v: +x[iv] })).filter(x => /^\d{4}-\d\d$/.test(x.d) && Number.isFinite(x.v)).sort((x, y) => x.d < y.d ? 1 : -1);
    if (l.length < 3 || new Set(l.map(x => x.d)).size !== l.length) throw new Error('api.census.gov: ' + kume + ' okunamadı');
    out[ad] = donustur(l, birim);
  }));
  return out;
}

// Haftalık işsizlik başvuruları: Çalışma Bakanlığı'nın bülteni (PDF, anahtarsız). Dosya adı açıklama günüdür.
// Bülten hem yeni sayıyı hem önceki haftanın düzeltilmiş sayısını yazar. Bülten henüz yoksa null.
function bultenOku(t) {
  const n = x => x && +x[1].replace(/,/g, '');
  const oku = (bolum, re) => {
    const v = n(re.exec(bolum)), o = n(/previous week's level was revised (?:up|down) (?:by )?[\d,]+ from [\d,]+ to ([\d,]+)/.exec(bolum)) || n(/previous week's (?:un)?revised level of ([\d,]+)/.exec(bolum)) || (/unchanged/.test(bolum) ? v : null);
    if (!(v > 1e4 && v < 2e7)) throw new Error('oui.doleta.gov: bülten okunamadı');
    return { v, onceki: o };
  };
  t = t.replace(/[\u0092\u2019]/g, "'");
  const i = t.indexOf('advance number for seasonally adjusted insured unemployment'), kes = b => b.split(/4-week moving average/)[0];
  if (i < 0) throw new Error('oui.doleta.gov: bülten okunamadı');
  return { ilk: oku(kes(t.slice(0, i)), /advance figure for seasonally adjusted initial claims was ([\d,]+)/), suren: oku(kes(t.slice(i)), /during the week ending \w+ \d+ was ([\d,]+)/) };
}
async function basvuru(gunler) {
  const ilk = [], suren = [];
  await Promise.all(gunler.map(async g => {
    let b; const [y, a, k] = g.split('-');
    try { b = await al(`https://oui.doleta.gov/press/${y}/${a}${k}${y.slice(2)}.pdf`, {}, undefined, true); } catch (e) { if (/HTTP 404/.test(e.message)) return console.log(`[takvim] ${g} işsizlik bülteni henüz yok`); throw e; }
    const x = bultenOku(pdf.metin(b)); ilk.push({ d: g, ...x.ilk }); suren.push({ d: g, ...x.suren });
  }));
  const sirala = l => l.sort((a, b) => a.d < b.d ? 1 : -1);
  return ilk.length ? { BASVURU: sirala(ilk), SUREN: sirala(suren) } : {};
}

// Doğalgaz stoku (EIA): yalnız son haftanın değişimi, milyar fitküp
async function dogalgaz() {
  const j = jsonOku((await al('https://ir.eia.gov/ngs/wngsr.json')).replace(/^\uFEFF/, ''), 'ir.eia.gov'), v = j.series?.find(x => x.name === 'total lower 48 states')?.calculated?.net_change, g = new Date(String(j.release_date).slice(0, 11).trim() + ' 12:00 UTC');
  if (!Number.isFinite(v) || isNaN(g)) throw new Error('ir.eia.gov: doğalgaz stoku okunamadı');
  return { DOGALGAZ: [{ d: g.toISOString().slice(0, 10), v }] };
}

// Bütçe dengesi (Hazine). Kaynak açığı artı yazar, burada açık eksidir.
async function butce() {
  const j = jsonOku(await al('https://api.fiscaldata.treasury.gov/services/api/fiscal_service/v1/accounting/mts/mts_table_1?' + new URLSearchParams({ sort: '-record_date', filter: 'record_type_cd:eq:MTH', fields: 'record_date,classification_desc,current_month_dfct_sur_amt,src_line_nbr', 'page[size]': '100' })), 'api.fiscaldata.treasury.gov');
  const AY = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], son = new Map();
  for (const x of j.data) { const o = son.get(x.record_date); if (x.classification_desc === AY[x.record_date.slice(5, 7) - 1] && (!o || +x.src_line_nbr > +o.src_line_nbr)) son.set(x.record_date, x); } // aynı ay geçen yıl için de yazılı, sonraki satır bu yılınki
  const l = [...son.values()].map(x => ({ d: x.record_date.slice(0, 7), v: -x.current_month_dfct_sur_amt })).filter(x => Number.isFinite(x.v));
  if (l.length < 2) throw new Error('api.fiscaldata.treasury.gov: bütçe okunamadı');
  return { BUTCE: l };
}

// Fed yöneticilerinin konuşmaları: [{ g, saat, title, baskan }]
async function konusmalar() {
  const j = jsonOku((await al('https://www.federalreserve.gov/json/calendar.json')).replace(/^\uFEFF/, ''), 'federalreserve.gov');
  if (!Array.isArray(j.events)) throw new Error('federalreserve.gov: konuşma takvimi okunamadı');
  return j.events.filter(x => x.type === 'Speeches' || x.type === 'Testimony').map(x => {
    const s = /^(\d{1,2}):(\d\d) ([ap])\.m\.$/.exec(String(x.time || '').trim()), k = /- +(Chair(?:man|woman)?|Vice Chair(?: for Supervision)?|Governor) .*?([A-Z][\w'’-]+)\s*$/.exec(x.title || '');
    if (!s || !k || !/^\d{4}-\d\d$/.test(x.month) || !/^\d{1,2}$/.test(x.days)) return null;
    const baskan = /^Chair/.test(k[1]);
    return { g: `${x.month}-${x.days.padStart(2, '0')}`, saat: `${String(s[1] % 12 + (s[3] === 'p' ? 12 : 0)).padStart(2, '0')}:${s[2]}`, baskan, title: `Fed ${baskan ? 'Chair' : k[1].replace(' for Supervision', '')} ${k[2]} ${x.type === 'Testimony' ? 'Testifies' : 'Speaks'}` };
  }).filter(Boolean);
}

// Hepsi birden. Anahtarı olmayan kurum atlanır (hata sayılmaz), ulaşılamayan kurum hatalar'a yazılır.
// haftalar: işsizlik bülteni okunacak geçmiş açıklama günleri.
async function hepsi({ bls: a, bea: b, census: c } = {}, simdi = new Date(), haftalar = []) {
  const seri = {}, hatalar = []; let konusma = [];
  const isler = [sanayi, faiz], yan = [dogalgaz, butce, () => basvuru(haftalar)]; // yan kaynak düşerse dosya yine yenilenir, eski sayılar korunur
  if (a) isler.push(() => bls(a, simdi)); if (b) isler.push(() => bea(b, simdi)); if (c) isler.push(() => census(c, simdi));
  await Promise.all([...isler.map(async f => { try { Object.assign(seri, await f()); } catch (e) { hatalar.push(e.message); } }),
    ...yan.map(async f => { try { Object.assign(seri, await f()); } catch (e) { console.error('[takvim] sayısız devam:', e.message); } }),
    konusmalar().then(x => { konusma = x; }, e => hatalar.push(e.message))]);
  return { seri, hatalar, konusma };
}
module.exports = { al, hepsi, karar, kararOku, bls, bea, census, sanayi, faiz, basvuru, bultenOku, dogalgaz, butce, konusmalar, donustur };
