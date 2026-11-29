import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CATALOGS, LOCALES, detectLocale, getLocale, isLocale, setLocale, t } from '../src/i18n/index.ts';
// @ts-expect-error Plain JS build helpers.
import { collectSources, placeholders } from '../scripts/i18n-keys.mjs';
// @ts-expect-error Plain JS build helpers.
import { catalogSource, keysSource, parseTable, readTable } from '../scripts/i18n-build.mjs';

test('system language tags map to the supported locales', () => {
  const cases: [unknown, string][] = [
    ['zh_CN', 'zh-Hans'], ['zh-CN', 'zh-Hans'], ['zh', 'zh-Hans'], ['zh-Hans-SG', 'zh-Hans'], ['zh_TW', 'zh-Hant'], ['zh-HK', 'zh-Hant'], ['zh-Hant', 'zh-Hant'],
    ['en', 'en'], ['en-GB', 'en'], ['ja-JP', 'ja'], ['ko_KR', 'ko'], ['es-419', 'es'], ['pt-PT', 'pt-BR'], ['pt_BR', 'pt-BR'], ['fr-CA', 'fr'],
    ['de-AT', 'de'], ['it', 'it'], ['ru-RU', 'ru'], ['tr', 'tr'], ['id-ID', 'id'], ['in-ID', 'id'], ['th-TH', 'th'], ['vi-VN', 'vi'],
    ['ar-SA', 'en'], ['', 'en'], [undefined, 'en'], [42, 'en'],
  ];
  for (const [tag, locale] of cases) assert.equal(detectLocale(tag), locale, String(tag));
  assert.equal(LOCALES.length, 15);
  assert.ok(isLocale('pt-BR') && !isLocale('pt') && !isLocale(null));
});

test('t() translates, fills values and falls back to English, then the source', () => {
  try {
    setLocale('zh-Hans');
    assert.equal(t('第 {0} 关', 12), '第 12 关');
    setLocale('en');
    assert.equal(t('第 {0} 关', 12), 'Level 12');
    assert.equal(t('今日已完成 {0}/{1}', 3, 5), 'Done today 3/5');
    assert.equal(t('没有这句'), '没有这句');
    setLocale('de');
    assert.equal(t('设置'), 'Einstellungen');
    setLocale('nope' as never);
    assert.equal(getLocale(), 'zh-Hans');
  } finally { setLocale('zh-Hans'); }
});

test('every string the game shows has a translation in every language, with the same placeholders', () => {
  const sources: Map<string, string> = collectSources();
  const { locales, rows } = readTable();
  const table = new Map<string, string[]>(rows.map((row: string[]) => [row[0], row.slice(1)]));
  const missing = [...sources.keys()].filter(source => !table.has(source));
  assert.deepEqual(missing, [], 'add these rows to src/i18n/strings.tsv, then run node scripts/i18n-build.mjs');
  const stale = [...table.keys()].filter(source => !sources.has(source));
  assert.deepEqual(stale, [], 'these rows are no longer used');
  assert.deepEqual([...locales].sort(), Object.keys(CATALOGS).sort());
  for (const [source, values] of table) {
    values.forEach((value, i) => {
      assert.ok(value.trim(), `${locales[i]} is empty for ${source}`);
      assert.deepEqual(placeholders(value), placeholders(source), `${locales[i]}: ${source} → ${value}`);
    });
  }
});

/** A Windows checkout may turn line ends into \r\n (Codex review of 0.8.8: the last locale read as "vi\r"). */
const lf = (text: string) => text.replace(/\r\n/g, '\n');
test('the table reads the same with Windows line ends', () => {
  const text = readFileSync(new URL('../src/i18n/strings.tsv', import.meta.url), 'utf8');
  const crlf = parseTable(lf(text).replace(/\n/g, '\r\n'));
  assert.deepEqual(crlf, parseTable(lf(text)));
  assert.equal(crlf.locales.at(-1), 'vi');
  assert.ok(crlf.rows.every((row: string[]) => row.every(cell => !cell.includes('\r'))));
});

test('the generated catalogs match the table', () => {
  const { locales, rows } = readTable();
  assert.equal(lf(readFileSync(new URL('../src/i18n/catalog/keys.ts', import.meta.url), 'utf8')), keysSource(rows), 'run node scripts/i18n-build.mjs (keys)');
  locales.forEach((locale: string, i: number) => {
    const file = readFileSync(new URL(`../src/i18n/catalog/${locale}.ts`, import.meta.url), 'utf8');
    assert.equal(lf(file), catalogSource(locale, rows, i + 1), `run node scripts/i18n-build.mjs (${locale})`);
  });
});
