/**
 * Builds the A5 PDF.
 *
 * Three stages:
 *   1. Assemble a single print-oriented HTML document from the same markdown
 *      the site renders, with the same image anchoring.
 *   2. Paginate it with the system Chrome. Chrome's own layout engine handles
 *      A5, widows, orphans and break-inside far better than a polyfill, and it
 *      is already installed — nothing is downloaded for this.
 *   3. Stamp page numbers and build the PDF outline with pdf-lib. Chrome's
 *      footer templates cannot skip the cover, and they cannot be told which
 *      pages are content pages; doing it afterwards can.
 *
 * The PDF is committed to public/descargas/ and served as a static file, so
 * nothing is generated when a reader presses Descargar.
 */

import { readFile, writeFile, mkdir, rm, cp } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { PDFDocument, rgb, PDFName, PDFNumber, PDFString, PDFArray, PDFDict } from 'pdf-lib';
import { renderBook, xml } from './lib/render-book.mjs';
import { FULL_WIDTH_IMAGES, OWN_PAGE_IMAGES, SECTIONS } from './manifest.mjs';
import { containerFor, endSentence } from '../src/lib/image-format.mjs';
import { BOOK } from '../src/lib/site.mjs';
import { paletteCss } from '../src/lib/palette.mjs';
import { layoutInPage } from './lib/print-layout.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');
const WORK = path.join(ROOT, 'build', 'pdf');
const OUT_DIR = path.join(ROOT, 'public', 'descargas');
const OUT = path.join(OUT_DIR, 'juicio-y-castigo-en-el-chaco-vol-2.pdf');

/** Which edition of the book this is (specs-v12, spec 09, RF-09.3). */
const VERSION = JSON.parse(
  await readFile(path.join(ROOT, 'package.json'), 'utf8'),
).version.replace(/\.0$/, '');

/** Fewest lines of text a page may carry (specs-v12, spec 05, RF-05.4). */
const MIN_LINES = 5;

/**
 * The grid. One baseline of 13.5 pt (10 pt type) and a text box of exactly 37 of
 * them: 499.5 pt, between a 42 pt head and a 53.7 pt foot.
 * The same numbers are in src/styles/print.css; these are their pixel twins for
 * the layout pass (96 px per inch).
 */
const LH_PX = (13.5 / 72) * 96;
const BOX_LINES = 37;
/** The simulated box is a hair shorter than the real one (667.03 px), never taller. */
const BOX_PX = 666;
/** Text box width: 148 mm less 18 mm of gutter and 13 mm of outer margin. */
const BOX_W_MM = 117;
/**
 * The measure the print really sets. Chrome lays the A5 sheet out on whole
 * pixels: 560 px wide, with the 18 mm and 13 mm margins rounded to 68 and 49 —
 * measured on the PDF, where every justified line runs from 51.0 to 383.24 pt.
 * The text box is therefore 443 px, 0.8 px wider than 117 mm. Simulated at
 * 117 mm sharp, one line in a hundred broke at a different word than in the
 * print — and with it the hyphenation the layout pass had checked.
 */
const SIM_W = '443px';
/** Inner margin, outer margin: the text box sits 3 mm off-centre on each page. */
const GUTTER_MM = 18;
const OUTER_MM = 13;

/** A5 in PDF points (72 per inch): 148 × 210 mm. */
const PAGE_W = (148 / 25.4) * 72;
const PAGE_H = (210 / 25.4) * 72;

const fontFace = (family, weight, style, file) => `
@font-face {
  font-family: '${family}';
  font-style: ${style};
  font-weight: ${weight};
  src: url('file://${path.join(ROOT, file)}') format('woff2');
  font-display: block;
}`;

/**
 * The figure for a document-wide photograph. Openings, interludes and documents
 * with no headings carry one; the anchoring plugin never emits it because it is
 * bound to the document, not to a heading (spec 04, RF-04.6).
 */
function plateFigure(plate, container) {
  if (!plate) return '';
  const caption = [
    plate.caption ? xml(endSentence(plate.caption)) : '',
    plate.credit ? `<span class="credit">${xml(plate.credit)}</span>` : '',
  ].join('');
  const box = container ?? containerFor(plate.key, plate, { caption: plate.caption });
  const grow = `${FULL_WIDTH_IMAGES.has(plate.key) ? ' full-width' : ''}${OWN_PAGE_IMAGES.has(plate.key) ? ' own-page' : ''}`;
  return [
    `<figure class="figure q-${xml(plate.quality)} ${xml(plate.orientation)} ${xml(box)}${grow}" id="fig-${xml(plate.key)}">`,
    `<img src="img/${xml(plate.key)}.jpg" alt="${xml(plate.alt)}" width="${plate.width}" height="${plate.height}" />`,
    caption ? `<figcaption>${caption}</figcaption>` : '',
    '</figure>',
  ].join('');
}

/** A document's own photograph, at the foot of its text (spec 06, RF-06.3). */
function tailPlate(plate) {
  const figure = plateFigure(plate);
  return figure ? `<div class="tail-figures">${figure}</div>` : '';
}

/** Title, byline and — for the few that still carry one — overline. */
function docHead(doc) {
  if (doc.data.showTitle === false && !doc.data.byline) return '';
  return [
    '<header class="doc-head">',
    doc.data.kicker ? `<p class="doc-kicker">${xml(doc.data.kicker)}</p>` : '',
    doc.data.showTitle === false ? '' : `<h1 class="doc-title">${xml(doc.data.title)}</h1>`,
    // Below the title and before the first paragraph, so the voice is
    // identified from the start (specs-v12, spec 02, RF-02.1).
    doc.data.byline ? `<p class="doc-byline">${xml(doc.data.byline)}</p>` : '',
    '</header>',
  ].join('');
}

