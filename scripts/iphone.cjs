// iPhone の字（ヒラギノ）の上下の幅を再現する。ヒラギノは行の高さを決めていない文字が 1.5 倍の行になり、手元の字（約 1.2 倍）より縦に長い。
// これが無いと、実機だけで起きる「上の行が枠で切れる」を見逃す（2026-12-22 本人の実機：ホールのスクリーンの「DAY 2 クラウン・マッチ」）
const IOS_FONTS = ['Hiragino Sans', 'Hiragino Mincho ProN'].map((f) => `@font-face{font-family:"${f}";src:local("WenQuanYi Zen Hei"),local("IPAGothic"),local("Noto Sans CJK JP");ascent-override:88%;descent-override:12%;line-gap-override:50%}`).join('');
/** その画面の字を iPhone と同じ行の高さにする（IOS_FONTS=0 で切る）。ctx でも page でもよい */
const iosFonts = (ctx) => (process.env.IOS_FONTS === '0' ? null : ctx.addInitScript((css) => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.dataset.iosFonts = '1'; st.textContent = css; document.head.append(st); }); }, IOS_FONTS));
module.exports.iosFonts = iosFonts;
// 確認用：IPHONE=1 の時、ノッチのある iPhone の横画面（932×430、左右 59・下 21 の余白）を再現する画面を開く。
// IPHONE=852 は小さい方の実機（852×393、余白は同じ）。余白を引くと横734しか無く、932×430 では見つからない横の重なりが出る（12-23 DAY7 の5枚の札）
// STORE=max|pro は App Store のスクリーンショット用（scripts/store-shots.cjs。2868×1320／2622×1206 になる画面、余白は左右 62・下 21）
const STORE = { max: { width: 956, height: 440 }, pro: { width: 874, height: 402 } };
module.exports.STORE = STORE;
module.exports.newPhoneContext = async (browser, opts = {}) => {
  const store = STORE[process.env.STORE];
  if (store) {
    const ctx = await browser.newContext({ hasTouch: true, isMobile: true, ...opts, viewport: store, deviceScaleFactor: 3 });
    // Mac で動かす時は、入っているヒラギノをそのまま使う
    if (process.platform !== 'darwin') await iosFonts(ctx);
    await ctx.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#safe-probe{padding:0 62px 21px 62px !important}'; document.head.append(st); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); }); });
    return ctx;
  }
  const notch = !!process.env.IPHONE;
  const ctx = await browser.newContext({ viewport: notch ? (process.env.IPHONE === '852' ? { width: 852, height: 393 } : { width: 932, height: 430 }) : { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, ...opts });
  await iosFonts(ctx);
  if (notch) await ctx.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '#safe-probe{padding:0 59px 21px 59px !important}'; document.head.append(st); setTimeout(() => window.dispatchEvent(new Event('resize')), 50); }); });
  return ctx;
};
/** 画面の中（セーフエリアの内側）に収まっているか。収まっていない要素の説明を返す */
module.exports.offscreen = (page, sel) => page.evaluate((sel) => {
  const notch = window.innerWidth === 932 || window.innerWidth === 852; const L = notch ? 59 : 0, R = window.innerWidth - (notch ? 59 : 0), B = window.innerHeight - (notch ? 21 : 0);
  const bad = [];
  document.querySelectorAll(sel).forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && (r.left < L - 1 || r.right > R + 1 || r.top < -1 || r.bottom > B + 1)) bad.push(`${e.className} ${Math.round(r.left)},${Math.round(r.top)}-${Math.round(r.right)},${Math.round(r.bottom)}`); });
  return bad;
}, sel);
/**
 * そのボタンが画面の中に全部見えていて、真ん中を指で押せるか。押せない物の説明を返す（1つも無ければそれも不合格）。
 * Playwright の tap() は、隠れたボタンを自動で画面の中へずらしてから押すので、「画面の外で押せない」を見逃す（2026-12-24 パークのオークション）
 */
module.exports.untappable = async (page, sel) => {
  const off = await module.exports.offscreen(page, sel);
  return off.concat(await page.evaluate((sel) => {
    const es = [...document.querySelectorAll(sel)].filter((e) => e.offsetParent);
    if (!es.length) return [`${sel} が無い`];
    return es.filter((e) => { const r = e.getBoundingClientRect(), q = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return !(q && (e === q || e.contains(q))); }).map((e) => `${e.className}「${e.textContent.trim().slice(0, 12)}」に指が届かない`);
  }, sel));
};
/**
 * 開発者メニューから館に入った後に呼ぶ：朝の案内などの物語と館内の案内を「見た」事にする。
 * 日付を直に変える確認で、案内の物語が割り込んで台本が進めなくなるのを防ぐ。
 * 機械が混んでいると館に入るまで時間がかかるので、歩けるようになるのを待つ
 */
const STORY_IDS = () => [require('../src/data/story_events.json')].flat().flatMap((x) => x.events ?? x).map((x) => x.id);
module.exports.seeStories = async (page) => {
  await page.waitForFunction(() => !!window.__fc?.G?.state, null, { timeout: 15000 }).catch(() => {});
  await page.evaluate((ids) => {
    const s = window.__fc?.G?.state; if (!s) return;
    s.flags['tour:living'] = s.flags['tour:prison'] = true;
    for (const id of ids) if (!s.seen.includes(id)) s.seen.push(id);
  }, STORY_IDS());
  await page.waitForFunction(() => window.__fc.G.fieldActive && !window.__fc.G.heroBusy, null, { timeout: 8000 }).catch(() => {});
};
