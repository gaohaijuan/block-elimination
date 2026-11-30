import { build, context } from 'esbuild';
import { mkdir, copyFile, stat, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { pagePack, PRAISE_PACK, SUBPACKAGES } from '../src/ui/packs.ts';
import { chinesePolicyUrl } from '../src/config/policy-page.ts';
import { ADMOB_TEST_UNITS, GOOGLE_TEST_PUBLISHER, privacyPolicyUrl, releaseAdUnits, releaseProblems } from '../src/config/store-release.ts';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const entries = [
  ['src/platform/browser.ts', 'dist/web/app.js', 'iife'],
  ['src/platform/wechat-miniprogram.ts', 'platforms/miniprogram/pages/game/game.js', 'cjs'],
  ['src/platform/wechat-game.ts', 'platforms/minigame/game.js', 'cjs'],
  // The store app (Capacitor, docs/MOBILE.md): the browser entry with test tools and preview switches compiled out.
  ['src/platform/browser.ts', 'dist/mobile/app.js', 'iife', { __STORE_BUILD__: 'true' }],
];
// `--release` (npm run build:release): the store bundle gets the company's ad units from store-release.json and the
// build stops if they are missing or still Google's test IDs. Otherwise it gets Google's test units.
const release = process.argv.includes('--release');
const runtimeAssets = ['tiles.png', 'icons.png', 'ui.png', 'background.png', 'atlas.json'];

export async function copyRuntimeAssets() {
  for (const output of ['dist/web/assets/ui', 'dist/mobile/assets/ui', 'platforms/miniprogram/assets/ui', 'platforms/minigame/assets/ui']) {
    await mkdir(path.join(root, output), { recursive: true });
    await Promise.all(runtimeAssets.map(name => copyFile(path.join(root, 'assets/ui', name), path.join(root, output, name))));
    // Praise word art and page art live beside the UI atlas: <platform>/assets/{praise,pages}/.
    // The mini game instead splits them into subpackages (src/ui/packs.ts): <name>/{pages,praise}/.
    const minigame = output.startsWith('platforms/minigame');
    for (const folder of ['praise', 'pages']) {
      const files = (await readdir(path.join(root, 'assets', folder))).filter(name => /\.(png|jpg)$/.test(name));
      const target = name => {
        const pack = !minigame ? 'main' : folder === 'praise' ? PRAISE_PACK : pagePack(name.replace(/\.(png|jpg)$/, ''));
        return pack === 'main' ? path.join(root, output, '..', folder) : path.join(root, 'platforms/minigame', pack, folder);
      };
      // Start clean so retired art never lingers in a package.
      for (const dir of new Set([path.join(root, output, '..', folder), ...(minigame ? SUBPACKAGES.map(pack => path.join(root, 'platforms/minigame', pack, folder)) : [])])) await rm(dir, { recursive: true, force: true });
      for (const name of files) {
        // The yard (a test-build preview) stays out of the WeChat builds for now (src/ui/packs.ts).
        if (output.startsWith('platforms/') && folder === 'pages' && pagePack(name.replace(/\.(png|jpg)$/, '')) === 'yard') continue;
        await mkdir(target(name), { recursive: true });
        await copyFile(path.join(root, 'assets', folder, name), path.join(target(name), name));
      }
    }
  }
  // Bundled bold CJK fonts (scripts/fonts-build.mjs) for the web page and the store app, as scripts so a page opened
  // from a file (the desktop trial) can load them too: each one hands its bytes to window.__blockFont(locale, base64).
  // Recorded sounds (src/ui/sound.ts) and their licences: web and Android only (the WeChat builds keep the synthesised tones).
  const sounds = (await readdir(path.join(root, 'assets/audio'))).filter(name => /\.(wav|txt)$/.test(name));
  for (const dir of ['dist/web/assets/audio', 'dist/mobile/assets/audio']) {
    await mkdir(path.join(root, dir), { recursive: true });
    await Promise.all(sounds.map(name => copyFile(path.join(root, 'assets/audio', name), path.join(root, dir, name))));
  }
  const fonts = JSON.parse(await readFile(path.join(root, 'assets/fonts/fonts.json'), 'utf8'));
  for (const dir of ['dist/web/assets/fonts', 'dist/mobile/assets/fonts']) {
    await rm(path.join(root, dir), { recursive: true, force: true });
    await mkdir(path.join(root, dir), { recursive: true });
    await copyFile(path.join(root, 'assets/fonts/OFL.txt'), path.join(root, dir, 'OFL.txt'));
    for (const [locale, { file }] of Object.entries(fonts)) {
      const data = (await readFile(path.join(root, 'assets/fonts', file))).toString('base64');
      await writeFile(path.join(root, dir, file.replace(/\.otf$/, '.js')), `window.__blockFont&&window.__blockFont(${JSON.stringify(locale)},${JSON.stringify(data)});\n`);
    }
  }
  // A mini game subpackage folder needs its own entry script, even an empty one.
  for (const pack of SUBPACKAGES) await writeFile(path.join(root, 'platforms/minigame', pack, 'game.js'), '// Art-only subpackage (see src/ui/packs.ts).\n');
  await reportMinigameSize();
}

/** Main package must stay ≤ 4 MB; subpackages count toward the total only. */
async function reportMinigameSize() {
  const size = async dir => {
    let total = 0;
    for (const entry of await readdir(dir, { withFileTypes: true })) total += entry.isDirectory() ? await size(path.join(dir, entry.name)) : (await stat(path.join(dir, entry.name))).size;
    return total;
  };
  const base = path.join(root, 'platforms/minigame'), packs = {};
  for (const pack of SUBPACKAGES) packs[pack] = await size(path.join(base, pack));
  const main = await size(base) - Object.values(packs).reduce((a, b) => a + b, 0);
  const mb = n => (n / 1048576).toFixed(2) + ' MB';
  console.log(`minigame main ${mb(main)}, ${SUBPACKAGES.map(pack => `${pack} ${mb(packs[pack])}`).join(', ')}`);
  if (main > 4 * 1048576) console.warn('WARNING: minigame main package is over 4 MB');
}

async function storeAdUnits() {
  if (!release) return ADMOB_TEST_UNITS;
  const config = JSON.parse(await readFile(path.join(root, 'store-release.json'), 'utf8'));
  const problems = releaseProblems(config);
  if (problems.length) throw new Error(`store-release.json is not ready for a release build:\n- ${problems.join('\n- ')}`);
  return releaseAdUnits(config);
}

/** Test and release apps both link the policy page once store-release.json has it (a release build refuses a malformed one). */
async function storePolicyUrl() {
  try { return privacyPolicyUrl(JSON.parse(await readFile(path.join(root, 'store-release.json'), 'utf8'))); } catch { return ''; }
}

export async function buildAll(watch = false) {
  // __AD_TESTING__: the QA app (Google's test units) may override age and country for testing; a release has no such code.
  const policy = await storePolicyUrl();
  const storeDefine = { __ADMOB_UNITS__: JSON.stringify(await storeAdUnits()), __PRIVACY_POLICY_URL__: JSON.stringify(policy), __PRIVACY_POLICY_URL_ZH__: JSON.stringify(chinesePolicyUrl(policy)), __AD_TESTING__: JSON.stringify(!release) };
  for (const dir of ['dist/web', 'dist/mobile']) {
    await mkdir(path.join(root, dir), { recursive: true });
    await copyFile(path.join(root, 'web/index.html'), path.join(root, dir, 'index.html'));
  }
  await copyRuntimeAssets();
  for (const [entry, outfile, format, define = {}] of entries) {
    const options = { entryPoints: [path.join(root, entry)], outfile: path.join(root, outfile), bundle: true, minify: true, format, target: 'es2018', charset: 'utf8', legalComments: 'none', logLevel: 'warning', define: { __APP_VERSION__: JSON.stringify(version), ...define, ...(define.__STORE_BUILD__ ? storeDefine : {}) } };
    if (watch) {
      const ctx = await context(options);
      await ctx.watch();
    } else {
      await build(options);
      console.log(`${outfile}: ${((await stat(path.join(root, outfile))).size / 1024).toFixed(1)} KB`);
    }
  }
  if (release && !watch && (await readFile(path.join(root, 'dist/mobile/app.js'), 'utf8')).includes(GOOGLE_TEST_PUBLISHER)) throw new Error('dist/mobile/app.js still contains a Google test ad ID');
  if (release) console.log('dist/mobile: release ad units from store-release.json');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildAll();