/**
 * The faces of the book. Source Sans 3 comes as static instances, one file per
 * weight: Chrome cannot subset a variable font into a PDF and falls back to
 * Type 3 (glyphs drawn as procedures, no hinting), which a press RIP rasterises
 * or rejects. A static TrueType face is embedded as a real, subset font.
 */
function fontFaces() {
  return [
    fontFace('Oswald', 500, 'normal', 'node_modules/@fontsource/oswald/files/oswald-latin-500-normal.woff2'),
    fontFace('Oswald', 600, 'normal', 'node_modules/@fontsource/oswald/files/oswald-latin-600-normal.woff2'),
    fontFace('Oswald', 700, 'normal', 'node_modules/@fontsource/oswald/files/oswald-latin-700-normal.woff2'),
    ...[400, 600, 700].flatMap((weight) =>
      ['normal', 'italic'].map((style) =>
        fontFace(
          'Source Sans 3',
          weight,
          style,
          `node_modules/@fontsource/source-sans-3/files/source-sans-3-latin-${weight}-${style}.woff2`,
        ),
      ),
    ),
  ].join('\n');
}

async function buildHtml() {
  const documents = await renderBook('print');
  const css = await readFile(path.join(ROOT, 'src', 'styles', 'print.css'), 'utf8');
  const sectionById = new Map(SECTIONS.map((s) => [s.id, s]));
  const fonts = fontFaces();

  const body = [];
  /** Feeds the PDF outline in stage 3 and the printed contents page here. */
  const outline = [];

  const cover = documents.find((d) => d.data.pageType === 'landing');
  const citations = documents.find((d) => d.data.pageType === 'citations');
  const colophon = documents.find((d) => d.data.pageType === 'colophon');
  const FRONT = new Set(['landing', 'citations', 'colophon']);
  const bodyDocs = documents.filter((d) => !FRONT.has(d.data.pageType));

  // Order of precedence, as the editorial pass set it out (spec 01):
  //   portadilla · citas · créditos (reverso) · índice · primer texto
  // What used to open the book — "Sobre este libro" — is back-cover copy and
  // now closes it (RF-01.3).
  // No photograph inside: this is the half title, not the cover, and the
  // photograph took more than half the page from the type that has to carry it
  // (specs-v12, spec 01, RF-01.1). The cover art is untouched — it is still the
  // cover of the site and of the EPUB.
  body.push(`
<section class="page-title" id="portadilla">
  <div class="page-title-block">
    <h1>${xml(BOOK.title)}<br />${xml(BOOK.volume)}</h1>
    <p class="sub">${xml(BOOK.subtitle)}</p>
    <p class="kicker">${xml(BOOK.kicker)}</p>
  </div>
  <img class="page-title-logo" src="logo.webp" alt="${xml(BOOK.publisher)}" />
</section>`);

  // Courtesy blanks, written out rather than hoped for. Each front section is
  // exactly one page tall, so the sequence below is deterministic: portadilla 1,
  // blank 2, citas 3, créditos 4, índice 5, blank 6, first text 7 — every
  // opening on a recto (spec 01, CA-01.1 to CA-01.4).
  body.push('<section class="page-blank" aria-hidden="true"></section>');

  if (citations?.html) {
    body.push(`<section class="page-citations" id="doc-${xml(citations.data.docSlug)}">${citations.html}</section>`);
  }
  if (colophon?.html) {
    body.push(`<section class="page-colophon" id="doc-${xml(colophon.data.docSlug)}">${colophon.html}</section>`);
  }

  // The printed contents page lists parts and documents only; the full
  // 244-heading tree belongs in the PDF outline, not on paper. It has to fit on
  // one page (RF-01.5), so the front matter above it is not listed.
  // The folio is filled in once the book is paginated (`{{pg:key}}`): with the
  // PDF page and the printed folio the same number, the contents page reads the
  // page straight off the plan.
  const tocLine = (klass, label, key) =>
    `<li class="${klass}"><span class="toc-t">${xml(label)}</span><span class="toc-dots"></span><span class="toc-n">${key ? `{{pg:${xml(key)}}}` : ''}</span></li>`;
  const toc = ['<section class="page-toc" id="indice"><h2>Índice</h2><ul class="toc-list">'];
  let lastSection = null;
  for (const doc of bodyDocs) {
    if (doc.data.section !== lastSection) {
      const section = sectionById.get(doc.data.section);
      toc.push(
        tocLine(
          'toc-part',
          section?.part ? `${section.part} — ${section.title}` : (section?.title ?? doc.data.section),
          section?.part ? `parte-${section.id}` : null,
        ),
      );
      lastSection = doc.data.section;
    }
    toc.push(tocLine('toc-doc', doc.data.title, `doc-${doc.data.docSlug}`));
  }
  toc.push('</ul></section>');
  body.push(toc.join('\n'));
  body.push('<section class="page-blank" aria-hidden="true"></section>');

  for (const doc of [citations, colophon].filter(Boolean)) {
    outline.push({ marker: `doc-${doc.data.docSlug}`, title: doc.data.title, depth: 0 });
  }

  /**
   * One entry per block, so each can be paginated on its own below.
   *
   * A block used to be a document. That was the wrong unit: three of the 24
   * documents hold between four and thirteen chronicles each, and inside a
   * document nothing controlled where a chronicle fell — which is why the
   * editorial pass found chronicles starting at the foot of a verso on pages
   * 47, 49, 79, 89 and 94. The block is now the chronicle (specs-v12, spec 05,
   * RF-05.1), and every one of them opens on a recto.
   */
  const blocks = [];
  const frontHtml = body.splice(0).join('\n');

  /** The section cover: a recto with the part label and title, and a blank verso. */
  function partBlock(section) {
    const cover = [
      `<section class="page-part" id="parte-${xml(section.id)}" data-section="${xml(section.id)}">`,
      `<p class="part-label">${xml(section.part)}</p>`,
      `<h1 class="part-title">${xml(section.title)}</h1>`,
      '</section>',
    ].join('');

    // The verso stays blank so the title of the part is not competing with a
    // photograph (fourth editorial pass). The section's photograph travels to
    // the tail of the opening text instead (see `tailPlate` below).
    const verso = '<section class="page-blank" aria-hidden="true"></section>';

    return {
      docSlug: `parte-${section.id}`,
      title: `${section.part} — ${section.title}`,
      pageType: 'part',
      kind: 'part',
      html: `${cover}\n${verso}`,
    };
  }

  let lastPart = null;

  for (const doc of bodyDocs) {
    body.length = 0;
    const section = sectionById.get(doc.data.section);

    // Each part opens with a cover of its own, so the section stops being an
    // overline on top of the title of its first text (spec 03, RF-03.1).
    if (section?.part && doc.data.section !== lastPart) {
      outline.push({ marker: `parte-${section.id}`, title: `${section.part} — ${section.title}`, depth: 0 });
      blocks.push(partBlock(section));
      lastPart = doc.data.section;
    }

    outline.push({ marker: `doc-${doc.data.docSlug}`, title: doc.data.title, depth: 0 });
    for (const heading of doc.headings) {
      if (heading.depth > 2) continue;
      outline.push({ marker: heading.id, title: heading.text, depth: heading.depth });
    }

    const head = docHead(doc);

    if (doc.data.pageType === 'chapter-opening') {
      // The section cover and its verso carry no photograph: the part's own
      // photograph closes the opening text, after its last paragraph.
      blocks.push({
        docSlug: doc.data.docSlug,
        title: doc.data.title,
        pageType: doc.data.pageType,
        kind: 'doc',
        html:
          `<section class="doc opening" id="doc-${xml(doc.data.docSlug)}" data-section="${xml(doc.data.section)}">` +
          `${head}${doc.html}${tailPlate(doc.plate)}</section>`,
      });
      continue;
    }

    const klass = `doc${doc.data.pageType === 'interlude' ? ' interlude' : ''}`;
    const open = `<section class="${klass}" id="doc-${xml(doc.data.docSlug)}" data-section="${xml(doc.data.section)}">`;

    // A document splits at its chronicles. `parts[0]` is whatever comes before
    // the first one — a preamble, or nothing at all.
    const parts = doc.html.split(/(?=<header class="cronica-head">)/);
    const preamble = parts[0]?.trim() ?? '';
    const cronicas = parts.slice(1);

    if (!cronicas.length) {
      blocks.push({
        docSlug: doc.data.docSlug,
        title: doc.data.title,
        pageType: doc.data.pageType,
        kind: 'doc',
        // The document's photograph goes after its text, never between the
        // title and the first paragraph (specs-v12, spec 06, RF-06.3).
        html: `${open}${head}${doc.html}${tailPlate(doc.plate)}</section>`,
      });
      continue;
    }

    if (head || preamble || doc.plate) {
      blocks.push({
        docSlug: doc.data.docSlug,
        title: doc.data.title,
        pageType: doc.data.pageType,
        kind: 'doc',
        html: `${open}${head}${preamble}${tailPlate(doc.plate)}</section>`,
      });
    }

    for (const [i, cronica] of cronicas.entries()) {
      const id = /<p class="cronica-volanta" id="([^"]+)"/.exec(cronica)?.[1] ?? '';
      const titular = /<h2[^>]*class="cronica-title"[^>]*>([\s\S]*?)<\/h2>/.exec(cronica)?.[1];
      const volanta = /<p class="cronica-volanta"[^>]*>([\s\S]*?)<\/p>/.exec(cronica)?.[1] ?? '';
      const label = (titular ?? volanta).replace(/<[^>]+>/g, '').trim();
      blocks.push({
        docSlug: id || `${doc.data.docSlug}-${i}`,
        title: label || doc.data.title,
        pageType: doc.data.pageType,
        kind: 'cronica',
        html: `${open.replace('class="', 'class="cronica ')}${cronica}</section>`,
      });
    }
  }

  body.length = 0;

  const backHtml = cover?.html
    ? `<section class="page-blurb" id="contratapa"><h2>Sobre este libro</h2>${cover.html}</section>`
    : '';

  const html = `<!doctype html>
<html lang="es-AR">
<head>
<meta charset="utf-8" />
<title>${xml(`${BOOK.title} (${BOOK.volume})`)}</title>
<style>${fonts}</style>
<style>${paletteCss()}</style>
<style>${css}</style>
</head>
<body>
${frontHtml}
${blocks.map((b) => b.html).join('\n')}
${backHtml}
</body>
</html>`;

  /**
   * Wraps arbitrary section markup in the same document shell, for measuring.
   *
   * The breaks at both ends are neutralised. In the assembled book they only
   * decide where a block starts and stops; measured on its own, a leading
   * `break-before: page` pushes the content onto a second page and a trailing
   * `break-after: page` — which every interlude carries — leaves an empty one
   * behind. Either would make the count one too long, and the error accumulates
   * down the book until texts start landing on versos again.
   */
  const shell = (inner) => `<!doctype html>
<html lang="es-AR"><head><meta charset="utf-8" />
<style>${fonts}</style><style>${paletteCss()}</style><style>${css}</style>
<style>
  body > :first-child, body > :first-child > :first-child {
    break-before: auto !important;
    page-break-before: auto !important;
  }
  body > :last-child, body > :last-child > :last-child {
    break-after: auto !important;
    page-break-after: auto !important;
  }
</style>
</head><body>${inner}</body></html>`;

  /**
   * The same, for the layout pass: one block inside a container that is one text
   * box wide and tall, so its columns stand in for pages. Chrome ignores a page
   * break inside a multi-column box, so the forced ones become column breaks.
   */
  const simCss = css
    .replace(/(break-(?:before|after)):\s*page\b/g, '$1: column')
    .replace(/page-break-(before|after):\s*always/g, 'break-$1: column');
  const simShell = (inner) => `<!doctype html>
<html lang="es-AR"><head><meta charset="utf-8" />
<style>${fonts}</style><style>${paletteCss()}</style><style>${simCss}</style>
<style>
  #sim { width: ${SIM_W}; height: ${BOX_PX}px; column-width: ${SIM_W}; column-gap: 0; column-fill: auto; }
  #sim > :first-child { break-before: auto !important; }
  #sim > :last-child, #sim > :last-child > :last-child { break-after: auto !important; }
</style>
</head><body><div id="sim">${inner}</div></body></html>`;

  return {
    html,
    shell,
    simShell,
    frontHtml,
    blocks,
    backHtml,
    documents,
    outline,
    firstBody: bodyDocs[0]?.data.docSlug ?? null,
    front: [
      { id: 'portadilla', label: 'Portadilla', page: 1 },
      { id: null, label: 'Blanco de cortesía', page: 2 },
      citations && { id: `doc-${citations.data.docSlug}`, label: 'Citas', page: 3 },
      colophon && { id: `doc-${colophon.data.docSlug}`, label: 'Créditos', page: 4 },
      { id: 'indice', label: 'Índice', page: 5 },
      { id: null, label: 'Blanco de cortesía', page: 6 },
      bodyDocs[0] && { id: `doc-${bodyDocs[0].data.docSlug}`, label: bodyDocs[0].data.title, page: 7 },
    ].filter(Boolean),
  };
}

