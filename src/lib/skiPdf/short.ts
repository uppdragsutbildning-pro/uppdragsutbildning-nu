// Kortrapporten som PDF: tre sidor (överblick, yrkesroller och kompetensbehov, väg framåt). Gratis för alla som svarar,
// kräver ingen inloggning och ingen extra AI-text utöver den vanliga analysen. Skapas helt i webbläsaren.

import { DIMS, DIM_KEYS, TOTAL_BAND_TEXT, bandFor, dimBandLabel, type Priority } from '../kompetensindexReport';
import { ADVISORY_BOOKING_URL, ADVISORY_LABEL } from '../advisory';
import { INDUSTRY_BENCHMARK_MIN } from '../reportConfig';
import { buildShortReport, type ShortArea } from '../shortReport';
import { COLOR, CONTENT_W, Kit, PAGE, bandBg, bandBorder, bandColor, type RGB } from './kit';
import type { PdfInput } from './pages';

const X = PAGE.mx;
// Helvetica saknar tecknet för ellips: ersätt det.
const plain = (s: string) => s.replace(/…/g, '...');
const PRIORITY: Record<Priority, { color: RGB }> = {
  high: { color: COLOR.red },
  medium: { color: COLOR.yellow },
  low: { color: COLOR.green },
};
const PRIORITY_SV: Record<Priority, string> = { high: 'Hög prioritet', medium: 'Medel prioritet', low: 'Låg prioritet' };

export async function generateShortPdf(inp: PdfInput): Promise<Blob> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const k = new Kit(doc);
  const brand = inp.brandName ?? 'Uppdragsutbildning.nu';
  doc.setProperties({
    title: `Kortrapport, ${inp.result.answers.companyName}`,
    subject: 'Strategiskt kompetensindex, kortrapport',
    creator: brand,
  });

  drawShortReport(k, inp);
  return doc.output('blob');
}

// Ritar de tre sidorna med sidfot. Utbruten från generateShortPdf så att sidorna kan granskas och testas var för sig.
export function drawShortReport(k: Kit, inp: PdfInput) {
  const doc = k.doc;
  const brand = inp.brandName ?? 'Uppdragsutbildning.nu';
  const model = buildShortReport(inp.result, inp.analysis, inp.courseMap);
  page1(k, inp, model);
  page2(k, inp, model);
  page3(k, inp, model);

  const total = doc.getNumberOfPages();
  for (let p = 1; p <= total; p++) {
    doc.setPage(p);
    doc.setDrawColor(...COLOR.border);
    doc.setLineWidth(0.25);
    doc.line(PAGE.mx, PAGE.h - 15, PAGE.w - PAGE.mx, PAGE.h - 15);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...COLOR.muted);
    doc.text(`Strategiskt kompetensindex, kortrapport  ·  ${inp.result.answers.companyName}  ·  ${brand}`, PAGE.mx, PAGE.h - 11, { baseline: 'top' });
    doc.text(`${p} / ${total}`, PAGE.w - PAGE.mx, PAGE.h - 11, { baseline: 'top', align: 'right' });
  }
}

export function shortPdfFileName(company: string, date: Date): string {
  const slug = company.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'rapport';
  return `kortrapport-${slug}-${date.toISOString().slice(0, 10)}.pdf`;
}

type Model = ReturnType<typeof buildShortReport>;

// ── Sida 1: överblick ───────────────────────────────────────────────────

