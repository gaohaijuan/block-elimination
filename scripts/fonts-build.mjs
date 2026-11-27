/**
 * Bundled bold fonts for Chinese, Japanese and Korean (docs/I18N.md, 0.7.1). Phones draw these languages with a
 * system font that often has no bold face (Redmi 2026-11-26/27: every Chinese word came out regular, digits bold).
 * The game ships Noto Sans CJK Bold (SIL OFL 1.1) cut down to the characters it shows: each language's column of
 * src/i18n/strings.tsv, the language names (the language page), ASCII, Latin-1, common punctuation and, for Simplified
 * Chinese, every other character written in src/ (test pages). fonts.json lists each file's characters and hash; run
 * after editing the table, and `npm test` checks the fonts still hold every string.
 *   node scripts/fonts-build.mjs [NotoSansCJK-Bold.ttc]
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readTable } from './i18n-build.mjs';
import { LOCALES } from '../src/i18n/index.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const source = process.argv[2] ?? '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc';
/** Locale → file and face in the collection (Noto Sans CJK: JP 0, KR 1, SC 2, TC 3). */
export const CJK_FONTS = { 'zh-Hans': { file: 'block-cjk-sc.otf', face: 2 }, 'zh-Hant': { file: 'block-cjk-tc.otf', face: 3 }, ja: { file: 'block-cjk-jp.otf', face: 0 }, ko: { file: 'block-cjk-kr.otf', face: 1 } };

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
/** Always there: ASCII, Latin-1, general punctuation, arrows and shapes the UI uses, CJK punctuation, full-width forms. */
const BASE = [...range(0x20, 0x7e), ...range(0xa0, 0xff), ...range(0x2010, 0x2027), ...range(0x2030, 0x205e), 0x2190, 0x2192, 0x2605, 0x2606, 0x2713, 0x2715, 0x221e, ...range(0x3000, 0x303f), ...range(0xff01, 0xff5e)];

/** Every non-ASCII character written in the game's own source (test pages draw Chinese labels in any language). */
function sourceChars() {
  const out = new Set();
  const walk = dir => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      if (statSync(full).isDirectory()) { if (name !== 'catalog') walk(full); }
      else if (name.endsWith('.ts')) for (const ch of readFileSync(full, 'utf8')) if (ch.codePointAt(0) > 0x7f) out.add(ch.codePointAt(0));
    }
  };
  walk(path.join(root, 'src'));
  return out;
}

/** The characters `locale` must draw. */
export function charsFor(locale) {
  const { locales, rows } = readTable(), column = locales.indexOf(locale) + 1;
  const out = new Set(BASE);
  for (const { name } of LOCALES) for (const ch of name) out.add(ch.codePointAt(0));
  for (const row of rows) for (const ch of row[column] ?? '') out.add(ch.codePointAt(0));
  if (locale === 'zh-Hans') { for (const row of rows) for (const ch of row[0]) out.add(ch.codePointAt(0)); for (const cp of sourceChars()) out.add(cp); }
  return out;
}

function subset(hb, font, face, codepoints) {
  let heap = new Uint8Array(hb.memory.buffer);
  const at = hb.malloc(font.byteLength);
  heap = new Uint8Array(hb.memory.buffer); heap.set(font, at);
  const blob = hb.hb_blob_create(at, font.byteLength, 2, 0, 0), faceRef = hb.hb_face_create(blob, face);
  hb.hb_blob_destroy(blob);
  const input = hb.hb_subset_input_create_or_fail(), unicodes = hb.hb_subset_input_unicode_set(input);
  for (const cp of codepoints) hb.hb_set_add(unicodes, cp);
  const result = hb.hb_subset_or_fail(faceRef, input);
  hb.hb_subset_input_destroy(input);
  if (!result) throw new Error(`subset failed for face ${face}`);
  const out = hb.hb_face_reference_blob(result), data = hb.hb_blob_get_data(out, 0), length = hb.hb_blob_get_length(out);
  const bytes = Buffer.from(new Uint8Array(hb.memory.buffer).slice(data, data + length));
  hb.hb_blob_destroy(out); hb.free(at);
  return bytes;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const wasm = readFileSync(path.join(root, 'node_modules/harfbuzzjs/dist/harfbuzz-subset.wasm'));
  const { instance } = await WebAssembly.instantiate(wasm);
  const font = readFileSync(source), out = path.join(root, 'assets/fonts'), manifest = {};
  mkdirSync(out, { recursive: true });
  for (const [locale, { file, face }] of Object.entries(CJK_FONTS)) {
    const chars = charsFor(locale), bytes = subset(instance.exports, font, face, chars);
    writeFileSync(path.join(out, file), bytes);
    manifest[locale] = { file, sha256: createHash('sha256').update(bytes).digest('hex'), chars: String.fromCodePoint(...[...chars].sort((a, b) => a - b)) };
    console.log(`${locale}: ${chars.size} characters → ${file} ${(bytes.length / 1024).toFixed(0)} KB`);
  }
  writeFileSync(path.join(out, 'fonts.json'), `${JSON.stringify(manifest, null, 1)}\n`);
}
