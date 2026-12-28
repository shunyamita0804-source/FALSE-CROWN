// クラウン・フォート（DAY10、docs/fort.md）：開発者メニューの【DAY10】から入り、指の操作だけで配置 → 開示 → 相談 → 移し替え → 第1戦の結果 → 第2戦（記録を見返す・配置）→ 最終結果まで進むか。
// Playwright の iPhone 横画面相当（実機ではない）。IPHONE=1 でノッチあり（932×430）、無しで 844×390。
//   npm run build の後  [IPHONE=1] sh scripts/with-preview.sh node scripts/check-fort.cjs <写真の保存先> [place|all]
const { chromium } = require('playwright');
const fs = require('node:fs');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
const { duoStep } = require('./duo-step.cjs');
const out = process.argv[2], until = process.argv[3] || 'all';
if (out) fs.mkdirSync(out, { recursive: true });
let total = 0, passed = 0, n = 0;
const check = (name, ok, d = '') => { total++; if (ok) passed++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${d}`); };

/** 競技が始まるまで（紹介・説明）を進める */
const pre = () => {
  const top = [...document.querySelectorAll('.layer:not(.layer-passive)')].filter((l) => l.querySelector('button:not([disabled])')).pop();
  if (!top) { const d = document.querySelector('.dlg-screen, .dlg-box'); if (d) d.click(); return; }
  const bs = [...top.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent);
  const b = bs.find((x) => /^(次へ|閉じる|OK|ルールを確認した|本番へ|始める|はじめる|スタート|進む|続ける|会場へ向かう|テーブルに立つ)$/.test(x.textContent.trim())) || bs[bs.length - 1];
  if (b) b.click();
};

(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader'] });
  const page = await (await newPhoneContext(browser)).newPage();
  // CAST=人の id をカンマ区切り で、顔ぶれを決める
  // 既定は今の顔ぶれ（開発メニューの既定には、もう出ないヴィクターとアルバートがいる）
  await page.addInitScript((c) => localStorage.setItem('fc_dev_cast', c), process.env.CAST || 'npc_02_kanzaki,npc_06_kiryu,npc_10_kujo,npc_17_allen,npc_24_watt,npc_25_rex,npc_03_kurose,npc_11_kisaragi,npc_15_helena,npc_19_celine,npc_26_monica');
  // 見せ場の台詞（▼）は押すまで残るので、確認の間は自動で進める
  await page.addInitScript(() => { window.__fcReadAuto = true; });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  const shot = async (name) => { if (out) await page.screenshot({ path: `${out}/${String(++n).padStart(2, '0')}_${name}.jpg`, type: 'jpeg', quality: 85 }); };
  const st = () => page.evaluate(() => { const s = window.__fcSlot?.state; return s ? { phase: s.phase, bout: s.bout ?? 0, opened: s.results?.length ?? 0, sent: s.sent?.filter((x) => x.by === 'hero').length ?? 0, moves: s.moves?.filter((m) => m.by === 'hero').length ?? 0 } : null; });
  const on = (sel) => page.evaluate((q) => { const e = document.querySelector(q); return !!e && !!e.offsetParent; }, sel);
  const wait = async (fn, ms, every = 120) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await page.waitForTimeout(every); } return false; };
  /** 指で押す（画面の動きで部品が作り直されても、その時の位置を押す） */
  const boxOf = (sel) => page.evaluate((q) => { const e = document.querySelector(q); if (!e) return null; const r = e.getBoundingClientRect(); return r.width ? { x: r.left, y: r.top, width: r.width, height: r.height } : null; }, sel);
  const tap = async (sel) => { let b = null; await wait(async () => !!(b = await boxOf(sel)), 5000); if (!b) { console.log('     見つからない：' + sel); await shot('見つからない'); return false; } await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(160); return true; };
  const slide = async (to, full) => { const b = await boxOf('.fort-track'); await page.touchscreen.tap(b.x + (b.width * to) / full, b.y + b.height / 2); await page.waitForTimeout(140); };
  const inside = async (name) => { const bad = await offscreen(page, '.fort button, .fort-record.fort-final .fort-rec span, .fort-rec em small, .fort-num, .fort-target, .fort-riv span, .match-head .btn, .match-title, .match-timer, .fort-plate, .fort-cnt, .fort-cnt q, .fort-rank.on, .fort-bar.on'); check(`${name}：画面の内側に収まる`, !bad.length, bad.slice(0, 4).join(' / ')); };

  await page.goto('http://localhost:4173/FALSE-CROWN/');
  await page.getByText('開発者メニュー', { exact: true }).tap();
  await page.getByRole('button', { name: /^クラウン・フォート/ }).tap();
  const shots = new Set();
  const lead = async () => {
    const w = await page.evaluate(() => { const v = document.querySelector('.vt-wrap'); const s = window.__fc?.G?.state; return { slide: v ? (document.querySelector('.vt-wrap h2, .vt-wrap .vt-title')?.textContent || v.innerText.slice(0, 20)) : '', act: !!s && !s.flags[`fortStood:${s.day}`] && !document.querySelector('.layer:not(.layer-passive) button:not([disabled])') && s.phase === 'rules' && !!window.__fc.G.hall }; });
    if (w.slide && !shots.has(w.slide)) { shots.add(w.slide); await page.waitForTimeout(700); await shot(`説明_${w.slide.replace(/[^\p{L}\p{N}]/gu, '')}`); }
    return w;
  };
  let table = false;
  const opened = await wait(async () => {
    if (await on('.fort')) return true;
    const w = await lead();
    if (w.act) {
      // 説明の後：NPC が操作盤まで歩く。主人公も自分の操作盤へ（確認用に手前のマスへ置く）→「位置につく」
      if (!table) { table = true; await page.waitForTimeout(1200); await shot('会場_卓'); await page.waitForTimeout(7000); await shot('会場_操作盤へ'); }
      await page.evaluate(() => { const a = window.__fc.G.state.actors.hero; a.path = []; a.step = undefined; a.pos.x = 13; a.pos.y = 14; a.pos.dir = 'up'; });
      await page.waitForTimeout(500); await shot('会場_立つ');
      const b = await page.evaluate(() => { const e = [...document.querySelectorAll('.touch-act button')].find((x) => /位置につく/.test(x.textContent)); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      if (b) { await page.mouse.move(b.x, b.y); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); await page.waitForTimeout(900); await shot('会場_寄る'); }
      return false;
    }
    await page.evaluate(pre); return false;
  }, 150_000);
  check('説明の後、3人が操作盤に立って競技の画面が開く', opened && table);
  await page.waitForTimeout(1500); await shot('配置_始め'); await inside('配置');
  const plan = [2, 5, 3, 6, 2, 6];
  for (let k = 0; k < 6; k++) {
    const before = (await st()).sent;
    if (k < 5) { check(`第${k + 1}の砦を選べる`, await tap(`.fort-lab[data-fort="${k}"]`)); await slide(plan[k], 24); }
    { const g = await page.evaluate(() => [...document.querySelectorAll('.fort-glow i')].map((e) => e.dataset.glow).join()); const lab = await page.evaluate(() => [...document.querySelectorAll('.fort-lab.on')].map((e) => e.dataset.fort).join()); check(`第${k + 1}の砦だけが光る`, g === String(k) && lab === String(k), `${g}/${lab}`); await page.waitForTimeout(250); await shot(`配置_光${k + 1}`); }
    if (k === 4) { const low = await page.evaluate(async () => { let min = 1; for (const t0 = performance.now(); performance.now() - t0 < 5000;) { await new Promise(requestAnimationFrame); const e = document.querySelector('.fort-glow i'), d = document.querySelector('.fort-glow .dim'); if (!e || !d) return 0; min = Math.min(min, +getComputedStyle(e).opacity, +getComputedStyle(d).opacity); } return min; }); check('ほかの人が送っても、光がちらつかない', low > 0.55, low.toFixed(2)); }
    if (k === 1) { await shot('配置_仮置き'); check('仮に置いただけでは送られない', (await st()).sent === before); }
    await tap('.fort-go.gold');
    if (k === 1) { await shot('配置_確定しますか'); await tap('.fort-go.navy'); check('「直す」で戻れる', (await st()).sent === before && await on('.fort-pick')); await tap('.fort-go.gold'); }
    await tap('.fort-go.gold');
    check(`第${k + 1}の砦へ送った`, (await st()).sent === before + 1);
    if (k === 1) { await page.waitForTimeout(500); check('送った砦は顔とチェックの札、ほかの人は顔だけ（人数なし）', await page.evaluate(() => { const l = document.querySelector('.fort-lab[data-fort="1"]'); return !!l.querySelector('em.s-you.ok .face') && !l.querySelector('em.tent') && [...document.querySelectorAll('.fort-tags em.car')].every((e) => e.querySelector('.face') && !e.textContent.trim()); })); await shot('配置_確定した後'); }
    if (k === 2) { await page.waitForTimeout(900); await shot('配置_馬車'); }
  }
  await shot('配置_終わり');
  await wait(async () => await page.evaluate(() => document.querySelectorAll('.p-place .fort-tags em.car').length >= 9), 60_000, 60); await shot('配置_3人の顔');
  check('顔の札が操作盤に隠れない', await page.evaluate(() => { const top = document.querySelector('.fort-panel').getBoundingClientRect().top; return [...document.querySelectorAll('.p-place .fort-tags em')].every((e) => e.getBoundingClientRect().bottom <= top + 1); }));
  const got = await page.evaluate(() => window.__fcSlot.state.place?.hero ?? window.__fcSlot.state.men?.hero);
  check('選んだ人数どおり', JSON.stringify(got) === JSON.stringify(plan), JSON.stringify(got));
  if (until !== 'place') {
    let moved = false;
    const bout = async (b) => { for (let k = 0; k < 6; k++) {
      check(`第${k + 1}の砦が開き始める`, await wait(async () => (await st()).opened > k && !!(await page.$('.fort-banner.on')), 60_000));
      const t0 = Date.now(); let seen = new Set();
      await wait(async () => {
        const w = await page.evaluate(() => { const q = (s) => document.querySelector(s); const b = q('.fort-banner'); return { foot: !!q('.fort-foot.on button'), ban: b?.classList.contains('on') ? b.innerText.replace(/\s+/g, ' ') : '', now: q('.fort-cnt.now')?.dataset.who ?? '', plates: !!q('.fort-plates.on'), lied: document.querySelectorAll('.fort-cnt.lied').length }; });
        const key = w.foot ? 'foot' : w.ban || (w.now && `count_${w.now}_${w.lied}`) || (w.plates ? 'plates' : 'cam');
        // 第2戦は、画面を押して早送りする
        if (b) { if (!w.foot) await page.touchscreen.tap(30, 330); if (k === 5 && /決勝/.test(w.ban) && !seen.has('duel')) { seen.add('duel'); await shot('第2戦_最後の砦'); } return w.foot; }
        if (!seen.has(key) && (k < 2 || k === 5 || /lied|勝ち/.test(key) || w.lied)) { seen.add(key); await page.waitForTimeout(260); await shot(`開示${k + 1}_${key.replace(/[^\p{L}\p{N}_＋]/gu, '').slice(0, 24)}`); } else seen.add(key);
        return w.foot;
      }, 60_000);
      console.log(`     第${k + 1}の砦の開示 ${((Date.now() - t0) / 1000).toFixed(1)}秒`);
      await page.waitForTimeout(900); await shot(`${b ? '第2戦_' : ''}開示${k + 1}_終わり`); await inside(`開示${k + 1}`);
      await tap('.fort-foot button');
      if (k === 5) break;
      // 第5の砦の後は相談が無く、すぐ第6の砦が開く
      if (k === 4) { check('第5の砦の後は相談をしない', await wait(async () => (await st()).opened === 6, 8000)); continue; }
      check('相談へ進む', await wait(async () => (await st()).phase === 'talk' && await on('.fort-panel.on'), 8000));
      if (b && k === 0) { await page.waitForTimeout(700); await shot('第2戦_相談'); await inside('第2戦の相談'); }
      await page.waitForTimeout(700); if (k < 2) { await shot(`相談${k + 1}_始め`); await inside('相談'); }
      let asked = b ? 9 : 0; const t1 = Date.now();
      while (Date.now() - t1 < 60_000 && (await st()).phase === 'talk') {
        const ui = await page.evaluate(() => { const q = (s) => document.querySelector(`.fort-panel ${s}`); return { verbs: !!q('.fort-verbs'), asker: !!q('.fort-asker'), wait: !!q('.fort-wait'), text: q('.fort-asker b')?.textContent ?? '' }; });
        if (ui.asker && !ui.verbs) { await shot(`相談${k + 1}_頼まれる`); await inside('聞かれる・頼まれる'); await tap('.fort-go.gold'); await page.waitForTimeout(500); continue; }
        if (!ui.verbs) { await page.waitForTimeout(300); continue; }
        if (asked === 0) { asked = 1; await tap('.fort-verb:nth-child(1)'); if (k === 0) await shot('聞く_相手'); await tap('.fort-people button:not(:disabled)'); if (k === 0) { await shot('聞く_砦'); await inside('聞く'); } await tap(`.fort-lab[data-fort="${k + 1}"]`); if (k === 0) await shot('聞く_確認'); await tap('.fort-go.gold'); await page.waitForTimeout(2400); if (k < 2) await shot(`聞く_返事${k + 1}`); continue; }
        if (asked === 1 && k === 0) { asked = 2; await tap('.fort-verb:nth-child(2)'); await tap('.fort-people button:not(:disabled)'); await tap('.fort-lab[data-fort="1"]'); await slide(11, 24); await shot('伝える_嘘'); await inside('伝える'); await tap('.fort-go.gold'); await page.waitForTimeout(600); continue; }
        if (asked <= 2 && k === 0) { asked = 3; await tap('.fort-verb:nth-child(3)'); await tap('.fort-people button:not(:disabled)'); await shot('頼む_中身'); await inside('頼む'); await tap('.fort-people.wide button'); await tap('.fort-lab[data-fort="1"]'); await tap('.fort-go.gold'); await page.waitForTimeout(2400); await shot('頼む_返事'); continue; }
        if (!b && k === 1 && !moved) { moved = true; await tap('.fort-verb.move'); await shot('移す_元'); await tap('.fort-lab[data-fort="3"]'); await shot('移す_先'); await tap('.fort-lab[data-fort="5"]'); await shot('移す_人数'); await inside('移し替え'); await tap('.fort-go.gold'); await shot('移す_確定しますか'); await tap('.fort-go.gold'); await page.waitForTimeout(1500); await shot('移す_馬車'); check('移し替えが1回済む', (await st()).moves === 1); continue; }
        await tap('.fort-go.gold'); await page.waitForTimeout(160); await tap('.fort-go.red'); await page.waitForTimeout(500);
      }
      check('相談が終わる', (await st()).phase !== 'talk');
    } };
    await bout(0);
    // 第1戦の結果 → 第2戦
    check('第1戦の結果が出る', await wait(() => on('.fort-record .fort-recgo button'), 8000)); await page.waitForTimeout(300); await shot('第1戦の結果'); await inside('第1戦の結果');
    check('第1戦の後は、まだ終わらない', !(await on('.fort-doneslot.on button')));
    await tap('.fort-recgo button');
    // 幕間の会議室：2人ずつ3回
    check('幕間の会議室へ入る', await wait(() => page.evaluate(() => !!document.querySelector('.duo')), 8000));
    { const bad = [], seen = new Set(), t0 = Date.now(); while (Date.now() - t0 < 150_000 && await duoStep(page, shot, seen, bad)); check('会議室が3回で終わる', (await st()).phase === 'place', `${((Date.now() - t0) / 1000).toFixed(0)}秒`); check('会議室：はみ出し・小さい字が無い', !bad.length, bad.join(' | ')); }
    check('第2戦の配置になる', await wait(async () => { const s = await st(); return s.bout === 1 && s.phase === 'place' && s.sent === 0; }, 8000)); await page.waitForTimeout(700); await shot('第2戦_始め');
    await page.waitForTimeout(2600); await shot('第2戦_配置'); await inside('第2戦の配置');
    check('点が持ち越されている', await page.evaluate(() => { const s = window.__fcSlot.state; return [...document.querySelectorAll('.fort-riv .rest')].reduce((n, e) => n + parseInt(e.textContent, 10), 0) === Object.values(s.score).reduce((a, x) => a + x, 0); }));
    await tap('.fort-recbtn'); await page.waitForTimeout(300); await shot('第2戦_第1戦の記録'); await inside('第1戦の記録'); await tap('.fort-recgo button'); check('記録を閉じる', !(await on('.fort-record')));
    for (let k = 0; k < 6; k++) { if (k < 5) { await tap(`.fort-lab[data-fort="${k}"]`); await slide([1, 6, 2, 7, 1][k], 24); } await tap('.fort-go.gold'); await tap('.fort-go.gold'); if (k === 2) { await page.waitForTimeout(600); await shot('第2戦_配置の途中'); } }
    check('第2戦も24人を送りきる', (await st()).sent === 6);
    await bout(1);
    check('最終結果が出る', await wait(() => on('.fort-doneslot.on button'), 20_000)); await page.waitForTimeout(500); await shot('最終結果'); await inside('最終結果');
    if (await on('.fort-secbtn')) { await tap('.fort-secbtn'); await page.waitForTimeout(300); await shot('会議室の答え合わせ'); await inside('答え合わせ'); await tap('.fort-secret .fort-go'); }
    await tap('.fort-doneslot button'); check('競技が閉じる', await wait(async () => !(await on('.fort')), 8000)); await page.waitForTimeout(800); await shot('結果の後');
  }
  check('エラーなし', !errors.length, errors.slice(0, 3).join(' | '));
  console.log(`${passed}/${total}`);
  await browser.close(); process.exit(passed === total ? 0 : 1);
})();
