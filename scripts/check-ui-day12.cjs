// DAY1〜2 UI 納品（2026-11-30）を組み込んだ画面の確認。iPhone 横画面相当（844×390。IPHONE=1 で 932×430・ノッチ余白）。実機ではない。
// 写す画面：お知らせ一覧（4 種の印）・手帳の約束カード（状態の印）・ピースの受け渡し・同盟成立・同行の印・クラウン・ゲートの門（選ぶ・選んだ・一斉公開）。
// 日本語と英語の両方。文字のはみ出し、押せる範囲（44px 以上）、画像の読み込み失敗、画面の外へのはみ出しを数える。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-ui-day12.cjs [保存先]
const { chromium } = require('playwright');
const fs = require('fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const K = 'npc_02_kanzaki', M = 'npc_05_shiraishi';

  // 文字のはみ出し・小さすぎる押す所・読み込めなかった画像
  const audit = (page, sel) => page.evaluate((sel) => {
    const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const over = []; const small = []; const broken = []; const tiny = [];
    const root = document.querySelector(sel) || document.body;
    root.querySelectorAll('button, .btn, .tag, b, span, small, div').forEach((e) => {
      if (!vis(e) || !e.childElementCount && !e.textContent.trim()) return;
      if (e.matches('button, .btn, .tag') && (e.scrollWidth > e.clientWidth + 2 || e.scrollHeight > e.clientHeight + 4) && getComputedStyle(e).overflow !== 'visible') over.push(e.textContent.trim().slice(0, 30));
    });
    root.querySelectorAll('button').forEach((e) => { if (!vis(e)) return; const r = e.getBoundingClientRect(); if (r.height < 44 && r.width < 44 || r.height < 30) small.push(`${e.textContent.trim().slice(0, 16) || e.className} ${Math.round(r.width)}×${Math.round(r.height)}`); });
    root.querySelectorAll('img').forEach((e) => { if (vis(e) && e.complete && e.naturalWidth === 0) broken.push(e.getAttribute('src')); });
    // 文字の大きさ：画面上 11px 未満の文字
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (w.nextNode()) { const n = w.currentNode; if (!n.textContent.trim() || !n.parentElement || !vis(n.parentElement)) continue; const fs = parseFloat(getComputedStyle(n.parentElement).fontSize); if (fs < 11) tiny.push(`${n.textContent.trim().slice(0, 12)} ${fs}px`); }
    return { over, small, broken, tiny: tiny.slice(0, 6) };
  }, sel);
  const auditCheck = async (page, label, sel) => {
    const a = await audit(page, sel);
    check(`${label}：文字のはみ出しなし`, a.over.length === 0, JSON.stringify(a.over));
    check(`${label}：画像の読み込み失敗なし`, a.broken.length === 0, JSON.stringify(a.broken));
    check(`${label}：押す所が小さすぎない（44px 未満なし）`, a.small.length === 0, JSON.stringify(a.small));
    check(`${label}：11px 未満の文字なし`, a.tiny.length === 0, JSON.stringify(a.tiny));
  };

  for (const lang of ['ja', 'en']) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
    const failed = []; page.on('requestfailed', (r) => { if (/day12/.test(r.url())) failed.push(r.url()); }); page.on('response', (r) => { if (r.status() >= 400 && /day12/.test(r.url())) failed.push(`${r.status()} ${r.url()}`); });
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${n}.png` }); };
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap(); return true; } } return false; };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang === 'en') { await page.getByRole('button', { name: /言語|Language/ }).tap(); await page.waitForTimeout(400); }
    check(`[${lang}] 言語`, (await page.evaluate(() => document.documentElement.lang)) === lang);
    await page.getByRole('button', { name: /開発者|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /^(生活棟 廊下|Living Wing Hallway)$/ }).tap(); await page.waitForTimeout(1200);
    for (let i = 0; i < 4; i++) await tapIf(/^(断る|会話を終える|OK|Decline|End talk)$/);
    await page.evaluate(({ K, M, lang }) => {
      const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 250000;
      for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== K) { sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; } }
      sim.placeIn(s, 'hero', 'living_hallway', { x: 14, y: 5 }); s.actors.hero.pos.dir = 'left';
      sim.placeIn(s, K, 'living_hallway', { x: 16, y: 5 });
      s.actors[K].goal = { kind: 'follow', target: 'hero', note: 'private', until: s.simTime + 1e9 }; s.actors[K].busyUntil = 0;
      const n = window.__fc.core.notify;
      n(s, { kind: 'info', title: lang === 'en' ? 'New information' : '新しい情報', text: 'x'.repeat(10), from: K });
      n(s, { kind: 'report', title: lang === 'en' ? 'Report' : '報告', text: 'r', from: K, people: [K, M] });
      n(s, { kind: 'alliance', title: lang === 'en' ? 'Alliance' : '同盟成立', text: 'a', people: ['hero', K], from: 'self' });
      n(s, { kind: 'loan', title: lang === 'en' ? 'Loan overdue' : '返済の期限切れ', text: 'l', people: ['hero', K], from: 'self' });
      n(s, { kind: 'gift', title: lang === 'en' ? 'Gift' : '受け取り', text: 'g', people: ['hero', K], from: K });
      const d = (id, kind, status, extra = {}) => s.deals.push({ id, kind, from: 'hero', to: K, payNow: 0, payOnSuccess: 2, untilDay: s.day + 1, status, day: s.day, ...extra });
      d('u1', 'loan', 'active'); d('u2', 'loan', 'overdue'); d('u3', 'pledge', 'fulfilled'); d('u4', 'pledge', 'broken'); d('u5', 'pledge', 'cancelled');
    }, { K, M, lang });
    await page.waitForTimeout(600);
    // 同行の印（フィールド）
    await page.keyboard.down('ArrowLeft'); await page.waitForTimeout(900); await page.keyboard.up('ArrowLeft'); await page.waitForTimeout(900);
    const comp = await page.evaluate((K) => window.__fc.G.field?.companionMarkFor?.(K) ?? null, K);
    check(`[${lang}] 同行の相手の頭上に同行の印`, comp && comp.visible, JSON.stringify(comp));
    await shot('01_companion');
    // 話題を選ぶ（話題 4 種のアイコン）
    // 励ます・謝るの話題も出るように：前日の監獄に相手が入った記録と、相手の強い敵意を仮に置く
    const saved = await page.evaluate((K) => { const s = window.__fc.G.state; const r = s.actors[K]?.rel?.hero; const keep = { h: s.history.length, host: r ? r.hostility : null }; s.history.push({ day: s.day - 1, prisonRanking: [K], mainRanking: [] }); if (r) r.hostility = 40; return keep; }, K);
    await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(800);
    await tapIf(/^(話をする|Talk)$/); await page.waitForTimeout(600);
    const tic = await page.evaluate(() => [...document.querySelectorAll('.layer:last-child .ch-icw img.ch-ic.n')].map((e) => e.getAttribute('src').split('/').pop()));
    check(`[${lang}] 話題を選ぶ：雑談・近況・協力の打診・噂のアイコン`, ['topic_smalltalk_normal.png', 'topic_recent_normal.png', 'topic_cooperation_normal.png', 'topic_rumor_normal.png'].every((x) => tic.includes(x)), tic.join(','));
    check(`[${lang}] 話題を選ぶ：励ます・謝るのアイコン（第3便）`, ['topic_cheer_normal.png', 'topic_apology_normal.png'].every((x) => tic.includes(x)), tic.join(','));
    const icRows = await page.evaluate(() => [...document.querySelectorAll('.layer:last-child .btn.has-ic')].map((b) => Math.round(b.getBoundingClientRect().height)));
    check(`[${lang}] 話題の選択肢の高さがそろう`, icRows.length >= 6 && Math.max(...icRows) - Math.min(...icRows) <= 2, icRows.join(','));
    await shot('01b_topics'); await auditCheck(page, `[${lang}] 話題を選ぶ`, '.layer:last-child');
    for (let i = 0; i < 4; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(300); }
    for (let i = 0; i < 3; i++) await tapIf(/^(会話を終える|2人の会話を終える|End talk|End private talk)$/);
    await page.evaluate(({ K, saved }) => { const s = window.__fc.G.state; s.history.length = saved.h; const r = s.actors[K]?.rel?.hero; if (r && saved.host !== null) r.hostility = saved.host; }, { K, saved });
    // NPC からの同行の誘い：誘った人 → 同行の印 → 自分
    await page.evaluate((K) => window.__fc.core.brainEvent({ type: 'invite', npc: K }), K); await page.waitForTimeout(700);
    const inv = await page.evaluate(() => ({ slots: document.querySelectorAll('.layer:last-child .pc-slot').length, comp: document.querySelectorAll('.layer:last-child img.pc-comp').length, ring: document.querySelectorAll('.layer:last-child img.pc-ring').length }));
    check(`[${lang}] 同行の誘い：2 人の顔と同行の印`, inv.slots === 2 && inv.comp === 1 && inv.ring === 2, JSON.stringify(inv));
    await shot('01c_invite'); await auditCheck(page, `[${lang}] 同行の誘い`, '.layer:last-child');
    check(`[${lang}] 同行の誘いが画面内`, (await offscreen(page, '.pc-slot, .layer:last-child .btn')).length === 0);
    await tapIf(/^(断る|Decline)$/); await page.waitForTimeout(400);
    // 同盟の提案（返事待ち）と、断られた時の表示
    await page.evaluate((K) => { const { G } = window.__fc; G.state.actors[K].rel.hero.trust = -50; }, K);
    await page.evaluate((K) => { const s = window.__fc.G.state; s.actors[K].goal = undefined; }, K);
    await page.evaluate(() => window.__fc.ui.peopleFx('x', [{ id: 'hero', state: 'self', label: 'a' }, { id: 'npc_02_kanzaki', state: 'failed', label: 'b' }], 'alliance')); await page.waitForTimeout(500);
    check(`[${lang}] 断られた時：板の上に顔と「断った」の印`, await page.locator('.pc-fx .st-failed img.pc-st-ic').count() === 1);
    await shot('01d_ally_refused'); await page.waitForTimeout(1600);
    // 帯のお知らせボタン（ベル）
    check(`[${lang}] 帯のお知らせボタンにベルのアイコン`, await page.locator('.ntc-btn img[src*="notice_hud"]').count() === 1);
    // お知らせ
    await page.evaluate(() => window.__fc.ui.openNotices()); await page.waitForTimeout(500);
    const kinds = await page.evaluate(() => [...document.querySelectorAll('.ntc-row .ntc-kind')].map((e) => e.dataset.kind));
    check(`[${lang}] お知らせの行に種類の印（情報・報告・同盟・借り）`, ['info', 'report', 'alliance', 'loan'].every((k) => kinds.includes(k)), kinds.join(','));
    await shot('02_notices'); await auditCheck(page, `[${lang}] お知らせ`, '.layer:last-child');
    check(`[${lang}] お知らせが画面内`, (await offscreen(page, '.ntc-panel, .ntc-row')).length === 0);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // 手帳の約束
    await page.evaluate(() => window.__fc.ui.openMenu('deals')); await page.waitForTimeout(600);
    const st = await page.evaluate(() => [...document.querySelectorAll('.pcard .pc-status')].map((e) => e.dataset.st));
    check(`[${lang}] 約束カードに状態の印（有効・延滞・成功・失敗・取りやめ）`, ['pending', 'overdue', 'success', 'failed', 'cancelled'].every((k) => st.includes(k)), st.join(','));
    await shot('03_deals'); await auditCheck(page, `[${lang}] 約束カード`, '.layer:last-child .scroll');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // 手帳「状況」の数字の札
    await page.evaluate(() => window.__fc.ui.openMenu('status')); await page.waitForTimeout(500);
    check(`[${lang}] 手帳「状況」に数字の札 3 枚（所持ピース・生存者・棟）`, await page.locator('.st-plaque').count() === 3);
    await shot('03a_status'); await auditCheck(page, `[${lang}] 手帳「状況」`, '.layer:last-child .scroll');
    check(`[${lang}] 数字の札が画面内`, (await offscreen(page, '.st-plaque')).length === 0);
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // 関係図（顔の枠と凡例の線）
    await page.evaluate(() => window.__fc.ui.openMenu('relations')); await page.waitForTimeout(500);
    await page.locator('.rl-group').first().locator('.rl-seg').nth(2).tap(); await page.waitForTimeout(500);
    const rm = await page.evaluate(() => ({ ring: document.querySelectorAll('.rm-wrap img.rm-socket[src*="_ring"]').length, socket: document.querySelectorAll('.rm-wrap img.rm-socket').length, people: document.querySelectorAll('.rm-p').length, sel: document.querySelectorAll('.rm-p.me img.rm-socket[src*="portrait_selected"]').length, key: document.querySelectorAll('img.rm-keyimg').length }));
    check(`[${lang}] 関係図：全員の顔の枠（自分は選択の枠）と凡例の線 2 種`, rm.socket === rm.people && rm.ring === rm.people && rm.people >= 12 && rm.sel === 1 && rm.key === 2, JSON.stringify(rm));
    await shot('03b_relmap'); await auditCheck(page, `[${lang}] 関係図`, '.layer:last-child .scroll');
    await page.keyboard.press('Escape'); await page.waitForTimeout(400);
    // ピースの受け渡し（確認の画面と、成立後の動き）
    const dlg = page.evaluate((K) => window.__fc.ui.pieceDialog({ title: 'Give', from: 'hero', to: K, min: 1, max: 5, init: 2, okLabel: 'OK' }), K);
    await page.waitForTimeout(500); await shot('04_piece_dialog'); await auditCheck(page, `[${lang}] ピースの受け渡し`, '.pf-dialog');
    check(`[${lang}] 受け渡しの画面にピースの絵`, await page.locator('.pf-dialog img.pf-piece[src*="piece_particle"]').count() >= 1);
    await page.keyboard.press('Escape'); await dlg;
    await page.evaluate((K) => { const s = window.__fc.G.state; window.__fc.ui.pieceFly('hero', K, 3, { from: s.actors.hero.pieces + 3, to: s.actors[K].pieces - 3 }); }, K);
    await page.waitForTimeout(650); await shot('05_piece_fly');
    const parts = await page.locator('.pf-fly .pf-particle').count();
    check(`[${lang}] 受け渡しの動きでピースの粒が 3〜5 個飛ぶ`, parts >= 3 && parts <= 5, String(parts));
    await page.waitForTimeout(1600);
    // 同盟成立
    await page.evaluate(({ K, M }) => window.__fc.ui.allianceFx(['hero', K, M]), { K, M }); await page.waitForTimeout(1000); await shot('06_alliance');
    check(`[${lang}] 同盟成立：板の絵・顔の枠・つなぐ線の絵`, await page.locator('.af-fx.plate').count() === 1 && await page.locator('.af-fx .af-socket').count() === 3 && await page.locator('.af-fx img.af-link').count() === 2);
    check(`[${lang}] 同盟成立が画面内`, (await offscreen(page, '.af-fx, .af-p')).length === 0);
    await page.waitForTimeout(2000);
    // 翌日へ移る場面
    const dc = page.evaluate(() => window.__fc.ui.dayCard(2)); await page.waitForTimeout(900);
    check(`[${lang}] 翌日へ移る場面：朝の背景と「DAY 2」`, await page.locator('.daycard.on .daycard-bg').count() === 1 && /DAY 2/.test(await page.locator('.daycard-title').innerText()));
    await shot('07_daycard'); check(`[${lang}] 翌日の題が画面内`, (await offscreen(page, '.daycard-title')).length === 0);
    await page.locator('.daycard').tap(); await dc;
    check(`[${lang}] 押すと飛ばせて消える`, await page.locator('.daycard').count() === 0);
    check(`[${lang}] 新しい素材の読み込み失敗なし`, failed.length === 0, failed.slice(0, 3).join(' '));
    check(`[${lang}] 画面のエラーなし`, errs.length === 0, errs.slice(0, 2).join(' / '));
    await ctx.close();
  }

  // ================= クラウン・ゲート =================
  for (const lang of ['ja', 'en']) {
    const ctx = await newPhoneContext(browser);
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${lang}_${n}.png` }); };
    const tapIf = async (re) => { const b = page.getByRole('button', { name: re }); const n = await b.count(); for (let i = 0; i < n; i++) { const v = b.nth(i); if (await v.isVisible() && await v.isEnabled()) { await v.tap().catch(() => {}); return true; } } return false; };
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    if (lang === 'en') { await page.getByRole('button', { name: /言語|Language/ }).tap(); await page.waitForTimeout(400); }
    await page.getByRole('button', { name: /開発者|Developer/ }).tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: /DAY1 クラウン・ゲートのルール説明から/ }).tap(); await page.waitForTimeout(2000);
    for (let i = 0; i < 10 && !(await page.locator('.vt').count()); i++) { await tapIf(/^(次へ|OK|閉じる|Next|Close)$/); await page.waitForTimeout(400); }
    await tapIf(/^(説明を飛ばす|Skip.*)$/); await page.waitForTimeout(600);
    const st = () => page.evaluate(() => { const s = window.__fcSlot?.state; return s && { ph: s.phase, r: s.round, hall: !!window.__fc.G.hall }; });
    for (let i = 0; i < 60; i++) { const s = await st(); if (s?.hall && s.ph === 'talk') break; await tapIf(/^(次へ|OK|閉じる|作戦時間を始める|競技を始める|ホールへ.*|Next|Close|Start.*|To the hall.*)$/); await page.waitForTimeout(300); }
    // NPC が話しかけてこないように止める
    await page.evaluate(() => { const s = window.__fc.G.state; for (const id of window.__fcSlot.players) if (id !== 'hero') s.actors[id].busyUntil = 1e15; });
    await tapIf(/^(門を選ぶ|Choose a gate|Pick a gate|Choose gate)$/); await page.waitForTimeout(700);
    check(`[${lang}] 門を選ぶ画面に門の絵が 3 つ`, await page.locator('.cg-gate img.cg-art').count() >= 3, String(await page.locator('.cg-gate img.cg-art').count()));
    await shot('10_cg_pick'); await auditCheck(page, `[${lang}] 門を選ぶ`, '.layer:last-child');
    check(`[${lang}] 門の札が画面内`, (await offscreen(page, '.cg-gate')).length === 0, JSON.stringify(await offscreen(page, '.cg-gate')));
    await page.locator('.cg-gate[data-gate="red"]').first().tap(); await page.waitForTimeout(900);
    const pickedArt = await page.evaluate(() => document.querySelector('.cg-gate.picked img.cg-art')?.getAttribute('src') ?? '');
    check(`[${lang}] 選んだ門は「開いた門」の絵`, /gate_red_open/.test(pickedArt), pickedArt);
    await shot('11_cg_picked');
    // 締め切りまで飛ばして一斉公開
    await tapIf(/^(閉じる|Close)$/); await page.waitForTimeout(300);
    // 約束を 1 つ持たせておく（自分と 2 人：自分は赤、相手は赤と青）。公開後に約束の結果の印が出るか
    await page.evaluate(() => { const st = window.__fcSlot.state; const ps = window.__fcSlot.players.filter((x) => x !== 'hero'); st.offers.push({ id: 9999, round: st.round, from: 'hero', kind: 'propose', to: [ps[0], ps[1]], terms: { hero: 'red', [ps[0]]: 'red', [ps[1]]: 'blue' }, delivered: true, replies: { [ps[0]]: 'yes', [ps[1]]: 'yes' } }); });
    await page.evaluate(() => { window.__fcSlot.stageLeft = 500; });
    let rev = false;
    for (let i = 0; i < 40 && !rev; i++) { await page.waitForTimeout(400); rev = await page.locator('.cg-col img.cg-art').count() >= 3; }
    await page.waitForTimeout(2500);
    check(`[${lang}] 一斉公開の列に門の絵`, rev);
    const arts = await page.evaluate(() => [...document.querySelectorAll('.cg-col img.cg-art')].map((e) => e.getAttribute('src').split('/').pop()));
    const over = await page.evaluate(() => [...document.querySelectorAll('.cg-col.over')].map((e) => e.querySelector('img.cg-art')?.getAttribute('src').split('/').pop()));
    check(`[${lang}] 定員超過の門だけ ×（全員 0 点）の絵`, over.every((x) => /overcapacity/.test(x)) && arts.filter((x) => /overcapacity/.test(x)).length === over.length, `${arts.join(',')} over=${over.join(',')}`);
    const pm = await page.evaluate(() => [...document.querySelectorAll('img.cg-pm')].map((e) => e.getAttribute('src').split('/').pop()));
    check(`[${lang}] 公開後の約束に結果の印（約束どおり／違う門）`, pm.length >= 2 && pm.some((x) => /kept/.test(x)), pm.join(','));
    await shot('12_cg_reveal'); await auditCheck(page, `[${lang}] 一斉公開`, '.layer:last-child');
    check(`[${lang}] ゲートの画面のエラーなし`, errs.length === 0, errs.slice(0, 2).join(' / '));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? `全 ${res.length} 件成功` : `${res.filter((x) => !x).length} / ${res.length} 件失敗`);
  process.exit(res.every(Boolean) ? 0 : 1);
})();
