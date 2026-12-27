/**
 * What an edition of the book is made of, and its fingerprint.
 *
 * The 3D book, the download and the print-shop file must always be the same
 * book. `npm run libro` builds them together and records the hash of what went
 * in and of what came out in src/data/edicion.json; scripts/check-edicion.mjs
 * compares that record with the files on disk.
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';

export const ROOT = path.resolve(import.meta.dirname, '..', '..');
export const RECORD = path.join(ROOT, 'src', 'data', 'edicion.json');
const NAME = 'juicio-y-castigo-en-el-chaco-vol-2';

/** Everything that can change a page of the book. */
const SOURCES = [
  'source/content-original',
  'src/content',
  'src/data',
  'src/images',
  'src/lib',
  'src/styles/print.css',
  'scripts/lib/odg-extract.mjs',
  'scripts/lib/print-layout.mjs',
  'scripts/lib/render-book.mjs',
  'scripts/build-book-pages.mjs',
  'scripts/build-epub.mjs',
  'scripts/build-imprenta.mjs',
  'scripts/build-odg.mjs',
  'scripts/build-pdf.mjs',
  'scripts/image-skip.json',
  'scripts/manifest.mjs',
  'scripts/normalize-content.mjs',
  'scripts/optimize-images.mjs',
  'scripts/parse-captions.mjs',
];
/** Written by the build itself, so they are results and not sources. */
const RESULTS = new Set(['src/data/downloads.json', 'src/data/edicion.json', 'src/data/libro-pages.json']);

export const PDF = `public/descargas/${NAME}.pdf`;
/** The same file as the download, next to the PDF's working files. */
export const PDF_COPY = `build/pdf/${NAME}.pdf`;
export const PRINT_SHOP = `build/imprenta/${NAME}-imprenta.pdf`;
/** The same book as an editable LibreOffice Draw document. */
export const PRINT_SHOP_ODG = `build/imprenta/${NAME}-editable.odg`;

/** The files each edition is made of. `local` ones are not in git. */
export const EDITIONS = [
  { id: 'pdf', label: 'PDF de descarga', target: PDF },
  { id: 'epub', label: 'EPUB', target: `public/descargas/${NAME}.epub` },
  { id: 'libro3d', label: 'Páginas del libro 3D', target: 'public/img/libro' },
  { id: 'imprenta', label: 'PDF de imprenta', target: PRINT_SHOP, local: true },
  { id: 'draw', label: 'Draw editable de imprenta', target: PRINT_SHOP_ODG, local: true },
];

async function filesUnder(target) {
  const full = path.join(ROOT, target);
  if (!existsSync(full)) return [];
  if (!(await stat(full)).isDirectory()) return [target];
  const found = [];
  for (const entry of await readdir(full, { withFileTypes: true })) {
    if (entry.name === '.DS_Store') continue;
    found.push(...(await filesUnder(`${target}/${entry.name}`)));
  }
  return found;
}

/** One hash for a file, or for every name and byte under a directory. */
export async function fingerprint(targets, extra = '') {
  const files = (await Promise.all([targets].flat().map(filesUnder))).flat().filter((f) => !RESULTS.has(f));
  if (!files.length) return null;
  // macOS and Linux may spell an accented name differently.
  const named = files.map((file) => [file.normalize('NFC'), file]).sort(([a], [b]) => (a < b ? -1 : 1));
  const hash = createHash('sha256').update(extra);
  for (const [name, file] of named) hash.update(`\0${name}\0`).update(await readFile(path.join(ROOT, file)));
  return hash.digest('hex');
}

export async function sourcesFingerprint() {
  const { version } = JSON.parse(await readFile(path.join(ROOT, 'package.json'), 'utf8'));
  return fingerprint(SOURCES, version);
}
