// The five retouched store posters in every language (owner 12-02; studio baseline docs/06 §7 "replaceable title area").
// Codex drew each poster from the real game twice with an empty title plate: English game words (for every language but
// Chinese) and Chinese game words (for Traditional Chinese). This script sets each language's title on the plate
// (scripts/store-retouch-titles.json): first line cream, second gold, a thick brown rim, shrunk to fit the plate.
// Simplified Chinese keeps Codex's lettered posters.
//   node scripts/store-retouch.mjs [--lang en,ja] [--out .local/store-retouch]
// Masters: $ART_ROOT/brand/gameplay-retouch/i18n/{en,zh}-notitle-<name>.png (the plates' writable boxes in store-retouch-titles.json _plates).
import { chromium } from 'playwright';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const arg = name => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : undefined; };
const art = path.join(process.env.ART_ROOT || '/home/dev/block-art', 'brand/gameplay-retouch');
const dir = path.join(art, 'i18n');
const TITLES = JSON.parse(readFileSync(new URL('./store-retouch-titles.json', import.meta.url), 'utf8'));
// Where the title goes: the plates read off a grid in store-retouch-titles.json (Codex's plates.json marks only the middle).
const PLATES = TITLES._plates;
const NAMES = ['stars', 'bomb', 'bulldozer', 'yard', 'triple'];
// Simplified Chinese: Codex's lettered posters as they are.
const ZH = { stars: 'level70-stars-v2-zh-1080x1920.png', bomb: 'bomb-dense-redrim-zh-1080x1920.png', bulldozer: 'bulldozer-dense-slot-fixed-zh-1080x1920.png', yard: 'yard-complete-zh-1080x1920.png', triple: 'triple-clear-zh-1080x1920.png' };
const langs = (arg('--lang') ?? ['en', 'zh-Hans', ...Object.keys(TITLES).filter(k => !k.startsWith('_') && k !== 'en')].join(',')).split(',');
const out = arg('--out') ?? '.local/store-retouch';

const fontDir = '.local/retouch-fonts';
const b64 = f => readFileSync(f).toString('base64');
const latin = readFileSync(`${fontDir}/nunito.css`, 'utf8').replace(/url\((nunito-\d+\.woff2)\)/g, (_, f) => `url(data:font/woff2;base64,${b64(path.join(fontDir, f))})`);

const browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}) });
const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
try {
  for (const lang of langs) {
    const to = path.join(out, lang); mkdirSync(to, { recursive: true });
    if (lang === 'zh-Hans') { NAMES.forEach((n, i) => copyFileSync(path.join(art, ZH[n]), path.join(to, `P${i + 1}_1080x1920.png`))); console.log(lang, 'lettered'); continue; }
    const set = lang === 'zh-Hant' ? 'zh' : 'en';
    const own = existsSync(`${fontDir}/${lang}.woff2`) ? `@font-face{font-family:Title;font-weight:900;src:url(data:font/woff2;base64,${b64(`${fontDir}/${lang}.woff2`)})}` : '';
    for (const [i, n] of NAMES.entries()) {
      const [x, y, w, h] = PLATES[n], two = TITLES[lang][i].split('|');
      // A title with a break is also tried on one line (a wide, low plate like the yard's ribbon fits it bigger): the
      // layout with the larger letters wins.
      const join = /^(ja|zh-Hant)$/.test(lang) ? '' : ' ';
      const layouts = two.length > 1 ? [two, [two.join(join)]] : [two];
      let best = null;
      for (const lines of layouts) {
        const html = lines.map((l, j) => `<div class="${lines.length > 1 && j === 0 ? 'a' : 'b'}">${l.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`).join('');
        await page.setContent(`<!doctype html><html><head><style>${own}${latin}
          html,body{margin:0;width:1080px;height:1920px;overflow:hidden}
          body{background:url(data:image/png;base64,${b64(path.join(dir, `${set}-notitle-${n}.png`))}) 0 0/1080px 1920px}
          .plate{position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;display:flex;flex-direction:column;align-items:center;justify-content:center}
          .plate div{font-family:Title,Nunito,sans-serif;font-weight:900;line-height:1.04;white-space:nowrap;text-align:center;
            -webkit-text-stroke:.16em #5a2a10;paint-order:stroke fill;text-shadow:0 .07em 0 #3e1a08,0 .12em .14em rgba(40,16,4,.45)}
          .a{color:#fff3dc}.b{color:#ffc928}
        </style></head><body><div class="plate">${html}</div></body></html>`);
        await page.evaluate(() => document.fonts.ready);
        // Largest size that fits the plate (every line inside its width and height, a little margin for the rim).
        const size = await page.evaluate(([w, h]) => {
          const p = document.querySelector('.plate'), rows = [...p.children];
          let s = Math.min(h / rows.length / 1.04, 220);
          const fits = () => rows.every(r => r.getBoundingClientRect().width <= w * .92) && rows.reduce((t, r) => t + r.getBoundingClientRect().height, 0) <= h * .96;
          p.style.fontSize = s + 'px';
          while (s > 24 && !fits()) { s -= 2; p.style.fontSize = s + 'px'; }
          return s;
        }, [w, h]);
        if (!best || size > best.size * 1.08) { best = { size, file: path.join(to, `P${i + 1}_1080x1920.png`) }; await page.screenshot({ path: best.file }); }
      }
    }
    console.log(lang, set);
  }
} finally { await browser.close(); }
