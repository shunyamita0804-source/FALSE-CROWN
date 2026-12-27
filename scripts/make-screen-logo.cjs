// 館内の大型スクリーン（生活棟リビング・ゲームホール・会議室 A〜C）の「いつもの画面」の絵を作る（2026-12-06 本人：
// 仮の「FALSE CROWN」の文字がチープ。ひび割れの王冠のロゴにして、文字もデザインする）。
// 王冠：resources/screen_logo/crown_hex_source.png（本人の添付。紺の地に金の王冠と六角形）から紺の地を抜いた crown_hex_cut.png
//（赤の強さで不透明度を決め、地の紺 (0,5,18) を差し引いて色を戻した。作り直す時も同じ方法で）。
// 文字：Cinzel（SIL OFL 1.1。resources/screen_logo/OFL_Cinzel.txt）。フォントは絵に焼き込むので、ゲームには同梱しない。
// スクリーンごとに縦横の比が違うので、画面の大きさ（furniture.json の board）ごとに 1 枚ずつ書き出す。
// 使い方：node scripts/make-screen-logo.cjs  → public/assets/ui/screen/idle_<living|hall|meeting>.webp と、タイトルのロゴ public/assets/ui/logo/title_logo.png・紋章 emblem.png・アプリのアイコン（前の絵は resources/screen_logo/old/）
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
  // 文字は左右の端に余白が残る大きさ。王冠を画面の真ん中に置くので、長い方の CROWN で決まる
  const fs1 = Math.round(Math.min(h * 0.27, (w * 0.76 - crown) / 2 / 3.9));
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
/* 王冠は画面の真ん中（2026-12-27。前は文字を含めた全体を中央にしていたので、FALSE が短い分だけ王冠が左へ約 4% ずれていた） */
.row { position: absolute; inset: 0; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: ${Math.round(h * 0.04)}px; }
.crown { width: ${crown}px; height: ${crown}px; flex: none; background: url(data:image/png;base64,${b64('crown_hex_cut.png')}) center / contain no-repeat;
  filter: drop-shadow(0 0 ${Math.round(h * 0.05)}px rgba(255,190,80,0.45)); }
.word { position: relative; font-family: Cinzel; font-weight: 700; font-size: ${fs1}px; letter-spacing: 0.12em; line-height: 1; white-space: nowrap; }
.word.l { justify-self: end; margin-right: -0.12em; } .word.r { justify-self: start; }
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
/* 左の細線は、右と同じ長さ（--rw＝CROWN の幅） */
.word.l .rule { left: auto; right: 0.12em; width: var(--rw); background: linear-gradient(90deg, rgba(214,168,76,0), rgba(214,168,76,0.9) 45%, rgba(255,230,160,1)); }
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

