/* Gör webbens PNG-ikoner av icon.svg och icon-mask.svg (från tools/logga.py). Kräver Playwright.
 * Chrome hämtar aldrig om en ikon med samma adress. Ändras utseendet: höj numret i filnamnen här, i manifestet, index.html och sw.js.
 * SVG:n läggs in i själva sidan. Via <img> från fel adress blev ikonerna 2026-12-19 bilder av en trasig bild, och det märktes inte. */
const { chromium } = require('playwright'), fs = require('fs'), path = require('path');
const UT = path.join(__dirname, '..', 'web', 'icons');
(async () => {
  const b = await chromium.launch();
  for (const [svg, px, namn] of [[path.join(UT, 'icon.svg'), 192, 'hubb-2-192.png'], [path.join(UT, 'icon.svg'), 512, 'hubb-2-512.png'], [path.join(__dirname, 'icon-mask.svg'), 512, 'hubb-2-mask-512.png']]) {
    const p = await b.newPage({ viewport: { width: px, height: px } });
    await p.setContent('<style>body{margin:0}svg{display:block;width:' + px + 'px}</style>' + fs.readFileSync(svg, 'utf8'));
    await p.screenshot({ path: path.join(UT, namn), omitBackground: true });
    await p.close();
  }
  await b.close();
})();
