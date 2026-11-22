/**
 * Lists every translatable source string (docs/I18N.md): tx('…') / t('…') / N('…') calls under src/, plus the
 * colour names. The tuner (test builds only) stays in Chinese and is skipped. `node scripts/i18n-keys.mjs` prints them.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../src/', import.meta.url));
const SKIP = ['i18n/', 'tuner/'];
const CALL = /(?<![\w.$])(?:tx|t|N)\(\s*'((?:[^'\\\n]|\\.)*)'/g;

function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => entry.isDirectory() ? files(join(dir, entry.name)) : entry.name.endsWith('.ts') ? [join(dir, entry.name)] : []);
}

export function collectSources() {
  const found = new Map();
  for (const file of files(root)) {
    const rel = relative(root, file).replace(/\\/g, '/');
    if (SKIP.some(prefix => rel.startsWith(prefix))) continue;
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(CALL)) {
      const source = match[1].replace(/\\'/g, "'");
      if (/\p{Script=Han}/u.test(source) && !found.has(source)) found.set(source, rel);
    }
  }
  const colors = readFileSync(join(root, 'core/colors.ts'), 'utf8').match(/COLOR_NAMES = \[([^\]]*)\]/);
  for (const name of colors?.[1].match(/'[^']*'/g) ?? []) found.set(name.slice(1, -1), 'core/colors.ts');
  return found;
}

/** `{0}`-style placeholders a string uses, sorted. */
export const placeholders = text => [...new Set(text.match(/\{\d+\}/g) ?? [])].sort();

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const sources = collectSources();
  for (const [source, file] of sources) console.log(`${file}\t${source}`);
  console.error(`${sources.size} strings`);
}
