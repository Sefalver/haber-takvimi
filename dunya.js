// dunya.js — ABD dışı resmî haberler: Avrupa (Eurostat, ECB), İngiltere (ONS, BoE), Kanada (StatCan, BoC).
// Hepsi anahtarsızdır ve kaynak yazılınca ticari kullanıma açıktır. Tarihleri de kurumların kendi takviminden canlı gelir;
// yalnız İngiltere ve Kanada faiz günleri takvim_us.json `merkez` alanındadır.
// BoE'nin yalnız VERİ TABANI açık lisanslıdır (OGL), sitesindeki metinler değil: karar metni oradan okunmaz.
// Japonya ve İsviçre merkez bankaları ticari kullanıma izin vermiyor, Avustralya bakılacak (30 Aralık 2026).
const { al, donustur } = require('./kaynaklar');
const GUN = 864e5, iki = n => String(n).padStart(2, '0'), iso = t => new Date(t).toISOString().slice(0, 10), ekle = (g, n) => iso(Date.parse(g + 'T12:00Z') + n * GUN);
const AYLAR = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const ayNo = s => { const i = AYLAR.findIndex(a => a.slice(0, 3).toLowerCase() === String(s).slice(0, 3).toLowerCase()); return i < 0 ? null : iki(i + 1); };
const ayOnce = (d, n) => { const t = +d.slice(0, 4) * 12 + +d.slice(5, 7) - 1 - n; return `${Math.floor(t / 12)}-${iki(t % 12 + 1)}`; };
const donemOku = s => { const c = /Q([1-4])\/(\d{4})/.exec(s); if (c) return `${c[2]}-Q${c[1]}`; const m = /([A-Z][a-z]+) (\d{4})\s*$/.exec(s), a = m && ayNo(m[1]); return a ? `${m[2]}-${a}` : null; };
const json = (t, ad) => { try { return JSON.parse(t); } catch { throw new Error(ad + ': beklenmeyen yanıt'); } };
const yeni = l => l.filter(x => Number.isFinite(x.v)).sort((a, b) => a.d < b.d ? 1 : -1);
const dolu = (l, ad, n = 2) => { if (!(l?.length >= n)) throw new Error(ad + ' okunamadı'); return l; };

// Yerel saat → ISO (yaz saatini Intl bilir)
function yerel(gun, saat, tz) {
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(new Date(gun + 'T12:00Z'));
  return `${gun}T${saat}:00${p.find(x => x.type === 'timeZoneName').value.replace('GMT', '') || '+00:00'}`;
}

