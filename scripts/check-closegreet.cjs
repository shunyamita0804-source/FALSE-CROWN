// 仲良し段のあいさつ（2026-12-03 本人の決定）：友好度 40 で入り、30 を下回ったら戻る。
// ふつう段の最初のあいさつは、字幕を鳴る声の文にそろえる。会話を終えると別れ際の一言が頭の上に出る。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-closegreet.cjs [スクリーンショットの保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const K = 'npc_03_kurose';
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  const setup = (f) => page.evaluate(([K, f]) => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 400000; for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== K) { sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; } } const h = s.actors.hero; h.step = undefined; h.path = []; sim.placeIn(s, 'hero', 'living_hallway', { x: 6, y: 5 }); h.pos.dir = 'right'; sim.placeIn(s, K, 'living_hallway', { x: 7, y: 5 }); s.actors[K].busyUntil = 0; s.actors[K].alive = true; const r = s.actors[K].rel.hero; r.wary = 5; r.hostility = 0; s.friend[K] = f; }, [K, f]);
  const talk = async () => { await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(700); return (await page.locator('.dlg-text').innerText().catch(() => '')).trim(); };
  const leave = async () => { await page.getByRole('button', { name: '会話を終える', exact: true }).last().tap(); await page.waitForTimeout(300); return page.evaluate((K) => window.__fc.G.state.actors[K].bubble?.text ?? '', K); };
  await page.evaluate(() => { const S = window.__fc.Sound; const orig = S.voice.bind(S); window.__voices = []; S.voice = (url, ...a) => { window.__voices.push(url); return orig(url, ...a); }; });
  const lastVoice = () => page.evaluate(() => window.__voices[window.__voices.length - 1] ?? '');
  // 朝（DAY1 の朝・生活棟）：朝のあいさつは録音済みの台詞ごとの声が鳴る
  await setup(20);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const phase0 = await page.evaluate(() => window.__fc.G.state.phase);
  const m1 = await talk();
  const v1 = await lastVoice();
  check('朝のあいさつ：録音済みの声が鳴る', phase0 !== 'morning' || (/今日の髪|朝の光|寝ぐせ/.test(m1) && v1.includes('npc_03_kurose/lines/')), `${phase0} ${m1} ${v1}`);
  await shot('morning_greet');
  await leave();
  // 仲良し段の朝のあいさつ（エミリー）
  await page.evaluate(() => { const s = window.__fc.G.state; s.friend.npc_09_asahina = 45; const { sim } = window.__fc; sim.placeIn(s, 'npc_09_asahina', 'living_hallway', { x: 5, y: 5 }); s.actors.npc_09_asahina.busyUntil = 0; s.actors.hero.pos.dir = 'left'; });
  await page.evaluate(() => window.__fc.G.interact({ kind: 'npc', id: 'npc_09_asahina' })); await page.waitForTimeout(700);
  const e1 = (await page.locator('.dlg-text').innerText().catch(() => '')).trim();
  check('仲良し段の朝のあいさつ（エミリー）', phase0 !== 'morning' || e1.startsWith('おはよー！ 今日も一緒にがんばろうね！'), e1);
  await shot('close_morning');
  await leave();
  await page.evaluate(() => { const s = window.__fc.G.state; s.phase = 'free'; s.flags.phaseKey = '1:free'; s.friend.npc_09_asahina = 20; window.__fc.sim.placeIn(s, 'npc_09_asahina', 'dining'); s.actors.npc_09_asahina.busyUntil = 1e15; });
  await page.evaluate(() => { const s = window.__fc.G.state; for (const k of Object.keys(s.flags)) if (k.startsWith('heroTalk:') || k.startsWith('greet:')) delete s.flags[k]; });
  await setup(20);
  const hour = await page.evaluate(() => { const s = window.__fc.G.state; return s.phase; });
  const t1 = await talk();
  check('ふつう段の最初のあいさつ：字幕が声の文（おはようございます！ よく眠れました？／はーい、どうしました？）', /おはようございます！ よく眠れました？|はーい、どうしました？/.test(t1), `${hour} ${t1}`);
  await shot('normal_greet');
  const b1 = await leave();
  check('会話を終えると、別れ際の一言が頭の上に出る', b1 === 'またお話ししましょうね！', b1);
  await setup(45);
  const t2 = await talk();
  check('仲良し段（45）：2 回目のあいさつが変わる', t2.startsWith('また来てくれたの？ ふふ、うれしい。'), t2);
  await shot('close_again');
  const b2 = await leave();
  check('仲良し段の別れ際', b2 === 'またあとでね。……ちゃんと来てよ？', b2);
  await setup(33);
  const t3 = await talk();
  check('33 に下がっても仲良し段のまま（30 を下回るまで戻らない）', t3.startsWith('また来てくれたの？'), t3);
  await leave();
  await setup(25);
  const t4 = await talk();
  check('25 でふつう段に戻る（2 回目のあいさつは汎用の声の文）', /はーい、どうしました？|また会いましたね|さっきぶりですね/.test(t4), t4);
  await leave();
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
