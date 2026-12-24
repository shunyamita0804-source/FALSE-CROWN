// インサイト 2026-12-23 本人「いま何問目の何ラウンドで次は何か・答えの開示はどこに居ればよいか・話の途中で開示される・分け合いが大画面にならない」の流れを画面で確かめる
// （Playwright の iPhone 横画面相当。実機ではない）。
// ① ホールの「全体の順位」「チーム」は右下の行動ボタンの左に横並び ② 順位の「組む」の印はチームの札の右、点は右端でそろう
// ③ ホールで話している途中に時間が来ても、全員が会議室に集まってから 3 チームの開示 ④ 分け合いは全画面、開いてから 35 秒 ⑤ 次の案内 ⑥ 正解の発表→休憩
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-cin-flow-1223.cjs [保存先]（IPHONE=1 で 932×430、NOTCH=1 で左右 59px・下 21px の余白）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const BANK = require('../src/data/cin_questions.json');
setTimeout(() => { console.log('FAIL 時間切れ'); process.exit(1); }, 240_000);
(async () => {
  const out = process.argv[2] || null;
  const big = !!process.env.IPHONE;
  const b = await chromium.launch();
  const ctx = process.env.STORE ? await newPhoneContext(b) : await b.newContext({ viewport: big ? { width: 932, height: 430 } : { width: 844, height: 390 }, deviceScaleFactor: Number(process.env.DPR || 1), hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const tag = `${big ? '932' : '844'}${process.env.NOTCH ? 'n' : ''}`;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${tag}_${n}.png` }); };
  const tapIf = async (re) => { const x = page.getByRole('button', { name: re }); const n = await x.count(); for (let i = 0; i < n; i++) { const v = x.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap({ timeout: 1500 }).catch(() => {}); return true; } } return false; };
  const S = (f, a) => page.evaluate(([src, arg]) => new Function('s', 'a', 'slot', `return (${src})(s, a, slot)`)(window.__fcSlot.state, arg, window.__fcSlot), [f.toString(), a]);
  const until = async (sel, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await page.locator(sel).first().isVisible().catch(() => false)) return true; await page.waitForTimeout(120); } return false; };
  /** 画面の外へ出ている・切れている文字（全画面の中） */
  const clipped = () => page.evaluate((SAFE) => [...document.querySelectorAll('.cnf .cnf-frame *')].filter((e) => { if (e.closest('.cnf-sp-chat, .cnf-sp-log')) return false; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.left < SAFE - 1 || r.top < -1 || r.right > innerWidth - SAFE + 1 || r.bottom > innerHeight + 1); }).map((e) => `${e.className}:${(e.textContent || '').slice(0, 14)}`).slice(0, 5), process.env.NOTCH ? 59 : 0);
  const over = () => page.evaluate(() => [...document.querySelectorAll('.cnf-word, .cnf-col small, .cnf-note span, .cnf-truth span, .cnf .btn, .cnf-rk .nm, .cnf-sp-rule span, .cnf-sp-rule small')].filter((e) => e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline').map((e) => `${e.className}:${e.textContent.slice(0, 16)}`).slice(0, 5));

  // ホーム画面のアイコンから開いた時の表示（全画面・ノッチの余白）を模す。実機の iPhone ではない
  if (process.env.NOTCH) {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'standalone', { get: () => true }); });
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { left: 59, right: 59, bottom: 21, top: 0 } });
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'display-mode', value: 'standalone' }] });
  }
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
  if (process.env.NOTCH) console.log('   余白', await page.evaluate(() => { const st = document.getElementById('ui').style; return ['left', 'right', 'bottom'].map((k) => st.getPropertyValue(`--safe-${k}`)).join(' '); }));
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(300);
  await page.getByRole('button', { name: '新クラウン・インサイト（受付のくじから）' }).tap();
  for (let i = 0; i < 200; i++) {
    await page.waitForTimeout(250);
    const ph = await page.evaluate(() => (window.__fcSlot?.id === 'cin' ? window.__fcSlot.state.phase : null));
    if (!ph) { await tapIf(/^(説明を飛ばす|ルールを確認した|本番へ|競技を始める|始める|ホールへ|次へ|OK|閉じる|わかった)/); continue; }
    if (ph === 'brief') { await tapIf(/^始める$/); continue; }
    if (ph === 'prep') { await page.evaluate(() => { const s = window.__fcSlot.state; for (const p of s.players) if (p !== 'hero' && !s.team[p]) { const id = s.deck.shift(); s.team[p] = id; s.teams.find((x) => x.id === id).members.push(p); } window.__fcSubmit?.({ t: 'draw' }); }); continue; }
    if (ph === 'plan') { if (await page.locator('.cin-pop').isVisible().catch(() => false)) { await page.waitForTimeout(700); await shot('00_teams'); await page.locator('.cin-pop').tap().catch(() => {}); continue; }
      const other = await S((s) => s.players.find((p) => p !== 'hero' && s.team[p] !== s.team.hero));
      await S((s, a) => { if (!s.deals.some((d) => d.a === 'hero' || d.b === 'hero')) s.deals.push({ a: 'hero', b: a, kind: 'share', q: 0 }); for (const p of s.players) s.ready[p] = p !== 'hero'; }, other); await page.evaluate(() => window.__fcSubmit?.({ t: 'ready' })); continue; }
    if (ph === 'answer') break;
  }
  check('⑤ 新しいお題の案内（第1お題・第1ラウンド）が出る', await until('.cnf-nx', 8000));
  await page.waitForTimeout(900); await shot('01_card'); check('   はみ出しなし', !(await clipped()).length, JSON.stringify(await clipped()));
  await page.locator('.cnf-nx').tap().catch(() => {}); await page.waitForTimeout(700);
  await S((s) => { if (!s.deals.some((d) => d.a === 'hero' || d.b === 'hero')) s.deals.push({ a: 'hero', b: s.players.find((p) => p !== 'hero' && s.team[p] !== s.team.hero), kind: 'share', q: 0 }); });
  // ① ボタンの位置
  const box = (sel) => page.evaluate((q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; }, sel);
  const rk = await box('.cin-rank-btn'), tb = await box('.cin-team-btn'), act = await box('.act-btn, .touch-act, .action-btn');
  check('① 2 つのボタンは下の段に横並び（横長）', rk && tb && Math.abs(rk.t - tb.t) < 2 && rk.t > (big ? 430 : 390) * 0.7 && rk.w > rk.h * 1.8, JSON.stringify({ rk, tb, act }));
  await shot('02_hall');
  await page.locator('.cin-rank-btn').tap(); await page.waitForTimeout(500);
  const pts = await page.evaluate(() => { const by = {}; for (const e of document.querySelectorAll('.cin-big-dlg .cin-spt')) { const r = e.getBoundingClientRect(); const c = Math.round(e.closest('.cin-srow').getBoundingClientRect().left); (by[c] ??= new Set()).add(Math.round(r.right)); } const d = document.querySelector('.cin-big-dlg .cin-sdeal'); const p = d?.previousElementSibling?.className; const row = document.querySelector('.cin-big-dlg .cin-srow.mine'); return { cols: Object.values(by).map((x) => [...x]), after: p, gap: row.getBoundingClientRect().right - row.querySelector('.cin-spt').getBoundingClientRect().right }; });
  check('② 点の右端がそろう・印はチームの札の右・光る枠との間がある', pts.cols.every((x) => x.length === 1) && pts.after === 'cin-tm' && pts.gap >= 4, JSON.stringify(pts));
  await shot('03_rank'); await tapIf(/^閉じる$/); await page.waitForTimeout(300);

  const answers = (await S((s) => s.qs.slice(0, 3))).map((id) => { const f = (o) => { if (!o || typeof o !== 'object') return null; if (o.id === id && o.answer) return o.answer; for (const v of Object.values(o)) { const r = f(v); if (r) return r; } return null; }; return f(BANK); });
  console.log('   答え', answers);
  /** 各チームの暫定の答えを決める（画面の外から。ok＝正解・ng＝違う答え・null＝まだ） */
  const picks = (plan) => S((s, a) => { for (const [id, xs] of Object.entries(a.plan)) { const tm = s.teams.find((x) => x.id === id); xs.forEach((k, l) => { if (!k || tm.lanes[l].status !== 'solving') return; const text = k === 'ok' ? a.ans[l] : 'ん'.repeat([...a.ans[l]].length); const by = tm.members.filter((m) => m !== 'hero')[l % 3]; const c = { id: 900 + tm.cands.length + 10 * l, lane: l, text, by, conf: 3, stage: s.stage, support: Object.fromEntries(tm.members.filter((m) => m !== 'hero').map((m) => [m, 3])), objections: k === 'ok' && l === 0 ? [{ who: 'hero', reason: 'hint' }] : [] }; tm.cands.push(c); tm.lanes[l].pick = { cid: c.id, stage: s.stage }; }); } }, { plan, ans: answers });
  await S((s) => { if (!s.deals.some((d) => d.a === 'hero' || d.b === 'hero')) s.deals.push({ a: 'hero', b: s.players.find((p) => p !== 'hero' && s.team[p] !== s.team.hero), kind: 'share', q: 0 }); });
  const my = await S((s) => s.team.hero), others = ['A', 'B', 'C'].filter((x) => x !== my);

  const part = process.env.PART || 'all'; // PART=reveal（③）・split（④）・end（⑥）。別々の画面で同時に回せる
  // ③ ホールで話している途中に締切
  if (part === 'all' || part === 'reveal') {
  await S((s, a, slot) => { slot.stageLeft = 31_000; }); await page.waitForTimeout(1600);
  const t30 = await page.evaluate(() => document.querySelector('#toasts')?.textContent ?? ''); check('③ 30 秒前の知らせ', /30秒/.test(t30), t30.slice(0, 60)); await shot('04_soon30');
  await picks({ [my]: ['ok', 'ng', null], [others[0]]: ['ok', null, null], [others[1]]: ['ng', 'ok', null] });
  const npc = await S((s) => s.players.find((p) => p !== 'hero' && s.team[p] !== s.team.hero));
  await page.evaluate((id) => { const { G, sim, talk } = window.__fc; const p = G.state.actors.hero.pos; const a = G.state.actors[id]; if (a.seat) sim.standAll?.(G.state); sim.placeIn(G.state, id, 'main_arena', { x: p.x + 1, y: p.y }); void talk(id, { match: window.__fcSlot }); }, npc);
  await page.waitForTimeout(900); await shot('05_talking');
  await S((s, a, slot) => { slot.stageLeft = 1200; });
  check('③ 開示の全画面が出る', await until('.cnf-rv', 15000));
  const where = await page.evaluate(() => { const { G } = window.__fc; const s = window.__fcSlot.state; const m = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }; return s.players.filter((p) => G.state.actors[p].pos.room !== m[s.team[p]] || !G.state.actors[p].seat); });
  check('③ 全員が自分の会議室の席にいる', where.length === 0, JSON.stringify(where));
  check('③ 会話の画面は残っていない', !(await page.locator('.dlg-box').isVisible().catch(() => false)));
  await page.waitForTimeout(2600); await shot('06_reveal_mid');
  await until('.cnf-rv .cnf-next', 40000); await shot('07_reveal_end');
  check('③ 開示：はみ出し・文字切れなし', !(await clipped()).length && !(await over()).length, JSON.stringify([await clipped(), await over()]));
  const sum = await page.evaluate(() => [...document.querySelectorAll('.cnf-team')].map((e) => e.innerText.replace(/\s+/g, ' '))); console.log('   ', sum);
  await page.locator('.cnf-next').tap(); check('⑤ 次は第2ラウンドの案内', await until('.cnf-nx', 4000) && /第2ラウンド/.test(await page.locator('.cnf-nx').innerText())); await page.waitForTimeout(700); await shot('08_card2');
  await page.locator('.cnf-nx').tap().catch(() => {}); await page.waitForTimeout(1200); await shot('09_room2');
  const tm2 = await page.evaluate(() => document.querySelector('.hud, .match-head')?.innerText?.replace(/\s+/g, ' ') ?? ''); console.log('    帯:', tm2.slice(0, 120));
  }

  // ④ 自分のチームが先に全部当てる → 会議室で結果 → 分け合い
  if (part === 'all' || part === 'split') {
  if (part === 'split') { await page.evaluate(() => { const { G, sim } = window.__fc; const r = { A: 'meeting_a', B: 'meeting_b', C: 'meeting_c' }[window.__fcSlot.state.team.hero]; sim.placeIn(G.state, 'hero', r, { x: 6, y: 8 }); }); await page.waitForTimeout(1500); }
  await picks({ [my]: [part === 'split' ? 'ok' : null, 'ok', 'ok'] });
  await S((s) => { const tm = s.teams.find((x) => x.members.includes('hero')); tm.final = {}; });
  await page.evaluate(() => { const s = window.__fcSlot.state; const tm = s.teams.find((x) => x.members.includes('hero')); for (const m of tm.members.filter((x) => x !== 'hero')) window.__fcNpc(m, { t: 'final' }); });
  check('④ 会議室で自分のチームの結果', await until('.cnf-rv.solo', 6000)); await page.waitForTimeout(500);
  const left0 = await S((s, a, slot) => slot.stageLeft); await until('.cnf-rv .cnf-next', 30000); await shot('10_mine');
  check('   開示の間、競技の時計は止まる', (await S((s, a, slot) => slot.stageLeft)) === left0);
  await page.locator('.cnf-next').tap(); check('④ 分け合いの全画面', await until('.cnf-sp', 4000));
  await page.waitForTimeout(700); const sec = Number(await page.locator('.cnf-sp-time').innerText()); check('④ 開いてから 35 秒', sec >= 33 && sec <= 35, String(sec)); await shot('11_split_open');
  await page.waitForTimeout(7500); await shot('12_split_offer');
  check('④ 分け合い：はみ出し・文字切れなし', !(await clipped()).length && !(await over()).length, JSON.stringify([await clipped(), await over()]));
  await tapIf(/^自分の案を出す$/); await page.waitForTimeout(400); await shot('13_split_edit');
  const steps = await page.evaluate(() => [...document.querySelectorAll('.cnf-step')].map((e) => { const r = e.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return r.bottom <= innerHeight && r.height >= 40 && (hit === e || e.contains(hit)); })); check('④ ＋−が押せる大きさで見える', steps.length === 8 && steps.every(Boolean), JSON.stringify(steps));
  const n0 = await page.locator('.cnf-col-n').allInnerTexts(); await page.locator('.cnf-col').nth(1).locator('.cnf-step').first().tap(); await page.locator('.cnf-col').nth(0).locator('.cnf-step').nth(1).tap(); await page.waitForTimeout(200); const n1 = await page.locator('.cnf-col-n').allInnerTexts(); check('④ 指で点を動かせる', n0.join() !== n1.join(), `${n0} → ${n1}`);
  await tapIf(/^この案を出す$/); let done = false; for (let i = 0; i < 12 && !done; i++) { done = await until('.cnf-res', 3500); if (!done && i === 1) await shot('14_split_log'); if (!done) await tapIf(/^賛成$/); } check('④ 結果の画面', done); await until('.cnf-res .cnf-next', 8000); await shot('14_split_done'); console.log('   ', (await page.locator('.cnf-res').innerText()).replace(/\s+/g, ' '));
  check('④ 結果：はみ出しなし', !(await clipped()).length, JSON.stringify(await clipped())); await page.locator('.cnf-res .cnf-next').tap(); await page.waitForTimeout(700); await shot('15_after');
  }

  // ⑥ お題の終わり：最後のラウンドへ飛ばして締める。仲間の嘘・組んだ相手の違う答えも置く
  if (part === 'all' || part === 'end') {
  if (part === 'end') await picks({ [my]: ['ok', 'ng', null], [others[0]]: ['ok', 'ok', 'ok'], [others[1]]: ['ng', 'ok', null] });
  await S((s, a, slot) => { const mate = s.teams.find((x) => x.members.includes('hero')).members.find((m) => m !== 'hero'); const d0 = s.deals.find((x) => x.a === 'hero' || x.b === 'hero'); const d = d0.a === 'hero' ? d0.b : d0.a; s.reports.push({ q: 0, stage: 1, lane: 0, who: mate, team: s.team.hero, text: 'でたらめな言葉', truth: null, src: s.team.hero }); s.tips.push({ q: 0, stage: 1, lane: 1, from: d, to: 'hero', text: 'ちがうこたえ', sure: true, at: 'call' }); s.stage = 3; });
  await page.evaluate(() => window.__fcRender?.()); await page.waitForTimeout(500); await S((s, a, slot) => { slot.stageLeft = 900; });
  check('⑥ 最終ラウンドの開示', await until('.cnf-rv.last', 15000), JSON.stringify(await S((s, a, slot) => ({ ph: s.phase, st: s.stage, show: s.show, left: slot.stageLeft, teams: s.teams.map((x) => x.status) })))); await page.locator('.cnf-rv').tap(); await until('.cnf-rv .cnf-next', 15000); await shot('16_last'); await page.locator('.cnf-rv .cnf-next').tap();
  let an = false; for (let i = 0; i < 16 && !an; i++) { an = await until('.cnf-an', 2500); if (!an) { await tapIf(/^賛成$/); await tapIf(/^次へ/); } } check('⑥ 正解の発表', an); await page.waitForTimeout(3300); await shot('17_answer_mid'); await until('.cnf-an .cnf-next', 40000); await shot('18_answer'); check('   はみ出しなし', !(await clipped()).length && !(await over()).length, JSON.stringify([await clipped(), await over()]));
  await page.locator('.cnf-an .cnf-next').tap(); await until('.cnf-truth.open', 5000); await page.locator('.cnf-an').tap({ position: { x: 20, y: 20 } }); await until('.cnf-an .cnf-next', 20000); await shot('19_truth'); check('   はみ出しなし', !(await clipped()).length && !(await over()).length, JSON.stringify([await clipped(), await over()]));
  await page.locator('.cnf-an .cnf-next').tap(); await until('.cnf-rks', 5000); await until('.cnf-an .cnf-next', 20000); await page.waitForTimeout(300); await shot('20_ranks'); check('   はみ出しなし', !(await clipped()).length && !(await over()).length, JSON.stringify([await clipped(), await over()]));
  await page.locator('.cnf-an .cnf-next').tap(); await page.waitForTimeout(1800); await shot('21_break'); check('⑥ 休憩へ進む', (await S((s) => s.phase)) === 'break');
  }
  check('画面のエラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  await b.close(); process.exit(0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