function page1(k: Kit, inp: PdfInput, m: Model) {
  const { scores, answers } = inp.result;
  const { analysis } = inp;
  const band = bandFor(scores.total);
  let y = k.header('Kortrapport  ·  sida 1 av 3', 'Överblick', `${answers.companyName}${answers.industry ? `  ·  ${answers.industry}` : ''}`);

  const gh = 62;
  k.card(X, y, 62, gh, { r: 4 });
  k.gauge(X + 31, y + 34, 22, scores.total);
  k.chip(`${band.label.toUpperCase()} TRYCK`, X + 31 - 15, y + 44, { bg: bandBg(band), color: bandColor(band), border: bandBorder(band), size: 7 });
  const rx = X + 67, rw = CONTENT_W - 67;
  k.card(rx, y, rw, gh, { r: 4 });
  k.text('KORT BEDÖMNING', rx + 6, y + 5, { size: 7.5, bold: true, color: COLOR.accent });
  const th = k.text(analysis.overallAssessment, rx + 6, y + 10.5, { size: 9, w: rw - 12, lineHeight: 1.3 });
  k.text(TOTAL_BAND_TEXT[band.index], rx + 6, y + 10.5 + th + 2, { size: 8, color: COLOR.muted, w: rw - 12, lineHeight: 1.3 });
  y += gh + 5;

  // Fyra dimensioner, alla med samma riktning: högre = större behov.
  k.card(X, y, CONTENT_W, 4 * 9 + 16, { r: 4 });
  k.text('De fyra dimensionerna (högre poäng betyder större behov)', X + 6, y + 5, { size: 9.5, bold: true });
  DIM_KEYS.forEach((d, i) => {
    const ry = y + 14 + i * 9;
    const b = bandFor(scores[d]);
    k.text(DIMS[d].label, X + 6, ry, { size: 8.5 });
    k.bar(X + 66, ry + 0.4, CONTENT_W - 66 - 52, scores[d], bandColor(b), 2.6);
    k.text(`${scores[d]}  ${dimBandLabel(d, scores[d])}`, X + CONTENT_W - 6, ry, { size: 8.5, bold: true, color: bandColor(b), align: 'right' });
  });
  y += 4 * 9 + 16 + 5;

  // Styrka, största risk, första åtgärd
  const bw = (CONTENT_W - 8) / 3;
  const boxes: [string, string, RGB, RGB][] = [
    ['STYRKA', analysis.messages.strength.body, COLOR.green, COLOR.greenBg],
    ['STÖRSTA RISK', analysis.topRisk, COLOR.red, COLOR.redBg],
    ['FÖRSTA ÅTGÄRD', analysis.topAction, COLOR.accent, COLOR.accentDim],
  ];
  const bh = Math.max(...boxes.map(([, t]) => 11 + k.textHeight(k.wrap(t, bw - 8, 8).length, 8, 1.3))) + 4;
  boxes.forEach(([label, text, color, bg], i) => {
    const x = X + i * (bw + 4);
    k.card(x, y, bw, bh, { fill: bg, border: null, r: 3 });
    k.text(label, x + 4, y + 4, { size: 7, bold: true, color });
    k.text(text, x + 4, y + 9, { size: 8, w: bw - 8, lineHeight: 1.3 });
  });
  y += bh + 5;

  k.card(X, y, CONTENT_W, 15, { fill: COLOR.bg, border: COLOR.border, r: 3 });
  k.text('BRANSCHJÄMFÖRELSE', X + 6, y + 4, { size: 7, bold: true, color: COLOR.subtle });
  k.text(`Visas när ${INDUSTRY_BENCHMARK_MIN} företag i er bransch har svarat.`, X + 6, y + 8.5, { size: 8.5, color: COLOR.muted });
}

// ── Sida 2: yrkesroller och kompetensbehov ──────────────────────────────

function areaHeight(k: Kit, a: ShortArea, w: number): number {
  let h = 5 + k.textHeight(k.wrap(a.title, w - 40, 9.5, true).length, 9.5, 1.25);
  if (a.roles.length) h += 1 + k.textHeight(k.wrap(`Berörda roller: ${a.roles.join(', ')}`, w - 10, 7.5).length, 7.5, 1.25);
  if (a.quote) h += 2 + k.textHeight(k.wrap(plain(a.quote), w - 18, 8.5).length, 8.5, 1.3) + 3.2;
  return h + 2 + 7;
}

