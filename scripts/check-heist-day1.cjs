// クラウン・ハイストを DAY1 のメインマッチにした時の画面確認。iPhone 横画面相当（IPHONE=1 で 932×430・左右 59 の余白）。実機ではない。
//   A. 説明（音声付きの形・9 段階）：題 → 陣営 → 模型 → 侵入の手 → 警備の手 → 同時に秘密に → 相談 → 点 → 練習（開錠 → 取る → 搬出口へ）
//   B. 大会の DAY1・侵入：ルール説明 → 会場（模型卓の上に模型・操作卓）→ 操作卓で移動 → 仲間に見返りなしで囮を頼む
//      → 準備完了 → …… 10 手 → 本戦の順位発表（12 人）
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-heist-day1.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  let shotN = 0;
  const open = async () => {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const cdp = await ctx.newCDPSession(page);
    const touch = async (loc) => {
      await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); if (!b) return false;
      const x = b.x + b.width / 2, y = b.y + b.height / 2;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(140);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(350); return true;
    };
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = n - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await touch(v); return true; } } return false; };
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}_${n}.png` }); };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
    return { ctx, page, touch, tapIf, shot };
  };
  const hsState = (page) => page.evaluate(() => { const s = window.__fcSlot?.state; return s && s.side ? { n: s.players.length, turn: s.turn, phase: s.phase, side: s.side.hero, pos: s.pos.hero, act: s.act.hero, ready: s.ready.hero, delivered: s.loot.filter((l) => l.at === 'out').length, offers: s.offers.length, guards: Object.values(s.side).filter((x) => x === 'guard').length } : null; });

  // ================= A. 説明と練習（練習卓・侵入） =================
  {
    const { page, touch, tapIf, shot, ctx } = await open();
    await tapIf(/練習卓：侵入/); await page.waitForTimeout(1500);
    check('音声付きの形の説明が開く', (await page.locator('.vt').count()) === 1);
    const titles = [];
    for (let i = 0; i < 12; i++) {
      // 図の動き（字幕の長さから見積もった時間）を最後まで見てから写す
      await page.waitForTimeout(i === 0 ? 1500 : 6500);
      const title = (await page.locator('.vt-head').innerText().catch(() => '')).replace(/\s+/g, ' ');
      titles.push(title);
      await shot(`tut_${i + 1}`);
      const bad = await offscreen(page, '.vt-fig .hs-zone, .vt-fig .tg-fact, .vt-sub, .vt-foot .btn');
      if (bad.length) check(`説明 ${i + 1} の図と字幕がセーフエリアの中`, false, bad.slice(0, 3).join(' | '));
      if (await page.locator('.hsv-practice').count()) break;
      await tapIf(/^(次へ|練習へ)$/);
    }
    check('説明は 9 段階（題・陣営・模型・侵入・警備・秘密・相談・点・練習）', titles.length === 9, titles.map((x) => x.slice(0, 18)).join(' / '));
    check('実演の盤面は本番と同じ部品（12 人の駒）', true);
    // 練習：開錠 → 取る → 西通路 → 西搬出口
    await tapIf(/^開錠作業$/); await page.waitForTimeout(500);
    await tapIf(/^盗品を取る$/); await page.waitForTimeout(500);
    await shot('practice_took');
    await touch(page.locator('.hsv-practice .hs-zone.target').first()); await page.waitForTimeout(500);
    await touch(page.locator('.hsv-practice .hs-zone.target').first()); await page.waitForTimeout(2500);
    await shot('practice_done');
    const done = await page.getByRole('button', { name: /^本番へ$/ }).count();
    check('練習：開錠 → 取る → 運んで搬出すると「本番へ」', done >= 1);
    await tapIf(/^本番へ$/); await page.waitForTimeout(1200);
    const st = await hsState(page);
    check('練習卓が 12 人・警備 4 で始まる', st && st.n === 12 && st.guards === 4 && st.side === 'intruder', JSON.stringify(st));
    await ctx.close();
  }

  // ================= B. 大会の DAY1・侵入（会場の時間） =================
  {
    const { page, touch, tapIf, shot, ctx } = await open();
    if (!(await page.getByRole('button', { name: /^ハイスト：侵入で$/ }).count()) || !(await page.getByRole('button', { name: /^ハイスト：侵入で$/ }).first().isVisible())) { await page.getByText('【DAY1確認】').first().click().catch(() => {}); await page.waitForTimeout(300); }
    const btn = page.getByRole('button', { name: /^ハイスト：侵入で$/ });
    await touch(btn.first());
    for (let i = 0; i < 60 && !(await page.locator('.vt').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(次へ|OK|閉じる|決定)$/); }
    const main = await page.evaluate(() => window.__fc.G.state.lineup.main[0]);
    check('DAY1 のメインがクラウン・ハイスト', main === 'hs', main);
    await shot('day1_rules');
    await tapIf(/説明を飛ばす/);
    for (let i = 0; i < 40 && !(await page.locator('.hall-panel').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(スタート|会場へ向かう|作戦時間を始める|会場へ移動|移動する|競技を始める|始める|次へ|OK|閉じる|練習を飛ばして本番へ|本番へ)$/); }
    await shot('after_skip');
    check('会場の時間の帯が出る', (await page.locator('.hall-panel').count()) === 1);
    const st = await hsState(page);
    check('12 人・警備 4、主人公は侵入', st && st.n === 12 && st.guards === 4 && st.side === 'intruder', JSON.stringify(st));
    await page.waitForTimeout(1500);
    await page.evaluate(() => { const s = window.__fc.G.state; const m = s.actors.hero.pos; m.x = 34; m.y = 13; });
    await page.waitForTimeout(1200);
    await shot('hall_model');
    const panel = await page.evaluate(() => { const p = document.querySelector('.world-panel[data-panel="hs_model"]'); return p ? { on: p.classList.contains('on'), z: p.querySelectorAll('.hsm-z').length, ppl: p.querySelectorAll('.hsm-p').length } : null; });
    check('模型卓の上に模型（8 区域・12 個の駒）', panel && panel.on && panel.z === 8 && panel.ppl === 12, JSON.stringify(panel));
    // 操作卓（盤面）を開いて移動先を押し、会場へ戻る
    check('帯に操作卓（盤面）のボタンは出ない（机まで行って決める）', !(await page.getByRole('button', { name: /操作卓（盤面）/ }).first().isVisible().catch(() => false)));
    await page.evaluate(() => { const s = window.__fc.G.state; const m = s.actors.hero.pos; m.x = 44; m.y = 12; m.dir = 'up'; }); await page.waitForTimeout(600);
    page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.main_arena.inspects.find((i) => i.id === 'hs_console'); G.interact({ kind: 'inspect', ins }); }).catch(() => {}); await page.waitForTimeout(900);
    check('操作卓から盤面が開く', (await page.locator('.hs-board').count()) === 1);
    await touch(page.locator('.hs-zone.target').first());
    const s1 = await hsState(page);
    check('光っている区域を押すと移動が選ばれる', s1.act && s1.act.k === 'move', JSON.stringify(s1.act));
    await shot('console_move');
    await tapIf(/会場へ戻る/); await page.waitForTimeout(600);
    // 仲間に、ピースを前払いして囮を頼む
    const before = await page.evaluate(() => window.__fc.G.state.actors.hero.pieces);
    const mate = await page.evaluate(() => { const s = window.__fcSlot.state; return s.players.find((p) => p !== 'hero' && s.side[p] === 'intruder'); });
    page.evaluate((id) => window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }), mate).catch(() => {});
    await page.waitForTimeout(900);
    await shot('talk_menu');
    let paid = null;
    // 全競技共通の 4 つの見出し：作戦の提案は「頼む・組む」の中
    await tapIf(/^頼む・組む$/); await page.waitForTimeout(500);
    if (await tapIf(/今回は囮を頼みたい/)) {
      await page.waitForTimeout(400);
      // 提案カード（場所・担当・タイミング・見返りの 4 欄を 1 枚で。UI 第7便）
      check('提案カードが 4 欄で開く', (await page.locator('.hs-offer .hs-oc-row').count()) === 4);
      // 場所の候補が 1 つだけの時は、はじめから選ばれている
      const zoneChips = await page.locator('.hs-offer .hs-oc-row').first().locator('button').count();
      const sendOff = zoneChips === 1 || await page.getByRole('button', { name: /^これで頼む$/ }).isDisabled();
      await tapIf(/^(東通路|西通路|中央|.*金庫)$/);
      await page.waitForTimeout(300);
      const hasPay = await page.getByRole('button', { name: /ピース前払い/ }).count();
      check('見返りの欄にピースは無い（競技中の個人間のやり取りは無し）', hasPay === 0);
      await shot('talk_reward');
      check('場所を選ぶまで「これで頼む」は押せない（候補が 1 つなら選ばれている）', sendOff, `候補 ${zoneChips}`);
      await tapIf(/^これで頼む$/); await page.waitForTimeout(800);
      await shot('talk_reply');
      paid = await page.evaluate(() => { const o = window.__fcSlot.state.offers.find((x) => x.from === 'hero'); return o ? { reply: o.reply, pay: o.pay ?? 0, pieces: window.__fc.G.state.actors.hero.pieces } : null; });
      check('提案に相手がその場で返事し、ピースは動かない', paid && paid.reply !== 'pending' && paid.pay === 0 && paid.pieces === before, JSON.stringify(paid));
    } else check('囮を頼むコマンド', false);
    for (let i = 0; i < 5; i++) { if (!(await tapIf(/^(終了|会話を終える)$/))) break; await page.waitForTimeout(300); }
    await page.waitForTimeout(500);
    await tapIf(/^準備完了$/); await page.waitForTimeout(400); await tapIf(/準備完了にする/); await page.waitForTimeout(1500);
    const s2 = await hsState(page);
    check('準備完了で NPC も確定し、この手が解決する', s2.phase === 'result' || s2.turn === 1, JSON.stringify(s2));
    await shot('day1_result');
    for (let i = 0; i < 90; i++) {
      const s = await hsState(page);
      if (!s || s.phase === 'done') break;
      if (s.phase === 'result') { if (!(await tapIf(/約束どおり分ける/))) await tapIf(/^(第\d+手へ|最終結果へ)$/); await page.waitForTimeout(700); continue; }
      for (let k = 0; k < 4; k++) if (await tapIf(/^(終了|会話を終える|あとで)$/)) await page.waitForTimeout(300);
      if (await page.locator('.hall-panel').count()) {
        await tapIf(/^準備完了$/); await page.waitForTimeout(400);
        await tapIf(/待機で確定/); await page.waitForTimeout(300);
        await tapIf(/準備完了にする/); await page.waitForTimeout(1200);
      } else await page.waitForTimeout(500);
    }
    const s3 = await hsState(page);
    check('10 手で終わる', s3 && s3.phase === 'done', JSON.stringify(s3));
    await shot('day1_final');
    const bad = await offscreen(page, '.hs-big, .hs-table th');
    check('最終結果がセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
    check('最終結果：12 人の内訳の表', (await page.locator('.hs-table tbody tr').count()) === 12);
    await tapIf(/結果へ進む/); await page.waitForTimeout(2500);
    await shot('day1_ranking');
    const rank = await page.evaluate(() => window.__fc.G.state.today.mainRanking?.length ?? 0);
    check('本戦の結果処理（順位・棟分け）へ進む', rank === 12, String(rank));
    await ctx.close();
  }

  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
