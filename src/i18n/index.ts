/**
 * Languages (docs/I18N.md). Source strings are the Simplified Chinese text itself, with {0} {1} … for values:
 * `t('第 {0} 关', 12)`. Each catalog maps that source to its translation; a missing entry falls back to English,
 * then to the source. `N('…')` marks a string that is translated later (where it is shown) so the catalog test finds it.
 */
import en from './catalog/en.ts';
import zhHant from './catalog/zh-Hant.ts';
import ja from './catalog/ja.ts';
import ko from './catalog/ko.ts';
import es from './catalog/es.ts';
import ptBR from './catalog/pt-BR.ts';
import fr from './catalog/fr.ts';
import de from './catalog/de.ts';
import it from './catalog/it.ts';
import ru from './catalog/ru.ts';
import tr from './catalog/tr.ts';
import id from './catalog/id.ts';
import th from './catalog/th.ts';
import vi from './catalog/vi.ts';
import { KEYS } from './catalog/keys.ts';

export const LOCALES = [
  { code: 'zh-Hans', name: '简体中文' }, { code: 'zh-Hant', name: '繁體中文' }, { code: 'en', name: 'English' },
  { code: 'ja', name: '日本語' }, { code: 'ko', name: '한국어' }, { code: 'es', name: 'Español' },
  { code: 'pt-BR', name: 'Português' }, { code: 'fr', name: 'Français' }, { code: 'de', name: 'Deutsch' },
  { code: 'it', name: 'Italiano' }, { code: 'ru', name: 'Русский' }, { code: 'tr', name: 'Türkçe' },
  { code: 'id', name: 'Bahasa Indonesia' }, { code: 'th', name: 'ไทย' }, { code: 'vi', name: 'Tiếng Việt' },
] as const;
export type Locale = typeof LOCALES[number]['code'];

/** Each catalog lists translations in the order of KEYS (the sources). */
export const CATALOGS: Record<Exclude<Locale, 'zh-Hans'>, readonly string[]> = {
  en, 'zh-Hant': zhHant, ja, ko, es, 'pt-BR': ptBR, fr, de, it, ru, tr, id, th, vi,
};
const INDEX = new Map(KEYS.map((key, i) => [key, i]));

export const LOCALE_STORAGE_KEY = 'wood-blocks.locale.v1';
const CODES = new Set<string>(LOCALES.map(locale => locale.code));
export const isLocale = (value: unknown): value is Locale => typeof value === 'string' && CODES.has(value);

/**
 * System language tag → supported locale ('zh_CN', 'zh-TW', 'pt_PT', 'en-GB' …). Unknown languages get English.
 * Chinese without a script or region counts as Simplified; Taiwan, Hong Kong and Macau as Traditional.
 */
export function detectLocale(tag: unknown): Locale {
  if (typeof tag !== 'string' || !tag.trim()) return 'en';
  const parts = tag.trim().replace(/_/g, '-').toLowerCase().split('-');
  const [lang] = parts;
  if (lang === 'zh') return parts.some(p => p === 'hant' || p === 'tw' || p === 'hk' || p === 'mo') ? 'zh-Hant' : 'zh-Hans';
  if (lang === 'pt') return 'pt-BR';
  if (lang === 'in') return 'id';
  const direct = LOCALES.find(locale => locale.code === lang);
  return direct ? direct.code : 'en';
}

let current: Locale = 'zh-Hans';
export const getLocale = () => current;
export function setLocale(locale: Locale) { current = isLocale(locale) ? locale : 'zh-Hans'; }

const fill = (text: string, args: readonly (string | number)[]) => args.length ? text.replace(/\{(\d+)\}/g, (all, i) => i < args.length ? String(args[i]) : all) : text;

/** Translate `source` (the Simplified Chinese text) into the current language. */
export function t(source: string, ...args: (string | number)[]) {
  const i = INDEX.get(source);
  const text = current === 'zh-Hans' || i === undefined ? source : CATALOGS[current][i] ?? en[i] ?? source;
  return fill(text, args);
}
/** Marks a source string for the catalog without translating it here. */
export const N = (source: string) => source;

/**
 * Bold faces shipped with the game for Chinese, Japanese and Korean (scripts/fonts-build.mjs): phones often have no
 * bold face for these scripts. A loaded one heads its language's font stack, so every device draws the same bold.
 */
export const BUNDLED_FONTS: Partial<Record<Locale, string>> = { 'zh-Hans': 'block-cjk-sc', 'zh-Hant': 'block-cjk-tc', ja: 'block-cjk-jp', ko: 'block-cjk-kr' };
const bundled = new Set<Locale>();
export const bundledFamily = (locale: Locale) => `Block Bold ${locale}`;
export const hasBundledFont = (locale = current) => bundled.has(locale);
export function markBundledFont(locale: Locale) { bundled.add(locale); }

/** Fonts per script: Chinese, Japanese and Korean need their own faces so shared characters take the local shapes. */
export function fontStack(locale = current) {
  const tail = 'system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",sans-serif', own = bundled.has(locale) ? `"${bundledFamily(locale)}",` : '';
  if (locale === 'zh-Hans') return `${own}"PingFang SC","Microsoft YaHei",${tail}`;
  if (locale === 'zh-Hant') return `${own}"PingFang TC","Microsoft JhengHei","Noto Sans TC",${tail}`;
  if (locale === 'ja') return `${own}"Hiragino Sans","Hiragino Kaku Gothic ProN","Yu Gothic","Meiryo","Noto Sans JP",${tail}`;
  if (locale === 'ko') return `${own}"Apple SD Gothic Neo","Malgun Gothic","Noto Sans KR",${tail}`;
  if (locale === 'th') return `"Thonburi","Leelawadee UI","Noto Sans Thai",${tail}`;
  return `${tail},"PingFang SC","Microsoft YaHei"`;
}
