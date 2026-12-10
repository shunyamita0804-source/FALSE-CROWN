// インサイトのラウンドごとの回答と「第◯お題・第◯ラウンド」の帯（2026-12-10 本人）を画面で確かめる（Playwright の iPhone 横画面相当。実機ではない）。
// 赤・青を正解、緑を外れで 1 ラウンド目に回答 → 赤・青は確定、緑だけが残る → 締切で 2 ラウンド目の帯（残り：緑）。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-rounds.cjs [保存先]
const { chromium, devices } = require('playwright');
const BANK = require('../src/data/cin_questions.json');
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
  // ① お題の始まり：第1お題・第1ラウンドの帯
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
  // ③ 赤・青を正解、緑を外れで暫定にして、1 ラウンド目に回答（主人公＋仲間 2 人）
  const ans = (l) => BANK.ja.find((q) => q.id === s0.qs[s0.qi * 3 + l]).answer;
  const wrong = 'まちがいのこたえ';
  const r = await page.evaluate(({ a0, a1, wrong }) => {
    const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); const mates = tm.members.filter((m) => m !== 'hero');
    const log = [];
    for (const [lane, text] of [[0, a0], [1, a1], [2, wrong]]) {
      window.__fcSubmit({ t: 'propose', text, conf: 2, lane });
      const c = tm.cands.find((x) => x.lane === lane && x.text === text && !x.out);
      if (!c) { log.push(`no cand ${lane}`); continue; }
      for (const m of mates.slice(0, 2)) { s.acts = {}; log.push(window.__fcNpc(m, { t: 'support', cid: c.id, conf: 2, lane })); }
    }
    const picks = tm.lanes.map((l) => l.pick?.text ?? null);
    window.__fcSubmit({ t: 'final' });
    for (const m of mates.slice(0, 2)) { s.acts = {}; window.__fcNpc(m, { t: 'final' }); }
    return { picks, lanes: tm.lanes.map((l) => ({ st: l.status, pts: l.pts, miss: l.miss ?? [] })), sent: tm.sent, stage: s.stage, log };
  }, { a0: ans(0), a1: ans(1), wrong });
  check('赤・青は○で確定、緑だけが残る（×の言葉は記録）', r.lanes[0].st === 'solved' && r.lanes[1].st === 'solved' && r.lanes[2].st === 'solving' && r.lanes[2].miss[0] === wrong, JSON.stringify(r));
  // 結果の板
  let card = null;
  for (let t = 0; t < 4000 && !card; t += 200) { card = await page.evaluate(() => document.querySelector('.cin-pop-res-card')?.textContent ?? null); if (!card) await page.waitForTimeout(200); }
  if (card) { await page.waitForTimeout(600); await shot('02_round1_result'); }
  check('ラウンドの結果の板（第1ラウンド、緑は次のラウンドでもう一度）', card && card.includes('第1ラウンド') && card.includes('次のラウンドでもう一度'), JSON.stringify(card));
  await page.evaluate(() => document.querySelector('.cin-pop')?.click());
  await page.waitForTimeout(1200);
  if (!(await page.locator('.cin-chat').isVisible().catch(() => false))) await tapIf(/^相談の画面を開く$/);
  await page.waitForTimeout(800);
  const chat = await page.evaluate(() => [...document.querySelectorAll('.cin-chat > *')].map((e) => e.textContent).join('\n'));
  check('チャットに回答の結果の 1 行', /第1ラウンドの回答：.*○.*×/.test(chat), chat.split('\n').filter((x) => x.includes('ラウンドの回答')).join(' | '));
  const btn = await page.evaluate(() => document.querySelector('.cin-final-btn')?.textContent ?? null);
  check('回答のボタンは「回答済み（第2ラウンドで続き）」', btn && btn.includes('回答済み'), JSON.stringify(btn));
  const tab = await page.evaluate(() => [...document.querySelectorAll('.cin-ltab')].map((e) => e.textContent));
  check('答えのタブ：赤・青は○、緑は×の言葉', tab.length === 3 && tab[0].includes('○') && tab[1].includes('○') && (tab[2].includes(wrong) || tab[2].includes('いまここ')), JSON.stringify(tab));
  await shot('03_after_round1');
  // ④ 締切 → 2 ラウンド目の帯（残り：緑）
  await page.evaluate(() => { window.__fcSlot.stageLeft = 400; });
  const b2 = await waitBanner(12000);
  if (b2) { await page.waitForTimeout(250); await shot('04_banner_r2'); }
  check('2 ラウンド目の帯（ヒント2つ目・残り：緑）', b2 && b2.includes('第2ラウンド') && b2.includes('緑'), JSON.stringify(b2));
  const s2 = await st();
  check('ラウンドが進んだ', s2.stage === 2, JSON.stringify({ stage: s2.stage, phase: s2.phase }));
  // ⑤ 緑の帯は大きく、横画面に収まる
  const box = await page.evaluate(() => { const e = document.querySelector('.cin-banner-r'); if (!e) return null; const r = e.getBoundingClientRect(); return { h: Math.round(r.height), fs: getComputedStyle(e).fontSize, w: Math.round(r.width), vw: innerWidth }; });
  check('帯の文字は大きく、画面に収まる', !box || (parseFloat(box.fs) >= 36 && box.w <= box.vw), JSON.stringify(box));
  check('ページのエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await b.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
