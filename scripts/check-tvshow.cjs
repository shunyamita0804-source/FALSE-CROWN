// リアリティ番組（app/tvshow.ts、2026-12-10）：開発者メニューの「番組」から、朝の番組（生活棟・奈落棟）・告白部屋・合コンの夜を最後まで進められるか。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-tvshow.cjs [写真の保存先]（IPHONE=1 でノッチありの 932×430）
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const dev = process.env.IPHONE ? devices['iPhone 14 Pro landscape'] : devices['iPhone 13 landscape'];
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const ONLY = process.env.ONLY;
  const cases0 = [['朝の番組（生活棟）', 'show'], ['朝の番組（奈落棟）', 'showp'], ['告白部屋（夜）', 'conf'], ['告白部屋（奈落棟）', 'confp'], ['合コンの夜（夕食）', 'goukon']];
  const cases = ONLY ? cases0.filter((c) => c[1] === ONLY) : cases0;
  for (const [label, tag] of cases) {
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const voiced = new Set(); page.on('response', (r) => { const m = r.url().match(/voice\/(studio_\w+)\/lines\/(\w+)/); if (m && r.ok()) voiced.add(`${m[1]}/${m[2]}`); });
    const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
    // 顔ぶれは追加の 5 人を入れた 11 人（合コンにはセリーヌかランスが要る）
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.evaluate(() => localStorage.setItem('fc_dev_cast', 'npc_02_kanzaki,npc_03_kurose,npc_04_mido,npc_05_shiraishi,npc_06_kiryu,npc_09_asahina,npc_11_kisaragi,npc_16_yulia,npc_17_allen,npc_18_lance,npc_19_celine'));
    await page.reload(); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: label }).tap();
    const seen = new Set();
    const shot = async (k) => { if (out && !seen.has(`shot_${k}`)) { seen.add(`shot_${k}`); await page.waitForTimeout(k === 'reveal' || k === 'rankTop' || k === 'clip' ? 2600 : k === 'camclip' ? 3400 : 700); await page.screenshot({ path: `${out}/tv_${tag}_${k}.png` }); } };
    let done = false;
    for (let i = 0; i < 900 && !done; i++) {
      await page.waitForTimeout(140);
      const st = await page.evaluate(() => {
        const s = window.__fc.G.state; if (!s) return null;
        const tv = s.tv || {};
        return { shown: (tv.shown || []).includes(s.day), conf: (tv.confCalled || []).includes(s.day), gk: !!tv.goukon, day: s.day, modal: !!document.querySelector('.layer:not(.layer-passive)') };
      });
      if (st && !st.modal && ((tag.startsWith('show') && st.shown) || (tag.startsWith('conf') && st.conf) || (tag === 'goukon' && st.gk))) { done = true; break; }
      const k = await page.evaluate(() => {
        const ov = document.querySelector('.tv-ov');
        if (ov) {
          const m = (ov.className.match(/mode-(\w+)/) || [])[1];
          const pk = [...ov.querySelectorAll('.tv-pick')];
          if (pk.length) return 'cfpick';
          if (ov.classList.contains('cf-ov')) return 'cf';
          if (m === 'clip' && ov.querySelector('.tv-clip.cam')) return ov.querySelector('.tv-head-b') ? 'camclip' : 'camwait';
          if (m === 'rank' && ov.querySelector('.tv-row.lit[data-rank="1"]')) return 'rankTop';
          if (m === 'rank' && ov.querySelectorAll('.tv-row.lit').length >= 3) return 'rank';
          return m;
        }
        if (document.querySelector('.gk-answer')) return 'answer';
        if (document.querySelector('.gk-cmd')) return 'kingcmd';
        if (document.querySelector('.gk-topic-stage')) return 'topic';
        if (document.querySelector('.gk-king')) return 'king';
        if (document.querySelector('.gk-drinks')) return 'drink';
        if (document.querySelector('.gk-seats')) return 'seat';
        if (document.querySelector('.gk-cards')) return 'card';
        if (document.querySelector('.gk-reveal')) return 'reveal';
        if (document.querySelector('.choose-dlg')) return 'choose';
        if (document.querySelector('.dlg-screen .dlg-box')) return 'story';
        return '';
      });
      if (!k) continue;
      seen.add(k);
      if (k === 'camwait') continue;
      if (['wide', 'talk', 'clip', 'camclip', 'rank', 'rankTop', 'cfpick', 'cf', 'drink', 'seat', 'card', 'reveal', 'answer', 'kingcmd', 'topic', 'king'].includes(k)) await shot(k);
      if (k === 'answer' || k === 'topic' || k === 'king') {
        const ovf = await page.evaluate(() => [...document.querySelectorAll('.gk-ans span, .gk-topic-q, .gk-topic-title, .gk-king-cmd span')].filter((e) => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1 || r.top < -1; }).map((e) => e.textContent));
        if (ovf.length) check(`${label}：合コンの札が画面からはみ出さない`, false, ovf.join(' / '));
      }
      if (k === 'story' && tag === 'goukon') await shot('story');
      await page.evaluate((k) => {
        const click = (el) => el && el.click();
        if (k === 'cfpick') { const ps = [...document.querySelectorAll('.tv-ov .tv-pick')]; click(ps[ps.length > 3 ? 1 : 0]); return; }
        if (['wide', 'talk', 'clip', 'camclip', 'rank', 'rankTop', 'cf', 'letter'].includes(k)) { click(document.querySelector('.tv-ov')); return; }
        if (k === 'answer') { const as = [...document.querySelectorAll('.gk-ans')]; click(as[(window.__gkN = (window.__gkN || 0) + 1) % as.length]); return; }
        if (k === 'kingcmd') { const cs = [...document.querySelectorAll('.gk-cmd')]; click(cs[0]); return; }
        if (k === 'topic' || k === 'king') { click(document.querySelector('.gk-ov')); return; }
        if (k === 'drink') { click(document.querySelector('.gk-drink')); return; }
        if (k === 'seat') { click(document.querySelector('.gk-slot:not(.me)')); return; }
        if (k === 'card') { click(document.querySelector('.gk-card:not(.off)') || document.querySelector('.gk-none')); return; }
        if (k === 'reveal') { click(document.querySelector('.gk-ov')); return; }
        if (k === 'choose') { const bs = [...document.querySelectorAll('.choose-dlg .btn')]; click(bs[0]); return; }
        if (k === 'story') { click([...document.querySelectorAll('.dlg-screen .dlg-box')].pop()); }
      }, k);
      // 文字のはみ出し（ランキングの行・字幕）
      if (k === 'rank' && !seen.has('ovf')) {
        seen.add('ovf');
        const ovf = await page.evaluate(() => [...document.querySelectorAll('.tv-name, .tv-votes, .tv-tel-text')].filter((e) => e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 2).map((e) => e.textContent));
        check(`${label}：ランキングの文字が切れない`, ovf.length === 0, ovf.join(' / '));
      }
    }
    const fin = await page.evaluate(() => { const s = window.__fc.G.state; const tv = s.tv || {}; return { votes: tv.votes && tv.votes[s.day], conf: tv.conf && tv.conf[s.day], gk: tv.goukon, room: s.actors.hero.pos.room }; });
    if (!done) console.log('errors:', errs.slice(0, 5).join(' | '), await page.evaluate(() => [...document.querySelectorAll('.layer')].map((l) => l.className).join(' / ')));
    check(`${label}：最後まで進んだ`, done, [...seen].filter((x) => !x.startsWith('shot_')).join(','));
    if (tag.startsWith('show')) {
      check(`${label}：引き・名場面・ランキングが出た`, seen.has('wide') && seen.has('clip') && seen.has('rank'));
      if (tag === 'show') check(`${label}：館のカメラの映像（頭の上の吹き出し）が出た`, seen.has('camclip'));
      check(`${label}：スタジオの進行の台詞で声を読み込んだ`, voiced.size >= 3, [...voiced].join(' '));
      check(`${label}：票が決まった`, !!fin.votes && Object.keys(fin.votes).length >= 8, String(JSON.stringify(fin.votes)).slice(0, 120));
      check(`${label}：スクリーンの部屋にいる`, fin.room === (tag === 'show' ? 'dining' : 'prison_cells'), fin.room);
    }
    if (tag.startsWith('conf')) check(`${label}：答えが記録された（3 つとも人の名前）`, Array.isArray(fin.conf) && fin.conf.length === 3 && fin.conf.every((c) => !!c.who), JSON.stringify(fin.conf));
    if (tag === 'goukon') check(`${label}：一杯目・席替え・札・公開を通った`, ['drink', 'seat', 'card', 'reveal'].every((x) => seen.has(x)) && !!fin.gk && fin.gk.heroPlayed, JSON.stringify(fin.gk && fin.gk.pairs));
    if (tag === 'goukon') check(`${label}：お題カード 3 枚と王様ゲームを通った`, seen.has('topic') && seen.has('answer') && (seen.has('king') || seen.has('kingcmd')), JSON.stringify(fin.gk && fin.gk.moments));
    check(`${label}：画面のエラーがない`, errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAIL');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
