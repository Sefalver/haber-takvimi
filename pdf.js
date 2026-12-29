// pdf.js — resmî PDF belgelerinden yazıyı konumuyla okur (bağımlılık yok). Yalnız düz metinli PDF'ler için.
const zlib = require('zlib');

// Sıkıştırılmış metin akışları, belgedeki sırayla. Sayfa içeriği akışlara bölünebilir, bu yüzden birleştirilir.
function akislar(buf) {
  const s = buf.toString('latin1'), l = [];
  for (const m of s.matchAll(/stream\r?\n/g)) {
    const i = m.index + m[0].length, e = s.indexOf('endstream', i);
    try { const t = zlib.inflateSync(buf.subarray(i, e), { finishFlush: zlib.constants.Z_SYNC_FLUSH }).toString('latin1'); if (/T[jJ]/.test(t)) l.push(t); } catch { /* görüntü */ }
  }
  return l.join('\n');
}
const DIZE = String.raw`\((?:\\[\s\S]|[^\\()])*\)`, SAYI = String.raw`-?[\d.]+`;
const coz = s => [...s.matchAll(/\(((?:\\[\s\S]|[^\\()])*)\)/g)].map(y => y[1].replace(/\\([\\()])/g, '$1').replace(/\\(\d{3})/g, (_, k) => String.fromCharCode(parseInt(k, 8)))).join('');

const metin = buf => [...akislar(buf).matchAll(new RegExp(String.raw`\[((?:${DIZE}|[^\]()])*)\]\s*TJ|(${DIZE})\s*Tj`, 'g'))].map(x => coz(x[1] ?? x[2])).join('').replace(/\s+/g, ' ');

// [{ x, y, s }] — metin konumu Tm, Td, TD ve T* ile izlenir.
function parcalar(buf) {
  const re = new RegExp(String.raw`(${SAYI}) (${SAYI}) (${SAYI}) (${SAYI}) (${SAYI}) (${SAYI}) (Tm|cm)\b|(${SAYI}) (${SAYI}) (Td|TD)\b|(${SAYI}) TL\b|(T\*)|\[((?:${DIZE}|[^\]()])*)\]\s*TJ|(${DIZE})\s*Tj|\b(BT)\b`, 'g');
  const l = []; let a = 1, d = 1, x = 0, y = 0, tl = 0;
  for (const m of akislar(buf).replace(/\s+/g, ' ').matchAll(re)) {
    if (m[7] === 'Tm') { a = +m[1]; d = +m[4]; x = +m[5]; y = +m[6]; }
    else if (m[10]) { x += m[8] * a; y += m[9] * d; if (m[10] === 'TD') tl = -m[9]; }
    else if (m[11]) tl = +m[11];
    else if (m[12]) y -= tl * d;
    else if (m[15]) { a = d = 1; x = y = 0; }
    else if (m[7] !== 'cm') l.push({ x, y, s: coz(m[13] ?? m[14]) });
  }
  return l;
}
module.exports = { metin, parcalar };
