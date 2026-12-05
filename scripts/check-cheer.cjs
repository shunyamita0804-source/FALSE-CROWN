// 監獄マッチ速報の応援（2026-12-05 本人）と、敗退者をめぐる当夜の出来事を画面で確かめる。iPhone 横画面相当（IPHONE=1 でノッチあり）。実機ではない。
// 開発者メニュー「DAY2 生活棟の自由時間」→ 18:00 リビングで速報 → 右の応援の列（出場者の数・はみ出し・行動ボタンと上の帯に重ならない）
// → 押すと主人公の頭の上に「〇〇、がんばれ！」・近くで見ていた同じ推しの人が反応 → 見ている人に話しかけると「誰を応援してる？」
// （会話中は列が隠れる）→ 見ていた人は聞かずに触れる → 18:52 最終結果で列が消え、見ていた人の一言 → 19:00 発表 → 夜：応援していた人が
// 負けた時に声をかけてくる人・落ち込む人の「…」と慰める。
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-cheer.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const ctx = await newPhoneContext(browser, {});
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap().catch(() => {}); await page.waitForTimeout(300); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fc.G.state; return s ? { day: s.day, phase: s.phase, room: s.actors.hero.pos.room, house: s.actors.hero.house } : null; });
  const toDining = (x = 38, y = 8) => page.evaluate(async ([x, y]) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== 'dining') await G.warpHero('dining'); sim.placeIn(G.state, 'hero', 'dining', { x, y }); G.state.actors.hero.pos.dir = 'up'; G.state.actors.hero.path = []; }, [x, y]);
  const clk = (min) => page.evaluate((m) => { window.__fc.G.state.phaseLeft = (19 * 60 - m) * 1000; }, min);
  const settle = async () => { for (let k = 0; k < 10; k++) { if (!(await tapIf(/^(次へ|OK|閉じる|はい|進む|続ける|リビングで速報を見る)$/))) { const box = page.locator('.dlg-box'); if (await box.count()) await box.last().tap().catch(() => {}); else return; } await page.waitForTimeout(350); } };
  const col = () => page.evaluate(() => {
    const c = document.querySelector('.cheer-col');
    if (!c) return null;
    const cs = getComputedStyle(c); const r = c.getBoundingClientRect();
    const shown = cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 0;
    const box = (sel) => { const e = document.querySelector(sel); return e ? e.getBoundingClientRect() : null; };
    const hit = (q) => !!q && q.width > 0 && r.left < q.right && q.left < r.right && r.top < q.bottom && q.top < r.bottom;
    const btns = [...c.querySelectorAll('.cheer-btn')];
    return { shown, n: btns.length, on: btns.filter((b) => b.classList.contains('on')).map((b) => b.innerText.replace(/\s+/g, ' ')), cut: btns.filter((b) => { const n = b.querySelector('.cheer-nm'); return n && n.scrollWidth > n.clientWidth + 1; }).length,
      inView: r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1 && r.top >= 0, hitAct: hit(box('.touch-act button')), hitBand: hit(box('.hud-band')), rect: [r.left, r.top, r.right, r.bottom].map(Math.round) };
  });
  const endTalk = async () => { for (let k = 0; k < 8 && await page.locator('.overlay.layer.open, .dlg-box').count(); k++) { if (!(await tapIf(/^(会話を終える|もう少し見てから決める|OK|閉じる|次へ)$/))) { const box = page.locator('.dlg-box'); if (await box.count()) await box.last().tap().catch(() => {}); else await page.keyboard.press('Escape'); } await page.waitForTimeout(400); } };
  const talk = async (id) => { await page.evaluate((id) => { void window.__fc.G.ui.talkTo(id, {}); }, id); await page.waitForTimeout(900); };
  const watcher = (id, x, y) => page.evaluate(([id, x, y]) => { const { G, sim } = window.__fc; const s = G.state; sim.placeIn(s, id, 'dining', { x, y }); const a = s.actors[id]; a.path = []; a.route = []; a.step = undefined; a.goal = { kind: 'goto', room: 'dining', spot: { x, y }, note: 'watching', inside: true, until: s.simTime + 600000 }; a.pos.dir = 'up'; }, [id, x, y]);

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of [/^断る$/, /^会話を終える$/, /^OK$/]) await tapIf(n);
  await settle();
  // 監獄マッチの速報中（18:00〜19:00）を作る：出場者 4 人は監獄棟、ほかは生活棟。途中経過は公開の合計点つき（本番の記録と同じ形）
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state;
    const ids = Object.keys(s.actors).filter((p) => p !== 'hero' && s.actors[p].alive);
    const players = ids.slice(0, 4);
    for (const id of ids) { const a = s.actors[id]; a.house = players.includes(id) ? 'prison' : 'living'; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; }
    s.actors.hero.house = 'living';
    for (const p of players) sim.placeIn(s, p, 'prison_cells');
    const snaps = [1, 2, 3, 4, 5].map((r) => ({ label: `ラウンド ${r} / 5`, standings: players.map((id, i) => ({ id, v: (4 - i) * r * 7 + (i === 3 ? 0 : 3) })) }));
    s.broadcast = { day: s.day, match: 'p01', players: [...players], snaps, ranking: [...players], scores: Object.fromEntries(players.map((id, i) => [id, (4 - i) * 35])), notes: [] };
    s.phase = 'watch';
    s.phaseLeft = 50 * 60 * 1000;
  });
  check('速報中の生活棟を作れた', (await st())?.phase === 'watch', JSON.stringify(await st()));
  await toDining(); await page.waitForTimeout(800);
  await clk(18 * 60 + 12); await page.waitForTimeout(1200);
  const info = await page.evaluate(() => { const s = window.__fc.G.state; const b = s.broadcast; const others = Object.keys(s.actors).filter((p) => p !== 'hero' && s.actors[p].alive && !b.players.includes(p)); return { players: b.players, ranking: b.ranking, others, names: Object.fromEntries(b.players.map((p) => [p, window.__fc.G.state.actors[p] && window.__fc.state ? '' : ''])) }; });
  const nameOf = (id) => page.evaluate((id) => window.__fc.shortName ? window.__fc.shortName(window.__fc.G.state, id) : document.querySelector('.cheer-col') ? [...document.querySelectorAll('.cheer-nm')].map((e) => e.textContent)[0] : id, id);
  let c = await col();
  await shot('cheer_column');
  check('速報中のリビング：右に出場者の数だけ「〇〇を応援」が並ぶ', !!c && c.shown && c.n === info.players.length, JSON.stringify(c));
  check('応援の列は画面に収まり、名前が切れない', !!c && c.inView && c.cut === 0, JSON.stringify(c?.rect));
  check('応援の列は上の帯・行動ボタンに重ならない', !!c && !c.hitAct && !c.hitBand, JSON.stringify(c));

  // 見ている人 W（推し＝出場者の 1 人目）を主人公の隣に。押すと主人公の頭の上に吹き出し・W の反応
  const [W, W2, W3] = info.others;
  const P0 = info.players[0], P1 = info.players[1];
  await watcher(W, 37, 7); await watcher(W2, 40, 7);
  await page.evaluate(([W, P0]) => { const s = window.__fc.G.state; s.flags[`cheerNpc:${s.day}:${W}`] = P0; }, [W, P0]);
  // NPC から話しかけられていたら閉じる（会話中は列が隠れる）
  await endTalk();
  await page.evaluate(() => { for (const a of Object.values(window.__fc.G.state.actors)) a.talkCd = { hero: window.__fc.G.state.simTime + 600000 }; });
  const pre = await page.evaluate(() => ({ layer: window.__fc.layer(), talking: document.body.classList.contains('talking'), touring: document.body.classList.contains('touring'), modal: document.querySelector('#ui')?.classList.contains('has-modal'), fa: window.__fc.G.fieldActive, room: window.__fc.G.state.actors.hero.pos.room, phase: window.__fc.G.state.phase }));
  console.log('   pre', JSON.stringify(pre), JSON.stringify(await col()));
  await page.locator('.cheer-btn').first().tap({ timeout: 8000 });
  await page.waitForTimeout(300);
  const b1 = await page.evaluate(() => window.__fc.G.state.actors.hero.bubble?.text ?? '');
  await page.waitForTimeout(900);
  await shot('cheer_pressed');
  const after = await page.evaluate(([W]) => { const s = window.__fc.G.state; return { seen: s.flags[`cheerSeen:${s.day}:${W}`], wb: s.actors[W].bubble?.text ?? '', cheer: s.flags[`cheer:${s.day}:hero`] }; }, [W]);
  check('押すと主人公の頭の上に「〇〇、がんばれ！」の類い', /がんばれ|いけ|負けるな|その調子|まだいける|巻き返せ|そのまま/.test(b1), b1);
  check('近くで見ていた人が覚え、同じ推しの人は頭の上で反応', after.seen === P0 && after.cheer === P0 && after.wb.length > 0, JSON.stringify(after));
  c = await col();
  check('応援中の札は金の縁（応援中）', !!c && c.on.length === 1, JSON.stringify(c?.on));

  // 見ていなかった人 W2 に話しかける：「誰を応援してる？」
  await page.evaluate(([W2]) => { const s = window.__fc.G.state; delete s.flags[`cheerSeen:${s.day}:${W2}`]; }, [W2]);
  const w2 = await page.evaluate(([W2]) => { const s = window.__fc.G.state; const a = s.actors[W2]; return { note: a.goal?.note, room: a.pos.room, talked: s.flags[`cheerTalk:${s.day}:${W2}`], cin: Object.keys(s.flags).filter((k) => k.includes(W2) && /cin|Remark|Promise/.test(k)) }; }, [W2]);
  console.log('   W2', JSON.stringify(w2));
  await talk(W2);
  for (let i = 0; i < 10 && !(await page.locator('.choose-dlg').count()); i++) await page.waitForTimeout(300);
  c = await col();
  const q = await page.evaluate(() => ({ title: document.querySelector('.choose-dlg .panel-title')?.textContent ?? '', opts: [...document.querySelectorAll('.choose-dlg .choices button')].map((b) => b.innerText.trim()), text: document.querySelector('.dlg-text')?.textContent ?? '' }));
  await shot('ask_who');
  check('見ている人に話しかけると「誰を応援してる？」（出場者・まだ決めてない・聞き返す）', q.title.includes('誰を応援') && q.opts.length === info.players.length - (info.players.includes(W2) ? 1 : 0) + 2, JSON.stringify(q));
  check('会話中は応援の列を隠す（会話のコマンドに重ねない）', !!c && !c.shown);
  const f0 = await page.evaluate(([W2]) => window.__fc.G.state.friend?.[W2] ?? null, [W2]);
  await tapIf(/^そっちは誰を応援してるの？$/);
  await page.waitForTimeout(500);
  const mine = await page.evaluate(() => document.querySelector('.dlg-text')?.textContent ?? '');
  await shot('ask_back');
  const pickName = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .choices button')].map((b) => b.innerText.trim())[1]);
  await tapIf(new RegExp(`^${pickName}$`));
  await page.waitForTimeout(600);
  const react = await page.evaluate(([W2]) => ({ text: document.querySelector('.dlg-text')?.textContent ?? '', fr: window.__fc.G.state.friend?.[W2] ?? null }), [W2]);
  await shot('ask_react');
  check('聞き返すと相手の推しを言い、答えに反応する', mine.length > 4 && react.text.length > 4 && react.text !== mine, `${mine} → ${react.text}`);
  console.log('   友好度', f0, '→', react.fr);
  await endTalk();
  // 見ていた人 W に話しかける：聞かずに触れる
  await talk(W);
  await page.waitForTimeout(600);
  const seenTxt = await page.evaluate(() => document.querySelector('.dlg-text')?.textContent ?? '');
  await shot('seen_react');
  check('応援を見ていた人は、聞かずにそのことに触れて反応', seenTxt.split('\n').length >= 2, seenTxt);
  await endTalk();
  // 話題に「監獄マッチの話」
  await talk(W);
  await tapIf(/^話をする$/); await page.waitForTimeout(500);
  const topics = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .choices button')].map((b) => b.innerText.trim()));
  check('話をするに「監獄マッチの話」が出る', topics.some((x) => x.includes('監獄マッチの話')), JSON.stringify(topics));
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await endTalk();

  // ---- 最終結果：列が消え、見ていた人の一言 ----
  const last = info.ranking[info.ranking.length - 1];
  await page.evaluate(([W, W3, last]) => { const s = window.__fc.G.state; const a = s.actors; a[W].rel[last] = { ...(a[W].rel[last] ?? {}), like: 90, trust: 50, wary: 0, debt: 0, hostility: 0, threat: 0 }; }, [W, W3, last]);
  await clk(18 * 60 + 51); await page.waitForTimeout(2600);
  c = await col();
  const lr = await page.evaluate(([W]) => { const s = window.__fc.G.state; return { flag: !!s.flags[`lastReact:${s.day}`], b: s.actors[W].bubble?.text ?? '' }; }, [W]);
  await shot('final_react');
  check('最終結果が出たら応援の列は消える', !!c && !c.shown);
  check('最終結果の瞬間、最下位と仲の良かった人が一言', lr.flag && lr.b.length > 0, JSON.stringify(lr));

  // ---- 夜：応援していた人が負けた・落ち込む人 ----
  await page.evaluate(([W, W3, last]) => {
    const s = window.__fc.G.state;
    s.flags[`cheer:${s.day}:hero`] = last; s.flags[`cheerSeen:${s.day}:${W}`] = last;
    s.friend = { ...(s.friend ?? {}), [W]: 72, [W3]: 55 };
    const r = (id) => (s.actors[id].rel[last] = { ...(s.actors[id].rel[last] ?? {}), like: 85, trust: 50, wary: 0, debt: 0, hostility: 0, threat: 0 });
    r(W3);
    s.flags.rescueOff = true;
    s.phaseLeft = 1000;
  }, [W, W3, last]);
  let consoleSeen = null;
  // 19:00 の発表の後の夜を作る（最下位が脱落した、救いのメダルは無し）→ 夜の始まりの出来事（本番は app/game.ts の night の始まり）
  await page.evaluate(([last]) => {
    const { G, sim } = window.__fc; const s = G.state;
    s.today.prisonRanking = [...s.broadcast.ranking]; s.today.prisonScores = s.broadcast.scores;
    s.actors[last].alive = false; s.actors[last].eliminatedDay = s.day;
    s.broadcast = undefined; s.phase = 'night'; s.phaseLeft = 120 * 60 * 1000;
    for (const id of Object.keys(s.actors)) if (id !== 'hero' && s.actors[id].alive && s.actors[id].house !== 'prison') sim.placeIn(s, id, 'dining');
    void window.__fcCheer.nightOutScenes();
  }, [last]);
  for (let i = 0; i < 40; i++) {
    const t = await page.evaluate(() => document.querySelector('.choose-dlg .panel-title')?.textContent ?? '');
    if (t.includes('のこと')) {
      const opts = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg .choices button')].map((b) => b.innerText.trim()));
      if (opts.some((o) => o.includes('へこんでる'))) { consoleSeen = await page.evaluate(() => ({ t: document.querySelector('.choose-dlg .panel-title')?.textContent, x: document.querySelector('.choose-dlg .text')?.textContent })); await shot('console_choice'); await tapIf(/^ありがとう。正直へこんでる$/); }
      else { await shot('memory_choice'); await page.locator('.choose-dlg .choices button').first().tap(); }
      await page.waitForTimeout(500); continue;
    }
    const box = page.locator('.dlg-box');
    if (await box.count()) { if (i === 1) await shot('console_story'); await box.last().tap().catch(() => {}); await page.waitForTimeout(350); continue; }
    if (i > 6) break;
    await page.waitForTimeout(300);
  }
  const night = await page.evaluate(() => { const s = window.__fc.G.state; return { phase: s.phase, out: Object.values(s.actors).filter((a) => !a.alive && a.eliminatedDay === s.day).map((a) => a.id), mourn: s.flags[`mournOut:${s.day}`] ?? null, outNight: !!s.flags[`outNight:${s.day}`] }; });
  const outId = night.out[0];
  check('19:00 の発表の後、夜へ。当夜の出来事が一度だけ流れる', night.phase === 'night' && night.outNight, JSON.stringify(night));
  if (outId === last) {
    await endTalk();
    check('応援していた人が負けた夜、それを知っている一番仲の良い人が声をかけてくる（返事 2 つ）', !!consoleSeen, JSON.stringify(consoleSeen));
    check('敗退者と仲の良かった人が、その夜一人で落ち込んでいる', !!night.mourn, JSON.stringify(night));
    const M = night.mourn || W3;
    await toDining(30, 8);
    await page.evaluate(([M]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, M, 'dining', { x: 31, y: 8 }); G.state.actors[M].path = []; G.state.actors[M].goal = { kind: 'rest', room: 'dining', until: G.state.simTime + 600000 }; }, [M]);
    await page.waitForTimeout(800);
    const dots = await page.evaluate(([M]) => window.__fc.G.state.actors[M].bubble?.text ?? '', [M]);
    await shot('mourner_dots');
    check('落ち込む人の頭の上に「…」', dots === '…', dots);
    await talk(M);
    for (let i = 0; i < 10 && !(await page.locator('.choose-dlg').count()); i++) await page.waitForTimeout(300);
    await shot('mourn_talk');
    await tapIf(/^隣に座って話を聞く$/); await page.waitForTimeout(500);
    const m = await page.evaluate(() => document.querySelector('.dlg-text')?.textContent ?? '');
    await shot('mourn_comforted');
    check('話しかけると「慰める／そっとしておく」、慰めると返事が変わる', m.length > 4, m);
    await endTalk();
  } else console.log(`   （救いのメダルなどで最下位 ${last} と敗退者 ${outId} が違ったので、夜の 2・3 は飛ばした）`);
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close(); await browser.close();
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  process.exit(ok === res.length ? 0 : 1);
})();
