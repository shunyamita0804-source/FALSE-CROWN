// クラウン・テリトリー（DAY6）の「閉じられない画面・戻れない所が無いか」の点検。iPhone 横画面相当（IPHONE=1 で 932×430）。実機ではない。
// 会場（相談の時間）から開ける画面・重ねて開く画面を、プレイヤーと同じボタンで一つずつ開き、
//   (1) × か戻るで閉じられる（その位置と大きさを記録）
//   (2) 閉じた後に元の画面へ戻る
//   (3) 開いたまま相談の時間切れ・準備完了・NPC の申し出と重なっても、次の段階へ進めて操作できる
// を確かめる。2026-12-15 本人の実機「盤を見るを押すと×ボタンが無くて詰んだ」を受けて作った。
//   npm run build の後 IPHONE=1 sh scripts/with-preview.sh node scripts/check-ct-close.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  let total = 0, passed = 0;
  const rows = [];
  const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
  let n = 0;
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}_${name}.png` }); };
  const wait = (ms) => page.waitForTimeout(ms);
  const tapBtn = async (re) => { const b = page.getByRole('button', { name: re }); const c = await b.count(); for (let i = c - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false) && await v.isEnabled().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const tapSel = async (sel) => { const b = page.locator(sel); for (let i = (await b.count()) - 1; i >= 0; i--) { const v = b.nth(i); if (await v.isVisible().catch(() => false)) { await v.tap().catch(() => {}); return true; } } return false; };
  const info = () => page.evaluate(() => {
    const G = window.__fc.G, slot = G.state?.match;
    const base = { top: window.__fc.layer().top, hall: !!G.hall };
    if (!slot || slot.id !== 'ct') return { ...base, id: slot?.id ?? null };
    const s = slot.state, tb = s.tables[0];
    return { ...base, id: 'ct', phase: s.phase, round: s.round, step: s.talkStep, partner: s.teams?.[s.round]?.hero ?? null, turnOf: tb.order[tb.turn], placeTurnOf: tb.placeOrder[tb.turn], room: G.state.actors.hero.pos.room, seat: !!G.state.actors.hero.seat, left: slot.stageLeft };
  });
  /** いちばん手前の画面の中で、閉じる・戻るための操作（見えていて、その位置を押すと本当にその操作に当たるもの） */
  const closers = () => page.evaluate(() => {
    const ls = [...document.querySelectorAll('.layer:not(.layer-passive):not(.layer-covered)')];
    const topEl = ls[ls.length - 1];
    if (!topEl) return [];
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    return [...topEl.querySelectorAll('button')].filter(vis).filter((b) => b.classList.contains('btn-x') || /^(閉じる|戻る|やめる|会話を終える|会場へ戻る)$/.test((b.innerText || '').trim())).map((b) => {
      const r = b.getBoundingClientRect();
      const ring = b.querySelector('.btn-x-ring')?.getBoundingClientRect();
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      return { label: (b.getAttribute('aria-label') || b.innerText || '').trim(), cls: b.className, x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), ring: ring ? Math.round(ring.width) : null, cx, cy, reach: !!hit && (hit === b || b.contains(hit)) };
    });
  });
  const expire = () => page.evaluate(() => { const sl = window.__fcSlot; if (sl) sl.stageLeft = Math.min(sl.stageLeft, 600); });
  /** 画面を開き、× か戻るを押して閉じる。閉じた後の手前の画面が expect（省略時は開く前と同じ）か */
  const probe = async (name, open, expect) => {
    const before = await info();
    await open();
    await wait(1100);
    const mid = await info();
    const cs = await closers();
    await shot(name);
    const c = cs.find((x) => /btn-x/.test(x.cls)) ?? cs[0];
    const opened = mid.top !== before.top;
    if (!c) { rows.push({ name, opened: mid.top, close: 'なし' }); check(`${name}：閉じる操作がある`, false, JSON.stringify(mid)); return false; }
    await page.touchscreen.tap(c.cx, c.cy);
    await wait(900);
    const after = await info();
    const want = expect === undefined ? before.top : expect;
    const ok = opened && c.reach && after.top === want && after.hall === before.hall;
    rows.push({ name, opened: mid.top, close: `${c.label}（${c.x},${c.y} 押せる範囲 ${c.w}×${c.h}${c.ring ? `・丸 ${c.ring}` : ''}）`, back: after.top ?? '会場' });
    check(`${name}：開いて、${c.label}で閉じると${want ?? '会場'}へ戻る`, ok, `開いた画面=${mid.top} 閉じる=${c.label} ${c.x},${c.y} ${c.w}×${c.h}${c.ring ? ` 丸${c.ring}` : ''} 押せる=${c.reach} 閉じた後=${after.top}`);
    return ok;
  };
  /** 会話を開き、最初のあいさつ・申し出の台詞を送って、コマンドの並び（× あり）まで出す */
  const openTalk = async (id) => {
    page.evaluate((id) => { window.__fc.G.interact({ kind: 'npc', id }); }, id).catch(() => {});
    for (let k = 0; k < 12; k++) {
      await wait(400);
      if (await page.locator('.talk-x').isVisible().catch(() => false)) return true;
      const d = page.locator('.dlg-box').first();
      if (await d.isVisible().catch(() => false)) await d.tap().catch(() => {});
    }
    return page.locator('.talk-x').isVisible().catch(() => false);
  };
  /** 会話の時は NPC のそばに立つ（話す相手が遠いと G.interact が届かない場合に備えて、隣へ置く） */
  const nearTo = (id) => page.evaluate((id) => { const { G, sim } = window.__fc; const a = G.state.actors[id]; sim.placeIn(G.state, 'hero', a.pos.room, { x: a.pos.x + 1, y: a.pos.y }); }, id);
  /** 時間切れの後、次の段階（取る・置く）まで進み、詰まずに操作できるか */
  const afterExpire = async (label, want) => {
    let s = await info();
    const t0 = Date.now();
    while (Date.now() - t0 < 25000) {
      s = await info();
      if (s.phase === want) break;
      await wait(300);
    }
    await wait(1500);
    s = await info();
    await shot(`${label}_after`);
    const stray = await page.evaluate(() => [...document.querySelectorAll('.layer:not(.layer-passive)')].length);
    check(`${label}：時間切れで次の段階（${want}）へ進む`, s.phase === want, JSON.stringify({ phase: s.phase, top: s.top, layers: stray }));
    return s;
  };
  /** 自分の番が来たら取る／置く。結果・くじは次へ。want の段階まで進める */
  const playTo = async (want, maxMs = 120000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
      const s = await info();
      if (want(s)) return s;
      if (s.phase === 'pick' && s.turnOf === 'hero') {
        const slots = page.locator('.ct-slot.can');
        if (await slots.count()) { await slots.nth(Math.min(2 + s.round, (await slots.count()) - 1)).tap(); await wait(300); await tapBtn(/番を取る$/); }
      } else if (s.phase === 'place' && s.placeTurnOf === 'hero') {
        const cells = page.locator('.ct-cell.tap');
        const c = await cells.count();
        for (let k = 0; k < c; k++) { await cells.nth(k).click(); await wait(60); if (await page.locator('.ct-ghost.ok').count()) break; }
        await tapBtn(/ここに置く|石だけ置いて|置けない|このまま/);
      } else if (s.phase === 'result' || s.phase === 'lottery') {
        await tapBtn(/^(第\d+ラウンドへ|最終順位へ|ホールへ（相談）|会場へ|次へ)$/);
      }
      await wait(250);
    }
    return info();
  };
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /クラウン・テリトリー（7 人・1 卓）/ }).tap();
    for (let i = 0; i < 500; i++) {
      const s = await info().catch(() => ({}));
      if (s.id === 'ct' && s.hall && s.phase === 'talk') break;
      const dlg = page.locator('.dlg-box').first();
      if (await dlg.isVisible().catch(() => false)) await dlg.tap().catch(() => {});
      else if (!(await tapBtn(/^(次へ|OK|閉じる|始める|はじめる|ルールを確認した|競技を始める|ホールへ（相談）|会場へ向かう|練習せず本番へ)$/))) await wait(150);
      await wait(120);
    }
    // くじの画面を飛ばして会場へ（くじはボタンで先へ進むだけ）
    await wait(1500);
    await shot('hall_r1_step0');
    const npcs = await page.evaluate(() => window.__fcSlot.state.players.filter((p) => p !== 'hero'));

    // ---- 第1ラウンド 取る前の相談：会場から開ける画面を一つずつ ----
    console.log('-- 第1ラウンド 取る前の相談');
    await probe('R1取る前_盤を見る', () => tapSel('.hall-screen-btn'));
    await tapSel('.hall-screen-btn'); await wait(1000);
    await probe('R1取る前_盤を見る→ルール', () => tapSel('.mu-rules'), 'hallScreen');
    await tapSel('.ct-x'); await wait(800);
    check('盤を見る→ルール→× の後、会場へ戻る', (await info()).top === null);
    await probe('R1取る前_お知らせ', () => tapSel('.ntc-btn'));
    await probe('R1取る前_手帳', () => tapBtn(/^手帳$/));
    await probe('R1取る前_情報・約束', () => tapSel('.hall-info-btn'));
    await probe('R1取る前_準備完了の確認', () => tapSel('.hall-ready'));
    await nearTo(npcs[0]);
    await probe('R1取る前_会話', () => openTalk(npcs[0]));
    // 聞く：窓は開かず、相手が答えて会話の並び（× あり）に戻る
    await openTalk(npcs[0]);
    await tapBtn(/^聞く$/); await wait(1200);
    for (let k = 0; k < 6; k++) { if (await page.locator('.talk-x').isVisible().catch(() => false)) break; const d = page.locator('.dlg-box').first(); if (await d.isVisible().catch(() => false)) await d.tap().catch(() => {}); await wait(400); }
    await shot('R1取る前_会話→聞く');
    check('R1取る前_会話→聞く：答えの後、会話の並びと × に戻る', await page.locator('.talk-x').isVisible().catch(() => false), String((await info()).top));
    await tapSel('.talk-x'); await wait(600);
    // v2 の会話の札は聞く・伝える・頼む・組む（組むの 1 枚だけなので押すとそのまま組む。ふさぐ・約束の札は無い）
    for (const sub of ['伝える']) {
      await openTalk(npcs[0]);
      await probe(`R1取る前_会話→${sub}`, () => tapBtn(new RegExp(`^${sub}$`)), 'talk');
      await tapSel('.talk-x'); await wait(600);
    }
    check('会話の札を全部閉じた後、会場へ戻る', (await info()).top === null, JSON.stringify(await info()));

    // 組む（頼む・組む → 組む）
    for (const id of npcs) {
      if ((await info()).partner) break;
      await nearTo(id);
      if (!(await openTalk(id))) continue;
      await tapBtn(/^頼む・組む$/); await wait(500);
      if (await tapBtn(/^組む$/)) await wait(1800);
      for (let k = 0; k < 6; k++) { const d = page.locator('.dlg-box').first(); if (await d.isVisible().catch(() => false) && !(await page.locator('.talk-x').isVisible().catch(() => false))) { await d.tap().catch(() => {}); await wait(250); } else break; }
      await tapSel('.talk-x'); await wait(500);
    }
    const pt = (await info()).partner;
    check('R1：誰かと組める', !!pt, String(pt));
    if (pt) {
      // 会議（右端の札）：組んだ相手と会議室へ。札を押しても画面は開かず、歩いて行く案内だけ
      await tapSel('.ct-meet-btn'); await wait(900);
      await shot('R1_meet_btn');
      check('会議の札：押しても閉じられない画面は開かない', (await info()).top === null, JSON.stringify(await info()));
      const room = await page.evaluate((pt) => { const { G } = window.__fc; for (let k = 0; k < 400; k++) { const r = G.state.actors[pt].pos.room; if (r.startsWith('meeting_')) return r; G.tick(100); } return null; }, pt);
      await page.evaluate((rid) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: 10, y: 8 }); }, room);
      await wait(1200);
      await shot('R1_meeting_room');
      await probe('R1取る前_会議室で盤を見る', () => tapSel('.hall-screen-btn'));
      const sit = () => page.evaluate((rid) => { const { G, sim } = window.__fc; for (const seat of sim.furnitureOf(rid).seats) { G.interact({ kind: 'sit', seat }); if (G.state.actors.hero.seat) break; } }, room);
      await probe('R1取る前_会議室の卓（作戦ボード）', sit);
      check('作戦ボードを閉じた後、「作戦メニュー」で開き直せる', await page.locator('.strat-menu-btn').isVisible().catch(() => false));
      await probe('R1取る前_作戦メニューで開き直す', () => tapSel('.strat-menu-btn'));
      // 作戦ボードの中で開く小窓（あれば）
      await tapSel('.strat-menu-btn'); await wait(900);
      const inner = await page.evaluate(() => [...document.querySelectorAll('.ctm button')].filter((b) => b.offsetParent).map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim()));
      console.log('   作戦ボードの中のボタン:', inner.join(' | '));
      await shot('R1_planboard');
      await tapSel('.ctm-x'); await wait(700);
      await probe('R1取る前_会議室で準備完了の確認', () => tapSel('.hall-ready'));
    }

    // ---- 重なり①：盤を見るを開いたまま、取る前の相談が時間切れ ----
    await tapSel('.hall-screen-btn'); await wait(900);
    await shot('R1_screen_before_expire');
    await expire();
    await afterExpire('重なり①_盤を見るを開いたまま時間切れ', 'pick');
    await playTo((s) => s.phase === 'pick' && s.turnOf === 'hero');
    await shot('R1_pick');
    await probe('R1取る_ルール', () => tapSel('.mu-rules'), 'match');
    await playTo((s) => s.phase === 'talk' && s.step === 1 && s.hall);
    await wait(1500);
    await shot('hall_r1_step1');

    // ---- 第1ラウンド 取った後の相談 ----
    console.log('-- 第1ラウンド 取った後の相談');
    await probe('R1取った後_盤を見る', () => tapSel('.hall-screen-btn'));
    await probe('R1取った後_情報・約束', () => tapSel('.hall-info-btn'));
    const pt1 = (await info()).partner;
    if (pt1) {
      await page.evaluate(() => { const { G } = window.__fc; G.state.actors.hero.seat = null; });
      await nearTo(pt1);
      await probe('R1取った後_組んだ相手と会話', () => openTalk(pt1));
      const s1 = await info();
      if (s1.room?.startsWith('meeting_')) await probe('R1取った後_作戦メニュー', () => tapSel('.strat-menu-btn'));
    }
    // ---- 重なり②：準備完了の確認を開いたまま時間切れ ----
    await tapSel('.hall-ready'); await wait(800);
    await shot('R1_ready_dialog_before_expire');
    await expire();
    await afterExpire('重なり②_準備完了の確認を開いたまま時間切れ', 'place');
    {
      const cs = await closers();
      const s = await info();
      console.log('   時間切れ後の手前の画面:', s.top, cs.map((c) => c.label).join(','));
    }
    await playTo((s) => s.phase === 'result');
    await shot('R1_result');
    await playTo((s) => s.phase === 'talk' && s.step === 0 && s.round === 1 && s.hall);
    await wait(1200);

    // ---- 第2ラウンド：NPC からの組む申し出（会場の左上「話したそう」）を開いたまま時間切れ ----
    console.log('-- 第2ラウンド');
    let invite = false;
    await page.evaluate(() => { const sl = window.__fcSlot; sl.stageLeft = Math.min(sl.stageLeft, 75_000); });
    for (let k = 0; k < 120 && !invite; k++) {
      await wait(500);
      if (await page.locator('.choose-dlg').isVisible().catch(() => false)) { invite = true; break; }
      // NPC が自分から歩いて来て話しかけた時は、台詞を送る
      if ((await info()).top === 'talk') { const d = page.locator('.dlg-box').first(); if (await d.isVisible().catch(() => false)) await d.tap().catch(() => {}); continue; }
      const w = page.locator('.hall-waits button, .hall-waits .hall-wait');
      if (await w.count()) {
        await w.first().tap().catch(() => {});
        for (let j = 0; j < 10; j++) {
          await wait(400);
          if (await page.locator('.choose-dlg').isVisible().catch(() => false)) { invite = true; break; }
          const d = page.locator('.dlg-box').first();
          if (await d.isVisible().catch(() => false)) await d.tap().catch(() => {});
        }
        if (!invite) { await tapSel('.talk-x'); await wait(400); }
      }
    }
    if (invite) {
      await shot('R2_invite');
      const btns = await page.evaluate(() => [...document.querySelectorAll('.choose-dlg button')].filter((b) => b.offsetParent).map((b) => (b.innerText || b.getAttribute('aria-label') || '').trim()));
      console.log('   申し出の窓のボタン:', btns.join(' | '));
      check('NPC の申し出：受ける・断るのボタンがある', btns.length >= 2, btns.join(','));
      await expire();
      const s = await afterExpire('重なり③_NPCの申し出を開いたまま時間切れ', 'pick');
      check('重なり③：申し出の窓が残っていない', !(await page.locator('.choose-dlg').isVisible().catch(() => false)), String(s.top));
    } else {
      console.log('   （この回は NPC からの申し出が来なかった）');
      // 代わりに会話の札を開いたまま時間切れ
      await nearTo(npcs[1]);
      await openTalk(npcs[1]);
      await tapBtn(/^頼む・組む$/); await wait(600);
      await shot('R2_talk_sub_before_expire');
      await expire();
      await afterExpire('重なり③_会話の札を開いたまま時間切れ', 'pick');
    }
    await playTo((s) => s.phase === 'talk' && s.step === 1 && s.hall);
    await wait(1200);
    // ---- 重なり④：会話の札（頼む・組む）を開いたまま、取った後の相談が時間切れ ----
    await nearTo(npcs[2]);
    await openTalk(npcs[2]);
    await tapBtn(/^(頼む・組む|伝える)$/); await wait(600);
    await shot('R2_sub_before_expire');
    await expire();
    await afterExpire('重なり④_会話の札を開いたまま時間切れ', 'place');
    await playTo((s) => s.phase === 'talk' && s.step === 0 && s.round === 2 && s.hall);
    await wait(1200);

    // ---- 第3ラウンド：手帳を開いたまま時間切れ／準備完了の後に盤を見る ----
    console.log('-- 第3ラウンド');
    await tapBtn(/^手帳$/); await wait(900);
    await expire();
    // 手帳を開いている間は時計が止まる（全員の時計。手帳を閉じると続きから）。閉じると時間切れになり、取る画面へ進む
    await wait(2500);
    const s3 = await info();
    check('重なり⑤_手帳を開いている間は時計が止まり、手帳が手前に残る', s3.phase === 'talk' && s3.top === 'menu', JSON.stringify({ phase: s3.phase, top: s3.top }));
    await shot('重なり⑤_手帳を開いたまま時間切れ');
    await tapSel('.nb-close'); await wait(600);
    await afterExpire('重なり⑤_手帳を閉じると時間切れの続き', 'pick');
    await playTo((s) => s.phase === 'talk' && s.step === 1 && s.hall);
    await wait(1200);
    await tapSel('.hall-ready'); await wait(700); await tapBtn(/^(準備完了にする|はい|OK|準備完了)$/); await wait(700);
    await probe('R3取った後_準備完了の後に盤を見る', () => tapSel('.hall-screen-btn'));
    await expire();
    await afterExpire('R3_準備完了の後の時間切れ', 'place');
    const fin = await playTo((s) => s.id !== 'ct' || s.phase === 'done');
    await wait(1200);
    await shot('final');
    if (fin.phase === 'done') {
      const btns = await page.evaluate(() => [...document.querySelectorAll('.layer:not(.layer-covered) button')].filter((b) => b.offsetParent).map((b) => (b.innerText || '').trim()).filter(Boolean));
      check('最終順位：先へ進むボタンがある', btns.some((x) => /次へ|閉じる|結果|進む|OK/.test(x)), btns.join(','));
    }
  } catch (e) {
    check('途中で止まらない', false, String(e && e.stack || e));
  }
  check('画面のエラーなし', !errors.length, errors.slice(0, 3).join(' | '));
  console.log('\n画面ごとの結果');
  for (const r of rows) console.log(`- ${r.name}｜開いた画面 ${r.opened ?? '-'}｜${r.close}｜閉じた後 ${r.back ?? '-'}`);
  if (out) fs.writeFileSync(`${out}/result.json`, JSON.stringify(rows, null, 1));
  console.log(`${passed}/${total}`);
  await browser.close();
  process.exit(passed === total ? 0 : 1);
})();