/**
 * Lays every block out and counts its pages.
 *
 * Chrome does not implement `break-before: recto`, so the only way to start
 * every text on an odd page is to know where each one lands and insert the
 * courtesy blanks by hand (spec 03, RF-03.3). Measuring block by block is exact
 * because every block already begins on a fresh page: what precedes it cannot
 * change its length, only its offset.
 *
 * Two passes per block. The first runs on a simulated paged copy (see
 * scripts/lib/print-layout.mjs): it snaps the figures to the baseline grid,
 * finds where the text ends and builds the anchored photo block, and hands the
 * block back as static markup. The second prints that markup for real and
 * counts the pages — the authority; the simulation only has to agree with it.
 */
async function layoutBlocks(browser, shell, simShell, blocks) {
  const sim = await browser.newPage({ viewport: { width: 700, height: 900 } });
  const real = await browser.newPage({ viewport: { width: 450, height: 680 } });
  await sim.emulateMedia({ media: 'print' });
  await real.emulateMedia({ media: 'print' });
  // Written into the working directory and loaded from there: `setContent`
  // resolves relative URLs against about:blank, so every `img/…` reference
  // would fail and the measurement would be taken on a book without
  // photographs.
  const scratch = path.join(WORK, 'medicion.html');

  const load = async (page, markup) => {
    await writeFile(scratch, markup, 'utf8');
    await page.goto(`file://${scratch}`, { waitUntil: 'load', timeout: 120_000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    await page.evaluate(async () => {
      await Promise.all(
        [...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => (i.onload = i.onerror = r))),
      );
    });
  };

  const results = [];
  try {
    for (const [n, block] of blocks.entries()) {
      let layout = null;
      if (block.kind !== 'part') {
        const run = async (level) => {
          await load(sim, simShell(block.html));
          return sim.evaluate(layoutInPage, { lhPx: LH_PX, boxLines: BOX_LINES, rescue: level, minLines: MIN_LINES });
        };
        layout = await run(0);
        // A tail too short to read as a page: ask for a longer widow, then keep
        // the last paragraph whole (never a tighter setting of the type).
        for (let level = 1; layout.shortTail && level <= 3; level += 1) {
          const retry = await run(level);
          if (!retry.shortTail && retry.pages <= layout.pages) layout = { ...retry, rescued: level };
        }
        if (process.env.PDF_DEBUG && layout.debug) console.log(`      grupos: ${layout.debug.join(' ')} text ${layout.textPages}p/${layout.endLines}l`);
        for (const w of layout.warnings) console.warn(`      aviso (${block.title.slice(0, 30)}): ${w}`);
      }
      const html = layout?.html ?? block.html;

      await load(real, shell(html));
      const bytes = await real.pdf({ format: 'A5', printBackground: true, preferCSSPageSize: true, timeout: 180_000 });
      const pages = (await PDFDocument.load(bytes)).getPageCount();
      if (layout && layout.pages !== pages) {
        console.warn(`      aviso: «${block.title.slice(0, 40)}» simulado ${layout.pages} pág., impreso ${pages}`);
      }
      results.push({ html, pages, layout });
      if ((n + 1) % 10 === 0) console.log(`    ${n + 1}/${blocks.length} bloques`);
    }
  } finally {
    await sim.close();
    await real.close();
  }
  return results;
}

/**
 * Where every block starts, so that every one of them opens on a recto.
 *
 * Chrome does not implement `break-before: recto`, so the parity has to be
 * arranged by hand. A block that runs an odd number of pages leaves the next
 * one on a verso, and the slack is taken up by a courtesy blank (specs-v12,
 * spec 03, RF-03.3). Inside a block, the plano that must sit on a recto has
 * already got its own blank from the layout pass.
 */
/**
 * The order the pages of a block are bound in.
 *
 * Chrome prints a chronicle as its text followed by its pages of figures. Left
 * like that, a chronicle with five photographs ends in five pages of pictures
 * in a row — an album stuck to the back of the text. The pages of figures are
 * dealt out between the pages of text instead, evenly and in their own order,
 * so a photograph falls near the passage it belongs to and never more than one
 * page of figures interrupts the reading at a time. The opening page and the
 * last page of text (which may carry a figure of its own) keep their places;
 * a plano and the blank that gives it a recto stay at the end.
 *
 * Returns the printed page (zero-based, within the block) for each position.
 */
function plateOrder(block) {
  const pages = block.pages;
  const identity = Array.from({ length: pages }, (_, i) => i);
  const layout = block.layout;
  if (!layout || layout.pages !== pages) return identity;
  const text = layout.textPages;
  const movable = layout.platePages.filter((p) => p.movable).map((p) => p.col);
  if (text < 2 || !movable.length) return identity;
  const fixed = layout.platePages.filter((p) => !p.movable).map((p) => p.col);
  const after = new Map();
  movable.forEach((col, j) => {
    const slot = Math.max(1, Math.round(((j + 1) * text) / (movable.length + 1)));
    after.set(slot, [...(after.get(slot) ?? []), col]);
  });
  const order = [];
  for (let t = 1; t <= text; t += 1) order.push(t - 1, ...(after.get(t) ?? []));
  order.push(...fixed);
  return order.length === pages && new Set(order).size === pages ? order : identity;
}

function planRecto(blocks, laidOut, frontPages) {
  const plan = blocks.map((block, i) => ({
    ...block,
    html: laidOut[i].html,
    pages: laidOut[i].pages,
    layout: laidOut[i].layout,
    blank: false,
  }));

  let page = frontPages + 1;
  for (const block of plan) {
    block.blank = page % 2 === 0;
    if (block.blank) page += 1;
    block.start = page;
    page += block.pages;
    block.order = plateOrder(block);
    /** Where each printed page of the block ends up. */
    block.position = [];
    block.order.forEach((col, at) => { block.position[col] = at; });
  }
  return plan;
}

async function main() {
  await rm(WORK, { recursive: true, force: true });
  await mkdir(WORK, { recursive: true });
  await mkdir(OUT_DIR, { recursive: true });

  const printImages = path.join(ROOT, 'build', 'print');
  if (!existsSync(printImages)) {
    throw new Error('Faltan los derivados de impresión. Corré primero: npm run images');
  }
  await cp(printImages, path.join(WORK, 'img'), { recursive: true });
  await cp(path.join(ROOT, 'public', 'img', 'logo.webp'), path.join(WORK, 'logo.webp'));

  const built = await buildHtml();
  const { outline, firstBody, front, shell, simShell, frontHtml, backHtml } = built;
  // PDF_ONLY="regex" lays out only the blocks whose title matches: for tuning
  // the layout without paginating the whole book. The result is not a book.
  const blocks = process.env.PDF_ONLY
    ? built.blocks.filter((b) => new RegExp(process.env.PDF_ONLY, 'i').test(b.title))
    : built.blocks;

  const browser = await chromium.launch({ channel: 'chrome' });
  try {
    // First pass: lay every block out and count it, so the parity can be arranged.
    const laidOut = await layoutBlocks(browser, shell, simShell, blocks);
    const plan = planRecto(blocks, laidOut, front.length - 1);
    const blanks = plan.filter((b) => b.blank).length;
    const cronicas = plan.filter((b) => b.kind === 'cronica').length;
    console.log(`Medición: ${blocks.length} bloques (${cronicas} crónicas), ${plan.reduce((a, b) => a + b.pages, 0)} páginas`);
    const rescued = plan.filter((b) => b.layout?.rescued);
    if (rescued.length) {
      console.log(`Colas rescatadas (viuda más larga o último párrafo entero): ${rescued.length}`);
      for (const b of rescued) console.log(`    ${b.title.slice(0, 60)}`);
    }
    const movedFigs = plan.flatMap((b) => (b.layout?.moved ?? []).map((id) => `${id} (${b.title.slice(0, 28)})`));
    if (movedFigs.length) console.log(`Figuras del texto llevadas al bloque de fotos: ${movedFigs.join(', ')}`);
    console.log(`Figuras con hueco entre imagen y epígrafe: ${plan.reduce((a, b) => a + (b.layout?.gapFigs ?? 0), 0)}`);
    const innerBlanks = plan.reduce((a, b) => a + (b.layout?.blankCols.length ?? 0), 0);
    console.log(`Blancos de cortesía entre crónicas: ${blanks}; blancos internos antes de un plano: ${innerBlanks}`);
    for (const b of plan) {
      const mark = b.blank ? 'blanco+' : '       ';
      console.log(`    plan  pág ${String(b.start).padStart(3)}  ${String(b.pages).padStart(3)} pág.  ${mark}${b.title.slice(0, 46)}`);
    }

    // Where every anchor landed, from the layout pass: block start + the column
    // the anchor sat in. The first occurrence wins (a document that splits into
    // chronicles repeats its own id).
    const markerPages = {};
    for (const item of front) if (item.id) markerPages[item.id] = item.page - 1;
    for (const block of plan) {
      if (block.kind === 'part') markerPages[block.docSlug] ??= block.start - 1;
      for (const [id, col] of Object.entries(block.layout?.headingCols ?? {})) {
        markerPages[id] ??= block.start - 1 + (block.position[col] ?? col);
      }
    }

    // The contents page: every entry carries the page its text opens on, which
    // is also its printed folio (page 1 of the PDF is folio 1).
    const missing = [];
    const filledFront = frontHtml.replace(/\{\{pg:([^}]+)\}\}/g, (_, key) => {
      const at = markerPages[key];
      if (at === undefined) {
        missing.push(key);
        return '';
      }
      return String(at + 1);
    });
    if (missing.length) console.warn(`Índice: sin página para ${missing.join(', ')}`);

    const html = [
      built.html.slice(0, built.html.indexOf('<body>') + 6),
      filledFront,
      ...plan.map((b) => `${b.blank ? '<section class="page-blank" aria-hidden="true"></section>\n' : ''}${b.html}`),
      backHtml,
      '</body>\n</html>',
    ].join('\n');

    const htmlPath = path.join(WORK, 'libro.html');
    await writeFile(htmlPath, html, 'utf8');
    console.log(`HTML de impresión → ${path.relative(ROOT, htmlPath)} (${(Buffer.byteLength(html) / 1024).toFixed(0)} kB)`);

    const page = await browser.newPage({ viewport: { width: 450, height: 680 } });
    await page.emulateMedia({ media: 'print' });
    await page.goto(`file://${htmlPath}`, { waitUntil: 'load', timeout: 180_000 });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    // Chrome resolves lazily-decoded images after load; the pagination has to
    // see their real dimensions or every figure claims the wrong height.
    await page.evaluate(async () => {
      await Promise.all(
        [...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => (i.onload = i.onerror = r))),
      );
    });

    const bytes = await page.pdf({
      format: 'A5',
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: false,
      timeout: 300_000,
    });
    await writeFile(path.join(WORK, 'raw.pdf'), bytes);
    console.log(`Paginado por Chrome: ${(bytes.length / 1024 / 1024).toFixed(1)} MB`);

    // Front sections must each hold on a single page; the index especially,
    // which the editorial pass found broken over two (spec 01, RF-01.5).
    // Measured on screen at the width of the text box.
    await page.addStyleTag({ content: `html { width: ${BOX_W_MM}mm; }` });
    const boxes = await page.evaluate(() => {
      const out = {};
      for (const selector of ['#indice', '.page-citations', '.page-colophon', '.page-title']) {
        const el = document.querySelector(selector);
        if (el) out[selector] = el.getBoundingClientRect().height;
      }
      return out;
    });

    // A courtesy blank is blank: no folio, no ornament (spec 03, RF-03.4). It
    // still counts: the folio is the PDF page number.
    const unnumbered = new Set(plan.filter((b) => b.blank).map((b) => b.start - 1));
    // Half title, blanks, epigraphs and credits print no folio either; the
    // contents page and the first text do.
    const firstText = front.at(-1)?.page;
    for (const item of front) {
      if (item.id !== 'indice' && item.page !== firstText) unnumbered.add(item.page);
    }
    // Nor does a section cover or the photograph on its reverse: a carátula is
    // read as a threshold, and a folio on it reads as a page of text.
    for (const block of plan) {
      if (block.kind === 'part') {
        unnumbered.add(block.start);
        unnumbered.add(block.start + 1);
      }
      // The blank that gives a plano its recto, inside a chronicle.
      for (const col of block.layout?.blankCols ?? []) unnumbered.add(block.start + (block.position[col] ?? col));
    }
    // The binding order of the whole book: Chrome's page for every position.
    const binding = Array.from({ length: front.length - 1 }, (_, i) => i);
    for (const block of plan) {
      if (block.blank) binding.push(block.start - 2);
      for (const col of block.order) binding.push(block.start - 1 + col);
    }
    const movedPlates = binding.filter((from, at) => from !== at).length;
    console.log(`Páginas de figuras intercaladas en el texto: ${plan.reduce((a, b) => a + b.order.filter((c, i) => c >= (b.layout?.textPages ?? 0) && i < b.order.length - 1 && b.order[i + 1] < (b.layout?.textPages ?? 0)).length, 0)} (${movedPlates} páginas cambian de lugar)`);
    await stamp(browser, bytes, markerPages, outline, front, unnumbered, binding);
    reportFront(front, boxes);
    reportRecto(plan);
    reportShortPages(plan);
  } finally {
    await browser.close();
  }
}

