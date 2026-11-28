import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { LEVELS } from '../src/core/levels.ts';
import { LOCALES } from '../src/i18n/index.ts';

const listing = JSON.parse(readFileSync(new URL('../store/listing.json', import.meta.url), 'utf8')) as Record<string, { title: string; short: string; full: string } | string>;
const entries = Object.entries(listing).filter(([key]) => !key.startsWith('_')) as [string, { title: string; short: string; full: string }][];
const length = (text: string) => [...text].length;

test('the Play listing has every game language, within Play\'s limits', () => {
  assert.equal(entries.length, LOCALES.length, 'one listing per language the game speaks');
  for (const [lang, item] of entries) {
    assert.ok(length(item.title) <= 30, `${lang} title ${length(item.title)} > 30`);
    assert.ok(length(item.short) <= 80, `${lang} short ${length(item.short)} > 80`);
    assert.ok(length(item.full) <= 4000, `${lang} full ${length(item.full)} > 4000`);
    assert.ok(item.title.includes('Block Spree'), `${lang} title names the game`);
  }
});

test('the listing states what the game has: the level count and the language count', () => {
  for (const [lang, item] of entries) {
    assert.ok(item.full.includes(String(LEVELS.length)), `${lang}: ${LEVELS.length} levels`);
    assert.ok(item.full.includes(String(LOCALES.length)), `${lang}: ${LOCALES.length} languages`);
    assert.ok(item.full.includes('8×8'), `${lang}: the 8×8 board`);
  }
});
