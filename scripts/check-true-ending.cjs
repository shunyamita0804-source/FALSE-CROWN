// トゥルーエンド・アナザーエンド（core/trueEnding.ts・app/trueNight.ts・ui/ending.ts、2026-12-23）：決勝の優勝 → 授賞 → 館を歩く → オブザーバーの部屋 → 選ぶ → 題字 → 選ぶ前に戻る。
// 封筒を読んだ後に「このまま館を出る」を選ぶと、ふだんの優勝の結末になり、選ぶ前に戻って書斎へも行けるか（5 つ目の値が、その結末の id と題）。
// 途中で落として開き直しても、その段から続くか。npm run build の後に sh scripts/with-preview.sh node scripts/check-true-ending.cjs [写真の保存先]（IPHONE=1 で 932×430、CASES=番号 で絞る、LOG=1 で全部の文）
const { chromium, devices } = require('playwright');
// [名前, 主人公の性別, 門で待つ人を決める式, 途中で落とすか]
const CASES = [
  ['相方（恋人・脱落済み）', 'm', "s.lover={id:n[1],day:3,missed:{},solved:[],seen:[]};s.actors[n[1]].alive=false;", true, 'E_WIN_MATE'],
  ['友だち3人・約束を破った', 'f', "s.friend=Object.fromEntries(n.map((x,i)=>[x,i<4?90-i*5:0]));s.flags.betrayals_hero=2;", false],
  ['決勝の相手', 'm', "s.friend=Object.fromEntries(n.map((x)=>[x,0]));", false, 'E_WIN'],
];
(async () => {
  const out = process.argv[2] || null;
  const dev = process.env.IPHONE ? { ...devices['iPhone 14 Pro landscape'], viewport: { width: 932, height: 430 } } : { ...devices['iPhone 13 landscape'], viewport: { width: 844, height: 390 } };
  const browser = await chromium.launch();
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const pick = process.env.CASES ? process.env.CASES.split(',').map(Number) : CASES.map((_, i) => i);
  const run = async (ci) => {
    const [name, g, patch, restart, home] = CASES[ci];
    const ctx = await browser.newContext({ ...dev, deviceScaleFactor: Number(process.env.DPR || 1) });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
    let shots = 0;
    const shot = async (tag) => { if (out) await page.screenshot({ path: `${out}/t${ci}_${String(shots++).padStart(2, '0')}_${tag}.jpg`, type: 'jpeg', quality: 82 }); };
    const openDev = async () => { await page.waitForTimeout(1500); if (!await page.getByRole('button', { name: 'つづきから' }).count()) await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(500); };
    const resume = async () => { await page.reload(); await openDev(); await page.getByRole('button', { name: 'つづきから' }).first().tap(); };
    await page.goto(process.env.URL ?? 'http://localhost:4173/FALSE-CROWN/');
    await page.evaluate((gg) => localStorage.setItem('fc.devGender', gg), g);
    await page.reload(); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: '生活棟 廊下' }).tap(); await page.waitForTimeout(2500);
    // 決勝の順位発表の直前のセーブを作る（謎は両方解いた端末）
    await page.evaluate((src) => {
      const G = window.__fc.G; const s = G.state; const n = Object.keys(s.actors).filter((x) => x !== 'hero');
      s.day = 11; s.phase = 'reward'; for (const x of n.slice(1)) { s.actors[x].alive = false; s.actors[x].eliminatedDay = 5; }
      s.today.mainRanking = ['hero', n[0]]; s.today.mainScores = {}; s.flags.lastNotes = '[]';
      new Function('s', 'n', src)(s, n);
      G.meta.secrets = ['living', 'prison']; localStorage.setItem('fc.meta', JSON.stringify(G.meta)); G.save(); G.save = () => {};
    }, patch);
    await resume();
    const issues = new Set(); const texts = [];
    let last = '';
    // 1 段進める。止まる所（歩ける・選ぶ・題字）に着いたらその名前を返す
    const until = async (want, max = 900) => {
      for (let i = 0; i < max; i++) {
        const r = await page.evaluate(() => {
          const G = window.__fc.G; const q = (x) => document.querySelector(x); const vis = (e) => !!e && e.offsetParent !== null;
          if (q('.end-title-foot')) return { at: 'title', text: q('.end-title-text').innerText.replace(/\n/g, ' ') };
          if (q('.end-letter-choice .end-choice')) return { at: 'letter', text: q('.end-choice p').innerText };
          if (q('.end-choice')) return { at: 'choice', text: q('.end-choice p').innerText };
          if (G.state?.flags.trueNight === 'walk' && G.fieldActive) return { at: 'walk', text: '' };
          const d = q('.dlg-screen .dlg-text'); const pic = q('.end-img')?.style.backgroundImage.match(/end_\w+|op_\w+|ending\w+/)?.[0] ?? '';
          if (vis(d)) return { at: '', text: `${q('.dlg-screen .dlg-name')?.innerText ?? ''}「${d.innerText}」`, pic, over: d.scrollWidth > d.clientWidth + 2, stage: !!q('.end-stage') };
          const bubs = [...document.querySelectorAll('.end-bub')]; if (bubs.length) return { at: '', text: `スマホ：${bubs[bubs.length - 1].innerText}`, pic: 'phone' };
          if (q('.end-years')) return { at: '', text: q('.end-years').innerText, pic: 'years' };
          if (!q('.end-stage')) { const b = [...document.querySelectorAll('.layer:last-of-type button, .overlay button')].filter((x) => x.offsetParent && !x.disabled && /次へ|閉じる|OK/.test(x.textContent)).pop(); if (b) b.click(); }
          return { at: '', text: '', pic };
        });
        const key = `${r.pic}|${r.text}`;
        if (key !== last && r.text) {
          last = key; texts.push(r.text.replace(/\n/g, ''));
          if (process.env.LOG) console.log(`   ${r.pic ?? ''} ${r.text.replace(/\n/g, '')}`);
          if (/[{}]|undefined|npc_/.test(r.text)) issues.add(`置き換え忘れ：${r.text}`);
          if (r.over) issues.add(`はみ出し：${r.text}`);
          if (out) { await page.waitForTimeout(450); await shot(r.at || (r.pic || 'field')); }
        }
        if (r.at) return r.at === want ? r : { at: r.at, text: r.text, wrong: true };
        await page.touchscreen.tap(dev.viewport.width * 0.5, dev.viewport.height * 0.45);
        await page.waitForTimeout(150);
      }
      return { at: 'timeout', text: await page.evaluate(() => document.body.innerText.slice(0, 160).replace(/\n/g, ' ')), wrong: true };
    };
    const step = () => page.evaluate(() => window.__fc.G.state?.flags.trueNight);
    // 館を歩く：扉の前まで歩いて、行動ボタンと同じ入口（G.interact）で開ける
    const door = async (id) => {
      const from = await page.evaluate((d) => { const { G, sim, rooms } = window.__fc; const s = G.state; const h = s.actors.hero; const dr = rooms[h.pos.room].doors.find((x) => x.id === d); const tl = dr.tiles[Math.floor(dr.tiles.length / 2)]; const o = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[dr.dir]; sim.setPathTo(s, h, tl.x + o[0], tl.y + o[1]); return h.pos.room; }, id);
      for (let i = 0; i < 90; i++) { await page.waitForTimeout(100); if (!await page.evaluate(() => { const h = window.__fc.G.state.actors.hero; return h.path.length || h.step; })) break; }
      if (await page.evaluate((r) => window.__fc.G.state.actors.hero.pos.room === r, from)) await page.evaluate((d) => { const { G, rooms } = window.__fc; G.interact({ kind: 'door', door: rooms[G.state.actors.hero.pos.room].doors.find((x) => x.id === d) }); }, id);
      for (let i = 0; i < 40 && await page.evaluate((r) => window.__fc.G.state.actors.hero.pos.room === r, from); i++) await page.waitForTimeout(100);
      await page.waitForTimeout(700);
      return page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
    };
    const st = () => page.evaluate(() => { const G = window.__fc.G; return { e: G.state?.ending, all: G.meta.endings, w: G.meta.wins, c: G.meta.clears }; });
    const awards = () => texts.filter((x) => x.includes('もう一度、ホールに響いた')).length;
    let r = await until('letter');
    check(`${name}：封筒を読んだ後、行くかどうかを選べる`, !r.wrong, r.wrong ? `${r.at} ${r.text}` : '');
    if (r.wrong) { await ctx.close(); return; }
    if (restart) { await resume(); r = await until('letter'); check(`${name}：選ぶ途中で落としても、同じ所で選べる（封筒は読み直さない）`, !r.wrong && texts.filter((x) => x.includes('黒い封筒が差し込まれて')).length === 1, r.text); }
    if (home) {
      await page.getByRole('button', { name: 'このまま館を出る' }).tap();
      r = await until('title');
      const w = await st();
      check(`${name}：館を出る → ハッピーエンド`, !r.wrong && r.text.includes('ハッピーエンド') && w.e === home && w.all.join() === home && w.c === 1, `${r.text} ${JSON.stringify(w)}`);
      check(`${name}：授賞は 1 回だけ`, awards() === 1, String(awards()));
      await page.waitForTimeout(700); await shot('title_home');
      if (restart) { await resume(); r = await until('title'); check(`${name}：館を出た後に落としても、同じ結末（授賞は出ない）`, !r.wrong && r.text.includes('ハッピーエンド') && awards() === 1, r.text); }
      await page.getByRole('button', { name: '選ぶ前に戻る' }).tap(); await page.waitForTimeout(1800);
      r = await until('letter');
      check(`${name}：館を出た結末から、選ぶ前に戻る`, !r.wrong, r.wrong ? `${r.at} ${r.text}` : '');
    }
    await page.getByRole('button', { name: '書斎へ行く' }).tap();
    r = await until('walk');
    check(`${name}：書斎へ行くと決めたら、自分の部屋から歩ける`, !r.wrong && await step() === 'walk', r.wrong ? `${r.at} ${r.text}` : '');
    if (r.wrong) { await ctx.close(); return; }
    await shot('walk_room');
    if (restart) { await resume(); r = await until('walk'); check(`${name}：歩く段で落としても、部屋から歩ける（選び直しも出ない）`, !r.wrong, r.at); }
    const at = [await door('out')];
    await page.evaluate(() => { const { G, rooms } = window.__fc; G.interact({ kind: 'door', door: rooms.living_hallway.doors.find((x) => x.id === 'room3') }); });
    await page.waitForTimeout(900); await shot('hall_door');
    const said = await page.evaluate(() => [...document.querySelectorAll('.overlay')].map((x) => x.innerText).join(' '));
    check(`${name}：ほかの人の部屋の扉`, said.includes('ノックしても、返事はない'), said.replace(/\n/g, ' ').slice(0, 60));
    for (let i = 0; i < 12 && await page.evaluate(() => window.__fc.G.heroBusy || window.__fc.layer().modal); i++) { await page.touchscreen.tap(dev.viewport.width * 0.5, dev.viewport.height * 0.5); await page.waitForTimeout(250); }
    at.push(await door('to_lounge')); await shot('lounge');
    at.push(await door('to_study')); await shot('study');
    at.push(await door('to_vault'));
    check(`${name}：廊下 → リビング → 書斎 → 奥`, at.join() === 'living_hallway,dining,study,secret_vault', at.join());
    if (restart) { await page.waitForTimeout(2500); check(`${name}：部屋の段で落とす`, await step() === 'room', await step()); await resume(); }
    r = await until('choice');
    check(`${name}：選ぶところまで`, !r.wrong, r.wrong ? `${r.at} ${r.text}` : '');
    await page.getByRole('button', { name: '断る' }).tap();
    r = await until('title');
    let v = await st();
    check(`${name}：断る → トゥルーエンド`, !r.wrong && r.text.includes('トゥルーエンド') && v.e === 'E_TRUE' && v.c === 1, `${r.text} ${JSON.stringify(v)}`);
    await page.waitForTimeout(700); await shot('title_true');
    if (restart) { await resume(); r = await until('title'); check(`${name}：結末の途中で落としても、同じ結末`, !r.wrong && r.text.includes('トゥルーエンド'), r.text); }
    await page.getByRole('button', { name: '選ぶ前に戻る' }).tap(); await page.waitForTimeout(1800);
    r = await until('choice');
    check(`${name}：選ぶ前に戻る`, !r.wrong, r.wrong ? `${r.at} ${r.text}` : '');
    await page.getByRole('button', { name: '引き受ける' }).tap();
    r = await until('title');
    v = await st();
    check(`${name}：引き受ける → アナザーエンド`, !r.wrong && r.text.includes('アナザーエンド') && v.all.includes('E_ANOTHER') && v.c === 1, `${r.text} ${JSON.stringify(v)}`);
    // 大会が終わると読み込み直してタイトルへ戻る（main.ts）
    await page.locator('.end-title-btn').tap(); await page.waitForTimeout(1500); await page.waitForFunction(() => !!window.__fc && !document.querySelector('.end-stage'), null, { timeout: 20000 }).catch(() => {}); await page.waitForTimeout(400);
    check(`${name}：題名画面へ戻る`, await page.evaluate(() => !document.querySelector('.end-stage') && !window.__fc.G.state));
    check(`${name}：文と画面`, !issues.size && !errs.length, `文 ${texts.length} ${[...issues].join(' / ')} ${errs.slice(0, 2).join(' / ')}`);
    await ctx.close();
  };
  await Promise.all(pick.map(run));
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