/**
 * Texts whose last page carries almost no text — the «página 36 con una sola
 * línea» the editorial pass reported (specs-v12, spec 05, RF-05.4).
 *
 * A block of a single page is not a defect: the interludes are one page long by
 * design. Nor is a block whose last page is a photograph. What is reported is a
 * text that runs over and leaves a line or two stranded behind it.
 */
function reportShortPages(plan) {
  const short = plan.filter((block) => block.layout?.shortTail);

  if (!short.length) {
    console.log(`\nNingún texto deja menos de ${MIN_LINES} líneas en su última página (RF-05.4).`);
    return;
  }
  console.error(`\nTextos que dejan menos de ${MIN_LINES} líneas en su última página (RF-05.4): ${short.length}`);
  for (const block of short) {
    console.error(`  pág. ${block.start + block.layout.textPages - 1}  ${block.layout.endLines} líneas  ${block.title.slice(0, 46)}`);
  }
}

/** Every text and where it opens, with the parity the editorial pass asked for. */
function reportRecto(plan) {
  const even = plan.filter((b) => b.start % 2 === 0);
  console.log(`\nAperturas en impar: ${plan.length - even.length} de ${plan.length}`);
  if (even.length) {
    console.error('\nTextos que abren en página par (spec 03, RF-03.3):');
    for (const block of even) console.error(`  pág. ${block.start}  ${block.title}`);
    process.exitCode = 1;
  }
}

