// Copies the PDF.js worker to public/ so it is served as a static file.
// Next 14's webpack cannot bundle the ESM worker; keeping it in sync with the
// installed pdfjs-dist version avoids "API version does not match" errors.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);
const pkgDir = dirname(require.resolve('pdfjs-dist/package.json'));
mkdirSync('public', { recursive: true });
copyFileSync(join(pkgDir, 'legacy/build/pdf.worker.min.mjs'), join('public', 'pdf.worker.min.mjs'));
console.log('pdf.worker.min.mjs copied to public/');
