// 新しいセーブで、タイトル → 登録 → オープニング → DAY1〜11 → 結末 → タイトルまでを続けて遊ぶ（2026-12-25）。開発メニューの近道は使わない。
// 1 日ずつ・競技ずつの確認（check-resume・play-life）では出ない「つながり」を見る：
//   前の競技の画面・音の残り／日付・顔ぶれ・メダルの食い違い／脱落した人が話す／同じ文の繰り返し／何も起きない時間／遊び続けた時の重さ
// 競技の手は CPU と同じ考え方、館の生活は play-life.cjs の「遊ぶ人」。待ち時間は早回し。Playwright の iPhone 横画面相当（実機ではない）。
//   npm run build の後  sh scripts/with-preview.sh node scripts/play-full.cjs <出力先>
//   GENDER=m|f  JOB=freeter|student|sales  LEVEL=0〜2（やさしい・ふつう・むずかしい）  IPHONE=1（932×430 ノッチ）  URL=…
//   WIN=1（脱落・準優勝になったら、その日の朝のセーブへ戻してやり直す）  KILL=40（だいたい何秒ごとに突然落として開き直すか）
//   START=…/morning_5.json（前の通しが残した、その日の朝の端末の中身から続ける）
//   GAME_LANG=en（英語で遊ぶ。押すボタンは日本語の表と英語の表の対で見分け、画面に残った日本語を japanese.txt へ集める）
//   FILM=ls（その競技の画面を 2 秒ごとに残す）  DPR=2（2 倍の大きさで撮る）
//   VOICE=1（鳴った声の中身と、その時の画面の文字を並べて書く）
//   SOCIAL=0（自分からはだれにも話しかけない）  LOVE=1（恋愛を進める。差し入れを買った事にする）  MAX=5400（秒）  UNTIL=3（その日の朝で止める）
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const { newPhoneContext } = require('./iphone.cjs');
const { compBot } = require('./comp-bot.cjs');
const E = process.env, out = process.argv[2] ?? '/tmp/full'; fs.rmSync(`${out}/shots`, { recursive: true, force: true }); fs.mkdirSync(`${out}/shots`, { recursive: true });
const URL_ = E.URL ?? 'http://localhost:4173/FALSE-CROWN/';
// 館と競技の「手」は、ほかの確認の台本と同じ物を使う（片方だけ古くならないように、文のまま読む）
const cut = (file, a, b) => { const x = fs.readFileSync(path.join(__dirname, file), 'utf8'); const i = x.indexOf(a); const j = x.indexOf(b, i); if (i < 0 || j < 0) throw Error(`${file} の形が変わった`); return x.slice(i + a.length, j); };
const pressSrc = cut('check-resume.cjs', 'const press = (page) => page.evaluate(', ');\nconst cont')
// 残り時間を 0.3 秒に縮める所は外す（NPC が答えを出す前に締め切られる）。時計ごと早回しするので要らない。サバイバルは長めに画面で遊ぶ
  .replace('if (sl.stageLeft > 300) sl.stageLeft = 300;', '').replace('> 60000)', '> 600000)')
  // 画面が切り替わる一瞬（前の画面が閉じて次の場面が開くまで）に手を出さない。人には押す物が無い時で、出すと場面が残ったまま競技が終わる
  .replace("const on = sl && sl === m && sl.state?.phase !== 'done';", "const sg = `${m?.id}|${m?.state?.phase ?? m?.state?.stage ?? m?.state?.step}|${window.__fc.layer().top}`; if (window.__sg !== sg) { window.__sg = sg; window.__sgAt = performance.now(); } const calm = performance.now() - window.__sgAt > 2500; const on = sl && sl === m && sl.state?.phase !== 'done' && !(m.id === 'cin' && m.state.phase === 'reveal');")
  .replace("if (on && (!topName ||", "if (on && calm && (!topName ||")
  // 隠してある並び（続きの文を読んでいる間のコマンド）は押さない
  .replace('vis = (b) => !!b.offsetParent;', "vis = (b) => !!b.offsetParent && getComputedStyle(b).visibility !== 'hidden';");
