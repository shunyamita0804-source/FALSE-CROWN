// クラウン・カンパニー（DAY5）の人の台詞を、実際の画面で確かめる（2026-12-24、本人「この人らしくない　これがあると困ります」）。
// - 会社を画面で遊び（comp-bot.cjs）、出た台詞に「さんさん」・さん付けの人の呼び捨て・差し込みの残りが無いか
// - 22人の台詞の全部を、台詞の箱・選ぶ画面・会議の3つの箱に入れて、はみ出しが無いか
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-comp-lines.cjs [写真の保存先]
//   SEED=3  SEC=90（遊ぶ秒数）  GAME_LANG=en（英語で、訳の全部を同じ箱に入れて測る。呼び方の点検は日本語だけ）
const fs = require('node:fs');
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const { compBot } = require('./comp-bot.cjs');
const LINES = require('../src/locales/ja/comp_lines.json'), BOSS = require('../src/locales/ja/comp_boss_lines.json');
const EN = process.env.GAME_LANG === 'en', EN_DIR = `${__dirname}/../src/locales/en/lines`, EN_OF = EN ? Object.assign({}, ...fs.readdirSync(EN_DIR).map((f) => require(`${EN_DIR}/${f}`))) : {}, inLang = (t) => EN ? EN_OF[t] ?? t : t;
const out = process.argv[2]; if (out) fs.mkdirSync(out, { recursive: true });
const SEED = Number(process.env.SEED ?? 3), SEC = Number(process.env.SEC ?? 90);
(async () => {
  const browser = await chromium.launch(), ctx = await newPhoneContext(browser, { deviceScaleFactor: 1 });
  const page = await ctx.newPage(), W = (ms) => page.waitForTimeout(ms), errs = []; page.on('pageerror', (e) => errs.push(String(e.stack ?? e).slice(0, 400)));
  let fails = 0; const check = (n, ok, d = '') => { if (!ok) fails++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1200);
  const id = await page.evaluate(async (seed) => {
    const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
    for (let i = 0; i < 60; i++) {
      const s = a.useNewDay1(a.newGame({ gender: 'm', name: 'アキ', seed: seed * 1000 + i, castMode: 'random' }));
      Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true });
      if (!(await a.autoAdvance(s, 5, 'main')) || !a.midMatch(s, 0.12)) continue;
      a.saveGame(s); return s.match.id;
    }
    return null;
  }, SEED);
  check('会社の途中のセーブを作る', id === 'comp', String(id));
  if (EN) await page.evaluate(() => { const k = 'fc.meta', m = JSON.parse(localStorage.getItem(k) || '{}'); m.settings = { ...(m.settings || {}), lang: 'en' }; localStorage.setItem(k, JSON.stringify(m)); });
  await page.reload(); await W(600);
  for (let i = 0; i < 40; i++) { const b = page.getByRole('button', { name: EN ? 'Continue' : 'つづきから', exact: true }); if (await b.count() && await b.tap({ timeout: 2000 }).then(() => true, () => false)) break; await W(300); }
  await page.waitForFunction(() => window.__comp?.alive() && document.querySelector('#cp_dlg'), null, { timeout: 40000 });

  // 1. 遊んで、出た台詞を集める
  await page.evaluate(() => {
    const S = (window.__seen = new Map());
    const put = (who, t) => { t = (t ?? '').replace(/▼/g, '').trim(); if (t) S.set(`${who}|${t}`, 1); };
    new MutationObserver(() => {
      const d = document.querySelector('#cp_dlg'); if (d && !d.hidden) put(d.className === 'sys' ? '' : document.querySelector('#cp_nm')?.textContent, document.querySelector('#cp_tx')?.textContent);
      const k = document.querySelector('#cp_cmd.tk9'); if (k && !k.hidden) put(k.querySelector('.bx b')?.firstChild?.textContent, k.querySelector('.bx p')?.textContent);
      const m = document.querySelector('#cp_mp .say'); if (m?.querySelector('b')) put(m.querySelector('b').textContent.split('　').pop(), [...m.childNodes].filter((x) => x.nodeName !== 'B').map((x) => x.textContent).join(''));
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class'] });
  });
  const t0 = Date.now(); let shots = 0;
  while (Date.now() - t0 < SEC * 1000 && await page.evaluate(() => !!window.__comp?.alive())) {
    await page.evaluate(compBot, 6).catch(() => {}); await W(400);
    if (out && shots < 14 && await page.evaluate(() => !!document.querySelector('#cp_dlg:not([hidden]):not(.sys), #cp_cmd.tk9:not([hidden])'))) await page.screenshot({ path: `${out}/play_${shots++}.png` });
  }
  const seen = (await page.evaluate(() => [...window.__seen.keys()])).map((x) => x.split('|'));
  if (out) fs.writeFileSync(`${out}/seen.txt`, seen.map((x) => x.join('\t')).join('\n'));
  const npc = seen.filter(([w]) => w && w !== 'あなた' && w !== 'You' && w !== 'アキ');
  check('台詞が出た', npc.length > 25, `${npc.length}文・${new Set(npc.map(([w]) => w)).size}人`);
  const bad = npc.filter(([, t]) => /さんさん|くんさん|ちゃんさん|\{\w+\}|undefined|NaN/.test(t)); check('呼び方の重なり・差し込みの残りが無い', !bad.length, bad.map((x) => x.join('：')).join(' / '));
  const NAMES = 'レオン ココ リチャード クロエ マイク ダニー エミリー フェリックス ロザリー ヘレナ ユリア アレン ランス セリーヌ マレーネ ワット レックス モニカ ユリウス ノワール ニヴェール セバスチャン'.split(' ');
  const ALWAYS = ['レオン', 'クロエ', 'ココ', 'エミリー', 'ワット', 'マレーネ', 'モニカ', 'ランス', 'セリーヌ', 'ユリウス', 'ダニー'];
  const bare = npc.filter(([w, t]) => ALWAYS.includes(w) && NAMES.some((n) => n !== w && !(w === 'モニカ' && n === 'モニカ') && new RegExp(`(?<![ァ-ヶー])${n}(?![ァ-ヶー]|さん|ちゃん|くん)`).test(t)));
  check('さん付けの人の呼び捨てが無い', !bare.length, bare.map((x) => x.join('：')).join(' / '));

  // 2. 全部の台詞を、3 つの箱に入れて測る（{x} はいちばん長い名前、{n} はいちばん長い命令）
  const all = []; for (const [p, o] of [...Object.entries(LINES), ...Object.entries(BOSS)]) if (p !== '_note') for (const [k, t] of Object.entries(o)) if (t) all.push([p, k, inLang(t).replaceAll('{x}', EN ? 'Sebastian' : 'フェリックスさん').replaceAll('{n}%', '75%').replaceAll('{n}', EN ? 'a baby deer learning to walk' : '生まれたての子鹿').replaceAll('{d}', EN ? 'Development' : '開発部')]);
  const over = await page.evaluate(([all, en]) => {
    const root = document.querySelector('.comp-root') ?? document.querySelector('#cp_dlg').parentElement, o = [], rg = document.createRange();
    const fit = (el, box) => { rg.selectNodeContents(el); const q = rg.getBoundingClientRect(), b = box.getBoundingClientRect(); return q.left >= b.left - 1 && q.right <= b.right + 1 && q.top >= b.top - 1 && q.bottom <= b.bottom + 1; };
    const split = (t) => en ? window.__comp.U.cut1(t) : t.match(/[^。！？]*[。！？]*　?/g).filter((x) => x.trim());
    const st = document.querySelector('#cp_st') ?? root, k = st.getBoundingClientRect().width / 844;
    const d = document.querySelector('#cp_dlg'), tx = document.querySelector('#cp_tx'), hid = d.hidden; d.hidden = false; d.className = '';
    for (const [p, key, t] of all) for (const x of split(t)) { tx.textContent = x; const h = tx.getBoundingClientRect().height / k; if (!fit(tx, document.querySelector('#cp_box')) || h > 70) o.push(`箱 ${p}.${key} ${x} ${Math.round(h)}`); }
    d.hidden = hid;
    const c = document.querySelector('#cp_cmd'), old = [c.className, c.innerHTML, c.hidden];
    c.className = 'tk9'; c.hidden = false; c.innerHTML = `<div class="bx"><b>${en ? 'Sebastian' : 'セバスチャン'}</b><p></p></div><div class="op9"><button><b>あ</b><small>い</small></button></div>`;
    const P = c.querySelector('p'), B = c.querySelector('.bx'), O = c.querySelector('.op9');
    for (const [p, key, t] of all) { P.textContent = t; if (B.getBoundingClientRect().bottom > O.getBoundingClientRect().top + 1 || !fit(P, B)) o.push(`選ぶ ${p}.${key} ${t}`); }
    [c.className, c.innerHTML, c.hidden] = old;
    document.querySelector('#cp_cut')?.remove(); const cut = document.createElement('div'); cut.id = 'cp_cut'; st.append(cut); const { TB, U } = window.__comp;
    for (const [p, key, t] of all) if (key === 'bl') { cut.innerHTML = TB.cutHtml(U.g.people[0], t, 'pale', 'navy'); const b = cut.querySelector('b'), x = cut.querySelector('.tx'); if (b.offsetWidth > x.offsetWidth || b.offsetHeight > 150) o.push(`叫び ${p} ${t} 幅${b.offsetWidth}/${x.offsetWidth} 高さ${b.offsetHeight}`); }
    cut.remove();
    return o;
  }, [all, EN]);
  if (EN) { const ja = all.filter(([, , t]) => /[ぁ-んァ-ヶ一-龠]/.test(t)); check('台詞に日本語が残っていない', !ja.length, `${ja.length}件 ${ja.slice(0, 5).map((x) => x.join('.')).join(' / ')}`); }
  check(`全部の台詞 ${all.length} 文がはみ出さない`, !over.length, `${over.length}件\n  ${over.slice(0, 40).join('\n  ')}`);
  if (out) { // 失敗した時の叫びの帯
    await page.evaluate((t) => { const e = document.createElement('div'); e.id = 'cp_cut'; e.style.zIndex = 99; e.innerHTML = window.__comp.TB.cutHtml(window.__comp.U.g.people[0], t, 'pale', 'navy'); document.querySelector('#cp_st').append(e); }, inLang(LINES.coco.bl));
    await page.waitForTimeout(700); // 帯が開いて字が出るまで
    await page.screenshot({ path: `${out}/shout.png` });
  }
  check('画面の誤りが無い', !errs.length, errs.slice(0, 3).join('\n'));
  await browser.close(); console.log(fails ? `FAIL ${fails}` : 'ALL OK'); process.exit(fails ? 1 : 0);
})();
