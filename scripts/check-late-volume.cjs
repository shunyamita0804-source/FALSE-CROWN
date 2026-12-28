// 終盤を濃くする場面（docs/late_volume.md）が、時刻どおりに始まって最後まで進むか：看守の取引・振り返り・二人の勝負と翌朝・決勝前夜・決勝の朝の再会・決勝の合間の応援。
// 開発者メニューから入り、館の時間だけ早める。Playwright の iPhone 横画面相当（実機ではない）。IPHONE=1 でノッチのある 932×430。
//   npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-volume.cjs [写真の保存先] [deal,recall,duo,eve,reunion,cheer]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const out = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : null;
const CAST = process.env.CAST || 'npc_02_kanzaki,npc_06_kiryu,npc_10_kujo,npc_17_allen,npc_24_watt,npc_25_rex,npc_03_kurose,npc_11_kisaragi,npc_15_helena,npc_19_celine,npc_26_monica';
const CASES = {
  deal: { btn: 'DAY7 の夜（奈落棟）', until: '8:gather', want: ['板のついたて', '何か言う', '白紙で出す', '二通の封筒を卓に並べて'], flag: 'late:deal:7' },
  recall: { btn: 'DAY8 の夜（生活棟）', until: '9:gather', want: ['の思い出', '何と返す', '位'], flag: 'late:recall:8' },
  duo: { btn: 'DAY9 の夜（生活棟）', until: '10:gather', want: ['三枚のカードのうち', '王冠はどれ？', 'どこに王冠を置く？', '灯りを一つ消した'], flag: 'late:duo:9' },
  eve: { btn: 'DAY10 の夜（生活棟）', until: '11:gather', want: ['廊下の灯りが', '向かい合う二つの台', '何を聞く', '帰ってきた', 'それから何人かが'], flag: 'reunion' },
  reunion: { btn: 'DAY11 の朝（決勝の日）', until: '11:gather', want: ['急ににぎやか', '帰ってきたのは', 'あなたを応援', '大画面の前に集まり'], flag: 'reunion', friends: true },
  cheer: { btn: '決勝（全体）', fin: true, friends: true },
};
const only = (process.argv[3] || Object.keys(CASES).join(',')).split(',');
let total = 0, passed = 0;
const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };
const VIS = '.toast, .dlg-screen, .dlg-box, .layer:not(.layer-passive)';

/** 出ている文を集め、1 回に 1 つだけ先へ進める */
const step = (keep) => {
  const G = window.__fc.G, s = G.state, sel = '.toast, .dlg-screen, .dlg-box, .layer:not(.layer-passive)';
  if (!s) return null;
  const seen = [...document.querySelectorAll(sel)].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' '));
  const r = { at: `${s.day}:${s.phase}`, seen };
  if (keep.some((w) => seen.some((x) => x.includes(w)))) return r;
  const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => l.getClientRects().length && !l.matches('.lvl-recall, .lvl-morning'));
  const top = layers[layers.length - 1];
  const duo = top?.matches('.lvl-duo') ? top : top?.querySelector('.lvl-duo');
  if (duo) {
    const cards = [...duo.querySelectorAll('.lvl-card')], o = [...duo.querySelectorAll('.lvl-duo-o .btn')];
    if (duo.classList.contains('pick')) cards[Math.floor(Math.random() * 3)].click(); else if (o.length) o[Math.floor(Math.random() * o.length)].click();
    return r;
  }
  if (top) {
    const bs = [...top.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent);
    const x = top.querySelector('.talk-x');
    const pick = x || (/どんな話をしますか/.test(top.innerText) ? bs[bs.length - 1] : null) || bs.find((b) => /^(次へ|閉じる|OK|決定|すぐ進む|始める|準備できた|会場へ移動|結果へ進む)$/.test(b.textContent.trim())) || (top.querySelector('.lvl-pick') || top.matches('.lvl-pick') ? bs[Math.floor(Math.random() * bs.length)] : null) || bs.find((b) => !/スキップ|飛ばす/.test(b.textContent)) || null;
    if (pick) pick.click(); else (top.firstElementChild ?? top).click();
    return r;
  }
  const dlg = document.querySelector('.dlg-screen, .dlg-box');
  if (dlg) { dlg.click(); return r; }
  if (['morning', 'house', 'watch', 'night', 'curfew'].includes(s.phase)) {
    const h = s.actors.hero, room = h.house === 'prison' ? 'prison_cells' : 'dining';
    if (h.pos.room !== room && s.phase !== 'curfew' && !h.path.length && !h.route.length) window.__fc.sim.setRouteTo(s, h, room);
    const p0 = s.phase;
    for (let i = 0; i < 30 && G.state === s && s.phase === p0; i++) { G.tick(100); if (document.querySelector(sel)) break; }
    if (s.phase === 'curfew') G.skipFree();
  }
  return r;
};
/** 何人かとだけ仲が良い形にする（応援が分かれるように） */
const friends = () => { const s = window.__fc.G.state; s.friend ??= {}; Object.values(s.actors).filter((a) => a.id !== 'hero').forEach((a, i) => { s.friend[a.id] = [70, 34, 12, 55, 22, 4, 40, 8, 62, 18, 30][i % 11]; }); };

