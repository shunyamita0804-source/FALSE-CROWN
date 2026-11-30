// クラウン・ゲートの実機の指摘（2026-11-29）の画面確認。ノッチのある iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
// 録画 2 本（Playwright の録画、webm）：
//   1. cg_tutorial.webm：説明の全 8 ページ（声に合わせて顔が門へ動く）と、成績に関係しない練習（門を押す → 選び直す → 確定 → 一斉公開）
//   2. cg_consult.webm：通常の歩く速さでの「開始まで 3 分」（一番遠い人の所まで歩いて話す → 「門を選ぶ」→ 赤 → 閉じる → 締切 → 公開）
// 指の操作は CDP のタッチ（押して 0.14 秒で離す）。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-cg-device.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const open = async (video) => {
    const notch = !!process.env.IPHONE;
    const size = notch ? { width: 932, height: 430 } : { width: 844, height: 390 };
    const ctx = await newPhoneContext(browser, out ? { recordVideo: { dir: out, size: { width: size.width * 2, height: size.height * 2 } } } : {});
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const cdp = await ctx.newCDPSession(page);
    const touch = async (loc) => {
      const b = await loc.boundingBox(); if (!b) return false;
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(140);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(300); return true;
    };
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await touch(v); return true; } } return false; };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await page.waitForTimeout(2000);
    for (let i = 0; i < 10 && !(await page.locator('.vt').count()); i++) { await tapIf(/^(次へ|OK|閉じる)$/); await page.waitForTimeout(400); }
    return { ctx, page, touch, tapIf, video: async (name) => { const v = page.video(); await ctx.close(); if (v && out) fs.renameSync(await v.path(), `${out}/${name}`); } };
  };
  let shotN = 0;

  // ================= 1. 説明と練習 =================
  {
    const { page, touch, tapIf, video } = await open();
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/t${String(++shotN).padStart(2, '0')}_${n}.png` }); };
    check('説明（音声付きの作り）が開く', await page.locator('.vt').count() === 1);
    const titles = [];
    const clock0 = await page.evaluate(() => window.__fc.G.state.phaseLeft);
    for (let p = 0; p < 8; p++) {
      const title = await page.locator('.vt-title').innerText();
      titles.push(title);
      const sub = await page.locator('.vt-subtext').innerText();
      // 声の長さ（無い時は字幕の見積もり）だけ待って、図の動きが終わった所を写す
      for (let k = 0; k < 40; k++) { await page.waitForTimeout(500); if (await page.locator('.vt-next.ready').count() || p === 7) break; }
      if (p === 7) await page.waitForTimeout(1500);
      await shot(`page${p + 1}`);
      const bad = await offscreen(page, '.vt-title, .vt-subtext, .vt-foot .btn, .vt-fit, .cgv-head, .cgv-result, .cgv-banner.on, .cgv-face');
      check(`p${p + 1}「${title}」：セーフエリアの中に収まる`, bad.length === 0, bad.slice(0, 3).join(' | '));
      const ov = await page.evaluate(() => {
        // 門の札・結果の行・顔の置き場・字幕・ボタンが重ならない
        const r = (e) => e.getBoundingClientRect();
        const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
        const heads = [...document.querySelectorAll('.cgv-head')].map(r);
        const results = [...document.querySelectorAll('.cgv-result.on')].map(r);
        const faces = [...document.querySelectorAll('.cgv-face')].map(r);
        const sub = r(document.querySelector('.vt-sub')); const foot = r(document.querySelector('.vt-foot')); const fit = r(document.querySelector('.vt-fit'));
        const out = [];
        heads.forEach((h, i) => { results.forEach((x) => { if (hit(h, x)) out.push(`head${i}/result`); }); faces.forEach((f) => { if (hit(h, f)) out.push(`head${i}/face`); }); });
        results.forEach((x) => faces.forEach((f) => { if (hit(x, f)) out.push('result/face'); }));
        if (hit(fit, sub)) out.push('fig/sub');
        if (hit(sub, foot)) out.push('sub/foot');
        return { out, stages: document.querySelectorAll('.cgv-stage').length };
      });
      check(`p${p + 1}：タイトル・図・字幕・ボタンと、門の札・結果・顔が重ならない。前のページの図が残らない`, ov.out.length === 0 && ov.stages <= 1, JSON.stringify(ov));
      if (p === 2) check('p3：赤 4 人は全員 0 点、青 5 人は各 2 点', /4人 \/ 定員3 → 全員0点/.test(await page.locator('.cgv-result.g-red').innerText()) && /5人 \/ 定員5 → 各2点/.test(await page.locator('.cgv-result.g-blue').innerText()));
      if (p === 3) check('p4：白 3 人は各 1 点と、12 人のまとめ', /3人 → 各1点/.test(await page.locator('.cgv-result.g-white').innerText()) && /赤 4 人 → 全員 0 点/.test(await page.locator('.cgv-banner').innerText()), await page.locator('.cgv-banner').innerText());
      if (p === 1) {
        // 聞き直す・音声 OFF・音声 ON（前の声は止めて、最初から）
        check('聞き直す・声を止める／再生・音声 OFF のボタン', await page.getByRole('button', { name: '聞き直す' }).count() === 1 && await page.locator('.vt-voice').count() === 1);
        await touch(page.locator('.vt-voice')); const off = await page.locator('.vt-voice').innerText();
        await touch(page.locator('.vt-voice')); const on = await page.locator('.vt-voice').innerText();
        check('音声 OFF に切り替えられ、戻せる', off === '音声 OFF' && on === '音声 ON', `${off}/${on}`);
      }
      if (p < 7) { await touch(page.getByRole('button', { name: '次へ', exact: true })); await page.waitForTimeout(400); }
      void sub;
    }
    check('8 ページ（題・①〜⑥・相談・練習）', titles.length === 8, titles.join(' / '));
    // 練習：赤 → 青（選び直し）→ 確定 → 一斉公開
    check('練習：「確定」は選び直すまで押せない', await page.locator('.cgv-confirm').isDisabled());
    await touch(page.locator('.cgv-head.g-red')); await page.waitForTimeout(300); await shot('practice_red');
    const p1 = await page.locator('.vt-prompt').innerText();
    await touch(page.locator('.cgv-head.g-blue')); await page.waitForTimeout(300); await shot('practice_change');
    const enabled = await page.locator('.cgv-confirm').isEnabled();
    await touch(page.locator('.cgv-confirm')); await page.waitForTimeout(2600); await shot('practice_reveal');
    const banner = await page.locator('.cgv-banner').innerText();
    check('練習：門を押す → 選び直す → 確定 → 一斉公開（成績に入らないと出る）', /別の門/.test(p1) && enabled && /練習なので成績には入りません/.test(banner), banner);
    check('練習の後「本番へ」', await page.getByRole('button', { name: '本番へ', exact: true }).count() === 1);
    const clock1 = await page.evaluate(() => window.__fc.G.state.phaseLeft);
    check('説明・練習の間、大会の時計は進まない', clock0 === clock1, `${clock0} → ${clock1}`);
    await tapIf(/^本番へ$/); await page.waitForTimeout(800);
    await video('cg_tutorial.webm');
  }

  // ================= 2. 通常の歩く速さでの相談 =================
  {
    const { page, touch, tapIf, video } = await open();
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/c${String(++shotN).padStart(2, '0')}_${n}.png` }); };
    await tapIf(/^説明を飛ばす$/); await page.waitForTimeout(600);
    const st = () => page.evaluate(() => { const s = window.__fcSlot?.state; return s && { ph: s.phase, r: s.round, pick: s.pick?.hero ?? null, left: window.__fcSlot.stageLeft, hall: !!window.__fc.G.hall, hist: s.history.map((h) => ({ p: h.picks.hero, auto: h.auto.includes('hero') })) }; });
    for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|作戦時間を始める|競技を始める|ホールへ.*)$/); await page.waitForTimeout(300); }
    const s0 = await st();
    check('相談の時間（ホール）に入る', s0?.hall && s0.ph === 'talk');
    await shot('consult_start');
    const panel = await page.locator('.hall-panel').innerText();
    check('帯に「門を選ぶ」と「あなたの選択：未選択」', /門を選ぶ/.test(panel) && /あなたの選択：未選択/.test(panel), panel.replace(/\n/g, ' / '));
    check('帯がセーフエリアの中', (await offscreen(page, '.hall-panel, .hall-panel .btn')).length === 0);
    // 1) 歩く速さ：ホールの端から端（左 6,14 → 右 58,14、人の少ない手前の列）を歩かせて測る（測る間だけ NPC を止める）
    // NPC が道をふさぐと途中で止まることがあるので、実際に歩いた距離（斜めは √2）÷ 時間で測る。短すぎたら測り直す
    let walk = null;
    for (let tryN = 0; tryN < 2; tryN++) {
      walk = await page.evaluate(() => new Promise((res) => {
        const { G, sim } = window.__fc; const s = G.state; const h = s.actors.hero;
        const keep = {}; for (const id of window.__fcSlot.players) if (id !== 'hero') { keep[id] = s.actors[id].busyUntil; s.actors[id].busyUntil = 1e15; }
        sim.placeIn(s, 'hero', 'main_arena', { x: 6, y: 14 });
        setTimeout(() => {
          sim.setPathTo(s, h, 58, 14);
          const t0 = performance.now(), l0 = window.__fcSlot.stageLeft;
          let px = h.pos.x, py = h.pos.y, len = 0;
          const iv = setInterval(() => {
            if (h.pos.x !== px || h.pos.y !== py) { len += h.pos.x !== px && h.pos.y !== py ? Math.SQRT2 : 1; px = h.pos.x; py = h.pos.y; }
            if (h.step || h.path.length) return;
            clearInterval(iv);
            for (const id in keep) s.actors[id].busyUntil = keep[id];
            res({ len, secs: (performance.now() - t0) / 1000, clock: (l0 - window.__fcSlot.stageLeft) / 1000, at: [h.pos.x, h.pos.y] });
          }, 20);
        }, 300);
      }));
      if (walk.len >= 12) break;
    }
    await shot('consult_walked');
    check(`ホールを通常の速さで歩く：${walk.len.toFixed(0)} マスを ${walk.secs.toFixed(1)} 秒、平均 ${(walk.len / walk.secs).toFixed(1)} マス/秒（ふだん 4。早歩きの時は最高 10）`, walk.len >= 12 && walk.len / walk.secs <= 4.3 && walk.len / walk.secs >= 3.4, JSON.stringify(walk));
    check('歩いている間も相談の時計は同じだけ減る', Math.abs(walk.clock - walk.secs) < 1.0, `${walk.clock.toFixed(1)} 秒`);
    // 2) 歩いた先から、いちばん近い人の所へ歩いて話す（端から端を歩いた後でも、話して選ぶ時間が残るか）
    const far = await page.evaluate(() => {
      const { G, sim } = window.__fc; const s = G.state; const h = s.actors.hero;
      let best = null, d = -1;
      for (const id of window.__fcSlot.players) { if (id === 'hero') continue; const a = s.actors[id]; const dd = Math.abs(a.pos.x - h.pos.x) + Math.abs(a.pos.y - h.pos.y); if (d < 0 || dd < d) { d = dd; best = id; } }
      const b = s.actors[best].pos;
      sim.setPathTo(s, h, b.x + (h.pos.x <= b.x ? -1 : 1), b.y);
      return { id: best, d };
    });
    for (let i = 0; i < 120; i++) { await page.waitForTimeout(250); if (await page.locator('.talk-menu, .dialog').count()) break; if (!(await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return !!a.step || a.path.length > 0; }))) break; if (i === 6) await shot('consult_walk'); }
    // 話す（行き先を聞く）
    // 向こうから話しかけに来ていれば、その会話を使う
    if (!(await page.locator('.talk-menu').count())) { await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, far.id); await page.waitForTimeout(700); }
    for (let i = 0; i < 4 && await page.locator('.dialog .choices button').count(); i++) { await touch(page.locator('.dialog .choices button').last()); }
    await shot('consult_talk');
    const asked = await page.locator('.talk-menu button', { hasText: '行き先を聞く' }).count();
    if (asked) { await touch(page.locator('.talk-menu button', { hasText: '行き先を聞く' }).first()); await page.waitForTimeout(1200); }
    for (let i = 0; i < 6 && await page.locator('.talk-menu, .dialog').count(); i++) { if (!(await tapIf(/^(会話を終える|言わない|聞き流す|断る|閉じる|OK|わかった)$/))) { const d = page.locator('.dialog .choices button'); if (await d.count()) await touch(d.last()); else break; } }
    // ルール（説明の見直し）を開いている間は相談の時計が止まる
    await touch(page.getByRole('button', { name: '門を選ぶ', exact: true })); await page.waitForTimeout(500);
    await touch(page.getByRole('button', { name: 'ルール', exact: true })); await page.waitForTimeout(900);
    const l0 = (await st()).left; await page.waitForTimeout(1500); const l1 = (await st()).left;
    check('相談中にルール（説明）を開いている間は、相談の時計が止まる', l0 === l1 && await page.locator('.vt').count() === 1, `${l0} → ${l1}`);
    await touch(page.locator('.vt-skipall').last()); await page.waitForTimeout(500);
    check('説明を閉じると相談に戻る', await page.locator('.vt').count() === 0);
    // 門を選ぶ → 赤 → 閉じる
    if (!(await page.locator('.cg-gate.g-red').count())) { await touch(page.getByRole('button', { name: '門を選ぶ', exact: true })); await page.waitForTimeout(500); }
    await touch(page.locator('.cg-gate.g-red').first()); await page.waitForTimeout(200);
    await shot('consult_picked');
    const chip = await page.locator('.cg-mypick').innerText();
    const toast = await page.locator('#toasts').innerText().catch(() => '');
    check('赤を押すと、登録の知らせと「あなたの選択：赤」', (await st()).pick === 'red' && /赤/.test(chip) && /登録しました/.test(toast), `${chip} / ${toast}`);
    await tapIf(/^会場へ戻る$/); await page.waitForTimeout(400);
    check('閉じても選択が残り、帯に出る', (await st()).pick === 'red' && /あなたの選択：赤/.test(await page.locator('.hall-pick').innerText()));
    const used = (180000 - (await st()).left) / 1000;
    console.log('time left after pick', (await st()).left);
    check(`歩く・話す・選ぶまでに使った時間 ${used.toFixed(1)} 秒（開始までの 180 秒以内）`, used < 180);
    // 締切まで縮める（開始まで 3 分は長いので、確認では残り 5 秒にする）
    await page.evaluate(() => { if (window.__fcSlot.stageLeft > 5000) window.__fcSlot.stageLeft = 5000; });
    await page.waitForTimeout(400);
    const tm = await page.locator('.hall-panel .strat-time').innerText();
    check('残り時間は「開始まで ○分○秒」の形', /^開始まで \d+分\d{2}秒$/.test(tm), tm);
    await shot('consult_until_start');
    check('帯に「開始まで」と出る（「相談」と書かない）', /開始まで/.test(await page.locator('.hall-panel').innerText()) && !/相談/.test(await page.locator('.hall-panel').innerText()));
    // 締切まで待つ（話しかけに来たら閉じる）
    for (let i = 0; i < 260 && (await st()).ph === 'talk'; i++) { if (await page.locator('.talk-menu, .dialog').count()) { if (!(await tapIf(/^(会話を終える|言わない|聞き流す|断る|閉じる|OK|わかった)$/))) { const d = page.locator('.dialog .choices button'); if (await d.count()) await touch(d.last()); } } await page.waitForTimeout(250); }
    await page.waitForTimeout(1800); await shot('reveal');
    const s1 = await st();
    check('公開で赤（自分で選んだ）。「あなたの選択」と出る', s1.hist[0]?.p === 'red' && !s1.hist[0].auto && await page.getByText('あなたの選択').count() > 0, JSON.stringify(s1.hist));
    await video('cg_consult.webm');
  }
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