function page2(k: Kit, inp: PdfInput, m: Model) {
  k.newPage();
  let y = k.header('Kortrapport  ·  sida 2 av 3', 'Yrkesroller och kompetensbehov');

  // Roller i två kolumner
  const roles = m.roles.slice(0, 8);
  const colW = (CONTENT_W - 12 - 6) / 2;
  const rh = (r: { label: string; ssykGroup: string | null }) => 4.2 + (r.ssykGroup ? 3.4 : 0);
  const half = Math.ceil(roles.length / 2);
  const cols = [roles.slice(0, half), roles.slice(half)];
  const rolesH = Math.max(...cols.map((c) => c.reduce((s, r) => s + rh(r) + 1, 0)), 4) + 13;
  k.card(X, y, CONTENT_W, rolesH, { r: 4 });
  k.text('PRIORITERADE YRKESROLLER', X + 6, y + 5, { size: 7.5, bold: true, color: COLOR.accent });
  cols.forEach((c, ci) => {
    let cy = y + 11;
    c.forEach((r) => {
      const x = X + 6 + ci * (colW + 6);
      k.text(r.label, x, cy, { size: 8.5, bold: true, w: colW });
      if (r.ssykGroup) k.text(`SSYK-grupp: ${r.ssykGroup}`, x, cy + 4, { size: 7, color: COLOR.muted, w: colW });
      cy += rh(r) + 1;
    });
  });
  y += rolesH + 5;

  // Kompetensområden: ta bort de sista tills allt ryms på sidan
  const insatsH = 30;
  const limit = PAGE.h - PAGE.bottom - 4 - insatsH - 5;
  let areas = m.areas.slice();
  while (areas.length > 1 && y + areas.reduce((s, a) => s + areaHeight(k, a, CONTENT_W) + 3, 0) > limit) areas = areas.slice(0, -1);

  areas.forEach((a) => {
    const h = areaHeight(k, a, CONTENT_W);
    k.card(X, y, CONTENT_W, h, { r: 3 });
    const pr = PRIORITY[a.priority];
    const tH = k.text(a.title, X + 5, y + 4, { size: 9.5, bold: true, w: CONTENT_W - 40, lineHeight: 1.25 });
    k.text(PRIORITY_SV[a.priority], X + CONTENT_W - 5, y + 4, { size: 7.5, bold: true, color: pr.color, align: 'right' });
    let cy = y + 4 + tH;
    if (a.roles.length) cy += 1 + k.text(`Berörda roller: ${a.roles.join(', ')}`, X + 5, cy + 1, { size: 7.5, color: COLOR.muted, w: CONTENT_W - 10, lineHeight: 1.25 });
    if (a.quote) {
      cy += 2;
      k.fill(COLOR.accent);
      const qh = k.textHeight(k.wrap(plain(a.quote), CONTENT_W - 18, 8.5).length, 8.5, 1.3);
      k.doc.rect(X + 5, cy, 0.9, qh + 3.2, 'F');
      k.text(plain(a.quote), X + 9, cy, { size: 8.5, w: CONTENT_W - 18, lineHeight: 1.3 });
      k.text(`Era egna ord (${a.quoteFrom}), språkligt bearbetade`, X + 9, cy + qh + 0.6, { size: 6.5, color: COLOR.subtle });
      cy += qh + 3.2;
    }
    // Matchad kurs eller »Begär offert«
    const suffix = inp.via ? `?via=${encodeURIComponent(inp.via)}` : '';
    const ly = y + h - 6.5;
    if (a.course) {
      const url = `${inp.origin}${a.course.slug ? `/kurs/${a.course.slug}` : `/training/${a.course.id}`}${suffix}`;
      k.text(plain(`Utbildning: ${a.course.title}${a.course.providerName ? `, ${a.course.providerName}` : ''}`), X + 5, ly, { size: 8, bold: true, color: COLOR.accent, w: CONTENT_W - 10 });
      k.doc.link(X + 5, ly - 0.5, CONTENT_W - 10, 4.5, { url });
    } else {
      const url = `${inp.origin}/efterfraga?q=${encodeURIComponent(a.requestQuery)}${inp.via ? `&via=${encodeURIComponent(inp.via)}` : ''}`;
      k.text('Ingen färdig utbildning matchar: begär offert', X + 5, ly, { size: 8, bold: true, color: COLOR.accent });
      k.doc.link(X + 5, ly - 0.5, 90, 4.5, { url });
    }
    y += h + 3;
  });

  // Önskad insats och upplägg
  y += 2;
  const w2 = (CONTENT_W - 5) / 2;
  [['ÖNSKAD INSATSTYP', m.insatstyp], ['ÖNSKAT UPPLÄGG', m.upplagg]].forEach(([title, list], i) => {
    const x = X + i * (w2 + 5);
    k.card(x, y, w2, insatsH - 4, { r: 3 });
    k.text(String(title), x + 5, y + 4.5, { size: 7.5, bold: true, color: COLOR.accent });
    const text = (list as string[]).join(', ') || 'Inget valt.';
    k.text(text, x + 5, y + 10, { size: 8.5, w: w2 - 10, lineHeight: 1.3, color: (list as string[]).length ? COLOR.fg : COLOR.muted });
  });
}

