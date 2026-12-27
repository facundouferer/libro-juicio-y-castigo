/**
 * Rebuilds the whole book from its content, in one go: the PDF, the EPUB, the
 * pages of the 3D book and, for the print shop, the PDF and the editable Draw.
 *
 *   npm run libro
 *
 * Any step that fails stops the run before the edition is recorded, so
 * `npm run check` keeps failing until everything has been rebuilt.
 *
 * `npm run map` is left out on purpose: it hands every photograph a new place
 * from the current length of the texts, so it would move photographs that the
 * editors have already approved. src/data/image-map.json is taken as it is.
 */
import { spawn } from 'node:child_process';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { EDITIONS, RECORD, ROOT, fingerprint, sourcesFingerprint } from './lib/edition.mjs';

const run = (script, ...args) =>
  new Promise((resolve, reject) => {
    const started = Date.now();
    const child = spawn(process.execPath, [path.join('scripts', script), ...args], { cwd: ROOT });
    let output = '';
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code) return reject(new Error(`Falló ${script}:\n${output}`));
      console.log(`  ✓ ${script} (${Math.round((Date.now() - started) / 1000)} s)`);
      resolve();
    });
  });

try {
  for (const script of ['normalize-content.mjs', 'build-heading-index.mjs', 'parse-captions.mjs', 'optimize-images.mjs']) {
    await run(script);
  }
  const sources = await sourcesFingerprint();
  await Promise.all([run('build-pdf.mjs'), run('build-epub.mjs')]);
  // All of them read what the PDF build left.
  await Promise.all([
    run('build-book-pages.mjs'),
    run('build-imprenta.mjs'),
    run('build-odg.mjs', '--imprenta'),
    run('build-downloads.mjs'),
  ]);

  if ((await sourcesFingerprint()) !== sources) throw new Error('El contenido cambió mientras se generaba el libro. Volvé a correr npm run libro.');
  const editions = {};
  for (const { id, target } of EDITIONS) editions[id] = await fingerprint(target);
  await writeFile(RECORD, `${JSON.stringify({ note: 'Lo escribe `npm run libro`. No editar a mano.', sources, editions }, null, 2)}\n`);
  await run('check-edicion.mjs');
  console.log('\nLibro 3D, PDF, EPUB e imprenta regenerados: la misma edición.');
} catch (error) {
  console.error(`\n${error.message}`);
  process.exit(1);
}
