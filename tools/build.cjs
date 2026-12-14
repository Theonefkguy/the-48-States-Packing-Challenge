// Build a self-contained page. Prefer an installed offline KaTeX distribution.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const read = (name) => fs.readFileSync(name, 'utf8');
const b64 = (name) => fs.readFileSync(name).toString('base64');
const local = '/Applications/Readdown.app/Contents/Resources';
const installed = ['katex.min.js', 'katex.min.css'].every((file) =>
  fs.existsSync(path.join(local, file)),
);
const katex = installed ? require(path.join(local, 'katex.min.js')) : require('katex');
const dist = 'node_modules/katex/dist/';
const css = installed
  ? read(local + '/katex.min.css')
  : read(dist + 'katex.min.css').replace(
      /url\((fonts\/[^)]+)\)/g,
      (_, file) =>
        'url(data:font/' + path.extname(file).slice(1) + ';base64,' + b64(dist + file) + ')',
    );
const math = (tex, displayMode = false) =>
  katex.renderToString(tex, { displayMode, output: 'htmlAndMathml', throwOnError: true });
const fonts = [
  ['DM Sans', '@fontsource-variable/dm-sans', 'dm-sans-latin-wght-normal', '100 900'],
  ['Fraunces', '@fontsource-variable/fraunces', 'fraunces-latin-wght-normal', '100 900'],
  ['Plex Mono', '@fontsource/ibm-plex-mono', 'ibm-plex-mono-latin-500-normal', '500'],
];
const fontCss = fonts
  .map(
    ([name, folder, file, weight]) =>
      "@font-face{font-family:'" +
      name +
      "';font-weight:" +
      weight +
      ';font-display:swap;src:url(data:font/woff2;base64,' +
      b64('node_modules/' + folder + '/files/' + file + '.woff2') +
      ") format('woff2')}",
  )
  .join('\n');
const notices = [
  ...fonts.map((f) => f[1] + '/LICENSE'),
  'katex/LICENSE',
  'lucide-static/LICENSE',
  'polygon-clipping/LICENSE.md',
  'robust-predicates/LICENSE',
]
  .map(
    (file) =>
      '## ' + file.split('/').slice(0, -1).join('/') + '\n\n' + read('node_modules/' + file),
  )
  .join('\n\n');
fs.writeFileSync('THIRD-PARTY.md', '# Third-party notices\n\n' + notices);
const map = read('data/states.json');
if (
  crypto.createHash('sha256').update(map).digest('hex') !== read('data/states.sha256').split(' ')[0]
) {
  throw Error('Map checksum mismatch');
}
const score = JSON.parse(read('solutions/score.json'));
const texasScore = JSON.parse(read('solutions/texas-score.json'));
const number = (n) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });
const fields = {
  REPO: 'https://github.com/Theonefkguy/the-48-States-Packing-Challenge',
  ICON: b64('web/mark.svg'),
  LOGO: read('web/mark.svg'),
  FONTS: fontCss,
  KATEX: css,
  CSS: read('web/style.css'),
  FORMULA: math(String.raw`\eta=\frac{\sum_{i=1}^{48} A_i}{L^2}\times100\%`, true),
  LENGTH: math('L'),
  AREA: math('A_i'),
  TOTAL: number(score.areaKm2),
  BOUND: number(score.areaBoundKm),
  TXFORMULA: math(
    String.raw`\eta=\frac{\sum_{i=1}^{48} A_i}{s^2 A_{\mathrm{TX}}}\times100\%`,
    true,
  ),
  TXBOUND: texasScore.areaBoundScale.toFixed(6),
  TXSOLUTION: read('solutions/texas.json'),
  TEXAS: read('web/texas.js'),
  RIGID: read('web/rigid.js'),
  MAP: map,
  SOLUTION: read('solutions/best.json'),
  CLIP: read('node_modules/polygon-clipping/dist/polygon-clipping.umd.min.js').replace(
    /\/\/# sourceMappingURL=.*/,
    '',
  ),
  ENGINE: read('web/geometry.js'),
  SHUFFLE: read('web/shuffle.js'),
  SETTLE: read('web/settle.js'),
  SHAKE: read('web/shake.js'),
  APP: read('web/app.js'),
  LICENSES: notices.replaceAll('--', '—'),
};
const html = read('web/template.html')
  .replace(/\{\{([a-z0-9-]+)\}\}/g, (_, name) =>
    read('node_modules/lucide-static/icons/' + name + '.svg').replace(
      /^[\s\S]*?<svg/,
      '<svg aria-hidden="true"',
    ),
  )
  .replace(/@@([A-Z]+)@@/g, (_, key) => fields[key]);
fs.writeFileSync('index.html', html);
