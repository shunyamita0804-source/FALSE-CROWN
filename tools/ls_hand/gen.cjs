// クラウン・サバイバルの棚・押し入れの「手」の仮の絵（イラスト寄り。2026-12-14 本人：写真のような手が気持ち悪い）。
// 実行：cd tools/ls_hand && node gen.cjs → hand_open.png / hand_grab.png を public/assets/ui/ls/ls_hand_{open,grab}.webp（可逆）へ変換する。正式は依頼ZIPで。
const { chromium } = require('playwright');
const fs = require('fs');
const skin = '#f3cba4', shade = '#e0a982', line = '#4a2a1a';
function hand(fingers, thumb, curl) {
  const shapes = [
    ...fingers.map(([x, y, w, h]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${w / 2}"/>`),
    `<g transform="rotate(${thumb.r} ${thumb.cx} ${thumb.cy})"><rect x="${thumb.x}" y="${thumb.y}" width="22" height="${thumb.h}" rx="11"/></g>`,
    `<rect x="54" y="88" width="86" height="80" rx="28"/>`,
    `<rect x="70" y="150" width="54" height="44" rx="6"/>`,
  ].join('');
  const knuckles = curl ? fingers.map(([x, y, w]) => `<path d="M ${x + 4} ${y + 14} Q ${x + w / 2} ${y + 8} ${x + w - 4} ${y + 14}" stroke="${shade}" stroke-width="4" fill="none" stroke-linecap="round"/>`).join('') : fingers.map(([x, y, w]) => `<rect x="${x + 4}" y="${y + 5}" width="${w - 8}" height="${Math.min(14, w - 6)}" rx="${(w - 8) / 2}" fill="#f8dcc0"/>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="192" height="192" viewBox="0 0 192 192">
<g fill="${line}" stroke="${line}" stroke-width="9" stroke-linejoin="round">${shapes}</g>
<g fill="${skin}">${shapes}</g>
<path d="M 60 150 Q 96 172 134 150 L 134 168 Q 96 184 60 168 Z" fill="${shade}" opacity="0.6"/>
${knuckles}
</svg>`;
}
const open = hand([[58, 34, 20, 80], [80, 20, 21, 90], [103, 28, 20, 84], [125, 46, 18, 66]], { x: 42, y: 96, h: 62, r: -34, cx: 62, cy: 150 }, false);
const grab = hand([[58, 72, 20, 46], [80, 64, 21, 52], [103, 68, 20, 48], [125, 80, 18, 38]], { x: 46, y: 104, h: 50, r: -16, cx: 62, cy: 150 }, true);
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 192, height: 192 }, deviceScaleFactor: 1 });
  for (const [n, svg] of [['open', open], ['grab', grab]]) {
    await p.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
    await p.screenshot({ path: `hand_${n}.png`, omitBackground: true, clip: { x: 0, y: 0, width: 192, height: 192 } });
  }
  await b.close();
})();
