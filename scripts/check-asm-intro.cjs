// アセンブルパズルの導入（2026-11-29 本人の指示）を画面で通して確かめる。iPhone 横画面相当（IPHONE=1 でノッチあり 932×430）。実機ではない。
// 開発者メニュー「DAY1 アセンブルパズルから」→ ホールのスクリーンに題名と盤面 → 進行役の一言（1 行だけ）
// → スクリーンから広がる演出 → 音声付きの説明 6 ページ（スクリーンも同じ段階に切り替わる）→ 練習を指で解く → 本番へ
// → スクリーンへ縮んで戻る → 「始める」→ 3・2・1 → 盤面が出てから計測。録画 asm_intro.webm（保存先を渡した時）。
// 指の操作は CDP のタッチ（押して 0.14 秒で離す）。npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-asm-intro.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const notch = !!process.env.IPHONE;
  const size = notch ? { width: 932, height: 430 } : { width: 844, height: 390 };
  const ctx = await newPhoneContext(browser, out ? { recordVideo: { dir: out, size: { width: size.width * 2, height: size.height * 2 } } } : {});
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  const cdp = await ctx.newCDPSession(page);
  const tapAt = async (x, y) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(140);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(260);
  };
  const touch = async (loc) => { const b = await loc.boundingBox(); if (!b) return false; await tapAt(b.x + b.width / 2, b.y + b.height / 2); return true; };
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/a${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const screen = () => page.evaluate(() => {
    const el = document.getElementById('world-screen');
    if (!el || !el.classList.contains('on')) return null;
    const inner = el.querySelector('.ws-inner'); const r = inner.getBoundingClientRect();
    return { text: inner.innerText.replace(/\s+/g, ' '), board: !!inner.querySelector('.pb-board'), rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] };
  });
  const banned = /個人戦|チーム|相談|ヒント|ASM|アセンブル・テスト|ピース・アセンブル/;

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 アセンブルパズルから' }).tap();
  // 導入：進行役の台詞が出るまで
  for (let i = 0; i < 40 && !(await page.locator('.dlg-box').count()); i++) await page.waitForTimeout(250);
  await page.waitForTimeout(900);
  const sc0 = await screen();
  const introVoiceUrl = await page.evaluate(() => window.__fc.Sound.lastVoice ?? '');
  await shot('intro_line');
  check('導入中から、ホールのスクリーンに「アセンブルパズル」と盤面の見本', !!sc0 && sc0.text.includes('アセンブルパズル') && sc0.board, JSON.stringify(sc0));
  check('スクリーンの板は画面の中（カメラがスクリーンへ向く）', !!sc0 && sc0.rect[0] >= 0 && sc0.rect[2] <= size.width && sc0.rect[1] >= 0, JSON.stringify(sc0?.rect));
  const lines = [];
  for (let i = 0; i < 20 && !(await page.locator('.vt, .scr-zoom-frame').count()); i++) {
    if (await page.locator('.dlg-box').count()) {
      const tx = (await page.locator('.dlg-box').first().innerText()).replace(/\s+/g, ' ');
      if (!lines.includes(tx)) lines.push(tx);
      const hl = await page.locator('.dlg-box em.hl').allInnerTexts();
      if (hl.length) lines.hl = hl.join('/');
      await touch(page.locator('.dlg-box').first());
    }
    await page.waitForTimeout(300);
  }
    check('進行役の一言は 1 つだけ、「まず初めに、皆様にはアセンブルパズルに…」（本人の収録の文）で、大事な所はオレンジ色', lines.length === 1 && lines[0].includes('まず初めに、皆様にはアセンブルパズルに挑戦していただきます。この成績で、今後の競技で同点になった際の優先順位を決めます。それでは、ルールをご説明します。') && lines.hl, JSON.stringify(lines) + ' 色：' + lines.hl);
  // 題名の演出（2026-11-29 本人の指示：ゆっくり、強調して）：脈打つ → ゆっくり広がる → 1 文字ずつ題名と金の線 → 見せる
  check('導入の声（本人の収録 gm/asm/01_intro）が鳴る', /gm\/asm\/01_intro\.mp3$/.test(introVoiceUrl), introVoiceUrl);
  for (let i = 0; i < 20 && !(await page.locator('.scr-zoom-frame').count()); i++) await page.waitForTimeout(100);
  const z0 = Date.now();
  await page.waitForTimeout(350); await shot('zoom1_charge');
  await page.waitForTimeout(1100); await shot('zoom2_expand');
  for (let i = 0; i < 30 && !(await page.locator('.scr-zoom-frame.shown').count()); i++) await page.waitForTimeout(100);
  await page.waitForTimeout(1500); await shot('zoom3_title');
  const zt = await page.locator('.scr-zoom-frame').innerText().catch(() => '');
  check('題名の演出：「アセンブルパズル」が大きく出て、副題（同点時の優先順位を決める）も出る', zt.replace(/\s+/g, '').includes('アセンブルパズル') && zt.includes('同点時の優先順位を決める'), zt.replace(/\n/g, ' / '));
  for (let i = 0; i < 40 && !(await page.locator('.vt').count()); i++) await page.waitForTimeout(250);
  const zms = Date.now() - z0;
  check(`題名の演出はゆっくり（${(zms / 1000).toFixed(1)} 秒。3.5 秒以上）`, zms >= 3500, String(zms));
  check('スクリーンから広がって、説明（音声付き）が開く', await page.locator('.vt').count() === 1);
  check('見出しに「ASM」などの競技 ID を出さない', await page.locator('.vt-id').count() === 0);

  const clock0 = await page.evaluate(() => window.__fc.G.state.phaseLeft);
  const pages = [];
  for (let p = 0; p < 6; p++) {
    await page.waitForTimeout(500);
    const title = (await page.locator('.vt-title').innerText()).trim();
    const sub = (await page.locator('.vt-subtext').innerText()).trim() + (await page.locator('.vt-subrest').innerText()).trim();
    const fig = (await page.locator('.vt-fit').innerText()).replace(/\s+/g, ' ');
    const sc = await screen();
    pages.push({ title, sub, fig, sc: sc?.text ?? null });
    if (p === 0) {
      check('1 ページ目：見出しは「アセンブルパズル」だけ', (await page.locator('.vt-head').innerText()).replace(/\s+/g, '') === 'アセンブルパズル', await page.locator('.vt-head').innerText());
      check('1 ページ目：最初の説明文「ピースを動かして、枠をすべて埋めましょう。」', fig.startsWith('ピースを動かして、枠をすべて埋めましょう。'), fig.slice(0, 40));
      check('1 ページ目の声：既存の 02（基本のルール）', sub === '形の異なるピースを組み合わせ、指定された枠を隙間なく埋めてください。', sub);
      // 実演：ピースが枠に入っていき、完成する
      let done = false;
      for (let k = 0; k < 30 && !done; k++) { await page.waitForTimeout(300); done = await page.locator('.vt-fit .pb.complete').count() > 0; }
      await shot('p1_rules');
      check('1 ページ目：ピースが枠に入って完成する実演', done);
    }
    if (p === 1) {
      const seen = new Set();
      let pressed = false, complete = false;
      for (let k = 0; k < 40; k++) {
        await page.waitForTimeout(250);
        for (const s of await page.locator('.vt-fit .asmv-stage.asmv-on').evaluateAll((es) => es.map((e) => e.dataset.k))) seen.add(s);
        if (!pressed && await page.locator('.vt-fit .asmv-press').count()) { pressed = true; await shot('p2_rotate_press'); }
        if (await page.locator('.vt-fit .pb.complete').count()) complete = true;
        if (pressed && complete && seen.size === 3) break;
      }
      await shot('p2_controls');
      check('2 ページ目の声：既存の 03（移動・90 度の回転・裏返し不可）', sub.startsWith('ピースは自由に移動させ、90度ずつ回転できます。'), sub);
      check('2 ページ目：「回す」ボタンを押して回す実演', pressed);
      check('2 ページ目：置く → 回す → 完成 の 3 段の図が、動きに合わせて光る', seen.has('place') && seen.has('turn') && seen.has('done') && complete, [...seen].join(','));
      check('2 ページ目：裏返しはできない図', fig.includes('裏返し'));
    }
    if (p === 2) { await shot('p3_time'); const lv = await page.evaluate(() => window.__fc.Sound.lastVoice || ''); check('3 ページ目：3 ラウンドと制限時間（声 asm_time。秒数は図に出す）', /3 ラウンド/.test(title) && /3ラウンド/.test(sub) && /90/.test(fig) && /150/.test(fig) && /3・2・1/.test(fig) && lv.includes('asm_time'), `${lv.split('/').pop()} / ${fig.slice(0, 80)}`); }
    if (p === 3) { await shot('p4_score'); const lv = await page.evaluate(() => window.__fc.Sound.lastVoice || ''); check('4 ページ目：得点（声 asm_score。点数は図に出す）', title === '得点' && sub.includes('速く完成させるほど') && /1,?000/.test(fig) && lv.includes('asm_score'), `${lv.split('/').pop()} / ${fig.slice(0, 80)}`); }
    if (p === 4) {
      const hl = await page.locator('.vt-subtext em.hl').allInnerTexts();
      const col = await page.evaluate(() => { const e = document.querySelector('.vt-subtext em.hl'); return e ? getComputedStyle(e).color : ''; });
      check('字幕の大事な所（3 回の合計・優先順位）がオレンジ色', hl.includes('3回の合計') && col === 'rgb(255, 166, 61)', `${hl.join('/')} ${col}`);
    }
    if (p === 4) { await shot('p5_prio'); check('5 ページ目：毎回の途中順位と、3 回の合計で優先順位（声 asm_priority）', sub.includes('途中順位') && sub.includes('3回の合計') && sub.includes('優先順位') && (await page.evaluate(() => window.__fc.Sound.lastVoice || '')).includes('asm_priority'), sub); }
    const bad = await offscreen(page, '.vt-title, .vt-subtext, .vt-foot .btn, .vt-fit, .vt-prompt');
    check(`${p + 1} ページ目：画面の中に収まる`, bad.length === 0, bad.slice(0, 3).join(' | '));
    if (p === 5) break;
    // 声が終わるのを待ってから次へ（自動で進む段階もある）
    for (let k = 0; k < 40; k++) { await page.waitForTimeout(400); if (await page.locator('.vt-next.ready').count()) break; }
    const before = title;
    if ((await page.locator('.vt-title').innerText()).trim() === before) await touch(page.locator('.vt-next'));
    await page.waitForTimeout(500);
  }
  const allText = pages.map((x) => `${x.title} ${x.sub} ${x.fig}`).join(' ');
  check('説明のどこにも、個人戦・チーム・相談・ヒント・旧名の文言が無い', !banned.test(allText), (allText.match(banned) || [''])[0]);
  const scs = pages.map((x) => x.sc);
  check('ホールのスクリーンも、説明のページに合わせて切り替わる', new Set(scs).size >= 4 && scs[2]?.includes('90 秒') && scs[3]?.includes('1000'), JSON.stringify(scs));
  check('説明の間は、大会の時計が止まっている', (await page.evaluate(() => window.__fc.G.state.phaseLeft)) === clock0);

  // 練習：指でピースを選び、「回す」で向きを変えて置く（解の一例のとおり）
  const last = pages[pages.length - 1];
  check('最後のページ：練習（声：既存の 08）', last.title === '練習' && last.sub === 'それでは、本番の前に練習問題に挑戦していただきましょう。', `${last.title} / ${last.sub}`);
  await shot('p6_practice');
  const SOL = [{ piece: 0, rot: 2, x: 0, y: 0 }, { piece: 1, rot: 3, x: 0, y: 1 }, { piece: 2, rot: 3, x: 2, y: 1 }, { piece: 3, rot: 0, x: 1, y: 2 }];
  for (const pl of SOL) {
    await touch(page.locator(`.vt-fit .pb-slot[data-piece="${pl.piece}"]`));
    for (let r = 0; r < pl.rot; r++) await touch(page.locator('.vt-fit .pb-ctl .btn').first());
    // 選んだピースの最初のマス（文字のあるマス）を、置きたい所へ
    const c0 = await page.locator(`.vt-fit .pb-slot[data-piece="${pl.piece}"] .pb-pc`).first().evaluate((e) => { const s = parseFloat(e.style.width); return [Math.round(parseFloat(e.style.left) / s), Math.round(parseFloat(e.style.top) / s)]; });
    const b = await page.locator('.vt-fit .pb-board').boundingBox();
    const cs = b.width / 4;
    await tapAt(b.x + (pl.x + c0[0] + 0.5) * cs, b.y + (pl.y + c0[1] + 0.5) * cs);
  }
  for (let k = 0; k < 10 && !(await page.locator('.vt-fit .pb.complete').count()); k++) await page.waitForTimeout(200);
  await shot('p6_practice_done');
  check('練習：指で回して置き、枠をすべて埋められる', await page.locator('.vt-fit .pb.complete').count() > 0);
  check('練習の後、「本番へ」が出る（成績には関係しない）', await page.getByRole('button', { name: '本番へ', exact: true }).count() === 1);
  await touch(page.getByRole('button', { name: '本番へ', exact: true }));
  await page.waitForTimeout(400);
  await shot('zoom_out');
  for (let i = 0; i < 30 && !(await page.getByRole('button', { name: '始める', exact: true }).count()); i++) await page.waitForTimeout(250);
  const slot = () => page.evaluate(() => { const sl = window.__fcSlot; return sl ? { id: sl.id, phase: sl.state.phase, round: sl.state.round, left: sl.stageLeft } : null; });
  const s0 = await slot();
  await page.waitForTimeout(1500);
  const s1 = await slot();
  await shot('round1_start');
  const head = (await page.locator('.match-title').first().innerText().catch(() => '')).trim();
  check('試合の見出しは「アセンブルパズル」（ASM を出さない）', head === 'アセンブルパズル', head);
  const brief = (await page.locator('.layer').last().innerText()).replace(/\s+/g, ' ');
  check('開始前の画面に、チーム・相談・ヒントの文言が無い', !banned.test(brief), (brief.match(banned) || [''])[0]);
  check('「始める」を押すまでは計らない', s0 && s1 && s0.left === s1.left && s0.phase === 'brief', `${JSON.stringify(s0)} → ${JSON.stringify(s1)}`);
  await touch(page.getByRole('button', { name: '始める', exact: true }));
  await page.waitForTimeout(300);
  const counting = await page.locator('.asm-count').count();
  await shot('countdown');
  const s2 = await slot();
  check('「始める」→ 3・2・1 のカウントダウン（その間も計らない）', counting > 0 && s2.left === s1.left, `${s2.left}`);
  for (let i = 0; i < 30 && !(await page.locator('.layer .pb-board').count()); i++) await page.waitForTimeout(200);
  await page.waitForTimeout(1200);
  const s3 = await slot();
  await shot('solving');
  check('カウントダウンの後、盤面が出て計測が始まる', s3.phase === 'solve' && await page.locator('.layer .pb-board').count() > 0, JSON.stringify(s3));
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  const v = page.video();
  await ctx.close();
  if (v && out) fs.renameSync(await v.path(), `${out}/asm_intro.webm`);
  await browser.close();
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  process.exit(ok === res.length ? 0 : 1);
})();
