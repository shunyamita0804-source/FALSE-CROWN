// クラウン・ホールデム（pk、DAY9 の試作）の画面を、開発者メニューから最後まで通す。Playwright の iPhone 横画面相当。実機ではない。
// npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-pk.cjs <写真の保存先> [real]
// watch は real と同じで、降りた後も早送りをしない。real を付けると早回しをせず、NPC の間（ま）もそのままで、かかった時間を出す（主人公の手は決まった秒数だけ考えてから出す）
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
const fs = require('fs');
const dir = process.argv[2] || '/tmp/pk-shots', real = /^(real|watch)$/.test(process.argv[3] || ''), watch = process.argv[3] === 'watch';
fs.mkdirSync(dir, { recursive: true });
// 主人公が 1 手に考える秒数（real・watch の時）。結果を読む時間も同じ
const think = Number(process.env.PK_THINK || 5) * 1000;
const seen = new Set();
async function shot(page, name) { if (seen.has(name)) return; seen.add(name); await page.waitForTimeout(150); await page.screenshot({ path: `${dir}/${String(seen.size).padStart(2, '0')}_${name}.png` }); }
/** 文字や枠がはみ出していないか・小さすぎないか */
const audit = (page) => page.evaluate(() => {
  const root = document.querySelector('.pk'); if (!root) return [];
  const bad = [], rr = root.getBoundingClientRect(), k = rr.width / root.offsetWidth;
  const box = (s) => [...root.querySelectorAll(s)].map((e) => [e.className, e.getBoundingClientRect()]);
  const main = box('.pk-seat,.pk-me,.pk-center > *');
  for (let i = 0; i < main.length; i++) for (let j = i + 1; j < main.length; j++) { const [a, x] = main[i], [b, y] = main[j]; const w = Math.min(x.right, y.right) - Math.max(x.left, y.left), hh = Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top); if (w > 2 && hh > 2) bad.push(`重なり ${a} × ${b} ${w.toFixed(0)}x${hh.toFixed(0)}`); }
  for (const [c, r] of main) if (r.left < rr.left - 1 || r.right > rr.right + 1 || r.top < rr.top - 1 || r.bottom > rr.bottom + 1) bad.push(`はみ出し ${c}`);
  const side = root.querySelector('.pk-side'); if (side && side.scrollHeight > side.clientHeight + 2) bad.push(`右の欄が ${side.scrollHeight - side.clientHeight}px 長い`);
  for (const b of root.querySelectorAll('.btn')) { if (b.scrollWidth > b.clientWidth + 2) bad.push(`ボタンの文字 ${b.textContent}`); const r = b.getBoundingClientRect(); if (r.height < 34) bad.push(`ボタンが低い ${b.textContent} ${r.height.toFixed(0)}px`); }
  for (const e of root.querySelectorAll('*')) if ([...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) { const f = parseFloat(getComputedStyle(e).fontSize) * k; if (f < 10.4) bad.push(`文字が小さい ${e.textContent.slice(0, 12)} ${f.toFixed(1)}px`); }
  return bad;
});
(async () => {
  const b = await chromium.launch(), ctx = await newPhoneContext(b), p = await ctx.newPage(), errors = [], issues = new Map();
  p.on('pageerror', (e) => errors.push(e.message));
  try {
    await p.goto(process.env.PK_URL || 'http://localhost:4173/FALSE-CROWN/');
    await p.getByText('開発者メニュー', { exact: true }).tap();
    await p.getByRole('button', { name: /クラウン・ホールデム/ }).tap();
    for (let i = 0; i < 300 && !(await p.locator('.pk').count()); i++) {
      const bs = p.getByRole('button', { name: /^(次へ|説明を飛ばす|ルールを確認した|本番へ|スタート|始める|競技を始める|OK|閉じる)$/ });
      for (let n = 0; n < await bs.count(); n++) { const x = bs.nth(n); if (await x.isVisible() && await x.isEnabled()) { if (i % 5 === 0) await shot(p, `intro${i}`); await x.tap().catch(() => {}); break; } }
      await p.waitForTimeout(300);
    }
    if (!(await p.locator('.pk').count())) { await shot(p, 'stuck'); throw Error('競技の画面まで進めませんでした'); }
    const t0 = Date.now(); let last = ''; const spent = { talk: 0, bet: 0, show: 0, exchange: 0 }, turns = { n: 0 };
    let tick = Date.now(), folded = 0;
    for (let i = 0; i < 40000; i++) {
      const st = await p.evaluate(() => { const s = window.__fcSlot?.state; return s && { phase: s.phase, hand: s.hand, street: s.street, turn: s.turn, stage: s.stage, out: !!s.out.hero, fold: !!s.folded.hero, partner: s.promises.some((q) => q.round === Math.floor(s.hand / 4) && (q.by === 'hero' || q.to === 'hero')), ask: s.offers.some((o) => o.to === 'hero' && o.reply === 'pending'), tell: Object.values(s.tells).some((x) => x !== 'calm') }; });
      const now = Date.now(); if (st && spent[st.phase] !== undefined) spent[st.phase] += now - tick; tick = now;
      if (!st || st.phase === 'done') break;
      const name = st.phase === 'bet' ? (st.out ? 'bet_out' : st.turn === 'hero' ? `bet_mine${st.street}` : st.fold ? 'bet_folded' : 'bet_wait') + (st.tell ? '_tell' : '') : st.phase + (st.ask ? '_asked' : st.partner && st.phase === 'talk' ? '_deal' : '');
      if (!seen.has(name)) { for (const x of await audit(p)) issues.set(`${name}: ${x}`, 1); await shot(p, name); }
      if (!real && st.phase === 'show' && st.hand === 3 && !seen.has('box_cards')) {
        await p.getByRole('button', { name: '役の表' }).tap(); await shot(p, 'box_cards'); for (const x of await audit(p)) if (!x.startsWith('重なり')) issues.set(`box_cards: ${x}`, 1); await p.locator('.pk-x').tap();
        await p.locator('.pk-seat').first().tap(); await shot(p, 'box_record'); await p.locator('.pk-x').tap();
      }
      if (st.phase === 'exchange') { await p.getByRole('button', { name: 'この枚数で始める' }).tap(); continue; }
      const skip = p.getByRole('button', { name: '結果まで早送り' });
      if ((st.out || st.fold && !watch) && st.phase !== 'talk' && await skip.count()) { folded++; if (real) await p.waitForTimeout(1500); await skip.tap({ timeout: 2000 }).catch(() => {}); await p.waitForTimeout(150); continue; }
      if (st.phase === 'talk') {
        if (st.out) { await skip.tap().catch(() => {}); continue; }
        if (st.ask) { if (real) await p.waitForTimeout(6000); await p.getByRole('button', { name: '約束する', exact: true }).tap(); continue; }
        if (!st.partner && st.stage !== last) {
          last = st.stage; if (real) await p.waitForTimeout(4000);
          const who = p.locator('.pk-side .pk-row .btn:not([disabled])').first();
          await p.evaluate(() => { const x = document.querySelector('.pk-person span'); if (x) x.lastChild.textContent = 'フェリックス'; }); for (const x of await audit(p)) issues.set(`talk_name: ${x}`, 1);
          if (await who.count()) { await who.tap(); for (const x of await audit(p)) issues.set(`talk_pick: ${x}`, 1); await shot(p, 'talk_pick'); if (real) await p.waitForTimeout(8000); const go = p.getByRole('button', { name: /に持ちかける$/ }); if (await go.count() && await go.isEnabled()) await go.tap(); await shot(p, 'talk_sent'); await p.waitForTimeout(2200); }
          continue;
        }
        if (real) await p.waitForTimeout(st.partner ? 5000 : 12000);
        const ask2 = await p.evaluate(() => window.__fcSlot.state.offers.some((o) => o.to === 'hero' && o.reply === 'pending')); if (ask2) continue;
        await p.getByRole('button', { name: '勝負を始める' }).tap({ timeout: 1500 }).catch(() => {}); continue;
      }
      if (st.phase === 'show') { if (real) await p.waitForTimeout(think); await p.locator('.pk-side .btn-primary').tap({ timeout: 1500 }).catch(() => {}); continue; }
      if (st.turn === 'hero') { turns.n++; if (real) await p.waitForTimeout(think); await p.evaluate(() => window.__fcAuto()); continue; }
      await p.waitForTimeout(real ? 100 : 60);
    }
    // 小窓（役の表・張り方）は最後の順位の前に見る代わりに、終わりの画面を撮る
    await shot(p, 'final');
    const r = await p.evaluate(() => { const s = window.__fcSlot.state; return { phase: s.phase, hands: s.results.length, chips: s.chips, promises: s.promises.map((q) => `${q.by}→${q.to} ${q.kind} ${q.status}`), sum: Object.values(s.chips).reduce((a, x) => a + x, 0), start: 400 + Object.values(s.exchanged).reduce((a, x) => a + x, 0) }; });
    console.log(JSON.stringify(r)); console.log('かかった時間', ((Date.now() - t0) / 60000).toFixed(1), '分', Object.fromEntries(Object.entries(spent).map(([k, v]) => [k, Math.round(v / 1000)])), '主人公の番', turns.n, '早送り', folded);
    if (r.phase !== 'done' || r.sum !== r.start) throw Error('最後まで進まない・チップの合計が合わない');
    if (errors.length) throw Error(errors.join('\n'));
    console.log(issues.size ? [...issues.keys()].join('\n') : '見た目の点検 OK');
  } finally { await b.close(); }
})().catch((e) => { console.error(e); process.exit(1); });