// ── Sida 3: väg framåt ──────────────────────────────────────────────────

function page3(k: Kit, inp: PdfInput, m: Model) {
  k.newPage();
  let y = k.header('Kortrapport  ·  sida 3 av 3', 'Väg framåt', 'Tre åtgärder i ordning och en plan för de närmaste tolv månaderna.');

  m.actions.forEach((a, i) => {
    const bh = k.textHeight(k.wrap(a.body, CONTENT_W - 22, 8.5).length, 8.5, 1.3);
    const h = 11 + bh;
    k.card(X, y, CONTENT_W, h, { r: 3 });
    k.circleNumber(i + 1, X + 7, y + h / 2, 3.4, COLOR.accent, COLOR.white, 9);
    k.text(a.title, X + 15, y + 4, { size: 10, bold: true, w: CONTENT_W - 22 });
    k.text(a.body, X + 15, y + 9, { size: 8.5, color: COLOR.muted, w: CONTENT_W - 22, lineHeight: 1.3 });
    y += h + 3;
  });
  y += 3;

  // Plan i fyra steg
  const pw = (CONTENT_W - 3 * 3) / 4;
  const ph = Math.max(...m.plan.map((s) => 15 + k.textHeight(k.wrap(s.text, pw - 8, 7.5).length, 7.5, 1.3))) + 3;
  k.text('PLAN FÖR TOLV MÅNADER', X, y, { size: 7.5, bold: true, color: COLOR.accent });
  y += 5;
  m.plan.forEach((s, i) => {
    const x = X + i * (pw + 3);
    k.card(x, y, pw, ph, { r: 3 });
    k.text(s.period, x + 4, y + 4, { size: 7, bold: true, color: COLOR.subtle });
    k.text(s.title, x + 4, y + 8.5, { size: 9, bold: true, w: pw - 8 });
    k.text(s.text, x + 4, y + 14, { size: 7.5, color: COLOR.muted, w: pw - 8, lineHeight: 1.3 });
  });
  y += ph + 8;

  // Knappar som länkar
  const suffix = inp.via ? `?via=${encodeURIComponent(inp.via)}` : '';
  const links: [string, string][] = [
    ['Hitta utbildning', `${inp.origin}/catalog${suffix}`],
    ['Begär offert', `${inp.origin}/efterfraga${suffix}`],
  ];
  if (inp.showAdvisory) links.push([ADVISORY_LABEL, ADVISORY_BOOKING_URL]);
  const lh = 11;
  links.forEach(([label, url]) => {
    k.card(X, y, CONTENT_W, lh, { fill: COLOR.accent, border: null, r: 3 });
    k.text(label, X + 6, y + 3.6, { size: 9.5, bold: true, color: COLOR.white });
    k.text(url.replace(/^https?:\/\//, ''), X + CONTENT_W - 6, y + 3.9, { size: 7.5, color: COLOR.white, align: 'right' });
    k.doc.link(X, y, CONTENT_W, lh, { url });
    y += lh + 3;
  });

  y += 3;
  k.card(X, y, CONTENT_W, 18, { fill: COLOR.accentDim, border: null, r: 3 });
  k.text('Vill ni gå djupare?', X + 6, y + 4, { size: 10, bold: true });
  k.text('Fördjupningsrapporten går igenom varje dimension, risker och möjligheter, prioritering och kompetenser per roll. Öppna den under »Fördjupning« i rapportvyn.', X + 6, y + 9, { size: 8.5, color: COLOR.muted, w: CONTENT_W - 12, lineHeight: 1.3 });
}