if (!/visibility !== 'hidden'/.test(pressSrc)) throw Error('check-resume.cjs の形が変わった');
if (!/__sgAt/.test(pressSrc) || !/on && calm/.test(pressSrc)) throw Error('check-resume.cjs の形が変わった');
if (/stageLeft = 300/.test(pressSrc) || !/__fcAuto\?\.\(\);/.test(pressSrc)) throw Error('check-resume.cjs の形が変わった');
const lifeSrc = cut('play-life.cjs', 'const install = ', ';\n(async () => {').replace('const vis = (e) => e.getClientRects().length > 0;', "const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';");
if (!/visibility !== 'hidden'/.test(lifeSrc)) throw Error('play-life.cjs の形が変わった');
const cfg = { gender: E.GENDER ?? 'm', seed: Number(E.SEED ?? 1), gift: E.LOVE ? 1 : 0, love: !!E.LOVE, ally: false, win: true, target: null, speed: Number(E.SPEED ?? 30), prefer: '', answer: '', social: E.SOCIAL !== '0' };
cfg.loves = Object.fromEntries(Object.entries(require('../src/data/life.json').people).map(([k, v]) => [k, v.love ?? []]));
// 英語で遊ぶ時：ボタンの英語の文字を日本語へ引き戻してから、いつもの見分け方を使う
const EN = E.GAME_LANG === 'en', JA_OF = {};
if (EN) {
  const dir = (l) => path.join(__dirname, `../src/locales/${l}`), read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
  const want = new Set(['入る', '進む', '座る', ...(pressSrc + lifeSrc).match(/[ぁ-んァ-ヶ一-龠ー（）]{2,}/g)]);
  const add = (ja, en) => { if (typeof ja !== 'string' || typeof en !== 'string' || en.length > 48 || en.includes('{')) return; if (!JA_OF[en] || (!want.has(JA_OF[en]) && want.has(ja))) JA_OF[en] = ja; };
  for (const f of fs.readdirSync(dir('ja')).filter((x) => x.endsWith('.json') && fs.existsSync(`${dir('en')}/${x}`))) { const a = read(`${dir('ja')}/${f}`), b = read(`${dir('en')}/${f}`); for (const k of Object.keys(a)) add(a[k], b[k]); }
  for (const f of fs.readdirSync(`${dir('en')}/lines`)) for (const [ja, en] of Object.entries(read(`${dir('en')}/lines/${f}`))) add(ja, en);
}
// 「Skip」だけは外す（インサイトの「Skip to Blue」＝後回しを押し続けて、先へ進まなくなる）
const inEn = (src) => (EN ? src.replace('|Skip|', '|').replaceAll('b.textContent.trim()', '__ja(b.textContent)').replace("const lab = (b) => b.textContent.replace(/\\s+/g, ' ').trim();", 'const lab = (b) => __ja(b.textContent);') : src);
const LIFE = ['morning', 'house', 'watch', 'night', 'curfew', 'elimination', 'reward', 'ending', 'prologue'];

