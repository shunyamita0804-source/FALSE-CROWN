// 新クラウン・インサイト（DAY1）の画面確認。開発者メニュー【DAY1】の「新クラウン・インサイト（受付のくじから）」から。
// iPhone 横画面相当（Playwright）。実機ではない。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shots = new Set();
  const shot = async (n) => { if (out && !shots.has(n)) { shots.add(n); await page.screenshot({ path: `${out}/${n}.png` }); } };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const slot = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const st = s.state; return { phase: st.phase, sub: st.sub, round: st.round, qi: st.qi, stage: st.stage, drawn: Object.keys(st.team).length, hero: st.team.hero || null, live: !!st.live, pend: null }; });
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  let last = ''; const seen = new Set(); let drawnSeen = 0; let hallShots = 0; let blockedChecked = false; let blockedOk = false; let npcInRoom = 0; let roomScreen = false; let wallSeen = false; let backChecked = false; let backOk = false; let roomBack = false; let noAutoOpen = false; let sitOpened = false; let rankChecked = false; let rankOk = false;
  const fx = { intro: false, introHidden: false, verdict: false, opener: false, errand: false, split: false, bubbles: new Set() };
  for (let i = 0; i < 300; i++) {
    await page.waitForTimeout(400);
    const s = await slot();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await shot('cin_brief'); await tapIf(/^始める$/); continue; }
    const k = `${s.phase}${s.phase === 'answer' ? ':' + s.sub : ''}`; seen.add(k);
    // お題の発表は 1 問目の始まりに数秒だけ：待って写す
    if (s.phase === 'answer' && !fx.intro && await page.waitForSelector('.cin-pop .cin-pop-q', { timeout: 3000 }).then(() => true).catch(() => false)) {
      await page.waitForTimeout(800);
      fx.introHidden = await page.evaluate(() => document.body.classList.contains('cin-show') && getComputedStyle(document.querySelector('.hall-bar') ?? document.body).visibility === 'hidden');
      await shot(`cin_q${s.qi}_intro_pop`); fx.intro = true;
      await page.waitForTimeout(5200); await shot(`cin_q${s.qi}_intro_react`);
    }
    // 点の分け方の画面：2 問目の最後の段階で、主人公のチームが正解した形にして、仲間の案が出ている所を確かめる（問題が難しく、自然に解けるとは限らないため）
    if (s.phase === 'answer' && s.qi >= 1 && s.stage >= 2 && !fx.split && !fx.splitForced && await page.locator('.cin-chat').isVisible().catch(() => false)
      && await page.evaluate(() => window.__fcSlot.state.teams.find((x) => x.members.includes('hero'))?.status === 'solving')) {
      fx.splitForced = true;
      await page.evaluate(() => {
        const st = window.__fcSlot.state;
        const tm = st.teams.find((x) => x.members.includes('hero'));
        const mate = tm.members.find((m) => m !== 'hero');
        const alloc = Object.fromEntries(tm.members.map((m, i) => [m, m === mate ? 5 : 1 + (i % 2)]));
        const left = 8 - Object.values(alloc).reduce((a, b) => a + b, 0); alloc[mate] += left;
        tm.status = 'split'; tm.solvedStage = st.stage; tm.adopted.push({ stage: st.stage, cid: null, text: null, ok: true });
        tm.split = { pool: 8, offer: { id: 1, by: mate, alloc }, resp: { [mate]: 'yes' }, offers: { [mate]: 1 }, final: null, how: null, nextId: 2 };
        st.log.push({ q: st.qi, stage: st.stage, team: tm.id, who: mate, kind: 'offer', text: 'more' });
        window.__fcRender?.();
      });
      await page.waitForSelector('.cin-splitbox', { timeout: 5000 }).catch(() => {});
      await page.waitForTimeout(300);
      console.log('    forced split:', await page.evaluate(() => { const st = window.__fcSlot.state; const tm = st.teams.find((x) => x.members.includes('hero')); return JSON.stringify({ phase: st.phase, stage: st.stage, status: tm.status, split: !!tm.split, final: tm.split?.final ?? null, box: !!document.querySelector('.cin-splitbox') }); }));
      const ok = await page.evaluate(() => !!document.querySelector('.cin-splitbox') && [...document.querySelectorAll('.cin-ctl button')].some((b) => /賛成/.test(b.textContent || '')));
      fx.split = ok;
      await shot('cin_split_panel');
      if (ok) { await tapIf(/^自分の案を出す$/); await page.waitForTimeout(500); await shot('cin_split_edit'); fx.splitEdit = await page.getByRole('button', { name: /^この案を出す$/ }).isVisible().catch(() => false); }
    }
    // 画面の時間・会議室のイベント・部屋の外への用事（2026-12-03 本人の試遊の指摘）
    const f = await page.evaluate(() => {
      const st = window.__fc.G.state;
      const bar = document.querySelector('.hall-bar');
      return {
        q: !!document.querySelector('.cin-pop .cin-pop-q'), v: !!document.querySelector('.cin-pop .cin-pop-v'),
        hidden: document.body.classList.contains('cin-show') && (!bar || getComputedStyle(bar).visibility === 'hidden'),
        bubbles: Object.values(st.actors).filter((a) => a.bubble && a.bubble.until > st.simTime).map((a) => a.bubble.text),
        out: Object.values(st.actors).some((a) => a.id !== 'hero' && a.pos.room === 'reception'),
        split: !!document.querySelector('.cin-splitbox') && [...document.querySelectorAll('.cin-ctl button')].some((b) => /賛成|この案を出す/.test(b.textContent || '')),
      };
    });
    // 自然に解けて分け方の画面が出たら、そのまま確かめる
    if (f.split && !fx.split && await page.locator('.cin-splitbox').isVisible().catch(() => false)) {
      fx.split = true; await shot('cin_split_natural');
      if (await page.getByRole('button', { name: /^自分の案を出す$/ }).isVisible().catch(() => false)) { await tapIf(/^自分の案を出す$/); await page.waitForTimeout(500); await shot('cin_split_edit'); fx.splitEdit = await page.getByRole('button', { name: /^この案を出す$/ }).isVisible().catch(() => false); }
      else if (/この案を出す/.test(await page.locator('.cin-ctl').innerText().catch(() => ''))) fx.splitEdit = true;
    }
    if (f.v && !fx.verdict) { fx.verdict = true; await shot(`cin_q${s.qi}_s${s.stage}_verdict_pop`); }
    for (const b of f.bubbles) fx.bubbles.add(b);
    if (f.bubbles.some((b) => /候補を出し合|すごかった|早かった|外れ|散々|怪しく/.test(b))) fx.opener = true;
    if (s.phase === 'answer' && f.out) fx.errand = true;
    if (JSON.stringify(s) !== last) { last = JSON.stringify(s); console.log('   ', last); }
    if (await page.locator('.hall-panel').count()) {
      drawnSeen = Math.max(drawnSeen, s.drawn);
      if (s.phase === 'prep') {
        if (hallShots < 3 && i % 15 === 0) { await shot(`cin_prep_${hallShots}`); hallShots++; }
        // NPC が歩いて引くのを少し見てから、主人公も引いて準備完了
        if (i > 25 && !s.hero) await page.evaluate(() => window.__fcSubmit({ t: 'draw' }));
        // スクリーン（順位）を開いても、会場へ戻るボタンで戻れる（2026-12-03 実機：戻れなくなった）
        if (s.hero && !backChecked) {
          await tapIf(/^スクリーン/); await page.waitForTimeout(500);
          await shot('cin_prep_screen');
          const btn = page.getByRole('button', { name: /^会場へ戻る$/ });
          const vis = await btn.isVisible().catch(() => false);
          if (vis) await btn.tap();
          await page.waitForTimeout(500);
          backChecked = true; backOk = vis && !(await btn.isVisible().catch(() => false));
          continue;
        }
        if (s.hero) await tapIf(/^準備完了$/);
      } else if (s.phase === 'answer' || s.phase === 'split') {
        // 1 問の間も会場を歩く：相談は自分のチームの会議室の中だけ（外でスクリーンを押しても開かない）
        const where = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
        const mine = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[s.hero];
        if (where !== mine) {
          if (!blockedChecked) {
            await tapIf(/^(相談する|相談の画面|スクリーン)/); await page.waitForTimeout(300);
            blockedChecked = true; blockedOk = !(await page.locator('.cin-chat').isVisible().catch(() => false));
            await shot('cin_answer_outside');
          }
          await page.evaluate((rid) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, mine);
          await page.waitForTimeout(2500);
          await shot(`cin_room_${s.hero}_arrive`);
          // 部屋に入っただけでは相談の画面は開かない（席で「座る」を押して始める。2026-12-03 本人）
          noAutoOpen = !(await page.locator('.cin-chat').isVisible().catch(() => false));
          continue;
        }
        if (!(await page.evaluate(() => !!window.__fc.G.state.actors.hero.seat))) {
          // 空いている席に座る（実際の「座る」と同じ処理）
          await page.evaluate((rid) => { const { G, sim } = window.__fc; for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, mine);
          await page.waitForTimeout(800);
          sitOpened = sitOpened || await page.locator('.cin-chat').isVisible().catch(() => false);
          await shot(`cin_room_${s.hero}_sit`);
        }
        npcInRoom = Math.max(npcInRoom, await page.evaluate((rid) => Object.values(window.__fc.G.state.actors).filter((a) => a.id !== 'hero' && a.pos.room === rid).length, mine));
        if (!(await page.locator('.cin-chat').isVisible().catch(() => false))) { await tapIf(/^(相談する|相談の画面|スクリーン)/); await page.waitForTimeout(300); }
        if (await page.locator('.cin-chat').isVisible().catch(() => false)) { roomScreen = true; roomBack = roomBack || await page.getByRole('button', { name: /^会議室へ戻る$/ }).isVisible().catch(() => false); }
        await shot(`cin_q${s.qi}_s${s.stage}_${s.sub}_room`);
        // 自然に解けて分け方の画面が出ていたら、主人公が自動で返事をする前に確かめる
        if (!fx.split && await page.locator('.cin-splitbox').isVisible().catch(() => false) && await page.getByRole('button', { name: /^賛成$/ }).isVisible().catch(() => false)) {
          fx.split = true; await shot('cin_split_natural');
          if (await tapIf(/^自分の案を出す$/)) { await page.waitForTimeout(500); await shot('cin_split_edit'); fx.splitEdit = await page.getByRole('button', { name: /^この案を出す$/ }).isVisible().catch(() => false); }
        }
        if (!rankChecked && roomScreen) {
          rankChecked = true;
          if (await tapIf(/^全体の順位$/)) { await page.waitForTimeout(400); rankOk = await page.locator('.cin-srow.mine').count() >= 2; await shot('cin_ranking'); await tapIf(/^閉じる$/); }
        }
        await page.evaluate(() => window.__fcAuto && window.__fcAuto());
      } else if (s.phase === 'verdict') {
        await page.waitForTimeout(600);
        wallSeen = wallSeen || await page.locator('#world-screen.on .cin-wall').count() > 0;
        await shot(`cin_q${s.qi}_s${s.stage}_verdict_wall`);
        await tapIf(/^準備完了$/); await tapIf(/^(はい|OK|準備完了にする)$/);
      } else { await shot(`cin_${s.phase}_hall`); if (s.phase === 'break' && s.qi >= 2) break; await tapIf(/^準備完了$/); }
      await tapIf(/^(はい|OK|準備完了にする)$/);
      continue;
    }
    if (s.phase === 'answer') {
      await shot(`cin_q${s.qi}_s${s.stage}_${s.sub}`);
      // 主人公の手は CPU と同じ考え方で
      await page.evaluate(() => window.__fcAuto && window.__fcAuto());
      continue;
    }
    if (s.phase === 'split') { await shot(`cin_q${s.qi}_split`); await page.evaluate(() => window.__fcAuto && window.__fcAuto()); continue; }
    if (s.phase === 'done') { await shot('cin_done'); break; }
    await shot(`cin_${s.phase}_${s.qi}`);
    await tapIf(/^(次へ|OK|始める|くじを引く|はい)$/);
    if (s.qi >= 1 && s.phase === 'break') break;
  }
  check('準備で NPC が受付まで歩いてくじを引く', drawnSeen >= 6, `引いた人数の最大 ${drawnSeen}`);
  check('答える段階・投票まで進む', seen.has('answer:talk') && seen.has('answer:vote'), JSON.stringify([...seen]));
  check('会議室の外では相談の画面が開かない', blockedChecked && blockedOk);
  check('会議室で相談の画面を開ける', roomScreen);
  check('チームの NPC が会議室へ歩いて入る', npcInRoom >= 2, `部屋にいた NPC の最大 ${npcInRoom}`);
  check('判定が会議室の大画面に出る', wallSeen);
  check('部屋に入っただけでは相談の画面が開かない', noAutoOpen);
  check('席に座ると相談の画面が開く', sitOpened);
  check('全体の順位で同じチームが光る', rankOk);
  check('準備のスクリーンから会場へ戻れる', backChecked && backOk);
  check('相談の画面に「会議室へ戻る」がある', roomBack);
  check('お題がホールの画面から飛び出して出る', fx.intro);
  check('お題の発表中は操作の帯が隠れる', fx.introHidden);
  check('段階の結果が会議室の画面から飛び出して出る', fx.verdict);
  check('会議室に入ると仲間の短いやり取り', fx.opener, [...fx.bubbles].slice(0, 6).join(' / '));
  check('1 問の間に NPC が受付へ出ていく', fx.errand);
  check('点の分け方の画面に賛成ボタンがある', fx.split);
  check('自分の案を作って出せる', fx.splitEdit);
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await b.close(); process.exit(res.every(Boolean) ? 0 : 1);
})();
