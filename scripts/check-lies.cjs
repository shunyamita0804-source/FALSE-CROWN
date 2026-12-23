// 嘘だったと分かる表示（docs/npc_lies.md）：お知らせ・手帳の「情報」「人物」の印。iPhone 横画面相当。実機ではない。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-lies.cjs [保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) require('node:fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  page.setDefaultTimeout(8000);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
    for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
    const r = await page.evaluate(() => {
      const { G, learn } = window.__fc, s = G.state; s.phaseLeft = 400000;
      for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.nextThink = 1e15; a.busyUntil = 1e15; a.path = []; a.route = []; a.goal = undefined; }
      const [A, B, C, L] = Object.keys(s.actors).filter((x) => x !== 'hero');
      const nm = (id) => window.__fc.G.state.names?.[id] ?? id;
      const mk = (id, text, about, source, extra = {}) => { s.infos[id] = { id, day: s.day, kind: 'rumor', text, about, source, truth: true, value: 1, tags: ['deal'], ...extra }; };
      mk('tReal', '食堂で、2人が何か約束を交わしていた。', [A, B], A);
      mk('tLie', '食堂で、別の2人が何か約束を交わしていた。', [A, C], L, { truth: false, data: { lie: true, lieOf: 'tReal' } });
      mk('tLie2', '夜に、2人が手を組む相談をしていた。', [B, C], L, { truth: false, data: { lie: true } });
      mk('tDeny', '本人が、その話を「そんな事実はない」と否定した。', [B, C], B, { tags: ['denial'], data: { denies: 'tLie2' } });
      mk('tTrue', '廊下で、2人が話し込んでいた。', [A, B], C);
      const before = (s.notices ?? []).length;
      learn(s, 'hero', 'tLie', L, 0.6); learn(s, 'hero', 'tLie2', L, 0.6); learn(s, 'hero', 'tTrue', C, 0.6);
      const quiet = s.notices.slice(before).filter((n) => /嘘|食い違/.test(n.title)).length;
      learn(s, 'hero', 'tReal', 'self', 1); learn(s, 'hero', 'tDeny', B, 0.6);
      return { quiet, titles: s.notices.slice(before).map((n) => n.title), A, nm: nm(A) };
    });
    check('聞いただけの時は、嘘だと知らせない', r.quiet === 0);
    check('もとの話を見た時に「嘘だった」、否定された時に「食い違い」を知らせる', r.titles.includes('嘘だった') && r.titles.includes('食い違い'), JSON.stringify(r.titles));
    await page.evaluate(() => window.__fc.ui.openMenu('info')); await page.waitForTimeout(700);
    const info = await page.evaluate(() => [...document.querySelectorAll('.book .entry')].map((e) => { const x = e.getBoundingClientRect(), g = [...e.querySelectorAll('.tag')].pop().getBoundingClientRect(); return { t: e.textContent, fit: g.right <= x.right + 1 && g.bottom <= x.bottom + 1 }; }));
    const line = (k) => info.find((x) => x.t.includes(k)) ?? { t: '', fit: false };
    check('手帳の情報：嘘の話に「嘘だった」', /嘘だった$/.test(line('別の2人').t) && line('別の2人').fit, line('別の2人').t);
    check('手帳の情報：否定された話に「食い違い」', /食い違い$/.test(line('手を組む相談').t), line('手を組む相談').t);
    check('手帳の情報：関係の無い話には付かない', !!line('廊下で').t && !/嘘だった|食い違い/.test(line('廊下で').t), line('廊下で').t);
    await shot('lies_info');
    await page.evaluate(() => window.__fc.ui.openMenu('people')); await page.waitForTimeout(700);
    const ppl = await page.evaluate(() => { const e = [...document.querySelectorAll('.rel-line')].find((x) => /嘘だった/.test(x.textContent)); e?.scrollIntoView({ block: 'center' }); return e?.textContent ?? ''; });
    check('手帳の人物にも印が付く', ppl.includes('別の2人'), ppl);
    await shot('lies_people');
    await page.evaluate(() => window.__fc.ui.openNotices()); await page.waitForTimeout(700);
    await shot('lies_notices');
    check('画面のエラーなし', !errs.length, errs.join(' / ').slice(0, 300));
  } catch (e) { check('最後まで動く', false, String(e).slice(0, 400)); await shot('lies_error'); }
  await browser.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
