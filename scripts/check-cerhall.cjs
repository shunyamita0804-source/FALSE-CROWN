// 開会式の広間に、今回の参加者 12 人の後ろ姿が並ぶかの確認（ui/cerhall.ts）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-cerhall.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
const CASTS = {
  first: ['m', ['npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_07_tachibana', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_17_allen', 'npc_24_watt', 'npc_25_rex', 'npc_26_monica'], 844, 390],
  second: ['f', ['npc_02_kanzaki', 'npc_06_kiryu', 'npc_10_kujo', 'npc_15_helena', 'npc_18_lance', 'npc_19_celine', 'npc_20_marlene', 'npc_21_noir', 'npc_22_niveal', 'npc_02_julius', 'npc_23_sebastian'], 932, 430],
};
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const res = [];
  await Promise.all(Object.entries(CASTS).map(async ([name, [gender, cast, width, height]]) => {
    const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}：${n} ${d}`); };
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'], viewport: { width, height }, deviceScaleFactor: 3 });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.addInitScript(([c, g]) => { localStorage.setItem('fc_dev_cast', c); localStorage.setItem('fc.devGender', g); }, [cast.join(), gender]);
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^開会式から/ }).tap(); await page.waitForTimeout(1800);
    const people = () => page.evaluate(() => [...document.querySelectorAll('.cer-hall img')].map((i) => { const r = i.getBoundingClientRect(); return { who: i.src.split('/').slice(-2)[0], ok: i.complete && i.naturalWidth > 0, l: r.left, r: r.right }; }));
    const a = await people();
    check('説明の画面に 12 人、今回の参加者と主人公が 1 人ずつ', a.length === 12 && new Set(a.map((x) => x.who)).size === 12 && cast.every((c) => a.some((x) => x.who === c)) && a.some((x) => x.who.startsWith(`hero_${gender}`)), a.map((x) => x.who).join(' '));
    check('絵が全部読めて、画面の外に出ない', a.length > 0 && a.every((x) => x.ok && x.l > 0 && x.r < width));
    if (out) await page.screenshot({ path: `${out}/${name}_1_ceremony.png` });
    await page.getByRole('button', { name: '開会式を飛ばす' }).tap(); await page.waitForTimeout(3200);
    const b = await people();
    check('支給品の画面でも同じ人が同じ順に並ぶ', b.length > 0 && b.map((x) => x.who).join() === a.map((x) => x.who).join());
    const veil = await page.evaluate(() => { const r = document.querySelector('.rs.ho').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].map(Math.round); });
    check('字の後ろの幕が画面いっぱい（四角い境目が出ない）', veil.every((v) => v <= 0), veil.join());
    if (out) await page.screenshot({ path: `${out}/${name}_2_handout.png` });
    await page.getByRole('button', { name: '次へ' }).first().tap(); await page.waitForTimeout(900);
    if (out) await page.screenshot({ path: `${out}/${name}_3_next.png` });
    check('エラーなし', errs.length === 0, errs.join(' / '));
  }));
  await browser.close();
  if (res.length < 10 || res.includes(false)) process.exitCode = 1;
})();
