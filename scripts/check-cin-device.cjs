// 新クラウン・インサイト：2026-12-03 本人の実機の指摘の直しを画面で確かめる（Playwright の iPhone 横画面相当。実機ではない）。
// 12-04 の作り（お題は各チームの会議室のスクリーンに出る・お題 1 つに答え 3 つ・端末の個別チャット）に合わせて直した。
// 信用度の段・①相談→②最終回答の段・入力欄（キーボードに隠れない所）・意見を聞くの返事・ヒントを頼む往復・呼び出し・少し席を外す・正解発表の「次へ」。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-device.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, sub: x.sub, qi: x.qi, stage: x.stage, hero: x.team.hero || null }; });
  const chatText = () => page.evaluate(() => [...document.querySelectorAll('.cin-chat > *')].map((e) => e.textContent).join('\n'));
  const lastVisible = () => page.evaluate(() => { const box = document.querySelector('.cin-chat'); if (!box) return ''; const r = box.getBoundingClientRect(); const xs = [...box.children].filter((e) => { const q = e.getBoundingClientRect(); return q.bottom <= r.bottom + 2 && q.top >= r.top - 2; }); return xs.map((e) => e.textContent).slice(-3).join(' / '); });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  // 館内スクリーンの中身が枠（.ws-inner）に収まっているか
  const screenFits = () => page.evaluate(() => { const w = document.querySelector('#world-screen.on .ws-inner'); if (!w) return null; const r = w.getBoundingClientRect(); const bad = [...w.querySelectorAll('*')].filter((e) => { const q = e.getBoundingClientRect(); return q.width > 0 && (q.left < r.left - 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.bottom > r.bottom + 1); }).map((e) => e.className || e.tagName); return { bad: bad.slice(0, 5), n: bad.length, text: w.textContent.slice(0, 60) }; });
  const openRoom = async () => {
    for (let k = 0; k < 6; k++) {
      if (await page.locator('.cin-chat').isVisible().catch(() => false)) return true;
      const s = await st(); if (!s || s.phase !== 'answer') return false;
      const mine = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[s.hero];
      await page.evaluate((rid) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== rid) sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, mine);
      await page.waitForTimeout(1500);
      await page.evaluate((rid) => { const { G, sim } = window.__fc; if (!G.state.actors.hero.seat) for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, mine);
      await page.waitForTimeout(900);
      if (!(await page.locator('.cin-chat').isVisible().catch(() => false))) await tapIf(/^相談の画面を開く$/);
      await page.waitForTimeout(500);
    }
    return page.locator('.cin-chat').isVisible().catch(() => false);
  };
  // 第 1 問の相談まで進める
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(400);
    const s = await st();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
    if (s.phase === 'prep' || s.phase === 'break') { await page.evaluate(() => { document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); const s = window.__fcSlot.state; if (s.qi === 0 && !s._silSet) { s._silSet = true; s.qs[0] = 'sil_key'; } for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } }); await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
    if (s.phase === 'answer') break;
  }
  // 端末を受け取った時の写真の一幕（時計が止まる）が残っていたら閉じる（テストはくじと準備完了を一度に済ませるので、問題の始まりに重なることがある）
  for (let i = 0; i < 10; i++) { const open = await page.evaluate(() => { const e = document.querySelector('.cin-shot-layer'); e?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return !!e; }); if (!open && i > 2) break; await page.waitForTimeout(300); }
  // 矢印は問題の始まりに出て、主人公が自分の会議室に入るまで残る
  let guide = null; const guideLog = [];
  for (let i = 0; i < 15; i++) { await page.waitForTimeout(100); const g = await page.evaluate(() => window.__fc.G.guide?.to ?? null); guideLog.push(g ? 1 : 0); guide = guide ?? g; }
  await page.waitForTimeout(1500);
  const hallPos = () => page.evaluate(() => { const a = window.__fc.G.state.actors; const npcs = window.__fcSlot.state.players.filter((p) => p !== 'hero' && a[p]); return { hero: a.hero.pos.room, hy: a.hero.pos.y, xs: npcs.map((p) => a[p].pos.x), inHall: npcs.filter((p) => a[p].pos.room === 'main_arena').length, n: npcs.length, ys: npcs.map((p) => a[p].pos.y) }; });
  // お題は各チームの会議室のスクリーンに出る（12-04 本人）。主人公には自分の会議室への矢印、NPC は少しずつ自分の会議室へ
  const myRoom = async () => ({ A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' })[(await st()).hero];
  const guideNow = await page.evaluate(() => window.__fc.G.guide?.to ?? null);
  check('第1問の始まり：主人公に自分の会議室への矢印（入るまで残る）', !!guideNow, JSON.stringify({ guide, guideNow, guideLog: guideLog.join('') }));
  const p1 = await hallPos();
  check('第1問の始まり：NPC はすぐには会議室へ入らない（ホールから少しずつ）', p1.inHall === p1.n, JSON.stringify(p1));
  // 会議室に入るとお題の板が飛び出す：答え 3 つの伏せ字とヒントが板の中に収まる（12-04 本人の実機：ヒントの行が切れていた）
  const rid1 = await myRoom();
  await page.evaluate((rid) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, rid1);
  let popFit = null;
  for (let i = 0; i < 20 && !popFit; i++) {
    await page.waitForTimeout(300);
    if (await page.locator('.cin-pop .cin-pop-lane').count()) { await page.waitForTimeout(1300); popFit = await page.evaluate(() => { const box = document.querySelector('.cin-pop .cin-pop-body'); const lanes = [...document.querySelectorAll('.cin-pop .cin-pop-lane')]; const parts = [...document.querySelectorAll('.cin-pop .cin-pop-head, .cin-pop .cin-pop-tname, .cin-pop .cin-pop-foot, .cin-pop .cin-pop-hint b, .cin-pop .cin-pop-mask, .cin-pop .cin-pop-lmark')]; if (!box || !lanes.length) return null; const b = box.getBoundingClientRect(); const bad = parts.filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > b.bottom + 1 || r.top < b.top - 1 || r.right > b.right + 1 || r.left < b.left - 1; }).map((e) => e.className || e.textContent); return { lanes: lanes.length, fits: !bad.length, bad, hints: document.querySelectorAll('.cin-pop .cin-pop-hint').length }; }); }
  }
  check('会議室に入るとお題の板：答え 3 つとヒントが板に収まる', !!popFit && popFit.lanes === 3 && popFit.hints === 3 && popFit.fits, JSON.stringify(popFit));
  await shot('d0_q1_pop');
  await page.waitForTimeout(7000); // お題の発表と反応
  // 相談のペース：仲間がそろうまで待ってから、雑談 → 探り → 候補
  await page.evaluate(() => { window.__fcSlot.stageLeft = 200_000; });
  await page.waitForTimeout(9000);
  const p2 = await page.evaluate(() => { const a = window.__fc.G.state.actors; const s = window.__fcSlot.state; const room = (t) => ({ A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' })[t]; const npcs = s.players.filter((p) => p !== 'hero' && a[p]); return { mine: npcs.filter((p) => a[p].pos.room === room(s.team[p])).length, n: npcs.length }; });
  check('お題の後、NPC は少しずつ自分の会議室へ入る（16 秒後に 3 人以上）', p2.mine >= 3, JSON.stringify(p2));
  const opened = await openRoom();
  const early = await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); return s.log.filter((e) => e.q === s.qi && e.team === tm.id && e.who !== 'hero').length; });
  let warmChat = '';
  for (let i = 0; i < 60 && !/得意|苦手|好き|自信/.test(warmChat); i++) { await page.waitForTimeout(500); warmChat = await chatText(); }
  await page.waitForTimeout(7000);
  warmChat = await chatText();
  check('相談の始まり：雑談から入り、候補はすぐには出ない', /得意|苦手|好き|自信/.test(warmChat) && early <= 1, `${early} / ${warmChat.split('\n').slice(0, 5).join(' | ')}`);
  const n0 = await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); return s.log.filter((e) => e.q === s.qi && e.team === tm.id && e.who !== 'hero').length; });
  await page.waitForTimeout(6000);
  const n1 = await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); return s.log.filter((e) => e.q === s.qi && e.team === tm.id && e.who !== 'hero').length; });
  check('相談のペース：仲間の発言は数秒に 1 つ', n1 - n0 <= 2, `${n0} → ${n1}（6 秒）`);
  check('席に座ると相談の画面', opened);
  await shot('d1_room');
  // 会議室の壁のスクリーン：お題・ヒント・第何問・各チームの進み具合が枠に収まる
  await page.locator('.cin-x').tap().catch(() => {});
  await page.waitForTimeout(1200);
  await page.evaluate(() => { const { G } = window.__fc; const a = G.state.actors.hero; a.pos.dir = 'up'; });
  const wall = await screenFits();
  check('会議室の壁：お題とヒントと正誤が枠に収まる', wall && wall.n === 0 && /チーム/.test(wall.text) && /1/.test(wall.text), JSON.stringify(wall));
  const walkBtns = await page.evaluate(() => [...document.querySelectorAll('.hall-extra-btn')].filter((b) => b.offsetParent).map((b) => b.textContent));
  check('歩いている時に「個別チャット」「全体の順位」「チーム」', walkBtns.length === 3 && /個別チャット/.test(walkBtns.join()) && /全体の順位/.test(walkBtns.join()), JSON.stringify(walkBtns));
  await shot('d1b_wall');
  // チームと全体の順位の窓（12-04 本人：もう少し大きく、文字も大きく）
  for (const [name, file] of [['全体の順位', 'd1c_rank'], ['チーム', 'd1d_team']]) {
    await page.locator('.hall-extra-btn', { hasText: name }).first().tap().catch(() => {});
    await page.waitForTimeout(700);
    const dlg = await page.evaluate(() => { const d = document.querySelector('.cin-big-dlg'); if (!d) return null; const r = d.getBoundingClientRect(); const st = document.querySelector('.stage, #stage') ?? document.body; return { w: Math.round(r.width), vw: Math.round(st.getBoundingClientRect().width), fs: getComputedStyle(d).fontSize, clipped: [...d.querySelectorAll('.cin-srow, .cin-mem')].some((x) => x.getBoundingClientRect().bottom > r.bottom) }; });
    check(`「${name}」の窓が大きく、中身が切れない`, !!dlg && dlg.w >= dlg.vw * 0.6 && !dlg.clipped, JSON.stringify(dlg));
    await shot(file);
    await page.locator('.cin-big-dlg .close-x, .cin-big-dlg .btn-x, .overlay .closex, .overlay [aria-label="閉じる"]').first().tap().catch(async () => { await tapIf(/^閉じる$/); });
    await page.waitForTimeout(500);
    if (await page.locator('.cin-big-dlg').count()) { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(400); }
  }
  await openRoom();
  // シルエット当て（第 1 問の①をシルエットにしてある）：相談の画面で、絵が一部だけ大きく出る（1 段階目）
  const pic = await page.evaluate(() => { const e = document.querySelector('.cin-pic-img'); if (!e) return null; const cs = getComputedStyle(e); return { img: cs.backgroundImage.slice(-30), size: cs.backgroundSize }; });
  check('シルエット当て：絵が一部だけ大きく出る（1 段階目）', !!pic && /sil_key/.test(pic.img) && /^300%/.test(pic.size), JSON.stringify(pic));
  // 相談の画面をすっきり（2026-12-04 本人）：段の帯・正誤表・信用度・全体順位は出さず、お題の 1 行に今の段、右に候補と提案
  const lean = await page.evaluate(() => ({ flow: !!document.querySelector('.cin-flow'), vbox: !!document.querySelector('.cin-vbox'), mems: !!document.querySelector('.cin-mems'), rank: [...document.querySelectorAll('.match button')].some((b) => /全体の順位/.test(b.textContent) && b.offsetParent), head: !!document.querySelector('.cin-qframe .cin-head'), st: document.querySelector('.cin-qstat')?.textContent ?? '', cands: !!document.querySelector('.cin-side .cin-candbox') }));
  check('相談の画面：段の帯・正誤表・信用度・全体順位・重複の見出しが無い', !lean.flow && !lean.vbox && !lean.mems && !lean.rank && !lean.head, JSON.stringify(lean));
  check('相談の画面：お題の行にチームと今の段、右の列に候補', /チーム/.test(lean.st) && /相談中|投票/.test(lean.st) && lean.cands, lean.st);
  const chatBig = await page.evaluate(() => { const c = document.querySelector('.cin-chat'); return c ? Math.round(c.getBoundingClientRect().height) : 0; });
  // 答え 3 つのタブとヒントの行が増えたので、12-04 から 120 以上（チャットが見えている範囲で 3 言ほど）
  check('相談の画面：チャットが大きい', chatBig >= 120, String(chatBig));
  check('「相談メニュー」は出ない', !(await page.getByRole('button', { name: /^相談メニュー$/ }).isVisible().catch(() => false)));
  // ③ 入力欄：画面の外の層、見えている範囲の上
  await page.waitForTimeout(600);
  if (await tapIf(/提案する$/)) {
    await page.waitForTimeout(400);
    const dock = await page.evaluate(() => { const d = document.querySelector('.type-dock'); const i = document.querySelector('.type-dock-input'); if (!d) return null; const r = d.getBoundingClientRect(); return { top: Math.round(r.top), h: Math.round(r.height), inUi: !!d.closest('#ui'), focus: document.activeElement === i, fs: getComputedStyle(i).fontSize }; });
    check('答えの入力欄：拡大縮小の外・上に貼り付く・フォーカス・17px 以上', dock && !dock.inUi && dock.top < 40 && dock.focus && parseFloat(dock.fs) >= 17, JSON.stringify(dock));
    await page.keyboard.type('カレーライス');
    await shot('d2_type');
    await page.locator('.type-dock-ok').tap();
    await page.waitForTimeout(400);
    await tapIf(/^●●○/);
    await page.waitForTimeout(800);
    check('提案がチャットに出る', /カレーライス/.test(await chatText()));
    // 提案し直す：自分の候補は 1 つ（入れ替わる）
    await page.evaluate(() => { const s = window.__fcSlot.state; s.acts.hero = 0; });
    await page.evaluate(() => window.__fcRender?.());
    await page.evaluate(() => window.__fcSubmit?.({ t: 'propose', text: 'オムライス', conf: 2 }));
    await page.waitForTimeout(500);
    const mineC = await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); return tm.cands.filter((c) => c.by === 'hero' && c.stage === s.stage).map((c) => c.text); });
    check('提案し直すと自分の候補が入れ替わる', mineC.length === 1 && mineC[0] === 'オムライス', JSON.stringify(mineC));
  } else check('提案するが押せる', false);
  await openRoom();
  // 意見を聞く：返事がチャットのいちばん下に見える
  const mate = await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); return tm.members.filter((m) => m !== 'hero').map((m) => window.__fc.G.state.actors[m] ? m : null).filter(Boolean); });
  if (await tapIf(/^意見を聞く$/)) {
    await page.waitForTimeout(400);
    const names = await page.locator('.choose-dlg .choices button').allTextContents();
    await page.locator('.choose-dlg .choices button').first().tap();
    await page.waitForTimeout(700);
    const lv = await lastVisible();
    check('意見を聞く：返事がチャットの下に見える', new RegExp(names[0].trim()).test(lv) || /思う|思います|かも|ない/.test(lv), lv);
    await shot('d3_ask');
  }
  // ヒントを頼む：出かける → 戻って報告（戻るまで投票へ進まない）
  let hintOk = false; let leftSeen = false; let backSeen = false;
  if (await tapIf(/^ヒント$/)) {
    await page.waitForTimeout(400);
    if (await tapIf(/^仲間に買ってきてもらう/)) {
      await page.waitForTimeout(400);
      const btns = page.locator('.choose-dlg .choices button:enabled');
      if (await btns.count() > 1) { await btns.first().tap(); hintOk = true; }
      // 断られたら別の仲間に頼み直す（引き受けるかは相手しだい）
      for (let k = 1; k < 3; k++) {
        await page.waitForTimeout(600);
        if (await page.evaluate(() => { const s = window.__fcSlot.state; return (s.asks ?? []).some((x) => x.from === 'hero' && x.q === s.qi && x.stage === s.stage); })) break;
        await openRoom();
        if (!(await tapIf(/^ヒント$/))) break;
        await page.waitForTimeout(300);
        if (!(await tapIf(/^仲間に買ってきてもらう/))) { await tapIf(/^やめる$/); hintOk = false; break; }
        await page.waitForTimeout(300);
        const b2 = page.locator('.choose-dlg .choices button:enabled');
        if (await b2.count() > k + 1) await b2.nth(k).tap(); else { hintOk = false; break; }
      }
      // 開いたままの選択は閉じる（最後のボタン＝やめる）
      for (let k = 0; k < 3 && await page.locator('.choose-dlg').isVisible().catch(() => false); k++) { await page.locator('.choose-dlg .choices button').last().tap().catch(() => {}); await page.waitForTimeout(300); }
    } else await tapIf(/^やめる$/);
  }
  if (hintOk) {
    for (let i = 0; i < 80 && !backSeen; i++) {
      await page.waitForTimeout(700);
      await openRoom();
      const c = await chatText();
      leftSeen = leftSeen || /受付へ向かった/.test(c);
      backSeen = backSeen || /戻ってきた/.test(c);
      if (!leftSeen && i > 6 && !(await page.evaluate(() => { const s = window.__fcSlot.state; return (s.asks ?? []).some((x) => x.from === 'hero' && x.q === s.qi); }))) { console.log('    誰にも引き受けてもらえなかった'); break; }
      if ((await page.evaluate(() => window.__fcSlot.state.sub)) === 'vote' && !backSeen) { console.log('    投票へ進んだ（戻る前）'); break; }
      if (await page.evaluate(() => window.__fc.G.state.actors && window.__fcSlot.state.phase !== 'answer')) break;
      if (await tapIf(/^見送る$/)) await page.waitForTimeout(200);
    }
    console.log('    chat:', (await chatText()).split('\n').slice(-6).join(' | '));
    check('ヒントを頼む：「受付へ向かった」→「戻ってきた」と報告', leftSeen && backSeen);
    await shot('d4_hint_back');
  } else console.log('    （ヒントを頼めなかった：ピース・段階）');
  // 投票：席に戻ると候補が大きく出る（「最終回答を選ぶ」の 2 つ目のボタンは無い）
  for (let k = 0; k < 3 && await page.locator('.choose-dlg').isVisible().catch(() => false); k++) { await page.locator('.choose-dlg .choices button').last().tap().catch(() => {}); await page.waitForTimeout(300); }
  console.log('    before vote:', JSON.stringify(await st()), await page.evaluate(() => JSON.stringify({ out: window.__fcSlot.state.stepOut, left: window.__fcSlot.stageLeft, room: window.__fc.G.state.actors.hero.pos.room, seat: !!window.__fc.G.state.actors.hero.seat })));
  await openRoom();
  console.log('    after open:', JSON.stringify(await st()), await page.evaluate(() => JSON.stringify({ out: window.__fcSlot.state.stepOut, left: window.__fcSlot.stageLeft, seat: !!window.__fc.G.state.actors.hero.seat })));
  for (let i = 0; i < 160; i++) {
    const s = await st(); if (!s || s.phase !== 'answer' || s.sub === 'vote') break;
    await page.evaluate(() => { window.__fcSlot.stageLeft = Math.max(window.__fcSlot.stageLeft, 40_000); if (window.__fcAuto) for (let k = 0; k < 4; k++) { if (window.__fcSlot.state.sub === 'vote') break; if (!window.__fcAuto()) break; } });
    await page.waitForTimeout(400);
  }
  if ((await st())?.sub === 'vote' && await page.evaluate(() => window.__fcSlot.state.teams.find((x) => x.members.includes('hero')).votes.hero === undefined)) {
    await page.evaluate(() => { window.__fcSlot.stageLeft = 40_000; });
    await openRoom();
    await page.waitForTimeout(600);
    const big = await page.evaluate(() => { const r = document.querySelector('.cin-voting .cin-candrow'); const c = document.querySelector('.cin-voting .cin-chat'); return r && c ? { cand: Math.round(r.getBoundingClientRect().height), chat: Math.round(c.getBoundingClientRect().height) } : null; });
    check('投票：候補が大きく出て、チャットは小さく', big && big.cand > big.chat, JSON.stringify(big));
    check('投票：「最終回答を選ぶ」の重複ボタンが無い', !(await page.getByRole('button', { name: /^最終回答を選ぶ$/ }).isVisible().catch(() => false)));
    await shot('d6b_vote');
  } else console.log('    （投票の画面を見られなかった）', JSON.stringify(await st()));
  // 呼び出し：別チームの人が 1 文字を持って会議室の前に来る
  const caller = await page.evaluate(() => {
    const s = window.__fcSlot.state; const other = s.players.find((p) => p !== 'hero' && s.team[p] !== s.team.hero);
    const idx = 1; (s.gifts ??= []).push({ q: s.qi, stage: s.stage, from: other, to: 'hero', idx, ch: '？', held: true });
    s.log.push({ q: s.qi, stage: s.stage, team: s.team[other], who: other, kind: 'gift', text: 'hero' });
    return other;
  });
  let banner = false;
  for (let i = 0; i < 60 && !banner; i++) { await page.waitForTimeout(600); await openRoom(); await page.evaluate(() => window.__fcRender?.()); banner = await page.locator('.cin-call').isVisible().catch(() => false); }
  check('呼び出し：相談の画面に「扉の外で〜が呼んでいる」', banner);
  await shot('d5_call');
  if (banner) {
    for (let k = 0; k < 3 && await page.locator('.choose-dlg').isVisible().catch(() => false); k++) { await page.locator('.choose-dlg .choices button').last().tap().catch(() => {}); await page.waitForTimeout(300); }
    await page.evaluate(() => document.querySelector('.cin-call button')?.click());
    let met = false;
    for (let i = 0; i < 40 && !met; i++) { await page.waitForTimeout(500); met = await page.evaluate((c) => !(window.__fcSlot.state.gifts ?? []).some((x) => x.from === c && x.held), caller); }
    await shot('d6_meet');
    check('会いに行くと話が届く（席を外した扱い）', met && await page.evaluate(() => !!window.__fcSlot.state.stepOut?.hero));
    await tapIf(/^(閉じる|×)$/); await page.keyboard.press('Escape').catch(() => {});
    await page.waitForTimeout(500);
  }
  // 少し席を外す（NPC）：記録に出入りが出るか
  const npcOut = await page.evaluate(() => window.__fcSlot.state.log.filter((x) => x.kind === 'out' && x.who !== 'hero').length);
  console.log('    NPC が席を外した回数（ここまで）:', npcOut);
  // 正解発表まで進めて「次へ」が見えるか（NPC の相談の間を詰める）
  await page.evaluate(() => { window.__fcCinFast = true; });
  const t0 = Date.now();
  for (let i = 0; i < 400 && Date.now() - t0 < 90_000; i++) {
    const s = await st(); if (!s) break;
    if (s.phase === 'reveal' || s.phase === 'break') break;
    if (i % 10 === 0) console.log('    ', JSON.stringify(s), JSON.stringify(await page.evaluate(() => { const x = window.__fcSlot; return { pace: window.__fcCinPace?.(), left: x.stageLeft, round: x.state.round, teams: x.state.teams.map((t) => t.status), top: document.querySelector('.layer-top, .talk, .dlg') ? 'layer' : '' }; })));
    await page.evaluate(() => { if (window.__fcAuto) for (let k = 0; k < 20; k++) { if (window.__fcSlot.state.phase === 'reveal') break; if (!window.__fcAuto()) break; } });
    // 自分から話しかけてきた人の会話が開いていたら閉じる（早送りの間）
    if (i % 5 === 0) { const x = page.locator('.btn-x:visible').first(); if (await x.count()) await x.tap().catch(() => {}); }
    await page.evaluate(() => { const s = window.__fcSlot.state; if (s.phase === 'verdict') { for (const p of s.players) s.ready[p] = true; } });
    await page.evaluate(() => { if (window.__fcSlot.state.phase === 'verdict') window.__fcSubmit?.({ t: 'ready' }); });
    await page.waitForTimeout(300);
  }
  await page.waitForTimeout(1500);
  for (let i = 0; i < 10 && !(await page.locator('.cin-next-btn').isVisible().catch(() => false)); i++) { await openRoom().catch(() => {}); await page.waitForTimeout(500); }
  const nx = await page.evaluate(() => { const b = document.querySelector('.cin-next-btn'); if (!b) return null; const r = b.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, vh: innerHeight }; });
  check('正解の発表：「次へ」がスクロールなしで見える', nx && nx.bottom <= nx.vh && nx.top >= 0, JSON.stringify(nx));
  await shot('d7_reveal');
  await page.evaluate(() => { window.__fcCinFast = false; });
  // 休憩：スクリーンのボタンは出ない（順位はホールの大型スクリーン）。画面に次のお題の答えが出ない
  if (await page.locator('.cin-next-btn').isVisible().catch(() => false)) await page.locator('.cin-next-btn').tap();
  for (let i = 0; i < 20 && (await st())?.phase !== 'break'; i++) await page.waitForTimeout(400);
  await page.waitForTimeout(1200);
  const brk = await st();
  const scrBtn = await page.locator('.hall-screen-btn').isVisible().catch(() => false);
  check('休憩：「スクリーン（順位）」のボタンが出ない', brk?.phase === 'break' && !scrBtn, JSON.stringify(brk));
  const leak = await page.evaluate(() => { const s = window.__fcSlot.state; const next = s.qs[s.qi]; return document.body.innerText.includes(next) ? next : null; });
  check('休憩：次のお題が画面に出ていない', !leak, String(leak));
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'main_arena', { x: 18, y: 7 }); G.state.actors.hero.pos.dir = 'up'; });
  await page.waitForTimeout(1500);
  const hallFit = await screenFits();
  check('休憩：ホールの順位が枠に収まる（12 人）', hallFit && hallFit.n === 0 && /順位/.test(hallFit.text), JSON.stringify(hallFit));
  await shot('d8_break');
  // 第 2 問の始まり：全員がスクリーンの前に集まり、お題と順位が並ぶ
  await page.evaluate(() => { const s = window.__fcSlot.state; for (const p of s.players) if (p !== 'hero') s.ready[p] = true; });
  await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' }));
  for (let i = 0; i < 20 && (await st())?.phase !== 'answer'; i++) await page.waitForTimeout(300);
  await page.waitForTimeout(600);
  const guide2 = await page.evaluate(() => window.__fc.G.guide?.to ?? null);
  check('第2問の始まり：自分の会議室への矢印', !!guide2, JSON.stringify(guide2));
  // 会議室に入ると、お題の板の横に全体の順位
  await page.evaluate((rid) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, await myRoom());
  let wide = false;
  for (let i = 0; i < 30 && !wide; i++) { await page.waitForTimeout(250); wide = await page.locator('.cin-pop.wide .cin-rank').isVisible().catch(() => false); }
  check('第2問：会議室に入ると、お題の板の横に全体の順位', wide);
  await shot('d9_q2_intro');
  await page.waitForTimeout(7000);
  // 会議室に入ると、立ち絵の振り返り（時計が止まる）
  let story = false;
  for (let k = 0; k < 4 && !story; k++) {
    const s2 = await st(); const mine = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[s2.hero];
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== rid) sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, mine);
    for (let i = 0; i < 20 && !story; i++) { await page.waitForTimeout(400); story = await page.locator('.dlg-text').isVisible().catch(() => false); }
    if (!story) await page.evaluate((rid) => { const { G, sim } = window.__fc; if (!G.state.actors.hero.seat) for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, mine);
  }
  const storyText = story ? await page.locator('.dlg-text').textContent() : '';
  check('第2問：会議室で立ち絵の振り返り', story, storyText);
  await shot('d10_recap');
  for (let i = 0; i < 8 && await page.locator('.dlg-text').isVisible().catch(() => false); i++) { await page.locator('.dlg-text').tap().catch(() => {}); await page.waitForTimeout(500); }
  // ノック：ほかのチームの会議室を叩いて呼び出す
  const other = await page.evaluate(() => { const s = window.__fcSlot.state; return ['A', 'B', 'C'].find((x) => x !== s.team.hero); });
  await page.evaluate(() => { const { G, sim } = window.__fc; if (G.state.actors.hero.seat) sim.placeIn(G.state, 'hero', 'main_arena', { x: 18, y: 9 }); else sim.placeIn(G.state, 'hero', 'main_arena', { x: 18, y: 9 }); });
  await page.waitForTimeout(800);
  // 会議室を出た時の「どこ行くの？」が出ていれば答える
  const whereTxt = await page.locator('.choose-dlg').textContent().catch(() => '');
  console.log('    where:', whereTxt);
  if (await page.locator('.choose-dlg').isVisible().catch(() => false)) { await page.locator('.choose-dlg .choices button').nth(1).tap(); await page.waitForTimeout(500); }
  // 確認用：呼び出す相手チームの主人公への信用を上げておく（出てくる側の流れを見るため）
  await page.evaluate((x) => { const { G } = window.__fc; const s = window.__fcSlot.state; for (const p of s.players) if (s.team[p] === x && G.state.actors[p]) { const r = G.state.actors[p].rel.hero ?? (G.state.actors[p].rel.hero = { trust: 50, like: 50, wary: 0 }); r.trust = 95; r.like = 90; } }, other);
  // 相手のチームが会議室に入るまで待つ（お題の後、少し間を置いてから向かう）
  for (let i = 0; i < 40; i++) { if (await page.evaluate((x) => { const { G } = window.__fc; const s = window.__fcSlot.state; const room = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[x]; return s.players.filter((p) => s.team[p] === x && G.state.actors[p]).filter((p) => G.state.actors[p].pos.room === room).length >= 2; }, other)) break; await page.waitForTimeout(500); }
  // 相談の画面が開いていれば閉じてから（ノックは歩いている時の操作）
  for (let i = 0; i < 3; i++) { const hit = await page.evaluate(() => { const x = [...document.querySelectorAll('.cin-x, .btn-x')].find((e) => e.offsetParent); if (x) x.click(); return !!x; }); if (!hit) break; await page.waitForTimeout(400); }
  console.log('    before knock:', JSON.stringify(await st()), await page.evaluate(() => document.querySelector('.cin-qframe') ? 'consult open' : 'walking'));
  await page.evaluate((x) => { void window.__fcCinKnock?.(x); }, other);
  await page.waitForTimeout(600);
  const kt = await page.locator('.choose-dlg').textContent().catch(() => '');
  check('ノック：誰を呼び出すかの選択が出る', /ノック/.test(kt), kt);
  await shot('d11_knock');
  if (/ノック/.test(kt)) await page.locator('.choose-dlg .choices button').first().tap();
  let came = null;
  for (let i = 0; i < 20 && came === null; i++) {
    await page.waitForTimeout(300);
    const tt = await page.evaluate(() => document.body.innerText);
    if (/出てくる/.test(tt)) came = true; else if (/手が離せ|お断り|断る|無理|出る気|遠慮|忙しい/.test(tt)) came = false;
  }
  console.log('    knock:', came);
  check('ノック：出てくるか断るかが分かる', came !== null);
  if (came) {
    // 相手が扉の外に着いたら、その前へ行く → 会話が開く
    let talk = false;
    for (let i = 0; i < 40 && !talk; i++) {
      await page.waitForTimeout(400);
      await page.evaluate(() => { const { G, sim } = window.__fc; const s = G.state; const id = Object.keys(s.actors).find((k) => k !== 'hero' && s.actors[k].pos.room === 'main_arena' && window.__fcSlot.state.stepOut?.[k] && window.__fcSlot.state.team[k] !== window.__fcSlot.state.team.hero); if (id) { const p = s.actors[id].pos; const h = s.actors.hero.pos; if (Math.abs(h.x - p.x) + Math.abs(h.y - p.y) > 2) sim.placeIn(s, 'hero', 'main_arena', { x: p.x, y: p.y + 1 }); } });
      talk = await page.locator('.dlg-text').isVisible().catch(() => false);
    }
    check('ノック：扉の外で会って話せる', talk);
    // 会話のコマンドに「組む」（お題の最中も組める。2026-12-04 本人）
    const cmds = talk ? await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()).join('|')) : '';
    if (talk && !/組む|ヒントを教える/.test(cmds)) { for (let i = 0; i < 6 && await page.locator('.dlg-text').isVisible().catch(() => false); i++) { await page.locator('.dlg-text').tap().catch(() => {}); await page.waitForTimeout(400); } }
    const head = page.locator('button:visible', { hasText: '頼む・組む' }).first();
    if (talk && await head.count()) { await head.tap().catch(() => {}); await page.waitForTimeout(500); }
    const cmds2 = talk ? await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim()).join('|')) : '';
    console.log('    talk cmds:', cmds2.slice(0, 240));
    const dealBtn = page.locator('button:visible').filter({ hasText: /^組む/ }).first();
    let dealt = false;
    if (await dealBtn.count()) {
      await dealBtn.tap().catch(() => {});
      await page.waitForTimeout(600);
      const dl = await page.locator('.choose-dlg').textContent().catch(() => '');
      await shot('d13_deal');
      const none = page.locator('.choose-dlg .choices button').first();
      if (await none.count()) { await none.tap().catch(() => {}); await page.waitForTimeout(800); }
      dealt = /組/.test(dl);
    }
    // 相手から先に「組もう」と持ちかけられた時は、見返りの選択がもう出ている
    if (/見返りなしで約束/.test(cmds2)) { dealt = true; await page.locator('button:visible', { hasText: '見返りなしで約束する' }).first().tap().catch(() => {}); await page.waitForTimeout(800); }
    check('ノック：お題の最中も、会った相手と「組む」を持ちかけられる', dealt, cmds2.slice(0, 200));
    await shot('d14_deal_re');
    await shot('d12_knock_talk');
    // 組んだ相手の信用度の行（仲間の行と同じ形。12-04 本人：仮の UI に見えた）
    for (let i = 0; i < 6 && await page.locator('.overlay .btn-x, .talk-cmdrow .btn-x').count(); i++) { await page.locator('.overlay .btn-x, .talk-cmdrow .btn-x').last().tap().catch(() => {}); await page.waitForTimeout(500); }
    await page.evaluate(() => { const s = window.__fcSlot.state; s.bond ??= {}; });
    await page.locator('.hall-extra-btn', { hasText: 'チーム' }).first().tap().catch(() => {});
    await page.waitForTimeout(800);
    const bond = await page.evaluate(() => { const b = document.querySelector('.cin-big-dlg .cin-bond'); if (!b) return null; const n = b.querySelector('.cin-bond-name b'); return { credit: !!b.querySelector('.cin-credit'), oneLine: n ? n.getBoundingClientRect().height < 40 : false, text: b.textContent }; });
    if (bond) check('組んだ相手の信用度：仲間と同じ枠つきの棒で、名前が 1 行', bond.credit && bond.oneLine, JSON.stringify(bond));
    await shot('d15_team_bond');
  }
  check('エラーなし', !errs.length, errs.slice(0, 3).join(' | '));
  await b.close();
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
