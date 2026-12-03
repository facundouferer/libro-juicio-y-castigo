/**
 * Builds the print-shop PDF from the published A5 PDF.
 *
 * The download stays exactly as it is: A5, RGB, no marks. This is a second
 * file, written under build/ (never published), for the printer:
 *
 *   · every page sits on a larger MediaBox: the A5 trim plus 3 mm of bleed and
 *     10 mm of slug on every side, where the crop marks live;
 *   · TrimBox is the A5 page, BleedBox the trim plus 3 mm;
 *   · crop marks at the four trim corners, outside the bleed, 0.25 pt, in
 *     registration black (100 % of every ink);
 *   · blank courtesy pages are added at the end until the total is a multiple
 *     of 16, the usual signature of an offset press (A5 on a 16-page sheet);
 *   · the file is exported as PDF/X-4 by Ghostscript: every colour converted to
 *     CMYK through the ICC profile of the printing condition, which is embedded
 *     as the output intent;
 *   · the running text is black ink only. Chrome writes every colour as RGB,
 *     and a near-black RGB converts to a four-ink black that blurs small type
 *     on press; neutral colours are rewritten as greys before the conversion,
 *     which Ghostscript maps to the black plate alone.
 *
 * The page content is placed, not scaled. The book has no tinted background and
 * no image runs off the page, so the bleed area is paper white; if a future
 * edition adds full-bleed art it has to extend itself into it.
 *
 *   npm run pdf && npm run pdf:imprenta
 *
 * The printing condition is FOGRA39 (ISO Coated v2, the usual request for
 * coated offset) unless the printer names another:
 *
 *   IMPRENTA_ICC=/path/to/profile.icc IMPRENTA_CONDICION="FOGRA47" npm run pdf:imprenta
 */

import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFNumber, PDFArray, PDFRawStream, cmyk, decodePDFRawStream } from 'pdf-lib';

const ROOT = path.resolve(import.meta.dirname, '..');
const SRC = path.join(ROOT, 'public', 'descargas', 'juicio-y-castigo-en-el-chaco-vol-2.pdf');
const OUT_DIR = path.join(ROOT, 'build', 'imprenta');
const OUT = path.join(OUT_DIR, 'juicio-y-castigo-en-el-chaco-vol-2-imprenta.pdf');
const SHEETS = path.join(OUT_DIR, 'pliego-rgb.pdf');
const TITLE = 'Juicio y Castigo en el Chaco (Vol II) — edición para imprenta';

const MM = 72 / 25.4;
const BLEED = 3 * MM;
const SLUG = 10 * MM;
const MARK_GAP = BLEED + 1 * MM; // marks start 1 mm clear of the bleed
const MARK_LEN = SLUG - MARK_GAP - 1 * MM;
/** Pages per signature the total is rounded up to. */
const SIGNATURE = 16;

/** The printing condition: profile and the name the output intent declares. */
const ICC_URL = 'https://www.color.org/registry/profiles/Coated_Fogra39L_VIGC_300.icc';
const CONDITION = process.env.IMPRENTA_CONDICION ?? 'FOGRA39';

async function outputProfile() {
  if (process.env.IMPRENTA_ICC) return path.resolve(process.env.IMPRENTA_ICC);
  const cached = path.join(ROOT, 'build', 'icc', 'Coated_Fogra39L_VIGC_300.icc');
  if (!existsSync(cached)) {
    await mkdir(path.dirname(cached), { recursive: true });
    const res = await fetch(ICC_URL);
    if (!res.ok) throw new Error(`No se pudo descargar el perfil ICC (${res.status}). Pasá uno con IMPRENTA_ICC=…`);
    const bytes = Buffer.from(await res.arrayBuffer());
    // An ICC profile carries the signature «acsp» at byte 36.
    if (bytes.subarray(36, 40).toString('latin1') !== 'acsp') throw new Error('El archivo descargado no es un perfil ICC.');
    await writeFile(cached, bytes);
  }
  return cached;
}

