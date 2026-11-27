import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { CJK_FONTS, charsFor } from '../scripts/fonts-build.mjs';
import { BUNDLED_FONTS } from '../src/i18n/index.ts';

const manifest = JSON.parse(readFileSync(new URL('../assets/fonts/fonts.json', import.meta.url), 'utf8'));

test('the bundled bold fonts hold every character their language shows (rerun scripts/fonts-build.mjs after editing strings)', () => {
  for (const [locale, { file }] of Object.entries(CJK_FONTS)) {
    const entry = manifest[locale], bytes = readFileSync(new URL(`../assets/fonts/${file}`, import.meta.url));
    assert.equal(entry.file, file);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), entry.sha256, `${file} matches fonts.json`);
    const held = new Set([...entry.chars].map(ch => ch.codePointAt(0)));
    const missing = [...charsFor(locale)].filter(cp => !held.has(cp)).map(cp => String.fromCodePoint(cp));
    assert.deepEqual(missing, [], `${locale}: characters missing from ${file}`);
    assert.equal(`${BUNDLED_FONTS[locale as keyof typeof BUNDLED_FONTS]}.otf`, file, 'the game loads the same file');
  }
});
