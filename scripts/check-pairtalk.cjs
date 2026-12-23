// 「2人で話す」の流れ：通常の会話 → 2人で話す → 同行して自室へ自動で歩く → 話題の画面（ui/pairTopics.ts）→ 組む
// → 同盟の提案 → 同盟の相談 → メダルを借りる → 真同盟 → 会話を終える → 自由に動ける。奈落棟では「ここなら少し話せそうだ」の一角へ。
// 話題そのもの（見たこと・噂・食い違い・まとめ）は check-pairtopics.cjs。
// npm run build の後に：sh scripts/with-preview.sh node scripts/check-pairtalk.cjs [スクリーンショットの保存先]
const { chromium } = require('playwright');
const { newPhoneContext } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser)).newPage();
  page.setDefaultTimeout(8000);
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  let bad = 0; const check = (n, ok, d = '') => { if (!ok) bad++; console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const K = 'npc_02_kanzaki', M = 'npc_05_shiraishi';
  const text = async (sel) => (await page.locator(sel).last().innerText({ timeout: 1500 }).catch(() => '')).replace(/\s+/g, ' ');
  const tap = async (name, exact = true) => { await page.getByRole('button', { name, exact }).last().tap(); await W(450); };
  // 続きの文（▼）を全部押す
  const read = async () => { for (let i = 0; i < 12 && await page.locator('.dlg-tapnext').count(); i++) { await page.locator('.dlg-box').last().tap({ position: { x: 300, y: 40 } }).catch(() => {}); await W(300); } };
  const until = async (f, ms = 25000) => { for (let i = 0; i < ms / 300; i++) { if (await f()) return true; await W(300); } return false; };
  const sub = async (name) => { await read(); await page.locator('.pt-row .btn', { hasText: name }).tap(); await W(300); return text('.pt-sub'); };
  const end = async () => { await read(); await page.getByRole('button', { name: '2人の会話を終える' }).tap(); await W(400); for (let i = 0; i < 6 && !(await page.locator('.pt-recap-ov').count()) && await page.locator('.dlg-box').count(); i++) { await page.locator('.dlg-box').tap({ position: { x: 300, y: 40 } }).catch(() => {}); await W(400); } if (await page.locator('.pt-recap-ov').count()) await tap('閉じる'); await W(500); };
  const state = (id) => page.evaluate((id) => { const { G } = window.__fc; const s = G.state; return { f: s.friend[id], ally: (s.alliances || []).some((a) => !a.endedDay && a.members.includes('hero') && a.members.includes(id)), sworn: (s.trueAllies || []).includes(id), p: [s.actors.hero.pieces, s.actors[id].pieces], room: `${s.actors.hero.pos.room} / ${s.actors[id].pos.room}`, busy: G.heroBusy, goal: s.actors[id].goal?.kind ?? null }; }, id);
  const place = (id, room, x, y) => page.evaluate(([id, room, x, y]) => { const { G, sim } = window.__fc; const s = G.state; const h = s.actors.hero, a = s.actors[id]; for (const o of [h, a]) { o.step = undefined; o.path = []; o.route = []; } sim.placeIn(s, 'hero', room, { x, y }); sim.placeIn(s, id, room, { x: x + 1, y }); h.pos.dir = 'right'; a.busyUntil = 0; a.goal = undefined; a.talkCd = {}; const r = a.rel.hero; r.trust = 90; r.like = 60; r.wary = 5; r.hostility = 0; }, [id, room, x, y]);
  const talk = async (id) => { await until(async () => { await page.evaluate((id) => { if (!document.querySelector('.dlg-screen')) window.__fc.G.interact({ kind: 'npc', id }); }, id); await W(500); return (await page.locator('.talk-menu').count()) > 0; }, 9000); await read(); };

  await page.goto(process.env.URL || 'http://localhost:4173/FALSE-CROWN/'); await page.getByText('開発者メニュー').waitFor({ timeout: 25000 });
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  await page.evaluate(() => { window.__toasts = []; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.textContent) window.__toasts.push(n.textContent); }).observe(document.body, { childList: true, subtree: true }); });
  await page.evaluate((K) => { const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 400000; for (const [id, a] of Object.entries(s.actors)) { if (id === 'hero') continue; a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.nextThink = 1e15; a.pieces = 10; s.flags[`jobFirst_${id}`] = true; if (id !== K) { sim.placeIn(s, id, 'dining'); a.busyUntil = 1e15; } } s.friend[K] = 20; }, K);
  await place(K, 'living_hallway', 14, 5); await W(400);
  await talk(K);
  const m1 = await text('.talk-menu');
  check('通常の会話：話をする／2人で話す', ['話をする', '2人で話す'].every((x) => m1.includes(x)) && !m1.includes('メダル'), m1);
  check('会話の上の帯に友好度の数字', /友好度 \d+/.test(await text('.talk-info')), await text('.talk-info'));
  await tap('2人で話す'); await W(1200);
  check('承諾されると会話を閉じ、同行する', (await state(K)).goal === 'follow', JSON.stringify(await state(K)));
  check('自室に着くと、話題の画面が開く', await until(async () => (await page.locator('.pt-row').count()) > 0) && (await state(K)).room === 'bedroom_hero / bedroom_hero', (await state(K)).room);
  const low = await sub('組む');
  check('友好度 20：組むの中は協力の打診と同盟（真同盟は並べない）', low.includes('協力の打診') && low.includes('同盟を提案する') && !low.includes('真同盟'), low);
  await tap('戻る');
  await page.evaluate((K) => { window.__fc.G.state.friend[K] = 75; }, K);
  await sub('組む'); await shot('pair_team');
  await tap('同盟を提案する'); await tap('持ちかける'); await W(3000); await read();
  check('同盟成立', (await state(K)).ally);
  check('その場で「同盟の相談」が出る', (await text('.pt-row')).includes('同盟の相談'), await text('.pt-row')); await shot('pair_ally');
  await page.locator('.pt-row .btn', { hasText: '同盟の相談' }).tap(); await W(400);
  const cm = await text('.layer');
  check('同盟の相談の中：情報を聞く・計略を相談する・同盟について', ['情報を聞く', '計略を相談する', '同盟について'].every((x) => cm.includes(x)), cm.slice(0, 100));
  await tap('やめる'); await read();
  const p0 = (await state(K)).p;
  const md = await sub('メダル'); console.log('メダル:', md);
  await page.locator('.pt-sub .btn', { hasText: '借りる' }).tap(); await W(500);
  const pf = await text('.pf-dialog'); check('借りる画面：返す期限の選択', pf.includes('返す期限'), pf.slice(0, 120));
  await page.locator('.pf-dialog .pf-pm').last().tap(); await W(200); await tap('頼む'); await W(2200); await read();
  const p1 = (await state(K)).p; check('借りが成立：双方の所持数が動く', p1[0] - p0[0] === 2 && p0[1] - p1[1] === 2, `${p0}→${p1}`);
  await page.evaluate((K) => { window.__fc.G.state.friend[K] = 100; }, K);
  const hi = await sub('組む'); check('友好度 100 で「真同盟を結ぶ」が出る', hi.includes('真同盟を結ぶ') && !(await state(K)).sworn, hi);
  await page.locator('.pt-sub .btn', { hasText: '真同盟を結ぶ' }).tap(); await W(400);
  const terms = await text('.layer');
  await page.getByRole('button', { name: '結ぶ', exact: true }).last().tap().catch(() => {}); await W(2500); await read();
  check('真同盟が成立する', (await state(K)).sworn, terms.slice(0, 80));
  await end();
  const e = await state(K); check('終えると同行が解け、主人公は自由に動ける', !e.busy && e.goal !== 'follow', JSON.stringify(e));

  // 奈落棟：人の少ない一角へ
  await page.evaluate((M) => { const s = window.__fc.G.state; for (const id of ['hero', M]) s.actors[id].house = 'prison'; s.friend[M] = 30; }, M);
  await place(M, 'prison_cells', 10, 17); await W(900);
  await talk(M);
  check('奈落棟でも 2人で話す が出る', (await text('.talk-menu')).includes('2人で話す'), await text('.talk-menu'));
  await tap('2人で話す');
  const corner = await until(async () => (await page.locator('.pt-row').count()) > 0);
  const said = await page.evaluate(() => window.__toasts.join('／'));
  check('奈落棟：一角に着くと話題の画面', corner && said.includes('少し話せそう'), said.slice(-120)); await shot('pair_prison');
  await end();
  const e2 = await state(M); check('奈落棟でも、終えると同行が解ける', !e2.busy && e2.goal !== 'follow', JSON.stringify(e2));
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  console.log(bad ? `NG ${bad}` : 'ALL OK');
  await browser.close(); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('ERR', e.message.slice(0, 400)); process.exit(1); });