/** 時計を丸ごと X 倍にする（時計・待ち・演出・声）。残り時間を削らないので、競技の中身は等倍で遊んだ時と同じになる */
const warp = (X) => {
  const p0 = performance.now(), d0 = Date.now(), pn = performance.now.bind(performance), dn = Date.now, st = window.setTimeout, si = window.setInterval, ra = window.requestAnimationFrame;
  window.__realSI = si.bind(window); window.__realNow = dn.bind(Date);
  performance.now = () => p0 + (pn() - p0) * X; Date.now = () => Math.round(d0 + (dn.call(Date) - d0) * X);
  window.setTimeout = (f, ms, ...a) => st.call(window, f, (ms ?? 0) / X, ...a); window.setInterval = (f, ms, ...a) => si.call(window, f, Math.max(4, (ms ?? 0) / X), ...a);
  window.requestAnimationFrame = (f) => ra.call(window, () => f(performance.now()));
  si.call(window, () => { for (const a of document.getAnimations()) if (a.playbackRate !== X) a.playbackRate = X; }, 60);
  const play = HTMLMediaElement.prototype.play; HTMLMediaElement.prototype.play = function (...a) { if (!this.loop) try { this.playbackRate = X; } catch { /* 上限 */ } return play.apply(this, a); };
  const go = AudioBufferSourceNode.prototype.start; AudioBufferSourceNode.prototype.start = function (...a) { if (!this.loop) this.playbackRate.value = X; return go.apply(this, a); };
};
/** ページの中の記録係：出た文・場面の変わり目・残り物・食い違い */
const recorder = () => {
  const R = (window.__rec = { buf: [], last: {}, ph: '', phAt: 0, bad: {}, spots: {}, sum: null });
  const vis = (e) => e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
  const sq = (x) => x.replace(/\s+/g, ' ').trim();
  const put = (x) => R.buf.push(x);
  const BAD = /undefined|NaN|\[object|\{[a-zA-Z_][\w.]*\}|さんさん|(?:^|\s)[a-z]{2,10}\.[a-zA-Z][\w]*(?:\.\w+)*(?:\s|$)/;
  const say = (k, x) => { x = sq(x); if (!x || R.last[k] === x) return; if (k === 'panel' && R.last[k] && x.replace(/\d+/g, '#') === R.last[k].replace(/\d+/g, '#')) { R.last[k] = x; return; } R.last[k] = x; put(`${tag()} ${k === 'panel' ? '〈画面〉' : k === 'toast' ? '（知らせ）' : k === 'fx' ? '（演出）' : ''}${x.slice(0, 700)}`); const m = BAD.exec(x); if (m) flag(`文の取り残し ${m[0]}`, x.slice(0, 160)); };
  const flag = (k, d) => { if ((R.bad[k] = (R.bad[k] ?? 0) + 1) > 1) return; put(`!!${tag()} ${k} ｜ ${typeof d === 'string' ? d : JSON.stringify(d)}`); };
  R.flag = flag; R.put = put;
  const G = () => window.__fc?.G, S = () => G()?.state;
  const tag = () => { const s = S(); if (!s) return '[-]'; const c = document.querySelector('.hud-timer')?.parentElement?.textContent?.match(/\d{1,2}:\d\d/)?.[0] ?? ''; const m = s.match ?? (s.phase === 'morning' ? s.assembly?.slot : null); return `[D${s.day} ${s.phase} ${c}${m ? ` ${m.id}/${String(m.state?.phase ?? m.state?.stage ?? m.state?.step ?? '').slice(0, 14)}` : ''} ${s.actors.hero.pos.room}]`; };
  const roots = () => [...document.querySelectorAll('#ui > *, body > *')].filter((e) => !['SCRIPT', 'STYLE', 'LINK'].includes(e.tagName)).map((e) => `${e.tagName.toLowerCase()}${e.id ? '#' + e.id : ''}.${String(e.className).split(' ').slice(0, 2).join('.')}${vis(e) ? '' : '(隠)'}`);
  R.snap = () => { const s = S(); if (!s) return null; const al = Object.values(s.actors).filter((a) => a.alive); return { day: s.day, phase: s.phase, alive: al.length, prison: al.filter((a) => a.house === 'prison').length, hero: s.actors.hero.house, heroPieces: s.actors.hero.pieces, pieces: Object.values(s.actors).reduce((n, a) => n + a.pieces, 0), bgm: window.__fc.Sound.bgmId, dom: document.querySelectorAll('*').length, canvas: document.querySelectorAll('canvas').length, heap: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), tex: Object.keys(window.__fc.field()?.textures?.list ?? {}).length, left: Math.round(s.phaseLeft / 1000), roots: roots() }; };
  let deadAt = {};
  (window.__realSI ?? setInterval)(() => {
    const s = S(); if (!s) return;
    const box = [...document.querySelectorAll('.dlg-box, .dlg-screen')].filter(vis).at(-1);
    if (box) { const nm = box.querySelector('.dlg-name')?.textContent ?? '', tx = box.querySelector('.dlg-text')?.textContent ?? ''; if (tx) say('dlg', `${nm}：${tx}`);
      const who = Object.values(s.actors).find((a) => a.id !== 'hero' && !a.alive && (a.name ?? '') && (nm === a.name || nm === (a.name ?? '').split('・')[0])); if (who && !['elimination'].includes(s.phase)) flag(`脱落した人が話す ${who.id}`, `${nm}：${tx}`); }
    document.querySelectorAll('.toast').forEach((e) => { if (!e.dataset.rec) { e.dataset.rec = '1'; put(`${tag()} （知らせ）${sq(e.textContent)}`); } });
    document.querySelectorAll('.fx .fx-text, .fr-float, .bubble').forEach((e) => { if (!e.dataset.rec && vis(e)) { e.dataset.rec = '1'; say('fx', e.textContent); } });
    const top = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter(vis).at(-1);
    // 画面の文は、前に見た時から増えた行だけ書く（数字だけの変化は書かない）
    if (top && !top.querySelector('.dlg-text')) {
      const name = window.__fc.layer().top ?? '', lines = top.innerText.split('\n').map(sq).filter(Boolean), seen = R.lines?.name === name ? R.lines.set : new Set();
      const fresh = lines.filter((x) => { const k = x.replace(/[\d:.,]+/g, '#'); if (seen.has(k)) return false; seen.add(k); return true; });
      R.lines = { name, set: seen }; if (fresh.length) say(`panel`, `<${name}> ${fresh.join(' / ')}`);
    }
    const k = `${s.day}:${s.phase}`;
    if (k !== R.ph) { const now = Date.now(); put(`== ${R.ph} → ${k}（人の時計で ${R.phAt ? Math.round((now - R.phAt) / 1000) : 0} 秒） ${JSON.stringify(R.snap())}`); R.ph = k; R.phAt = now; }
    // 生きていない人が館にいる・話に出る前の数え
    const hall = !!G().hall;
    if (!['elimination', 'ending'].includes(s.phase)) for (const v of (window.__fc.field()?.actors?.entries?.() ?? [])) { const [id, view] = v; if (id === 'hero' || s.actors[id]?.alive !== false) { delete deadAt[id]; continue; } if (view?.sprite?.visible !== false && s.actors[id].pos.room === s.actors.hero.pos.room && (deadAt[id] = (deadAt[id] ?? 0) + 1) === 15) flag(`脱落した人が立っている ${id}`, s.actors[id].pos); }
    for (const a of Object.values(s.actors)) if (a.pieces < 0 || !Number.isInteger(a.pieces)) flag(`メダルの数 ${a.id}`, String(a.pieces));
    if (s.match) for (const p of s.match.players) if (!s.actors[p]?.alive) flag(`脱落した人が競技にいる ${s.match.id}`, p);
    void hall;
  }, 70);
};
/** 英語で遊ぶ時：見えている文字に残った日本語を集める */
const leftJa = () => {
  const JP = /[ぁ-んァ-ヶ一-龠]/, seen = new Set(); window.__jp = [];
  const add = (where, x) => { x = x.replace(/\s+/g, ' ').trim(); const k = `${where}｜${x.replace(/\d+/g, '#')}`; if (!x || !JP.test(x) || seen.has(k)) return; seen.add(k); const s = window.__fc?.G?.state; window.__jp.push(`D${s?.day ?? 0} ${s?.phase ?? 'title'}${s?.match ? `/${s.match.id}` : ''}｜${where}｜${x.slice(0, 160)}`); };
  (window.__realSI ?? setInterval)(() => {
    if (!document.body) return;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (JP.test(n.nodeValue)) { const p = n.parentElement; if (p?.getClientRects().length && getComputedStyle(p).visibility !== 'hidden' && !p.closest('script,style,[data-dev]')) add(`${p.closest('[class]')?.className ?? p.tagName}`.slice(0, 50), n.nodeValue); }
    for (const o of window.__fc?.field?.()?.children?.list ?? []) if (o.type === 'Text' && o.visible && JP.test(o.text)) add('field', o.text);
  }, 400);
};
(async () => {
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--enable-precise-memory-info'] });
  const ctx = await newPhoneContext(browser, { deviceScaleFactor: Number(E.DPR ?? 1) });
  const page = await ctx.newPage(); const log = fs.createWriteStream(`${out}/log.txt`), t0 = Date.now();
  const put = (x) => log.write(`${String(Math.round((Date.now() - t0) / 1000)).padStart(5)} ${x}\n`);
  let errs = 0; page.on('pageerror', (e) => { errs++; put(`!!ERR ${String(e.stack ?? e).slice(0, 900)}`); });
  page.on('console', (m) => { if (m.type() === 'error') { errs++; put(`!!console ${m.text().slice(0, 500)}`); } });
  page.on('response', (r) => { if (r.status() >= 400) put(`!!HTTP ${r.status()} ${r.url()}`); });
  // VOICE=1：鳴った声と、その時の画面の文字を並べて書く（英語の時に、字幕と声の中身がずれていないかを見る。同じ声の2回目は出ない）
  if (E.VOICE) {
    const text = {}, VD = path.join(__dirname, '../src/data');
    for (const [who, c] of Object.entries(JSON.parse(fs.readFileSync(path.join(VD, 'voice_lines.json'), 'utf8')).characters)) { for (const [ja, v] of Object.entries(c.lines ?? {})) text[`${who}/lines/${v.file}`] = ja; for (const v of Object.values(c.hitokoto ?? {})) text[`${who}/${v.file}`] = v.t; }
    for (const [who, c] of Object.entries(JSON.parse(fs.readFileSync(path.join(VD, 'voice.json'), 'utf8')).characters)) for (const g of Object.values(c)) if (g && typeof g === 'object') for (const v of Object.values(g)) if (v?.file) text[`${who}/${v.file}`] = v.text;
    page.on('request', (r) => { const m = /audio\/voice\/(.*)$/.exec(r.url()); if (!m) return; const k = decodeURIComponent(m[1]);
      setTimeout(async () => { const shown = await page.evaluate(() => [...document.querySelectorAll('.dlg-text,.bubble,[class*="say"],[class*="subtitle"]')].filter((e) => e.offsetParent).map((e) => e.innerText).join(' / ').slice(0, 160)).catch(() => ''); put(`♪ ${k} ${text[k] ?? '?'} ｜${shown}`); }, 60); });
  }
  const X = Number(E.TIME ?? 8); if (X !== 1) await page.addInitScript(`(${warp.toString()})(${X})`);
  if (EN) {
    await page.addInitScript(`(() => { const M = ${JSON.stringify(JA_OF)}; window.__ja = (x) => { x = String(x).replace(/\\s+/g, ' ').trim(); return M[x] ?? x; };
      try { const k = 'fc.meta', m = JSON.parse(localStorage.getItem(k) || '{}'); m.settings = { ...(m.settings || {}), lang: 'en' }; localStorage.setItem(k, JSON.stringify(m)); } catch { /* 初回 */ } })()`);
    await page.addInitScript(leftJa);
  }
  await page.addInitScript(`(${inEn(lifeSrc)})(${JSON.stringify(cfg)});window.__press=${inEn(pressSrc)};(${recorder.toString()})();`);
  if (E.KILL) await ctx.addInitScript(() => { window.addEventListener('pagehide', (e) => e.stopImmediatePropagation(), true); document.addEventListener('visibilitychange', (e) => e.stopImmediatePropagation(), true); });
  // FILM=ls：その競技の間、2 秒ごとに画面を残す（説明の写真を選ぶ時など。DPR=2 で 2 倍の大きさ）
  if (E.FILM) { fs.mkdirSync(`${out}/film`, { recursive: true }); let k = 0, on = false;
    setInterval(async () => { if (on) return; on = true; const at = await page.evaluate(() => window.__fcSlot?.id ?? window.__fcSlot?.engine?.id ?? '').catch(() => ''); if (at === E.FILM) await page.screenshot({ path: `${out}/film/${String(++k).padStart(4, '0')}.jpg`, type: 'jpeg', quality: 92 }).catch(() => {}); on = false; }, 2000).unref(); }
  let n = 0; const shot = async (name) => { n++; await page.screenshot({ path: `${out}/shots/${String(n).padStart(4, '0')}_${name.replace(/[^\w:.-]/g, '_').replace(/:/g, '-').slice(0, 60)}.jpg`, type: 'jpeg', quality: 80 }).catch(() => {}); };
  const leftSeen = new Set(); if (EN) fs.writeFileSync(`${out}/japanese.txt`, '');
  const drain = async () => { for (const x of await page.evaluate(() => window.__rec?.buf.splice(0) ?? []).catch(() => [])) put(x); if (EN) for (const x of await page.evaluate(() => window.__jp?.splice(0) ?? []).catch(() => [])) if (!leftSeen.has(x)) { leftSeen.add(x); fs.appendFileSync(`${out}/japanese.txt`, `${x}\n`); } };
  const names = (re) => (EN ? new RegExp(Object.keys(JA_OF).filter((k) => re.test(JA_OF[k])).map((k) => `^${k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`).join('|')) : re);
  const btn = async (re) => { const b = page.getByRole('button', { name: names(re) }).last(); await b.waitFor({ timeout: 15000 }); await page.waitForTimeout(350); await b.tap(); };
  // ---- タイトル → 登録
  await page.goto(URL_); await page.waitForTimeout(1800); await shot('title');
  if (!E.START) {
  await btn(/はじめから/); await page.waitForTimeout(700);
  if (cfg.gender === 'f') await page.locator('.rg-g').nth(1).tap();
  await page.locator(`.rg-card[data-job="${E.JOB ?? 'freeter'}"]`).tap(); await page.waitForTimeout(400); await shot('register1');
  await btn(/次へ/); await page.waitForTimeout(400);
  await page.locator('.rg-diff .btn').nth(Number(E.LEVEL ?? 1)).tap(); await page.waitForTimeout(200); await shot('register2');
  await btn(/大会に参加する/);
  }
  // ---- 遊ぶ
  const live = () => page.evaluate(() => {
    const w = window.__fc, s = w?.G?.state; if (!s) return { gone: true, title: !!document.querySelector('.title-screen') };
    const m = s.match ?? (s.phase === 'morning' ? s.assembly?.slot : null);
    let sig = 0; if (m) { const j = JSON.stringify(m.state); for (let i = 0; i < j.length; i += 3) sig = (sig * 31 + j.charCodeAt(i)) | 0; }
    return { day: s.day, phase: s.phase, room: s.actors.hero.pos.room, x: s.actors.hero.pos.x, y: s.actors.hero.pos.y, alive: s.actors.hero.alive, match: m?.id, sub: m ? `${m.state.phase ?? m.state.stage ?? m.state.step ?? ''}`.slice(0, 16) : '', sig, top: w.layer().top, hall: !!w.G.hall, arrival: !!w.G.arrival, pill: !!document.getElementById('stuck-pill'), fatal: document.querySelector('#fatal pre')?.textContent?.slice(0, 300), left: Math.round(s.phaseLeft), seen: s.seen.length + Object.keys(s.flags).length, intro: !!s.flags.introDone, asm: !!s.assembly?.done, text: document.querySelector('#ui')?.innerText.length ?? 0 };
  });
  const cont = async () => { for (let i = 0; i < 80; i++) { const b = page.getByRole('button', { name: names(/^つづきから$/), exact: true }); if (await b.count() && await b.tap({ timeout: 2000 }).then(() => true, () => false)) return true; if (i % 3 === 2) await page.touchscreen.tap(400, 200).catch(() => {}); await page.waitForTimeout(300); } return false; };
  const again = async () => { await page.reload(); await page.waitForTimeout(700); if (!(await cont())) put('!!「つづきから」が押せない'); for (let i = 0; i < 60; i++) { await page.waitForTimeout(100); const go = page.getByRole('button', { name: names(/^続きから開く$/), exact: true }); if (await go.count().catch(() => 0)) await go.tap({ timeout: 1000 }).catch(() => {}); if (!(await live().catch(() => ({ gone: 1 }))).gone) break; } };
  if (E.START) { await page.evaluate((ls) => { localStorage.clear(); for (const [k, v] of Object.entries(JSON.parse(ls))) localStorage.setItem(k, v); }, fs.readFileSync(E.START, 'utf8')); await again(); }
  let held = 0; const spots = new Set(), days = {}; let snapMorning = null, snapPrison = null, prisonTry = 0, retry = 0, key = '', since = Date.now(), poke = 0, told = 0, last = null, end = '時間切れ', spotAt = null, nextKill = Date.now() + 1e9, kills = 0, dayAt = Date.now();
  if (E.KILL) nextKill = Date.now() + Number(E.KILL) * 1000;
  while (Date.now() - t0 < Number(E.MAX ?? 5400) * 1000) {
    await page.waitForTimeout(30);
    let st; try { st = await live(); } catch { await page.waitForTimeout(300); continue; }
    await drain();
    if (st.gone) { if (last && Date.now() - since > 6000) { end = 'タイトルへ戻った'; await shot('title_end'); break; } continue; }
    if (st.fatal) { put(`!!エラーの画面 ${st.fatal}`); await shot('fatal'); end = 'エラーの画面'; break; }
    if (st.pill && !told) { told = 1; put(`!!進まない時の札 ${JSON.stringify(st)}`); await shot('pill'); }
    // 脱落・準優勝：WIN なら、その日の朝へ
    if (last && last.day !== st.day) { put(`#### DAY${last.day} は ${Math.round((Date.now() - dayAt) / 1000)} 秒`); dayAt = Date.now(); }
    if (st.phase === 'morning' && !days[st.day] && (st.day > 1 || st.asm)) { days[st.day] = 1; snapMorning = { day: st.day, ls: await page.evaluate(() => JSON.stringify(localStorage)) }; fs.writeFileSync(`${out}/morning_${st.day}.json`, snapMorning.ls); }
    // 奈落マッチの前の控え：脱落のやり直しは、まずここから 3 回（だめなら朝から）
    if (E.WIN && st.phase === 'gatherPrison' && snapPrison?.day !== st.day) { snapPrison = { day: st.day, ls: await page.evaluate(() => { window.__fc.G.save(); return JSON.stringify(localStorage); }) }; prisonTry = 0; }
    if (E.UNTIL && st.day >= Number(E.UNTIL)) { end = `DAY${st.day} の朝で止めた`; break; }
    if (E.WIN && snapMorning && retry < 25) {
      const lost = await page.evaluate(() => { const s = window.__fc?.G?.state; if (!s) return ''; const r = s.today?.prisonRanking; if (s.phase === 'elimination' && r?.at(-1) === 'hero') return '脱落'; if (s.day >= 11 && s.phase === 'reward' && s.today?.mainRanking?.[0] !== 'hero') return '準優勝'; return ''; }).catch((e) => { if (/navigation|Execution context/.test(String(e))) return ''; throw e; }); // 結末の後は、ゲームが読み込み直してタイトルへ戻る
      if (lost) { retry++; const back = lost === '脱落' && snapPrison?.day === st.day && prisonTry++ < 3 ? snapPrison : snapMorning; put(`#### DAY${st.day} ${lost} → ${back === snapPrison ? '奈落マッチの前' : '朝'}へ戻す（${retry} 回目）`); await page.evaluate((ls) => { localStorage.clear(); for (const [k, v] of Object.entries(JSON.parse(ls))) localStorage.setItem(k, v); window.__fc.G.save = () => {}; }, back.ls); if (back === snapMorning) snapPrison = null; await again(); last = null; key = ''; since = Date.now(); continue; }
    }
    // 手を進める
    try {
      if (st.arrival) await arrive(st);
      else if (st.match === 'ls' && st.hall && !st.top && (await survive())) { /* 寝室・次の部屋へ歩いた */ }
      else {
        const lifeNow = LIFE.includes(st.phase) && !(st.phase === 'morning' && st.day === 1 && !st.asm);
        if (lifeNow) await page.evaluate((c) => { if (!c.social) for (let i = 0; i < 40; i++) window.__life.L.acts[`${window.__fc.G.state.day}:${window.__fc.G.state.phase}:${i}`] = 1; window.__life.step(); for (const x of window.__life.L.buf.splice(0)) if (/→|====|（誘われた/.test(x)) window.__rec.put(x); }, cfg);
        else {
          await page.evaluate(compBot, 10); await page.evaluate(() => window.__press());
          // 案内の矢印がある時は、そこへ歩いて行く（人と同じ道。着いた後の席や受付は press が続ける）
          await page.evaluate(() => { const w = window.__fc, G = w.G, s = G.state, h = s?.actors.hero; if (s && G.hall && G.guide && G.fieldActive && !G.heroBusy && !w.layer().modal && w.rooms[G.guide.to] && h.pos.room !== G.guide.to && !h.path?.length && !h.route?.length) try { w.sim.setRouteTo(s, h, G.guide.to); } catch { /* 道が無い */ } });
        }
      }
    } catch (e) { if (!/navigation|destroyed|closed/i.test(String(e))) put(`!!手の途中で ${String(e).slice(0, 400)}`); await page.waitForTimeout(200); }
    last = st;
    const k = [st.day, st.phase, st.match, st.sig, st.seen, st.hall, st.top, LIFE.includes(st.phase) ? st.left : '', st.text, st.x, st.y].join('|');
    if (k !== key) { key = k; since = Date.now(); told = 0; }
    else if (Date.now() - since > 6000 && Date.now() > poke) {
      poke = Date.now() + 1500; put(`..6 秒進まない ${JSON.stringify(st)} ${await page.evaluate(() => { const m = window.__fcSlot; return JSON.stringify([window.__fc.layer().all, m && [m.id, m === window.__fc.G.state.match, m.stageLeft, m.state?.phase, m.state?.qi, m.state?.stage, m.state?.show]]); }).catch(() => '')} ${await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent).map((b) => b.textContent.trim().slice(0, 14)).join('/').slice(0, 200)).catch(() => '')}`); if (Date.now() - since < 9000) await shot(`slow_${st.day}_${st.phase}`);
      await page.evaluate(() => { const ls = [...document.querySelectorAll('.layer:not(.layer-passive), .overlay')].filter((l) => l.offsetParent !== null || getComputedStyle(l).position === 'fixed'); const bs = [...(ls.at(-1) ?? document).querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent); (bs.at(-1) ?? ls.at(-1))?.click(); }).catch(() => {});
      if (Date.now() - since > 120000) { put(`!!120 秒進まない`); await shot('stuck'); end = '止まった'; break; }
    }
    // 写真：初めての場面・段階・画面を、少し落ち着いてから
    const spot = [st.day, st.phase, st.match ?? '', st.sub, st.top ?? '', st.hall ? 'h' : ''].join('_');
    if (!spots.has(spot)) { spots.add(spot); await page.waitForTimeout(450); await shot(spot); }
    else if (n < 4000 && (!spotAt || Date.now() - spotAt > 9000)) { spotAt = Date.now(); await shot('t_' + spot); }
    if (Date.now() > nextKill && st.day >= 1 && !st.arrival) {
      const want = await page.evaluate(() => { try { const s = JSON.parse(JSON.parse(localStorage.getItem('fc.save.main')).data); return { day: s.day, phase: s.phase, alive: Object.values(s.actors).filter((a) => a.alive).length, pieces: Object.values(s.actors).reduce((n, a) => n + a.pieces, 0) }; } catch { return null; } });
      kills++; put(`---- 落とす ${spot} 保存 ${JSON.stringify(want)}`); await again(); await page.waitForTimeout(300);
      const got = await page.evaluate(() => window.__rec.snap()).catch(() => null); if (got) { put(`---- 開き直した ${JSON.stringify({ day: got.day, phase: got.phase, alive: got.alive, pieces: got.pieces })}`); if (want && (got.alive !== want.alive || got.pieces !== want.pieces || got.day !== want.day)) put(`!!開き直して変わった ${JSON.stringify(want)} → ${JSON.stringify({ day: got.day, phase: got.phase, alive: got.alive, pieces: got.pieces })}`); await shot(`reopen_${got.day}_${got.phase}`); }
      since = Date.now(); key = ''; nextKill = Date.now() + Number(E.KILL) * 1000 * (0.4 + Math.random() * 1.2);
    }
  }
  /** サバイバルの夜と朝：寝室へ歩いて入る・横になる・次の部屋の扉へ歩く（ここを省くと、2ステージ目からの場面を見ないまま終わる） */
  async function survive() {
    const to = await page.evaluate(() => {
      const w = window.__fc, s = w.G.state, m = s.match?.state, h = s.actors.hero; sessionStorage.setItem('lsAt', Date.now()); /* press の「60 秒で終える」を止め、10 ステージとも遊ぶ */ if (!m?.p?.hero?.alive) return null; if (w.G.heroBusy) return m.phase === 'forming' ? null : { wait: 1 };
      // チームが決まったら、受付の時間を待って、受付室の奥の扉まで歩く（歩かずに手だけ出すと、会場に入らないまま進んで帯も夜も止まる）
      if (m.rcp && ['main_arena', 'reception'].includes(h.pos.room)) {
        if (!m.rcp.done || h.path?.length || h.route?.length || h.step) return { wait: 1 };
        if (h.pos.room === 'main_arena') w.sim.setRouteTo(s, h, 'reception'); else w.sim.setPathTo(s, h, 10, 3);
        return { wait: 1 };
      }
      if (m.phase === 'sleep' && h.pos.room === 'ls_bed') { if (m.p.hero.bed === undefined) { const g = m.teams[m.p.hero.team], i = g.beds.findIndex((b) => !b.people.length); window.__lsBed?.(i); } return { wait: 1 }; }
      // 場面（入口の案内・話・扉を抜ける間）の途中で手だけ出すと、場面を飛ばして先へ進んでしまうので待つ。歩く所は、案内のとおり歩く
      const g = window.__lsGather?.(), common = h.pos.room === 'ls_common', act0 = document.querySelector('.touch-act .act-label')?.textContent ?? '', act = window.__ja?.(act0) ?? act0;
      if (common && m.phase === 'meet' && g === 'event') return { wait: 1 };
      if (common && act === '座る') return { act: 1 };
      const at = !common ? null : m.phase === 'next' ? [18, 7, 'right'] : m.phase === 'meet' && g === 'morning' ? [10, 4, 'up'] : (m.phase === 'meet' && g === 'walk') || (['rooms', 'declare', 'meal'].includes(m.phase) && !h.seat && (m.phase !== 'rooms' || m.p.hero.out)) ? [10, 10, 'up'] : null;
      if (!at) return null;
      if (h.pos.x === at[0] && h.pos.y === at[1]) { h.pos.dir = at[2]; return { act: 1 }; }
      if (!h.path?.length && !h.step) { h.seat = undefined; w.sim.setPathTo(s, h, at[0], at[1]); }
      return { wait: 1 };
    });
    if (!to) { held = 0; return false; }
    held ||= Date.now(); if (Date.now() - held > 25000) { put('!!サバイバルで 25 秒待っても進まない'); await shot('ls_wait'); held = 0; return false; }
    if (to.act) held = 0;
    if (to.act) {
      await page.waitForTimeout(120);
      if (/^(入る|進む|座る)$/.test(await page.evaluate(() => { const x = document.querySelector('.touch-act .act-label')?.textContent ?? ''; return window.__ja?.(x) ?? x; }))) { const b = await page.locator('.touch-act button').boundingBox(); if (b) { await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up(); } }
    }
    await page.waitForTimeout(120);
    return true;
  }
  /** 玄関からホールまで：台へ置いて調べ、扉へ歩く */
  async function arrive(st) {
    const dlg = await page.locator('.dlg-box').count(); if (dlg) { await page.locator('.dlg-box').last().click({ timeout: 1000 }).catch(() => {}); return; }
    if (!(await page.evaluate(() => window.__fc.G.fieldActive))) return;
    const signed = await page.evaluate(() => window.__fc.G.guide?.to === 'main_arena');
    const go = (x, y) => page.evaluate(([x, y]) => { const s = window.__fc.G.state; window.__fc.sim.setPathTo(s, s.actors.hero, x, y); }, [x, y]);
    const key = async (c, ms) => { await page.keyboard.down(c); await page.waitForTimeout(ms); await page.keyboard.up(c); };
    if (st.room === 'entrance_side' && !signed) { if (st.x !== 25) { if (st.x < 8) await key('ArrowRight', 500); else { await go(25, st.y); await page.waitForTimeout(1200); } return; } await key('ArrowUp', 60); await key('KeyZ', 120); await page.waitForTimeout(400); return; }
    if (st.room === 'entrance_side') { if (st.x !== 18) { await go(18, st.y); await page.waitForTimeout(900); } else await key('ArrowUp', 500); return; }
    if (st.room === 'dining') { if (st.x === 5 && st.y === 6) await key('ArrowUp', 700); else { await go(5, 6); await page.waitForTimeout(1500); } }
  }
  await drain(); await page.evaluate(() => window.__rec.snap()).then((x) => put(`== 終わり ${JSON.stringify(x)}`), () => {});
  const meta = await page.evaluate(() => localStorage.getItem('fc.meta')).catch(() => null); put(`meta ${meta}`);
  put(`#### ${end} エラー ${errs} やり直し ${retry} 落とした ${kills}`); console.log(`${out}：${end}　エラー ${errs}　やり直し ${retry}　落とした ${kills}　${Math.round((Date.now() - t0) / 1000)} 秒　最後 ${JSON.stringify(last)}`);
  log.end(); await browser.close();
})();
