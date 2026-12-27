/**
 * Fails when the 3D book, the downloads and the print-shop PDF are not the same
 * edition, or when the content changed after they were built.
 *
 * build/ is not versioned, so in CI the print-shop PDF is absent and skipped;
 * where it exists it has to match.
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { EDITIONS, PDF, PDF_COPY, RECORD, ROOT, fingerprint, sourcesFingerprint } from './lib/edition.mjs';

const problems = [];
const record = existsSync(RECORD) ? JSON.parse(await readFile(RECORD, 'utf8')) : null;

if (!record) {
  problems.push('Falta src/data/edicion.json.');
} else {
  if ((await sourcesFingerprint()) !== record.sources) {
    problems.push('El contenido o la maqueta cambiaron después de generar las ediciones.');
  }
  for (const { id, label, target, local } of EDITIONS) {
    const current = await fingerprint(target);
    if (current === null && local) console.log(`  ${label}: no está en este equipo (${target})`);
    else if (current !== record.editions[id]) problems.push(`${label}: no es el de la última edición (${target}).`);
    else console.log(`  ${label}: al día`);
  }
  if (existsSync(path.join(ROOT, PDF_COPY))) {
    const [copy, download] = await Promise.all([PDF_COPY, PDF].map((f) => readFile(path.join(ROOT, f))));
    if (!copy.equals(download)) problems.push(`${PDF_COPY} no es el mismo archivo que se descarga.`);
  }
}

if (problems.length) {
  console.error(`\nLas ediciones del libro NO están alineadas:`);
  for (const problem of problems) console.error(`  ${problem}`);
  console.error('  Corré: npm run libro');
  process.exit(1);
}
console.log('Libro 3D, PDF, EPUB e imprenta: la misma edición.');
