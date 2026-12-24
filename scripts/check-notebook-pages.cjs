// 手帳の全部のページを、中身の入った状態で撮り、はみ出し・切れ・横スクロール・押す所の小ささを見る（2026-12-23 本人「手帳も全部見やすく」）。実機ではない。
// npm run build の後に：[IPHONE=1|852] sh scripts/with-preview.sh node scripts/check-notebook-pages.cjs [スクリーンショットの保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
// DAY=9 などで後半の日、PAGES=rules,status で見るページを選べる
const ALL = ['status', 'record', 'history', 'rules', 'relations', 'allies', 'faction', 'relmap', 'others', 'people', 'info', 'deals', 'items', 'odd', 'map', 'system'];
const PAGES = process.env.PAGES ? process.env.PAGES.split(',') : ALL;
(async () => {
  const out = process.argv[2] || null;
  if (out) require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  page.setDefaultTimeout(8000);
  const errs = []; page.on('pageerror', (e) => { errs.push(String(e)); console.log('  エラー', String(e).slice(0, 300)); });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  // 前の日は自動対戦で済ませた夜から（DAY=4 など）。成績・記録・関係は本物の中身になる
  const day = Number(process.env.DAY || 4);
  const start = () => page.getByRole('button', { name: day === 11 ? 'DAY11 の朝（決勝の日）' : `DAY${day} の夜（生活棟）`, exact: true }).tap();
  await start();
  // ほかの点検と並べて走らせると、開発者メニューの押しが届かないことがまれにある。大会が作られていなければ 1 回だけ押し直す
  await page.waitForFunction(() => window.__fc.G.state, null, { timeout: 15000 }).catch(() => start());
  await page.waitForFunction((d) => window.__fc.G.state?.day === d && window.__fc.G.fieldVisible, day, { timeout: 45000 }).catch(async (e) => { console.log('  止まった所', await page.evaluate(() => { const g = window.__fc?.G, s = g?.state; return JSON.stringify({ day: s?.day, phase: s?.phase, field: g?.fieldVisible, alive: s?.actors.hero.alive, body: document.body.innerText.slice(0, 200) }); })); if (out) await page.screenshot({ path: `${out}/stuck.png` }); throw e; }); await page.waitForTimeout(1500);
  // 持ち物・約束・情報を足す
  await page.evaluate(() => {
    const { G, core, bonds, learn } = window.__fc; const s = G.state; s.phaseLeft = 400000;
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.nextThink = 1e15; a.busyUntil = 1e15; }
    const npc = Object.keys(s.actors).filter((x) => x !== 'hero' && s.actors[x].alive);
    if (!npc[1]) npc[1] = Object.keys(s.actors).find((x) => x !== 'hero' && x !== npc[0]); // DAY10・11 は残りが 1 人のことがある
    bonds.joinAlliance(s, 'hero', npc[0]);
    if (npc[2]) { const a2 = bonds.joinAlliance(s, npc[1], npc[2]); learn(s, 'hero', a2.infoId, 'self', 1); }
    core.transfer(s, 'host', 'hero', 3, '賢者の金庫'); core.transfer(s, 'hero', npc[1], 1, '情報の代金'); core.transfer(s, npc[0], 'hero', 1, '貸したメダルの返済');
    npc.forEach((id, i) => { s.flags[`heroMet_${id}`] = true; s.friend[id] = [62, 35, -12, 8, 90, 0][i % 6]; });
    s.medals = [...(s.medals || []), { day: 1, holder: 'hero', status: 'used', usedDay: 1, target: npc[0], swapped: npc[1] }];
    s.reversal = { status: 'held', day: 2, wing: 'living' };
    s.life = s.life || {}; s.life.bag = [{ id: 'cake', day: s.day }, { id: 'cake', day: s.day }];
    s.actors.hero.items = { ESC_WIRE: 1, ESC_OLDKEY: 1, ESC_SOAP_MOLD: 1, ESC_COPY_1: 1 };
    const oth = npc[2] || npc[1];
    s.deals.push({ id: 'dx1', kind: 'loan', from: npc[1], to: 'hero', payNow: -2, payOnSuccess: 2, witnesses: [], createdAt: 0, day: s.day - 1, untilDay: s.day, status: 'active' }, { id: 'dx2', kind: 'info_sell', from: oth, to: 'hero', payNow: -1, payOnSuccess: 0, witnesses: [], createdAt: 0, day: 2, untilDay: 2, status: 'broken', endReason: '約束の日までに話してもらえなかった' });
  });
  await page.waitForTimeout(500);
  for (const p of PAGES) {
    await page.evaluate((p) => window.__fc.ui.openMenu(p), p); await page.waitForTimeout(450);
    if (out) await page.screenshot({ path: `${out}/${String(ALL.indexOf(p) + 1).padStart(2, '0')}_${p}.png` });
    const r = await page.evaluate(() => {
      const book = document.querySelector('.book'); const sc = book.querySelector('.scroll'); const bad = [];
      const txt = (e) => (e.innerText || e.className).replace(/\s+/g, ' ').slice(0, 30);
      for (const c of book.querySelectorAll('.nbr-card')) if (c.offsetHeight < 40) { bad.push(`ルールの札がつぶれている ${c.offsetHeight}`); break; }
      if (sc.scrollWidth > sc.clientWidth + 1) bad.push(`横にはみ出し ${sc.scrollWidth}>${sc.clientWidth}`);
      const subs = book.querySelector('.nb-subs'); if (subs && subs.scrollWidth > subs.clientWidth + 1) bad.push(`切り替えの段が収まらない ${subs.scrollWidth}>${subs.clientWidth}`);
      const tabs = book.querySelector('.tabs'); if (tabs.scrollWidth > tabs.clientWidth + 1) bad.push(`欄の段が収まらない ${tabs.scrollWidth}>${tabs.clientWidth}`);
      for (const e of book.querySelectorAll('.tab > span, .nb-sub > span, .btn, .it-name, .it-dname b, .fp-room > b, .fp-room > small, .st-plaque b, .rl-pv, .item-when, .rl-who b')) if (e.offsetWidth && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 6 || (e.matches('.tab > span, .nb-sub > span, .fp-room > b') && e.getClientRects().length && e.offsetHeight > parseFloat(getComputedStyle(e).fontSize) * 2))) bad.push(`文字が切れる：${txt(e)}`);
      // 名前の最後の 1 文字だけが次の行に落ちる／関係図の名前が枠に触れる（目で見て見つけた 2 つ、2026-12-24）
      for (const e of book.querySelectorAll('.it-name')) { const r = document.createRange(); r.selectNodeContents(e); const rows = {}; for (let i = 0; i < e.textContent.length; i++) { const t = e.firstChild; if (!t || t.nodeType !== 3) break; r.setStart(t, i); r.setEnd(t, i + 1); const y = Math.round(r.getBoundingClientRect().top); rows[y] = (rows[y] || 0) + 1; } const n = Object.values(rows); if (n.length > 1 && n[n.length - 1] === 1) bad.push(`名前の最後の1文字だけ折れる：${txt(e)}`); }
      const map = book.querySelector('.rm-wrap')?.getBoundingClientRect(); if (map) for (const e of book.querySelectorAll('.rm-p')) { const b = e.getBoundingClientRect(); if (b.bottom > map.bottom - 1 || b.top < map.top || b.left < map.left || b.right > map.right) bad.push(`関係図の枠に触れる：${txt(e)}`); }
      const small = [...book.querySelectorAll('.tab, .nb-sub, .it-slot')].filter((e) => e.offsetWidth && e.getBoundingClientRect().height < 30).map(txt);
      if (small.length) bad.push(`低くて押しにくい：${small.slice(0, 4).join('、')}`);
      const noIc = [...book.querySelectorAll('.nb-subs .nb-sub:not(.nb-help), .fp-floors .nb-sub')].filter((e) => !e.querySelector('img')).map(txt);
      if (noIc.length) bad.push(`印が無い切り替え：${noIc.slice(0, 4).join('、')}`);
      const broken = [...book.querySelectorAll('img')].filter((i) => i.complete && !i.naturalWidth).length; if (broken) bad.push(`出ない絵 ${broken}`);
      return bad;
    });
    r.push(...await offscreen(page, '.nb-top *, .nb-subs > *'));
    check(p, !r.length, r.slice(0, 6).join(' / '));
    if (out && await page.evaluate(() => { const e = document.querySelector('.book .scroll'); if (e.scrollHeight <= e.clientHeight + 8) return false; e.scrollTop = e.scrollHeight; return true; })) { await page.waitForTimeout(150); await page.screenshot({ path: `${out}/${String(ALL.indexOf(p) + 1).padStart(2, '0')}_${p}_end.png` }); }
    await page.locator('.nb-close').tap(); await page.waitForTimeout(250);
  }
  if (out) await page.screenshot({ path: `${out}/00_field.png` });
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : `FAILED ${res.filter((x) => !x).length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
