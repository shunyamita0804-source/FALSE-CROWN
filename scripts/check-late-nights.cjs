// 終盤（DAY9〜11）の館の生活（docs/late_nights.md）：1対1の場面・決勝前夜・少人数の番組と告白部屋が、時刻どおりに始まって最後まで進むか。
// 開発者メニューの午後・夜の入口から入り、リビング／共同牢にいて館の時間だけ早める。途中で開き直しても同じ場面から始まるか（reload）も見る。
// Playwright の iPhone 横画面相当（実機ではない）。IPHONE=1 でノッチのある 932×430。
//   npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-nights.cjs [写真の保存先] [duel,wait,table,note,evel,evep]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const out = process.argv[2];
const CAST = process.env.CAST || 'npc_02_kanzaki,npc_06_kiryu,npc_10_kujo,npc_17_allen,npc_24_watt,npc_25_rex,npc_03_kurose,npc_11_kisaragi,npc_15_helena,npc_19_celine,npc_26_monica';
// want：出るはずの文の一部、until：ここまで進んだら終わり、ban：その棟の人数では出てはいけない文
const CASES = {
  duel: { btn: 'DAY9 の午後（奈落棟）', until: '9:gatherPrison', want: ['共同牢に残っているのは', '一人です。負けると', '何と言う？'], ban: ['競技で組む'], flag: 'late:duel:9' },
  wait: { btn: 'DAY10 の午後（生活棟）', until: '10:watch', want: ['生活棟に残ったのは、あなた一人', '決勝の席は、もう一つ空いている', '誰に上がってきてほしい', '長い食卓の端まで', '誰の席を見る？'], flag: 'late:wait:10' },
  table: { btn: 'DAY9 の夜（生活棟）', until: '10:gather', want: ['二人分だけだった', '残り三人！', '三位'], ban: ['下の半分'], flag: 'late:table:9' },
  note: { btn: 'DAY9 の夜（奈落棟）', until: '10:gather', want: ['夕食の盆を差し入れた', 'の字だ。', 'カメラ', '見回りの看守が', '残り三人！', '朝食の盆を', '一人分だ', '誰の房を見る？'], ban: ['下の半分'], flag: 'late:note:9' },
  evel: { btn: 'DAY10 の夜（生活棟）', until: '11:gather', want: ['同じ生活棟でお過ごし', 'が上がってきた', '明日 12:00', '明日の決勝の相手は', '向かい合う二つの台', '決勝の朝です', '最後の人気ランキング', 'こちらへ歩いてきた'], ban: ['下の半分', '協力の打診', '明日の競技で組む', '下の方かー'], flag: 'late:seats:10', reload: '決勝前夜の夕食' },
  evep: { btn: 'DAY10 の夜（奈落棟）', until: '11:gather', want: ['看守が鉄格子を開けて', 'が顔を上げた', '明日 12:00', '向かい合う二つの台', 'こちらへ歩いてきた'], ban: ['下の半分', '協力の打診', '明日の競技で組む'], flag: 'late:eve:10' },
};
const only = (process.argv[3] || Object.keys(CASES).join(',')).split(',');
let total = 0, passed = 0;
const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };

/** 出ている文を集め、1 回に 1 つだけ先へ進める */
const step = (keep = []) => {
  const G = window.__fc.G, s = G.state;
  if (!s) return null;
  const seen = [];
  document.querySelectorAll('.toast, .dlg-screen, .dlg-box, .layer:not(.layer-passive)').forEach((e) => { if (e.getClientRects().length) seen.push(e.innerText.replace(/\s+/g, ' ')); });
  const r = { at: `${s.day}:${s.phase}`, seen };
  if (keep.some((w) => seen.some((x) => x.includes(w)))) return r; // まだ写真を撮っていない見せ場は、押さずに待つ
  const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => l.getClientRects().length && !l.matches('.lvl-recall, .lvl-morning'));
  const top = layers[layers.length - 1];
  // 二人の勝負（DAY9 の夜。確認は check-late-volume.cjs）は、適当に選んで先へ進む
  const duo = top?.matches('.lvl-duo') ? top : top?.querySelector('.lvl-duo');
  if (duo) {
    const cards = [...duo.querySelectorAll('.lvl-card')], o = [...duo.querySelectorAll('.lvl-duo-o .btn')];
    if (duo.classList.contains('pick')) cards[Math.floor(Math.random() * 3)].click(); else if (o.length) o[Math.floor(Math.random() * o.length)].click();
    return r;
  }
  if (top) {
    const bs = [...top.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent);
    const x = top.querySelector('.talk-x');
    const pick = x || (/どんな話をしますか/.test(top.innerText) ? bs[bs.length - 1] : null) || bs.find((b) => /^(次へ|閉じる|OK|決定|飛ばす|すぐ進む|始める|準備できた|会場へ移動|結果へ進む)$/.test(b.textContent.trim()) && !/飛ばす/.test(b.textContent)) || bs.find((b) => !/スキップ|飛ばす/.test(b.textContent)) || null;
    if (pick) pick.click(); else top.click();
    return r;
  }
  const dlg = document.querySelector('.dlg-screen, .dlg-box');
  if (dlg) { dlg.click(); return r; }
  if (['morning', 'house', 'watch', 'night', 'curfew'].includes(s.phase)) {
    const h = s.actors.hero, room = h.house === 'prison' ? 'prison_cells' : 'dining';
    if (h.pos.room !== room && s.phase !== 'curfew' && !h.path.length && !h.route.length) window.__fc.sim.setRouteTo(s, h, room);
    const p0 = s.phase;
    for (let i = 0; i < 30 && G.state === s && s.phase === p0; i++) { G.tick(100); if (document.querySelector('.dlg-screen, .dlg-box, .layer:not(.layer-passive)')) break; }
    if (s.phase === 'curfew') G.skipFree();
  }
  return r;
};

