// 生活棟リビングのスクリーン（監獄マッチの観戦。2026-11-29 本人の指示）を画面で確かめる。iPhone 横画面相当（IPHONE=1 でノッチあり）。実機ではない。
// 2026-11-30 本人の指示：速報はスクリーンの中だけに出す（右に浮かぶ窓は会話のコマンドと重なるのでやめた）。
// 開発者メニュー「DAY2 生活棟の自由時間」→ リビングへ → 開催前（競技名・紋章・開始の案内・出場者）→ 調べても窓は開かない
// → 18:00 開始（速報を見る）→ LIVE・全員の札・公開の得点がスクリーンに収まる → NPC と話しても会話のコマンドに何も重ならない
// → 別の部屋へ → 18:52 に戻ると最終の得点順（脱落とは書かない）→ 19:00 の発表 → 夜にリビングへ → 最終順位と確定した脱落。
// EN=1 で英語の画面（スクリーンに日本語が残らないかも見る）。録画 living_screen.webm（保存先を渡した時）。
// npm run build の後、IPHONE=1 [EN=1] sh scripts/with-preview.sh node scripts/check-living-screen.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const EN = !!process.env.EN;
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const errs = [];
  const notch = !!process.env.IPHONE;
  const size = notch ? { width: 932, height: 430 } : { width: 844, height: 390 };
  const ctx = await newPhoneContext(browser, out ? { recordVideo: { dir: out, size: { width: size.width * 2, height: size.height * 2 } } } : {});
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  let shotN = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${EN ? 'en' : 'ja'}${String(++shotN).padStart(2, '0')}_${n}.png` }); };
  const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap().catch(() => {}); await page.waitForTimeout(300); return true; } } return false; };
  const st = () => page.evaluate(() => { const s = window.__fc.G.state; return s ? { day: s.day, phase: s.phase, left: s.phaseLeft, room: s.actors.hero.pos.room, house: s.actors.hero.house, alive: Object.values(s.actors).filter((a) => a.alive).length } : null; });
  // スクリーンの板：文字・札の数・はみ出し（板の外へ出た部品）
  const screen = () => page.evaluate(() => {
    const el = document.getElementById('world-screen');
    if (!el || !el.classList.contains('on')) return null;
    const inner = el.querySelector('.ws-inner'); const r = inner.getBoundingClientRect();
    const over = [];
    inner.querySelectorAll('.ws-bc-head > *, .ws-bc-p, .ws-bc-foot > *, .ws-bc-text > *, .ws-emblem').forEach((e) => { const q = e.getBoundingClientRect(); if (q.width && (q.left < r.left - 1 || q.right > r.right + 1 || q.top < r.top - 1 || q.bottom > r.bottom + 1)) over.push(`${e.className || e.tagName} ${e.textContent.slice(0, 20)}`); });
    const cut = [];
    inner.querySelectorAll('.ws-bc-nm, .ws-bc-p b, .ws-bc-head b, .ws-bc-stage').forEach((e) => { if (e.scrollWidth > e.clientWidth + 1) cut.push(e.textContent); });
    return { text: inner.innerText.replace(/\s+/g, ' '), tiles: inner.querySelectorAll('.ws-bc-p').length, faces: inner.querySelectorAll('.ws-bc-face').length, emblem: !!inner.querySelector('.ws-emblem'), live: !!inner.querySelector('.ws-live'), done: !!inner.querySelector('.ws-done'), final: !!inner.querySelector('.ws-bc-stage.final'), last: inner.querySelectorAll('.ws-bc-p.last').length, out: inner.querySelectorAll('.ws-bc-p.out').length, foot: inner.querySelector('.ws-bc-foot')?.innerText ?? '', who: inner.querySelector('.ws-bc-who')?.innerText ?? '', over, cut, jp: [...inner.querySelectorAll('.ws-bc-p, .ws-bc-foot, .ws-live, .ws-done, .ws-bc-text small, .ws-bc-text span')].some((e) => /[぀-ヿ一-鿿]/.test(e.innerText)), rect: [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] };
  });
  const toDining = (x = 39, y = 8) => page.evaluate(async ([x, y]) => { const { G, sim } = window.__fc; if (G.state.actors.hero.pos.room !== 'dining') await G.warpHero('dining'); sim.placeIn(G.state, 'hero', 'dining', { x, y }); G.state.actors.hero.pos.dir = 'up'; G.state.actors.hero.path = []; }, [x, y]);
  const away = () => page.evaluate(async () => { await window.__fc.G.warpHero('living_hallway'); });
  const inspectMonitor = () => page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.dining.inspects.find((i) => i.id === 'living_monitor'); G.interact({ kind: 'inspect', ins }); });
  const clk = (min) => page.evaluate((m) => { window.__fc.G.state.phaseLeft = (19 * 60 - m) * 1000; }, min);
  const noPanel = async () => (await page.locator('.bc-panel, .bc-wrap').count()) === 0;
  const closeDlg = async () => { for (let k = 0; k < 6 && await page.locator('.dlg-box').count(); k++) { await page.locator('.dlg-box').last().tap().catch(() => {}); await page.waitForTimeout(300); } };
  const goWatch = EN ? /^Watch in the living room$/ : /^リビングで速報を見る$/;
  const settle = async () => { for (let k = 0; k < 10; k++) { if (!(await tapIf(EN ? /^(Next|OK|Close|Yes|Continue|Watch in the living room)$/ : /^(次へ|OK|閉じる|はい|進む|続ける|リビングで速報を見る)$/))) { const box = page.locator('.dlg-box'); if (await box.count()) await box.last().tap().catch(() => {}); else return; } await page.waitForTimeout(350); } };
  const fits = (n, sc) => { check(`${n}：スクリーンの板からはみ出す部品が無い`, !!sc && sc.over.length === 0, JSON.stringify(sc?.over)); check(`${n}：名前・得点・状況が切れていない`, !!sc && sc.cut.length === 0, JSON.stringify(sc?.cut)); if (EN) check(`${n}：英語の時、スクリーンの札・人数・観戦・案内に日本語が残っていない（競技名は、ほかの画面と同じく未翻訳）`, !!sc && !sc.jp, sc?.text.slice(0, 160)); };

  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  if (EN) { await page.getByRole('button', { name: /言語/ }).tap(); await page.waitForTimeout(400); check('英語に切り替わる', (await page.evaluate(() => document.documentElement.lang)) === 'en'); }
  await page.getByRole('button', { name: /開発者|Developer/ }).tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'DAY2 生活棟の自由時間' }).tap({ timeout: 8000 });
  console.log('… DAY2 の生活棟まで自動で進めています');
  for (let i = 0; i < 480 && (await st())?.phase !== 'house'; i++) await page.waitForTimeout(500);
  console.log('…', JSON.stringify(await st()));
  await settle();
  let s = await st();
  check('DAY2 の生活棟の自由時間から始まる', s && s.phase === 'house' && s.house === 'living', JSON.stringify(s));

  // ---- 開催前 ----
  await toDining(); await page.waitForTimeout(1200);
  let sc = await screen();
  await shot('before_screen');
  check('開催前：スクリーンに競技名・競技の画像・開始の案内・出場者', !!sc && sc.text.includes('18:00') && sc.emblem && sc.who.length > 0, JSON.stringify(sc));
  fits('開催前', sc);
  await inspectMonitor(); await page.waitForTimeout(700);
  check('開催前：スクリーンを調べても別の窓は開かない（一言だけ）', (await noPanel()) && (await page.locator('.dlg-box').count()) > 0);
  await closeDlg();

  // ---- 開催中 ----
  for (let i = 0; i < 80 && (await st()).phase !== 'watch'; i++) { await page.evaluate(() => { const s = window.__fc.G.state; if (s.phaseLeft > 1500) s.phaseLeft = 1500; }); await settle(); await page.waitForTimeout(400); }
  for (let i = 0; i < 20 && !(await page.getByRole('button', { name: goWatch }).count()); i++) await page.waitForTimeout(300);
  const asked = await tapIf(goWatch);
  await page.waitForTimeout(1200);
  s = await st();
  check('18:00：「リビングで速報を見る」でスクリーンの前へ行き、浮いた窓は出ない', asked && s.room === 'dining' && (await noPanel()) && !!(await screen()), JSON.stringify(s));
  check('18:00：監獄マッチの間も生活棟は自由時間（watch）', s.phase === 'watch', JSON.stringify(s));
  const rec = await page.evaluate(() => { const b = window.__fc.G.state.broadcast; return b ? { players: b.players, ranking: b.ranking } : null; });
  await clk(18 * 60 + 2); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('live_start');
  check('開催中：LIVE の札と出場者全員の札（顔）', !!sc && sc.live && sc.faces === rec.players.length && sc.tiles === rec.players.length, JSON.stringify(sc));
  check('開催中：出場の人数がスクリーンに出る', !!sc && sc.foot.includes(String(rec.players.length)), sc?.foot);
  fits('開催中（開始）', sc);
  await clk(18 * 60 + 25); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('live_mid');
  check('開催中：公開されている得点・途中経過が全員分出る（脱落とは出さない）', !!sc && sc.live && sc.tiles === rec.players.length && sc.out === 0, sc?.text.slice(0, 160));
  fits('開催中（途中）', sc);

  // ---- 観戦中に NPC と話す：会話のコマンドと台詞に、何も重ならない ----
  const npc = await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; const b = s.broadcast;
    const id = Object.keys(s.actors).find((p) => p !== 'hero' && s.actors[p].alive && !b.players.includes(p));
    sim.placeIn(s, id, 'dining', { x: 40, y: 8 }); s.actors[id].path = []; s.actors[id].goal = { kind: 'idle', until: s.simTime + 120000, note: 'watching' };
    void G.ui.talkTo(id, {});
    return id;
  });
  for (let i = 0; i < 20 && !(await page.locator('.talk-menu button').count()); i++) { await page.waitForTimeout(300); if (await page.locator('.dlg-box .dlg-next').count()) await page.locator('.dlg-box').last().tap().catch(() => {}); }
  await page.waitForTimeout(600);
  await shot('live_talk');
  const ov = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && +cs.opacity > 0.05; };
    const talk = [...document.querySelectorAll('.talk-menu button, .dlg-box')].filter(vis);
    const others = [...document.querySelectorAll('.bc-panel, .hud, .hud-band, .hud-log, .touch-act, .touch-stick, .prompt, .toast, .notice-btn')].filter(vis).filter((e) => !talk.some((t) => t.contains(e) || e.contains(t)));
    const hit = [];
    for (const a of talk) for (const b of others) { const p = a.getBoundingClientRect(), q = b.getBoundingClientRect(); if (p.left < q.right - 1 && q.left < p.right - 1 && p.top < q.bottom - 1 && q.top < p.bottom - 1) hit.push(`${a.className}|${a.textContent.trim().slice(0, 12)} × ${b.className}`); }
    return { talk: talk.length, hit };
  });
  check('会話中：会話のコマンドと台詞の枠に、ほかの表示が重ならない', ov.talk >= 2 && ov.hit.length === 0, JSON.stringify(ov));
  sc = await screen();
  check('会話中も、スクリーンの速報はそのまま映り、見ている人が出る', !!sc && sc.live && sc.foot.length > String(rec.players.length).length + 4, sc?.foot);
  await tapIf(EN ? /^End conversation$/ : /^会話を終える$/); await page.waitForTimeout(400);
  for (let k = 0; k < 8 && await page.locator('.overlay.layer.open, .dlg-box').count(); k++) { if (!(await tapIf(EN ? /^(End conversation|Decline|OK|Close|Next)$/ : /^(会話を終える|断る|OK|閉じる|次へ)$/))) { const box = page.locator('.dlg-box'); if (await box.count()) await box.last().tap().catch(() => {}); else await page.keyboard.press('Escape'); } await page.waitForTimeout(400); }

  await away(); await page.waitForTimeout(600);
  check('リビングを出るとスクリーンの板は消える', (await screen()) === null);
  await clk(18 * 60 + 52); await page.waitForTimeout(400);
  await toDining(); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('live_final');
  check('別の部屋にいる間も進み、戻ると最終の得点順（最下位の印、脱落とは書かない）', !!sc && sc.final && sc.last === 1 && sc.out === 0 && sc.tiles === rec.players.length, sc?.text.slice(0, 160));
  fits('最終結果', sc);
  // 出場者が多い日（7 人から 2 段）：一時的に全員を出場者にして、板に収まるか見る（見たら元に戻す）
  const saved = await page.evaluate(() => { const b = window.__fc.G.state.broadcast; const keep = JSON.stringify({ players: b.players, ranking: b.ranking, scores: b.scores }); const ids = Object.keys(window.__fc.G.state.actors).filter((p) => window.__fc.G.state.actors[p].alive); b.players = ids; b.ranking = ids; b.scores = Object.fromEntries(ids.map((p, i) => [p, 130 - i * 7])); return keep; });
  await page.waitForTimeout(900);
  sc = await screen();
  await shot('final_many');
  check('出場者が多い日（11 人）：全員の札が 3 段で出る', !!sc && sc.tiles === 11 && sc.last === 1, `${sc?.tiles}`);
  fits('出場者 11 人', sc);
  await page.evaluate((k) => { Object.assign(window.__fc.G.state.broadcast, JSON.parse(k)); }, saved);
  await page.waitForTimeout(600);
  s = await st();
  check('19:00 の発表までは誰も脱落していない', s.alive === 12 - (s.day - 1), JSON.stringify(s));

  // ---- 19:00 の発表 → 夜 ----
  await page.evaluate(() => { window.__fc.G.state.phaseLeft = 1000; });
  for (let i = 0; i < 60 && (await st()).phase !== 'night'; i++) { await settle(); await page.waitForTimeout(400); }
  s = await st();
  check('19:00 の発表の後、夜の自由時間へ', s.phase === 'night', JSON.stringify(s));
  const fin = await page.evaluate(() => { const s = window.__fc.G.state; return { ranking: s.today.prisonRanking, out: Object.values(s.actors).filter((a) => !a.alive && a.eliminatedDay === s.day).map((a) => a.id) }; });
  check('観戦の有無で結果は変わらない（18:00 に記録した順位と発表が同じ）', JSON.stringify(fin.ranking) === JSON.stringify(rec.ranking), `${rec.ranking.join(',')} / ${fin.ranking?.join(',')}`);
  await toDining(); await page.waitForTimeout(1200);
  sc = await screen();
  await shot('after_screen');
  check('終了後：最終順位と、確定した脱落', !!sc && sc.done && sc.out === 1 && sc.faces === rec.players.length && fin.out.length === 1, sc?.text.slice(0, 160));
  fits('終了後', sc);
  check('ページのエラーが無い', errs.length === 0, errs.slice(0, 3).join(' | '));
  const v = page.video();
  await ctx.close();
  if (v && out) fs.renameSync(await v.path(), `${out}/living_screen_${EN ? 'en' : 'ja'}.webm`);
  await browser.close();
  const ok = res.filter(Boolean).length;
  console.log(`\n${ok}/${res.length} OK`);
  process.exit(ok === res.length ? 0 : 1);
})();
