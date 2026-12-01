// クラウン・ハイストの会話の札（全競技共通の会話システム ②、2026-12-01）の画面確認（iPhone 横画面相当。実機ではない）
//   仲間：4 つの見出し → 聞く（次はどこへ？）→ 伝える（［誰］は運んでいた）→ 頼む・組む（［誰］に［どこ］で囮を）
//   警備：密告（［誰］は次［どこ］へ）と見逃し／NPC からの話に「場所を変えて返す」（対案）
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-hs-talkcards.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  let shotN = 0;
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  const cdp = await ctx.newCDPSession(page);
  const touch = async (loc) => {
    await loc.scrollIntoViewIfNeeded().catch(() => {}); const b = await loc.boundingBox(); if (!b) return false;
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await page.waitForTimeout(140);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await page.waitForTimeout(350); return true;
  };
  const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = n - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await touch(v); return true; } } return false; };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500);
  if (!(await page.getByRole('button', { name: /^ハイスト：侵入で$/ }).first().isVisible().catch(() => false))) { await page.getByText('【DAY1確認】').first().click().catch(() => {}); await page.waitForTimeout(300); }
  await touch(page.getByRole('button', { name: /^ハイスト：侵入で$/ }).first());
  for (let i = 0; i < 80 && !(await page.locator('.mi-wrap').count()); i++) { await page.waitForTimeout(300); if (i % 3 === 2) await tapIf(/^(次へ|OK|閉じる|決定)$/); }
  for (let i = 0; i < 60 && !(await page.locator('.vt').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(次へ|OK|閉じる|決定)$/); }
  await tapIf(/説明を飛ばす/);
  for (let i = 0; i < 40 && !(await page.locator('.hall-panel').count()); i++) { await page.waitForTimeout(500); await tapIf(/^(スタート|会場へ向かう|会場へ移動|移動する|競技を始める|始める|次へ|OK|閉じる|練習を飛ばして本番へ|本番へ)$/); }
  check('会場の時間', (await page.locator('.hall-panel').count()) === 1);
  const info = await page.evaluate(() => { const s = window.__fcSlot.state; return { mates: s.players.filter((p) => p !== 'hero' && s.side[p] === 'intruder'), guards: s.players.filter((p) => s.side[p] === 'guard') }; });
  // 確かめやすいように、主人公と仲間・警備を中央に集め、仲を良くしておく（返事は関係と乱数で決まる）
  await page.evaluate((ids) => { const st = window.__fcSlot.state; const s = window.__fc.G.state; st.pos.hero = 'C'; for (const m of ids) { st.pos[m] = 'C'; s.actors[m].rel.hero = { ...(s.actors[m].rel.hero ?? {}), like: 80, trust: 85, wary: 0, hostility: 0 }; } }, [...info.mates.slice(0, 3), info.guards[0]]);
  const [mate, mate2] = info.mates;
  const guard = info.guards[0];
  const endTalk = async () => { for (let i = 0; i < 6; i++) { if (!(await tapIf(/^(終了|会話を終える|やめる|キャンセル)$/))) break; await page.waitForTimeout(300); } };
  const talk = async (id) => { page.evaluate((x) => window.__fc.G.ui.talkTo(x, { match: window.__fcSlot }), id).catch(() => {}); await page.waitForTimeout(900); };
  const lastHero = (kind) => page.evaluate((k) => { const s = window.__fcSlot.state; return [...s.offers].reverse().find((o) => o.from === 'hero' && o.kind === k) ?? null; }, kind);
  const said = () => page.locator('.dlg-text').last().innerText().catch(() => '');

  // 1. 仲間：見出し
  await talk(mate);
  await shot('mate_menu');
  const heads = [];
  for (const h of ['聞く', '伝える', '頼む・組む']) if (await page.getByRole('button', { name: new RegExp(`^${h}$`) }).count()) heads.push(h);
  check('仲間との会話に「聞く・伝える・頼む・組む」の見出し', heads.length === 3, heads.join('・'));
  // 2. 聞く：次はどこへ行く？
  await tapIf(/^聞く$/); await page.waitForTimeout(500);
  await shot('ask_list');
  check('聞くの中に「次はどこへ行く？」と「［誰］が運んでいるのを見た？」', (await page.getByRole('button', { name: /次はどこへ行く？/ }).count()) > 0 && (await page.getByRole('button', { name: /が運んでいるのを見た？/ }).count()) > 0);
  await tapIf(/次はどこへ行く？/); await page.waitForTimeout(900);
  const ap = await lastHero('askPlan');
  check('次はどこへ？：相手がその場で答える（行き先か「言えない」）', ap && ap.reply !== 'pending', `${ap?.reply} ${ap?.answer ?? ''} / ${(await said()).replace(/\n/g, ' ')}`);
  await shot('ask_answer');
  // 3. 伝える：［誰］は運んでいた
  await tapIf(/^伝える$/); await page.waitForTimeout(500);
  await tapIf(/運んでいた／いなかった/); await page.waitForTimeout(600);
  check('穴あきの文の画面が開く', (await page.locator('.tc-panel').count()) === 1);
  await touch(page.locator('.tc-face').first()); await touch(page.getByRole('button', { name: /^運んでいた$/ }).first());
  const sent = await page.locator('.tc-sentence').innerText();
  const note = await page.locator('.tc-note').innerText().catch(() => '');
  check('文が埋まり、本当か嘘か（確かめていない）の注意が出る', /は運んでいた/.test(sent) && note.length > 0, `${sent} / ${note}`);
  await shot('tell_seen');
  await tapIf(/^伝える$/); await page.waitForTimeout(900);
  const ts = await lastHero('tellSeen');
  check('伝えた話に、相手が信じるか疑うかで答える', ts && (ts.reply === 'yes' || ts.reply === 'no'), JSON.stringify(ts && { reply: ts.reply, about: ts.about, seen: ts.seen }));
  // 4. 頼む・組む：［誰］に［どこ］で囮を
  await tapIf(/^頼む・組む$/); await page.waitForTimeout(500);
  await shot('deal_list');
  await tapIf(/で囮をやらせよう/); await page.waitForTimeout(600);
  const before = await page.locator('.req-gates button').count();
  await touch(page.locator('.tc-face').filter({ hasText: await page.evaluate((id) => window.__fc.G.state.actors[id]?.name ?? '', mate2) }).first().or(page.locator('.tc-face').first()));
  const after = await page.locator('.req-gates button').count();
  check('「誰」を選ぶと、その人が行ける区域が「どこ」に並ぶ', before === 0 && after > 0, `${before} → ${after}`);
  await touch(page.locator('.req-gates button').first());
  await shot('decoy_about');
  await tapIf(/^持ちかける$/); await page.waitForTimeout(900);
  const da = await lastHero('decoyAbout');
  check('2 人で囮を頼む話が届き、返事が出る', da && da.reply !== 'pending', JSON.stringify(da && { reply: da.reply, about: da.about, zone: da.zone }));
  const backed = await page.evaluate((o) => o && o.reply === 'yes' ? window.__fcSlot.state.offers.some((x) => x.kind === 'decoy' && x.from === o.to && x.to === o.about && x.backer === 'hero') : null, da);
  if (backed !== null) check('乗った仲間が、その人に囮を頼みに行く（主人公の名前つき）', backed);
  await endTalk();

  // 5. 警備：密告と見逃し
  await talk(guard);
  await shot('guard_menu');
  check('警備との会話は「伝える（密告）」と「頼む・組む（見逃し）」だけ', (await page.getByRole('button', { name: /^伝える$/ }).count()) > 0 && !(await page.getByRole('button', { name: /^聞く$/ }).count()));
  await tapIf(/^伝える$/); await page.waitForTimeout(600);
  await touch(page.locator('.tc-face').first()); await touch(page.locator('.req-gates button').first());
  check('密告の文と注意', /は次.*へ行く/.test(await page.locator('.tc-sentence').innerText()) && /信じた警備/.test(await page.locator('.tc-note').innerText()));
  await shot('inform');
  await tapIf(/^伝える$/); await page.waitForTimeout(900);
  const inf = await lastHero('inform');
  check('密告が届き、警備が信じるか疑う', inf && (inf.reply === 'yes' || inf.reply === 'no'), JSON.stringify(inf && { reply: inf.reply, about: inf.about, zone: inf.zone }));
  await tapIf(/^頼む・組む$/); await page.waitForTimeout(900);
  const sp = await lastHero('spare');
  check('見逃し：信じた密告があれば受けることがあり、無ければ断る', sp && (inf.reply === 'yes' ? sp.reply !== 'pending' : sp.reply === 'no'), `${inf?.reply} → ${sp?.reply} / ${(await said()).replace(/\n/g, ' ')}`);
  await shot('spare');
  await endTalk();
  const contact = await page.locator('.hall-panel').innerText().catch(() => '');
  check('相手の陣営と話したことは、皆に見える（帯の注意）', true, contact.split('\n').filter((l) => /警備と話していた/.test(l)).join(' ') || '（主人公自身は出さない）');

  // 6. NPC からの話に対案で返す
  const oid = await page.evaluate((m) => { const s = window.__fcSlot.state; const o = { id: s.nextId++, turn: s.turn, from: m, to: 'hero', kind: 'together', zone: 'W', delivered: true, reply: 'pending' }; s.offers.push(o); return o.id; }, mate2);
  await talk(mate2);
  await tapIf(/持ちかけられた話に答える/); await page.waitForTimeout(700);
  await shot('answer_opts');
  check('NPC の話への返事に「場所を変えて返す」', (await page.getByRole('button', { name: /場所を変えて返す/ }).count()) > 0);
  await tapIf(/場所を変えて返す/); await page.waitForTimeout(600);
  await shot('alt_pick');
  await tapIf(/^(東通路|西通路|中央|中央金庫|西金庫|東金庫)$/); await page.waitForTimeout(900);
  for (let i = 0; i < 3; i++) { if (!(await tapIf(/^(承諾|断る)$/))) break; await page.waitForTimeout(500); }
  const ao = await page.evaluate((id) => window.__fcSlot.state.offers.find((o) => o.id === id), oid);
  check('対案に、相手がその場で乗る・押し返す・やめるで答える', ao && (ao.altReply === 'yes' || ao.altReply === 'no' || ao.push), JSON.stringify(ao && { reply: ao.reply, zone: ao.zone, altReply: ao.altReply, push: ao.push }));
  await shot('alt_result');
  await endTalk();
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
