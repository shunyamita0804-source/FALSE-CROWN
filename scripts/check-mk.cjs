// 市場予測（試作）を画面の操作で最後まで遊ぶ確認。npm run build の後に
// sh scripts/with-preview.sh node scripts/check-mk.cjs [写真の保存先]
// 開発者メニュー → DAY1（12 人）で市場予測 → 説明と練習 → 作戦時間 → 6 期（会場で相談・席で注文）→ 結果
// 相談の時間は大会競技場を歩く（会場の時間）。NPC が話しかけに来る・こちらから話しかける・スクリーンを開いて戻る、を確かめる。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/mk_${n}.png` }); };
  // 数えた直後に場面が進んで消えたボタン（全員の準備完了で相談の時間が早く終わる等）は、押せなかったものとして扱う
  const tapBtn = async (name, exact = true) => { const b = page.getByRole('button', { name, exact }).first(); if (!(await b.count())) return false;
    try { await b.tap({ timeout: 8000 }); } catch (e) { if (await b.count()) throw e; return false; }
    await page.waitForTimeout(300); return true; };
  const st = () => page.evaluate(() => {
    const s = window.__fcSlot && window.__fcSlot.state; const G = window.__fc.G;
    const layers = [...document.querySelectorAll('.overlay, .dialog')].length;
    return s && s.prices ? { phase: s.phase, period: s.period, hold: [...s.holdings.hero], coins: s.coins.hero, shown: s.shown.hero.length, offers: s.offers.length, heroOffers: s.offers.filter((o) => o.period === s.period && o.to === 'hero').length, hall: !!G.hall, field: !!G.fieldActive, room: G.state.actors.hero.pos.room, layers } : null;
  });
  // 開いている選択肢と会話を片付ける（申し出には答える：札を見せる・本当を言う・次へ）
  const pump = async () => {
    for (let i = 0; i < 8; i++) {
      const dlg = page.locator('.dialog .choices button:not([disabled])');
      if (await dlg.count()) {
        const pref = dlg.filter({ hasText: /を見せる|本当を言う|次へ|今回だけ/ });
        await ((await pref.count()) ? pref.first() : dlg.first()).tap(); await page.waitForTimeout(350); continue;
      }
      return;
    }
  };
  const closeTalk = async () => {
    for (let i = 0; i < 6; i++) {
      await pump();
      const b = page.getByRole('button', { name: '会話を終える' });
      if (await b.count()) { await b.first().tap(); await page.waitForTimeout(400); continue; }
      if (!(await page.locator('.overlay').count())) return;
      await page.waitForTimeout(300);
    }
  };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1（12 人）で市場予測' }).tap(); await page.waitForTimeout(1200);
  await tapBtn('次へ');
  // 説明 4 画面と練習
  let maxLen = 0;
  for (let i = 0; i < 4; i++) { maxLen = Math.max(maxLen, (await page.locator('.tut-text').innerText()).length); await shot(`tut${i + 1}`); await page.getByRole('button', { name: /次へ|練習へ/ }).tap(); await page.waitForTimeout(300); }
  check('説明は 4 画面、1 画面の文は 80 文字以内', maxLen > 0 && maxLen <= 80, String(maxLen));
  await tapBtn('売る'); await page.waitForTimeout(200);
  const retry = (await page.locator('.fb-note').innerText()).includes('もう一度');
  await tapBtn('買う'); await page.waitForTimeout(1700);
  await tapBtn('売る'); await page.waitForTimeout(1700);
  check('練習：違う答えは「もう一度」、正しく選ぶと本番へ進める', retry && (await page.getByRole('button', { name: '本番へ', exact: true }).count()) === 1);
  await tapBtn('本番へ'); await page.waitForTimeout(800);
  check('説明の後に作戦時間が来る', await tapBtn('作戦時間を始める'));
  await page.waitForTimeout(600);
  await tapBtn('準備完了'); await tapBtn('競技を始める'); await page.waitForTimeout(1500);

  let unreadyOk = null, keptDraft = null, earlyAdv = null, npcWalk = null, feasible = null, reorderOk = null, talkEndLeft = [];
  let lastPhase = null, lastLeft = 0;
  let hallSeen = 0, screenOk = null, backOk = null, approached = false, talked = false, ordered = false, layoutHall = null, layoutOrder = null, lastBox = false, rcv = false, draftKept = null, orderNoHall = null;
  const seenPeriods = new Set();
  for (let guard = 0; guard < 3000; guard++) {
    const s = await st();
    if (!s || s.phase === 'done') break;
    const left = await page.evaluate(() => window.__fcSlot.stageLeft);
    if (lastPhase === 'talk' && s.phase === 'order') talkEndLeft.push(lastLeft);
    lastPhase = s.phase; lastLeft = left;
    if (s.phase === 'talk') {
      if (!s.hall) { await pump(); await page.waitForTimeout(300); continue; }
      if (!seenPeriods.has(s.period)) {
        seenPeriods.add(s.period); hallSeen++;
        await pump(); await closeTalk();
        if (hallSeen === 1) {
          await shot('hall1');
          const vis = await page.locator('.hall-panel').isVisible();
          check('相談の時間：競技の画面が閉じ、会場（大会競技場）を歩ける', vis && s.field && s.room === 'main_arena' && (await page.locator('.mk-row').count()) === 0, `${s.room} field=${s.field}`);
          const bad = await offscreen(page, '.hall-panel, .hall-panel .btn');
          layoutHall = bad.length === 0;
          check('会場の帯（残り時間・スクリーン・準備完了）が画面の中に収まる', layoutHall, bad.join(' | '));
          // 歩けるか：右へ 1 歩
          await closeTalk();
          const p0 = await page.evaluate(() => ({ ...window.__fc.G.state.actors.hero.pos }));
          await page.evaluate(() => { const S = window.__fc; const a = S.G.state.actors.hero; S.sim.setPathTo(S.G.state, a, a.pos.x, a.pos.y + 2) || S.sim.setPathTo(S.G.state, a, a.pos.x, a.pos.y - 2); });
          await page.waitForTimeout(1200);
          const p1 = await page.evaluate(() => ({ ...window.__fc.G.state.actors.hero.pos }));
          check('相談の時間に主人公が会場を歩ける', p0.x !== p1.x || p0.y !== p1.y, `${p0.x},${p0.y}→${p1.x},${p1.y}`);
        }
        if (hallSeen === 1) {
          // NPC も会場を歩く：3 秒で位置が変わった人の数
          // 相談の時間は早歩きなので、着いて止まった人も数えるよう、3 秒の間に一度でも位置が変わった人を数える
          const pos = () => page.evaluate(() => window.__fcSlot.players.filter((p) => p !== 'hero').map((p) => { const a = window.__fc.G.state.actors[p].pos; return `${a.x},${a.y}`; }));
          const p0 = await pos();
          const movedSet = new Set();
          for (let k = 0; k < 10; k++) { await page.waitForTimeout(300); (await pos()).forEach((x, i) => { if (x !== p0[i]) movedSet.add(i); }); }
          const moved = movedSet.size;
          npcWalk = moved >= 3;
          check('NPC も会場を歩いて相手の所へ行く（3 秒で動いた人）', npcWalk, `${moved}/11`);
          // 無理なくできるか：一番遠い NPC の隣まで歩く → 話す（見せ合い）→ スクリーンで下書き → 戻る、の残り時間
          const t0 = await page.evaluate(() => window.__fcSlot.stageLeft);
          const far = await page.evaluate(() => { const S = window.__fc; const G = S.G; const h = G.state.actors.hero.pos; const ps = window.__fcSlot.players.filter((p) => p !== 'hero').map((p) => [p, G.state.actors[p].pos]).sort((a, b) => (Math.abs(b[1].x - h.x) + Math.abs(b[1].y - h.y)) - (Math.abs(a[1].x - h.x) + Math.abs(a[1].y - h.y))); const [id, q] = ps[0]; window.__mkFar = id; const a = G.state.actors.hero; const ok = S.sim.setPathTo(G.state, a, q.x - 1, q.y) || S.sim.setPathTo(G.state, a, q.x + 1, q.y) || S.sim.setPathTo(G.state, a, q.x, q.y + 1); return { id, ok, d: Math.abs(q.x - h.x) + Math.abs(q.y - h.y) }; });
          for (let i = 0; i < 40; i++) { await pump(); if (await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; return !a.path.length && !a.step; })) break; await page.waitForTimeout(250); }
          await closeTalk();
          await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, far.id); await page.waitForTimeout(500); await pump();
          await page.locator('.talk-menu button', { hasText: /予報を見せ合う|2 枚ずつ/ }).first().tap().catch(() => {}); await page.waitForTimeout(400); await pump(); await page.waitForTimeout(300);
          await closeTalk();
          await closeTalk(); await tapBtn('スクリーン（相場・注文）', false); await page.waitForTimeout(400);
          await page.locator('.mk-row[data-good="2"] .mk-plus').tap().catch(() => {}); await page.waitForTimeout(200);
          await tapBtn('会場へ戻る'); await page.waitForTimeout(300);
          const t1 = await page.evaluate(() => window.__fcSlot.stageLeft);
          feasible = t0 - t1 <= 30_000;
          check('60 秒の中で、遠くの人まで歩いて見せ合い、スクリーンで下書きして戻るのに半分以下', feasible, `距離 ${far.d} マス、${((t0 - t1) / 1000).toFixed(1)} 秒（自動の操作。人の操作は迷う分だけ長い）`);
        }
        // スクリーンを開く → 相場の表 → 会場へ戻る
        if (screenOk === null || s.period === 2) {
          await closeTalk(); await tapBtn('スクリーン（相場・注文）', false); await page.waitForTimeout(500);
          const rows = await page.locator('.mk-row').count();
          if (screenOk === null) {
            await shot(`screen${s.period + 1}`);
            screenOk = rows > 0 && (await page.getByRole('button', { name: '会場へ戻る' }).count()) === 1;
            check('スクリーンを開くと、相場の表が出て「会場へ戻る」がある', screenOk, `rows=${rows}`);
            rcv = (await page.locator('.mk-rcv').count()) === 1;
            check('スクリーンに「受け取った情報」の欄がある', rcv);
            // 下書き：1 番目の銘柄を ＋
            await page.locator('.mk-row[data-good="0"] .mk-plus').tap().catch(() => {}); await page.waitForTimeout(150);
          }
          await tapBtn('会場へ戻る'); await page.waitForTimeout(500);
          if (keptDraft === null && s.period === 0) {
            // スクリーンを閉じて開き直しても、下書きが残る
            await closeTalk(); await tapBtn('スクリーン（相場・注文）', false); await page.waitForTimeout(400);
            const q = await page.locator('.mk-row[data-good="0"] .mk-step b').innerText().catch(() => '');
            keptDraft = q.includes('1');
            check('スクリーンを閉じて開き直しても、その期の下書きが残る', keptDraft, q);
            await tapBtn('会場へ戻る'); await page.waitForTimeout(400);
          }
          const b = await st();
          if (backOk === null) { backOk = b.hall && (await page.locator('.mk-row').count()) === 0 && (await page.locator('.hall-panel').isVisible()); check('「会場へ戻る」で会場へ戻る（相談の時間は続く）', backOk); }
        }
        // 自分から近くの NPC に話しかける（会話のコマンドで見せ合う）
        if (!talked) {
          // 遠くの人の確認で見せ合いを申し込んだ相手は避ける（同じ期に 2 度は申し込めない）
          const npc = await page.evaluate(() => { const S = window.__fc; return window.__fcSlot.players.find((p) => p !== 'hero' && p !== window.__mkFar && S.G.state.actors[p].pos.room === 'main_arena'); });
          await page.evaluate((id) => { const S = window.__fc; void S.G.ui.talkTo(id, { match: window.__fcSlot }); }, npc);
          await page.waitForTimeout(600);
          await pump();
          const cmds = await page.locator('.talk-menu button').allInnerTexts();
          await shot('talk_menu');
          check('会場の会話に、見せ合う・聞く・伝える・会議室へ誘う がある', ['予報を見せ合う', '銘柄のことを聞く', '銘柄のことを伝える', '会議室へ誘う'].every((x) => cmds.some((c) => c.includes(x))), cmds.join('/'));
          const before = (await st()).offers;
          await page.locator('.talk-menu button', { hasText: '予報を見せ合う' }).first().tap(); await page.waitForTimeout(400);
          await pump(); await page.waitForTimeout(300);
          const a = await st();
          check('会話で見せ合いを申し込むと、その場で返事が出る', a.offers > before, `${before}→${a.offers}`);
          await shot('talk_reply');
          await closeTalk();
          talked = true;
        }
        continue;
      }
      // NPC が話しかけに来たか（会話が開いていれば答える）
      const talking = await page.locator('.talk-menu').count();
      if (talking) {
        const isOpening = await page.locator('.dialog').count();
        if (isOpening && !approached) { approached = true; await shot('approach'); check('NPC が近づいて話しかけ、申し出の返事を会話で求める', true); }
        await closeTalk(); continue;
      }
      // しばらく会場にいて、話しかけられるのを待つ（期の 1 回目は 6 秒、ほかはすぐ準備完了）
      const waited = await page.evaluate(() => (window.__mkWait = (window.__mkWait || 0) + 1));
      if ((hallSeen === 1 && waited < 20) || (!approached && waited < 40 && s.heroOffers > 0)) { await page.waitForTimeout(300); continue; }
      await page.evaluate(() => { window.__mkWait = 0; });
      if (await tapBtn('準備完了')) {
        await tapBtn('相談を終える'); await page.waitForTimeout(600);
        const a = await st();
        if (unreadyOk === null && a.phase === 'talk' && a.hall) {
          // 準備完了の後も会場に残り、取り消して続けられる
          await shot('ready_wait');
          const wait = await page.locator('.hall-wait').count();
          const un = await tapBtn('準備完了を取り消す');
          const b = await page.evaluate(() => window.__fcSlot.state.ready.hero);
          unreadyOk = wait === 1 && un && b === false;
          check('準備完了の後も締切までは会場に残り、取り消して話せる', unreadyOk, `wait=${wait} un=${un} ready=${b}`);
        }
      }
      continue;
    }
    if (s.phase === 'order') {
      await pump();
      if (await page.getByRole('button', { name: '注文する', exact: true }).count() === 0) { await page.waitForTimeout(300); continue; }
      if (layoutOrder === null) {
        await shot(`order${s.period + 1}`);
        orderNoHall = !s.hall && (await page.locator('.hall-panel').count()) === 0;
        check('注文の時間：会場の時間は終わり、席で操作に集中する（会話できない）', orderNoHall);
        const bad = await offscreen(page, '.mk-row, .mk-send, .mk-step .btn, .match-side .box');
        layoutOrder = bad.length === 0;
        check('注文：表と ＋− の押し場所が画面の中に収まる', layoutOrder, bad.join(' | '));
      }
      if (draftKept === null && s.period === 0) {
        const q = await page.locator('.mk-row[data-good="0"] .mk-step b').innerText().catch(() => '');
        draftKept = q.includes('1');
        check('スクリーンで下書きした数が、注文の時間に引き継がれる', draftKept, q);
      }
      if (s.period >= 1 && !lastBox) { lastBox = (await page.locator('.mk-last').count()) === 1; check('前の期の要因が公開されている', lastBox); await shot('last'); }
      const before = s.hold.reduce((a, b) => a + b, 0);
      if (s.hold[1] > 0) await page.locator('.mk-row[data-good="1"] .mk-minus').tap();
      else { await page.locator('.mk-row[data-good="1"] .mk-plus').tap(); await page.waitForTimeout(80); await page.locator('.mk-row[data-good="1"] .mk-plus').tap(); }
      await page.waitForTimeout(150);
      await tapBtn('注文する'); await page.waitForTimeout(500);
      if (reorderOk === null && (await st()).phase === 'order') {
        await shot('ordered_wait');
        const re = await tapBtn('注文を直す');
        const again = re && (await page.getByRole('button', { name: '注文する', exact: true }).count()) === 1;
        reorderOk = again;
        check('注文の後も、全員がそろう前なら「注文を直す」で出し直せる', reorderOk);
        if (again) { await tapBtn('注文する'); }
      }
      await page.waitForTimeout(400);
      const a = await st();
      if (!ordered) {
        ordered = true;
        // 全員の注文がそろうまで待つ（NPC は人ごとに考えてから確定する）
        let b = a;
        for (let i = 0; i < 80 && b.phase === 'order'; i++) { await page.waitForTimeout(250); b = await st(); }
        check('注文すると、全員がそろった時に持ち数が変わる', b.hold.reduce((x, y) => x + y, 0) !== before, `${JSON.stringify(b.hold)}`);
      }
      continue;
    }
    await pump();
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(800);
  await shot('end');
  const fin = await st();
  earlyAdv = talkEndLeft.filter((x) => x > 1000).length;
  check('全員の準備が整うと、締切を待たずに注文の時間へ進む（期の数）', earlyAdv >= 3, `${earlyAdv}/${talkEndLeft.length}、残り ${talkEndLeft.map((x) => Math.round(x / 1000)).join(',')} 秒`);
  check('毎期の相談の時間に会場へ出る（6 期）', hallSeen === 6, String(hallSeen));
  check('NPC が話しかけに来る', approached);
  check('6 期の後に終わる', fin && fin.phase === 'done', JSON.stringify(fin));
  console.log(res.every(Boolean) ? `全 ${res.length} 件成功` : `${res.filter((x) => !x).length} 件失敗`, 'errors', errs.length, errs.slice(0, 3));
  await browser.close();
  process.exit(res.every(Boolean) && !errs.length ? 0 : 1);
})();