/**
 * Neutral RGB → grey, in every content stream.
 *
 * `r g b rg` with the three components within a few points of each other is a
 * grey the designer chose by eye, not a colour. Written as `g`, Ghostscript
 * sends it to the black plate alone. The darkest of them — the body text and
 * its relatives — become solid black: a 90 % tint would be screened, and
 * screened 10 pt type loses its edge.
 */
const NEUTRAL_SPREAD = 0.06;
const SOLID_BELOW = 0.2;
const RGB_OP = /(?<![\d.])(\d*\.?\d+) (\d*\.?\d+) (\d*\.?\d+) (rg|RG)(?![A-Za-z])/g;

function neutralsToGrey(pdf) {
  let streams = 0;
  let swaps = 0;
  for (const [ref, obj] of pdf.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const { dict } = obj;
    const subtype = dict.get(PDFName.of('Subtype'))?.toString();
    // Images, fonts and metadata are not page descriptions.
    if (subtype && subtype !== '/Form') continue;
    if (dict.has(PDFName.of('Length1')) || dict.has(PDFName.of('N'))) continue;
    let text;
    try {
      text = Buffer.from(decodePDFRawStream(obj).decode()).toString('latin1');
    } catch {
      continue;
    }
    if (!/ (?:rg|RG)\b/.test(text)) continue;
    let local = 0;
    const next = text.replace(RGB_OP, (match, r, g, b, op) => {
      const [R, G, B] = [Number(r), Number(g), Number(b)];
      if (Math.max(R, G, B) - Math.min(R, G, B) > NEUTRAL_SPREAD) return match;
      const lum = 0.2126 * R + 0.7152 * G + 0.0722 * B;
      local += 1;
      return `${lum < SOLID_BELOW ? 0 : Number(lum.toFixed(3))} ${op === 'rg' ? 'g' : 'G'}`;
    });
    if (!local) continue;
    const data = deflateSync(Buffer.from(next, 'latin1'));
    const copy = dict.clone(pdf.context);
    copy.delete(PDFName.of('DecodeParms'));
    copy.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
    copy.set(PDFName.of('Length'), PDFNumber.of(data.length));
    pdf.context.assign(ref, PDFRawStream.of(copy, data));
    streams += 1;
    swaps += local;
  }
  return { streams, swaps };
}

/** The Ghostscript prefix file that declares the PDF/X-4 output intent. */
const pdfxDef = (icc, trim, bleed) => `%!
<< /PDFXTrimBoxToMediaBoxOffset [${trim} ${trim} ${trim} ${trim}]
   /PDFXBleedBoxToTrimBoxOffset [${bleed} ${bleed} ${bleed} ${bleed}] >> setdistillerparams
[ /GTS_PDFXVersion (PDF/X-4)
  /Title (${TITLE.replace(/[()\\]/g, '\\$&').replace(/—/g, '-')})
  /Trapped /False
/DOCINFO pdfmark
[/_objdef {icc_PDFX} /type /stream /OBJ pdfmark
[{icc_PDFX} << /N 4 >> /PUT pdfmark
[{icc_PDFX} (${icc.replace(/[()\\]/g, '\\$&')}) (r) file /PUT pdfmark
[/_objdef {OutputIntent_PDFX} /type /dict /OBJ pdfmark
[{OutputIntent_PDFX} <<
  /Type /OutputIntent
  /S /GTS_PDFX
  /OutputCondition (Offset comercial)
  /OutputConditionIdentifier (${CONDITION})
  /RegistryName (http://www.color.org)
  /Info (${path.basename(icc)})
  /DestOutputProfile {icc_PDFX}
>> /PUT pdfmark
[{Catalog} << /OutputIntents [ {OutputIntent_PDFX} ] >> /PUT pdfmark
`;

