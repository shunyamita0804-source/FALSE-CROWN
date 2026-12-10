// 絵の後出し（ポップイン）の点検（2026-12-10 本人の指摘：NPC のアップ絵や建物の物が後からポンポン出てくる）。
// 素材の通信に遅れ（既定 600ms、POPIN_DELAY で変更）を入れ、画面が見えている間に読み終わった絵を「後出し」として数える。
// - 画面の絵（img・背景・枠の絵）：読み終わった瞬間に、見えている要素がその絵を使っていて、暗転していなければ後出し
// - 館内の絵（Phaser のテクスチャ）：館内が見えていて暗転していない時に増えたテクスチャ（素材の絵だけ）は後出し
// 開発者メニューの場面から始め、台詞・ボタンを自動で進める。実機 iPhone ではない（Playwright の Chromium、iPhone 横画面相当）。
// npm run build の後、sh scripts/with-preview.sh node scripts/audit-popin.cjs [結果の JSON] [場面の名前...]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const DELAY = Number(process.env.POPIN_DELAY ?? 600);
const SCENES = {
  tour: { label: '生活棟へ（初めての案内）', secs: 70 },
  hall: { label: 'DAY1 ゲームホールの待機から（11:30。近くの人に話しかけ「話をする」→「雑談」。朝ごはん・館の暮らし・前日の話が出ない）', secs: 40, talk: true },
  tvshow: { label: '朝の番組（生活棟）', secs: 50 },
  confess: { label: '告白部屋（夜）', secs: 40 },
  goukon: { label: '合コンの夜（夕食）', secs: 50 },
  prison: { label: '奈落棟へ（初めての案内）', secs: 60 },
  zukan: { label: '図鑑の一覧から（全部見た扱い）', secs: 15, zukan: true },
};
(async () => {
  const out = process.argv[2] || null;
  const names = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(SCENES);
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const all = {};
  for (const name of names) {
    const sc = SCENES[name];
    const ctx = await newPhoneContext(browser, { serviceWorkers: 'block' });
    await ctx.addInitScript(() => {
      const w = window;
      w.__pop = { dom: [], tex: [], t0: performance.now() };
      const fadeOn = () => !!document.getElementById('fade')?.classList.contains('on');
      const visible = (e) => {
        if (!e.isConnected || e.closest('.layer-wait')) return false;
        const ov = e.closest('.overlay');
        if (ov && !ov.classList.contains('open')) return false;
        const r = e.getBoundingClientRect();
        if (r.width < 4 || r.height < 4 || r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) return false;
        const cs = getComputedStyle(e);
        return cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
      };
      const users = (url) => {
        const path = new URL(url, location.href).pathname;
        const out = [];
        for (const e of document.querySelectorAll('img')) if ((e.currentSrc || e.src).includes(path) && visible(e)) out.push(e);
        for (const e of document.querySelectorAll('[style*="url("]')) if (e !== document.documentElement && (e.getAttribute('style') || '').includes(path) && visible(e)) out.push(e);
        // CSS の変数（html に付けた正式 UI 素材）や class で付く絵：見えている要素の計算済みの背景・枠を見る
        if (!out.length && (document.documentElement.getAttribute('style') || '').includes(path)) {
          for (const e of document.querySelectorAll('#ui *, #hud *, .overlay.open *')) {
            const cs = getComputedStyle(e);
            if ((cs.backgroundImage.includes(path) || cs.borderImageSource.includes(path)) && visible(e)) { out.push(e); break; }
          }
        }
        return out;
      };
      const desc = (e) => `${e.tagName.toLowerCase()}.${String(e.className).split(' ').slice(0, 3).join('.')} in ${(e.closest('.overlay')?.className || '').split(' ').slice(0, 3).join('.')}`;
      new PerformanceObserver((list) => {
        for (const en of list.getEntries()) {
          if (!/\/assets\/.*\.(png|webp|jpg)$/.test(en.name)) continue;
          // 読み終わってから描かれるまでの 1 コマを待って確かめる
          setTimeout(() => {
            if (fadeOn()) return;
            const us = users(en.name);
            if (us.length) w.__pop.dom.push({ t: Math.round(performance.now() - w.__pop.t0), url: en.name.replace(/^.*\/assets\//, ''), where: desc(us[0]) });
          }, 0);
        }
      }).observe({ type: 'resource', buffered: false });
      const hook = () => {
        const fc = w.__fc;
        const f = fc?.field?.();
        if (!f?.textures) return setTimeout(hook, 200);
        const shown = (key) => {
          const walk = (list) => list.some((o) => (o.visible !== false && o.alpha !== 0 && o.texture?.key === key) || (o.list && walk(o.list)));
          return walk(f.sys.displayList.list);
        };
        f.textures.on('addtexture', (key) => {
          if (!/^(asset|char|chard|stand|standd|sit|sitd|fld|d12):/.test(key)) return;
          const G = fc.G;
          if (fadeOn() || !G?.fieldVisible) return;
          // 全画面の画面が上にあって館内が見えていない時は数えない
          if (document.querySelector('.overlay.open.solid, .overlay.open.match')) return;
          // 読み終わってすぐ館内に映った絵だけ（先読みで裏に読んだ絵は数えない）
          setTimeout(() => { if (!fadeOn() && shown(key)) w.__pop.tex.push({ t: Math.round(performance.now() - w.__pop.t0), key, room: G.state?.actors?.hero?.pos?.room ?? null }); }, 60);
        });
      };
      hook();
    });
    const page = await ctx.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(String(e)));
    // 無い素材（拡張子を決め打ちした参照の取り残しなど）
    page.on('response', (r) => { if (r.status() >= 400 && /\/assets\//.test(r.url())) errs.push(`${r.status()} ${r.url().replace(/^.*\/assets\//, '')}`); });
    let slow = false;
    await page.route(/\/assets\/.*\.(png|webp|jpg)$/, async (route) => { if (slow) await new Promise((r) => setTimeout(r, DELAY)); await route.continue(); });
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
    await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
    // ここから先の絵は遅くする（タイトルと開発者メニューは数えない）
    slow = true;
    await page.evaluate(() => { window.__pop.dom = []; window.__pop.tex = []; });
    await page.getByRole('button', { name: sc.label, exact: true }).first().tap();
    const t0 = Date.now();
    const PREF = ['次へ', 'OK', 'はい', '始める', 'つづける', '続ける', '閉じる', '話をする', '雑談', '会話を終える', '確認した', 'わかった', '受け取る', '進む', '入る'];
    let talked = 0;
    while (Date.now() - t0 < sc.secs * 1000) {
      await page.waitForTimeout(450);
      const did = await page.evaluate(([PREF]) => {
        const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 2 && r.height > 2 && !e.closest('.layer-wait') && !e.disabled; };
        const box = [...document.querySelectorAll('.dlg-screen .dlg-box, .dlg-box')].filter(vis).pop();
        if (box) { box.click(); return 'dlg'; }
        const btns = [...document.querySelectorAll('button')].filter(vis);
        for (const p of PREF) { const b = btns.find((x) => x.textContent.trim() === p); if (b) { b.click(); return p; } }
        return '';
      }, [PREF]);
      if (!did && sc.talk && talked < 4) {
        // 近くの NPC に話しかける
        talked++;
        await page.evaluate((i) => {
          const { G } = window.__fc; const s = G.state; const me = s.actors.hero.pos;
          const ids = Object.keys(s.actors).filter((id) => id !== 'hero' && s.actors[id].pos.room === me.room).sort((a, b) => (Math.abs(s.actors[a].pos.x - me.x) + Math.abs(s.actors[a].pos.y - me.y)) - (Math.abs(s.actors[b].pos.x - me.x) + Math.abs(s.actors[b].pos.y - me.y)));
          const id = ids[i % ids.length]; if (!id) return;
          G.heroBusy = false; G.interact({ kind: 'npc', id }, true);
        }, talked);
      }
      if (!did && sc.zukan) {
        await page.evaluate(() => { const c = [...document.querySelectorAll('.zk-cell, .zukan-cell, [class*="zk"] button')]; const b = c[Math.floor(Math.random() * c.length)]; if (b) b.click(); });
      }
    }
    const r = await page.evaluate(() => window.__pop);
    const uniq = (arr, k) => [...new Map(arr.map((x) => [x[k], x])).values()];
    all[name] = { dom: uniq(r.dom, 'url'), tex: uniq(r.tex, 'key'), errs: errs.slice(0, 5) };
    console.log(`== ${name}: 画面の絵 ${all[name].dom.length} 枚、館内の絵 ${all[name].tex.length} 枚が後から出た`);
    for (const d of all[name].dom.slice(0, 12)) console.log(`  dom ${d.t}ms ${d.url}  (${d.where})`);
    for (const d of all[name].tex.slice(0, 12)) console.log(`  tex ${d.t}ms ${d.key}  (${d.room})`);
    if (errs.length) console.log('  errors:', errs.slice(0, 3).join(' | '));
    await ctx.close();
  }
  if (out) require('fs').writeFileSync(out, JSON.stringify(all, null, 1));
  await browser.close();
})();
