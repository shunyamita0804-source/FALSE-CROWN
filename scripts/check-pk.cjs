// クラウン・ホールデム（pk、DAY9）を、開発者メニューから最終順位まで、画面のボタンを指で押して通す。Playwright の iPhone 横画面相当。実機ではない。
// npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-pk.cjs <写真の保存先> [real]
// real：早送りをせず、かかった時間を出す（1 手に PK_THINK 秒、ふだん 4 秒）。
// PK_SHOTS=450 で演出の途中も 0.45 秒ごとに撮る（最初の PK_HANDS 回だけ。PK_ONLY='show|breach|broke' で場面をしぼる）。PK_STOP=n で n 回で止める。
// CAST=人の id をカンマ区切り で、顔ぶれを決める（先頭の人から残る）。
// PK_CALL=1 で主人公はいつもコールする（約束破り・チップ切れの画面を出しやすくする）。
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const { duoStep } = require('./duo-step.cjs');
const fs = require('fs');
const dir = process.argv[2] || '/tmp/pk-shots', real = process.argv[3] === 'real', think = Number(process.env.PK_THINK || 4) * 1000;
const film = Number(process.env.PK_SHOTS || 0), stop = Number(process.env.PK_STOP || 16), auditOnly = !film;
fs.mkdirSync(dir, { recursive: true });
const seen = new Set(), issues = new Map(); let no = 0;
/** 文字や枠がはみ出していないか・重なっていないか・小さすぎないか */
const audit = (page) => page.evaluate(() => {
  const root = document.querySelector('.pks'); if (!root) return [];
  const bad = [], vis = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 1 && r.height > 1 && c.visibility !== 'hidden' && c.opacity !== '0'; };
  const probe = document.getElementById('safe-probe'), ps = probe && getComputedStyle(probe), L = parseFloat(ps?.paddingLeft) || 0, R = innerWidth - (parseFloat(ps?.paddingRight) || 0);
  const full = root.querySelector('.pks-full.on'), box = root.querySelector('.pks-boxes.on'), top = box || full || root.querySelector('.pks-w');
  const list = [...top.querySelectorAll('.pks-plate,.pks-tag,.pks-pill,.pks-rule,.pks-now,.pks-list,.pks-pottag,.pks-say .bx,.pks-panel > *,.pks-bar > *,.pks-ask,.pks-open .cat,.row,.pks-go,.pks-boxin,.pks-sub')].filter(vis).map((e) => [e.className.split(' ').slice(0, 2).join('.') + ' ' + e.textContent.slice(0, 10), e.getBoundingClientRect(), e]);
  const okPair = /pks-say|pks-panel|pks-strip|pks-tut|pks-talk|pks-ex|pks-sub/;
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const [a, x, ea] = list[i], [b, y, eb] = list[j]; if (ea.contains(eb) || eb.contains(ea) || okPair.test(ea.className) || okPair.test(eb.className) || ea.closest('.pks-panel') || eb.closest('.pks-panel') || ea.closest('.pks-say') || eb.closest('.pks-say')) continue; const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), hh = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top); if (w > 2 && hh > 2) bad.push(`重なり ${a} × ${b} ${w.toFixed(0)}x${hh.toFixed(0)}`); }
  for (const [c, r] of list) if (r.left < L - 1 || r.right > R + 1 || r.top < -1 || r.bottom > innerHeight + 1) bad.push(`はみ出し ${c} ${r.left.toFixed(0)}-${r.right.toFixed(0)}`);
  for (const b of top.querySelectorAll('button')) if (vis(b) && !b.matches('.pks-rule,.pks-list')) { if (b.scrollWidth > b.clientWidth + 2) bad.push(`ボタンの文字 ${b.textContent} ${b.scrollWidth}>${b.clientWidth}`); }
  for (const e of top.querySelectorAll('*')) if (vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { const k = e.getBoundingClientRect().height / (e.offsetHeight || 1), f = parseFloat(getComputedStyle(e).fontSize) * k; if (f < 10.4) bad.push(`文字が小さい ${e.textContent.slice(0, 12)} ${f.toFixed(1)}px`); if (!e.matches('.pks-rule,.pks-list') && e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).display !== 'inline') bad.push(`文字が枠から出る ${e.textContent.slice(0, 16)}`); }
  return bad;
});
(async () => {
  const b = await chromium.launch(), ctx = await newPhoneContext(b), p = await ctx.newPage(), errors = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' && !/404|Failed to load/.test(m.text())) errors.push(m.text()); });
  const shot = async (name) => { await p.screenshot({ path: `${dir}/${String(++no).padStart(3, '0')}_${name}.jpg`, type: 'jpeg', quality: 82 }); };
  const once = async (name) => { if (seen.has(name)) return; seen.add(name); for (const x of await audit(p)) issues.set(x.replace(/[0-9]+x[0-9]+$/, ''), name); await shot(name); };
  const tap = (k) => p.locator(`.pks [data-k="${k}"]`).first().tap({ timeout: 1500 }).then(() => true).catch(() => false);
  const st = () => p.evaluate(() => { const s = window.__fcSlot?.state, r = document.querySelector('.pks'); return s && { phase: s.phase, hand: s.hand, street: s.street, turn: s.turn, busy: !!r?.dataset.busy, on: !!r, out: !!s.out.hero, fold: !!s.folded.hero, say: !!document.querySelector('.pks-say'), full: document.querySelector('.pks-full.on')?.className ?? '', keys: [...document.querySelectorAll('.pks [data-k]:not(:disabled)')].filter((e) => e.offsetParent).map((e) => e.dataset.k) }; });
  // 既定は今の顔ぶれ（開発メニューの既定には、もう出ないヴィクターとアルバートがいる）
  await p.addInitScript((c) => localStorage.setItem('fc_dev_cast', c), process.env.CAST || 'npc_02_kanzaki,npc_06_kiryu,npc_10_kujo,npc_17_allen,npc_24_watt,npc_25_rex,npc_03_kurose,npc_11_kisaragi,npc_15_helena,npc_19_celine,npc_26_monica');
  try {
    await p.goto(process.env.PK_URL || 'http://localhost:4173/FALSE-CROWN/');
    await p.getByText('開発者メニュー', { exact: true }).tap({ timeout: 60000 });
    await p.getByRole('button', { name: /クラウン・ホールデム/ }).first().tap();
    // 説明・受付・練習は check-pk-start.cjs で見る。ここでは説明を送り、卓のそばまで歩いて、交換せずに座る
    for (let i = 0; i < 1200 && (!(await st())?.on || await p.locator('.pk-practice').count()); i++) {
      const bs = p.getByRole('button', { name: /^(次へ|ルールを確認した|本番へ|練習せず本番へ|スタート|始める|競技を始める|OK|座る|替えずに席につく|練習を飛ばす)$/ });
      for (let n = await bs.count() - 1; n >= 0; n--) { const x = bs.nth(n); if (await x.isVisible() && await x.isEnabled()) { await x.tap({ timeout: 1500 }).catch(() => {}); break; } }
      if (i % 4 === 3) await p.evaluate(() => { const { G, sim } = window.__fc, a = G.state?.actors.hero; if (G.hall && a && !a.step && !a.path.length && !a.route.length && !document.querySelector('.pks')) sim.setRouteTo(G.state, a, 'main_arena', { x: 18, y: 15 }); });
      await p.waitForTimeout(200);
    }
    if (!(await st())?.on) { await shot('stuck'); throw Error('競技の画面まで進めませんでした'); }
    const t0 = Date.now(); let turns = 0, folded = 0, lastFilm = 0;
    for (let i = 0; i < 60000; i++) {
      const s = await st();
      if (!s || s.phase === 'done' || s.hand >= stop) break;
      if (s.phase === 'face' || await p.locator('.duo').count()) { const bad = []; await duoStep(p, shot, seen, bad); for (const x of bad) issues.set(x, 'duo'); if (await p.locator('.duo').count()) continue; }
      if (film && (!process.env.PK_ONLY || (s.busy && new RegExp(process.env.PK_ONLY).test(`${s.phase} ${s.full} ${s.keys}`))) && s.hand < Number(process.env.PK_HANDS || 1) && Date.now() - lastFilm > film) { lastFilm = Date.now(); await shot(`h${s.hand}_${s.phase}${s.street}`); }
      if (s.say) await once(`say_${s.phase}`);
      if (s.full && auditOnly) await p.waitForTimeout(500).then(() => once(`full_${s.full.split(' ').at(-1)}`));
      if (s.busy) { if (!real && !film) await p.touchscreen.tap(422, 30).catch(() => {}); await p.waitForTimeout(film ? 60 : 90); continue; }
      const has = (k) => s.keys.includes(k);
      if (has('exGo')) { await once('exchange'); await tap('exGo'); continue; }
      if (has('next')) { await once('end'); if (real) await p.waitForTimeout(2500); await tap('next'); continue; }
      if (has('skip')) { await once(s.out ? 'out' : 'folded'); folded++; if (real) await p.waitForTimeout(1200); await tap('skip'); continue; }
      if (has('yes')) { await once('asked'); if (real) await p.waitForTimeout(5000); await tap('yes'); continue; }
      if (has('offer')) { await once('offer'); if (real) await p.waitForTimeout(6000); await tap('offer'); continue; }
      const who = s.keys.find((k) => k.startsWith('to_'));
      if (who && s.phase === 'talk' && !seen.has(`asked${s.hand}`)) { await once('talk'); if (real) await p.waitForTimeout(4000); await tap(who); await p.waitForTimeout(150); await once('offer'); seen.add(`asked${s.hand}`); continue; }
      if (has('start')) { await once('deal'); if (real) await p.waitForTimeout(3000); await tap('start'); continue; }
      if (has('reply_calm')) { await once('reply'); if (real) await p.waitForTimeout(3000); await tap(['reply_calm', 'reply_confident', 'reply_uneasy'][turns % 3]); continue; }
      if (s.turn === 'hero' && has('raise') + has('check') + has('call') + has('allin') + has('fold')) {
        turns++; await once(`mine${s.street}`);
        if (real) await p.waitForTimeout(think);
        if (has('ask') && turns % 5 === 0) { await once('ask'); await tap('ask'); continue; }
        if (process.env.PK_CALL && (has('call') || has('allin'))) { await tap(has('call') ? 'call' : 'allin'); await p.waitForTimeout(80); if ((await st()).keys.includes('allinGo')) { await once('allin'); await tap('allinGo'); } continue; }
        const m = await p.evaluate(() => window.__fcHint());
        if (m?.t !== 'act') { await p.waitForTimeout(60); continue; }
        if (m.a === 'raise' && has('raise')) { await tap('raise'); await p.waitForTimeout(100); await once('raise'); if (real) await p.waitForTimeout(1500); await tap('raiseGo'); }
        else if (m.a === 'raise') { await tap('allin'); await p.waitForTimeout(100); await once('allin'); await tap('allinGo'); }
        else { await tap(m.a); await p.waitForTimeout(80); if ((await st()).keys.includes('allinGo')) { await once('allin'); await tap('allinGo'); } }
        continue;
      }
      if (seen.has('mine0') && !seen.has('box') && s.phase === 'bet') { await p.locator('.pks-list').tap(); await p.waitForTimeout(200); await once('box'); await p.locator('.pks-x').tap(); continue; }
      if (s.hand >= 4 && !seen.has('record') && s.phase === 'bet') { await p.locator('.pks-plate.left').tap(); await p.waitForTimeout(200); await once('record'); await p.locator('.pks-x').tap(); continue; }
      await p.waitForTimeout(80);
    }
    if (stop >= 16) { await p.waitForTimeout(3600); await shot('final'); }
    const r = await p.evaluate(() => { const s = window.__fcSlot.state; return { phase: s.phase, hands: s.results.length, chips: s.chips, promises: s.promises.map((q) => `${q.by}→${q.to} ${q.kind} ${q.status}`), asks: s.asks?.length ?? 0, sum: Object.values(s.chips).reduce((a, x) => a + x, 0), start: 400 + Object.values(s.exchanged).reduce((a, x) => a + x, 0) }; });
    console.log(JSON.stringify(r)); console.log('かかった時間', ((Date.now() - t0) / 60000).toFixed(1), '分', '主人公の番', turns, '早送り', folded);
    console.log(issues.size ? [...issues].map(([k, v]) => `${v}: ${k}`).join('\n') : '見た目の点検 OK');
    if (errors.length) throw Error([...new Set(errors)].join('\n'));
    if (stop >= 16 && (r.phase !== 'done' || r.sum !== r.start)) throw Error('最後まで進まない・チップの合計が合わない');
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
