// セーブの耐久（2026-12-23）：大会を画面で進めながら、いろいろな所で突然落とし（保存の合図なしで読み込み直す）、「つづきから」で
//   ・落とす直前に保存されていた日・場面から始まる ・生き残りとメダルが変わらない ・その後もちゃんと先へ進む
// ことを確かめる。主人公の手は CPU と同じ考え方（__fcAuto）で出し、待つだけの時間は早める。Playwright の iPhone 横画面相当（実機ではない）。
//   npm run build の後に  sh scripts/with-preview.sh node scripts/check-resume.cjs [写真の保存先]
//   DAYS=1,2（始める日。その日の朝から翌朝まで。11 は結末に着くまで）  SEED=5  EVERY=6（だいたい何秒ごとに落とすか）  GIRL=1（女性の主人公）
//   MID=1（通しで遊ぶ代わりに、競技の途中のセーブを 4 か所ずつ開く）
//   SPAN=3（3 日続けて遊ぶ。EVERY=99999 と合わせると落とさずに続ける）
//   HIDE=1（落とす前に、アプリを離れた時の合図を出す）  DEBUG=1
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
const { compBot } = require('./comp-bot.cjs');
const out = process.argv[2]; if (out) fs.mkdirSync(out, { recursive: true });
const DAYS = (process.env.DAYS ?? '1,2,3,4,5,6,7,8').split(',').map(Number);
const SEED = Number(process.env.SEED ?? 5), EVERY = Number(process.env.EVERY ?? 6) * 1000, SPAN = Number(process.env.SPAN ?? 1);
const URL_ = 'http://localhost:4173/FALSE-CROWN/';
const ORDER = ['prologue', 'morning', 'gather', 'rules', 'strategy', 'main', 'reward', 'house', 'gatherPrison', 'prison', 'watch', 'elimination', 'night', 'curfew', 'ending'];
let rs = SEED * 7919 + 1; const rnd = () => { rs = (rs * 48271) % 2147483647; return rs / 2147483647; };
const saved = (page) => page.evaluate(() => { try { const s = JSON.parse(JSON.parse(localStorage.getItem('fc.save.main')).data); /* 受付で出すと決まって、まだ引いていないメダル（開き直すとすぐ引かれる） */ const owe = s.match?.id === 'comp' ? (s.match.state.charges ?? []).reduce((n, c) => n + (c.paid ? 0 : c.n), 0) : 0; return { day: s.day, phase: s.phase, alive: Object.values(s.actors).filter((a) => a.alive).length, pieces: Object.values(s.actors).reduce((n, a) => n + a.pieces, 0) - owe }; } catch { return null; } });
const live = (page) => page.evaluate(() => {
  const w = window.__fc, s = w?.G?.state;
  if (document.querySelector('.limitcard.on')) return { limit: true };
  if (!s) return { gone: true, title: !!document.querySelector('.title-screen'), text: document.body.innerText.slice(0, 80) };
  const m = s.match ?? (s.phase === 'morning' ? s.assembly?.slot : null);
  let sig = 0; if (m) { const j = JSON.stringify(m.state); for (let i = 0; i < j.length; i += 3) sig = (sig * 31 + j.charCodeAt(i)) | 0; }
  return { day: s.day, phase: s.phase, room: s.actors.hero.pos.room, alive: s.actors.hero.alive, n: Object.values(s.actors).filter((a) => a.alive).length, pieces: Object.values(s.actors).reduce((n, a) => n + a.pieces, 0), match: m?.id, sub: m ? `${m.state.phase ?? m.state.stage ?? m.state.step ?? ''}`.slice(0, 16) : '', sig, top: w.layer().top, hall: !!w.G.hall, act: w.G.fieldActive, pill: !!document.getElementById('stuck-pill'), fatal: document.querySelector('#fatal pre')?.textContent?.slice(0, 200), left: Math.round(s.phaseLeft), seen: s.seen.length + Object.keys(s.flags).length };
});
const drive = async (page) => { await page.evaluate(compBot, 10); await press(page); };
const press = (page) => page.evaluate(async () => {
  const G = window.__fc.G, s = G.state; if (!s) return;
  const sl = window.__fcSlot, vis = (b) => !!b.offsetParent;
  const m = s.match ?? s.assembly?.slot;
  const on = sl && sl === m && sl.state?.phase !== 'done';
  const topName = window.__fc.layer().top;
  // ポーカー：替えずに座る・練習は飛ばす・見せ合いは画面を押して早送り
  const sit = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '替えずに席につく' && vis(b)); if (sit) { sit.click(); return; }
  const lesson = document.querySelector('.pk-practice .pks-rule'); if (lesson) { lesson.click(); return; }
  const pks = document.querySelector('.pks'), fast = pks?.querySelector('[data-k="skip"]');
  // 砦・決勝：見せ場の台詞は、押すまで残る（▼）
  for (const nx of document.querySelectorAll('.fort-nx, .fn-nx')) nx.closest('.fort, .fin')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  if (fast && vis(fast)) fast.click(); else if (pks?.dataset.busy) pks.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  if (on && (!topName || topName === 'match' || topName === 'hallScreen')) { if (m.id === 'cin' && ['prep', 'plan', 'break'].includes(m.state.phase)) { if (!m.state.ready.hero) window.__fcSubmit?.({ t: 'ready' }); } else window.__fcAuto?.(); if (sl.stageLeft > 300) sl.stageLeft = 300; }
  if (topName === 'comp') return; // クラウン・カンパニーは comp-bot.cjs が遊ぶ
  // クラウン・バンク：場面を早送りし、自分の番は A に貯める（歩く操作の代わり）。ひとことと話は最初の札
  if (topName === 'cbank' && window.__cbk) {
    window.__cbkRate = 10; const v = window.__cbk.view(), open = (x) => { const e = document.querySelector(x); return !!e && !e.hidden; };
    if (v.phase === 'plan' && v.cur === 'hero') window.__cbk.send({ t: 'act', door: 'A', time: 25 });
    else if (open('.cbk-modal')) document.querySelector('.cbk-modal .main')?.click();
    else if (open('.cbk-cmd')) document.querySelector('.cbk-cmd [data-v="n"], .cbk-cmd [data-v="ok"], .cbk-cmd [data-v="fast"], .cbk-cmd button')?.click();
    else if (open('.cbk-nx')) window.__cbk.next();
    return;
  }
  // 会場を歩く間は早送り（画面が開いている間は止まる物なので、いつもの処理をそのまま余分に呼ぶ）
  if (G.cutscene && (!window.__fc.layer().modal || m?.id === 'ls')) for (let k = 0; k < 30 && G.cutscene; k++) { s.simTime += 50; G.cutscene(50); }
  const gp = [...document.querySelectorAll('.gather-panel button')].find((b) => /^(会場へ移動|準備できた)$/.test(b.textContent.trim()) && vis(b));
  if (gp && !document.querySelector('.dialog, .confirm')) { gp.click(); return; }
  // サバイバルは実際に歩いて遊ぶ所が多い：行き先は決めて準備し、画面で 60 秒遊んだら残りは CPU で終える
  if (on && m.id === 'ls') {
    if (m.state.phase === 'meet' && !m.state.p.hero.plan) { window.__fcSubmit({ t: 'plan', dest: ['food', 'water', 'fuel'][Math.floor(Math.random() * 3)] }); window.__fcSubmit({ t: 'ready' }); }
    const t0 = Number(sessionStorage.getItem('lsAt') || 0) || Date.now(); sessionStorage.setItem('lsAt', t0);
    if (Date.now() - t0 > 60000) { sessionStorage.removeItem('lsAt'); (await window.__fc.audit()).finishMatch(s); return; }
  }
  // ボタンの無い全画面の場面（開示・ゲージ・順位）は、人と同じように画面を押して進める
  // サバイバルの食事は「次へ」を押した時だけ進む（画面を押しても進まない）
  const eat = topName === 'lsMeal' && document.querySelector('.lsm-next'); if (eat) { eat.click(); return; }
  // 寝室の「一緒に寝ていい？」は暗い幕の上に選ぶ窓が出る。幕を押し続けると進まないので、窓を先に答える
  const scene = topName !== 'choose' && document.querySelector('.fhs, .rks, .aby, .lss, .lsv, .ls-night-veil'); if (scene) { scene.click(); return; }
  // アークのゲームの間の開示は約 25 秒。早送りしないと、見終わる前に落とし続けて終わらない。止まる所は最後のボタン（第2ゲームへ・希望せず参加・始める）
  const rv = document.querySelector('.arkc-rv');
  if (rv) { const bs = [...rv.querySelectorAll('button:not([disabled])')].filter(vis); if (bs.length) bs.at(-1).click(); else rv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return; }
  const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => l.querySelector('button:not([disabled])'));
  const top = layers[layers.length - 1];
  const dlg = document.querySelector('.dlg-screen, .dlg-box');
  if (top) {
    const bs = [...top.querySelectorAll('button:not([disabled])')].filter(vis), tx = (b) => b.textContent.trim();
    const pick = (topName === 'lsPane' && bs.find((b) => tx(b) === '×')) || bs.find((b) => /受け取る$/.test(tx(b))) || bs.find((b) => /^(次へ|閉じる|OK|決定|飛ばす|説明を飛ばす|ルールを確認した|本番へ|すぐ進む|始める|はじめる|スタート|確定する|見届ける|進む|続ける|移動する|会場へ向かう|結果へ進む|競技を始める|準備完了|作戦時間を始める|見ない（自由に過ごす）|見守る・応援する|使わない|断る|辞退する|スキップ|タイトルへ)$/.test(tx(b))) || bs.find((b) => /次へ|閉じる|やめる|立ち去る|用はない|Skip|会話を終える|飛ばす/.test(tx(b)));
    if (m?.id === 'ls' && topName !== 'story' && !bs.some((b) => /^(疑わない|交換を終える)$/.test(tx(b))) && Math.random() < 0.4) { const b = bs[Math.floor(Math.random() * bs.length)]; b?.click(); return; }
    const free = bs.find((b) => /^(疑わない|交換を終える)$/.test(tx(b))); if (free) { free.click(); return; }
    if (pick) { pick.click(); return; }
    if (!on) { const any = bs[bs.length - 1]; if (any) any.click(); else top.click(); }
    return;
  }
  if (dlg) { dlg.click(); return; }
  // 会場で主人公が歩いてする事（受付で受け取る・卓や演台に着く）は、その場所へ置いてから、いつもの行動を呼ぶ
  if (G.hall && G.guide && !G.heroBusy && G.fieldActive) {
    const h = s.actors.hero, { sim, rooms } = window.__fc;
    if (G.guide.to === 'reception' && h.pos.room === 'main_arena') { sim.placeIn(s, 'hero', 'reception'); return; }
    if (G.guide.to === 'reception' && h.pos.room === 'reception') { const ins = rooms.reception.inspects.find((i) => i.event === 'reception_desk'); h.pos = { room: 'reception', x: ins.x, y: ins.y, dir: 'up' }; h.path = []; h.step = undefined; G.interact({ kind: 'inspect', ins }); return; }
    if (G.guide.to === 'main_arena' && h.pos.room === 'reception') { sim.placeIn(s, 'hero', 'main_arena'); return; }
  }
  const tab = [...document.querySelectorAll('button')].find((b) => /^タブレットを\s*起動$/.test(b.textContent.trim()) && vis(b)); if (tab) { tab.click(); return; }
  const rdy = on && [...document.querySelectorAll('button')].find((b) => /^準備完了$/.test(b.textContent.trim()) && vis(b)); if (rdy && Math.random() < 0.05) { rdy.click(); return; }
  if (G.hall && s.phase === 'rules' && !G.guide && G.hall.hooks.fieldAct && !G.heroBusy) {
    const h = s.actors.hero, r = window.__fc.rooms[h.pos.room], old = { ...h.pos };
    for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) { h.pos = { ...old, x, y }; const a = G.hall.hooks.fieldAct(); if (a) { a.run(); return; } }
    h.pos = old;
  }
  if (s.phase === 'curfew') { G.skipFree(); return; }
  if (G.fieldActive && s.phaseLeft > 400) s.phaseLeft = 400;
});
const cont = async (page) => {
  for (let i = 0; i < 60; i++) {
    const b = page.getByRole('button', { name: 'つづきから', exact: true });
    if (await b.count() && await b.tap({ timeout: 2000 }).then(() => true, () => false)) return true; // 押せなかった時（混んでいて時間切れ）は押し直す。押せたのに始まらないのは、呼んだ側で失敗にする
    if (i % 3 === 2) await page.touchscreen.tap(400, 200).catch(() => {});
    await page.waitForTimeout(300);
  }
  return false;
};
(async () => {
  const browser = await chromium.launch();
  let fails = 0, kills = 0, asked = 0; const where = {};
  for (const day of DAYS) {
    const ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 });
    // 突然落ちた時は、離れる合図が届かない（こちらの保存の仕掛けより先に登録して止める）
    if (!process.env.HIDE) await ctx.addInitScript(() => { window.addEventListener('pagehide', (e) => e.stopImmediatePropagation(), true); document.addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true); });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e.stack ?? e).slice(0, 700)));
    const fail = async (why) => { fails++; const st = await live(page).catch(() => null); console.log(`FAIL DAY${day} ${why} ${JSON.stringify(st)} ${errs.slice(-2).join(' | ')}`); if (out) await page.screenshot({ path: `${out}/fail_${day}_${fails}.png` }); };
    await page.goto(URL_); await page.waitForTimeout(1200);
    const made = await page.evaluate(async ([day, seed, girl]) => {
      const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
      for (let i = 0; i < 60; i++) {
        const s = a.useNewDay1(a.newGame({ gender: girl ? 'f' : 'm', name: '試験 太郎', seed: seed * 100 + i, castMode: 'random' }));
        s.flags.heroJob = 'student'; s.flags.rules = 'v11'; s.flags.openingDone = true;
        if (day > 1 && !(await a.autoAdvance(s, day, 'morning'))) continue;
        s.phase = 'morning'; if (day > 1) s.flags.introDone = true;
        a.saveGame(s); return seed * 100 + i;
      }
      return null;
    }, [day, SEED, !!process.env.GIRL]);
    // MID=1：その日の競技と奈落マッチを、CPU で途中まで進めた所のセーブから「つづきから」で開き、進むことを確かめる
    if (process.env.MID) {
      for (const phase of ['main', 'prison']) for (const frac of [0.12, 0.35, 0.6, 0.88]) {
        // 前の回の大会が動いたままだと、次の状態を作る時に顔ぶれが入れ替わって、動いている方が落ちる
        await page.reload(); await page.waitForTimeout(700);
        const id = await page.evaluate(async ([day, seed, phase, frac]) => {
          const a = await window.__fc.audit(); localStorage.removeItem('fc.save.boot');
          for (let i = 0; i < 80; i++) {
            const s = a.useNewDay1(a.newGame({ gender: 'm', name: '試験 太郎', seed: seed * 1000 + i, castMode: 'random' }));
            Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true });
            if (!(await a.autoAdvance(s, day, phase)) || !a.midMatch(s, frac)) continue;
            a.saveGame(s); return s.match.id;
          }
          return null;
        }, [day, SEED, phase, frac]);
        if (!id) { console.log(`  DAY${day} ${phase} ${frac}：途中の状態を作れなかった`); continue; }
        const tag = `DAY${day} ${id} ${Math.round(frac * 100)}%`;
        await page.reload(); await page.waitForTimeout(500); kills++;
        if (!(await cont(page))) { await fail(`${tag}「つづきから」が押せない`); continue; }
        const sigs = new Set(), t0 = Date.now(); let ok = false, st = null;
        while (Date.now() - t0 < 60000 && !ok) {
          await page.waitForTimeout(100); await drive(page).catch(() => {}); st = await live(page).catch(() => null); if (!st || st.gone) continue;
          if (st.fatal || st.pill) break;
          sigs.add(`${st.phase}:${st.sub}:${st.sig}`); ok = sigs.size >= 6 || st.phase !== phase;
        }
        if (ok) console.log(`  OK ${tag} ${st.sub}`); else await fail(`${tag} から進まない`);
      }
      if (errs.length) { fails++; console.log(`DAY${day} エラー ${errs.length}: ${errs[0]}`); }
      await ctx.close(); continue;
    }
    if (made === null) { console.log(`DAY${day} の状態を作れなかった`); fails++; continue; }
    await page.reload(); await page.waitForTimeout(800);
    if (!(await cont(page))) { await fail('はじめの「つづきから」が押せない'); continue; }
    let told = false, key = '', since = Date.now(), nextKill = Date.now() + EVERY, last = null, end = null; let trace = 0, poke = 0; const seen = [], spots = new Set();
    for (;;) {
      await page.waitForTimeout(100);
      let st; try { await drive(page); st = await live(page); } catch (e) { if (/navigation|destroyed|closed/i.test(String(e))) { await page.waitForTimeout(500); continue; } throw e; }
      if (st.limit) { end = '日の上限'; break; }
      if (st.gone) { if (last && Date.now() - since > 8000) { end = 'タイトルへ戻った'; if (last.alive !== false) await fail('急にタイトルへ戻った ' + JSON.stringify(last)); break; } if (Date.now() - since > 60000) { await fail('始まらない'); break; } continue; }
      if (st.day >= day + SPAN && st.phase === 'morning') { end = '翌朝まで進んだ'; break; }
      if (st.phase === 'ending') { end = '結末に着いた'; break; }
      if (!st.alive) { end = '主人公が脱落'; break; }
      if (st.fatal) { await fail('エラーの画面 ' + st.fatal); break; }
      if (st.pill) { await fail('進まない時の札が出た'); break; }
      if (last && (ORDER.indexOf(st.phase) < ORDER.indexOf(last.phase) && st.day === last.day)) await fail(`場面が戻った ${last.phase} → ${st.phase}`);
      last = st; if (!seen.includes(st.phase)) { seen.push(st.phase); if (process.env.DEBUG) console.log('  ', day, st.phase, JSON.stringify(st)); }
      const k = [st.day, st.phase, st.match, st.sig, st.seen, st.hall].join('|');
      if (k !== key) { key = k; since = Date.now(); told = false; }
      else if (process.env.DEBUG && Date.now() - since > 12000 && !told) { told = true; console.log('   12 秒進まない', JSON.stringify(st), await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim().slice(0, 20)).join(' / '))); if (out) await page.screenshot({ path: `${out}/slow_${day}_${st.phase}.png` }); }
      // 台本が押し方を知らない画面：6 秒変わらなければ、いちばん手前の画面の最後のボタンを押す（人なら迷わず押せる「休憩へ」など）
      else if (Date.now() - since > 6000 && Date.now() > poke) { poke = Date.now() + 1500; await page.evaluate(() => { const ls = [...document.querySelectorAll('.layer:not(.layer-passive), .overlay')].filter((l) => l.offsetParent !== null || getComputedStyle(l).position === 'fixed'); const bs = [...(ls.at(-1) ?? document).querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent); (bs.at(-1) ?? ls.at(-1))?.click(); }).catch(() => {}); }
      else if (Date.now() - since > Number(process.env.WAIT ?? 90) * 1000) { await fail('90 秒進まない'); break; }
      // 初めて見る場面・段階では、入ってすぐ〜2.5 秒のどこかで必ず 1 回落とす。あとはときどき
      if (process.env.TRACE && Date.now() > trace) { trace = Date.now() + 4000; console.log('   ..', JSON.stringify(st).slice(0, 260), await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim().slice(0, 14)).join('/').slice(0, 260)), process.env.TRACE.length > 1 ? await page.evaluate((x) => { try { return JSON.stringify(eval(x)); } catch (e) { return String(e); } }, process.env.TRACE) : ''); }
      const spot = `${st.phase}:${st.match ?? ''}:${st.sub}:${st.hall}:${st.top ?? ''}`;
      if (!spots.has(spot) && EVERY < 1e6) { spots.add(spot); nextKill = Math.min(nextKill, Date.now() + rnd() * 2500); }
      if (Date.now() < nextKill) continue;
      // 突然落とす
      const want = await saved(page); kills++; const tag = `${st.phase}${st.match ? `:${st.match}` : ''}${st.sub ? `/${st.sub}` : ''}${st.hall ? ':会場' : ''}${st.top ? `[${st.top}]` : ''}`; where[tag] = (where[tag] ?? 0) + 1;
      if (process.env.DEBUG) console.log('   落とす', tag, JSON.stringify(want));
      await page.reload(); await page.waitForTimeout(600);
      if (!(await cont(page))) { await fail(`${tag} で落とした後「つづきから」が無い`); break; }
      let got = null;
      for (let i = 0; i < 100 && !got; i++) { await page.waitForTimeout(80); const go = page.getByRole('button', { name: '続きから開く', exact: true }); if (await go.count().catch(() => 0)) { asked++; await go.tap({ timeout: 1000 }).catch(() => {}); } const x = await live(page).catch(() => null); if (x && !x.gone) got = x; if (x?.limit) break; }
      if (!got) { await fail(`${tag} で落とした後、始まらない`); break; }
      if (got.day !== want.day || got.phase !== want.phase) { const next = (ORDER.indexOf(got.phase) >= ORDER.indexOf(want.phase) && got.day === want.day) || (want.phase === 'curfew' && got.day === want.day + 1 && got.phase === 'morning'); if (!next) await fail(`${tag} で落とした後 ${want.day} ${want.phase} のはずが ${got.day} ${got.phase}`); }
      if (got.n !== want.alive || got.pieces !== want.pieces) { const shop = got.match === 'ls' && got.sub === 'forming' && got.n === want.alive && got.pieces < want.pieces; /* サバイバルの会場に入った時、NPC が受付で道具と交換する（1 回だけ） */ if (got.phase === want.phase && !shop) await fail(`${tag} で落とした後、人数かメダルが変わった ${want.alive}/${want.pieces} → ${got.n}/${got.pieces}`); }
      last = { ...got, phase: want.phase, day: want.day }; since = Date.now(); key = '';
      nextKill = Date.now() + EVERY * (0.25 + rnd() * 1.5);
    }
    console.log(`DAY${day} seed ${made}：${end ?? '止まった'}　${seen.join(' > ')}　${errs.length ? `エラー ${errs.length}: ${errs[0]}` : ''}`);
    if (errs.length) fails++;
    await ctx.close();
  }
  console.log(`落とした回数 ${kills}（開けないか聞いた ${asked}）：${Object.entries(where).map(([k, n]) => `${k}×${n}`).join('、')}`);
  console.log(fails ? `NG ${fails} 件` : 'ALL OK');
  await browser.close(); process.exit(fails ? 1 : 0);
})();
