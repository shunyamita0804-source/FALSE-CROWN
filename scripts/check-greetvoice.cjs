// 話しかけた時の最初の一言の声の点検（2026-12-12 本人「生活棟・奈落棟で話しかけても、たまに一言のボイスが鳴らない」）。
// 職業の一言の場面は、字幕が 1 行だけ（あいさつの行が上に出ない）ことも見る（2026-12-17）。
// 顔ぶれの全員について、段（ふつう・仲良し・警戒）× 1 回目/2 回目、
// それに初めての 1 対 1（職業の一言）・約束やインサイトの一言が続く場面で、会話を開いた後に声が鳴って止められていないかを見る。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-greetvoice.cjs
// 顔ぶれを変える時は CAST=内部IDのカンマ区切り（11人）、主人公を女にする時は HERO=f
const { chromium, devices } = require('playwright');
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  await page.addInitScript(([c, g]) => { if (c) localStorage.setItem('fc_dev_cast', c); if (g) localStorage.setItem('fc.devGender', g); }, [process.env.CAST || '', process.env.HERO || '']);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  // 声の記録：鳴らした声と、その後に止めたか（Sound.voice の中の止めは数えない）
  await page.evaluate(() => {
    const S = window.__fc.Sound; const ov = S.voice.bind(S); const os = S.stopVoice.bind(S); window.__ev = []; let inV = false;
    S.voice = (url, ...a) => { inV = true; try { window.__ev.push(['v', url]); return ov(url, ...a); } finally { inV = false; } };
    S.stopVoice = () => { if (!inV) window.__ev.push(['s']); return os(); };
  });
  console.log('phase', await page.evaluate(() => `${window.__fc.G.state.day}:${window.__fc.G.state.phase}`));
  const ids = await page.evaluate(() => Object.keys(window.__fc.G.state.actors).filter((id) => id !== 'hero' && window.__fc.G.state.actors[id].alive));
  const setup = (K, o) => page.evaluate(([K, o]) => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e12;
    for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.talkCd = { hero: 1e15 }; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; if (id !== K) { sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; } }
    const h = s.actors.hero; h.step = undefined; h.path = []; sim.placeIn(s, 'hero', 'living_hallway', { x: 6, y: 5 }); h.pos.dir = 'right';
    sim.placeIn(s, K, 'living_hallway', { x: 7, y: 5 }); s.actors[K].busyUntil = 0;
    const r = s.actors[K].rel.hero; r.wary = o.wary ? 70 : 5; r.hostility = 0; s.friend[K] = o.f;
    if (!o.again) for (const k of Object.keys(s.flags)) if (k.startsWith('heroTalk:') || k.startsWith('greet:')) delete s.flags[k];
    s.flags.introDone = true;
    if (o.job) { s.flags.heroJob = o.job; delete s.flags[`jobFirst_${K}`]; } else s.flags[`jobFirst_${K}`] = true;
    if (o.gate) { s.flags[`gatePromise:${K}`] = 'kept'; delete s.flags[`gateRemark:${K}`]; }
    for (const k of Object.keys(s.flags)) if (k.startsWith('condLine:')) s.flags[k] = true;
  }, [K, o]);
  const talk = async (K) => {
    await page.evaluate(() => { window.__ev = []; });
    await page.evaluate((K) => window.__fc.G.interact({ kind: 'npc', id: K }), K); await page.waitForTimeout(650);
    const text = (await page.locator('.dlg-text').first().innerText().catch(() => '')).trim().replace(/\n/g, ' / ');
    const ev = await page.evaluate(() => window.__ev);
    const lv = ev.map((e) => e[0]).lastIndexOf('v');
    const ok = lv >= 0 && !ev.slice(lv + 1).some((e) => e[0] === 's');
    const url = lv >= 0 ? ev[lv][1].replace(/.*\/voice\//, '') : '';
    const adds = await page.locator('.dlg-text .dlg-add').count();
    return { ok, text, url, adds, opened: await page.locator('.dlg-text').count() > 0 };
  };
  // 会話を閉じ、続けて出た場面（夜の訪問など）も送り切って、画面に何も無い状態へ戻す
  const leave = async () => {
    for (let i = 0; i < 30; i++) {
      const top = await page.evaluate(() => window.__fc.layer().top);
      if (!top) return;
      if (top === 'talk') { const b = page.getByRole('button', { name: '会話を終える', exact: true }); if (await b.count()) await b.last().tap().catch(() => {}); else await page.keyboard.press('Escape'); }
      else { await page.keyboard.press('Escape'); await page.waitForTimeout(80); await page.keyboard.press('Enter'); }
      await page.waitForTimeout(150);
    }
  };
  // 時間帯（朝・昼・夜・寝る前）ごとの録音の有無は tests/greet_voice_audit.test.ts で見る。ここでは画面の流れ（声を止める・鳴らさない道筋）を見る
  const cases = [
    ['ふつう', { f: 20 }],
    ['ふつう 2回目', { f: 20, again: true }],
    ['仲良し', { f: 60 }],
    ['仲良し 2回目', { f: 60, again: true }],
    ['警戒', { f: 5, wary: true }],
    // 職業の一言は、あいさつの声だけ鳴らし、字幕は職業の一言の 1 行だけ（2026-12-17 本人。上にあいさつの行を出さない）
    ['初めての1対1（職業の一言）', { f: 20, job: 'student' }],
    ['初めての1対1（フリーター）', { f: 20, job: 'freeter' }],
    ['初めての1対1（警戒・職業の一言）', { f: 5, wary: true, job: 'freeter' }],
    ['ゲートの約束の一言が続く', { f: 20, gate: true }],
  ];
  let fail = 0, n = 0;
  for (const K of ids) {
    for (const [label, o] of cases) {
      await setup(K, o);
      if (o.again) { await talk(K); await leave(); await setup(K, o); }
      const r = await talk(K);
      await leave();
      if (!r.opened) { console.log(`SKIP ${K} ${label}（会話が開かない）`); continue; }
      n++;
      if (o.job && r.adds) r.ok = false;
      if (!r.ok) fail++;
      console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${K} ${label}｜${r.text.slice(0, 40)}｜${r.url}`);
    }
  }
  console.log(`\n${n - fail}/${n} 鳴った${errs.length ? `\nページのエラー: ${errs.slice(0, 3).join(' / ')}` : ''}`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
