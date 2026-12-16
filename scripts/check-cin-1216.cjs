// インサイト 2026-12-16 本人の決定を画面で確かめる（Playwright の iPhone 横画面相当。実機ではない）。
// ① 個別チャットのボタンが無い ② 最初の案が出るまで仲間がつぶやく（「範囲広いよね」「ん〜〇〇かなあ」）
// ③ 別チームの人と会って「教える」→ 答えの色 → 自分の案、が記録される ④ 預かった話を聞く会話は、タップで次の台詞へ
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-1216.cjs [保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const b = await chromium.launch(); const ctx = await b.newContext({ ...devices['iPhone 13 landscape'] }); const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fcSlot; if (!s || s.id !== 'cin') return null; const x = s.state; return { phase: x.phase, qi: x.qi, stage: x.stage, hero: x.team.hero || null, qs: x.qs }; });
  const waitBanner = async (ms) => { for (let t = 0; t < ms; t += 100) { const tx = await page.evaluate(() => document.querySelector('.cin-banner')?.textContent ?? null); if (tx) return tx; await page.waitForTimeout(100); } return null; };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(400);
    const s = await st();
    if (!s) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (s.phase === 'brief') { await tapIf(/^始める$/); continue; }
    if (s.phase === 'prep' || s.phase === 'plan' || s.phase === 'break') { await page.evaluate(() => { document.querySelector('.cin-shot-layer')?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); const s = window.__fcSlot.state; for (const p of s.players) { if (!s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } s.ready[p] = true; } }); await page.evaluate(() => window.__fcSubmit?.({ t: 'unready' })); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
    if (s.phase === 'answer') break;
  }
  for (let i = 0; i < 10; i++) { const open = await page.evaluate(() => { const e = document.querySelector('.cin-shot-layer'); e?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true })); return !!e; }); if (!open && i > 2) break; await page.waitForTimeout(300); }
  const b1 = await waitBanner(15000);
  if (b1) { await page.waitForTimeout(250); await shot('01_banner_q1_r1'); }
  check('お題の始まりに「第1お題・第1ラウンド」の帯が出る', b1 && b1.includes('第1お題') && b1.includes('第1ラウンド'), JSON.stringify(b1));
  const pe = await page.evaluate(() => getComputedStyle(document.querySelector('.cin-banner') ?? document.body).pointerEvents);
  check('帯は押せない（操作の邪魔をしない）', pe === 'none', pe);
  await page.waitForTimeout(3000);
  check('帯は 3 秒ほどで消える', !(await page.evaluate(() => !!document.querySelector('.cin-banner'))));
  // ② 会議室で相談の画面を開く
  const s0 = await st();
  const room = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[s0.hero];
  for (let k = 0; k < 6; k++) {
    if (await page.locator('.cin-chat').isVisible().catch(() => false)) break;
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== rid) sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, room);
    await page.waitForTimeout(1500);
    await page.evaluate((rid) => { const { G, sim } = window.__fc; if (!G.state.actors.hero.seat) for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, room);
    await page.waitForTimeout(900);
    if (!(await page.locator('.cin-chat').isVisible().catch(() => false))) await tapIf(/^相談の画面を開く$/);
    await page.waitForTimeout(500);
  }
  check('相談の画面が開く', await page.locator('.cin-chat').isVisible().catch(() => false));
  // ① 個別チャットのボタンが無い
  const pmBtn = await page.getByRole('button', { name: /個別|チャット/ }).count();
  check('個別チャットのボタンが無い', pmBtn === 0, String(pmBtn));
  // ② 連想の話の後、最初の案が出るまでのつぶやき（実時間で待つ）
  const lane = await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); return tm.cur ?? 0; });
  let firstCand = null; let texts = [];
  for (let t = 0; t < 150; t++) {
    await page.waitForTimeout(1000);
    const r = await page.evaluate((ln) => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); return { c: tm.cands.filter((c) => c.lane === ln).length, msgs: [...document.querySelectorAll('.cin-msg:not(.me) .cin-bub')].map((e) => e.textContent) }; }, lane);
    texts = r.msgs;
    if (r.c && firstCand === null) { firstCand = r.msgs.length; break; }
  }
  await shot('01_murmur');
  const mm = /範囲|多すぎ|いくらでも|そこから|かなあ|かしら|浮か|気がする|様子見|そのへん|そのあたり|どっちが近い|どちらが近い|どう思|なくはない|しかも|ところもありそう|絞りにくい|そろそろ|どう見る|少し高い|決め手|根拠が|勘|系統|気配|読みよう|詰める|急ぐまい|引っかかる|ピンと|なんとなく|ありそう|線は|線が|母数|条件を満たし/;
  const hits = texts.filter((x) => mm.test(x));
  console.log('--- 最初の案までの会議室の話（' + texts.length + '行）'); for (const x of texts) console.log('   ', x);
  check('最初の案が出るまでに、つぶやきが 3 行以上ある', hits.length >= 3, `${hits.length} 行`);
  // ③ 主人公が確信 3 で案を出す → 会議室を出て、別チームの人と会い「教える」
  const info = await page.evaluate((ln) => { const s = window.__fcSlot.state; const q = window.__fcSubmit; q({ t: 'propose', text: 'てすとのこたえ', conf: 3, lane: ln }); const o = s.players.find((p) => p !== 'hero' && s.team[p] && s.team[p] !== s.team.hero); return { o }; }, lane);
  await page.keyboard.press('Escape').catch(() => {});
  await tapIf(/^(閉じる|×)$/);
  await page.waitForTimeout(500);
  await page.evaluate((o) => { const { G, sim } = window.__fc; const s = G.state; const hall = 'main_arena'; sim.placeIn(s, 'hero', hall, { x: 10, y: 10 }); sim.placeIn(s, o, hall, { x: 11, y: 10 }); s.actors.hero.seat = null; }, info.o);
  await page.waitForTimeout(800);
  // 会議室を出る時に仲間に行き先を聞かれたら答える
  for (let i = 0; i < 3; i++) { if (await tapIf(/^(別のチームの様子を見てくる|ないしょ)/)) await page.waitForTimeout(700); }
  await page.evaluate((o) => { const { G, sim } = window.__fc; sim.placeIn(G.state, o, 'main_arena', { x: 11, y: 10 }); }, info.o);
  await page.waitForTimeout(300);
  await page.evaluate((o) => window.__fc.G.interact({ kind: 'npc', id: o }), info.o);
  await page.waitForTimeout(900);
  await shot('02_talk_menu');
  // 先に何か言われたら、タップで送る
  for (let i = 0; i < 6; i++) { if (await page.locator('.dlg-tapnext').isVisible().catch(() => false)) { await page.locator('.dlg-box').tap().catch(() => {}); await page.waitForTimeout(400); } }
  await tapIf(/伝える$/); await page.waitForTimeout(400);
  const give = (await tapIf(/^教える/)) || (await page.getByText(/の答え/).count()) > 0;
  check('別チームの人との会話に「教える」がある', give);
  await page.waitForTimeout(500);
  await shot('03_give_lane');
  const laneNames = ['赤', '青', '緑'];
  await tapIf(new RegExp('^' + laneNames[lane] + 'の答え'));
  await page.waitForTimeout(500);
  await shot('04_give_opts');
  const think = await tapIf(/^答えは「てすとのこたえ」だと思う/);
  check('自分が確信 3 で出した案を「だと思う」で渡せる', think);
  await page.waitForTimeout(600);
  await shot('05_give_reply');
  const tip = await page.evaluate((o) => window.__fcSlot.state.tips.find((x) => x.from === 'hero' && x.to === o) ?? null, info.o);
  check('渡した答えが、その答えの色で記録される（当てていないので sure なし）', tip && tip.lane === lane && !tip.sure, JSON.stringify(tip));
  // ④ 別チームの人がヒントを預けて呼び出す → 話を聞く台詞はタップで送る
  const o2 = await page.evaluate((o) => { const s = window.__fcSlot.state; return s.players.find((p) => p !== 'hero' && p !== o && s.team[p] && s.team[p] !== s.team.hero); }, info.o);
  for (let i = 0; i < 4; i++) { await tapIf(/^(閉じる|やめる|戻る)$/); await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(300); }
  const held = await page.evaluate((o2) => { const s = window.__fcSlot.state; const ok = window.__fcNpc(o2, { t: 'xhint', to: 'hero', text: 'まるい', lane: 0 }); return { ok, held: (s.xhints ?? []).some((x) => x.from === o2 && x.to === 'hero' && x.held) }; }, o2);
  if (held.held) {
    await page.evaluate((o2) => { const { G, sim } = window.__fc; sim.placeIn(G.state, o2, 'main_arena', { x: 9, y: 10 }); }, o2);
    await page.waitForTimeout(600);
    await page.evaluate((o2) => window.__fc.G.interact({ kind: 'npc', id: o2 }), o2);
    await page.waitForTimeout(900);
    await tapIf(/聞く$/); await page.waitForTimeout(400);
    await tapIf(/^話を聞く/);
    let saw = false;
    for (let t = 0; t < 30 && !saw; t++) { await page.waitForTimeout(200); saw = await page.locator('.dlg-tapnext').isVisible().catch(() => false); }
    await shot('06_tapnext');
    const txt1 = await page.locator('.dlg-box').textContent().catch(() => '');
    await page.waitForTimeout(2500);
    const txt2 = await page.locator('.dlg-box').textContent().catch(() => '');
    check('預かった話の台詞は、待っても勝手に進まない（▼ が出てタップ待ち）', saw && txt1 === txt2, txt1?.slice(0, 40));
    await page.locator('.dlg-box').tap().catch(() => {});
    await page.waitForTimeout(500);
    const txt3 = await page.locator('.dlg-box').textContent().catch(() => '');
    check('タップすると次へ進む', txt3 !== txt1, txt3?.slice(0, 40));
  } else check('ヒントを預けて呼び出す準備', false, JSON.stringify(held));
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  await b.close();
  const bad = res.filter((x) => !x).length;
  console.log(bad ? `${bad} 件 NG` : 'すべて OK');
  process.exit(bad ? 1 : 0);
})();
