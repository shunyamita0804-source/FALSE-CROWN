// DAY9〜決勝の入口（docs/late_days.md）：開発者メニューの【DAY9】【DAY10】【DAY11】から入り、説明 → 競技 → 結果まで進むか。
// day9・day10・final＝競技の入口から結果まで（決勝は結末まで）。
// night9・night10＝前の日の夜から本編の流れのまま（消灯 → 朝 → 合流 → 競技）、DAY10 の結果まで・結末まで。夜から始めるので主人公は途中で脱落しない。
// 主人公の手は __fcAuto（CPU と同じ考え方）で出し、待つだけの時間は早める。Playwright の iPhone 横画面相当（実機ではない）。
//   npm run build の後  IPHONE=1 sh scripts/with-preview.sh node scripts/check-late-days.cjs [写真の保存先] [day9,day10,final,night9,night10]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext } = require('./iphone.cjs');
const out = process.argv[2];
const only = (process.argv[3] || 'day9,day10,final,night9,night10').split(',');
const CASES = {
  day9: { btn: /^クラウン・ホールデム/, day: 9, id: 'pk', n: 4 },
  day10: { btn: /^クラウン・フォート/, day: 10, id: 'fort', n: 3 },
  final: { btn: '決勝（全体）', day: 11, id: 'fin', n: 2, ending: true },
  night9: { btn: 'DAY9 の夜（生活棟）', day: 10, id: 'fort', n: 3, from: ['9:night', '9:curfew', '10:morning', '10:gather'] },
  night10: { btn: 'DAY10 の夜（生活棟）', day: 11, id: 'fin', n: 2, ending: true, from: ['10:night', '10:curfew', '11:morning'] },
};
let total = 0, passed = 0;
const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };

/** 1 回ごとに 1 手だけ先へ進める（プレイヤーが押すボタンか、待ち時間の短縮） */
const step = () => {
  const s = window.__fc.G.state, sl = window.__fcSlot;
  if (!s) return;
  const gp = [...document.querySelectorAll('.gather-panel button')].find((b) => /^(会場へ移動|準備できた)$/.test(b.textContent.trim()) && b.offsetParent);
  if (gp && !document.querySelector('.dialog, .confirm')) { gp.click(); return; }
  // DAY10 の卓：NPC が操作盤に着くまで進め、主人公を手前の操作盤に立たせる（指で歩く所は check-fort.cjs で見る）
  if (s.phase === 'rules' && s.match?.id === 'fort' && window.__fc.G.hall && !s.flags[`fortStood:${s.day}`]) { for (let k = 0; k < 200; k++) window.__fc.G.tick(100); const hh = s.actors.hero; hh.pos = { ...hh.pos, x: 13, y: 14, dir: 'up' }; hh.path = []; hh.route = []; hh.step = undefined; const b = document.querySelector('.touch-act button'); if (b && /位置につく/.test(b.textContent)) { for (const t of ['pointerdown', 'pointerup', 'click']) b.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 1 })); } return; }
  const live = sl && sl === s.match && ['main', 'prison', 'watch'].includes(s.phase) && sl.state?.phase !== 'done';
  // ポーカーの始まり：ホールの卓まで歩いて座り、練習は飛ばす（中身は check-pk-start.cjs で見る）
  if (s.flags[`pkTold:${s.day}`] && !s.flags[`pkSat:${s.day}`] && window.__fc.G.hall) {
    const now = [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === '替えずに席につく' && b.offsetParent);
    if (now) { now.click(); return; }
    const act = document.querySelector('.confirm, .dialog') ? null : window.__fc.G.hall.hooks.fieldAct?.();
    if (act) { act.run(); return; }
    const a = s.actors.hero;
    if (!a.step && !a.path.length && !a.route.length && !document.querySelector('.vt')) window.__fc.sim.setRouteTo(s, a, 'main_arena', { x: 18, y: 15 });
  }
  const skip = [...document.querySelectorAll('.pk-practice .pks-rule')].find((b) => b.offsetParent);
  if (skip) { skip.click(); return; }
  const pks = document.querySelector('.pks'), fast = pks?.querySelector('[data-k="skip"]');
  if (fast?.offsetParent) fast.click(); else if (pks?.dataset.busy) pks.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  const ff = document.querySelector('.fort-foot.on button'); if (ff) { ff.click(); return; }
  if (live) { window.__fcAuto?.(); if (sl.stageLeft > 300) sl.stageLeft = 300; }
  const layers = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => l.querySelector('button:not([disabled])'));
  const top = layers[layers.length - 1];
  if (top) {
    const bs = [...top.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent);
    const pick = bs.find((b) => /^(次へ|閉じる|OK|決定|飛ばす|ルールを確認した|本番へ|すぐ進む|始める|はじめる|スタート|確定する|見届ける|進む|続ける|移動する|会場へ向かう|結果へ進む)$/.test(b.textContent.trim())) || bs.find((b) => /次へ|閉じる|やめる|立ち去る|用はない|会話を終える/.test(b.textContent));
    if (pick) { pick.click(); return; }
    if (!live) { const any = bs[bs.length - 1]; if (any) { any.click(); return; } top.click(); }
    return;
  }
  const dlg = document.querySelector('.dlg-screen, .dlg-box');
  if (dlg) { dlg.click(); return; }
  if (s.phase === 'curfew') { window.__fc.G.skipFree(); return; }
  if (s.phaseLeft > 0.05) s.phaseLeft = 0.01;
};