// ---------- Avrupa ----------
const EST = 'https://ec.europa.eu/eurostat/';
async function eurostat(kume, sorgu) {
  const j = json(await al(`${EST}api/dissemination/statistics/1.0/data/${kume}?${sorgu}`), 'Eurostat'), ix = j.dimension?.time?.category?.index || {};
  return dolu(yeni(Object.entries(ix).map(([d, i]) => ({ d, v: j.value?.[i] ?? NaN }))), 'Eurostat ' + kume);
}
// "will be increased to 2.75%, …" / "will remain unchanged at 2.00%, …" → ilk sayı mevduat faizidir
function ecbKarar(html) {
  const t = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/\s+/g, ' ');
  const m = /interest rates on the deposit facility, the main refinancing operations and the marginal lending facility will [^%]{0,60}?(?:to|at) (-?\d+(?:\.\d+)?) ?%/i.exec(t);
  if (!m) throw new Error('ECB: karar metni okunamadı');
  return +m[1];
}
async function avrupa(bas, son, simdi) {
  const aralik = 'lastTimePeriod=6&freq=';
  const [tufe, cek, issiz, gdp, tk, ecbSayfa, ecbSeri] = await Promise.all([
    eurostat('prc_hicp_minr', 'geo=EA&coicop18=TOTAL&unit=RCH_A&' + aralik + 'M'), eurostat('prc_hicp_minr', 'geo=EA&coicop18=TOT_X_NRG_FOOD&unit=RCH_A&' + aralik + 'M'),
    eurostat('une_rt_m', 'geo=EA21&s_adj=SA&age=TOTAL&unit=PC_ACT&sex=T&' + aralik + 'M'), eurostat('namq_10_gdp', 'geo=EA&s_adj=SCA&unit=CLV_PCH_PRE&na_item=B1GQ&' + aralik + 'Q'),
    al(`${EST}o/calendars/eventsJson?` + new URLSearchParams({ theme: 0, category: 0, start: bas + 'T00:00:00Z', end: son + 'T23:59:59Z' })),
    al('https://www.ecb.europa.eu/press/calendars/mgcgc/html/index.en.html'),
    al(`https://data-api.ecb.europa.eu/service/data/FM/D.U2.EUR.4F.KR.DFR.LEV?startPeriod=${ekle(bas, -10)}&format=csvdata`),
  ]);
  const l = [], koy = (g, title, impact, seri, d, f) => l.push({ date: yerel(g, '11:00', 'Europe/Berlin'), title, impact, seri, d, f }); // Eurostat 11:00 Avrupa saatiyle yayımlar
  for (const e of json(tk, 'Eurostat takvimi')) {
    if (!e.euroind) continue;
    const g = String(e.start).slice(0, 10), d = donemOku(String(e.period || ''));
    if (/^Flash estimate inflation euro area/i.test(e.title)) { koy(g, 'CPI Flash Estimate y/y', 'High', tufe, d, 'yuzde1'); koy(g, 'Core CPI Flash Estimate y/y', 'High', cek, d, 'yuzde1'); }
    else if (/^Inflation \(HICP\)/i.test(e.title)) koy(g, 'Final CPI y/y', 'Low', tufe, d, 'yuzde1');
    else if (/^Unemployment/i.test(e.title)) koy(g, 'Unemployment Rate', 'Low', issiz, d, 'yuzde1');
    else if (/^Preliminary flash estimate GDP/i.test(e.title)) koy(g, 'GDP q/q', 'Medium', gdp, d, 'yuzde1');
  }
  const duz = ecbSayfa.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const gunler = [...duz.matchAll(/(\d\d)\/(\d\d)\/(20\d\d) Governing Council of the ECB: monetary policy meeting[^/]*?\(Day 2\)/g)].map(m => `${m[3]}-${m[2]}-${m[1]}`);
  dolu(gunler, 'ECB takvimi', 3);
  const sat = ecbSeri.trim().split(/\r?\n/).map(x => x.split(',')), it = sat[0].indexOf('TIME_PERIOD'), iv = sat[0].indexOf('OBS_VALUE'), faiz = dolu(yeni(sat.slice(1).map(x => ({ d: x[it], v: x[iv] === '' ? NaN : +x[iv] }))), 'ECB faizi');
  // Toplantı günü geçince sayfadan düşer; son kararları basın açıklaması listesi verir.
  const rss = await al('https://www.ecb.europa.eu/rss/press.html'), basin = new Map([...rss.matchAll(/https:\/\/www\.ecb\.europa\.eu\/+press\/pr\/date\/20\d\d\/html\/ecb\.mp(\d\d)(\d\d)(\d\d)~[0-9a-f]+\.en\.html/g)].map(m => [`20${m[1]}-${m[2]}-${m[3]}`, m[0]]));
  for (const g of new Set([...gunler, ...basin.keys()])) if (g >= bas && g <= son) {
    const date = yerel(g, '14:15', 'Europe/Berlin'); let v = null;
    if (Date.parse(date) < simdi && basin.has(g)) v = ecbKarar(await al(basin.get(g)));
    l.push({ date, title: 'ECB Interest Rate Decision', impact: 'High', f: 'yuzde2', gelen: v, onceki: faiz.find(x => x.d <= g)?.v });
  }
  return l;
}

