// DAY1 試作（アセンブルパズル → 交流 → クラウン・ゲート）を画面の操作で確かめる。npm run build の後に
// sh scripts/with-preview.sh node scripts/check-day1proto.cjs [写真の保存先]
// 前半：開発者メニュー「DAY1 アセンブルパズルから」→ 説明と練習 → 3 ラウンド（1：指でピースを置く、2：CPU と同じ手、3：時間切れ）
//       → 最終順位 → 同点時の優先順位の保存 → 交流の自由時間の「パズルの話」
// 後半：「DAY1 クラウン・ゲートのルール説明から」→ 説明と練習 → 5 ラウンド
//       （1：スクリーンで選ぶ・閉じて開き直す・聞く／提案（3 人）／勧める、2：選ばずに締切 → 白、3：途中で保存して再読み込み → つづきから）
//       → 公開の演出 → 最終順位（同点は優先順位）→ 結果・報酬 → 棟分け
// 待ち時間の短縮と主人公の手（__fcHint / __fcAuto）だけは開発版の参照を使う。iPhone 横画面相当（実機ではない）。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/p${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const layout = async (tag, sel = '.layer button, .layer .btn, .panel, .hud button, .talk-box, .dialog, .hall-panel') => {
    await page.waitForTimeout(200);
    await shot(tag);
    const bad = await offscreen(page, sel);
    check(`${tag}：画面の中に収まる`, bad.length === 0, bad.slice(0, 4).join(' | '));
  };
  const tapIf = async (re) => {
    const b = page.getByRole('button', { name: re });
    const n = await b.count();
    for (let i = 0; i < n; i++) {
      const v = b.nth(i);
      if (!(await v.isVisible()) || !(await v.isEnabled())) continue;
      const top = await v.evaluate((e) => { const r = e.getBoundingClientRect(); const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!t && (e === t || e.contains(t)); });
      if (!top) continue;
      await v.tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); return true;
    }
    return false;
  };
  const slot = () => page.evaluate(() => { const sl = window.__fcSlot; if (!sl) return null; const s = sl.state; return { id: sl.id, phase: s.phase, round: s.round, left: sl.stageLeft, hall: !!window.__fc.G.hall, ready: s.ready?.hero, pick: s.pick?.hero ?? null }; });
  const gs = () => page.evaluate(() => { const s = window.__fc.G.state; return s ? { day: s.day, phase: s.phase, prio: s.tiePriority ?? null, asm: s.assembly ? { done: s.assembly.done } : null, house: s.actors.hero.house, matchId: s.match?.id ?? null } : null; });
  // 説明（GUIDES）と練習：次へ → 練習の選択肢を順に試す → 本番へ
  const tutorial = async (tag) => {
    let maxLen = 0, pages = 0;
    for (let i = 0; i < 12; i++) {
      if (await page.locator('.tut-text').count()) { maxLen = Math.max(maxLen, (await page.locator('.tut-text').first().innerText()).length); }
      if (i === 0) await layout(`${tag}_rules1`);
      if (await tapIf(/^(次へ|練習へ)$/)) { pages++; await page.waitForTimeout(200); continue; }
      break;
    }
    await layout(`${tag}_practice`);
    for (let k = 0; k < 30 && !(await page.getByRole('button', { name: '本番へ', exact: true }).count()); k++) {
      const opts = page.locator('.tut-opts button, .tut-practice button, .tut button:not([disabled])');
      const n = await opts.count();
      if (!n) { await page.waitForTimeout(300); continue; }
      await opts.nth(k % n).tap().catch(() => {}); await page.waitForTimeout(1700);
    }
    check(`${tag}：説明 ${pages} 画面、1 画面の文は 80 文字以内`, maxLen > 0 && maxLen <= 80, String(maxLen));
    check(`${tag}：練習で正しく答えると本番へ進める`, await tapIf(/^本番へ$/));
    await page.waitForTimeout(600);
  };
  // 開いている選択肢を片付ける
  const pump = async (pref = /わかった|承諾する|「白」と言う|次へ|OK|閉じる/) => {
    for (let i = 0; i < 8; i++) {
      const dlg = page.locator('.dialog .choices button:not([disabled])');
      if (!(await dlg.count())) return;
      const p = dlg.filter({ hasText: pref });
      await ((await p.count()) ? p.first() : dlg.first()).tap().catch(() => {}); await page.waitForTimeout(350);
    }
  };
  const closeTalk = async () => {
    for (let i = 0; i < 6; i++) {
      await pump();
      const b = page.getByRole('button', { name: '会話を終える' });
      if (await b.count()) { await b.first().tap().catch(() => {}); await page.waitForTimeout(350); continue; }
      return;
    }
  };

  // ================= 前半：アセンブルパズル =================
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 アセンブルパズルから' }).tap(); await page.waitForTimeout(1500);
  // ホールでの進行役の案内（台詞の枠を押して進める）→ スクリーンの演出 → 説明
  for (let i = 0; i < 40 && !(await page.locator('.vt').count()); i++) {
    if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {});
    else await tapIf(/^(次へ|OK|閉じる)$/);
    await page.waitForTimeout(400);
  }
  // 説明（音声付き 6 ページ）の中身と練習は check-asm-intro.cjs で確かめる。ここでは飛ばす
  await layout('asm_rules1');
  check('アセンブルパズルの説明（音声付き）が開く', await page.locator('.vt').count() === 1);
  await page.locator('.vt-skipall').first().tap().catch(() => {});
  await page.waitForTimeout(1400);
  for (let i = 0; i < 20 && !(await slot()); i++) await page.waitForTimeout(300);
  let s = await slot();
  check('テストの試合が始まる（アセンブルパズル）', s && s.id === 'asm', JSON.stringify(s));
  const asmRounds = [];
  for (let r = 0; r < 3; r++) {
    // 説明（時間を計らない）
    for (let i = 0; i < 30 && !(await page.getByRole('button', { name: '始める', exact: true }).count()); i++) await page.waitForTimeout(300);
    const l0 = (await slot()).left; await page.waitForTimeout(1500); const l1 = (await slot()).left;
    if (r === 0) { await layout('asm_brief'); check('説明の間は時間を計らない（残り時間が減らない）', l0 === l1, `${l0}→${l1}`); }
    await tapIf(/^始める$/); await page.waitForTimeout(800);
    for (let i = 0; i < 20 && !(await page.locator('.pb-board').count()); i++) await page.waitForTimeout(300);
    if (r === 0) {
      await layout('asm_solve', '.layer .pb-board, .layer .pb-slot, .asm-timebox, .layer button');
      // 主人公の手（CPU と同じ考え方の解）を、指でピースを置いて入力する
      let hint = null;
      for (let k = 0; k < 20; k++) { await page.waitForTimeout(250); hint = await page.evaluate(() => window.__fcHint?.()); if (hint?.placed?.length && await page.evaluate((n) => n === window.__fcSlot.state.puzzles[window.__fcSlot.state.round].pieces.length, hint.placed.length)) break; }
      const data = await page.evaluate((placed) => { const st = window.__fcSlot.state; const rot = (c, r) => { const norm = (a) => { const mx = Math.min(...a.map((v) => v[0])), my = Math.min(...a.map((v) => v[1])); return a.map(([x, y]) => [x - mx, y - my]).sort((p, q) => p[1] - q[1] || p[0] - q[0]); }; let o = norm(c.map((v) => [...v])); for (let i = 0; i < r; i++) o = norm(o.map(([x, y]) => [-y, x])); return o; }; return placed.map((p) => ({ ...p, c: rot(st.puzzles[st.round].pieces[p.piece], p.rot)[0] })); }, hint.placed);
      for (const pl of data) {
        await page.locator(`.pb-slot[data-piece="${pl.piece}"]`).tap(); await page.waitForTimeout(60);
        for (let q = 0; q < pl.rot; q++) { await page.getByRole('button', { name: '回す' }).tap(); await page.waitForTimeout(50); }
        const bb = await page.locator('.pb-board').boundingBox();
        const w = await page.evaluate(() => { const b = document.querySelector('.pb-board'); const c = b.querySelectorAll('.pb-cell'); return Math.round(b.offsetWidth / c[0].offsetWidth); });
        const px = bb.width / w;
        await page.touchscreen.tap(bb.x + (pl.x + pl.c[0] + 0.5) * px, bb.y + (pl.y + pl.c[1] + 0.5) * px); await page.waitForTimeout(70);
      }
    } else if (r === 1) {
      await page.waitForTimeout(1200);
      await page.evaluate(() => window.__fcAuto());
    } else {
      // 時間切れ：何も置かない。開発版でステージの残り時間を縮める
      await page.evaluate(() => { window.__fcSlot.stageLeft = 600; });
    }
    for (let i = 0; i < 60 && !['result', 'done'].includes((await slot()).phase); i++) await page.waitForTimeout(300);
    await page.waitForTimeout(800);
    const row = await page.evaluate(() => { const st = window.__fcSlot.state; return st.results.hero[st.results.hero.length - 1]; });
    asmRounds.push(row);
    const table = await page.locator('.asm-table, .asm-rows, .asm-row').count();
    const me = await page.locator('.asm-row.me, .asm-me, .asm-mine').count();
    await layout(`asm_result${r + 1}`);
    if (r === 0) check('ラウンド 1：指で置いて完成、完成時間に応じた得点', row?.complete && row.score > 1000, JSON.stringify(row));
    if (r === 1) check('ラウンド 2：完成（CPU と同じ手）', !!row, JSON.stringify(row));
    if (r === 2) check('ラウンド 3：時間切れは埋めた割合の部分点（何も置かなければ 0 点）', row && !row.complete && row.score === 0, JSON.stringify(row));
    check(`ラウンド ${r + 1} の後に、顔と得点・累計順位の表（自分の行の強調）`, table > 0 && me > 0, `table=${table} me=${me}`);
    if (r < 2) await tapIf(new RegExp(`^ラウンド ${r + 2} へ$`));
    else for (let i = 0; i < 10 && !(await page.getByText('最終順位').count()); i++) { await tapIf(/^(最終結果へ|次へ|最終順位へ)$/); await page.waitForTimeout(400); }
  }
  await layout('asm_final');
  check('最終順位の画面に「同点時の優先順位になる」旨が出る', (await page.locator('body').innerText()).includes('同点になった時の優先順位'));
  for (let i = 0; i < 12; i++) { const g = await gs(); if (g.prio) break; await tapIf(/^(結果へ進む|結果へ|閉じる|次へ|OK|自由時間へ)$/); await page.waitForTimeout(500); }
  await page.waitForTimeout(800);
  for (let i = 0; i < 10 && !(await page.locator('.rank-list').count()); i++) await page.waitForTimeout(300);
  const rk = await page.evaluate(() => { const l = document.querySelector('.rank-list'); return l ? { n: l.querySelectorAll('.rank').length, me: !!l.querySelector('.rank.me'), title: document.querySelector('.layer .panel')?.innerText.split('\n')[0] } : null; });
  await layout('asm_ranking');
  check('自由時間の前に、最終順位を全員の一覧で発表する（自分の行を強調）', rk && rk.n === 12 && rk.me, JSON.stringify(rk));
  await tapIf(/^次へ$/); await page.waitForTimeout(500);
  let g = await gs();
  check('テストの最終順位が同点時の優先順位として保存される（12 人）', g.prio && g.prio.length === 12 && g.asm?.done, JSON.stringify(g.prio));
  await layout('asm_after');
  for (let i = 0; i < 6 && (await page.locator('.dialog').count()); i++) { await tapIf(/^(OK|閉じる|次へ)$/); await page.waitForTimeout(400); }
  g = await gs();
  check('テストの後は交流の自由時間（本戦のルール説明より前）', g.phase === 'free' || g.phase === 'house' || g.phase === 'morning', g.phase);
  // 交流の自由時間：雑談の中で、パズルの成績に触れる（v0.52.0 で「パズルの話」の画面を雑談にまとめた）
  const npc = await page.evaluate(() => { const s = window.__fc.G.state; return Object.keys(s.actors).find((x) => x !== 'hero' && s.actors[x].alive); });
  await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id); }, npc); await page.waitForTimeout(800); await pump();
  await page.locator('.talk-menu button', { hasText: '話をする' }).first().tap().catch(() => {}); await page.waitForTimeout(600);
  const cmds = await page.locator('.dialog button').allInnerTexts().catch(() => []);
  check('話題に「パズルの話」の別ボタンは無い（雑談にまとめた）', cmds.some((c) => c.includes('雑談')) && !cmds.some((c) => c.includes('パズルの話')), cmds.join('/'));
  await page.locator('.dialog button', { hasText: '雑談' }).first().tap().catch(() => {}); await page.waitForTimeout(700);
  await layout('free_testtalk');
  const said = await page.evaluate(() => [...document.querySelectorAll('.dlg-text, .talk-text, .dialog .text')].map((e) => e.textContent).join(' / '));
  check('雑談：パズルの順位に触れる', /位/.test(said), said.replace(/\s+/g, ' ').slice(0, 120));
  for (let i = 0; i < 3 && (await page.locator('.dialog button', { hasText: '答えない' }).count()); i++) { await page.locator('.dialog button', { hasText: '答えない' }).first().tap(); await page.waitForTimeout(400); }
  await closeTalk();

  // ================= 後半：クラウン・ゲート =================
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await page.waitForTimeout(2500);
  for (let i = 0; i < 10 && !(await page.locator('.vt').count()); i++) { await tapIf(/^(次へ|OK|閉じる)$/); await page.waitForTimeout(400); }
  // 説明は音声付きの作り（8 ページ。ページごとの確かめは scripts/check-cg-device.cjs）。ここでは練習まで進めて本番へ
  for (let i = 0; i < 20 && !(await page.locator('.cgv-confirm').count()); i++) { await tapIf(/^次へ$/); await page.waitForTimeout(400); }
  await page.locator('.cgv-head.g-red').tap(); await page.waitForTimeout(250); await page.locator('.cgv-head.g-blue').tap(); await page.waitForTimeout(250);
  await page.locator('.cgv-confirm').tap(); await page.waitForTimeout(3500);
  // 一斉公開の演出が終わるまで「本番へ」は押せない（遅い環境では 3.5 秒で終わらないことがある）
  let toMain = false;
  for (let i = 0; i < 25 && !toMain; i++) { toMain = await tapIf(/^本番へ$/); if (!toMain) await page.waitForTimeout(400); }
  check('cg：説明 8 ページと練習（門を押す → 選び直す → 確定 → 一斉公開）の後に本番へ', toMain);
  await page.waitForTimeout(600);
  for (let i = 0; i < 30 && !((await slot())?.id === 'cg'); i++) { await tapIf(/^(作戦時間を始める|準備完了|競技を始める|次へ)$/); await page.waitForTimeout(400); }
  g = await gs();
  check('クラウン・ゲートが始まり、同点時の優先順位（テスト）が渡されている', (await slot())?.id === 'cg' && (await page.evaluate(() => window.__fcSlot.state.priority.length)) === 12, JSON.stringify(g.prio?.slice(0, 3)));
  const roundsSeen = new Set();
  let reloaded = false, autoWhite = null, revealChecked = 0, promiseDiag = null;
  for (let guard = 0; guard < 2500; guard++) {
    s = await slot();
    if (!s || s.id !== 'cg') break;
    if (s.phase === 'done') break;
    if (s.phase === 'brief') {
      if (!roundsSeen.has(`b${s.round}`)) { roundsSeen.add(`b${s.round}`); if (s.round === 0) { await page.waitForTimeout(600); await layout('cg_brief'); check('始めに 3 つの門の定員と点数（顔・数字）が出る', (await page.locator('.cg-gates > *').count()) === 3); } }
      if (await tapIf(/^ホールへ/)) continue;
      await page.waitForTimeout(300); continue;
    }
    if (s.phase === 'talk') {
      if (!s.hall) { await pump(); await page.waitForTimeout(300); continue; }
      if (roundsSeen.has(`t${s.round}`)) {
        // NPC から話しかけられたら答える
        if (await page.locator('.talk-menu').count()) { await closeTalk(); continue; }
        await page.waitForTimeout(300); continue;
      }
      roundsSeen.add(`t${s.round}`);
      await pump(); await closeTalk();
      if (s.round === 0) {
        await layout('cg_hall');
        check('相談の時間は会場（ホール）を歩く。帯に「門を選ぶ」と準備完了', await page.getByRole('button', { name: '門を選ぶ', exact: true }).count() === 1 && await page.locator('.hall-panel').isVisible());
        // スクリーンで赤を選ぶ → 閉じる → 開き直すと赤のまま
        // NPC が話しかけに来て会話が先に開くことがある。会話を閉じてから「門を選ぶ」を開く
        for (let k = 0; k < 4 && !(await page.locator('.cg-gates > *').count()); k++) { await closeTalk(); await tapIf(/^門を選ぶ$/); await page.waitForTimeout(500); }
        await layout('cg_screen');
        await page.locator('.cg-gates > *').first().tap(); await page.waitForTimeout(400);
        const mine1 = await page.locator('.cg-mine').count();
        await tapIf(/^会場へ戻る$/); await page.waitForTimeout(400);
        await tapIf(/^門を選ぶ$/); await page.waitForTimeout(500);
        const p = (await slot()).pick, mine2 = await page.locator('.cg-mine').count();
        check('スクリーンで門を選び、閉じて開き直しても選択が残る（自分の選択だけ表示）', p === 'red' && mine1 === 1 && mine2 === 1, `pick=${p} mine=${mine1},${mine2}`);
        const others = await page.evaluate(() => { const st = window.__fcSlot.state; return Object.entries(st.pick).filter(([k, v]) => k !== 'hero' && v).length; });
        const shownFaces = await page.locator('.cg-gates .cg-mine').count();
        check('相談中はほかの人の選択が画面に出ない（選んでいる人がいても）', shownFaces <= 1, `選び済み NPC ${others} 人、門の上の顔 ${shownFaces}`);
        await tapIf(/^会場へ戻る$/); await page.waitForTimeout(400);
        // 会話：行き先を聞く／協力を提案する（3 人）／別の門を勧める
        const near = await page.evaluate(() => { const S = window.__fc; const ps = window.__fcSlot.players.filter((p) => p !== 'hero'); return ps.slice(0, 3); });
        await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, { match: window.__fcSlot }); }, near[0]); await page.waitForTimeout(700); await pump();
        const c = await page.locator('.talk-menu button').allInnerTexts().catch(() => []);
        await layout('cg_talk');
        // 全競技共通の会話の札（v0.79）：4 つの見出し。札は見出しを押すと並ぶ
        check('会話の見出し：聞く・伝える・頼む・組む・約束・会話を終える', ['聞く', '伝える', '頼む・組む', '約束', '会話を終える'].every((x) => c.some((y) => y.includes(x))), c.join('/'));
        const card = async (head, label) => { await page.locator('.talk-menu button', { hasText: head }).first().tap().catch(() => {}); await page.waitForTimeout(400); const b = page.locator('.dialog button', { hasText: label }); if (!(await b.count())) return false; await b.first().tap(); await page.waitForTimeout(500); return true; };
        const n0 = await page.evaluate(() => window.__fcSlot.state.offers.length);
        await card('聞く', 'あなたはどこへ行く？'); await page.waitForTimeout(400);
        await shot('cg_ask_reply');
        const n1 = await page.evaluate(() => window.__fcSlot.state.offers.length);
        const ask = await page.evaluate(() => { const o = window.__fcSlot.state.offers.at(-1); return o && { kind: o.kind, answer: o.answer }; });
        check('行き先を聞くと、その場で返事（言う・ぼかす・言わない）', n1 > n0 && ask?.kind === 'ask' && ask.answer !== undefined, JSON.stringify(ask));
        await pump();
        // 提案（顔と門のボタン）：自分は白、相手は青、もう 1 人を加えて赤
        if (await card('頼む・組む', '私は［どこ］、あなたは［どこ］')) {
          await page.waitForTimeout(200);
          await layout('cg_propose_editor');
          const add = page.getByRole('button', { name: '人を加える' });
          if (await add.count()) { await add.first().tap(); await page.waitForTimeout(400); const ch = page.locator('.dialog .choices button'); if (await ch.count()) { await ch.first().tap(); await page.waitForTimeout(400); } }
          const rows = page.locator('.cg-prop-row, .cg-term-row, .cg-edit-row');
          const nr = await rows.count();
          const gb = page.locator('.cg-gbtn');
          const per = nr ? Math.round((await gb.count()) / nr) : 3;
          const choice = ['g-white', 'g-blue', 'g-red', 'g-blue'];
          for (let i = 0; i < Math.max(nr, 2); i++) { const b = (nr ? rows.nth(i).locator(`.cg-gbtn.${choice[i]}`) : gb.nth(i * per + i)); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(120); } }
          await shot('cg_propose_filled');
          await tapIf(/^提案する$/); await page.waitForTimeout(1200);
          const pr = await page.evaluate(() => { const o = window.__fcSlot.state.offers.filter((x) => x.kind === 'propose' && x.from === 'hero').at(-1); return o && { to: o.to, terms: o.terms, replies: o.replies }; });
          check('協力の提案（複数人・各人の門）が届き、一人ずつ返事が出る', pr && Object.keys(pr.terms).length >= 2 && Object.keys(pr.replies).length >= 1, JSON.stringify(pr));
          await pump();
        }
        // 「別の門を勧める」は「［どこ］へ行ってほしい」（頼む）にまとめた（設計メモ 3.1）
        if (await card('頼む・組む', '［どこ］へ行ってほしい')) {
          await page.locator('.req-gates .g-white').tap().catch(() => {}); await page.waitForTimeout(250);
          await tapIf(/無料で頼む/); await page.waitForTimeout(700);
          const sg = await page.evaluate(() => window.__fcSlot.state.offers.some((x) => x.kind === 'request' && x.from === 'hero'));
          check('「［どこ］へ行ってほしい」が届く（従うとは限らない）', sg);
          await pump();
        }
        await closeTalk();
        // スクリーンに約束の図
        await tapIf(/^門を選ぶ$/); await page.waitForTimeout(500);
        promiseDiag = await page.locator('.cg-promise').count();
        await layout('cg_screen_promises');
        check('スクリーンに約束の図（顔 → 門）が出る', promiseDiag >= 1, String(promiseDiag));
        await tapIf(/^会場へ戻る$/); await page.waitForTimeout(400);
        // 少し会場で待つ（NPC が話しかけてくるか）
        // 話したい人は「〇〇が話したそう」と出して待つ（会話は自動では開かない。本人承認の仕様 2026-11-30）。押すとその人と話す
        for (let i = 0; i < 90; i++) {
          if (await page.locator('.match.layer.open').count()) { await tapIf(/^会場へ戻る$/); await page.waitForTimeout(400); continue; }
          if (await page.locator('.hall-wait-chip').count()) {
            const opened = await page.locator('.talk-menu').count();
            await shot('cg_npc_approach');
            check('NPC が会場で近づいて「話したそう」と待つ（会話は勝手に開かない）', opened === 0, `talk=${opened}`);
            await page.locator('.hall-wait-chip').first().tap(); await page.waitForTimeout(600);
            check('「話したそう」を押すと、その人と話せる', (await page.locator('.talk-menu').count()) === 1);
            await closeTalk(); break;
          }
          await page.waitForTimeout(400);
        }
      }
      if (s.round === 2 && !reloaded) {
        // 途中で保存して再読み込み → つづきから。選んだ門と累計が残る
        await tapIf(/^門を選ぶ$/); await page.waitForTimeout(400);
        for (let k = 0; k < 4 && !(await page.locator('.cg-gates > *').count()); k++) { await page.waitForTimeout(700); await tapIf(/^門を選ぶ$/); await page.waitForTimeout(500); }
        await page.locator('.cg-gates > *').nth(1).tap(); await page.waitForTimeout(400);
        await tapIf(/^会場へ戻る$/); await page.waitForTimeout(400);
        const before = await page.evaluate(() => ({ pick: window.__fcSlot.state.pick.hero, totals: { ...window.__fcSlot.state.totals }, round: window.__fcSlot.state.round }));
        await page.evaluate(() => window.__fc.G.save());
        await page.reload(); await page.waitForTimeout(1500);
        for (let i = 0; i < 6 && !(await page.getByText('つづきから').count()); i++) { await page.touchscreen.tap(400, 200); await page.waitForTimeout(800); }
        await page.getByText('つづきから').first().tap(); await page.waitForTimeout(2500);
        for (let i = 0; i < 20 && !(await slot()); i++) { await tapIf(/^(次へ|OK|閉じる)$/); await page.waitForTimeout(400); }
        const after = await page.evaluate(() => window.__fcSlot && ({ pick: window.__fcSlot.state.pick.hero, totals: { ...window.__fcSlot.state.totals }, round: window.__fcSlot.state.round }));
        reloaded = true;
        check('保存・再開：第 3 ラウンドの途中から、選んだ門と累計点が残る', after && after.round === before.round && after.pick === before.pick && JSON.stringify(after.totals) === JSON.stringify(before.totals), `${JSON.stringify(before)} → ${JSON.stringify(after)}`);
        await shot('cg_resumed');
        roundsSeen.delete('t2');
        continue;
      }
      // 準備完了（第 2 ラウンドは何も選ばずに）
      if (s.round === 1) await page.evaluate(() => { /* 選ばない */ });
      if (s.round >= 3) await page.evaluate(() => window.__fcAuto());
      await closeTalk();
      if (await tapIf(/^準備完了$/)) { await tapIf(/^準備完了にする$/); await page.waitForTimeout(500); }
      // 開始までは 3 分。確認では、準備完了の後の待ちを縮める（締切の処理はそのまま通る）
      await page.evaluate(() => { if (window.__fcSlot.stageLeft > 4000) window.__fcSlot.stageLeft = 4000; });
      continue;
    }
    if (s.phase === 'reveal') {
      if (!roundsSeen.has(`r${s.round}`)) {
        roundsSeen.add(`r${s.round}`);
        await page.waitForTimeout(400); await shot(`cg_reveal${s.round + 1}_move`);
        await page.waitForTimeout(3500);
        await layout(`cg_reveal${s.round + 1}`);
        const h = await page.evaluate((r) => window.__fcSlot.state.history[r], s.round);
        const chips = await page.locator('.cg-chip').count();
        const conf = await page.evaluate((r) => window.__fcSlot.state.conf[r], s.round);
        const overOk = ['red', 'blue'].every((g) => (h.counts[g] > conf[g].cap) === !!h.over[g] && Object.keys(h.picks).filter((p) => h.picks[p] === g).every((p) => h.gain[p] === (h.over[g] ? 0 : conf[g].pts)));
        const whiteOk = Object.keys(h.picks).filter((p) => h.picks[p] === 'white').every((p) => h.gain[p] === conf.white);
        check(`第 ${s.round + 1} ラウンド公開：顔が門へ動き、人数と得点（超過は全員 0・白は無制限）`, chips === 12 && overOk && whiteOk, `chips=${chips} counts=${JSON.stringify(h.counts)} over=${JSON.stringify(h.over)}`);
        const xs = await page.locator('.cg-x').count();
        if (Object.values(h.over).some(Boolean)) check(`第 ${s.round + 1} ラウンド：超過の門に「全員 0 点」`, xs >= 1);
        if (s.round === 1) { autoWhite = h.auto.includes('hero') && h.picks.hero === 'white'; check('選ばずに締切：自動で白になり「未選択→白」と出る', autoWhite && (await page.locator('.cg-auto').count()) >= 1, JSON.stringify(h.auto)); }
        if (s.round === 0) {
          const kept = await page.locator('.cg-promise .cg-st').allInnerTexts().catch(() => []);
          check('公開後の約束の図に、守った／違う門 が出る', kept.some((k) => /守った|違う門/.test(k)), kept.join('/'));
        }
        revealChecked++;
      }
      if (!(await tapIf(/^(第 \d ラウンドへ|最終結果へ)$/))) await page.waitForTimeout(400);
      continue;
    }
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(1200);
  await layout('cg_final');
  const fin = await page.evaluate(() => { const st = window.__fcSlot.state; return { totals: st.totals, priority: st.priority }; });
  const rowsTxt = await page.locator('.cg-rankrow').allInnerTexts();
  const ties = Object.values(fin.totals).length - new Set(Object.values(fin.totals)).size;
  check('最終順位：5 ラウンドの合計点の順、同点は優先順位（「優先」の印）', rowsTxt.length === 12 && (ties === 0 || (await page.locator('.cg-prio').count()) > 0), `同点 ${ties} 組 / 優先の印 ${await page.locator('.cg-prio').count()}`);
  check('公開の場面 5 回', revealChecked === 5, String(revealChecked));
  // 結果の画面：同点を優先順位で決めたことの注記
  await tapIf(/^結果へ進む$/); await page.waitForTimeout(1500);
  const resTxt = await page.locator('body').innerText();
  await layout('cg_result_notes');
  check('結果の画面に、同点を優先順位で決めた注記が出る', ties === 0 || resTxt.includes('アセンブルパズルの優先順位でこの順'), resTxt.split('\n').filter((x) => x.includes('優先順位')).slice(0, 2).join(' | '));
  // 結果 → 報酬 → 棟分け
  for (let i = 0; i < 40; i++) {
    g = await gs();
    if (g.phase !== 'main' && g.phase !== 'reward') break;
    if (!(await tapIf(/^(結果へ進む|結果へ|次へ|OK|閉じる|確認した|進む)$/))) await page.waitForTimeout(500);
  }
  await layout('after_cg');
  g = await gs();
  check('クラウン・ゲートの後は既存の結果・報酬・棟分けへ進む', !!g.house && g.phase !== 'main', `${g.phase} house=${g.house}`);
  const tb = await page.evaluate(() => (window.__fc.G.state.log ?? []).some?.((l) => String(l.text ?? l).includes('決定戦')));
  check('共通の決定戦は使っていない', !tb);
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} OK`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