async function play(browser, key) {
  const c = CASES[key];
  const page = await (await newPhoneContext(browser)).newPage();
  const errors = [], trail = [], slides = new Set(), ranks = {}, ids = {};
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  let n = 0; const shots = new Set();
  const shot = async (name) => { if (!out || shots.has(name)) return; shots.add(name); await page.waitForTimeout(400); await page.screenshot({ path: `${out}/${key}_${String(++n).padStart(2, '0')}_${name}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー', { exact: true }).tap();
  const t0 = Date.now();
  await page.getByRole('button', { name: c.btn }).tap();
  let end = '', startMs = 0;
  while (Date.now() - t0 < 400_000) {
    await page.waitForTimeout(90);
    const st = await page.evaluate(() => {
      const s = window.__fc.G.state, txt = document.body.innerText;
      const e = /エンディング　(\S+)/.exec(txt);
      if (e) return { end: e[1] };
      // 結末の場面（ui/ending.ts）が始まったら着いたとみなす。題字までは check-ending.cjs が見る
      if (document.querySelector('.end-pic .end-img')) return { end: s?.ending ?? '結末の場面' };
      if (!s) return null;
      const vt = document.querySelector('.vt-wrap:not(.mi-wrap)');
      return { day: s.day, phase: s.phase, id: s.match?.id, kind: s.match?.kind, rank: s.today.mainRanking?.length ?? 0, slide: vt ? vt.innerText.replace(/\s+/g, ' ').slice(0, 60) : '' };
    });
    if (!st) continue;
    if (!startMs) startMs = Date.now() - t0;
    if (st.end) { end = st.end; await shot('ending'); break; }
    const k = `${st.day}:${st.phase}`;
    if (trail[trail.length - 1] !== k) trail.push(k);
    if (st.slide) { slides.add(`${st.day}|${st.slide}`); await shot(`${st.day}_slide`); }
    if (st.phase === 'main' && st.kind === 'main') await shot(`${st.day}_main`);
    if (st.kind === 'main' && st.id) ids[st.day] = st.id;
    if (st.rank) ranks[st.day] = st.rank;
    if (st.phase === 'reward' && st.day === c.day) { await shot(`${st.day}_reward`); if (!c.ending) break; }
    await page.evaluate(step);
  }
  await page.context().close();
  return { trail, slides, ranks, ids, end, errors, startMs, ms: Date.now() - t0 };
}

(async () => {
  if (out) fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  await Promise.all(only.map(async (key) => {
    const c = CASES[key];
    const r = await play(browser, key), d = c.day;
    if (c.from) check(`${key}：前の夜から DAY${d} まで本編の流れで進む`, c.from.every((p) => r.trail.includes(p)), r.trail.join(' '));
    check(`${key}：DAY${d} の説明 → 競技（${c.id}）→ 結果`, ['rules', 'main', 'reward'].every((p) => r.trail.includes(`${d}:${p}`)) && r.ids[d] === c.id && r.ranks[d] === c.n, `${r.ids[d]}・順位 ${r.ranks[d]} 人`);
    check(`${key}：DAY${d} の説明のスライドが出る`, [...r.slides].some((x) => x.startsWith(`${d}|`)));
    if (c.ending) check(`${key}：結末に着く`, !!r.end, r.end);
    check(`${key}：画面のエラーが無い`, !r.errors.length, r.errors.slice(0, 3).join(' | '));
    console.log(`     ${key}：入口を押してから始まるまで ${(r.startMs / 1000).toFixed(1)} 秒、全部で ${(r.ms / 1000).toFixed(0)} 秒。`);
  }));
  console.log(`${passed}/${total}`);
  await browser.close();
  if (passed !== total) process.exitCode = 1;
})();
