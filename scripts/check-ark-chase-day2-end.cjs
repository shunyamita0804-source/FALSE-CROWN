// DAY2 の本編 PANDEMIC ARK（12-13 から追いかけっこ版）を本番の流れで最後まで。check-ark-day2-end.cjs（会議あり＝旧版）の追いかけっこ版。
// 開発者メニューの「パンデミック・アーク新」（DAY1 は新 DAY1 を自動対戦）から、受付 → 説明 → 2ゲーム（それぞれ探索3ラウンド・間10秒、間に真相の開示と役職の引き直し）→ 結果 → 大会の結果・棟分け → DAY2 の奈落マッチか DAY3 の朝。
// 主人公は動かない（感染されれば幽霊）。会場の時計は早送りする。手で遊んだ確認ではない。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-ark-chase-day2-end.cjs [写真の保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const fs = require('node:fs');
(async () => {
  const out = process.argv[2];
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const res = [];
  const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  try {
    await page.goto(process.env.ARK_PREVIEW_URL || 'http://localhost:4173/FALSE-CROWN/');
    await page.evaluate(() => localStorage.setItem('fc.devDayLimitOff', '0'));
    await page.getByText('開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: /^パンデミック・アーク新/ }).tap();
    // 受付の前まで（DAY1 の自動対戦 → DAY2 の朝 → ゲームホール）
    for (let i = 0; i < 400; i++) {
      const ok = await page.evaluate(() => { const G = window.__fc.G; return !!(G.hall && G.state?.match?.id === 'ark' && G.state.phase === 'rules'); }).catch(() => false);
      if (ok) break;
      const skip = page.locator('.vt-skipall').first(), dlg = page.locator('.dlg-box').first();
      if (await skip.isVisible().catch(() => false)) await skip.tap();
      else if (await dlg.isVisible().catch(() => false)) await dlg.tap();
      else { const b = page.getByRole('button', { name: /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した)$/ }).first(); if (await b.isVisible().catch(() => false)) await b.tap(); }
      await page.waitForTimeout(100);
    }
    await page.waitForTimeout(1500);
    await shot('00-hall-before-reception');
    check('受付室へ行く案内（矢印か文）が出ている', await page.evaluate(() => !!window.__fc.G.guide && window.__fc.G.guide.to === 'reception'));
    check('新しい大会の DAY2 は追いかけっこ版（protocol 3）', await page.evaluate(() => window.__fc.G.state.match.state?.protocol === 3));
    if (process.env.STOP_AT_RECEPTION) { await browser.close(); return; }
    const door = async (from, id) => {
      await page.evaluate(({ from, id }) => { const { G, rooms } = window.__fc; const a = G.state.actors.hero, d = rooms[from].doors.find((d) => d.id === id); a.pos = { room: from, ...d.tiles[0], dir: d.dir }; a.path = []; a.route = []; a.step = undefined; G.interact({ kind: 'door', door: d }); }, { from, id });
      await page.waitForTimeout(1400);
    };
    // NPC 10 人が受付で受け取ってホールへ戻るまで時計を早める（歩くのは本物）
    await page.evaluate(async () => {
      const G = window.__fc.G, st = G.state, ids = st.match.players.filter((id) => id !== 'hero');
      for (let n = 0; n < 6000; n++) {
        G.tick(100);
        if (n % 25 === 0) await new Promise((r) => setTimeout(r, 10));
        if (ids.every((id) => st.flags[`arkTablet:${st.day}:${id}`] && st.actors[id].pos.room === 'main_arena')) break;
      }
    });
    // 受付でタブレットを受け取る（人が歩いてするところだけ、扉と受付台を直接呼ぶ）
    await door('main_arena', 'to_reception');
    await page.evaluate(() => { const { G, rooms } = window.__fc; const ins = rooms.reception.inspects.find((i) => i.event === 'reception_desk'); G.state.actors.hero.pos = { room: 'reception', x: ins.x, y: ins.y, dir: 'up' }; G.interact({ kind: 'inspect', ins }); });
    for (const name of ['タブレットを受け取る', '役職希望を選び、タブレットを起動', '希望せずランダムで参加', '電源を入れる', '役職を確認した']) {
      if (name === '電源を入れる') {
        // 12-15 の携帯ライト（メダルがある時だけ聞かれる）は借りない
        const power = page.getByRole('button', { name, exact: true }), noLight = page.getByRole('button', { name: '借りない', exact: true });
        await power.or(noLight).first().waitFor({ state: 'visible', timeout: 15000 });
        if (await noLight.isVisible().catch(() => false)) await noLight.tap();
      }
      await page.getByRole('button', { name, exact: true }).tap({ timeout: 15000 });
      await page.waitForTimeout(name === '電源を入れる' ? 900 : 250);
    }
    await page.getByRole('button', { name: '閉じる', exact: true }).last().tap();
    await door('reception', 'to_hall');
    check('受付でタブレットを受け取りホールへ戻った', await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room === 'main_arena'));
    const seen = { phases: new Set(), councils: 0, rounds: 0, arkDone: false, final: false, limit: false, houses: null, councilShots: 0 };
    let lastCouncil = null, lastLog = 0;
    for (let i = 0; i < 4000; i++) {
      const st = await page.evaluate(() => {
        const G = window.__fc.G, s = G.state;
        if (document.querySelector('.limitcard.on')) return { limit: true, day: s?.day, phase: s?.phase };
        if (!s) return { gone: true };
        const m = s.match?.id === 'ark' ? s.match.state : null;
        return {
          day: s.day, phase: s.phase, arkOpen: !!s.flags.arkOpen, hall: !!G.hall,
          ark: m ? { phase: m.phase, round: m.round, game: m.game, council: null, done: m.phase === 'done' || !!m.winner } : null,
          top: window.__fc.layer().top,
          heroAlive: m ? !!m.p?.hero?.alive : true,
          bgm: window.__fc.Sound.bgmId,
        };
      }).catch((e) => ({ err: String(e) }));
      if (st.err) { await page.waitForTimeout(200); continue; }
      if (st.limit) { seen.limit = st; break; }
      // 遊べる日の上限が DAY3 になった（12-11）ので、DAY2 を眠り終えて DAY3 の朝に着いたら終わり
      if (seen.arkDone && st.day >= 3) { seen.next = st; break; }
      // 奈落マッチ（その日の競技）は主人公の操作が要るので、そこまで来たら止める。夜から先は check-play-limit.cjs で確かめる
      if (seen.houses && st.phase === 'prison' && st.top === 'match') { seen.prison = true; await shot('prison'); break; }
      if (seen.houses && ['house', 'night', 'curfew', 'evening'].includes(st.phase) && seen.arkDone) seen.after = st.phase;
      if (st.gone) break;
      if (st.ark) {
        seen.phases.add(st.ark.phase);
        seen.rounds = Math.max(seen.rounds, st.ark.round);
        seen.games = Math.max(seen.games ?? 1, st.ark.game ?? 1);
        if (st.ark.council && st.ark.council !== lastCouncil) {
          if (st.ark.council.endsWith(':situation') || !lastCouncil || lastCouncil.split(':')[0] !== st.ark.council.split(':')[0]) seen.councils++;
          lastCouncil = st.ark.council;
          if (process.env.DBG && !seen.dbg) { seen.dbg = 1; console.log('DBG', JSON.stringify(await page.evaluate(() => { const s = window.__fc.G.state.match.state, c = s.council; const out = {}; for (const t of Object.keys(c.p)) { if (!c.p[t].alive) continue; const obs = Object.keys(c.p).filter((o) => o !== t && o !== 'hero' && c.p[o].alive); const avg = (fn) => Math.round(obs.reduce((a, o) => a + fn(o), 0) / obs.length); out[t] = [c.p[t].role, avg((o) => c.susp[o]?.[t] ?? 0), avg((o) => c.rel[o]?.[t]?.f ?? 0), avg((o) => c.rel[o]?.[t]?.c ?? 0)]; } return { out, facts: c.facts.map((f) => `${f.kind}:${f.owner}>${f.who}@${f.slot}`) }; }))); }
          if (seen.councilShots < 6) { seen.councilShots++; await shot(`c${String(seen.councilShots).padStart(2, '0')}-${st.ark.council.replace(':', '-')}`); }
        }
        if (st.ark.done) seen.arkDone = true;
        (seen.bgm ??= {})[st.ark.council ? 'council-' + st.ark.council.split(':')[1] : st.ark.phase] ??= new Set();
        seen.bgm[st.ark.council ? 'council-' + st.ark.council.split(':')[1] : st.ark.phase].add(st.bgm);
        if (st.ark.phase === 'explore' && !st.heroAlive && !seen.spectator) { seen.spectator = true; await page.waitForTimeout(600); await shot('spectator'); }
      }
      if (Date.now() - lastLog > 4000) { lastLog = Date.now(); console.log('…', JSON.stringify(st)); }
      // ARK の最終結果
      const fin = page.locator('[data-testid="arkc-result"]');
      if (await fin.isVisible().catch(() => false)) {
        if (!seen.final) { seen.final = true; await page.waitForTimeout(800); await shot('final'); check('ARK の最終結果（11 人の役職と点数）', (await page.locator('.arkc-final .ark2-score-row').count()) === 11); }
      }
      const acted = await page.evaluate(() => {
        const G = window.__fc.G, s = G.state;
        const pref = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /希望せずランダムで参加/.test(b.textContent));
        if (pref) { pref.click(); return 'pref'; }
        const skip = document.querySelector('.vt-skipall'); if (skip && skip.offsetParent) { skip.click(); return 'skip'; }
        // 真相の開示・ゲームの間：ボタンが出たら押し、演出はタップで早送り
        const rv = document.querySelector('[data-testid="arkc-reveal"]');
        if (rv) { const b = [...rv.querySelectorAll('button')].find((b) => /^第2ゲーム/.test(b.textContent.trim())); if (b) b.click(); else rv.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); return 'reveal'; }
        // 会議の画面は時間で進む（主人公は選ばない）。それ以外の層は先へ
        const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => !l.classList.contains('arkc-fullmap'));
        const top = layers[layers.length - 1];
        if (top) {
          const bs = [...top.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent);
          const pick = (bs.find((b) => b.classList.contains('vt-next'))) || bs.find((b) => /^(早送りする)$/.test(b.textContent.trim())) || bs.find((b) => /^(次へ|OK|閉じる|始める|はじめる|ルールを確認した|決定|飛ばす|受け取る)$/.test(b.textContent.trim())) || bs.find((b) => /次へ|閉じる|OK|やめる|Skip/.test(b.textContent)) || bs[bs.length - 1];
          if (pick) { pick.click(); return 'layer:' + pick.textContent.trim().slice(0, 12); }
        }
        const dlg = document.querySelector('.dlg-screen, .dlg-box'); if (dlg && dlg.offsetParent) { dlg.click(); return 'dlg'; }
        const hallBtn = [...document.querySelectorAll('button')].find((b) => b.offsetParent && /^(次へ|ルールを確認した|始める)$/.test(b.textContent.trim()));
        if (hallBtn) { hallBtn.click(); return 'btn:' + hallBtn.textContent.trim(); }
        // 時間を早める：ARK の会場は会場の時計、それ以外はふだんの時計
        if (G.hall?.slot) { G.hall.slot.stageLeft -= 3000; for (let k = 0; k < 8; k++) G.tick(100); return 'hall'; }
        if (s.phase === 'curfew') { G.skipFree(); return 'sleep'; }
        if (s.phaseLeft > 0.05) s.phaseLeft = 0.01;
        return 'time';
      }).catch(() => 'err');
      if (acted === 'err') await page.waitForTimeout(200);
      await page.waitForTimeout(acted === 'hall' ? 40 : 110);
      if (seen.arkDone && !seen.houses) {
        const h = await page.evaluate(() => { const s = window.__fc.G.state; return s && !s.flags.arkOpen && s.actors.hero.house ? { hero: s.actors.hero.house, main: s.today.mainRanking?.length ?? 0, prison: Object.values(s.actors).filter((a) => a.alive && a.house === 'prison').length } : null; }).catch(() => null);
        if (h) seen.houses = h;
      }
    }
    await shot('end');
    check('ARK を通った（探索・休憩・結果）', ['explore', 'done'].every((p) => seen.phases.has(p)), [...seen.phases].join(','));
    check('2ゲームを通った', seen.games === 2, `G${seen.games}`);
    check('1ゲームは最大 3 ラウンド', seen.rounds >= 1 && seen.rounds <= 3, `R${seen.rounds}`);
    check('ARK が終わり最終結果が出た', seen.arkDone && seen.final);
    check('大会の結果が入り棟分けされた', !!(seen.houses && seen.houses.main > 0 && seen.houses.prison === 4), JSON.stringify(seen.houses));
    check('ARK の後、DAY2 の奈落マッチか、眠って DAY3 まで進んだ（DAY2 では止まらない）', !!(seen.prison || (seen.next && seen.next.day === 3)) && !seen.limit, seen.prison ? '奈落マッチの画面（主人公が奈落棟）' : JSON.stringify(seen.next || seen.limit));
    const bg = Object.fromEntries(Object.entries(seen.bgm || {}).map(([k, v]) => [k, [...v]]));
    const only = (k, id) => !bg[k] || bg[k].every((b) => b === id);
    check('BGM：探索は Deep Haze（match_ark）、休憩はいつもの競技の曲（match_main）', only('explore', 'match_ark') && only('break', 'match_main') && !!bg.explore, JSON.stringify(bg));
    check('ブラウザのエラーなし', errors.length === 0, errors.slice(0, 3).join(' | '));
  } catch (e) {
    await shot('failure');
    console.error(e);
    res.push(false);
  } finally {
    await browser.close();
  }
  console.log(`${res.filter(Boolean).length}/${res.length}`);
  if (res.some((r) => !r)) process.exitCode = 1;
})();
