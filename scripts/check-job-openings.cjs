// 職業ごとの「主人公の夜」（2026-12-05、data/opening.json の hero.jobScenes）の確認。
// 職業ごとに：その職業の背景・招待状の一枚絵・脇役の立ち絵が出る、主人公の立ち絵が職業の絵、参加の理由が差し替わる、
// 女性の言い換え（ホスト→キャバ嬢・執事の呼び方）、{name} の残りなし、最後に同じ夜の 3 人の場面へ進む。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-job-openings.cjs [写真の保存先] [職業,職業…]
const { chromium, devices } = require('playwright');
const data = require('../src/data/opening.json');
(async () => {
  const out = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : null;
  const only = process.argv[3] ? process.argv[3].split(',') : null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${ok ? '' : d}`); };
  const runs = [];
  for (const j of Object.keys(data.hero.jobScenes)) runs.push([j, 'm']);
  for (const j of ['host', 'oilheir', 'actor', 'artist', 'neet']) runs.push([j, 'f']);
  for (const [job, g] of runs) {
    if (only && !only.includes(job)) continue;
    const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
    const page = await ctx.newPage();
    const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
    const ev = (f, a) => page.evaluate(f, a);
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1200);
    await ev(([j, gg]) => { localStorage.setItem('fc.devGender', gg); localStorage.setItem('fc.devJob', j); }, [job, g]);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(300);
    await page.getByRole('button', { name: /^オープニングから/ }).tap(); await page.waitForTimeout(1500);
    const seen = []; const shots = new Set();
    const js = data.hero.jobScenes[job];
    const set = js.motiveSet ? data.hero.motiveSets[js.motiveSet] : data.hero.motives;
    const motives = set.map((m) => (js.motives && js.motives[m.id]) || m);
    let picked = false;
    for (let i = 0; i < 60; i++) {
      const pick = page.getByRole('button', { name: motives[1].label });
      if (!picked && (await pick.count())) {
        const labels = await page.locator('.modal button, .choice button, button').allInnerTexts();
        check(`${job}/${g} 参加の理由が職業どおり`, motives.every((m) => labels.some((x) => x.includes(m.label))), labels.join('|'));
        if (out) await page.screenshot({ path: `${out}/${job}_${g}_motive.png` });
        await pick.tap(); picked = true; await page.waitForTimeout(400); continue;
      }
      const box = page.locator('.dlg-box');
      if (await box.count()) {
        await page.waitForTimeout(120);
        const name = (await page.locator('.dlg-name').innerText().catch(() => '')).trim();
        const txt = (await page.locator('.dlg-text').innerText().catch(() => '')).trim();
        const art = await ev(() => {
          const pick = (sel) => { const e = [...document.querySelectorAll(sel)].pop(); const m = e && getComputedStyle(e).backgroundImage.match(/\/([^/]+)\.(?:png|webp|jpg)/); return m ? m[1] : ''; };
          const p = document.querySelector('.dlg-portrait');
          return [pick('.dlg-screen.story-bg') || pick('.cg-back'), p && p.style.display !== 'none' ? (p.style.backgroundImage.match(/characters\/([^/]+)\/(portrait_\w+)/) || []).slice(1).join('/') : ''];
        });
        if (!seen.length || seen[seen.length - 1][1] !== txt) seen.push([name, txt, ...art]);
        if (art[0] === 'op_studio' || art[0] === 'op_stage' || art[0] === 'op_cafe') break;
        const key = `${art[0]}|${art[1].split('/')[0]}`;
        if (out && !shots.has(key)) { shots.add(key); await page.screenshot({ path: `${out}/${job}_${g}_${shots.size}.png` }); }
        await box.first().click(); await page.waitForTimeout(220);
      } else await page.waitForTimeout(250);
    }
    const bgs = [...new Set(seen.map((l) => l[2]).filter(Boolean))];
    const want = [...new Set(js.steps.filter((s) => s.bg).map((s) => (s.bg === '@room' ? null : s.bg.replace('{g}', g))).filter(Boolean))];
    if (js.steps.some((s) => s.bg === '@room')) want.push(`op_hero_room_${g}_${job}`);
    want.push(js.invitation || `op_invitation_${g}`);
    check(`${job}/${g} 背景と招待状の絵`, want.every((b) => bgs.includes(b)), `want ${want} got ${bgs}`);
    const extras = [...new Set(js.steps.flatMap((s) => (s.lines || []).filter((l) => /^op_/.test(l.s) && !data.extras[l.s].voiceOnly).map((l) => `${l.s}/portrait_${l.e}`)))];
    const arts = new Set(seen.map((l) => l[3]));
    check(`${job}/${g} 脇役の立ち絵が表情どおり`, extras.every((x) => arts.has(x)), `want ${extras} got ${[...arts]}`);
    const heroArt = seen.filter((l) => l[3].startsWith('hero_')).map((l) => l[3].split('/')[0]);
    const heroDir = job === 'sales' ? `hero_${g}` : `hero_${g}_${job}`;
    check(`${job}/${g} 主人公は職業の立ち絵`, heroArt.length > 0 && heroArt.every((x) => x === heroDir), heroArt.join(','));
    const voiceOnly = js.steps.flatMap((s) => (s.lines || []).filter((l) => data.extras[l.s] && data.extras[l.s].voiceOnly)).map((l) => data.extras[l.s].name);
    check(`${job}/${g} 絵のない話し手は名前だけ`, voiceOnly.every((n) => seen.some((l) => l[0] === n && !l[3])), voiceOnly.join(','));
    const fem = js.steps.flatMap((s) => (s.lines || []).filter((l) => l.f));
    if (fem.length) check(`${job}/${g} 性別の言い換え`, fem.every((l) => seen.some((x) => x[1].endsWith((g === 'f' ? l.f : l.t).slice(-6)))), fem.map((l) => (g === 'f' ? l.f : l.t)).join(' / '));
    check(`${job}/${g} 差し込みの残りなし`, seen.every((l) => !/[{}［］]/.test(l[1])), seen.filter((l) => /[{}［］]/.test(l[1])).map((l) => l[1]).join('/'));
    check(`${job}/${g} 3 人の場面へ進む`, ['op_studio', 'op_stage', 'op_cafe'].includes(seen[seen.length - 1]?.[2]), seen[seen.length - 1]?.join('|'));
    check(`${job}/${g} エラーなし`, errs.length === 0, errs.slice(0, 3).join(' | '));
    if (out) require('fs').writeFileSync(`${out}/${job}_${g}_lines.json`, JSON.stringify(seen, null, 1));
    await ctx.close();
  }
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
