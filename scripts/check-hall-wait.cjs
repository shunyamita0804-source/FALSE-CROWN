// DAY1 のパズル後のゲームホールの待機（本人の決定 2026-12-03、core/hallwait.ts）を画面で通して確かめる。iPhone 横画面相当。実機ではない。
// 開発者メニュー「DAY1 アセンブルパズルから」→ 説明を飛ばす → 3 ラウンドを自動で解く → 最終順位 → 暗転して全員ゲームホール（11:30）
// → 出られない（リビング・会議室・受付室の扉）→ 話しかけると「2 人で話す」が無い → 12:00 で集合 → 新クラウン・インサイトの紹介へ。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-hall-wait.cjs [写真の保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/w${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const tapIf = async (re) => {
    const b = page.getByRole('button', { name: re });
    const n = await b.count();
    for (let i = 0; i < n; i++) {
      const v = b.nth(i);
      if (!(await v.isVisible()) || !(await v.isEnabled())) continue;
      await v.tap({ timeout: 3000 }).catch(() => {}); await page.waitForTimeout(250); return true;
    }
    return false;
  };
  const gs = () => page.evaluate(() => {
    const G = window.__fc.G; const s = G.state; if (!s) return null;
    const rooms = Object.values(s.actors).filter((a) => a.alive).map((a) => a.pos.room);
    const hud = document.querySelector('.hud-clock, .clock, .hud-time');
    return { phase: s.phase, wait: s.flags.hallWait ?? null, left: s.phaseLeft, rooms: [...new Set(rooms)], n: rooms.length, hero: s.actors.hero.pos, clock: hud?.textContent ?? '', fieldActive: G.fieldActive };
  });
  // NPC から話しかけられて開いた画面を片付ける（提案は断る）
  const clear = async () => {
    for (let i = 0; i < 12; i++) {
      const modal = await page.evaluate(() => window.__fc.layer().modal);
      if (!modal) return;
      if (await page.locator('.dlg-box').count()) { await page.locator('.dlg-box').first().tap().catch(() => {}); await page.waitForTimeout(300); continue; }
      if (!(await tapIf(/^(断る|会話を終える|聞き流す|次へ|OK|閉じる)$/))) { const b = page.locator('.dialog .choices button:not([disabled])'); if (await b.count()) await b.last().tap().catch(() => {}); }
      await page.waitForTimeout(400);
    }
  };
  const slot = () => page.evaluate(() => { const sl = window.__fcSlot; return sl ? { id: sl.id, phase: sl.state.phase } : null; });

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY1 アセンブルパズルから' }).tap(); await page.waitForTimeout(1500);
  for (let i = 0; i < 40 && !(await page.locator('.vt').count()); i++) {
    if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {});
    else await tapIf(/^(次へ|OK|閉じる)$/);
    await page.waitForTimeout(400);
  }
  await page.locator('.vt-skipall').first().tap().catch(() => {});
  await page.waitForTimeout(1400);
  for (let i = 0; i < 20 && !(await slot()); i++) await page.waitForTimeout(300);
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 30 && !(await page.getByRole('button', { name: '始める', exact: true }).count()); i++) await page.waitForTimeout(300);
    await tapIf(/^始める$/); await page.waitForTimeout(800);
    for (let i = 0; i < 20 && !(await page.locator('.pb-board').count()); i++) await page.waitForTimeout(300);
    await page.waitForTimeout(1200);
    // パズルの中身は check-day1proto.cjs で確かめる。ここでは時間切れで先へ（開発版でステージの残り時間を縮める）
    await page.evaluate(() => { window.__fcSlot.stageLeft = 600; });
    for (let i = 0; i < 60 && !['result', 'done'].includes((await slot())?.phase); i++) await page.waitForTimeout(300);
    await page.waitForTimeout(600);
    if (r < 2) await tapIf(new RegExp(`^ラウンド ${r + 2} へ$`));
    else for (let i = 0; i < 10 && !(await page.getByText('最終順位').count()); i++) { await tapIf(/^(最終結果へ|次へ|最終順位へ)$/); await page.waitForTimeout(400); }
  }
  for (let i = 0; i < 12 && !(await page.locator('.rank-list').count()); i++) { await tapIf(/^(結果へ進む|結果へ|閉じる|次へ|OK)$/); await page.waitForTimeout(500); }
  await shot('ranking');
  let g = await gs();
  check('最終順位の発表の時点で、待機の印が付いている（発表の途中で閉じても待機から続く）', g.wait === 1, JSON.stringify(g));
  await tapIf(/^次へ$/);
  // 暗転 → ホールの輪 → 待機の案内
  for (let i = 0; i < 30 && !(await page.getByText('メインマッチまで待機').count()); i++) await page.waitForTimeout(300);
  await page.waitForTimeout(500);
  await shot('wait_notice');
  const notice = await page.locator('.dialog').first().innerText().catch(() => '');
  check('案内：「11:30　メインマッチまで待機」、12:00 のメインマッチまで出られない（会議室・受付室も）', /11:30/.test(notice) && notice.includes('12:00') && notice.includes('出られません') && notice.includes('会議室'), notice.replace(/\n/g, ' / '));
  check('開会式の後の「思い思いの方向へ歩き出していく」は流さない', !(await page.getByText('思い思いの方向').count()));
  check('旧来の「自由時間（交流）」の案内は出ない', !notice.includes('自由時間'));
  g = await gs();
  check('全員（12 人）がゲームホールにいる', g.n === 12 && g.rooms.length === 1 && g.rooms[0] === 'main_arena', JSON.stringify(g.rooms));
  const groups = await page.evaluate(() => { const s = window.__fc.G.state; return Object.values(s.actors).filter((a) => a.alive && a.id !== 'hero').map((a) => [a.pos.x, a.pos.y, a.pos.dir]); });
  check('NPC は 2〜3 人ずつの輪で、向かい合っている（全員が同じ向きではない）', new Set(groups.map((p) => p[2])).size >= 3, JSON.stringify(groups));
  for (let i = 0; i < 10; i++) { g = await gs(); if (g.fieldActive && !(await page.locator('.dialog, .dlg-box').count())) break; if (await page.locator('.dlg-box').count()) await page.locator('.dlg-box').first().tap().catch(() => {}); else await tapIf(/^(次へ|OK|閉じる)$/); await page.waitForTimeout(500); }
  g = await gs();
  check('時計は 11:30（ゲーム内）で、操作できる', Math.abs(g.left - 30000) < 3000 && g.fieldActive, JSON.stringify({ left: g.left, clock: g.clock }));
  await shot('wait_field');
  const panel = await page.locator('.gather-panel').innerText().catch(() => '');
  check('画面の札：「メインマッチまで待機」・出られない・準備できた', panel.includes('メインマッチまで待機') && panel.includes('出られません') && panel.includes('準備できた'), panel.replace(/\n/g, ' / '));
  const bad = await offscreen(page, '.gather-panel, .hud button');
  check('札とボタンが画面の中', bad.length === 0, bad.join(' | '));

  // 扉：リビング・会議室 A・受付室・会議室 B（NPC が話しかけに来て画面が開くと扉を押せないので、確かめる間は話しかけられない状態にする）
  await clear();
  await page.evaluate(() => { window.__fc.G.heroBusy = true; });
  const doors = ['to_living', 'to_meeting_a', 'to_reception', 'to_meeting_b'];
  for (const id of doors) {
    await clear();
    const r = await page.evaluate(async (id) => {
      const G = window.__fc.G; const s = G.state; const d = window.__fc.rooms.main_arena.doors.find((x) => x.id === id);
      G.interact({ kind: 'door', door: d });
      await new Promise((r) => setTimeout(r, 400));
      const t = [...document.querySelectorAll('.toast')].map((e) => e.textContent).join(' ');
      return { room: s.actors.hero.pos.room, toast: t };
    }, id);
    check(`扉 ${id}：通れず、理由が出る`, r.room === 'main_arena' && /出られない|使えない/.test(r.toast), JSON.stringify(r));
    // 同じ文のトーストは出ている間は重ねて出ないので、消えるまで待つ
    await page.waitForTimeout(4200);
  }
  await page.evaluate(() => { window.__fc.G.heroBusy = false; });
  if (!process.env.SKIP_TALK) {
  // 話しかける：2 人で話す（自室へ歩く）は出さない
  const npc = await page.evaluate(() => { const s = window.__fc.G.state; return Object.keys(s.actors).find((x) => x !== 'hero' && s.actors[x].alive); });
  await clear();
  await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id); }, npc); await page.waitForTimeout(1200);
  for (let i = 0; i < 6 && !(await page.locator('.talk-menu').count()); i++) { await page.locator('.dlg-box').first().tap().catch(() => {}); await tapIf(/^(次へ|OK)$/); await page.waitForTimeout(400); }
  await shot('wait_talk');
  const cmds = await page.locator('.talk-menu button').allInnerTexts().catch(() => []);
  check('会話のコマンドに「2人で話す」が無い（話をするはある）', cmds.some((c) => c.includes('話をする')) && !cmds.some((c) => c.includes('2人で話す') || c.includes('2 人で話す')), cmds.join('/'));
  const paused = await page.evaluate(async () => { const a = window.__fc.G.state.phaseLeft; await new Promise((r) => setTimeout(r, 1200)); return a === window.__fc.G.state.phaseLeft; });
  check('会話の間は時計が止まる', paused);
  await tapIf(/^会話を終える$/); await page.waitForTimeout(600);
  }
  // NPC はしばらく動いても、ホールから出ない（開発版の時間の速さで 30 分を進める）
  await page.evaluate(() => { window.__fc.G.meta.settings.timeScale = 1; });
  await page.waitForTimeout(6000);
  g = await gs();
  check('6 秒たっても全員ホールの中', g.rooms.length === 1 && g.rooms[0] === 'main_arena', JSON.stringify(g.rooms));
  await shot('wait_later');
  // 準備できた → 集合 → 競技の紹介
  await clear();
  check('札の文が 1 行に収まる（切れない）', await page.evaluate(() => { const e = document.querySelector('.gather-panel .gather-dest'); return !!e && e.scrollWidth <= e.clientWidth + 1; }));
  // NPC が次々に話しかけに来るので、片付けてから話しかけられない状態にして押す
  await clear();
  await page.evaluate(() => { window.__fc.G.heroBusy = true; });
  for (let i = 0; i < 20; i++) { g = await gs(); if (g && g.phase !== 'morning') break; await clear(); await tapIf(/^準備できた$/); await page.waitForTimeout(600); }
  await page.evaluate(() => { window.__fc.G.heroBusy = false; });
  check('「準備できた」で待機を終え、集合へ進む', g.phase === 'gather' || g.phase === 'rules', JSON.stringify(g));
  check('待機の印は消える', g.wait === null, String(g.wait));
  await page.waitForTimeout(2500);
  await shot('after_wait');
  for (let i = 0; i < 40; i++) { g = await gs(); if (g.phase === 'rules' || g.phase === 'strategy' || g.phase === 'main') break; await page.locator('.dlg-box').first().tap().catch(() => {}); await tapIf(/^(次へ|OK|閉じる)$/); await page.waitForTimeout(400); }
  await shot('rules');
  check('集合の後、メインマッチのルール説明へ', ['rules', 'strategy', 'main'].includes(g.phase), g.phase);

  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`\n${res.filter(Boolean).length}/${res.length} 項目`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