// タイトル画面のロゴ（2026-12-06 本人「揃えてください」：館内のスクリーンと同じ割れた王冠と文字に）。
// 1600×720 の透明地。上に王冠（六角形の枠つき）、下に FALSE CROWN。今までの title_logo.png と同じ大きさなので、画面の並びは変わらない
function titleHtml() {
  const W = 1600, H = 720;
  return `<!doctype html><html><head><style>
@font-face { font-family: Cinzel; src: url(data:font/ttf;base64,${b64('Cinzel-VariableFont_wght.ttf')}) format('truetype'); font-weight: 400 900; }
html, body { margin: 0; background: transparent; }
.t { position: relative; width: ${W}px; height: ${H}px; }
.crown { position: absolute; left: 50%; top: 0; width: 470px; height: 470px; transform: translateX(-50%);
  background: url(data:image/png;base64,${b64('crown_hex_cut.png')}) center / contain no-repeat;
  filter: drop-shadow(0 0 26px rgba(255,190,80,0.35)) drop-shadow(0 6px 10px rgba(0,0,0,0.6)); }
.word { position: absolute; left: 0; right: 0; top: 452px; text-align: center; font-family: Cinzel; font-weight: 700; font-size: 168px; line-height: 1; letter-spacing: 0.08em; white-space: nowrap; padding-left: 0.08em; }
.word .fill { position: relative; display: inline-block;
  background: linear-gradient(180deg, #fff6d2 0%, #f3d27f 28%, #c99436 52%, #8a5a17 60%, #d6a84c 78%, #fbe39a 100%);
  -webkit-background-clip: text; background-clip: text; color: transparent;
  filter: drop-shadow(0 0 3px rgba(0,0,0,0.95)) drop-shadow(0 4px 8px rgba(0,0,0,0.7)) drop-shadow(0 0 40px rgba(255,190,80,0.25)); }
.word .edge { position: absolute; left: 0; right: 0; top: 0; color: transparent; -webkit-text-stroke: 3px rgba(255,228,150,0.5); padding-left: 0.08em; }
.rule { position: absolute; top: 672px; height: 3px; width: 560px; }
.rule.l { right: calc(50% + 34px); background: linear-gradient(90deg, rgba(214,168,76,0), rgba(255,230,160,1)); }
.rule.r { left: calc(50% + 34px); background: linear-gradient(90deg, rgba(255,230,160,1), rgba(214,168,76,0)); }
.gem { position: absolute; left: 50%; top: 673px; width: 22px; height: 22px; transform: translate(-50%, -50%) rotate(45deg);
  background: linear-gradient(135deg, #fff2c0, #c9973a); box-shadow: 0 0 14px rgba(255,200,100,0.8); }
</style></head><body><div class="t" id="s">
  <div class="crown"></div>
  <div class="word"><span class="fill">FALSE CROWN</span><span class="edge">FALSE CROWN</span></div>
  <span class="rule l"></span><span class="gem"></span><span class="rule r"></span>
</div></body></html>`;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  for (const s of SIZES) {
    const page = await browser.newPage({ viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.k });
    await page.setContent(html(s.w, s.h));
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => { const em = parseFloat(getComputedStyle(document.querySelector('.word.r')).fontSize); document.querySelector('.word.l').style.setProperty('--rw', `${document.querySelector('.word.r').offsetWidth - em * 0.12}px`); });
    await page.waitForTimeout(200);
    const png = path.join(require('os').tmpdir(), `idle_${s.name}.png`);
    const webp = path.join(OUT, `idle_${s.name}.webp`);
    await page.locator('#s').screenshot({ path: png });
    // 軽くするため WebP（品質 90）に。Pillow を使う
    require('child_process').execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").save(sys.argv[2], "WEBP", quality=90, method=6)', png, webp]);
    console.log('wrote', webp);
    await page.close();
  }
  // タイトルのロゴ（透明地の PNG。public/assets/ui/logo/title_logo.png を置き換える）
  {
    const page = await browser.newPage({ viewport: { width: 1600, height: 720 }, deviceScaleFactor: 1 });
    await page.setContent(titleHtml());
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(200);
    const out = path.join(ROOT, 'public/assets/ui/logo/title_logo.png');
    await page.locator('#s').screenshot({ path: out, omitBackground: true });
    console.log('wrote', out);
    await page.close();
  }
  // 開会式のスライドの紋章（ui/logo/emblem.png、512×512 の透明地）も同じ王冠に
  {
    const out = path.join(ROOT, 'public/assets/ui/logo/emblem.png');
    require('child_process').execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGBA").resize((512, 512), Image.LANCZOS).save(sys.argv[2], optimize=True)', path.join(SRC, 'crown_hex_cut.png'), out]);
    console.log('wrote', out);
  }
  // アプリのアイコン（PWA の app_icon.png と、Capacitor 用の resources/icon.png）。本人の添付の原本をそのまま 1024 に（紺の地のまま、透明にしない）
  for (const out of [path.join(ROOT, 'public/assets/ui/logo/app_icon.png'), path.join(ROOT, 'resources/icon.png')]) {
    require('child_process').execFileSync('python3', ['-c', 'import sys; from PIL import Image; Image.open(sys.argv[1]).convert("RGB").resize((1024, 1024), Image.LANCZOS).save(sys.argv[2], optimize=True)', path.join(SRC, 'crown_hex_source.png'), out]);
    console.log('wrote', out);
  }
  await browser.close();
})();