const source = await PDFDocument.load(await readFile(SRC));
const grey = neutralsToGrey(source);
const sourcePages = source.getPages();
const { width: W, height: H } = sourcePages[0].getSize();
const margin = BLEED + SLUG;
const pageW = W + 2 * margin;
const pageH = H + 2 * margin;

const out = await PDFDocument.create();
const embedded = await out.embedPages(sourcePages);
const total = Math.ceil(sourcePages.length / SIGNATURE) * SIGNATURE;

const box = (page, name, x, y, w, h) => {
  const arr = PDFArray.withContext(out.context);
  for (const n of [x, y, x + w, y + h]) arr.push(PDFNumber.of(n));
  page.node.set(PDFName.of(name), arr);
};

for (let i = 0; i < total; i += 1) {
  const page = out.addPage([pageW, pageH]);
  if (embedded[i]) page.drawPage(embedded[i], { x: margin, y: margin, width: W, height: H });

  box(page, 'TrimBox', margin, margin, W, H);
  box(page, 'BleedBox', margin - BLEED, margin - BLEED, W + 2 * BLEED, H + 2 * BLEED);

  const black = cmyk(1, 1, 1, 1);
  const line = (x1, y1, x2, y2) => page.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: 0.25, color: black });
  for (const x of [margin, margin + W]) {
    const dir = x === margin ? -1 : 1;
    for (const y of [margin, margin + H]) {
      const vdir = y === margin ? -1 : 1;
      // horizontal mark, running out from the corner along the trim line
      line(x + dir * MARK_GAP, y, x + dir * (MARK_GAP + MARK_LEN), y);
      // vertical mark
      line(x, y + vdir * MARK_GAP, x, y + vdir * (MARK_GAP + MARK_LEN));
    }
  }
}

out.setTitle(TITLE);
await mkdir(OUT_DIR, { recursive: true });
await writeFile(SHEETS, await out.save({ useObjectStreams: false }));

// ── PDF/X-4 ────────────────────────────────────────────────────────────────
const icc = await outputProfile();
const def = path.join(OUT_DIR, 'intencion-pdfx.ps');
const pt = (n) => n.toFixed(3);
await writeFile(def, pdfxDef(icc, pt(margin), pt(BLEED)), 'latin1');
try {
  execFileSync(
    'gs',
    [
      '-dBATCH', '-dNOPAUSE', '-q', '-dSAFER',
      `--permit-file-read=${icc}`,
      '-sDEVICE=pdfwrite',
      '-dPDFX=4',
      '-dCompatibilityLevel=1.6',
      '-sColorConversionStrategy=CMYK',
      '-sProcessColorModel=DeviceCMYK',
      `-sOutputICCProfile=${icc}`,
      // Photographs keep their pixels: no resampling, high-quality JPEG.
      '-dPDFSETTINGS=/prepress',
      '-dDownsampleColorImages=false',
      '-dDownsampleGrayImages=false',
      '-dDownsampleMonoImages=false',
      '-dEmbedAllFonts=true',
      '-dSubsetFonts=true',
      `-sOutputFile=${OUT}`,
      def,
      SHEETS,
    ],
    { stdio: ['ignore', 'inherit', 'inherit'] },
  );
} catch (error) {
  if (error.code === 'ENOENT') throw new Error('Falta Ghostscript (gs). Instalalo con: brew install ghostscript');
  throw error;
}
await rm(SHEETS, { force: true });

console.log(
  `Imprenta → ${path.relative(ROOT, OUT)}: ${sourcePages.length} páginas + ${total - sourcePages.length} blancas = ${total} (múltiplo de ${SIGNATURE}); ` +
    `hoja ${(pageW / MM).toFixed(0)} × ${(pageH / MM).toFixed(0)} mm, corte A5, sangrado 3 mm`,
);
console.log(
  `PDF/X-4, CMYK con intención de salida ${CONDITION} (${path.basename(icc)}); ` +
    `${grey.swaps} colores neutros pasados a tinta negra en ${grey.streams} flujos.`,
);
