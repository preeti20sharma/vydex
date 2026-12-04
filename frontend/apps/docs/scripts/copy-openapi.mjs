/**
 * Copies the public API spec from the backend into the docs app, so the docs build never needs
 * the backend running. The copy in static/ is checked in: when the backend file is missing (a
 * docs-only checkout) the existing copy is used, and when both are missing the build fails.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const source = fileURLToPath(new URL('../../../../backend/openapi-public.yml', import.meta.url));
const target = fileURLToPath(new URL('../static/openapi-public.yml', import.meta.url));
const shown = (path) => relative(process.cwd(), path).split('\\').join('/');

if (existsSync(source)) {
  mkdirSync(dirname(target), { recursive: true });
  copyFileSync(source, target);
  console.warn(`openapi: copied ${shown(source)} -> ${shown(target)}`);
} else if (existsSync(target)) {
  console.warn(`openapi: ${shown(source)} not found, using the checked-in ${shown(target)}`);
} else {
  console.error(
    `openapi: no spec. Expected ${shown(source)} (generate it in backend/) or a copy at ${shown(target)}.`,
  );
  process.exit(1);
}

const text = readFileSync(target, 'utf8');
if (!/^openapi:\s*3\./m.test(text) || !/^paths:/m.test(text)) {
  console.error(`openapi: ${shown(target)} does not look like an OpenAPI 3 document.`);
  process.exit(1);
}
