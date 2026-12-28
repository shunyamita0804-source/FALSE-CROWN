// クラウン・カンパニー（DAY5）：1試合を勝手に遊びながら、どの台詞の頭でどの声が鳴ったかを書き出す。
//   sh scripts/with-preview.sh node scripts/check-comp-voice.cjs [書き出し先.tsv]   （SEED=数・ROLE=pres など・SECS=秒・RATE=早回し）
// 不合格：台詞の箱で、話している人と別の人の声が鳴っている（前の人の声が残っている時も）／一度も鳴らない。
const fs = require('fs');
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const { compBot } = require('./comp-bot.cjs');
const HK = require('../src/data/hitokoto.json').characters;

const watch = () => {
  // いま鳴っている声。止めたら空に戻す（箱の無い大きな絵の台詞の声を、次の人の箱に数えない）
  const log = (window.__cv = []), S = window.__fc.Sound, play = S.voice, stop = S.stopVoice; let cur = '', shown = '';
  S.stopVoice = function () { cur = ''; stop.call(this); }; S.voice = function (url, ...a) { play.call(this, url, ...a); cur = url; };
  // 台詞の箱は textContent か innerHTML の書き換えで替わる。声は同じ流れの中で呼ばれるので、次の一息で見る
  new MutationObserver(() => {
    const dlg = document.querySelector('#cp_dlg'), tb = document.querySelector('#cp_mp .say:not(.q):not(.big3)');
    const at = tb && !document.querySelector('#cp_cast').hidden ? [tb.querySelector('b')?.textContent ?? '', [...tb.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('')]
      : dlg && !dlg.hidden ? [dlg.className === 'sys' ? '' : document.querySelector('#cp_nm').textContent, document.querySelector('#cp_tx').textContent] : null;
    const k = at?.join('|') ?? ''; if (k === shown) return; shown = k; if (!at) return;
    log.push([...at, cur.replace(/.*voice\//, '')]);
  }).observe(document.querySelector('.comp-root'), { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
};
(async () => {
  const out = process.argv[2], seed0 = +(process.env.SEED ?? 3), br = await chromium.launch(), ctx = await newPhoneContext(br), p = await ctx.newPage(), err = [];
  p.on('pageerror', (e) => err.push(String(e.stack ?? e).slice(0, 400)));
  await p.goto(process.env.URL ?? 'http://localhost:4173/FALSE-CROWN/'); await p.waitForFunction(() => window.__fc);
  await p.evaluate(async (seed) => {
    const a = await window.__fc.audit(); localStorage.setItem('fc.devDayLimitOff', '1');
    for (let i = 0; i < 60; i++) {
      const s = a.useNewDay1(a.newGame({ gender: seed % 2 ? 'm' : 'f', name: 'ハル', seed: seed * 100 + i, castMode: 'random' }));
      Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true });
      if (await a.autoAdvance(s, 5, 'main')) { s.actors.hero.pieces = Math.max(4, s.actors.hero.pieces); a.saveGame(s); return; }
    }
  }, seed0);
  await p.reload();
  for (let i = 0; i < 60 && !(await p.evaluate(() => !!window.__comp)); i++) {
    const b = p.getByRole('button', { name: 'つづきから', exact: true }); if (await b.count()) await b.tap({ timeout: 1500 }).catch(() => {}); else if (i % 3 === 2) await p.touchscreen.tap(400, 200);
    await p.waitForTimeout(400);
  }
  await p.waitForFunction(() => window.__comp && document.querySelector('.comp-root'), null, { timeout: 20000 });
  const names = await p.evaluate(() => Object.fromEntries(window.__comp.U.g?.people.map((x) => [x.name, x.who]) ?? []));
  await p.evaluate(watch); await p.evaluate((r) => { window.__cbkRole = r; }, process.env.ROLE); await p.evaluate(compBot, +(process.env.RATE ?? 3));
  const end = Date.now() + 1000 * (process.env.SECS ?? 60);
  while (Date.now() < end && await p.evaluate(() => !!document.querySelector('.comp-root'))) await p.waitForTimeout(1000);
  const all = Object.assign(names, await p.evaluate(() => Object.fromEntries(window.__comp.U.g?.people.map((x) => [x.name, x.who]) ?? [])));
  const log = await p.evaluate(() => window.__cv), text = (v) => { const [who, , f] = v.split('/'); return HK[who]?.[f?.replace('.mp3', '')]?.t ?? v; };
  const rows = log.map(([n, t, v]) => { const nm = Object.keys(all).find((x) => x && n.endsWith(x)); return { n, t, v, who: nm && all[nm], clip: v && text(v) }; });
  const said = rows.filter((r) => r.who && r.who !== 'hero'), rung = said.filter((r) => r.v), bad = rows.filter((r) => r.v && !r.v.startsWith(`${r.who}/`));
  if (out) fs.writeFileSync(out, rows.map((r) => [r.n, r.clip || '-', r.t].join('\t')).join('\n'));
  console.log(`NPC の台詞の箱 ${said.length}・声が鳴った ${rung.length}・別の人の声 ${bad.length}・エラー ${err.length}`); bad.slice(0, 5).forEach((r) => console.log('  ×', JSON.stringify(r))); err.slice(0, 3).forEach((e) => console.log(e));
  await br.close(); process.exit(bad.length || err.length || !rung.length ? 1 : 0);
})();
