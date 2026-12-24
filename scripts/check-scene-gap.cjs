// 台詞の場面のつなぎ目の点検（2026-12-24 本人の実機：合コンの夜で、押すたびに後ろの明るいリビングが一瞬見えて画面がちらついた）。
// 全画面の場面（.overlay.solid）を押して進めながら毎コマ見て、「覆われた画面 → 一瞬だけ後ろが見える／真っ黒 → また覆われた画面」を数える。
// 館内の上に出す台詞の枠が、続きの台詞の間で消えて出し直されるのも数える。絵の読み込みは少し遅らせて（GAP_DELAY、既定 120ms）実機に近づける。
// npm run build の後、sh scripts/with-preview.sh node scripts/check-scene-gap.cjs [場面の名前...]（PORT で別のサーバー、IPHONE=1 でノッチあり）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const DELAY = Number(process.env.GAP_DELAY ?? 120);
const URL0 = `http://localhost:${process.env.PORT ?? 4173}/FALSE-CROWN/`;
const SCENES = {
  goukon: { label: '合コンの夜（夕食）', secs: 50, bg: 'goukon_night' },
  conf: { label: '告白部屋（夜）', secs: 30 },
  confp: { label: '告白部屋（奈落棟）', secs: 30 },
  show: { label: '朝の番組（生活棟）', secs: 45 },
  arrow: { label: '夜の会から', secs: 45 },
  opening: { label: 'オープニングから', secs: 45 },
  // 続きの台詞を直に重ねる：脱落者インタビューと同じ順（背景つき2つ → 一枚絵のまま → 背景つき2つ）と、館内の上の台詞 3 つ
  chain: { label: 'DAY4 の夜（生活棟）', secs: 30, chain: true },
};
(async () => {
  const args = process.argv.slice(2);
  const names = args.length ? args : Object.keys(SCENES);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  let bad = 0;
  const run = async (name) => {
    const sc = SCENES[name];
    const ctx = await newPhoneContext(browser, { serviceWorkers: 'block', deviceScaleFactor: 1 });
    await ctx.addInitScript(() => {
      localStorage.setItem('fc_dev_cast', 'npc_02_kanzaki,npc_03_kurose,npc_04_mido,npc_05_shiraishi,npc_06_kiryu,npc_09_asahina,npc_11_kisaragi,npc_16_yulia,npc_17_allen,npc_18_lance,npc_19_celine');
      const w = (window.__gap = { on: false, gaps: [], blinks: [], solids: 0, stories: 0, frames: 0 });
      let lastText = '';
      const textNow = () => { const e = [...document.querySelectorAll('#ui > .solid')].pop(); return `${(e?.style.backgroundImage.match(/([\w-]+)\.\w+["')?]*[^/]*$/) ?? [])[1] ?? ''}「${(e?.textContent ?? '').slice(0, 40)}」`; };
      let since = 0, was = false, last = '', kind = '';
      let boxGone = 0, boxWas = false, boxSig = '', boxText = '';
      let ids = new WeakSet();
      const op = (e) => Number(getComputedStyle(e).opacity);
      // 画面を開く処理も同じコマの中で動くので、その後（描く直前）の形を見る。印の大きさを毎コマ変えると、ResizeObserver がそこで呼ばれる
      const mark = document.createElement('div');
      mark.style.cssText = 'position:fixed;left:-20px;top:0;width:1px;height:1px';
      let odd = false;
      const beat = () => { odd = !odd; mark.style.width = odd ? '2px' : '1px'; requestAnimationFrame(beat); };
      const tick = () => {
        const ui = document.getElementById('ui');
        if (!w.on || !ui) return;
        w.frames++;
        const now = performance.now();
        const fade = document.getElementById('fade');
        const black = !!fade && op(fade) > 0.5;
        // 重なった画面の、後ろが透ける割合（出かけの画面も数える）
        let through = 1;
        for (const e of ui.children) if (e.classList.contains('solid') || e.classList.contains('match')) {
          through *= 1 - op(e);
          if (!ids.has(e)) { ids.add(e); w.solids++; }
        }
        const covered = !black && through < 0.05;
        if (covered) {
          if (!was && since && now - since < 900) w.gaps.push({ ms: Math.round(now - since), kind, a: lastText, b: textNow(), from: last, to: [...ui.children].filter((e) => e.classList.contains('solid')).pop()?.className });
          since = 0;
          lastText = textNow();
          last = [...ui.children].filter((e) => e.classList.contains('solid')).pop()?.className ?? 'match';
        } else if (was) { since = now; kind = black ? 'black' : 'behind'; }
        was = covered;
        // 台詞の枠：続きの台詞の間の出し直し
        const boxes = [...ui.querySelectorAll(':scope > .dlg-screen.tap-next > .dlg-box')];
        for (const b of boxes) if (!ids.has(b)) { ids.add(b); w.stories++; }
        const on = black ? undefined : boxes.filter((b) => op(b.parentElement) > 0.9).pop();
        // 背景の変わらない続きの台詞だけ数える（場所や見せ方が変わる時の、ふわっとした切り替えは数えない）
        const sig = on && `${on.parentElement.classList.contains('solid')}${on.parentElement.classList.contains('on-cg')}${on.parentElement.style.backgroundImage}`;
        if (on) { if (!boxWas && boxGone && sig === boxSig && now - boxGone < 260) w.blinks.push(`${Math.round(now - boxGone)}「${boxText}→${on.textContent.slice(0, 14)}」${w.snap}`); boxGone = 0; boxSig = sig; boxText = on.textContent.slice(0, 14); } else if (boxWas) { boxGone = now; w.snap = [...ui.children].map((e) => `${e.className}:${op(e)}`).join(' / '); }
        // 間に台詞の枠の無い画面（札など）が出ていたら、出し直しではない
        else if (covered) boxGone = 0;
        boxWas = !!on;
      };
      document.addEventListener('DOMContentLoaded', () => { document.body.append(mark); new ResizeObserver(tick).observe(mark); beat(); });
    });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    await page.route(/\/assets\/.*\.(png|webp|jpg)$/, async (route) => { if (DELAY) await new Promise((r) => setTimeout(r, DELAY)); await route.continue().catch(() => {}); });
    await page.goto(URL0); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    await page.getByRole('button', { name: sc.label, exact: true }).first().tap();
    await page.evaluate(() => { window.__gap.on = true; });
    if (sc.chain) {
      await page.waitForFunction(() => window.__fc.G.fieldVisible && !document.querySelector('#ui > .layer:not(.layer-passive)'), null, { timeout: 20000 }).catch(() => {});
      await page.evaluate(() => {
        const { ui } = window.__fc.G;
        const L = (speaker, n) => [0, 1].map((i) => ({ speaker, text: `つなぎ目の確認${n}の${i + 1}。` }));
        const url = new URL('assets/', location.href);
        void (async () => {
          for (let k = 0; k < 3; k++) {
            const bg = { bg: 'confession_room', keepBust: 'hero' };
            await ui.playStory(L('hero', 1), bg);
            await ui.playStory(L('narrator', 2), bg);
            const off = ui.showCg(`${url}none.webp`);
            await ui.playStory(L('hero', 3), { cg: true });
            off();
            await ui.playStory(L('hero', 4), { bg: 'goukon_night' });
            await ui.playStory(L('hero', 5));
            await ui.playStory(L('npc_18_lance', 6));
            await ui.playStory(L('narrator', 7));
          }
        })();
      });
    }
    const t0 = Date.now();
    while (Date.now() - t0 < sc.secs * 1000) {
      await page.waitForTimeout(350);
      await page.evaluate(() => {
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !e.disabled; };
        const tops = [...document.querySelectorAll('#ui > .layer:not(.layer-passive)')];
        const top = tops[tops.length - 1];
        if (top && !top.classList.contains('layer-wait')) {
          // 選ぶ窓が、背景の絵の上に出ている回数（合コンの王様ゲームで主人公が当たった時など。くじ次第で出ない回もある）
          if (top.querySelector('.choose-dlg') && document.querySelector('#ui > .cg-back') && window.__gap.dlg !== top) { window.__gap.dlg = top; window.__gap.held = (window.__gap.held || 0) + 1; }
          const btns = [...top.querySelectorAll('button:not([disabled])')].filter(vis).filter((b) => !/スキップ|もどる|戻る/.test(b.textContent));
          const box = top.querySelector('.dlg-box');
          if (box) box.click();
          else if (btns.length) (btns.find((b) => /次へ|OK|はい|始める|参加|行く|進む/.test(b.textContent)) ?? btns[0]).click();
          else top.click();
        }
      });
    }
    const r = await page.evaluate(() => ({ ...window.__gap, dlg: null }));
    // 残像の消し忘れ（止めて少し待てば 1 枚も残らない）
    await page.waitForTimeout(1500);
    const left = await page.evaluate(() => document.querySelectorAll('.layer-ghost').length);
    const ok = !r.gaps.length && !r.blinks.length && !left && !errs.length;
    if (!ok) bad++;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}：全画面 ${r.solids}・台詞の場面 ${r.stories}・${r.frames} コマ。一瞬の抜け ${r.gaps.length}（${r.gaps.map((g) => `${g.kind}${g.ms}`).join(' ')}）・枠の出し直し ${r.blinks.length}（${r.blinks.join(' ')}）・残像の残り ${left}・背景の上の選ぶ窓 ${r.held ?? 0}${errs.length ? ` エラー ${errs.slice(0, 2).join(' | ')}` : ''}`);
    if (process.env.V) for (const g of r.gaps) console.log(`   ${g.kind} ${g.ms}ms  ${g.from} ${g.a} → ${g.to} ${g.b}`);
    await ctx.close();
  };
  // 2 つずつ並べて進める
  const q = names.slice();
  await Promise.all([0, 1].map(async () => { for (let n = q.shift(); n; n = q.shift()) await run(n); }));
  await browser.close();
  console.log(bad ? 'SOME FAIL' : 'ALL OK');
  process.exit(bad ? 1 : 0);
})();