async function play(browser, key) {
  const c = CASES[key], ctx = await newPhoneContext(browser), page = await ctx.newPage();
  const errors = [], text = [], shots = new Set(), cut = new Set();
  let no = 0;
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${key}_${String(++no).padStart(2, '0')}${n ? `_${n}` : ''}.jpg`, type: 'jpeg', quality: 80 }); };
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (r.status() === 404) errors.push(`404 ${r.url()}`); });
  await page.addInitScript((v) => { localStorage.setItem('fc_dev_cast', v); localStorage.setItem('fc.devDayLimitOff', '1'); }, CAST);
  await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー', { exact: true }).tap();
  // 自動対戦の途中で主人公が落ちた時は「開始できません」が出る：閉じて、もう一度
  for (let i = 0; i < 40; i++) {
    await page.getByRole('button', { name: c.btn, exact: true }).tap();
    await page.waitForFunction(() => !!window.__fc?.G?.state || /開始できません/.test(document.body.innerText), null, { timeout: 90_000 });
    if (await page.evaluate(() => !!window.__fc?.G?.state)) break;
    await page.getByRole('button', { name: /^(OK|閉じる)$/ }).last().tap();
    await page.waitForTimeout(400);
  }
  if (c.friends) await page.evaluate(friends);
  const t0 = Date.now();
  if (c.fin) {
    const cuts = [];
    let over = false, lastShout = '';
    while (Date.now() - t0 < 400_000 && !over) {
      await page.waitForTimeout(120);
      const r = await page.evaluate(() => {
        const ch = document.querySelector('.lvl-cheer');
        if (ch) return { cheer: ch.classList.contains('seats') ? ch.querySelector('.lvl-seats').innerText.replace(/\s+/g, ' ') : `wide ${ch.querySelector('.lvl-head').innerText} ${ch.querySelector('.lvl-score').innerText.replace(/\s+/g, '')}` };
        const st = window.__fcSlot?.state;
        if (document.querySelector('.fin') && st) {
          if (st.phase === 'done') return { over: true };
          const go = document.querySelector('.fn-go');
          if (st.phase !== 'play') { if (go && getComputedStyle(go).pointerEvents !== 'none') go.click(); else document.querySelector('.fin').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); }
          else { window.__fcAuto?.(); document.querySelector('.fin').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); }
          return {};
        }
        const b = [...document.querySelectorAll('button')].filter((x) => x.offsetParent && !x.disabled).find((x) => /^(次へ|説明を飛ばす|ルールを確認した|本番へ|スタート|始める|競技を始める|OK|閉じる|決勝へ|はじめる)$/.test(x.textContent.trim()));
        if (b) b.click(); else document.elementFromPoint(400, 200)?.click();
        return {};
      });
      over = !!r.over;
      if (r.cheer && r.cheer !== lastShout) { lastShout = r.cheer; cuts.push(r.cheer); await page.waitForTimeout(550); await shot(); (await offscreen(page, '.lvl-words, .lvl-where')).forEach((x) => cut.add(x)); }
    }
    console.log(cuts.join('\n'));
    check(`${key}：最後まで進む`, over, `${Math.round((Date.now() - t0) / 1000)}秒`);
    const wide = cuts.filter((x) => x.startsWith('wide'));
    check(`${key}：最初と、競技の合間ごとに映る（優勝が決まった後は映らない）`, wide.length >= 2 && wide.length <= 3 && wide[0].includes('まもなく'), String(wide.length));
  } else {
    let end = false, last = '';
    while (Date.now() - t0 < 200_000) {
      await page.waitForTimeout(50);
      const now = await page.evaluate((v) => [...document.querySelectorAll(v)].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ')).join(' '), VIS).catch(() => '');
      const vol = await page.evaluate(() => !!document.querySelector('.lvl-recall, .lvl-duo, .lvl-reunion, .lvl-side')).catch(() => false);
      const hit = c.want.find((w) => now.includes(w) && !shots.has(w));
      if (hit) shots.add(hit);
      if ((hit || (vol && now !== last)) && no < 70) { last = now; await page.waitForTimeout(hit ? 900 : 380); await shot(); (await offscreen(page, '.lvl-tag, .lvl-side, .lvl-card, .lvl-duo-o .btn, .lvl-duo-p, .choose button')).forEach((x) => cut.add(x)); }
      const r = await page.evaluate(step, []).catch(() => null);
      if (!r) continue;
      text.push(...r.seen);
      if (r.at === c.until) { end = true; break; }
    }
    const all = text.join('\n');
    check(`${key}：最後まで進む（${c.until}）`, end, `${Math.round((Date.now() - t0) / 1000)}秒`);
    for (const w of c.want) check(`${key}：「${w}」が出る`, all.includes(w));
    check(`${key}：台詞の埋め残しが無い`, !/lvl\.|\{[a-zA-Z]+\}/.test(all), all.match(/.{0,20}(lvl\.|\{[a-zA-Z]+\}).{0,20}/)?.[0] ?? '');
    check(`${key}：場面の印が残る`, await page.evaluate((f) => !!window.__fc.G.state.flags[f], c.flag));
    if (out) fs.writeFileSync(`${out}/${key}.txt`, [...new Set(text)].join('\n'));
  }
  check(`${key}：画面の外にはみ出さない`, cut.size === 0, [...cut].slice(0, 3).join(' / '));
  check(`${key}：画面のエラーが無い`, errors.length === 0, errors.slice(0, 2).join(' / '));
  await ctx.close();
}

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (let i = 0; i < only.length; i += 2) await Promise.all(only.slice(i, i + 2).map((k) => play(browser, k).catch((e) => check(`${k}：台本が止まらない`, false, e.message.slice(0, 200)))));
  await browser.close();
  console.log(`${passed}/${total}`);
  process.exit(passed === total ? 0 : 1);
})();
