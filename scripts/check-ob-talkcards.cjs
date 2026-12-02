// クラウン・アウトブレイクの会話の札（全競技共通の会話システム ③、2026-12-01）の画面確認（iPhone 横画面相当。実機ではない）
//   4 つの見出し → 聞く（［誰］をどう思う？）→ 伝える（［誰］は感染していると思う）→ 頼む・組む（［誰］を支援しないで）→ 約束
//   NPC から「［誰］をどう思う？」と聞かれた時の答え方
// npm run build の後、IPHONE=1 sh scripts/with-preview.sh node scripts/check-ob-talkcards.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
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
  await tapIf(/^通常で$/);
  for (let i = 0; i < 80 && !(await page.getByRole('button', { name: /ルールを確認した/ }).count()); i++) { await page.waitForTimeout(500); if (await page.locator('.obv-pick').count()) { await touch(page.locator('.obv-pick .ob-fac').first()); await page.waitForTimeout(2200); } await tapIf(/^(次へ|練習へ|本番へ|OK|閉じる|決定)$/); }
  await tapIf(/ルールを確認した/);
  for (let i = 0; i < 30 && !(await page.evaluate(() => !!window.__fcSlot?.state?.role)); i++) await page.waitForTimeout(500);
  await page.waitForTimeout(800);
  await tapIf(/^相談へ/);
  if (await tapIf(/受付で端末を受け取る/)) { await page.waitForTimeout(700); await tapIf(/端末を持ってホールへ戻る/); }
  for (let i = 0; i < 30 && !(await page.locator('.hall-panel').count()); i++) await page.waitForTimeout(500);
  check('会場の時間', (await page.locator('.hall-panel').count()) === 1);
  const npcs = await page.evaluate(() => window.__fcSlot.state.players.filter((p) => p !== 'hero'));
  // 確かめやすいように仲を良くしておく（返事は関係と乱数で決まる）。締切で話が切れないよう時計も延ばす
  await page.evaluate((ids) => { const s = window.__fc.G.state; for (const m of ids) s.actors[m].rel.hero = { ...(s.actors[m].rel.hero ?? {}), like: 80, trust: 85, wary: 0, hostility: 0 }; }, npcs);
  const [a, b] = npcs;
  const endTalk = async () => { for (let i = 0; i < 6; i++) { if (!(await tapIf(/^(終了|会話を終える|やめる|キャンセル)$/))) break; await page.waitForTimeout(300); } };
  const talk = async (id) => { page.evaluate((x) => window.__fc.G.ui.talkTo(x, { match: window.__fcSlot }), id).catch(() => {}); await page.waitForTimeout(900); };
  const lastHero = (kind) => page.evaluate((k) => { const s = window.__fcSlot.state; return [...s.offers].reverse().find((o) => o.from === 'hero' && o.kind === k) ?? null; }, kind);
  const said = () => page.locator('.dlg-text').last().innerText().catch(() => '');
  const pickWho = async () => { await touch(page.locator('.tc-face').first()); await page.waitForTimeout(300); };

  // 1. 見出し
  await talk(a);
  await shot('menu');
  const heads = [];
  for (const h of ['聞く', '伝える', '頼む・組む', '約束']) if (await page.getByRole('button', { name: new RegExp(`^${h}$`) }).count()) heads.push(h);
  check('会話に「聞く・伝える・頼む・組む・約束」の見出し', heads.length === 4, heads.join('・'));
  // 2. 聞く：［誰］をどう思う？
  await tapIf(/^聞く$/); await page.waitForTimeout(500);
  await shot('ask_list');
  check('聞くの中に「今の状態を聞く」と「［誰］をどう思う？」', (await page.getByRole('button', { name: /今の状態を聞く/ }).count()) > 0 && (await page.getByRole('button', { name: /をどう思う？/ }).count()) > 0);
  await tapIf(/をどう思う？/); await page.waitForTimeout(600);
  check('穴あきの文の画面が開く', (await page.locator('.tc-panel').count()) === 1);
  await pickWho();
  const s1 = await page.locator('.tc-sentence').innerText(); const n1 = await page.locator('.tc-note').innerText().catch(() => '');
  check('文が埋まり、本当とは限らない注意と自分の記録が出る', /をどう思う？/.test(s1) && !/［誰］/.test(s1) && /あなたの記録/.test(n1), `${s1} / ${n1}`);
  await shot('think_card');
  await tapIf(/^聞く$/); await page.waitForTimeout(900);
  const th = await lastHero('askThink');
  check('［誰］をどう思う？：相手がその場で答える', th && th.reply !== 'pending', `${th?.reply} ${th?.answer ?? ''} / ${(await said()).replace(/\n/g, ' ')}`);
  if (th && (th.answer === 'infected' || th.answer === 'clean')) check('答えが自分の記録に伝聞で残る', await page.evaluate((o) => window.__fcSlot.state.notes.some((n) => n.owner === 'hero' && n.about === o.about && n.src === 'heard' && n.from === o.to), th));
  await shot('think_answer');
  // 3. 伝える：［誰］は感染していると思う
  await tapIf(/^伝える$/); await page.waitForTimeout(500);
  await tapIf(/は感染していると思う/); await page.waitForTimeout(600);
  await pickWho();
  check('疑いを伝える文と注意', /は感染していると思う/.test(await page.locator('.tc-sentence').innerText()) && /伝聞/.test(await page.locator('.tc-note').innerText()));
  await shot('accuse_card');
  await tapIf(/^伝える$/); await page.waitForTimeout(900);
  const ac = await lastHero('accuse');
  const acNote = ac && await page.evaluate((o) => window.__fcSlot.state.notes.some((n) => n.owner === o.to && n.about === o.about && n.src === 'heard' && n.value === 'infected' && n.from === 'hero'), ac);
  check('伝えた疑いが、相手の記録に伝聞で残る', !!acNote, JSON.stringify(ac && { reply: ac.reply, about: ac.about }));
  // 4. 頼む・組む：［誰］を支援しないで
  await tapIf(/^頼む・組む$/); await page.waitForTimeout(500);
  await shot('deal_list');
  await tapIf(/を支援しないで/); await page.waitForTimeout(600);
  await pickWho();
  check('支援しないでの文と注意', /を支援しないで/.test(await page.locator('.tc-sentence').innerText()) && /断りやすく/.test(await page.locator('.tc-note').innerText()));
  check('頼む札に口調の 3 択（初めは「対等」）', (await page.locator('.tc-manner button').count()) === 3 && /何も足しません/.test(await page.locator('.tc-mnote').innerText()));
  await tapIf(/^丁寧に頼む$/); await page.waitForTimeout(300);
  check('口調を選ぶと得と代わりの説明が変わる', /借り/.test(await page.locator('.tc-mnote').innerText()));
  await shot('isolate_card');
  await tapIf(/^持ちかける$/); await page.waitForTimeout(900);
  const iso = await lastHero('isolate');
  check('選んだ口調が話に付く', iso?.manner === 'polite', iso?.manner);
  check('支援しないでの頼みに、引き受けるか断るかで答える', iso && (iso.reply === 'yes' || iso.reply === 'no'), `${iso?.reply} / ${(await said()).replace(/\n/g, ' ')}`);
  // 5. 約束：記録・約束の画面に「支援しない」が並ぶ
  if (iso?.reply === 'yes') {
    await tapIf(/^約束$/); await page.waitForTimeout(400); await tapIf(/約束を確認する/); await page.waitForTimeout(700);
    await shot('promises');
    check('約束の一覧に「この回…を支援しない」', (await page.getByText(/この回.*を支援しない/).count()) > 0);
    await tapIf(/^(閉じる|OK)$/); await page.waitForTimeout(400);
  }
  await endTalk();

  // 6. NPC から「［誰］をどう思う？」と聞かれる
  await page.evaluate(([m, x]) => { const s = window.__fcSlot.state; s.offers.push({ id: s.nextId++, round: s.round, from: m, to: 'hero', kind: 'askThink', about: x, delivered: true, reply: 'pending' }); }, [b, a]);
  await talk(b);
  await tapIf(/持ちかけられた話に答える/); await page.waitForTimeout(700);
  // 先に別の話（行き先など）が来ていれば、先に「言えない」「断る」で答えておく
  for (let i = 0; i < 5 && !(await page.getByRole('button', { name: /^感染していると思う$/ }).count()); i++) { if (!(await tapIf(/^(言えない|断る|見せない|やめておく)$/))) break; await page.waitForTimeout(700); }
  await shot('answer_opts');
  check('答えに「感染していると思う／正常だと思う／分からない／言えない」', (await page.getByRole('button', { name: /^感染していると思う$/ }).count()) > 0 && (await page.getByRole('button', { name: /^分からない$/ }).count()) > 0);
  await tapIf(/^感染していると思う$/); await page.waitForTimeout(800);
  const got = await page.evaluate(([m, x]) => window.__fcSlot.state.notes.some((n) => n.owner === m && n.about === x && n.src === 'heard' && n.from === 'hero'), [b, a]);
  check('答えが相手の記録に伝聞で残る', got);
  await endTalk();
  const bad = await offscreen(page, '.hall-panel .btn');
  check('帯のボタンがセーフエリアの中', bad.length === 0, bad.slice(0, 3).join(' | '));
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