// ---------- İngiltere ----------
const ONS = 'https://www.ons.gov.uk/', AYLIK = s => { const m = /^(\d{4}) ([A-Z]{3})$/.exec(s); return m && ayNo(m[2]) ? `${m[1]}-${ayNo(m[2])}` : null; };
async function ons(yol) {
  const j = json(await al(ONS + yol + '/data'), 'ONS'), c = !j.months?.length;
  return dolu(yeni((c ? j.quarters : j.months).slice(-30).map(x => ({ d: c ? x.date.replace(' ', '-') : AYLIK(x.date), v: x.value === '' ? NaN : +x.value })).filter(x => x.d)), 'ONS ' + yol.split('/').at(-2));
}
async function ingiltere(bas, son, simdi, merkez) {
  const T = 'timeseries/', API = 'https://api.beta.ons.gov.uk/v1/search/releases?';
  const [tufe, cek, issiz, ucret, gsyh, ceyrek, per, ileri, geri, boe] = await Promise.all([
    ons('economy/inflationandpriceindices/' + T + 'd7g7/mm23'), ons('economy/inflationandpriceindices/' + T + 'dko8/mm23'),
    ons('employmentandlabourmarket/peoplenotinwork/unemployment/' + T + 'mgsx/lms'), ons('employmentandlabourmarket/peopleinwork/earningsandworkinghours/' + T + 'kac3/lms'),
    ons('economy/grossdomesticproductgdp/' + T + 'ecyx/mgdp'), ons('economy/grossdomesticproductgdp/' + T + 'ihyq/pn2'), ons('businessindustryandtrade/retailindustry/' + T + 'j5ec/drsi'),
    al(API + 'limit=200&release-type=type-upcoming&sort=release_date_asc'), al(API + 'limit=100&release-type=type-published&sort=release_date_desc'),
    al('https://www.bankofengland.co.uk/boeapps/database/_iadb-fromshowcolumns.asp?' + new URLSearchParams({ 'csv.x': 'yes', Datefrom: `01/${AYLAR[+ayOnce(bas, 1).slice(5) - 1].slice(0, 3)}/${ayOnce(bas, 1).slice(0, 4)}`, Dateto: 'now', SeriesCodes: 'IUDBEDR', CSVF: 'TN', UsingCodes: 'Y', VPD: 'Y', VFD: 'N' })),
  ]);
  const l = [], gor = new Set(), r = [...json(ileri, 'ONS takvimi').releases, ...json(geri, 'ONS takvimi').releases].map(x => x.description);
  dolu(r, 'ONS takvimi', 20);
  for (const x of r) {
    const g = iso(x.release_date), t = x.title.replace(/[;,]/g, ''), d = donemOku(t); // başlıklar "Retail Sales; Great Britain: …" gibi değişken yazılıyor
    if (x.cancelled || g < bas || g > son || !d || /time ?series/i.test(t)) continue;
    const koy = (title, impact, seri, donem, f) => { if (!gor.has(title + g)) { gor.add(title + g); l.push({ date: x.release_date, title, impact, seri, d: donem, f }); } };
    if (/^Consumer price inflation UK:/i.test(t)) { koy('CPI y/y', 'High', tufe, d, 'yuzde1'); koy('Core CPI y/y', 'High', cek, d, 'yuzde1'); }
    else if (/^(UK Labour Market|Labour market overview UK):? [A-Z][a-z]+ \d{4}$/i.test(t)) { koy('Unemployment Rate', 'Medium', issiz, ayOnce(d, 3), 'yuzde1'); koy('Average Earnings Index 3m/y', 'Medium', ucret, ayOnce(d, 2), 'yuzde1'); } // üç aylık ortalama: işsizlik ortadaki, ücret sondaki ayla yazılır
    else if (/^GDP monthly estimate UK:/i.test(t)) koy('GDP m/m', 'Medium', gsyh, d, 'yuzde1');
    else if (/^GDP first quarterly estimate UK:/i.test(t)) koy('GDP q/q', 'Medium', ceyrek, `${d.slice(0, 4)}-Q${Math.ceil(d.slice(5) / 3)}`, 'yuzde1');
    else if (/^Retail sales Great Britain:/i.test(t)) koy('Retail Sales m/m', 'Medium', per, d, 'yuzde1');
  }
  const faiz = dolu(yeni([...boe.matchAll(/^(\d\d) ([A-Z][a-z]{2}) (\d{4}),(-?[\d.]+)\s*$/gm)].map(m => ({ d: `${m[3]}-${ayNo(m[2])}-${m[1]}`, v: +m[4] }))), 'BoE faizi');
  for (const g of merkez.GBP) if (g >= bas && g <= son) l.push({ date: yerel(g, '12:00', 'Europe/London'), title: 'Official Bank Rate', impact: 'High', f: 'yuzde2', gelen: faiz.find(x => x.d === g)?.v, onceki: faiz.find(x => x.d < g)?.v });
  return l;
}

