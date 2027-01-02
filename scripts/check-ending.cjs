// 結末の画面（ui/ending.ts、2026-12-23）：開発者メニュー【結末】から、題字まで進められるか。文字のはみ出し・空の台詞・置き換え忘れも見る。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-ending.cjs [写真の保存先]（IPHONE=1 で 932×430、CASES=番号,番号 で絞る）
const { chromium, devices } = require('playwright');
// [結末, 相方, 職業, 性別, 途中で脱落]
const CASES = [
  ['ハッピー＋相方', 'ココ・恋人', 'freeter', 'm'], ['ハッピー＋相方', 'ランス・真同盟', 'sales', 'f'], ['ハッピー（相方なし）', null, 'student', 'm'],
  ['ビター（相方が優勝）', 'セリーヌ・真同盟', 'student', 'f'], ['ビター（相方が優勝）', 'ロザリー・恋人', 'freeter', 'm', true], ['ビター（2人とも負け）', 'アレン・恋人', 'sales', 'f'],
  ['ビター（2人とも負け）', 'ダニー・真同盟', 'freeter', 'f', true], ['バッド', null, 'sales', 'm'], ['ハッピー＋相方', 'ヘレナ・真同盟', null, 'f'],
  // 2 周目の 4 人（ハッピーは一枚絵 end_k19〜k22）
  ['ハッピー＋相方', 'ノワール・真同盟', 'freeter', 'm'], ['ハッピー＋相方', 'ニヴェール・真同盟', 'sales', 'f'], ['ハッピー＋相方', 'ユリウス・真同盟', 'student', 'm'], ['ハッピー＋相方', 'セバスチャン・真同盟', 'freeter', 'f'],
  ['ビター（相方が優勝）', 'ユリウス・真同盟', 'sales', 'm'], ['ビター（2人とも負け）', 'ノワール・真同盟', 'student', 'f'],
];
(async () => {
  const out = process.argv[2] || null;
  const dev = process.env.IPHONE ? { ...devices['iPhone 14 Pro landscape'], viewport: { width: 932, height: 430 } } : { ...devices['iPhone 13 landscape'], viewport: { width: 844, height: 390 } };
  const browser = await chromium.launch();
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const pick = process.env.CASES ? process.env.CASES.split(',').map(Number) : CASES.map((_, i) => i);
  const run = async (ci) => {
    const [kind, mate, job, g, outEarly] = CASES[ci];
    const tag = `${ci} ${kind} ${mate ?? ''} ${job} ${g}${outEarly ? ' 脱落' : ''}`;
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: Number(process.env.DPR || 1) });
    const page = await ctx.newPage();
    const voiced = new Set(); page.on('response', (r) => { const m = r.url().match(/audio\/voice\/(\w+\/\w+\/\w+)\.mp3/); if (m && r.ok()) voiced.add(m[1]); });
    const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.evaluate(([j, gg]) => { if (j) localStorage.setItem('fc.devJob', j); localStorage.setItem('fc.devGender', gg); }, [job, g]);
    await page.reload(); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    const err0 = await page.evaluate(([k, m, o]) => {
      const btn = (f) => [...document.querySelectorAll('button')].find(f);
      if (m) for (let i = 0; i < 60 && !btn((b) => b.textContent === `相方：${m}`); i++) btn((b) => b.textContent.startsWith('相方：'))?.click();
      if (m && !btn((b) => b.textContent === `相方：${m}`)) return '相方が選べない';
      if (o) btn((b) => b.textContent === '決勝まで残った')?.click();
      const go = btn((b) => b.textContent === `結末：${k}`); if (!go) return 'ボタンが無い'; go.click(); return '';
    }, [kind, mate, !!outEarly]);
    if (err0) { check(tag, false, err0); return; }
    let n = 0, last = '', title = '', lines = 0; const issues = new Set(); const kinds = new Set();
    for (let i = 0; i < 1500 && !title; i++) {
      await page.waitForTimeout(130);
      const st = await page.evaluate(() => {
        const q = (x) => document.querySelector(x); const vis = (e) => !!e && e.offsetParent !== null;
        const dlg = q('.dlg-screen .dlg-text'); const bubs = document.querySelectorAll('.end-bub');
        const t = q('.end-title-btn') ? q('.end-title-text')?.innerText : '';
        const k = t ? 'title' : bubs.length ? `phone:${bubs.length}` : vis(dlg) ? 'dlg' : q('.end-news') ? 'news' : q('.end-years') ? 'years' : q('.end-img') ? 'pic' : '';
        const text = k === 'dlg' ? `${q('.dlg-screen .dlg-name')?.innerText}「${dlg.innerText}」` : k.startsWith('phone') ? bubs[bubs.length - 1].innerText : k === 'news' ? q('.end-news-text').innerText : '';
        const over = [];
        for (const e of document.querySelectorAll('.end-bub span,.end-news-text,.end-title-text span,.end-phone-head b')) if (e.scrollWidth > e.clientWidth + 2) over.push(e.innerText);
        const lb = bubs[bubs.length - 1], ph = q('.end-chat'); let low = false;
        if (lb && ph) { const r = lb.getBoundingClientRect(); low = lb.classList.contains('in') && r.bottom > innerHeight + 1; }
        return { t, k, text, over, low, img: q('.end-img')?.style.backgroundImage.match(/end_\w+|op_\w+|ending\w+|[\w-]+(?=\.webp)/)?.[0] };
      });
      if (st.t) title = st.t.replace(/\n/g, ' ');
      for (const o of st.over) issues.add(`はみ出し：${o}`);
      if (/[{}]|undefined|npc_/.test(st.text)) issues.add(`置き換え忘れ：${st.text}`);
      const key = `${st.k}|${st.text}|${st.k === 'pic' ? st.img : ''}`;
      if (key !== last && st.k) {
        last = key; if (st.text) lines++; kinds.add(st.k.split(':')[0]);
        if (process.env.LOG) console.log(`   ${st.k} ${st.img ?? ''} ${st.text.replace(/\n/g, '')}`);
        if (out) { await page.waitForTimeout(st.k === 'title' ? 900 : 650); await page.screenshot({ path: `${out}/e${ci}_${String(n++).padStart(2, '0')}_${st.k.split(':')[0]}.jpg`, type: 'jpeg', quality: 80 }); }
        if (st.k.startsWith('phone')) { await page.waitForTimeout(350); if (await page.evaluate(() => { const b = [...document.querySelectorAll('.end-bub')].pop(); return !!b && b.getBoundingClientRect().bottom > innerHeight; })) issues.add(`吹き出しが画面の下に隠れる：${st.text}`); }
      }
      if (!st.t) await page.touchscreen.tap(dev.viewport.width * 0.5, dev.viewport.height * 0.5);
    }
    check(tag, !!title && !issues.size && !errs.length, `${title}｜文 ${lines}・声 ${voiced.size}｜${[...kinds].join('・')} ${[...issues].join(' / ')} ${errs.slice(0, 2).join(' / ')}`);
    if (title) { await page.locator('.end-title-btn').tap(); await page.waitForTimeout(1200); await page.waitForFunction(() => !!window.__fc && !document.querySelector('.end-stage'), null, { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(400); check(`${ci} 題字の後に閉じる`, await page.evaluate(() => !document.querySelector('.end-stage'))); }
    await ctx.close();
  };
  // 本編の流れ：決勝の順位発表／奈落マッチの脱落 → 結末 → アプリを落として「つづきから」で開き直す
  const flow = async (name, patch, want) => {
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 }); const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: '生活棟 廊下' }).tap(); await page.waitForTimeout(2500);
    await page.evaluate((src) => { const g = window.__fc.G; const s = g.state; const n = Object.keys(s.actors).filter((x) => x !== 'hero'); new Function('s', 'n', src)(s, n); g.save(); g.save = () => {}; }, patch);
    const resume = async () => { await page.reload(); await page.waitForTimeout(1500); if (!await page.getByRole('button', { name: 'つづきから' }).count()) await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400); await page.getByRole('button', { name: 'つづきから' }).first().tap(); };
    const toTitle = async (tag) => {
      let seen = 0;
      for (let i = 0; i < 700; i++) {
        await page.waitForTimeout(150);
        const r = await page.evaluate(() => {
          if (document.querySelector('.end-title-btn')) return document.querySelector('.end-title-text').innerText.replace(/\n/g, ' ');
          if (document.querySelector('.end-stage')) return 1;
          const b = [...document.querySelectorAll('.layer:last-of-type button, .overlay button')].filter((x) => x.offsetParent && !x.disabled && /次へ|閉じる|スキップ|答え|OK/.test(x.textContent)).pop(); if (b) b.click(); return 0;
        });
        if (typeof r === 'string') { if (out) { await page.waitForTimeout(600); await page.screenshot({ path: `${out}/flow_${tag}.jpg`, type: 'jpeg' }); } return r; }
        seen += r;
        await page.touchscreen.tap(dev.viewport.width * (seen ? 0.5 : 0.45), dev.viewport.height * 0.5);
      }
      return '題字に着かない：' + await page.evaluate(() => document.body.innerText.slice(0, 200).replace(/\n/g, ' '));
    };
    await resume();
    const a = await toTitle(`${want}_1`);
    const st = await page.evaluate(() => ({ e: window.__fc.G.state?.ending, m: window.__fc.G.meta.endingMarks, w: window.__fc.G.meta.wins }));
    check(`本編の流れ ${name}`, st.e === want && !a.startsWith('題字に'), `${a} ${JSON.stringify(st)}`);
    await resume();
    const b = await toTitle(`${want}_2`);
    const wins = await page.evaluate(() => JSON.stringify(window.__fc.G.meta.wins));
    check(`開き直しても同じ結末 ${name}`, a === b && wins === JSON.stringify(st.w), `${b} ${errs.join(' / ')}`);
    await ctx.close();
  };
  if (!process.env.CASES || process.env.FLOW) await Promise.all([
    flow('決勝で優勝（恋人あり）', "s.day=11;s.phase='reward';s.today.mainRanking=['hero',n[0]];s.today.mainScores={};s.flags.lastNotes='[]';s.lover={id:n[1],day:3,missed:{},solved:[],seen:[]};", 'E_WIN_MATE'),
    flow('DAY5 の奈落マッチで脱落', "s.day=5;s.phase='elimination';for(const x of n.slice(0,4))s.actors[x].alive=false;s.today.prisonRanking=[n[5],n[6],'hero'];s.today.prisonScores={};s.actors.hero.alive=false;s.actors.hero.eliminatedDay=5;", 'E_BAD'),
  ]);
  if (pick[0] >= 0) for (let i = 0; i < pick.length; i += 3) await Promise.all(pick.slice(i, i + 3).map(run));
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
