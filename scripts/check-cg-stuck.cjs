// クラウン・ゲートの「開始まで」の間に、主人公が動けなくなる（詰む）かの確かめ（2026-11-29 本人の指摘）。
// 方向キーを不規則に押し続け、話しかけられたら答えるか閉じる。次を「詰み」として数える：
//   1. 操作できる（画面が開いていない）のに、キーを押して 2.5 秒以上 1 マスも動けない
//   2. 画面（会話など）が開いたまま 8 秒以上、押せるボタンが無い
// npm run build の後、sh scripts/with-preview.sh node scripts/check-cg-stuck.cjs [保存先] [ラウンド数]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const out = process.argv[2] || null; const rounds = +(process.argv[3] || 2);
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 932, height: 430 } });
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.click(); return true; } } return false; };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').click(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /DAY1 試作をクラウン・ゲートのルール説明から/ }).click(); await page.waitForTimeout(2000);
  for (let i = 0; i < 10 && !(await page.locator('.vt').count()); i++) { await tapIf(/^(次へ|OK|閉じる)$/); await page.waitForTimeout(400); }
  await tapIf(/^説明を飛ばす$/); await page.waitForTimeout(600);
  const st = () => page.evaluate(() => { const { G, layer } = window.__fc; const s = window.__fcSlot?.state; const h = G.state.actors.hero; return { ph: s?.phase, r: s?.round, hall: !!G.hall, busy: G.heroBusy, active: G.fieldActive, ...layer(), x: h.pos.x, y: h.pos.y, room: h.pos.room, left: window.__fcSlot?.stageLeft }; });
  const near = () => page.evaluate(() => { const { G } = window.__fc; const s = G.state; const h = s.actors.hero.pos; return Object.values(s.actors).filter((a) => a.id !== 'hero' && a.pos.room === h.room && Math.abs(a.pos.x - h.x) + Math.abs(a.pos.y - h.y) <= 2).map((a) => `${a.id}@${a.pos.x},${a.pos.y}${a.step ? '>' + a.step.x + ',' + a.step.y : ''}${a.seat ? ' seat' : ''}`); });
  const keys = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];
  const stuck = []; const tops = {}; let talks = 0, ticks = 0;
  for (let round = 0; round < rounds; round++) {
    for (let i = 0; i < 80; i++) { const s = await st(); if (s.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|ホールへ.*|第 \d ラウンドへ)$/); await page.waitForTimeout(300); }
    let s = await st();
    console.log(`round ${round + 1}: hall=${s.hall} ph=${s.ph} left=${Math.round(s.left / 1000)}s`);
    let standUntil = 0, modalSince = 0, lastKey = null, holdSince = 0, holdPos = '';
    let rng = 7 + round;
    const rnd = () => { rng = (rng * 1103515245 + 12345) & 0x7fffffff; return rng / 0x7fffffff; };
    const t0 = Date.now();
    while (Date.now() - t0 < 200_000) {
      s = await st();
      if (!(s.hall && s.ph === 'talk')) break;
      ticks++;
      const now = Date.now();
      if (s.modal || s.busy) {
        if (lastKey) { await page.keyboard.up(lastKey); lastKey = null; }
        if (!modalSince) { modalSince = now; talks++; tops[s.top] = (tops[s.top] ?? 0) + 1; }
        // 話しかけられたら：答える（最初の選択肢）か、閉じる
        const acted = (await tapIf(/^(承諾する|断る|わかった|聞き流す|言わない|まだ決めていないと言う)$/)) || (rnd() < 0.5 && await tapIf(/^(行き先を聞く)$/)) || (await tapIf(/^(閉じる|会話を終える|やめる|戻る|終える|キャンセル)$/));
        if (!acted && now - modalSince > 8000) {
          const btns = await page.locator('button:visible').allInnerTexts();
          stuck.push({ kind: 'modal', round: round + 1, top: s.top, busy: s.busy, btns: btns.slice(0, 8) });
          console.log('STUCK modal', JSON.stringify(stuck[stuck.length - 1]));
          if (out) await page.screenshot({ path: `${out}/stuck_${stuck.length}.png` });
          await page.keyboard.press('Escape'); modalSince = now;
        }
        await page.waitForTimeout(300);
        continue;
      }
      modalSince = 0;
      // 操作できる：キーを押し続ける（1〜3 秒ごとに向きを変える）
      if (standUntil > now) { await page.waitForTimeout(250); continue; }
      if (!lastKey || now - holdSince > 1000 + rnd() * 2000) {
        if (lastKey) await page.keyboard.up(lastKey);
        if (lastKey && rnd() < 0.35) { lastKey = null; standUntil = now + 2000 + rnd() * 3000; continue; }
        lastKey = keys[Math.floor(rnd() * 4)]; await page.keyboard.down(lastKey); holdSince = now; holdPos = `${s.x},${s.y}`;
        // 向きを変えた直後の 1 回目は比べない
      } else if (`${s.x},${s.y}` !== holdPos) { holdPos = `${s.x},${s.y}`; holdSince = Math.max(holdSince, now - 900); }
      else if (now - holdSince > 2500) {
        // 壁に向かって押しているだけなら詰みではない。4 方向とも 1 マスも動けない時だけ数える
        let moved = false;
        await page.keyboard.up(lastKey);
        for (const k of keys) { await page.keyboard.down(k); await page.waitForTimeout(700); await page.keyboard.up(k); const q = await st(); if (q.modal || q.busy || `${q.x},${q.y}` !== `${s.x},${s.y}`) { moved = true; break; } }
        if (!moved) {
          const q = await st();
          stuck.push({ kind: 'move', round: round + 1, at: `${s.x},${s.y}`, active: q.active, near: await near() });
          console.log('STUCK move', JSON.stringify(stuck[stuck.length - 1]));
          if (out) await page.screenshot({ path: `${out}/stuck_${stuck.length}.png` });
        }
        lastKey = null;
      }
      await page.waitForTimeout(250);
    }
    if (lastKey) { await page.keyboard.up(lastKey); lastKey = null; }
    // 締切まで待つ（準備完了は押さない）
    for (let i = 0; i < 300; i++) { const q = await st(); if (!(q.hall && q.ph === 'talk')) break; await page.waitForTimeout(500); }
  }
  console.log(JSON.stringify(tops)); console.log(`modals=${talks} ticks=${ticks} stuck=${stuck.length} errors=${errs.length}`, errs.slice(0, 3));
  await browser.close();
  process.exit(stuck.length || errs.length ? 1 : 0);
})();
