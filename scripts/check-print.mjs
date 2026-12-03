/**
 * Measures a built PDF against the editor's acceptance criteria
 * (docs/version4): fonts, boxes, baseline grid, register of facing pages,
 * hyphenation, widows, blank and half-empty pages, image widths.
 *
 *   node scripts/check-print.mjs [file.pdf] [--json out.json] [--verbose]
 *
 * It reads the PDF with poppler (pdffonts, pdfinfo, pdftotext, pdftohtml), so
 * it measures what a press would get, not what the build believes it made.
 * Every finding carries its page, so a claim can be checked by eye.
 */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const flag = (name) => args.includes(name);
const jsonOut = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
const file =
  args.find((a) => a.endsWith('.pdf')) ?? path.join(ROOT, 'public', 'descargas', 'juicio-y-castigo-en-el-chaco-vol-2.pdf');

const MM = 72 / 25.4;
const LH = 13.5;
const BOX_TOP = 42;
const BOX_LINES = 37;
const BOX_H = BOX_LINES * LH;
const BOX_W = 117 * MM;
const GUTTER = 18 * MM;
const OUTER = 13 * MM;
/** A page filled below this share of the text box is reported. */
const MIN_FILL = 0.6;

const run = (cmd, argv) => execFileSync(cmd, argv, { encoding: 'utf8', maxBuffer: 1 << 30 });
const attr = (s, name) => Number(new RegExp(`${name}="([^"]+)"`).exec(s)?.[1]);
const unescape = (s) =>
  s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(n));

// ── Fonts and boxes ─────────────────────────────────────────────────────────
const fonts = run('pdffonts', [file])
  .split('\n')
  .slice(2)
  .filter(Boolean)
  .map((line) => {
    const m = /^(.+?)\s+(Type 3|Type 1C?|CID TrueType|CID Type 0C?(?: \(OT\))?|TrueType(?: \(OT\))?)\s+(\S+)\s+(yes|no)\s+(yes|no)\s+(yes|no)/.exec(line);
    return m ? { name: m[1].trim(), type: m[2], embedded: m[4] === 'yes' } : { name: line.trim(), type: '?', embedded: false };
  });
const info = run('pdfinfo', ['-box', file]);
const boxOf = (name) => (new RegExp(`${name}:\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)`).exec(info) ?? []).slice(1).map(Number);
const trim = boxOf('TrimBox');
const bleed = boxOf('BleedBox');
const media = boxOf('MediaBox');
/** Offset of the trimmed page inside the sheet (a print file carries bleed). */
const OX = trim[0] ?? 0;
const OY = (media[3] ?? 0) - (trim[3] ?? 0);

// ── Text lines ──────────────────────────────────────────────────────────────
const bbox = run('pdftotext', ['-bbox-layout', file, '-']);
const pages = bbox.split(/<page /).slice(1).map((chunk, i) => {
  const lines = [...chunk.matchAll(/<line ([^>]+)>([\s\S]*?)<\/line>/g)].map((m) => {
    const words = [...m[2].matchAll(/<word ([^>]+)>([^<]*)<\/word>/g)].map((w) => ({
      x0: attr(w[1], 'xMin') - OX,
      x1: attr(w[1], 'xMax') - OX,
      text: unescape(w[2]),
    }));
    return {
      x0: attr(m[1], 'xMin') - OX,
      x1: attr(m[1], 'xMax') - OX,
      y0: attr(m[1], 'yMin') - OY,
      y1: attr(m[1], 'yMax') - OY,
      words,
      text: words.map((w) => w.text).join(' '),
    };
  });
  return { n: i + 1, lines, images: [] };
});

