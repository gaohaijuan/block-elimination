import { build, context } from 'esbuild';
import { copyFile, mkdir, readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const { version } = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const entries = [
  ['src/platform/browser.ts', 'dist/web/app.js', 'iife'],
  ['src/platform/wechat-game.ts', 'platforms/minigame/game.js', 'cjs'],
];

export async function buildAll(watch = false) {
  await mkdir(path.join(root, 'dist/web'), { recursive: true });
  await copyFile(path.join(root, 'web/index.html'), path.join(root, 'dist/web/index.html'));
  for (const [entry, outfile, format] of entries) {
    const options = {
      entryPoints: [path.join(root, entry)], outfile: path.join(root, outfile), bundle: true, minify: !watch,
      sourcemap: watch ? 'inline' : false, format, target: 'es2018', legalComments: 'none', logLevel: 'warning',
      define: { __APP_VERSION__: JSON.stringify(version) },
    };
    if (watch) await (await context(options)).watch();
    else {
      await build(options);
      console.log(`${outfile}: ${((await stat(path.join(root, outfile))).size / 1024).toFixed(1)} KB`);
    }
  }
  console.log(`version ${version}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await buildAll();
