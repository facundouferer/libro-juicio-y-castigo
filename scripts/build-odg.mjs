/**
 * Builds the LibreOffice Draw edition: the whole A5 book as one `.odg`, a page
 * of Draw per page of the book, for retouching the design by hand.
 *
 * It starts where the PDF build ends. `npm run pdf` leaves the print document
 * in build/pdf/libro.html with every figure placed and every courtesy blank
 * written out; this script lays that same document out in Chrome as a column
 * per page (see scripts/lib/odg-extract.mjs), measures where every block
 * landed and writes it down as Draw objects:
 *
 *   · the running text of a page is one text box per stretch of consecutive
 *     paragraphs, so it stays continuous and reflows when it is edited;
 *   · every photograph is a picture of its own, embedded in the file;
 *   · rules and frames are lines and rectangles;
 *   · the folio is a page-number field, so it follows the pages when they are
 *     added, removed or reordered.
 *
 * The file carries everything it needs: the pictures and the two typefaces
 * (Source Sans 3 and Oswald, both under the SIL Open Font License) travel
 * inside it.
 *
 * There are two copies. `npm run odg` writes draw/, the designer's own, which is
 * retouched by hand. With `--imprenta` (part of `npm run libro`) the file goes
 * next to the print-shop PDF, always from the current edition; a copy someone
 * has saved from LibreOffice there is set aside, never overwritten.
 *
 * What is retouched in Draw does not travel back: the site, the PDF and the
 * EPUB are still built from src/. The `.odg` is a branch for the designer.
 */