/** The text box height in CSS pixels: 37 baselines of 13.5 pt. */
const CONTENT_PX = BOX_LINES * LH_PX;

/**
 * The order of precedence, and whether each front page actually holds on the
 * page it is supposed to. The page numbers are structural: every front section
 * is a full-height block that breaks after itself, so the sequence follows from
 * the markup rather than from measuring a flowed document.
 */
function reportFront(front, boxes) {
  console.log('\nOrden de prelación:');
  for (const item of front) {
    const side = item.page % 2 === 1 ? 'impar' : 'par';
    console.log(`  pág. ${String(item.page).padStart(2)}  ${side.padEnd(5)}  ${item.label}`);
  }

  const limits = {
    '.page-title': 'Portadilla',
    '.page-citations': 'Citas',
    '.page-colophon': 'Créditos',
    '#indice': 'Índice',
  };
  const over = Object.entries(limits)
    .filter(([selector]) => boxes[selector] > CONTENT_PX + 1)
    .map(([selector, label]) => `${label} ocupa ${(boxes[selector] / CONTENT_PX).toFixed(2)} páginas`);

  if (over.length) {
    console.error(`\nNo entran en una página (spec 01, RF-01.5):`);
    for (const line of over) console.error(`  ${line}`);
    process.exitCode = 1;
  } else {
    console.log('  Todas las piezas del frente entran en su página.');
  }
}