// ---------- Kanada ----------
const VEK = { tufe: 41690973, istihdam: 2062811, issiz: 2062815, gsyh: 65201210, perakende: 1446859483 };
async function kanada(bas, son, simdi, merkez) {
  const NY = 'America/Toronto', [w, tk, boc] = await Promise.all([
    al('https://www150.statcan.gc.ca/t1/wds/rest/getDataFromVectorsAndLatestNPeriods', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.values(VEK).map(vectorId => ({ vectorId, latestN: 18 }))) }),
    al('https://www150.statcan.gc.ca/n1/dai-quo/ssi/homepage/schedule-key_indicators-eng.json'), al(`https://www.bankofcanada.ca/valet/observations/V39079/json?start_date=${ekle(bas, -10)}`),
  ]);
  const m = new Map(json(w, 'StatCan').map(x => [x.object?.vectorId, x.object?.vectorDataPoint])), s = (k, birim) => dolu(donustur(yeni((m.get(VEK[k]) || []).map(p => ({ d: p.refPer.slice(0, 7), v: p.value ?? NaN }))), birim), 'StatCan ' + k);
  const S = { yil: s('tufe', 'pc1'), ay: s('tufe', 'pch'), is: s('istihdam', 'chg'), issiz: s('issiz', 'lin'), gsyh: s('gsyh', 'pch'), per: s('perakende', 'pch') }, l = [];
  for (const e of json(tk, 'StatCan takvimi')) {
    const g = String(e.date).slice(0, 10), d = donemOku(String(e.description || '')); if (g < bas || g > son || !d) continue;
    const koy = (title, impact, seri, f) => l.push({ date: yerel(g, '08:30', NY), title, impact, seri, d, f });
    if (e.title === 'Consumer Price Index') { koy('CPI y/y', 'High', S.yil, 'yuzde1'); koy('CPI m/m', 'Medium', S.ay, 'yuzde1'); }
    else if (e.title === 'Labour Force Survey') { koy('Employment Change', 'High', S.is, 'bin1'); koy('Unemployment Rate', 'High', S.issiz, 'yuzde1'); }
    else if (e.title === 'Gross domestic product by industry') koy('GDP m/m', 'Medium', S.gsyh, 'yuzde1');
    else if (e.title === 'Retail trade') koy('Retail Sales m/m', 'Medium', S.per, 'yuzde1');
  }
  const faiz = dolu(yeni(json(boc, 'BoC').observations.map(x => ({ d: x.d, v: x.V39079?.v ? +x.V39079.v : NaN }))), 'BoC faizi');
  for (const g of merkez.CAD) if (g >= bas && g <= son) l.push({ date: yerel(g, '09:45', NY), title: 'BoC Interest Rate Decision', impact: 'High', f: 'yuzde2', gelen: faiz.findLast(x => x.d > g && x.d <= ekle(g, 5))?.v, onceki: faiz.find(x => x.d <= g)?.v }); // yeni faiz ertesi gün yürürlüğe girer
  return l;
}

const BOLGE = { EUR: avrupa, GBP: ingiltere, CAD: kanada };
// Biri düşerse o bölge son yayımlanan dosyadan sürer, diğerleri ve ABD etkilenmez.
async function uret(BICIM, bas, son, simdi, merkez, eski) {
  const B = { ...BICIM, bin1: v => v.toFixed(1) + 'K' }, events = [], kapsam = [];
  await Promise.all(Object.entries(BOLGE).map(async ([country, f]) => {
    const onceden = (eski?.events || []).filter(e => e.country === country && e.date.slice(0, 10) >= bas), kayitli = new Map(onceden.map(e => [e.title + iso(e.date), e]));
    try {
      const l = await f(bas, son, simdi, merkez), sirada = new Set(), sonD = {}, y = [];
      for (const o of l.sort((a, b) => Date.parse(a.date) - Date.parse(b.date))) {
        const gecti = Date.parse(o.date) <= simdi, e = kayitli.get(o.title + iso(o.date)), bic = v => v == null ? '' : B[o.f](v); let gelen = '', onceki = '';
        if (o.seri) {
          if (gecti) { const x = o.seri.find(z => z.d === o.d), p = o.seri.find(z => z.d < o.d); gelen = bic(x?.v); onceki = bic(p?.v); sonD[o.title] = o.d; }
          // açıklanmış ama sayısı henüz gelmemiş dönem varsa ondan eskisi "önceki" diye yazılmaz
          else if (!sirada.has(o.title) && !(o.seri[0].d < sonD[o.title])) onceki = bic(o.seri[0].v);
        } else { if (gecti) gelen = bic(o.gelen); if (gecti || !sirada.has(o.title)) onceki = bic(o.onceki); }
        if (!gecti) sirada.add(o.title);
        y.push({ title: o.title, country, date: o.date, impact: o.impact, forecast: '', previous: (gecti && e?.previous) || onceki || e?.previous || '', actual: (gecti && e?.actual) || gelen, kiyas: 'onceki' });
      }
      if (!y.length) throw new Error('hiç haber çıkmadı');
      events.push(...y); kapsam.push(country);
    } catch (e) { console.error(`[takvim] ${country}:`, e.message); if (onceden.length) { events.push(...onceden); kapsam.push(country); } }
  }));
  events.sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || a.country.localeCompare(b.country));
  return { kapsam: Object.keys(BOLGE).filter(k => kapsam.includes(k)), events };
}
module.exports = { uret, ecbKarar, avrupa, ingiltere, kanada };