async function play(browser, key) {
  const c = CASES[key];
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  const errors = [], text = [], shots = new Set(), cut = new Set();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((v) => { localStorage.setItem('fc_dev_cast', v); localStorage.setItem('fc.devDayLimitOff', '1'); }, CAST);
  await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー', { exact: true }).tap();
  await page.getByRole('button', { name: c.btn, exact: true }).tap();
  const t0 = Date.now();
  let end = false, reloaded = !c.reload;
  while (Date.now() - t0 < 280_000) {
    await page.waitForTimeout(50);
    if (out) {
      // 見せ場は、進める前に 1 枚ずつ残す
      const now = await page.evaluate(() => [...document.querySelectorAll('.toast, .dlg-screen, .dlg-box, .layer:not(.layer-passive)')].filter((e) => e.getClientRects().length).map((e) => e.innerText.replace(/\s+/g, ' ')).join(' '));
      for (const w of c.want) if (now.includes(w) && (w !== '明日 12:00' || await page.locator('.lse.duo').count()) && !shots.has(w)) { shots.add(w); await page.waitForTimeout(w === '明日 12:00' ? 1500 : 400); await page.screenshot({ path: `${out}/${key}_${shots.size}.png` }); (await offscreen(page, '.lse-seat, .lse-one b, .choose button')).forEach((x) => cut.add(x)); }
    }
    const r = await page.evaluate(step, out ? c.want.filter((w) => !shots.has(w) && w !== '明日 12:00') : []).catch(() => null);
    if (!r) continue;
    text.push(...r.seen);
    // 場面の途中でアプリが落ちた：開き直して「続きから」で、同じ夜から始まり、同じ場面をやり直せる
    if (!reloaded && r.seen.some((x) => x.includes(c.reload))) {
      reloaded = true;
      await page.reload();
      for (let i = 0; i < 40; i++) { const b = page.getByRole('button', { name: 'つづきから', exact: true }); if (await b.count()) { await b.tap({ timeout: 2000 }).catch(() => {}); break; } if (i % 3 === 2) await page.touchscreen.tap(400, 200).catch(() => {}); await page.waitForTimeout(300); }
      await page.waitForFunction(() => !!window.__fc?.G?.state, null, { timeout: 20_000 });
      const st = await page.evaluate(() => { const s = window.__fc.G.state; return { at: `${s.day}:${s.phase}`, done: !!s.flags['late:seats:10'], houses: Object.values(s.actors).filter((a) => a.alive).map((a) => a.house).join() }; });
      check(`${key}：途中で落ちても、同じ夜から場面をやり直せる`, st.at === '10:night' && !st.done && st.houses === 'living,living', JSON.stringify(st));
      text.length = 0;
      text.push('同じ生活棟でお過ごし が上がってきた');
      continue;
    }
    if (r.at === c.until) { end = true; break; }
  }
  const all = text.join('\n');
  check(`${key}：最後まで進む（${c.until}）`, end, `${Math.round((Date.now() - t0) / 1000)}秒`);
  for (const w of c.want) check(`${key}：「${w}」が出る`, all.includes(w));
  for (const w of c.ban ?? []) check(`${key}：「${w}」は出ない`, !all.includes(w), all.split('\n').find((x) => x.includes(w))?.slice(0, 120) ?? '');
  check(`${key}：場面の印が残る`, await page.evaluate((f) => !!window.__fc.G.state.flags[f], c.flag));
  check(`${key}：画面の外にはみ出さない`, cut.size === 0, [...cut].slice(0, 3).join(' / '));
  check(`${key}：画面のエラーが無い`, errors.length === 0, errors.slice(0, 2).join(' / '));
  await ctx.close();
}

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  for (let i = 0; i < only.length; i += 2) await Promise.all(only.slice(i, i + 2).map((k) => play(browser, k)));
  await browser.close();
  console.log(`${passed}/${total}`);
  process.exit(passed === total ? 0 : 1);
})();
