// 声と字幕の合わせの確認（2026-12-22 本人「タップすると次のセリフにいくがボイスはそのまま喋る」「一言目から二言目に変わるのが早い」）。実機ではない。
// 決まり：押して次の文へ進めたら前の文の声は止まり、その文の声の頭から鳴る。押さずに待てば、声が次の文に入った所で字幕が替わる。
// 開会式・自己紹介・競技の説明・話しかけた時のあいさつで確かめる（文の切れ目の秒は src/data/voice_cues.json）。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-voice-follow.cjs [ceremony|intro|tut|story|talk]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const CUES = require('../src/data/voice_cues.json').cues;
const LINES = require('../src/data/voice_lines.json').characters;
const STORY = ['life', 'story_events', 'lover'].map((f) => JSON.stringify(require(`../src/data/${f}.json`))).join('');
const only = process.argv[2];
const key = (u) => u.replace(/^.*assets\//, '');
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const open = async (button, sel) => {
    const ctx = await newPhoneContext(browser, {});
    const page = await ctx.newPage();
    page.errs = []; page.on('pageerror', (e) => page.errs.push(String(e)));
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    const b = page.getByRole('button', { name: button }).first();
    for (let i = 0; i < 10 && !(await b.count()); i++) { await page.getByText('開発者メニュー').tap({ timeout: 5000 }).catch(() => 0); await page.waitForTimeout(800); }
    await b.tap();
    // 声を鳴らした記録と、字幕が替わった時の声の秒
    await page.evaluate((s) => {
      const S = window.__fc.Sound; window.__v = []; window.__t = [];
      const v = S.voice.bind(S);
      S.voice = (u, g, o = {}) => { const r = { url: u, from: o.from ?? 0, on: false }; window.__v.push(r); v(u, g, { ...o, onStart: (x) => { r.on = true; o.onStart?.(x); } }); };
      let last = '';
      setInterval(() => {
        const e = [...document.querySelectorAll(s)].pop(); const x = e ? e.textContent.replace(/▼$/, '').trim() : '';
        if (x && x !== last) { last = x; window.__t.push({ text: x, url: S.lastVoice, at: S.voicePos(S.lastVoice) }); }
      }, 30);
    }, sel);
    return page;
  };
  const last = (page) => page.evaluate(() => ({ v: window.__v[window.__v.length - 1], n: window.__v.length, t: window.__t[window.__t.length - 1], tn: window.__t.length, playing: window.__fc.Sound.voicePlaying, all: window.__t.slice(-6) }));
  const near = (x, list, d) => list.some((c) => Math.abs(c - x) <= d);
  const until = async (page, f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await f()) return true; await page.waitForTimeout(60); } return false; };
  /** 今の台詞が 2 文以上の声の時：押さずに待った時と、押した時を確かめる */
  const lines = async (page, label, tap, wantWait, wantTap, max) => {
    let w = 0; let p = 0;
    for (let i = 0; i < max && (w < wantWait || p < wantTap); i++) {
      if (!(await until(page, async () => { const s = await last(page); return s.v?.on && s.playing; }, 2500))) { await tap(); await page.waitForTimeout(300); continue; }
      const s = await last(page); const c = CUES[key(s.v.url)]; const name = key(s.v.url).split('/').slice(-2).join('/');
      // 1 行に収まって分けていない台詞は、替わる所が無いので飛ばす
      const more = c && (s.t.text.match(/[。！？!?]+/g) ?? []).length <= c.length;
      if (!c || !more) { await tap(); await page.waitForTimeout(300); continue; }
      if (w < wantWait && (w <= p || p >= wantTap)) {
        const ok = await until(page, async () => (await last(page)).tn > s.tn, c[c.length - 1] * 1000 + 2500);
        const e = await last(page);
        if (ok && e.t.url === s.v.url) { w++; check(`${label}：待つと声が次の文に入った所で字幕が替わる`, e.t.at !== null && near(e.t.at, c, 0.25), `${name} ${e.t.at?.toFixed(2)} 秒（声の切れ目 ${c}）「${e.t.text.slice(0, 16)}」`); }
      } else {
        await page.waitForTimeout(200); await tap(); await page.waitForTimeout(250);
        const e = await last(page);
        if (e.v.url === s.v.url && e.n > s.n) { p++; check(`${label}：押すとその文の声の頭から鳴る`, near(e.v.from, c, 0.01) && e.t.text !== s.t.text, `${name} ${e.v.from} 秒から（声の切れ目 ${c}）「${e.t.text.slice(0, 16)}」`); } else if (e.v.url === s.v.url && e.playing && e.t.text !== s.t.text) check(`${label}：押したら前の声は止まる`, false, name);
      }
      await tap(); await page.waitForTimeout(300);
    }
    check(`${label}：確かめた数（待つ ${w}・押す ${p}）`, w >= Math.min(1, wantWait) && p >= Math.min(1, wantTap));
    check(`${label}：エラーなし`, !page.errs.length, page.errs.join(' | '));
  };
  const run = {
    ceremony: async () => {
      // 1 行に収まらず分かれる台詞は少ないので、待つ・押すを別々に通す
      for (const [w, p] of [[1, 0], [0, 1]]) {
        const page = await open(/^開会式から/, '.cer-bubble p');
        await lines(page, '開会式', async () => { const b = page.getByRole('button', { name: '次へ' }).first(); if (await b.count()) await b.tap({ timeout: 1500 }).catch(() => 0); }, w, p, 24);
      }
    },
    intro: async () => {
      const page = await open(/^開会式から/, '.intro-text');
      const end = page.getByRole('button', { name: '開会式を終える' });
      for (let i = 0; i < 60 && !(await end.count()); i++) { await page.getByRole('button', { name: '次へ' }).first().tap(); await page.waitForTimeout(100); }
      await end.tap(); await page.waitForTimeout(2200);
      await page.getByRole('button', { name: '次へ' }).tap(); await page.waitForTimeout(500);
      await page.getByRole('button', { name: /ゲームホールへ/ }).tap();
      await until(page, async () => (await page.locator('.intro-name').count()) > 0, 20000);
      await lines(page, '自己紹介', async () => { const b = page.locator('.intro-card'); if (await b.count()) await b.tap().catch(() => 0); }, 2, 3, 24);
    },
    tut: async () => {
      const page = await open('DAY1 アセンブルパズルから', '.vt-subtext');
      await until(page, async () => { const b = page.locator('.dlg-box'); if (await b.count()) await b.first().tap({ timeout: 1000 }).catch(() => 0); return (await page.locator('.vt').count()) > 0; }, 25000);
      let n = 0;
      for (let i = 0; i < 9 && n < 3; i++) {
        await until(page, async () => { const s = await last(page); return s.v?.on && s.playing; }, 2500);
        const s = await last(page); const c = CUES[key(s.v?.url ?? '')];
        if (c) {
          await until(page, async () => !(await last(page)).playing, 25000);
          const ats = await page.evaluate((u) => window.__t.filter((x) => x.url === u && x.at !== null).map((x) => [x.at, x.text]), s.v.url);
          const got = ats.filter(([a]) => a > 0.4);
          n++; check('説明：字幕は声の切れ目で替わる', got.length === c.length && got.every(([a], k) => Math.abs(a - c[k]) <= 0.25), `${key(s.v.url)} 字幕 ${got.map(([a]) => a.toFixed(2))} 声 ${c}`);
        }
        await page.locator('.vt-next').tap().catch(() => 0); await page.waitForTimeout(500);
      }
      check('説明：確かめた数', n >= 2, String(n)); check('説明：エラーなし', !page.errs.length, page.errs.join(' | '));
    },
    story: async () => {
      // 台詞の場面（オープニング・フルボイスの出来事）は、録音のある長い台詞を同じ画面でそのまま流す
      const page = await open('生活棟 廊下', '.dlg-screen .dlg-text');
      await page.waitForTimeout(1500);
      for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
      // 1 行（全角 54 字ほど）に収まらない、録音のある台詞を長い順に 4 本
      const say = Object.entries(LINES).filter(([id, c]) => c.dir && id !== 'npc_02_kanzaki').flatMap(([id, c]) => Object.entries(c.lines).filter(([t, x]) => STORY.includes(JSON.stringify(t)) && !t.includes('{') && CUES[`${c.dir}/${x.file}`]).map(([text]) => ({ speaker: id, text }))).sort((x, y) => y.text.length - x.text.length).slice(0, 4);
      await page.evaluate((L) => { window.__fc.G.ui.playStory(L); }, say);
      await lines(page, '台詞の場面', async () => { const b = page.locator('.dlg-screen .dlg-box'); if (await b.count()) await b.last().tap().catch(() => 0); }, 1, 1, 8);
    },
    talk: async () => {
      // 話しかけた時のあいさつ（録音のある文）の後に、約束の一言が続く時：押して進めたら、あいさつの声は止まる
      const page = await open('生活棟 廊下', '.dlg-screen .dlg-text');
      await page.waitForTimeout(1500);
      for (const n of ['断る', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
      // 部屋の読み込みが終わる前は、話しかけても何も起きない
      await page.waitForFunction(() => window.__fc.G.fieldActive, null, { timeout: 30000 });
      await page.evaluate((K) => {
        const { G, sim } = window.__fc; const s = G.state; s.phase = 'morning'; s.day = 2; s.phaseLeft = 1e12;
        for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; a.busyUntil = 1e15; if (id !== K) sim.placeIn(s, id, 'dining'); }
        sim.placeIn(s, 'hero', 'living_hallway', { x: 6, y: 5 }); sim.placeIn(s, K, 'living_hallway', { x: 7, y: 5 }); s.actors[K].busyUntil = 0;
        s.friend[K] = 20; s.flags.introDone = true; s.flags[`jobFirst_${K}`] = true; s.flags[`gatePromise:${K}`] = 'kept';
        G.interact({ kind: 'npc', id: K });
      }, 'npc_05_shiraishi');
      check('会話：あいさつの声が鳴る', await until(page, async () => { const x = await last(page); return x.v?.on && x.playing; }, 4000));
      await page.waitForTimeout(400); const s = await last(page);
      const b = await page.locator('.dlg-screen .dlg-box').first().boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(350);
      const e = await last(page);
      check('会話：押して次の一言へ進めたら、前の声は止まる', e.t.text !== s.t.text && (!e.playing || e.v.url !== s.v.url), `「${s.t.text.slice(0, 14)}」→「${e.t.text.slice(0, 14)}」 声 ${e.playing ? '鳴っている' : '止まった'}`);
      check('会話：エラーなし', !page.errs.length, page.errs.join(' | '));
    },
  };
  for (const [k, f] of Object.entries(run)) if (!only || only === k) await f();
  await browser.close();
  const bad = res.filter((x) => !x).length;
  console.log(bad ? `${bad} FAIL` : 'ALL OK');
  process.exit(bad ? 1 : 0);
})();