/**
 * The folios, as a PDF of their own: one page per page of the book, empty but
 * for the number, set in the typeface of the book and printed by Chrome so the
 * font is embedded like every other. (pdf-lib can only draw text with the 14
 * standard fonts, which are never embedded — a press substitutes them.)
 */
async function folioOverlay(browser, pageCount, blankPages) {
  const boxLeft = (recto) => (recto ? GUTTER_MM : OUTER_MM);
  const sheets = [];
  for (let n = 1; n <= pageCount; n += 1) {
    const folio = blankPages.has(n)
      ? ''
      : `<p class="folio" style="left:${boxLeft(n % 2 === 1)}mm">${n}</p>`;
    sheets.push(`<div class="sheet">${folio}</div>`);
  }
  const html = `<!doctype html><html lang="es-AR"><head><meta charset="utf-8" />
<style>${fontFaces()}</style>
<style>
  @page { size: A5; margin: 0; }
  body { margin: 0; }
  .sheet { position: relative; height: 209mm; break-after: page; overflow: hidden; }
  .sheet:last-child { break-after: auto; }
  /* Centred on the text box, which sits 2.5 mm off the centre of the sheet. */
  .folio {
    position: absolute; top: ${((PAGE_H - 28.5) / 72) * 25.4}mm; width: ${BOX_W_MM}mm; margin: 0;
    font: 400 8pt/8pt 'Source Sans 3', sans-serif; text-align: center; color: #575c63;
    font-variant-numeric: lining-nums tabular-nums;
  }
</style></head><body>${sheets.join('')}</body></html>`;
  const file = path.join(WORK, 'folios.html');
  await writeFile(file, html, 'utf8');
  const page = await browser.newPage({ viewport: { width: 450, height: 680 } });
  try {
    await page.emulateMedia({ media: 'print' });
    await page.goto(`file://${file}`, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready.then(() => true));
    return await page.pdf({ format: 'A5', printBackground: true, preferCSSPageSize: true, timeout: 180_000 });
  } finally {
    await page.close();
  }
}

