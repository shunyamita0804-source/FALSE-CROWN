// 館内の大型スクリーン（生活棟リビング・ゲームホール・会議室 A〜C）の「いつもの画面」の絵を作る（2026-12-06 本人：
// 仮の「FALSE CROWN」の文字がチープ。ひび割れの王冠のロゴにして、文字もデザインする）。
// 王冠：resources/screen_logo/crown_hex_source.png（本人の添付。紺の地に金の王冠と六角形）から紺の地を抜いた crown_hex_cut.png
//（赤の強さで不透明度を決め、地の紺 (0,5,18) を差し引いて色を戻した。作り直す時も同じ方法で）。
// 文字：Cinzel（SIL OFL 1.1。resources/screen_logo/OFL_Cinzel.txt）。フォントは絵に焼き込むので、ゲームには同梱しない。
// スクリーンごとに縦横の比が違うので、画面の大きさ（furniture.json の board）ごとに 1 枚ずつ書き出す。
// 使い方：node scripts/make-screen-logo.cjs  → public/assets/ui/screen/idle_<living|hall|meeting>.webp
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'resources/screen_logo');
const OUT = path.join(ROOT, 'public/assets/ui/screen');
// 部屋（絵の名前）→ スクリーンの大きさ（ワールドの px）と書き出しの倍率。端末で 2〜3 倍の細かさになるように
const SIZES = [
  { name: 'living', w: 910, h: 233, k: 2 },
  { name: 'hall', w: 660, h: 190, k: 2.5 },
  { name: 'meeting', w: 471, h: 95, k: 3 },
];

const b64 = (f) => fs.readFileSync(path.join(SRC, f)).toString('base64');

function html(w, h) {
  // 王冠はスクリーンの高さの 92%。左右に FALSE / CROWN を、王冠をはさんで振り分ける（中央の壇に向いた左右対称の画面）
  const crown = Math.round(h * 0.94);
  // 文字は左右の端に余白が残る大きさ（FALSE・CROWN と王冠で画面の幅の 8 割ほど）
  const fs1 = Math.round(Math.min(h * 0.27, (w * 0.8 - crown) / 2 / 3.9));
  return `<!doctype html><html><head><style>
@font-face { font-family: Cinzel; src: url(data:font/ttf;base64,${b64('Cinzel-VariableFont_wght.ttf')}) format('truetype'); font-weight: 400 900; }
html, body { margin: 0; background: #000; }
.scr { position: relative; width: ${w}px; height: ${h}px; overflow: hidden;
  background:
    radial-gradient(ellipse 60% 95% at 50% 50%, #12254d 0%, #0a1531 45%, #050a1a 80%, #03060f 100%); }
/* 画面のガラスの映り込み（ごく弱く。レトロな走査線などは入れない） */
.scr::after { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(115deg, rgba(255,255,255,0) 0 38%, rgba(190,210,255,0.06) 46%, rgba(255,255,255,0) 58%),
              radial-gradient(ellipse 120% 140% at 50% 50%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.55) 100%); }
.glow { position: absolute; left: 50%; top: 50%; width: ${Math.round(crown * 1.6)}px; height: ${Math.round(crown * 1.1)}px; transform: translate(-50%, -50%);
  background: radial-gradient(ellipse at center, rgba(255,196,90,0.22), rgba(255,196,90,0) 65%); }
.row { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; gap: ${Math.round(h * 0.04)}px; }
.crown { width: ${crown}px; height: ${crown}px; flex: none; background: url(data:image/png;base64,${b64('crown_hex_cut.png')}) center / contain no-repeat;
  filter: drop-shadow(0 0 ${Math.round(h * 0.05)}px rgba(255,190,80,0.45)); }
.word { position: relative; font-family: Cinzel; font-weight: 700; font-size: ${fs1}px; letter-spacing: 0.12em; line-height: 1; white-space: nowrap; }
.word.l { text-align: right; margin-right: -0.12em; }
.word .fill { position: relative; display: block;
  background: linear-gradient(180deg, #fff6d2 0%, #f3d27f 28%, #c99436 52%, #8a5a17 60%, #d6a84c 78%, #fbe39a 100%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 0 ${Math.max(1, fs1 * 0.05)}px rgba(0,0,0,0.9)) drop-shadow(0 0 ${fs1 * 0.35}px rgba(255,190,80,0.35)); }
/* 文字の縁の細い金（読みやすさのため、紺の地との境をはっきりさせる） */
.word .edge { position: absolute; inset: 0; color: transparent; -webkit-text-stroke: ${Math.max(1, fs1 * 0.03)}px rgba(255,228,150,0.55); }
/* 文字の上下の細い線と菱形（王冠の六角形の線に合わせた金の細線） */
.word .rule { position: absolute; left: 0; right: 0.12em; height: ${Math.max(1, Math.round(h * 0.012))}px;
  background: linear-gradient(90deg, rgba(214,168,76,0), rgba(214,168,76,0.95) 30%, rgba(255,230,160,1) 50%, rgba(214,168,76,0.95) 70%, rgba(214,168,76,0)); }
.word .rule.t { top: -0.42em; } .word .rule.b { bottom: -0.42em; }
.word.l .rule { background: linear-gradient(90deg, rgba(214,168,76,0), rgba(214,168,76,0.9) 45%, rgba(255,230,160,1)); }
.word.r .rule { left: 0.12em; right: 0; background: linear-gradient(90deg, rgba(255,230,160,1), rgba(214,168,76,0.9) 55%, rgba(214,168,76,0)); }
.word .gem { position: absolute; width: ${Math.round(h * 0.05)}px; height: ${Math.round(h * 0.05)}px; transform: translate(-50%, -50%) rotate(45deg);
  background: linear-gradient(135deg, #fff2c0, #c9973a); box-shadow: 0 0 ${Math.round(h * 0.03)}px rgba(255,200,100,0.8); }
.word.l .gem { left: calc(100% - 0.12em); } .word.r .gem { left: 0.12em; }
.word .gem.t { top: -0.42em; } .word .gem.b { top: calc(100% + 0.42em); }
</style></head><body>
<div class="scr" id="s">
  <div class="glow"></div>
  <div class="row">
    <div class="word l"><span class="rule t"></span><span class="gem t"></span><span class="fill">FALSE</span><span class="edge">FALSE</span><span class="rule b"></span><span class="gem b"></span></div>
    <div class="crown"></div>
    <div class="word r"><span class="rule t"></span><span class="gem t"></span><span class="fill">CROWN</span><span class="edge">CROWN</span><span class="rule b"></span><span class="gem b"></span></div>
  </div>
</div></body></html>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const s of SIZES) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.k });
    await page.setContent(html(s.w, s.h));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    const png = path.join(require('os').tmpdir(), `idle_${s.name}.png`);
    const webp = path.join(OUT, `idle_${s.name}.webp`);
    await page.locator('#s').screenshot({ path: png });
    // 軽くするため WebP（品質 90）に。Pillow を使う
    require('child_process').execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2], "WEBP", quality=90, method=6)', png, webp]);
    console.log('wrote', webp);
    await page.close();
  }
  await browser.close();
})();