// ── Images (position and size on the page) ──────────────────────────────────
const work = mkdtempSync(path.join(tmpdir(), 'check-print-'));
try {
  run('pdftohtml', ['-xml', '-zoom', '1', '-nodrm', '-q', file, path.join(work, 'x')]);
  const xml = readFileSync(path.join(work, 'x.xml'), 'utf8');
  for (const chunk of xml.split(/<page /).slice(1)) {
    const n = attr(chunk, 'number');
    for (const m of chunk.matchAll(/<image ([^>]+)\/>/g)) {
      const img = { x: attr(m[1], 'left') - OX, y: attr(m[1], 'top') - OY, w: attr(m[1], 'width'), h: attr(m[1], 'height') };
      // Logos and rules are not photographs.
      if (img.w > 60 && img.h > 60) pages[n - 1]?.images.push(img);
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}

// ── Body lines: the commonest line height is the running text ───────────────
const heights = new Map();
for (const p of pages) for (const l of p.lines) heights.set((l.y1 - l.y0).toFixed(1), (heights.get((l.y1 - l.y0).toFixed(1)) ?? 0) + 1);
const bodyH = Number([...heights.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
const isBody = (l) => Math.abs(l.y1 - l.y0 - bodyH) < 0.25;
const boxLeft = (n) => (n % 2 === 1 ? GUTTER : OUTER);
const inBox = (l) => l.y1 > BOX_TOP - 2 && l.y0 < BOX_TOP + BOX_H + 2;

// The phase of the grid is read off the book itself: the commonest remainder.
const phases = new Map();
for (const p of pages) for (const l of p.lines.filter(isBody)) {
  const r = (((l.y1 - BOX_TOP) % LH) + LH) % LH;
  phases.set(r.toFixed(1), (phases.get(r.toFixed(1)) ?? 0) + 1);
}
const phase = Number([...phases.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0);
const offGrid = (l) => {
  const r = (((l.y1 - BOX_TOP - phase) % LH) + LH) % LH;
  return Math.min(r, LH - r) > 0.6;
};
const rowOf = (l) => Math.round((l.y1 - BOX_TOP - phase) / LH);

const report = { file: path.relative(ROOT, file), pages: pages.length, findings: {} };
const F = report.findings;

F.fontsType3 = [...new Set(fonts.filter((f) => f.type === 'Type 3').map((f) => f.name.replace(/^[A-Z]{6}\+/, '')))];
F.fontsNotEmbedded = fonts.filter((f) => !f.embedded).map((f) => f.name);
F.fontCount = fonts.length;
F.trimIsA5 = trim.length === 4 && Math.abs(trim[2] - trim[0] - 148 * MM) < 0.6 && Math.abs(trim[3] - trim[1] - 210 * MM) < 0.6;
F.bleedMm = trim.length === 4 && bleed.length === 4 ? Number(((trim[0] - bleed[0]) / MM).toFixed(2)) : 0;
F.pagesMultipleOf16 = pages.length % 16 === 0;

let bodyLines = 0;
F.offGrid = [];
for (const p of pages) for (const l of p.lines.filter(isBody)) {
  bodyLines += 1;
  if (offGrid(l)) F.offGrid.push({ page: p.n, text: l.text.slice(0, 40) });
}
F.bodyLines = bodyLines;

// Register: on a spread, every body line of one page shares a row of the grid
// with the other. With a single grid this is the same test as offGrid, taken
// spread by spread, plus the first row of both pages.
F.spreadsOutOfRegister = [];
for (let i = 1; i + 1 < pages.length; i += 2) {
  const left = pages[i].lines.filter(isBody);
  const right = pages[i + 1].lines.filter(isBody);
  if (!left.length || !right.length) continue;
  if ([...left, ...right].some(offGrid)) F.spreadsOutOfRegister.push(`${i + 1}-${i + 2}`);
}

// Hyphenation: lines ending in a hyphen, runs of three or more, and pages
// whose last line ends in one.
const endsHyphen = (l) => /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][-‐­]$/.test(l.text);
let hyphenated = 0;
F.hyphenRuns = [];
F.pageEndsHyphen = [];
F.hyphenatedProper = [];
for (const p of pages) {
  const body = p.lines.filter((l) => isBody(l) && inBox(l)).sort((a, b) => a.y0 - b.y0);
  let runLen = 0;
  for (const [k, l] of body.entries()) {
    const contiguous = k > 0 && rowOf(l) - rowOf(body[k - 1]) === 1;
    if (endsHyphen(l)) {
      hyphenated += 1;
      runLen = contiguous || runLen === 0 ? runLen + 1 : 1;
      if (runLen === 3) F.hyphenRuns.push({ page: p.n, text: l.text.slice(-28) });
      const last = l.words.at(-1)?.text ?? '';
      // A typed hyphen at the line end is the author's dash, not a cut word.
      if (!/\u2010$/.test(last)) continue;
      if (/^[A-ZÁÉÍÓÚÑ]/.test(last) && l.words.length > 1 && !/[.!?…:]["”»]?$/.test(l.words.at(-2).text)) {
        F.hyphenatedProper.push({ page: p.n, text: last });
      } else if (/\d/.test(last)) F.hyphenatedProper.push({ page: p.n, text: last });
    } else runLen = 0;
  }
  const lastLine = body.at(-1);
  if (lastLine && endsHyphen(lastLine)) F.pageEndsHyphen.push({ page: p.n, text: lastLine.text.slice(-28) });
}
F.hyphenatedLines = hyphenated;

// Paragraph shapes. A line is a paragraph start when the line above ends short
// of the measure; it is a paragraph end when it is itself short.
F.unindented = [];
F.loneLineTop = [];
F.loneLineBottom = [];
for (const p of pages) {
  const left = boxLeft(p.n);
  const body = p.lines.filter((l) => isBody(l) && inBox(l)).sort((a, b) => a.y0 - b.y0);
  const short = (l) => l.x1 < left + BOX_W - 6;
  const indented = (l) => l.x0 > left + 3;
  for (const [k, l] of body.entries()) {
    const prev = body[k - 1];
    if (prev && rowOf(l) - rowOf(prev) === 1 && short(prev) && !indented(prev) === !indented(prev) && !indented(l) && !/^[•\-–—\d]/.test(l.text)) {
      // The previous line closed a paragraph and this one opens flush left.
      if (Math.abs(prev.x0 - left) < 3 || indented(prev)) F.unindented.push({ page: p.n, text: l.text.slice(0, 36) });
    }
  }
  // A single line of a paragraph alone at the head or the foot of the page.
  const first = body[0];
  const second = body[1];
  if (first && second && short(first) && !indented(first) && rowOf(first) === 0 && body.length > 3) {
    F.loneLineTop.push({ page: p.n, text: first.text.slice(0, 36) });
  }
  const last = body.at(-1);
  const before = body.at(-2);
  if (last && before && indented(last) && !short(last) && short(before) && rowOf(last) >= BOX_LINES - 1) {
    F.loneLineBottom.push({ page: p.n, text: last.text.slice(0, 36) });
  }
}

// Occupation of the text box, by rows of the grid that carry something.
F.blankPages = [];
F.underFilled = [];
F.imageOnlyPages = [];
F.mixedImageWidths = [];
for (const p of pages) {
  const used = new Set();
  for (const l of p.lines.filter(inBox)) {
    for (let r = Math.floor((l.y0 - BOX_TOP) / LH); r <= Math.floor((l.y1 - BOX_TOP - 0.5) / LH); r += 1) used.add(r);
  }
  for (const img of p.images) {
    for (let r = Math.floor((img.y - BOX_TOP) / LH); r <= Math.floor((img.y + img.h - BOX_TOP - 0.5) / LH); r += 1) used.add(r);
  }
  const rows = [...used].filter((r) => r >= 0 && r < BOX_LINES).length;
  const fill = rows / BOX_LINES;
  const textLines = p.lines.filter((l) => isBody(l) && inBox(l)).length;
  if (!p.lines.filter(inBox).length && !p.images.length) F.blankPages.push(p.n);
  else if (fill < MIN_FILL) F.underFilled.push({ page: p.n, fill: Number(fill.toFixed(2)), images: p.images.length, textLines });
  if (p.images.length && !textLines) F.imageOnlyPages.push(p.n);
  // Side by side or stacked, the images of a page share one width.
  const widths = p.images.map((i) => i.w);
  if (widths.length > 1 && Math.max(...widths) - Math.min(...widths) > 8) {
    F.mixedImageWidths.push({ page: p.n, widths: widths.map((w) => Math.round(w)) });
  }
}

// Runs of pages that are images only (the "album" the editor objects to).
F.imageRuns = [];
let start = null;
for (const n of [...F.imageOnlyPages, Infinity]) {
  if (start !== null && n !== start.end + 1) {
    if (start.end - start.from + 1 >= 3) F.imageRuns.push(`${start.from}-${start.end}`);
    start = null;
  }
  if (start === null && Number.isFinite(n)) start = { from: n, end: n };
  else if (start) start.end = n;
}

if (jsonOut) writeFileSync(jsonOut, JSON.stringify(report, null, 2));

const list = (items, fmt, max = flag('--verbose') ? 400 : 12) =>
  items.length ? `${items.slice(0, max).map(fmt).join('; ')}${items.length > max ? ` … (+${items.length - max})` : ''}` : '—';
const line = (ok, label, detail) => console.log(`${ok ? '  ok  ' : ' FALLA'}  ${label}${detail ? `: ${detail}` : ''}`);

console.log(`\n${report.file} — ${pages.length} páginas, ${bodyLines} renglones de cuerpo\n`);
console.log('Preimpresión');
line(!F.fontsType3.length, 'Fuentes Type 3', F.fontsType3.length ? F.fontsType3.join(', ') : `0 de ${F.fontCount}`);
line(!F.fontsNotEmbedded.length, 'Fuentes sin incrustar', F.fontsNotEmbedded.join(', ') || '0');
line(F.trimIsA5, 'TrimBox A5');
line(F.bleedMm >= 3, 'Sangrado', `${F.bleedMm} mm`);
line(F.pagesMultipleOf16, 'Total múltiplo de 16', String(pages.length));
console.log('\nRetícula y texto');
line(!F.offGrid.length, 'Renglones fuera de retícula', `${F.offGrid.length} de ${bodyLines}${F.offGrid.length ? ` (${list(F.offGrid, (x) => `p. ${x.page}`)})` : ''}`);
line(!F.spreadsOutOfRegister.length, 'Pliegos fuera de registro', list(F.spreadsOutOfRegister, (x) => x));
line(!F.hyphenRuns.length, 'Tramos de 3+ guiones seguidos', `${F.hyphenRuns.length} (${list(F.hyphenRuns, (x) => `p. ${x.page}`)})`);
line(!F.pageEndsHyphen.length, 'Páginas que terminan en palabra cortada', `${F.pageEndsHyphen.length} (${list(F.pageEndsHyphen, (x) => `p. ${x.page}`)})`);
line(!F.hyphenatedProper.length, 'Nombres propios o cifras cortados', `${F.hyphenatedProper.length} (${list(F.hyphenatedProper, (x) => `p. ${x.page} «${x.text}»`, 8)})`);
console.log(`        Renglones terminados en guion: ${hyphenated} de ${bodyLines} (${((hyphenated / (bodyLines || 1)) * 100).toFixed(1)} %)`);
line(!F.unindented.length, 'Párrafos sin sangría tras otro párrafo', `${F.unindented.length} (${list(F.unindented, (x) => `p. ${x.page}`)})`);
line(!F.loneLineTop.length, 'Renglón suelto al inicio de página', `${F.loneLineTop.length} (${list(F.loneLineTop, (x) => `p. ${x.page}`)})`);
line(!F.loneLineBottom.length, 'Renglón suelto al pie de página', `${F.loneLineBottom.length} (${list(F.loneLineBottom, (x) => `p. ${x.page}`)})`);
console.log('\nCompaginación e imágenes');
console.log(`        Páginas en blanco: ${F.blankPages.length} (${((F.blankPages.length / pages.length) * 100).toFixed(1)} %)`);
console.log(`        Páginas por debajo del ${MIN_FILL * 100} % de la caja: ${F.underFilled.length} (${list(F.underFilled, (x) => `p. ${x.page} ${Math.round(x.fill * 100)} %`)})`);
console.log(`        Páginas solo de imagen: ${F.imageOnlyPages.length}; tramos de 3 o más seguidas: ${list(F.imageRuns, (x) => x)}`);
line(!F.mixedImageWidths.length, 'Anchos de imagen dispares en una página', list(F.mixedImageWidths, (x) => `p. ${x.page} (${x.widths.join(' y ')} pt)`));
console.log('');