/** Adds page numbers, the outline and the document metadata. */
async function stamp(browser, bytes, markerPages, outline, front, blankPages = new Set(), binding = null) {
  const printed0 = await PDFDocument.load(bytes);
  const total = printed0.getPageCount();
  const order = binding ?? Array.from({ length: total }, (_, i) => i);
  // The back matter follows the plan: whatever Chrome printed after the last
  // planned page keeps its place.
  for (let i = order.length; i < total; i += 1) order.push(i);
  // For the Draw edition, which starts from libro.html and has to bind the same
  // way: the printed page behind each position, and the pages without a folio.
  await writeFile(path.join(WORK, 'orden.json'), JSON.stringify({ order, unnumbered: [...blankPages] }));
  const pdf = await PDFDocument.create();
  for (const page of await pdf.copyPages(printed0, order)) pdf.addPage(page);
  const pages = pdf.getPages();
  // A page that changes side takes the margins of its new side: the text box
  // sits 19 px (68 − 49) nearer the gutter, which is on the other edge now.
  const SIDE_SHIFT = (19 / 96) * 72;
  order.forEach((from, at) => {
    if (from % 2 === at % 2) return;
    // `at` even is a recto (page 1 is index 0): its gutter is on the left.
    pages[at].translateContent(at % 2 === 0 ? SIDE_SHIFT : -SIDE_SHIFT, 0);
  });

  pdf.setTitle(`${BOOK.title} (${BOOK.volume}) — ${BOOK.subtitle}`);
  pdf.setSubject(`${BOOK.description} Edición ${VERSION}.`);
  pdf.setProducer(BOOK.publisher);
  pdf.setCreator(BOOK.publisher);
  pdf.setLanguage('es-AR');
  pdf.setKeywords([
    'lesa humanidad',
    'Brigada de Investigaciones',
    'Chaco',
    'terrorismo de Estado',
    'juicio y castigo',
    'memoria',
    `versión ${VERSION}`,
  ]);

  // Folio = PDF page number, from the first sheet: the count never restarts and
  // the pages that print no number (blanks, half title, covers) still count.
  const overlayBytes = await folioOverlay(browser, pages.length, blankPages);
  const overlay = await PDFDocument.load(overlayBytes);
  if (overlay.getPageCount() !== pages.length) {
    throw new Error(`Folios: ${overlay.getPageCount()} hojas para ${pages.length} páginas`);
  }
  const numbered = pages.map((_, i) => i).filter((i) => !blankPages.has(i + 1));
  const sheets = await pdf.embedPdf(overlay, numbered);
  numbered.forEach((i, k) => pages[i].drawPage(sheets[k], { x: 0, y: 0 }));
  const printed = numbered.length;

  // Chrome leaks the first glyph of the contents page ("Í") into the foot
  // margin of the page before it. The margin is empty by design, so it is
  // covered with a white band rather than left as a stray mark on the credits.
  const toc = front.find((item) => item.id === 'indice');
  if (toc && pages[toc.page - 2]) {
    pages[toc.page - 2].drawRectangle({ x: 0, y: 0, width: PAGE_W, height: 60, color: rgb(1, 1, 1) });
  }

  const refs = [];
  for (const item of outline) {
    const target = markerPages[item.marker];
    if (target === undefined) continue;
    refs.push({ ...item, page: Math.min(pages.length - 1, Math.max(0, target)) });
  }

  if (refs.length) buildOutline(pdf, refs, pages);

  const out = await pdf.save({ useObjectStreams: true });
  await writeFile(OUT, out);
  // The working folder also keeps the finished file: raw.pdf has no folios.
  await writeFile(path.join(WORK, path.basename(OUT)), out);
  const pageCount = pages.length;
  console.log(`Números de página estampados: ${printed}`);
  console.log(`Marcadores en el índice interno: ${refs.length}`);
  console.log(`\nPDF → ${path.relative(ROOT, OUT)}  (${(out.length / 1024 / 1024).toFixed(1)} MB, ${pageCount} páginas)`);
  return pageCount;
}

