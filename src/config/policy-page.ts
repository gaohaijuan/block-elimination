/**
 * Which privacy policy page the settings row opens (1.1.8, docs/MOBILE.md「隐私同意」). The company site
 * www.tengdagames.com has /privacy/en/ and /privacy/zh/; store-release.json holds the English one.
 * No imports: scripts/build.mjs loads this file directly, and the game bundles nothing else with it.
 */

/** The Chinese page beside an English one, or '' when the address has no /en/ page. */
export function chinesePolicyUrl(url: string): string { return /\/en\/$/.test(url) ? url.replace(/\/en\/$/, '/zh/') : ''; }

/** Chinese players (zh-*) get the Chinese page when there is one, everyone else the English one. */
export function policyPageFor(locale: string, en: string, zh = ''): string { return locale.startsWith('zh') && zh ? zh : en; }
