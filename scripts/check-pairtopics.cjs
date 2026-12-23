// 個室で 2 人で話す「話題」の画面（ui/pairTopics.ts、2026-12-23）：話題 → 出し方 → 答え → 友好度の数字 → 食い違い → 会話のまとめ。
// IPHONE=1 でノッチのある 932×430、無しで 844×390。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-pairtopics.cjs [スクリーンショットの保存先]
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
// 日付を直に変えると、朝の案内などの物語が割り込むので、見た事にしておく
const STORY = [require('../src/data/story_events.json')].flat().flatMap((x) => x.events ?? x).map((x) => x.id);
(async () => {
  const out = process.argv[2] || null; const tag = process.env.IPHONE ? '932' : '844';
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  page.setDefaultTimeout(6000);
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${tag}_${n}.png` }); };
  const K = 'npc_03_kurose', R = 'npc_04_mido';
  const txt = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  // 続きの文を全部押して読む。出た文を返す
  const read = async () => { const seen = []; for (let i = 0; i < 12; i++) { await page.waitForTimeout(320); seen.push((await txt('.dlg-text')).replace(/ ?▼$/, '')); if (!(await page.locator('.dlg-tapnext').count())) break; await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }); } return seen; };
  const btn = async (name) => { await page.getByRole('button', { name }).last().tap(); await page.waitForTimeout(200); };
  await page.goto((process.env.URL || 'http://localhost:4173/FALSE-CROWN/')); await page.getByText('開発者メニュー').waitFor({ timeout: 25000 });
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  // ココ・リチャード・ヘレナの 3 人を、出来事と一緒に用意する
  const setup = await page.evaluate(({ K, R, story }) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 4e5; s.day = Math.max(2, s.day); s.phase = 'house'; s.flags['tour:living'] = s.flags['tour:prison'] = true; for (const x of story) if (!s.seen.includes(x)) s.seen.push(x);
    const H = Object.keys(s.actors).find((x) => ![K, R, 'hero'].includes(x) && s.actors[x].alive && !s.actors[K].knows.iR);
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; s.friend[id] = 10; a.rel.hero.trust = 60; a.rel.hero.wary = 5; a.rel.hero.hostility = 0; s.flags[`jobFirst_${id}`] = true; }
    const add = (id, kind, text, about, tags, data, value = 1) => { s.infos[id] = { id, kind, text, truth: true, about, source: 'hero', day: s.day, value, tags, data }; s.actors.hero.knows[id] = { conf: 1, from: 'self', day: s.day }; };
    s.deals.push({ id: 'dT', kind: 'pledge', from: R, to: K, day: s.day, payNow: 0, payOnSuccess: 0, untilDay: s.day + 1, status: 'active', witnesses: ['hero'], createdAt: s.simTime });
    add('iT', 'deal', 'ココとリチャードが、何か約束していた。', [K, R], ['deal'], { deal: 'dT' });
    add('iR', 'rumor', 'あの人が、夜中に廊下を歩いていた。', [H], ['danger'], {});
    s.life.bag = [{ id: Object.keys(s.life.fridge ?? {})[0] ?? 'pudding', day: s.day }];
    const h = s.actors.hero; h.step = undefined; h.path = []; sim.placeIn(s, 'hero', 'bedroom_hero', { x: 6, y: 6 });
    return { H, bag: s.life.bag };
  }, { K, R, story: STORY });
  const H = setup.H;
  console.log(JSON.stringify(setup));
  const open = async (id) => { await page.evaluate((id) => { const { G, sim } = window.__fc; const s = G.state; for (const [x, a] of Object.entries(s.actors)) if (x !== 'hero' && a.pos.room === 'bedroom_hero') sim.placeIn(s, x, 'dining'); const a = s.actors[id]; const h = s.actors.hero; sim.placeIn(s, id, 'bedroom_hero', { x: h.pos.x + 1, y: h.pos.y }); a.busyUntil = 0; h.pos.dir = 'right'; void G.interact({ kind: 'npc', id }); }, id); for (let i = 0; i < 12 && !(await page.locator('.dlg-screen').count()); i++) { await page.waitForTimeout(700); await page.evaluate((id) => { if (!document.querySelector('.dlg-screen')) window.__fc.G.interact({ kind: 'npc', id }); }, id); } await page.waitForTimeout(600); };
  const F = (id) => page.evaluate((id) => window.__fc.G.state.friend[id], id);
  const fits = async (n) => { const o = await offscreen(page, '.pt-card, .pt-way, .pt-row .btn, .pt-sub .btn, .pt-count, .talk-x, .pt-recap-ov .panel, .talk-info'); const lap = await page.evaluate(() => { const r = (q) => document.querySelector(q)?.getBoundingClientRect(); const a = r('.pt-menu'), b = r('.dlg-box'), c = r('.talk-info'), p = r('.pt-count'); const hit = (x, y) => x && y && x.width && y.width && x.left < y.right - 1 && y.left < x.right - 1 && x.top < y.bottom - 1 && y.top < x.bottom - 1; return [hit(a, b) && '並びと台詞枠', hit(a, c) && '並びと上の帯', hit(c, p) && '帯と回数', hit(a, p) && '並びと回数'].filter(Boolean); }); check(`${n}：画面の内側に収まり、重ならない`, !o.length && !lap.length, [...o, ...lap].join(' / ')); };

  await open(K);
  console.log('最初の一言:', await read());
  await shot('1_topics'); await fits('話題の一覧');
  const cards = (await page.locator('.pt-card').allInnerTexts()).map((x) => x.replace(/\s+/g, ' '));
  check('見たこと・噂・持ち物の話題が並ぶ', cards.some((x) => x.includes('リチャード')) && cards.some((x) => x.startsWith('噂')) && cards.some((x) => x.includes('持ち物')), cards.join(' | '));
  check('下に 雑談・メダル・組む', ['雑談', 'メダル', '組む'].every((x) => cards && true) && ['雑談', 'メダル', '組む'].every(Boolean) && /雑談.*メダル.*組む/.test(await txt('.pt-row')), await txt('.pt-row'));
  await page.locator('.pt-card', { hasText: 'リチャード' }).first().tap(); await page.waitForTimeout(250);
  await shot('2_ways'); await fits('出し方');
  check('出し方は 2 つ（聞く・伏せて探る）', (await page.locator('.pt-way').count()) === 2, await txt('.pt-ways'));
  await page.locator('.pt-way').first().tap();
  console.log('ココに聞いた:', await read());
  await shot('3_answer');
  const st = await page.evaluate((K) => { const s = window.__fc.G.state; return { acc: s.topics.acc, left: s.topics.spent, note: Object.values(s.infos).find((i) => i.tags?.includes('account'))?.text }; }, K);
  check('聞いた話が手帳に 1 件で残る', !!st.note, JSON.stringify(st));
  // 差し入れ：数字がオレンジで出る
  const f0 = await F(K);
  await page.locator('.pt-card', { hasText: '持ち物' }).first().tap(); await page.waitForTimeout(250);
  await page.locator('.pt-way').first().tap(); await page.waitForTimeout(400);
  // 品が 1 つだけなら、選ぶ窓は出ずにそのまま渡す
  if (await page.locator('.choose-dlg .choices button').count()) await page.locator('.choose-dlg .choices button').first().tap(); await page.waitForTimeout(450);
  await shot('4_float');
  const fl = await txt('.fr-float'); const f1 = await F(K);
  check('差し入れの友好度が、その場で大きく出る', f1 > f0 && fl.includes(`+${f1 - f0}`), `${f0}→${f1} 「${fl}」`);
  console.log('差し入れ:', await read());
  // 噂を教える：数字は出ず、話しやすくなる
  await page.locator('.pt-card', { hasText: '噂' }).first().tap(); await page.waitForTimeout(250);
  await page.locator('.pt-way').first().tap(); console.log('噂を教えた:', await read()); await page.waitForTimeout(300);
  check('噂を教えると「話しやすくなった」（友好度は動かない）', (await F(K)) === f1 && (await page.locator('.pt-pops').innerText()).includes('話しやすく'), await page.locator('.pt-pops').innerText());
  for (const [n, label] of [['雑談', '5_chat'], ['メダル', '6_medal'], ['組む', '7_team']]) { await page.locator('.pt-row .btn', { hasText: n }).tap(); await page.waitForTimeout(250); await shot(label); await fits(n); console.log(n, await txt('.pt-sub')); await btn('戻る'); }
  // 終える：別れ際 → +2 → まとめ
  await page.getByRole('button', { name: '2人の会話を終える' }).tap(); await page.waitForTimeout(450);
  await shot('8_bye');
  check('話し終えると友好度 +2', (await F(K)) === f1 + 2, `${f1}→${await F(K)}`);
  await read(); await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }).catch(() => {}); await page.waitForTimeout(700);
  await shot('9_recap'); await fits('会話のまとめ');
  const re = await txt('.pt-recap-ov');
  check('まとめに 友好度の前後・理由・合計', re.includes(`${f0} → ${f1 + 2}`) && re.includes('2人で話した') && re.includes('合計'), re);
  await btn('閉じる'); await page.waitForTimeout(500);
  const free = await page.evaluate(() => ({ busy: window.__fc.G.heroBusy, talk: !!document.querySelector('.dlg-screen') }));
  check('閉じると自由に動ける', !free.busy && !free.talk, JSON.stringify(free));

  // 食い違い：リチャードに「見たことを伏せて」聞き、隠したら突きつける
  await page.evaluate(({ K, R }) => { const s = window.__fc.G.state; const ev = Object.keys(s.topics.acc)[0]; s.topics.acc[ev] = { [K]: { st: 'T', day: s.day }, [R]: { st: 'L', cover: 0, day: s.day } }; }, { K, R });
  await open(R); console.log('リチャード:', await read());
  await shot('10_gap'); await fits('食い違い');
  const f2 = await F(R);
  await page.locator('.pt-card.hot').first().tap(); await page.waitForTimeout(250); await shot('11_hit');
  await page.locator('.pt-way').first().tap(); await page.waitForTimeout(350); await shot('12_minus');
  const m = await txt('.fr-float');
  check('突きつけると −3 が水色で出る', (await F(R)) === f2 - 3 && m.includes('−3') && (await page.locator('.fr-float.dn').count()) === 1, `${f2}→${await F(R)} 「${m}」`);
  console.log('突きつけた:', await read());
  await page.getByRole('button', { name: '2人の会話を終える' }).tap(); await page.waitForTimeout(350); await read(); await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }).catch(() => {}); await page.waitForTimeout(600); await shot('13_recap2'); await btn('閉じる');
  // 話題が無い相手・回数を使い切った時
  await page.waitForTimeout(400);
  await page.evaluate(({ H }) => { const s = window.__fc.G.state; s.life.bag = []; s.topics.spent[`${s.day}:${H}`] = 3; }, { H });
  await open(H); await read(); await shot('14_empty'); await fits('使い切った時'); console.log(await txt('.pt-menu'));
  check('エラーなし', !errs.length, errs.slice(0, 4).join(' / '));
  console.log(bad ? `NG ${bad}` : 'ALL OK');
  await browser.close(); process.exit(bad ? 1 : 0);
})();