/**
 * Writes a two-level PDF outline — one entry per document with its h1/h2
 * nested underneath — so a reader can navigate 300-odd pages from the sidebar.
 *
 * pdf-lib has no outline API, so the tree is assembled by hand against the
 * spec: every item needs Parent, and the siblings at each level need Prev/Next
 * plus First/Last on their parent, or viewers show an empty panel.
 */
function buildOutline(pdf, refs, pages) {
  const { context, catalog } = pdf;

  const rootRef = context.nextRef();
  const rootDict = PDFDict.withContext(context);

  const makeItem = (ref, parentRef) => {
    const itemRef = context.nextRef();
    const dict = PDFDict.withContext(context);
    dict.set(PDFName.of('Title'), PDFString.of(ref.title.replace(/\s+/g, ' ').slice(0, 180)));
    dict.set(PDFName.of('Parent'), parentRef);

    // An XYZ destination with nulls means "this page, keep the current zoom".
    const dest = PDFArray.withContext(context);
    dest.push(pages[ref.page].ref);
    dest.push(PDFName.of('XYZ'));
    dest.push(context.obj(null));
    dest.push(context.obj(null));
    dest.push(context.obj(null));
    dict.set(PDFName.of('Dest'), dest);

    context.assign(itemRef, dict);
    return { ref: itemRef, dict };
  };

  const tops = [];
  let current = null;

  for (const ref of refs) {
    if (ref.depth === 0) {
      current = { ...makeItem(ref, rootRef), children: [] };
      tops.push(current);
    } else if (current) {
      current.children.push(makeItem(ref, current.ref));
    }
  }

  const link = (nodes, parentDict) => {
    if (!nodes.length) return 0;
    let total = nodes.length;

    nodes.forEach((node, i) => {
      if (i > 0) node.dict.set(PDFName.of('Prev'), nodes[i - 1].ref);
      if (i < nodes.length - 1) node.dict.set(PDFName.of('Next'), nodes[i + 1].ref);

      if (node.children?.length) {
        const nested = link(node.children, node.dict);
        // Negative Count keeps a branch collapsed when the file opens.
        node.dict.set(PDFName.of('Count'), PDFNumber.of(-nested));
        total += nested;
      }
    });

    parentDict.set(PDFName.of('First'), nodes[0].ref);
    parentDict.set(PDFName.of('Last'), nodes.at(-1).ref);
    return total;
  };

  const total = link(tops, rootDict);
  rootDict.set(PDFName.of('Type'), PDFName.of('Outlines'));
  rootDict.set(PDFName.of('Count'), PDFNumber.of(total));
  context.assign(rootRef, rootDict);
  catalog.set(PDFName.of('Outlines'), rootRef);
}

await main();