import { readFile, writeFile, mkdir, rename, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import path from 'node:path';
import JSZip from 'jszip';
import sharp from 'sharp';
import { chromium } from 'playwright-core';
import { extractInPage } from './lib/odg-extract.mjs';
import { PRINT_SHOP_ODG } from './lib/edition.mjs';
import { BOOK } from '../src/lib/site.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORK = path.join(ROOT, 'build', 'pdf');
const FOR_PRINT_SHOP = process.argv.includes('--imprenta');
const OUT = path.join(ROOT, FOR_PRINT_SHOP ? PRINT_SHOP_ODG : 'draw/juicio-y-castigo-en-el-chaco-vol-2.odg');
const OUT_DIR = path.dirname(OUT);
/** Written in the file's metadata; LibreOffice puts its own name when it saves. */
const GENERATOR = 'scripts/build-odg.mjs';

/** The page, in points. The same numbers as src/styles/print.css. */
const MM = 72 / 25.4;
const PAGE_W = 148 * MM;
const PAGE_H = 210 * MM;
const HEAD = 42;
const FOOT = 53.7;
const GUTTER = 18 * MM;
const OUTER = 13 * MM;
const BOX_W_MM = 117;
/**
 * The height of the simulated text box: the printed one (667.03 px), a pixel
 * over 37 baselines. The layout pass of the PDF works a pixel under instead,
 * but at the printed width the full-width photographs come out a fraction
 * taller, and a page that was exactly full would spill onto the next.
 */
const BOX_PX = 667;
/**
 * The width of the text box Chrome really prints, in CSS pixels. It rounds the
 * A5 sheet up to 420 pt (560 px) and the two side margins to whole pixels (68
 * and 49), so the printed box is 443 px wide: 0.8 px more than the 117 mm of
 * the stylesheet. The book is measured at that width, and then every one of
 * its lines breaks where the same line of the PDF breaks.
 */
const PRINT_BOX_PX = 560 - 68 - 49;

/** CSS pixels to points. */
const PT = 72 / 96;
/** The same, across the page: the printed box brought back to its 117 mm. */
const H = PT * (((BOX_W_MM / 25.4) * 96) / PRINT_BOX_PX);
/**
 * How wide LibreOffice sets a line that Chrome sets at 1, by type size in
 * points. It snaps every size to a grid of its own, so the same sentence comes
 * out a third of a percent narrower at 10 pt and a fifth wider at 8.5 pt.
 * Measured on one sentence of Source Sans 3 rendered by LibreOffice 26.8.
 *
 * A paragraph is given exactly the room LibreOffice needs to break it where
 * Chrome did: with more, a syllable too many fits on some lines; with less, a
 * word drops to the next one and the paragraph grows a line.
 */
const LO_MEASURE = {
  7.6: 0.9946, 8: 1.0029, 8.2: 0.9938, 8.4: 0.9981, 8.5: 1.0018, 8.8: 0.9944, 9: 1.0012,
  9.4: 0.9972, 9.5: 0.9976, 10: 0.9967, 10.5: 0.9934, 11: 1.002, 12: 0.9988,
};
/**
 * Taken off every figure above. Found by rendering the whole book with
 * LibreOffice and comparing it with the PDF line by line: the match is best
 * here and falls off on either side.
 */
const LO_BIAS = 0.0005;

const pt = (v) => `${Number(v.toFixed(2))}pt`;
const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const NS = [
  'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"',
  'xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"',
  'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"',
  'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0"',
  'xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0"',
  'xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"',
  'xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0"',
  'xmlns:xlink="http://www.w3.org/1999/xlink"',
  'xmlns:dc="http://purl.org/dc/elements/1.1/"',
  'xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0"',
  'xmlns:loext="urn:org:documentfoundation:names:experimental:office:xmlns:loext:1.0"',
  'office:version="1.3"',
].join(' ');

// ── Typefaces ───────────────────────────────────────────────────────────────

/**
 * Where the static cut of a face lives. LibreOffice does not pick a weight out
 * of an embedded variable font, so Source Sans 3 comes from its static package
 * rather than from the variable one the site and the PDF use; the outlines and
 * the advance widths are the same.
 */
const FONT_FILES = {
  'Source Sans 3': (weight, italic) =>
    `node_modules/@fontsource/source-sans-3/files/source-sans-3-latin-${weight}-${italic ? 'italic' : 'normal'}.woff`,
  Oswald: (weight, italic) => (italic ? null : `node_modules/@fontsource/oswald/files/oswald-latin-${weight}-normal.woff`),
};

/**
 * WOFF to plain TrueType. A WOFF is the same tables, each deflated on its own,
 * behind a different directory; LibreOffice only reads the bare font.
 */
function woffToTtf(woff) {
  if (woff.toString('latin1', 0, 4) !== 'wOFF') throw new Error('No es un archivo WOFF');
  const count = woff.readUInt16BE(12);
  const tables = [];
  for (let i = 0; i < count; i += 1) {
    const at = 44 + i * 20;
    const offset = woff.readUInt32BE(at + 4);
    const packed = woff.readUInt32BE(at + 8);
    const length = woff.readUInt32BE(at + 12);
    const raw = woff.subarray(offset, offset + packed);
    tables.push({
      tag: woff.subarray(at, at + 4),
      checksum: woff.readUInt32BE(at + 16),
      data: packed < length ? inflateSync(raw) : raw,
    });
  }

  const head = Buffer.alloc(12 + count * 16);
  const power = 2 ** Math.floor(Math.log2(count));
  woff.copy(head, 0, 4, 8);
  head.writeUInt16BE(count, 4);
  head.writeUInt16BE(power * 16, 6);
  head.writeUInt16BE(Math.log2(power), 8);
  head.writeUInt16BE(count * 16 - power * 16, 10);

  const body = [];
  let offset = head.length;
  tables.forEach((table, i) => {
    const at = 12 + i * 16;
    table.tag.copy(head, at);
    head.writeUInt32BE(table.checksum, at + 4);
    head.writeUInt32BE(offset, at + 8);
    head.writeUInt32BE(table.data.length, at + 12);
    const padded = Buffer.alloc(Math.ceil(table.data.length / 4) * 4);
    table.data.copy(padded);
    body.push(padded);
    offset += padded.length;
  });
  return Buffer.concat([head, ...body]);
}

/**
 * The face LibreOffice has to be asked for. It knows four cuts of a family —
 * regular, bold, italic, bold italic — and sets any other weight in bold, so
 * a semi-bold is a family of its own («Oswald SemiBold»), as its file names it.
 */
const CUTS = { 500: 'Medium', 600: 'SemiBold' };
function faceOf(s) {
  const cut = CUTS[s.weight];
  return {
    family: cut ? `${s.font} ${cut}` : s.font,
    bold: !cut && s.weight >= 600,
    italic: s.italic,
    file: FONT_FILES[s.font]?.(cut || s.weight < 600 ? (cut ? s.weight : 400) : 700, s.italic),
  };
}

// ── Reading the book out of Chrome ──────────────────────────────────────────

async function measure() {
  const source = path.join(WORK, 'libro.html');
  if (!existsSync(source)) {
    throw new Error('Falta el documento de impresión. Corré primero: npm run pdf');
  }

  // The same trick as the layout pass of the PDF: a container one text box wide
  // and tall, whose columns stand in for pages. Chrome ignores a page break
  // inside a multi-column box, so the forced ones become column breaks.
  const html = (await readFile(source, 'utf8'))
    .replace(/(break-(?:before|after)):\s*page\b/g, '$1: column')
    .replace(/page-break-(before|after):\s*always/g, 'break-$1: column')
    .replace(
      '</head>',
      `<style>
  #sim { width: ${PRINT_BOX_PX}px; height: ${BOX_PX}px; column-width: ${PRINT_BOX_PX}px; column-gap: 0; column-fill: auto; }
  #sim > :first-child { break-before: auto !important; }
</style></head>`,
    )
    .replace('<body>', '<body><div id="sim">')
    .replace('</body>', '</div></body>');

  // Next to the print document, so its relative `img/…` references resolve.
  const scratch = path.join(WORK, 'odg.html');
  await writeFile(scratch, html, 'utf8');

  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    const page = await browser.newPage({ viewport: { width: 700, height: 900 } });
    await page.emulateMedia({ media: 'print' });
    await page.goto(`file://${scratch}`, { waitUntil: 'load', timeout: 180_000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.evaluate(async () => {
      await Promise.all(
        [...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => (i.onload = i.onerror = r))),
      );
    });
    return await page.evaluate(extractInPage);
  } finally {
    await browser.close();
  }
}

// ── From measurements to Draw objects ───────────────────────────────────────

/** Automatic styles, named as they are first asked for. */
class Styles {
  constructor(prefix, family, render) {
    Object.assign(this, { prefix, family, render, names: new Map() });
  }

  name(...args) {
    const body = this.render(...args);
    if (!this.names.has(body)) this.names.set(body, `${this.prefix}${this.names.size + 1}`);
    return this.names.get(body);
  }

  toString() {
    return [...this.names]
      .map(([body, name]) => `<style:style style:name="${name}" style:family="${this.family}">${body}</style:style>`)
      .join('');
  }
}

const usedFaces = new Map();

/** The character properties of a run. Hyphenation is off: the text carries its own soft hyphens. */
function textProps(s) {
  const face = faceOf(s);
  usedFaces.set(`${face.family}|${face.bold}|${face.italic}`, face);
  return [
    '<style:text-properties',
    ` style:font-name="${xml(face.family)}" fo:font-size="${pt(s.size * PT)}"`,
    ` fo:font-weight="${face.bold ? 'bold' : 'normal'}" fo:font-style="${face.italic ? 'italic' : 'normal'}"`,
    ` fo:color="${s.color}" fo:letter-spacing="${s.spacing ? pt(s.spacing * PT) : 'normal'}"`,
    // One attribute, never both: LibreOffice keeps capitals and small capitals
    // in a single property, and whichever comes last resets the other.
    s.upper ? ' fo:text-transform="uppercase"' : s.smallCaps ? ' fo:font-variant="small-caps"' : ' fo:text-transform="none"',
    ' style:letter-kerning="true" fo:language="es" fo:country="AR" fo:hyphenate="false"/>',
  ].join('');
}

const spanStyles = new Styles('T', 'text', textProps);
const paraStyles = new Styles('P', 'paragraph', (p) => {
  // The indent of an entry of the contents page is a tab of its own, not a
  // margin: LibreOffice will not set a tab stop past the measure less the
  // margin, and the folios of the indented entries would fall short.
  const tab = p.tab
    ? `<style:tab-stops>${p.tab.indent ? `<style:tab-stop style:position="${pt(p.tab.indent)}"/>` : ''}<style:tab-stop style:position="${pt(p.tab.at)}" style:type="right"${
        p.tab.leader ? ` style:leader-style="dotted" style:leader-text="${xml(p.tab.leader)}"` : ''
      }/></style:tab-stops>`
    : '';
  return [
    `<style:paragraph-properties fo:text-align="${p.align}" fo:line-height="${pt(p.lh)}"`,
    ` fo:margin-top="${pt(p.top)}" fo:margin-bottom="0pt" fo:margin-left="${pt(p.left)}" fo:margin-right="${pt(p.right)}"`,
    ` fo:text-indent="${pt(p.indent)}">${tab}</style:paragraph-properties>`,
    textProps(p.base),
  ].join('');
});
const lineStyles = new Styles('L', 'graphic', (width, color) =>
  `<style:graphic-properties draw:stroke="solid" svg:stroke-width="${pt(width)}" svg:stroke-color="${color}" draw:fill="none"/>`,
);
const rectStyles = new Styles('R', 'graphic', (r) =>
  r.fill
    ? `<style:graphic-properties draw:stroke="none" draw:fill="solid" draw:fill-color="${r.fill}"/>`
    : `<style:graphic-properties draw:stroke="solid" svg:stroke-width="${pt(r.width * PT)}" svg:stroke-color="${r.stroke}" draw:fill="none"/>`,
);

const box = (x, y, w, h) => `svg:x="${pt(x)}" svg:y="${pt(y)}" svg:width="${pt(w)}" svg:height="${pt(h)}"`;

/**
 * How far LibreOffice sets a baseline below where Chrome does. With a fixed
 * line height Chrome centres the type in the line (half the leading above,
 * half below) and LibreOffice puts all of the leading above it, so its
 * baseline sits half a leading lower. The paragraph is raised by as much.
 */
const drop = (p) => ((p.lh - p.asc - p.desc) / 2) * PT;

/** The room a block of text needs across the page, in points. */
function room(block) {
  // Lines that do not run to the measure keep the width Chrome gave them.
  if (block.tab || block.align === 'end' || block.align === 'center') return block.w * H;
  const measure = LO_MEASURE[Number((block.base.size * PT).toFixed(1))];
  return measure ? block.w * PT * (measure - LO_BIAS) : block.w * H;
}

/** A stretch of text blocks, stacked into one text box. */
function textBox(group, ox, oy) {
  const left = Math.min(...group.map((b) => b.x));
  const width = Math.max(...group.map((b) => (b.x - left) * H + room(b)));
  const first = group[0];
  const last = group.at(-1);
  let cursor = first.y;
  let lifted = 0;

  const paragraphs = group.flatMap((block) => {
    const shift = drop(block);
    return block.paras.map((para, i) => {
      // Space above: what Chrome left between the two blocks, corrected by the
      // difference in how far each one is raised.
      const gap = i === 0 ? Math.max(0, (block.y - cursor) * PT - shift + lifted) : 0;
      if (i === 0) {
        cursor = block.y + block.h;
        lifted = shift;
      }
      const style = paraStyles.name({
        align: block.align,
        lh: block.lh * PT,
        top: block === first ? 0 : gap,
        left: (block.x - left) * H,
        right: width - (block.x - left) * H - room(block),
        indent: i === 0 ? block.indent * PT : 0,
        base: block.base,
        tab: block.tab ? { at: (block.x + block.w - left) * H, indent: block.tab.indent * H, leader: block.tab.leader } : null,
      });
      const baseKey = textProps(block.base);
      const runs = para.runs
        .map((run) => {
          if (run.tab) return '<text:tab/>';
          const props = textProps(run.style);
          return props === baseKey
            ? xml(run.text)
            : `<text:span text:style-name="${spanStyles.name(run.style)}">${xml(run.text)}</text:span>`;
        })
        .join('');
      // A manual break after the last line makes LibreOffice justify it too.
      const tail = block.stretchLast && i === block.paras.length - 1 ? '<text:line-break/>' : '';
      return `<text:p text:style-name="${style}">${runs}${tail}</text:p>`;
    });
  });

  const y = oy + first.y * PT - drop(first);
  const h = (last.y + last.h - first.y) * PT;
  return `<draw:frame draw:style-name="gText" draw:layer="layout" ${box(ox + left * H, y, width, h)}><draw:text-box>${paragraphs.join('')}</draw:text-box></draw:frame>`;
}

/** One page of the book as the body of a `draw:page`. */
function drawPage(items, ox, oy, pictures) {
  const out = [];
  /** The open text box of each group; a picture closes them all. */
  const open = new Map();
  const groups = [];

  for (const item of items) {
    if (item.type === 'text') {
      const group = open.get(item.group);
      const tail = group?.at(-1);
      if (tail && item.y >= tail.y + tail.h - 1) {
        group.push(item);
      } else {
        const fresh = [item];
        open.set(item.group, fresh);
        groups.push(fresh);
        out.push(fresh);
      }
    } else if (item.type === 'image') {
      open.clear();
      const name = pictures.get(item.src);
      out.push(
        `<draw:frame draw:style-name="gImage" draw:name="${xml(path.parse(name).name)}" draw:layer="layout" ${box(ox + item.x * H, oy + item.y * PT, item.w * H, item.h * H)}>` +
          `<draw:image xlink:href="Pictures/${xml(name)}" xlink:type="simple" xlink:show="embed" xlink:actuate="onLoad"/>` +
          (item.alt ? `<svg:title>${xml(item.alt)}</svg:title>` : '') +
          '</draw:frame>',
      );
    } else if (item.type === 'line') {
      out.push(
        `<draw:line draw:style-name="${lineStyles.name(item.width * PT, item.color)}" draw:layer="layout" svg:x1="${pt(ox + item.x1 * H)}" svg:y1="${pt(oy + item.y1 * PT)}" svg:x2="${pt(ox + item.x2 * H)}" svg:y2="${pt(oy + item.y2 * PT)}"/>`,
      );
    } else if (item.type === 'rect') {
      out.push(
        `<draw:rect draw:style-name="${rectStyles.name(item)}" draw:layer="layout" ${box(ox + item.x * H, oy + item.y * PT, item.w * H, item.h * PT)}/>`,
      );
    }
  }

  return {
    body: out.map((entry) => (Array.isArray(entry) ? textBox(entry, ox, oy) : entry)).join(''),
    textBoxes: groups.length,
  };
}

// ── The package ─────────────────────────────────────────────────────────────

const GRAPHIC_STYLES = [
  '<style:style style:name="gText" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"',
  ' draw:textarea-vertical-align="top" draw:textarea-horizontal-align="justify" draw:auto-grow-height="true" draw:auto-grow-width="false"',
  ' fo:padding-top="0pt" fo:padding-bottom="0pt" fo:padding-left="0pt" fo:padding-right="0pt" fo:wrap-option="wrap"/></style:style>',
  '<style:style style:name="gImage" style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/></style:style>',
].join('');

/**
 * The folio the PDF stamps: 8 pt Source Sans 3, centred on the text box, its
 * line 28.5 pt off the foot (2 pt less here, which is where
 * LibreOffice sets the same baseline). It is a page-number field, so it follows the
 * pages when they are added, removed or reordered. It sits on every numbered
 * page rather than on the master: LibreOffice 26.8 does not always print a
 * field that lives on a master page.
 */
const FOLIO_STYLE =
  '<style:style style:name="Pfolio" style:family="paragraph"><style:paragraph-properties fo:text-align="center"/><style:text-properties style:font-name="Source Sans 3" fo:font-size="8pt" fo:font-weight="normal" fo:font-style="normal" fo:color="#575c63"/></style:style>';
function folio(left) {
  return (
    `<draw:frame draw:style-name="gText" draw:name="Folio" draw:layer="layout" ${box(left, PAGE_H - 30.57, BOX_W_MM * MM, 10)}>` +
    '<draw:text-box><text:p text:style-name="Pfolio"><text:page-number>&lt;número&gt;</text:page-number></text:p></draw:text-box></draw:frame>'
  );
}

function stylesXml(fontDecls) {
  const layout = (name, left, right) =>
    `<style:page-layout style:name="${name}"><style:page-layout-properties fo:page-width="148mm" fo:page-height="210mm" style:print-orientation="portrait" fo:margin-top="${pt(HEAD)}" fo:margin-bottom="${pt(FOOT)}" fo:margin-left="${pt(left)}" fo:margin-right="${pt(right)}"/></style:page-layout>`;
  const master = (name, layoutName) =>
    `<style:master-page style:name="${name}" style:page-layout-name="${layoutName}" draw:style-name="Mdp"/>`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles ${NS}>${fontDecls}
<office:styles>
<style:default-style style:family="graphic"><style:graphic-properties draw:stroke="none" draw:fill="none"/><style:text-properties style:font-name="Source Sans 3" fo:font-size="10pt" fo:language="es" fo:country="AR" style:letter-kerning="true"/></style:default-style>
<style:style style:name="standard" style:family="graphic"/>
</office:styles>
<office:automatic-styles>
${layout('PMrecto', GUTTER, OUTER)}${layout('PMverso', OUTER, GUTTER)}
<style:style style:name="Mdp" style:family="drawing-page"><style:drawing-page-properties draw:background-size="border" draw:fill="none"/></style:style>
</office:automatic-styles>
<office:master-styles>
<draw:layer-set><draw:layer draw:name="layout"/><draw:layer draw:name="background"/><draw:layer draw:name="backgroundobjects"/><draw:layer draw:name="controls"/><draw:layer draw:name="measurelines"/></draw:layer-set>
${master('Recto', 'PMrecto')}${master('Verso', 'PMverso')}
</office:master-styles>
</office:document-styles>`;
}

/** Moves a copy edited in LibreOffice out of the way, dated, so no work is lost. */
async function setAsideEdited() {
  if (!FOR_PRINT_SHOP || !existsSync(OUT)) return;
  const zip = await JSZip.loadAsync(await readFile(OUT)).catch(() => null);
  const meta = await zip?.file('meta.xml')?.async('string');
  if (meta?.includes(`<meta:generator>${GENERATOR}<`)) return;
  const saved = (await stat(OUT)).mtime.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const aside = OUT.replace(/\.odg$/, `-editado-${saved}.odg`);
  await rename(OUT, aside);
  console.log(`La copia editada a mano se conservó en ${path.relative(ROOT, aside)}`);
}

async function main() {
  const { pages, items } = await measure();
  // The PDF deals the photograph pages out between the pages of text after
  // printing, so what was measured has to be bound in that same order.
  const binding = path.join(WORK, 'orden.json');
  if (!existsSync(binding)) throw new Error('Falta el orden de las páginas. Corré primero: npm run pdf');
  const { order, unnumbered: withoutFolio } = JSON.parse(await readFile(binding, 'utf8'));
  if (order.length !== pages) throw new Error(`La paginación no coincide con el PDF: ${pages} páginas acá, ${order.length} impresas.`);
  const unnumbered = new Set(withoutFolio);

  const zip = new JSZip();
  zip.file('mimetype', 'application/vnd.oasis.opendocument.graphics', { compression: 'STORE' });
  const manifest = [];

  // Pictures: each one once, however many pages show it. The mark of the
  // publisher is WebP, which older LibreOffice builds do not read.
  const pictures = new Map();
  for (const item of items) {
    if (item.type !== 'image' || pictures.has(item.src)) continue;
    const file = path.join(WORK, item.src);
    const parsed = path.parse(item.src);
    const webp = parsed.ext === '.webp';
    const name = `${parsed.name}${webp ? '.png' : parsed.ext}`;
    const bytes = webp ? await sharp(file).png().toBuffer() : await readFile(file);
    zip.file(`Pictures/${name}`, bytes, { compression: 'STORE' });
    manifest.push([`Pictures/${name}`, webp ? 'image/png' : 'image/jpeg']);
    pictures.set(item.src, name);
  }

  const byPage = Array.from({ length: pages }, () => []);
  for (const item of items) byPage[item.col]?.push(item);

  let textBoxes = 0;
  const drawPages = order.map((printed, i) => {
    const recto = i % 2 === 0;
    const { body, textBoxes: count } = drawPage(byPage[printed], recto ? GUTTER : OUTER, HEAD, pictures);
    textBoxes += count;
    const number = unnumbered.has(i + 1) ? '' : folio(recto ? GUTTER : OUTER);
    return `<draw:page draw:name="${i + 1}" draw:style-name="dp" draw:master-page-name="${recto ? 'Recto' : 'Verso'}">${body}${number}</draw:page>`;
  });

  // Typefaces: every cut the book uses, as plain TrueType.
  const families = new Map();
  for (const face of usedFaces.values()) {
    const { file } = face;
    const list = families.get(face.family) ?? families.set(face.family, []).get(face.family);
    if (!file || !existsSync(path.join(ROOT, file))) {
      console.warn(`Sin archivo para incrustar: ${face.family}${face.bold ? ' negrita' : ''}${face.italic ? ' itálica' : ''}`);
      continue;
    }
    const name = `${path.parse(file).name}.ttf`;
    zip.file(`Fonts/${name}`, woffToTtf(await readFile(path.join(ROOT, file))));
    manifest.push([`Fonts/${name}`, 'application/x-font-ttf']);
    list.push({ ...face, name });
  }
  const fontDecls = `<office:font-face-decls>${[...families]
    .map(([family, faces]) => {
      const sources = faces
        .map(
          (f) =>
            `<svg:font-face-uri xlink:href="Fonts/${f.name}" xlink:type="simple" loext:font-style="${f.italic ? 'italic' : 'normal'}" loext:font-weight="${f.bold ? 'bold' : 'normal'}"><svg:font-face-format svg:string="truetype"/></svg:font-face-uri>`,
        )
        .join('');
      return `<style:font-face style:name="${xml(family)}" svg:font-family="&apos;${xml(family)}&apos;" style:font-family-generic="swiss" style:font-pitch="variable">${sources ? `<svg:font-face-src>${sources}</svg:font-face-src>` : ''}</style:font-face>`;
    })
    .join('')}</office:font-face-decls>`;

  const content = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content ${NS}>${fontDecls}
<office:automatic-styles>
<style:style style:name="dp" style:family="drawing-page"><style:drawing-page-properties presentation:background-visible="true" presentation:background-objects-visible="true"/></style:style>
${GRAPHIC_STYLES}${FOLIO_STYLE}${lineStyles}${rectStyles}${paraStyles}${spanStyles}
</office:automatic-styles>
<office:body><office:drawing>
${drawPages.join('\n')}
</office:drawing></office:body>
</office:document-content>`;

  const title = `${BOOK.title} (${BOOK.volume}) — ${BOOK.subtitle}`;
  const meta = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta ${NS}><office:meta><dc:title>${xml(title)}</dc:title><dc:language>es-AR</dc:language><meta:generator>${GENERATOR}</meta:generator></office:meta></office:document-meta>`;
  // Tells LibreOffice to keep the typefaces inside the file when it saves it.
  const settings = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-settings ${NS} xmlns:config="urn:oasis:names:tc:opendocument:xmlns:config:1.0"><office:settings><config:config-item-set config:name="ooo:configuration-settings"><config:config-item config:name="EmbedFonts" config:type="boolean">true</config:config-item><config:config-item config:name="EmbedOnlyUsedFonts" config:type="boolean">true</config:config-item><config:config-item config:name="EmbedLatinScriptFonts" config:type="boolean">true</config:config-item><config:config-item config:name="EmbedAsianScriptFonts" config:type="boolean">false</config:config-item><config:config-item config:name="EmbedComplexScriptFonts" config:type="boolean">false</config:config-item></config:config-item-set></office:settings></office:document-settings>`;

  zip.file('content.xml', content);
  zip.file('styles.xml', stylesXml(fontDecls));
  zip.file('meta.xml', meta);
  zip.file('settings.xml', settings);
  zip.file(
    'META-INF/manifest.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.3">
<manifest:file-entry manifest:full-path="/" manifest:version="1.3" manifest:media-type="application/vnd.oasis.opendocument.graphics"/>
${['content.xml', 'styles.xml', 'meta.xml', 'settings.xml'].map((f) => `<manifest:file-entry manifest:full-path="${f}" manifest:media-type="text/xml"/>`).join('\n')}
${manifest.map(([file, type]) => `<manifest:file-entry manifest:full-path="${xml(file)}" manifest:media-type="${type}"/>`).join('\n')}
</manifest:manifest>`,
  );

  await mkdir(OUT_DIR, { recursive: true });
  const bytes = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 6 } });
  await setAsideEdited();
  await writeFile(OUT, bytes);

  console.log(`Páginas: ${pages} (${unnumbered.size} sin folio)`);
  console.log(`Cajas de texto: ${textBoxes} · imágenes: ${items.filter((i) => i.type === 'image').length} (${pictures.size} archivos)`);
  console.log(`Tipografías incrustadas: ${manifest.filter(([f]) => f.startsWith('Fonts/')).length}`);
  console.log(`\nDraw → ${path.relative(ROOT, OUT)}  (${(bytes.length / 1024 / 1024).toFixed(1)} MB)`);
}

await main();
