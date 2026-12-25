// ラスト・サバイバル（docs/ls.md）のブラウザ確認。iPhone 横画面相当（IPHONE=1 で 932×430）。実機ではない。
// npm run build → IPHONE=1 sh scripts/with-preview.sh node scripts/check-ls.cjs /tmp/ls-check
const { chromium } = require('playwright'), fs = require('node:fs');
const { newPhoneContext, offscreen, untappable } = require('./iphone.cjs');
// GAME_LANG=en：英語で確かめる（押すボタンの日本語を、訳の表で英語に読み替える）。DPR=2：2 倍の大きさで撮る（英語の説明の写真の元）
const EN = process.env.GAME_LANG === 'en', TR = [];
if (EN) for (const f of ['ls', 'ui', 'common', 'title']) {
  const read = (l) => { try { return JSON.parse(fs.readFileSync(`${__dirname}/../src/locales/${l}/${f}.json`, 'utf8')); } catch { return {}; } }, ja = read('ja'), en = read('en');
  for (const k of Object.keys(ja)) if (typeof en[k] === 'string') TR.push([ja[k], en[k]]);
}
/** 日本語の名前（文字か正規表現）に合う文の英語も通す正規表現 */
const both = (name) => {
  if (!EN || !name) return name;
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{\w+\\\}/g, '.+'), re = name instanceof RegExp ? name : new RegExp(`^${esc(name)}$`);
  const en = [...new Set(TR.filter(([j]) => re.test(j) || re.test(j.replace(/\{\w+\}/g, 'x'))).map(([, e]) => `^${esc(e)}`))];
  return new RegExp([re.source, ...en].join('|'));
};
const same = (x, ja) => x?.trim() === ja || (EN && TR.some(([j, e]) => j === ja && e === x?.trim()));
const english = async (page) => {
  await page.addInitScript(() => { const k = 'fc.meta'; const m = JSON.parse(localStorage.getItem(k) ?? '{}'); m.settings = { ...m.settings, lang: 'en' }; localStorage.setItem(k, JSON.stringify(m)); });
  const by = page.getByRole.bind(page); page.getByRole = (r, o) => by(r, o?.name ? { name: both(o.name) } : o);
};
(async () => {
  const out = process.argv[2] || '/tmp/ls-check'; fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const page = await (await newPhoneContext(browser, { deviceScaleFactor: Number(process.env.DPR || 1) })).newPage(), errors = [];
  if (EN) await english(page);
  page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message, (e.stack || '').split('\n').slice(0, 6).join(' | ')); });
  const snap = () => page.evaluate(() => { const G = window.__fc.G, s = G.state?.match?.state; return { phase: G.state?.phase, id: G.state?.match?.id, ls: s ? { t: s.t, inv: s.formation?.invites?.length, groups: s.formation?.groups?.map((g) => g.length), phase: s.phase, stage: s.stage, teams: s.teams?.length, hero: s.p?.hero ? { alive: s.p.hero.alive, plan: s.p.hero.plan, out: s.p.hero.out, room: s.p.hero.room } : null } : null, pos: G.state?.actors.hero.pos, top: window.__fc.layer().top, hall: !!G.hall }; });
  const tick = async (n = 20) => { await page.evaluate((n) => { for (let k = 0; k < n; k++) window.__fc.G.tick(100); }, n); await page.waitForTimeout(40); };
  const tap = async (re, required = true) => { for (let k = 0; k < 5; k++) { const loc = page.getByRole('button', { name: re }); for (let i = (await loc.count()) - 1; i >= 0; i--) { const e = loc.nth(i); if ((await e.isVisible().catch(() => false)) && (await e.isEnabled().catch(() => false))) { try { await e.tap(); return true; } catch (error) { if (!/attached|intercepts|stable/.test(String(error))) throw error; } } } await page.waitForTimeout(120); } if (required) throw Error('button unavailable ' + re); return false; };
  const shot = (n) => page.screenshot({ path: `${out}/${n}.png` });
  const fits = async (label) => { const bad = await offscreen(page, '.ls-board,.ls-room-ctl,.ls-dead,.ls-big,.ls-term,.ls-memo'); if (bad.length) throw Error(label + ' outside safe area ' + bad); const scroll = await page.evaluate(() => [...document.querySelectorAll('.ls-board')].filter((e) => e.scrollWidth > e.clientWidth + 2).map((e) => e.className)); if (scroll.length) { const wide = await page.evaluate(() => { const b = document.querySelector('.ls-board'); const r = b.getBoundingClientRect(); return [...b.querySelectorAll('*')].filter((e) => e.getBoundingClientRect().right > r.right + 1).slice(0, 5).map((e) => e.className + ':' + Math.round(e.getBoundingClientRect().right - r.right)); }); throw Error(label + ' scrolls sideways ' + scroll + ' ' + wide); } };
  // 12-23 本人：ゲージの上がり下がり・次のステージ・倒れた人・結果の全画面（タップで早送り→次へ）
  const SCENES = { lsGain: '.lsv', lsStage: '.lss-stage', lsDead: '.lss-dead', lsFinale: '.rks' };
  const seen = {};
  // 1 秒ほどで閉じる場面（ステージの始まり）は、重い機械では見に行く前に閉じるので、出た事を画面の側で覚える
  // 途中の再読み込み（セーブの確認）の後も数え続けるよう、読み込みのたびに仕掛ける
  await page.addInitScript((sel) => { window.__scenes = {}; new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) if (n.matches) for (const [k, q] of Object.entries(sel)) if (n.matches(q) || n.querySelector(q)) window.__scenes[k] = true; }).observe(document, { childList: true, subtree: true }); }, SCENES);
  let nightN = 0, nightTaps = 0;
  const scene = async (top) => {
    // 12-24 本人：寝室の返事・つぶやきは押すまで消えない。1つずつ押して朝へ（寝たふりの話は「目を閉じる」まで閉じない）
    if (top === 'lsNight') {
      if (await page.locator('.ls-night-tip.on').count()) { if (nightN++ < 8) await shot(`08-night-line-${nightN}`); nightTaps++; }
      await page.waitForTimeout(380); await page.locator('.ls-night-veil').click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(150); return true;
    }
    if (top === 'lsWall') { await page.waitForTimeout(500); if (!shots.has('wall')) { shots.add('wall'); await shot('08-wall'); } await tap(/^目を閉じる$/, false); await page.waitForTimeout(300); return true; }
    const sel = SCENES[top]; if (!sel) return false;
    const n = seen[top] = (seen[top] ?? 0) + 1;
    const el = page.locator(sel).first();
    if (n <= (top === 'lsGain' ? 6 : 2)) {
      await page.waitForFunction((q) => !document.querySelector(q) || document.querySelector(q).classList.contains('settled'), sel, { timeout: 15000 });
      if (await el.count()) {
        // 札が拡大して出る動きの途中を測ると、余白からはみ出して見える。終わりのある動きが全部止まるまで待つ（最長3秒）
        await page.waitForFunction((q) => !(document.querySelector(q)?.getAnimations({ subtree: true }) ?? []).some((x) => x.playState === 'running' && Number.isFinite(x.effect?.getComputedTiming().endTime)), sel, { timeout: 3000 }).catch(() => {});
        await page.waitForTimeout(150); const bad = await offscreen(page, `${sel} :is(h2,b,small,img,.lsv-card,.lsv-bar,.rks-card)`); if (bad.length) throw Error(top + ' outside safe area ' + bad); await shot(`s-${top}-${n}`); }
    }
    await el.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(200); return true;
  };
  const walk = async (key, ms = 700) => { await page.keyboard.down(key); await page.waitForTimeout(ms); await page.keyboard.up(key); await page.waitForTimeout(300); };
  /** 右下の丸い行動ボタンが want になるのを待って押す（扉の出入り。12-24 本人：移動だけでは部屋を出入りしない） */
  const pressAct = async (want) => {
    await page.waitForFunction((w) => { const x = document.querySelector('.touch-act .act-label')?.textContent?.trim(); return Array.isArray(w) ? w.includes(x) : x === w; }, EN ? TR.filter(([j]) => j === want).map(([, e]) => e) : want, { timeout: 5000 }).catch(async () => { throw Error(`act button is not ${want}: ` + await page.evaluate(() => document.querySelector('.touch-act .act-label')?.textContent + ' ' + JSON.stringify(window.__fc.G.state.actors.hero.pos))); });
    const b = await page.locator('.touch-act button').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up();
  };
  /** 扉の前まで歩いて（それだけでは入らない事を確かめてから）「入る」 */
  const enterDoor = async (x, y, key, sel = '.ls-rhud-acts') => { await setPos(x, y); await walk(key, 700); if (await page.locator(sel).count()) throw Error('entered just by walking ' + x); await pressAct('入る'); };
  const setPos = (x, y) => page.evaluate(({ x, y }) => { const a = window.__fc.G.state.actors.hero; a.seat = undefined; a.pos.x = x; a.pos.y = y; a.path = []; a.route = []; a.step = undefined; a.goal = undefined; }, { x, y });
  const auto = () => page.evaluate(() => (window.__fcAuto ? window.__fcAuto() : false));
  const shots = new Set();
  const heroP = () => page.evaluate(() => { const p = window.__fc.G.state.match.state.p.hero; return { got: p.got, bag: p.bag, hand: p.hand, inRoom: p.inRoom, r: p.g.r, out: p.out, room: p.room, wear: p.wear }; });
  const visited = new Set();
  const elapsed = () => page.evaluate(() => { const m = window.__fc.G.state.match.state; return m.t - m.phaseAt; });
  /** 小部屋に歩いて入り、中で探して出る（給水所は押している間だけ汲む・食糧庫は全部調べる・備品室は全部調べて上着を着る） */
  const roomVisit = async (plan, stage) => {
    visited.add(stage);
    if (plan === 'stay' || !plan) return;
    if ((await snap()).top) await page.keyboard.press('Escape');
    const doorX = { water: 3, food: 7, supply: 13, info: 17 }[plan];
    if (plan === 'info') return infoVisit(stage);
    await setPos(doorX, 4);
    if (!shots.has('plates')) { shots.add('plates'); await page.waitForTimeout(600); await shot('03-door-plates'); }
    await enterDoor(doorX, 4, 'ArrowUp');
    // 「入る」を連打しても、下へ少し触れても、入ってすぐには出ない
    // （連打は給水所だけ。食糧庫・備品室は入口のそばの木箱を「調べる」が開き、後の「全部調べる」の確認が変わる）
    { const b = await page.locator('.touch-act button').boundingBox(); if (plan === 'water') for (let k = 0; k < 8; k++) { await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { delay: 60 }); await page.waitForTimeout(120); } await walk('ArrowDown', 120); if ((await heroP()).out) throw Error('left right after entering'); }
    await page.locator('.ls-rhud-acts').waitFor({ state: 'attached', timeout: 8000 });
    await page.waitForTimeout(700); await fits('room'); await shot(`04-${stage}-${plan}-in`);
    // 12-15 部屋の形 A・B・C（建物 A8）：それぞれの形で入口と通路の奥の物の前
    if (!shots.has('layout-' + plan)) {
      shots.add('layout-' + plan);
      const deep = plan === 'water' ? 0 : 8;
      for (const v of ['a', 'b', 'c']) {
        await page.evaluate((v) => window.__lsRoom(v), v); await page.waitForTimeout(600); await shot(`04-layout-${plan}-${v}`);
        await page.evaluate((d) => window.__lsRoom('at', d), deep); await page.waitForTimeout(500); await shot(`04-layout-${plan}-${v}-deep`);
        // 通路を歩いて抜けられる（奥から入口へ戻れる）
        if (plan !== 'water') { for (let k = 0; k < 6; k++) await walk('ArrowDown', 450); const p = await page.evaluate(() => window.__fc.G.state.actors.hero.pos); if (p.y < 8) throw Error(`aisle blocked in ${plan}-${v} at ${p.x},${p.y}`); }
      }
      await page.evaluate(() => window.__lsRoom('auto')); await page.waitForTimeout(400);
      // 備品室から、食糧庫の3つの形も見る（見た目と通路を歩けるか。中身は備品室のまま）→ 備品室へ戻る
      if (plan === 'supply' && !shots.has('layout-food')) {
        shots.add('layout-food');
        for (const v of ['a', 'b', 'c']) {
          await page.evaluate((v) => window.__lsRoom('food:' + v), v); await page.waitForTimeout(600); await shot(`04-layout-food-${v}`);
          await page.evaluate(() => window.__lsRoom('at', 8)); await page.waitForTimeout(500); await shot(`04-layout-food-${v}-deep`);
          for (let k = 0; k < 6; k++) await walk('ArrowDown', 450); const p = await page.evaluate(() => window.__fc.G.state.actors.hero.pos); if (p.y < 8) throw Error(`aisle blocked in food-${v} at ${p.x},${p.y}`);
        }
        await page.evaluate(() => window.__lsRoom('supply:a')); await page.evaluate(() => window.__lsRoom('auto')); await page.waitForTimeout(400);
      }
    }
    const dig = async (tag) => {
      await page.locator('.ls-cf-stage').waitFor({ state: 'visible', timeout: 5000 });
      if (tag) { await page.waitForTimeout(450); await shot(tag + '-open'); }
      for (let k = 0; k < 8; k++) { const j = page.locator('.ls-cf-junk').first(); if (!(await j.count())) break; await j.click(); await page.waitForTimeout(800); }
      if (tag) await shot(tag + '-dug');
      if (!shots.has('items') && (await page.locator('.ls-cf-item').count())) { shots.add('items'); await fits('items'); await shot('04-items-found'); }
      for (let k = 0; k < 12; k++) { const it = page.locator('.ls-cf-item').first(); if (!(await it.count())) break; await it.click(); await page.waitForTimeout(150); }
      await page.getByRole('button', { name: '終わる', exact: true }).click();
      await page.locator('.ls-close').waitFor({ state: 'detached', timeout: 5000 });
      await page.waitForTimeout(300);
    };
    if (plan === 'water') {
      const tank = (await heroP()).inRoom.tank;
      // 12-14 極寒：タンク3基（量・出の速さが基ごとに違い、空もある）。最初の基は右下の丸い行動ボタンで
      for (let tk = 0; tk < 3; tk++) {
        { const h = await heroP(); if (h.out || !h.inRoom || h.inRoom.dry) break; }
        if (tk === 0) {
          await page.evaluate(() => window.__lsRoom('at', 0)); await page.waitForTimeout(500);
          const actTxt = await page.locator('.touch-act .act-label').innerText();
          if (!same(actTxt, '調べる')) throw Error('action button does not say 調べる: ' + actTxt);
          if (await page.locator('.ls-rhud-acts').getByRole('button', { name: '調べる', exact: true }).count()) throw Error('調べる still on the side');
          await shot(`04-${stage}-act`);
          await (async () => { const b = await page.locator('.touch-act button').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); })();
        } else await page.evaluate((i) => window.__lsRoom('open', i), tk);
        await page.locator('.ls-close.water').waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForTimeout(300);
        if (tk === 0) { await fits('water close'); await shot(`04-${stage}-tank`); }
        // 90秒の部屋：2基目からは数回だけ（時間切れで追い出されないように）
        for (let k = 0; k < 30; k++) {
          const h0 = await heroP(); if (h0.out || !h0.inRoom || h0.inRoom.dry || h0.inRoom.tdry?.[tk]) break;
          if ((await elapsed()) > 78000) break;
          const spare = page.locator('.ls-cw-spare:enabled');
          if (await spare.count()) { await spare.first().click(); await page.waitForTimeout(150); }
          if (k === 0 && tk === 0) await shot(`04-${stage}-placed`);
          await page.locator('.ls-cw-red').dispatchEvent('pointerdown'); await page.waitForTimeout(800);
          if (k === 0 && tk === 0) await shot(`04-${stage}-filling`);
          await page.waitForTimeout(1100); await page.locator('.ls-cw-red').dispatchEvent('pointerup'); await page.waitForTimeout(450);
        }
        if (await page.locator('.ls-close-head .ls-x').isVisible().catch(() => false)) await page.locator('.ls-close-head .ls-x').click();
        await page.locator('.ls-close').waitFor({ state: 'detached', timeout: 5000 });
        await page.waitForTimeout(300);
      }
      const h1 = await heroP();
      const late = (await elapsed()) > 78000;
      if (late) console.log('water: time ran short, got', h1.got.water, 'of', tank);
      if (!late && (h1.got.water !== tank || !h1.inRoom.dry)) throw Error('water did not stop at the room amount ' + JSON.stringify({ tank, got: h1.got, dry: h1.inRoom.dry, tdry: h1.inRoom.tdry }));
      await shot(`04-${stage}-dry`);
    } else if (plan === 'food') {
      const total = (await heroP()).inRoom.spots.reduce((n, x) => n + x.bag.bread + x.bag.cook, 0);
      // 12-14：棚の前では右下の丸い行動ボタンが「調べる」。押すと大きい画面
      await page.evaluate(() => window.__lsRoom('at', 0)); await page.waitForTimeout(500);
      const actTxt = (await page.locator('.touch-act .act-label').innerText()).trim();
      if (!same(actTxt, '調べる')) throw Error('action button does not say 調べる: ' + actTxt);
      if (await page.locator('.ls-rhud-acts').getByRole('button', { name: '調べる', exact: true }).count()) throw Error('調べる still on the side');
      if (!shots.has('act')) { shots.add('act'); await shot(`04-${stage}-act`); }
      await (async () => { const b = await page.locator('.touch-act button').boundingBox(); await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.waitForTimeout(150); await page.mouse.up(); })(); await dig(`04-${stage}-shelf`);
      const nSpots = (await heroP()).inRoom.spots.length;
      if (nSpots !== 9) throw Error('food spots ' + nSpots);
      for (let i = 1; i < nSpots; i++) { await page.evaluate((i) => window.__lsRoom('open', i), i); await dig(i === 7 ? `04-${stage}-crate` : ''); }
      const h1 = await heroP();
      if (h1.got.bread + h1.got.cook !== total) throw Error('food search lost items ' + JSON.stringify({ total, got: h1.got }));
      await shot(`04-${stage}-food-all`);
    } else if (plan === 'supply') {
      // 12-14 極寒：備品室（棚・ロッカー6か所。カイロ・上着・毛布・暖房）。見つけた上着はその場で着られる
      const total = (await heroP()).inRoom.spots.reduce((n, x) => n + Object.values(x.bag).reduce((a, b) => a + b, 0), 0);
      const nSpots = (await heroP()).inRoom.spots.length;
      if (nSpots !== 9) throw Error('supply spots ' + nSpots);
      for (let i = 0; i < nSpots; i++) { await page.evaluate((i) => window.__lsRoom('open', i), i); await dig(i === 0 ? `04-${stage}-supply` : i === 1 ? `04-${stage}-slocker` : i === 2 ? `04-${stage}-case` : ''); }
      const h1 = await heroP();
      const got = Object.values(h1.got).reduce((a, b) => a + b, 0);
      if (got !== total) throw Error('supply search lost items ' + JSON.stringify({ total, got: h1.got }));
      await shot(`04-${stage}-supply-all`);
      const wear = page.locator('.ls-rhud-acts').getByRole('button', { name: /を着る$/ });
      if (await wear.count()) { await wear.first().click(); await page.waitForTimeout(300); shots.add('wear'); await shot(`04-${stage}-worn`); if (!(await heroP()).wear) throw Error('coat not worn'); }
    }
    // 12-14 本人：「部屋を出る」のボタンは無い。手前の壁の扉まで歩いて下へ
    if (await page.getByRole('button', { name: '部屋を出る', exact: true }).count()) throw Error('leave button still shown');
    // 12-24 本人：移動だけでは出ない。扉の前で右下の「外へ出る」を押した時だけ
    await setPos(10, 9); await page.waitForTimeout(300); await walk('ArrowDown', 1200);
    if ((await heroP()).out) throw Error('left the room just by walking');
    if (!shots.has('exitdoor')) { shots.add('exitdoor'); await shot(`04-${stage}-exit-door`); }
    // 2ステージ目はボタンを押さずに時間切れで追い出される（今まで通り）
    if (stage === 2) { for (let k = 0; k < 40 && !(await heroP()).out; k++) await tick(30); console.log('time-out exit', stage); }
    else await pressAct('外へ出る');
    await page.locator('.ls-rhud-acts').waitFor({ state: 'detached', timeout: 8000 });
    await page.waitForTimeout(600);
    const after = await heroP();
    if (!after.out) throw Error('did not leave the room');
  };
  /** 変電室（12-14 段階②）：端末の各画面・通信を出す・着信に答える・温度を下げる・メモ */
  const infoVisit = async (stage) => {
    await enterDoor(17, 4, 'ArrowUp');
    await page.locator('.ls-rhud-acts').waitFor({ state: 'attached', timeout: 8000 });
    await page.waitForTimeout(700); await fits('info room'); await shot(`07-${stage}-info-in`);
    const lim = await page.evaluate(() => { const m = window.__fc.G.state.match.state; return m.phase; });
    console.log('info phase', lim);
    // 端末の故障はランダム（10%）。画面を全部確かめるため、ここでは壊れていない状態にそろえる（故障の表示はテストで確かめる）
    await page.evaluate(() => { const m = window.__fc.G.state.match.state; const g = m.teams[m.p.hero.team]; g.term = []; if (m.p.hero.inRoom) m.p.hero.inRoom.broken = []; for (const t of m.teams) t.term = []; });
    await page.evaluate(() => window.__lsInfo('top')); await page.waitForTimeout(900);
    await page.locator('.ls-term-tile').first().waitFor({ state: 'visible', timeout: 5000 });
    await fits('term top'); await shot(`07-${stage}-term-top`);
    for (const sc of ['scout', 'supply']) { await page.evaluate((sc) => window.__lsInfo(sc), sc); await page.waitForTimeout(700); await fits('term ' + sc); await shot(`07-${stage}-term-${sc}`); }
    // 通信：最初の相手に「ちょうだい」水1
    await page.evaluate(() => window.__lsInfo('comms')); await page.waitForTimeout(700);
    await shot(`07-${stage}-term-comms`);
    await page.locator('.ls-term-row.pick:enabled').first().click(); await page.waitForTimeout(300);
    await shot(`07-${stage}-term-kind`);
    await page.locator('.ls-term-tile').nth(2).click(); await page.waitForTimeout(300);
    await page.locator('.ls-term-item').first().click(); await page.waitForTimeout(300);
    await fits('term form'); await shot(`07-${stage}-term-form`);
    // 相手が別の通話中・着信が先の時は送れない（理由が出る）→ 時計を進めて待つ
    for (let k = 0; k < 20 && !(await page.locator('.ls-tbtn.send:enabled').count()); k++) {
      if (k === 0) await shot(`07-${stage}-term-why`);
      if (await page.locator('.ls-term-call .opts button').count()) { await page.locator('.ls-term-call .opts button').last().click(); await page.waitForTimeout(300); }
      await tick(5); await page.waitForTimeout(250);
    }
    await page.locator('.ls-tbtn.send').click(); await page.waitForTimeout(500);
    await shot(`07-${stage}-term-calling`);
    // 返事は相手の手番（時計を進めないと来ない）
    for (let k = 0; k < 20 && !(await page.locator('.ls-term-wait .result').count()); k++) { await tick(5); await page.waitForTimeout(250); }
    await page.locator('.ls-term-wait .result').waitFor({ state: 'visible', timeout: 8000 }).catch(async (e) => {
      console.error('npc', JSON.stringify(await page.evaluate(() => { const m = window.__fc.G.state.match.state; const c = (m.calls ?? []).find((x) => x.from === 'hero' && x.stage === m.stage); return c ? window.__lsNpc(c.to) : null; })));
      console.error('calls', JSON.stringify(await page.evaluate(() => { const m = window.__fc.G.state.match.state; return { t: m.t, calls: m.calls, pend: window.__fc.G.match?.pending?.(m) ?? null, to: (m.calls ?? []).map((c) => ({ to: c.to, room: m.p[c.to].room, out: m.p[c.to].out, chat: m.p[c.to].chat })) }; })));
      throw e;
    });
    await shot(`07-${stage}-term-reply`);
    const sent = await page.evaluate(() => { const m = window.__fc.G.state.match.state; return (m.calls ?? []).filter((c) => c.from === 'hero' && c.stage === m.stage).map((c) => c.kind + ':' + c.res); });
    if (!sent.length || !sent[0].includes(':')) throw Error('call not sent ' + JSON.stringify(sent));
    // 着信：他チームの人から「ちょうだい」
    const from = await page.evaluate(() => {
      const m = window.__fc.G.state.match.state; const me = m.p.hero.team;
      const id = m.players.find((x) => x !== 'hero' && m.p[x].alive && m.p[x].team >= 0 && m.p[x].team !== me && !(m.calls ?? []).some((c) => c.stage === m.stage && !c.res && (c.to === x || c.from === x)));
      if (!id) return null;
      m.calls.push({ id: 900000 + m.stage, stage: m.stage, from: id, to: 'hero', kind: 'beg', item: 'water', n: 1 });
      return id;
    });
    if (from) {
      await page.locator('.ls-term-call').waitFor({ state: 'visible', timeout: 5000 });
      await fits('term call'); await shot(`07-${stage}-term-incoming`);
      await page.locator('.ls-term-call .ls-tbtn').nth(1).click(); await page.waitForTimeout(400);
      const res = await page.evaluate((st) => (window.__fc.G.state.match.state.calls ?? []).find((c) => c.id === 900000 + st)?.res, stage);
      if (res !== 'yes') throw Error('incoming call not answered ' + res);
    }
    // 段階③：妨害の中の「故障工作」の画面（実行はしない）
    await page.evaluate(() => window.__lsInfo('chill')); await page.waitForTimeout(500);
    await page.locator('.ls-term-tabs.mode .ls-tbtn').nth(1).click(); await page.waitForTimeout(200);
    // （物のやり取りをした後は工作できない、の表示になる）
    if (await page.locator('.ls-term-tabs:not(.mode) .ls-tbtn').count()) { await page.locator('.ls-term-tabs:not(.mode) .ls-tbtn').nth(1).click(); await page.waitForTimeout(200); }
    await fits('term sabo'); await shot(`07-${stage}-term-sabo`);
    await page.locator('.ls-term-tabs.mode .ls-tbtn').first().click(); await page.waitForTimeout(200);
    // 温度：最初のチームの寝室を冷やす
    await page.evaluate(() => window.__lsInfo('chill')); await page.waitForTimeout(700);
    await page.locator('.ls-term-tabs.col .ls-tbtn').first().click(); await page.waitForTimeout(200);
    await page.locator('.ls-term-tabs:not(.col):not(.mode) .ls-tbtn').first().click(); await page.waitForTimeout(200);
    await fits('term chill'); await shot(`07-${stage}-term-chill`);
    await page.locator('.ls-term-red').click(); await page.waitForTimeout(400);
    const ch = await page.evaluate(() => { const m = window.__fc.G.state.match.state; return (m.chills ?? []).filter((c) => c.stage === m.stage && c.by === 'hero').length; });
    if (ch !== 1) throw Error('chill not recorded');
    await page.evaluate(() => window.__lsInfo('memo')); await page.waitForTimeout(800);
    await fits('memo'); await shot(`07-${stage}-term-memo`);
    const memo = await page.evaluate(() => { const m = window.__fc.G.state.match.state; return !!m.memo?.[m.stage]; });
    if (!memo) throw Error('memo not saved');
    await page.keyboard.press('Escape'); await page.waitForTimeout(200);
    await page.locator('.ls-tbtn.power').click(); await page.waitForTimeout(400);
    await setPos(6, 6); await page.waitForTimeout(300); await walk('ArrowDown', 1000);
    if ((await heroP()).out) throw Error('left the substation just by walking');
    await pressAct('外へ出る');
    await page.locator('.ls-rhud-acts').waitFor({ state: 'detached', timeout: 8000 });
    await page.waitForTimeout(600);
    if (!(await heroP()).out) throw Error('did not leave the substation');
  };
  try {
    await page.goto('http://localhost:4173/FALSE-CROWN/');
    await page.getByText(EN ? both('開発者メニュー') : '開発者メニュー', { exact: true }).tap();
    await page.getByRole('button', { name: 'ラスト・サバイバル', exact: true }).tap();
    for (let k = 0; k < 600; k++) { const s = await snap(); if (s.hall && s.id === 'ls') break; const dlg = page.locator('.dlg-box').first(); if (await dlg.isVisible().catch(() => false)) await dlg.tap(); else if ((await page.getByRole('button', { name: '2本と言う', exact: true }).isVisible().catch(() => false)) && !(EN ? shots.has('practice') : await page.getByText('正解。', { exact: false }).count())) { shots.add('practice'); await tap(/^2本と言う$/); await page.waitForTimeout(200); await shot('00-practice'); } else { if (process.env.DOORS && (await page.locator('.ls-tut').count())) { await page.waitForTimeout(500); await shot(`00-slide-${String(k).padStart(3, '0')}`); } await tap(/^(次へ|OK|閉じる|始める|はじめる|本番へ)$/, false); } await page.waitForTimeout(60); }
    let s = await snap(); if (!s.hall || s.ls?.phase !== 'forming') throw Error('no formation ' + JSON.stringify(s));
    await shot('01-formation');
    // 12-14：結成中は NPC が歩きまわる。NPC どうしはすぐには組まない。主人公に誘いに来る人がいる
    const npcPos = () => page.evaluate(() => { const G = window.__fc.G; return G.state.match.state.players.filter((id) => id !== 'hero').map((id) => `${G.state.actors[id].pos.x},${G.state.actors[id].pos.y}`); });
    const p0 = await npcPos();
    let invited = false;
    for (let k = 0; k < 30; k++) { await tick(10); if ((await snap()).top === 'talk') { invited = true; await shot('01b-invite'); await tap(/^断る$/, false); await page.waitForTimeout(200); if ((await snap()).top) await page.keyboard.press('Escape'); break; } }
    const p1 = await npcPos();
    const moved = p0.filter((x, i) => x !== p1[i]).length;
    if (moved < 4) throw Error('NPCs do not walk during formation ' + moved);
    const early = await page.evaluate(() => window.__fc.G.state.match.state.formation.groups.filter((g) => g.length > 1 && !g.includes('hero')).length);
    if (early) throw Error('NPCs paired too early');
    if (!invited) throw Error('no NPC invited the hero');
    await shot('01c-walking');
    // 12-14 本人：ホールの大型スクリーンに今のチーム。スクリーンを調べると大きな板（右上の×で閉じる）
    await setPos(17, 3); await page.waitForTimeout(700); await shot('01w-wall');
    await page.evaluate(() => { void window.__fc.G.hall.screen(); });
    await page.locator('.ls-wallpane').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(300); await shot('01w-wall-pane');
    await page.locator('.ls-wallpane .ls-x').click(); await page.waitForTimeout(300);
    if (await page.locator('.ls-wallpane').count()) throw Error('wall pane did not close');
    if ((await snap()).top === 'hallScreen') throw Error('generic match screen opened');
    // 12-14 本人：誘ったら、その場で組む／断るの返事（「考えておく」で後回しにしない）
    const said = await page.evaluate(() => {
      const G = window.__fc.G, st = G.state.match.state;
      const free = st.players.find((id) => id !== 'hero' && st.formation.groups.find((g) => g.includes(id)).length === 1);
      const cmd = G.hall.hooks.talk(free).find((c) => c.label === 'チームに誘う');
      let text = '';
      cmd.run({ say: (t) => { text = t; }, close: () => {} });
      const pending = st.formation.invites.some((i) => i.from === 'hero' && i.to === free);
      return { text, pending, together: st.formation.groups.find((g) => g.includes('hero')).includes(free) };
    });
    console.log('invite reply', JSON.stringify(said));
    if (!said.text || said.pending || /考えておく/.test(said.text)) throw Error('invite not answered on the spot ' + JSON.stringify(said));
    const others = await page.evaluate(() => window.__fc.G.state.match.state.players.filter((id) => id !== 'hero').slice(0, 2));
    for (const to of others) { if ((await snap()).top === 'talk') { await shot('01b-invite'); if (!(await tap(/^一緒に組む$/, false))) await page.keyboard.press('Escape'); await page.waitForTimeout(200); } await page.evaluate((to) => window.__fcSubmit({ t: 'form', move: { t: 'invite', to } }), to); await tick(40); }
    // 12-14 本人の試遊：主人公のチームが決まったら全画面でチームを見せる（右上の×）。ほかのチームを待たずに受付室の奥から仮想空間へ
    for (let k = 0; k < 160 && !(await page.locator('.ls-formed').count()); k++) { if ((await snap()).top === 'talk') { if (!(await tap(/^一緒に組む$/, false))) await page.keyboard.press('Escape'); await page.waitForTimeout(200); } await tick(10); }
    await page.locator('.ls-formed').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(400); await shot('01d-formed');
    await page.locator('.ls-formed .ls-x').click(); await page.waitForTimeout(300);
    if (await page.locator('.ls-formed').count()) throw Error('formed pane did not close');
    if ((await snap()).ls.phase !== 'forming' && (await snap()).pos.room !== 'main_arena') throw Error('left the hall too early');
    // 12-15 本人の流れ：チーム発表を閉じると受付の時間（知らせ・残り時間・仲間の一言）→受付台が出る
    await page.evaluate(() => { window.__fc.G.state.actors.hero.pieces = Math.max(3, window.__fc.G.state.actors.hero.pieces); });
    await tick(3); await page.locator('.ls-rcp').waitFor({ state: 'visible', timeout: 5000 });
    await page.waitForTimeout(500); await shot('01d2-rcp-anno');
    await page.waitForTimeout(4200); await shot('01d3-rcp-mates');
    await setPos(18, 7); await walk('ArrowUp', 900); await page.waitForTimeout(800);
    for (let k = 0; k < 10 && (await snap()).pos.room !== 'reception'; k++) { await walk('ArrowUp', 500); }
    if ((await snap()).pos.room !== 'reception') throw Error('could not enter reception ' + JSON.stringify((await snap()).pos));
    await page.waitForTimeout(600); await shot('01e-reception');
    const counterOn = await page.evaluate(() => !window.__fc.G.state.flags.rcpNoCounter);
    if (!counterOn) throw Error('reception counter not shown in reception time');
    // 窓口：懐中電灯とゴーグル
    const items = await page.evaluate(() => window.__fc.G.hall.hooks.desk?.items().map((x) => x.id + ':' + x.cost + ':' + (x.disabled ?? '')));
    console.log('desk items', JSON.stringify(items));
    if (!items || items.length !== 2) throw Error('desk items wrong ' + JSON.stringify(items));
    const bought = await page.evaluate(() => { const d = window.__fc.G.hall.hooks.desk; const a = !!d.buy('light'); const b = !!d.buy('goggles'); const p = window.__fc.G.state.match.state.p.hero; return { a, b, light: p.light, gog: p.hid?.goggles, pieces: window.__fc.G.state.actors.hero.pieces }; });
    console.log('desk bought', JSON.stringify(bought));
    if (!bought.a || !bought.b) throw Error('desk buy failed ' + JSON.stringify(bought));
    await page.locator('.ls-rcp .btn').first().click(); await page.waitForTimeout(400); await shot('01e2-rcp-end-ask');
    await tap(/^締め切る$/); await page.waitForTimeout(2600); await shot('01e3-rcp-closed');
    if (await page.locator('.ls-rcp').count()) throw Error('reception band left');
    if (!(await page.evaluate(() => window.__fc.G.state.flags.rcpNoCounter))) throw Error('counter not removed after reception');
    await setPos(10, 5); await walk('ArrowUp', 1200);
    for (let k = 0; k < 60 && (await snap()).ls.phase === 'forming'; k++) await tick(10);
    for (let k = 0; k < 60 && (await snap()).pos.room !== 'ls_common'; k++) await page.waitForTimeout(100);
    // 12-14 本人：手前の引き戸が開いて、一人ずつ上へ歩いて入ってくる
    await page.waitForTimeout(2100); await shot('01f-enter-door');
    await page.waitForTimeout(900); await shot('01g-enter-walk');
    s = await snap(); if (s.ls.phase !== 'meet' || s.ls.teams !== 3) throw Error('formation did not finish ' + JSON.stringify(s.ls));
    // 12-16：1ステージ目は共用部屋の案内（カメラが扉などを順に映す）→ 2枚撮って飛ばす
    await page.locator('.ls-tour').waitFor({ state: 'visible', timeout: 8000 });
    await page.waitForTimeout(900); await shot('01h-tour-water');
    for (let k = 0; k < 5; k++) { await page.locator('.ls-tour').click({ position: { x: 200, y: 100 } }); await page.waitForTimeout(150); }
    await page.waitForTimeout(900); await shot('01i-tour-kitchen');
    await page.locator('.ls-tour-skip').click(); await page.waitForTimeout(600);
    if (await page.locator('.ls-tour').count()) throw Error('tour left');
    await shot('01j-minimap');
    // DOORS=1：廊下の扉の札（ロック中・使用不可）だけを撮って終わる（英語の説明の写真の元）
    if (process.env.DOORS) {
      await page.evaluate(() => { const st = window.__fc.G.state.match.state; st.teams[st.p.hero.team].locks = ['food', 'kitchen', 'toilet']; });
      for (let k = 0; k < 12 && (await snap()).top; k++) { if (await page.locator('.choose-dlg').count()) await page.locator('.choose-dlg .choice-row .btn').first().click(); else await page.locator('.dlg-box').click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(300); }
      await setPos(6, 5); await page.waitForTimeout(900); await shot('06-doors-locked'); await browser.close(); return;
    }
    // 12-14：部屋に入るとまずアップ絵の会話（いつもの会話の画面→いつもの選択の窓で返事3つ→相手の返事・もう一人の一言）
    await page.locator('.dlg-screen').waitFor({ state: 'visible', timeout: 8000 });
    await page.waitForTimeout(500); await shot('02-up-start');
    for (let k = 0; k < 6 && !(await page.locator('.choose-dlg').count()); k++) { await page.locator('.dlg-box').click(); await page.waitForTimeout(300); }
    await page.locator('.choose-dlg').waitFor({ state: 'visible', timeout: 5000 });
    await shot('02-up-picks');
    const firstLine = await page.locator('.choose-dlg .text').innerText();
    await page.locator('.choose-dlg .choice-row .btn').first().click(); await page.waitForTimeout(500);
    await page.locator('.dlg-screen').waitFor({ state: 'visible', timeout: 5000 });
    const seenLines = [];
    for (let k = 0; k < 8 && (await page.locator('.dlg-screen').count()); k++) {
      seenLines.push(await page.locator('.dlg-text').innerText().catch(() => ''));
      if (k === 1) await shot('02-up-reply');
      await page.locator('.dlg-box').click(); await page.waitForTimeout(300);
    }
    if (seenLines.includes(firstLine)) throw Error('up event repeated the first line ' + JSON.stringify({ firstLine, seenLines }));
    // 共用部屋を歩ける（トイレだけ）。卓に着くと会議
    await tick(10); await shot('02-walk');
    // 停電（12-15）：主人公のまわりだけ見える→懐中電灯で前方
    await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.teams[m.p.hero.team].dark = true; m.p.hero.light = 0; });
    await page.waitForTimeout(500); await shot('02-dark');
    await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.p.hero.light = 1; });
    await walk('ArrowRight', 300); await page.waitForTimeout(400); await shot('02-dark-light');
    await page.evaluate(() => { const m = window.__fc.G.state.match.state; m.teams[m.p.hero.team].dark = false; });
    // 異変の警報（12-15）：上の帯の下に「警報：〇〇」（ステージ3からの物を、ここでは作って出す）
    await page.evaluate(() => { const m = window.__fc.G.state.match.state; const ev = m.events[m.p.hero.team]; ev.push({ stage: m.stage, kind: 'alarm', alarm: 'storm' }, { stage: m.stage, kind: 'alarm', alarm: 'blackout', n: 1 }); void window.__lsAlarm(); });
    await page.waitForTimeout(600); await shot('02-alarm');
    await page.waitForTimeout(4400); await shot('02-alarm-mini');
    await page.evaluate(() => { const m = window.__fc.G.state.match.state; const ev = m.events[m.p.hero.team]; for (let i = ev.length - 1; i >= 0; i--) if (ev[i].kind === 'alarm' && ev[i].stage === m.stage) ev.splice(i, 1); });
    if ((await snap()).top) throw Error('board opened before sitting');
    // 12-14：キッチンの台を通り抜けない
    await setPos(3, 6); await walk('ArrowLeft', 900);
    const kx = (await snap()).pos.x;
    if (kx < 2) throw Error('walked into the kitchen counter ' + kx);
    await shot('02-kitchen-edge');
    // 12-14 本人：コマンドで移動しない。卓のそばへ歩くと、自分の丸椅子に座って会議
    if (await page.getByRole('button', { name: /^(卓に着く|卓に座って待つ)$/ }).count()) throw Error('move command still shown');
    // 12-15 本人「会議の前にチームの画面の×が押せない」：歩いている間に開いて×で閉じる → 開いたまま会議の時間になっても×で閉じられる
    await tap(/^チーム$/); await page.locator('.ls-pane').waitFor({ state: 'visible', timeout: 3000 });
    await page.locator('.ls-pane .ls-x').tap(); await page.waitForTimeout(300);
    if (await page.locator('.ls-pane').count()) throw Error('team pane did not close (walk)');
    await tap(/^チーム$/); await page.locator('.ls-pane').waitFor({ state: 'visible', timeout: 3000 });
    await setPos(10, 8.6); await tick(330); await page.waitForTimeout(400); await shot('02-team-at-meet');
    console.log('team-at-meet', JSON.stringify(await page.evaluate(() => ({ panes: document.querySelectorAll('.ls-pane').length, board: !!document.querySelector('.ls-statusv'), gather: window.__lsGather?.() }))));
    if (await page.locator('.ls-pane .ls-x').count()) { await page.locator('.ls-pane .ls-x').tap({ timeout: 4000 }).catch((e) => { throw Error('team × blocked at meet ' + String(e).slice(0, 300)); }); await page.waitForTimeout(300); }
    if (await page.locator('.ls-pane').count()) throw Error('team pane did not close (meet)');
    if ((await page.evaluate(() => window.__lsGather?.())) !== 'table') { await setPos(10, 10); await walk('ArrowUp', 400); }
    await page.locator('.ls-statusv').waitFor({ state: 'visible', timeout: 5000 });
    const seated = await page.waitForFunction(() => !!window.__fc.G.state.actors.hero.seat, null, { timeout: 3000 }).then(() => true, () => false);
    if (!seated) throw Error('hero not seated on the stool ' + JSON.stringify(await page.evaluate(() => { const G = window.__fc.G.state; const a = G.actors.hero; const st = G.match.state; return { pos: a.pos, step: !!a.step, path: a.path.length, seat: a.seat, idx: st.teams[st.p.hero.team].ids.indexOf('hero'), phase: st.phase, gather: window.__lsGather && window.__lsGather() }; })));
    for (let k = 0; k < 40; k++) { await tick(5); const n = await page.evaluate(() => { const st = window.__fc.G.state.match.state; return st.teams[st.p.hero.team].ids.filter((id) => id !== 'hero' && st.p[id].plan).length; }); if (n >= 2) break; }
    await page.waitForTimeout(300); await fits('meet board'); await shot('02-meet-board');
    // 会議：仲間の1人と同じ部屋を選んで「決める」→ 会話の画面で話し合い（譲る→空いている部屋）
    const mateRoom = await page.evaluate(() => { const st = window.__fc.G.state.match.state; const id = st.teams[st.p.hero.team].ids.find((x) => x !== 'hero' && ['water', 'food', 'supply'].includes(st.p[x].plan)); return id ? st.p[id].plan : 'water'; });
    const roomLabel = { water: '給水所', food: '食糧庫', supply: '備品室' }[mateRoom];
    await page.locator('.ls-dest-btn.' + mateRoom).tap(); await page.waitForTimeout(200);
    await shot('02-meet-dup');
    await page.locator('.ls-st-red').tap();
    await page.locator('.ls-chatv').waitFor({ state: 'visible', timeout: 5000 });
    for (let k = 0; k < 30 && !(await page.getByRole('button', { name: /^譲る/ }).count()); k++) { await page.waitForTimeout(250); }
    await fits('dup talk'); await shot('02-dup-talk');
    await tap(/^譲る/); await page.waitForTimeout(300); await shot('02-dup-where');
    await page.locator('.ls-c-side .ls-c-btn').first().tap();
    for (let k = 0; k < 40 && (await snap()).ls.phase === 'meet'; k++) { await page.waitForTimeout(150); await tick(5); }
    s = await snap(); if (s.ls.phase !== 'rooms') throw Error('meeting did not resolve ' + JSON.stringify(s.ls));
    const yielded = await page.evaluate(() => { const st = window.__fc.G.state.match.state; return st.events[st.p.hero.team].some((e) => e.kind === 'yielded' && e.who === 'hero'); });
    if (!yielded) throw Error('yield not recorded ' + roomLabel);
    // いつでも開ける「チーム」「バッグ」
    if ((await snap()).top) await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await tap(/^チーム$/); await page.locator('.ls-pane').waitFor({ state: 'visible', timeout: 3000 }); await page.waitForTimeout(200); await shot('03-team'); await page.keyboard.press('Escape');
    await tap(/^バッグ$/); await page.locator('.ls-pane').waitFor({ state: 'visible', timeout: 3000 }); await page.waitForTimeout(200); await shot('03-bag'); await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    if ((await snap()).top) await page.keyboard.press('Escape');
    await page.waitForTimeout(300);
    await shot('03-common-room');
    await roomVisit((await snap()).ls.hero.plan, 1);
    // 12-14：中身の入ったバッグ（開いたリュックに物が並ぶ）。物を押すと右に詳しく
    if ((await snap()).top) await page.keyboard.press('Escape');
    if (await page.getByRole('button', { name: 'バッグ', exact: true }).count()) {
      // 撮るだけ：中身を一時的に 水2・乾パン2・調理する物2 にして、閉じたら戻す
      const keep = await page.evaluate(() => { const p = window.__fc.G.state.match.state.p.hero; const b = { ...p.bag }; p.bag = { water: 1, bread: 1, cook: 1, can: 1, kairo: 1, coat1: 0, coat2: 1, blanket: 1, heater: 1 }; return b; });
      await tap(/^バッグ$/); await page.locator('.ls-bagv').waitFor({ state: 'visible', timeout: 3000 });
      await page.waitForTimeout(300); await shot('04-bag-full');
      const slot = page.locator('.ls-bagv-slot:not(.empty)').last(); if (await slot.count()) await slot.click();
      await page.waitForTimeout(300); await fits('bagfull'); await shot('04-bag-full-coat');
      const today = page.locator('.ls-bagv-today').first(); if (await today.count()) { await today.click(); await page.waitForTimeout(300); await shot('04-bag-tonight'); }
      await page.keyboard.press('Escape');
      await page.evaluate((b) => { window.__fc.G.state.match.state.p.hero.bag = b; }, keep);
      // 12-15：ポケット（懐中電灯・隠しアイテム）と二重底の全画面
      const keepHid = await page.evaluate(() => { const p = window.__fc.G.state.match.state.p.hero; const k = { hid: p.hid, light: p.light }; p.hid = { thermos: 1, secret: 1, key: 1, fuse: 1 }; p.light = 1; return k; });
      await tap(/^バッグ$/); await page.locator('.ls-bagv').waitFor({ state: 'visible', timeout: 3000 });
      const pk = page.locator('.ls-bagv-hand .ls-bagv-today');
      console.log('pocket', await pk.count());
      if ((await pk.count()) < 5) throw Error('pocket items missing');
      // 「今夜だけ」に物があると並びが1つずれるので、番号でなく物で選ぶ
      const pkt = (x) => page.locator('.ls-bagv-today').filter({ has: page.locator('.ls-hid-' + x) }).first();
      await pkt('thermos').click(); await page.waitForTimeout(300); await fits('pocket'); await shot('04-bag-pocket-thermos');
      await pkt('secret').click(); await page.waitForTimeout(300); await shot('04-bag-pocket-secret');
      await page.locator('.ls-bagv-red').last().click(); await page.locator('.ls-sec').waitFor({ state: 'visible', timeout: 3000 });
      await page.waitForTimeout(300); await shot('04-secret-closed');
      await page.locator('.ls-sec-hit').click(); await page.waitForTimeout(400); await shot('04-secret-open');
      const cand = page.locator('.ls-sec-cand'); if (await cand.count()) { await cand.first().click({ timeout: 3000 }).catch(() => console.log('secret pane covered by the board (phase moved on)')); await page.waitForTimeout(400); await shot('04-secret-put'); }
      console.log('slot', await page.evaluate(() => window.__fc.G.state.match.state.p.hero.slot));
      await page.keyboard.press('Escape'); await page.waitForTimeout(300);
      if (await page.locator('.ls-pane').count()) await page.keyboard.press('Escape');
      await page.evaluate((k) => { const p = window.__fc.G.state.match.state.p.hero; p.hid = k.hid; p.light = k.light; p.slot = undefined; }, keepHid);
    }
    // 申告まで進める（ほかの人は早送り）
    let lastKey = ''; let storyN = 0;
    for (let k = 0; k < 1200; k++) {
      s = await snap(); if (!s.ls || s.ls.phase === 'done' || !s.ls.hero.alive) break;
      // LAST=1：ステージ5の夜を最後のステージの夜にして、寝室の一言を読み終わってから結果へ進むか確かめる
      if (process.env.LAST && s.ls.stage === 5 && s.ls.phase === 'next') { await page.evaluate(() => { const st = window.__fc.G.state.match.state; st.stage = 10; for (const id of st.players) if (st.p[id].alive) for (const k of ['w', 'f', 't', 'r']) st.p[id].g[k] = Math.max(st.p[id].g[k], 70); }); continue; }
      const key = `${s.ls.stage}-${s.ls.phase}`;
      if (key !== lastKey) { lastKey = key; console.log('trace', k, key, s.top, s.pos.room); }
      if (s.ls.stage === 1 && !shots.has(key) && s.top) { shots.add(key); await page.waitForTimeout(500); await fits(key); await shot('05-' + key); }
      if (s.ls.stage === 1 && s.ls.phase === 'talk' && !shots.has('save')) {
        shots.add('save');
        await page.evaluate(() => window.__fc.G.save());
        const before = await snap();
        await page.reload();
        await page.getByRole('button', { name: 'つづきから', exact: true }).waitFor({ timeout: 30000 });
        await tap(/^つづきから$/);
        await page.waitForFunction(() => window.__fc.G.hall?.slot.id === 'ls', null, { timeout: 30000 });
        await page.waitForTimeout(800);
        const after = await snap();
        if (after.ls.stage !== before.ls.stage || after.ls.phase !== before.ls.phase) throw Error('save/resume changed the phase ' + JSON.stringify([before.ls, after.ls]));
        await shot('06-resumed');
        continue;
      }
      if (await scene(s.top)) continue;
      // 行き先・抗議のあとの分け方の確かめは、押して閉じる（閉じるまでゲームは時間を進めない）
      if (s.top === 'lsPane' && await page.locator('.ls-plan-go').count()) { await page.locator('.ls-plan-go').last().tap(); await page.waitForTimeout(300); continue; }
      // 12-15 本人：食事は作った人が鍋を卓へ運び、全員が席に着いてから、水を何本飲むか決めて食べる
      if (s.ls.phase === 'meal' && s.ls.hero.alive) {
        if (await page.locator('.ls-meal-pane').count()) {
          if (!shots.has('mealpane')) { shots.add('mealpane'); await page.waitForTimeout(300); await fits('meal pane'); await shot('05-meal-pane'); }
          const plus = page.locator('.ls-meal-pane .ls-step-btn.plus').first(); if (await plus.count() && !(await plus.isDisabled())) await plus.tap();
          await page.locator('.ls-meal-go').tap(); await page.waitForTimeout(300); continue;
        }
        const seated = await page.evaluate(() => !!window.__fc.G.state.actors.hero.seat);
        if (!seated && !s.top) {
          if (!shots.has('mealcarry')) { shots.add('mealcarry'); await page.waitForTimeout(600); await shot('05-meal-carry'); console.log('dish', JSON.stringify(await page.evaluate(() => { const f = window.__fc.field(); const c = f.worldCanvases?.get('ls-dish'); return { d: window.__lsDish?.(), img: c ? { x: c.img.x, y: c.img.y, w: c.img.displayWidth, vis: c.img.visible, depth: c.img.depth } : null, pos: window.__fc.G.state.actors.hero.pos }; }))); }
          await setPos(10, 10); await walk('ArrowUp', 300); await page.waitForTimeout(500); continue;
        }
        if (!shots.has('mealtable')) { shots.add('mealtable'); await page.waitForTimeout(1500); await shot('05-meal-table'); }
        await tick(10); continue;
      }
      if ((s.top === 'story' || s.top === 'choose') && (storyN = (storyN || 0) + 1) < 40) console.log('story', s.ls.stage, s.ls.phase, s.top, JSON.stringify(await page.evaluate(() => (document.querySelector('.dlg-box')?.textContent || document.querySelector('.choose-dlg')?.textContent || '').slice(0, 60))));
      if (s.top === 'story' || s.top === 'choose') { if (!shots.has('upend') && s.ls.phase === 'next') { shots.add('upend'); await page.waitForTimeout(400); await shot('05-up-end'); } if (s.top === 'choose') await page.locator('.choose-dlg .choice-row .btn').first().click(); else await page.locator('.dlg-box').last().click(); await page.waitForTimeout(200); continue; }
      // 朝（12-14 本人）：寝室から出たら「次の部屋」の扉へ歩いて進む。下の引き戸から全員が入ってくる
      if (s.ls.phase === 'meet' && !s.top && (await page.evaluate(() => window.__lsGather?.())) === 'morning') {
        if (!shots.has('morning')) { shots.add('morning'); await page.waitForTimeout(400); await shot(`06-${s.ls.stage}-morning`); }
        await setPos(10, 5); await walk('ArrowUp', 900); await pressAct('進む');
        for (let k = 0; k < 40 && (await page.evaluate(() => window.__lsGather?.())) === 'morning'; k++) await page.waitForTimeout(150);
        if (!shots.has('morningwalk')) { shots.add('morningwalk'); await page.waitForTimeout(1200); await shot(`06-${s.ls.stage}-morning-walkin`); }
        continue;
      }
      // 変電室から戻った時は、卓に座って報告の画面が開くまで自動の手を出さない（先に報告されて、見る所が無くなる）
      if (s.ls.phase === 'declare' && !s.top && !shots.has('inforep') && s.ls.hero.alive && (await page.evaluate(() => { const m = window.__fc.G.state.match.state; const b = m.p.hero; if (b.room !== 'info' || b.decl) return false; for (const it of ['water', 'bread', 'can', 'kairo']) if (!b.got[it]) { b.got[it] = 1; b.bag[it]++; } return true; }))) { await page.waitForTimeout(400); continue; }
      // 12-25 本人：変電室から戻った人の報告。話題ごとに 話す・黙る・嘘をつく を押すだけ（全部に指が届くか・下の文が変わるか）
      if (s.ls.phase === 'declare' && s.top === 'lsBoard' && !shots.has('inforep') && (await page.locator('.ls-c-info').count())) {
        shots.add('inforep'); await page.waitForTimeout(300); await shot('05-info-report');
        const says = () => page.locator('.ls-c-info-say').allTextContents(); const before = await says();
        const over = await page.evaluate(() => { const e = document.querySelector('.ls-c-side'); const side = e.getBoundingClientRect(); return { scroll: e.scrollHeight - e.clientHeight, hidden: [...e.querySelectorAll('.ls-c-step, .ls-c-info-btns, .ls-c-info-say, .ls-c-btn, .ls-c-note')].filter((x) => { const r = x.getBoundingClientRect(); return r.bottom > side.bottom + 1 || r.right > side.right + 1 || x.scrollWidth > x.clientWidth + 1; }).map((x) => x.className + ':' + x.textContent) }; });
        console.log('info report fit', JSON.stringify(over)); if (over.scroll > 1 || over.hidden.length) throw Error('info report does not fit ' + JSON.stringify(over));
        const bad = [...await untappable(page, '.ls-c-info ~ .ls-c-btn'), ...await untappable(page, '.ls-c-info-btns .btn')]; if (bad.length) throw Error('info report buttons ' + bad);
        await page.locator('.ls-c-info').first().getByRole('button', { name: both('嘘をつく') }).tap(); await page.locator('.ls-c-info').last().getByRole('button', { name: both('黙る') }).tap(); await page.waitForTimeout(250);
        const after = await says(); console.log('info report', JSON.stringify(before), JSON.stringify(after)); if (after[0] === before[0] || after.at(-1) === before.at(-1)) throw Error('info report line did not change');
        await fits('info report'); await shot('05-info-report-lie'); await page.getByRole('button', { name: 'これで報告する' }).tap();
        for (let k = 0; k < 40 && (await snap()).ls.phase === 'declare'; k++) await tick(5); await page.waitForTimeout(500); await shot('05-info-report-out'); continue;
      }
      // 12-14 本人：「疑わない」「◯◯を疑う」→ 小さい窓で「リュックの中身を見せてもらう」→ 見せたら今回の収穫を大きい画面で
      if (s.ls.phase === 'talk' && s.top === 'lsBoard' && !shots.has('shown') && !shots.has('doubt' + s.ls.stage) && (await page.getByRole('button', { name: /を疑う$/ }).count())) {
        // 12-24 本人：画面で見えた隠し持ちと、記録が食い違わない。仲間に報告していない食料を2つ持たせてから見せてもらう（このステージに口にした分と、二重底で見えない1つは、別に足しておく）
        await page.evaluate(() => { const m = window.__fc.G.state.match.state; for (const id of m.teams[m.p.hero.team].ids) if (id !== 'hero' && m.p[id].alive) { const p = m.p[id]; p.put = { ...(p.put ?? p.decl) }; p.got.bread += 2 + (p.eaten?.bread ?? 0); p.bag.bread += 3; p.hid = { ...(p.hid ?? {}), thermos: 1 }; p.hidGot = ['thermos']; } });
        // 相手が断る事もあるので、隠し持ちが見つかった画面の形は、記録をそろえて先に1度開いて見る（ボタン3つに指が届くか）→ 記録は戻す
        if (!shots.has('shownfit')) {
          shots.add('shownfit');
          await page.evaluate(() => { const m = window.__fc.G.state.match.state; const g = m.teams[m.p.hero.team]; const who = g.ids.find((x) => x !== 'hero' && m.p[x].alive); const b = (o) => ({ water: 0, bread: 0, cook: 0, can: 0, kairo: 0, coat1: 0, coat2: 0, blanket: 0, heater: 0, spoiled: 0, ...o }); const ev = m.events[m.p.hero.team]; window.__evN = ev.length; const seq = ev.at(-1)?.seq ?? 0;
            // 札3種（未報告・前から・報告ずみ）と隠しアイテムが全部ある、いちばん行の多い形
            const shown = { kind: 'shown', who, to: 'hero', bag: b({ water: 3, cook: 2 }), bag2: b({ bread: 2 }), open: b({ can: 2, kairo: 1, coat1: 1 }), hids: ['thermos', 'medicine'] }; ev.push({ stage: m.stage, seq, ...shown }, { stage: m.stage, seq, kind: 'stash', who, bag: b({ bread: 2 }) }); const ph = m.phase; m.phase = 'answer'; window.__lsShown(who, shown); m.phase = ph; ev.length = window.__evN; delete window.__evN; });
          await page.locator('.ls-shown').waitFor({ state: 'visible', timeout: 5000 }); await page.waitForTimeout(500); await shot('05-shown-fit');
          const bad = await untappable(page, '.ls-shown-acts .btn'); if (bad.length || (await page.locator('.ls-shown-acts .btn').count()) !== 3) throw Error('shown buttons ' + bad); console.log('shown fitok');
          await page.keyboard.press('Escape'); await page.waitForTimeout(300);
          // 疑いが外れた形：未報告の札が無く、閉じるだけ
          await page.evaluate(() => { const m = window.__fc.G.state.match.state; const who = m.teams[m.p.hero.team].ids.find((x) => x !== 'hero' && m.p[x].alive); window.__lsShown(who, { bag: { water: 2 }, bag2: {}, open: { bread: 1, can: 1 } }); });
          await page.waitForTimeout(500); await shot('05-shown-clean'); if (await page.locator('.ls-shown-tag.un').count()) throw Error('clean bag shows an unreported tag');
          await page.keyboard.press('Escape'); await page.waitForTimeout(300);
        }
        shots.add('doubt' + s.ls.stage); await page.getByRole('button', { name: /を疑う$/ }).first().tap(); await page.waitForTimeout(300); await fits('doubt'); await shot('05-doubt-pop');
        await tap(/^(リュックの中身|今回の収穫)を見せてもらう/);
        for (let k = 0; k < 80 && !(await page.locator('.ls-shown').count()); k++) { await tick(5); if (!['talk', 'answer'].includes((await snap()).ls.phase)) { await page.waitForTimeout(1500); if (!(await page.locator('.ls-shown').count())) break; } }
        if (await page.locator('.ls-shown').count()) { shots.add('shown'); await page.waitForTimeout(600); await shot('05-shown');
          const agree = await page.evaluate(() => { const m = window.__fc.G.state.match.state; const ev = m.events[m.p.hero.team].filter((e) => e.stage === m.stage); const who = ev.filter((e) => e.kind === 'shown' && e.to === 'hero').at(-1)?.who; return { red: !!document.querySelector('.ls-shown-verdict.bad'), items: document.querySelectorAll('.ls-bagv-slot.over').length, tags: document.querySelectorAll('.ls-bagv-slot .ls-shown-tag.un').length, stash: ev.some((e) => e.kind === 'stash' && e.who === who), clean: ev.some((e) => e.kind === 'clean' && e.who === who) }; });
          console.log('shown', JSON.stringify(agree)); await fits('shown');
          if (!agree.stash || !agree.red || agree.items < 2 || agree.items !== agree.tags || agree.clean) throw Error('backpack picture and log disagree ' + JSON.stringify(agree)); if (!(await tap(/^閉じる$/, false))) await page.locator('.ls-shown-acts .btn').last().tap(); }
        continue;
      }
      if (s.top === 'lsBoard' && !shots.has('chatfull') && (await page.locator('.ls-chatv .ls-c-log').count())) {
        shots.add('chatfull'); await page.locator('.ls-chatv .ls-c-log').click(); await page.waitForTimeout(400); await shot('05-chat-full'); await page.keyboard.press('Escape'); await page.waitForTimeout(200);
      }
      // 抗議：受け入れる／抗議する → 誰の何に・理由
      if (s.ls.phase === 'appeal' && s.top === 'lsBoard' && !shots.has('protest') && (await page.getByRole('button', { name: /^抗議する/ }).isEnabled().catch(() => false))) {
        shots.add('protest'); await tap(/^抗議する/); await page.waitForTimeout(300); await fits('protest'); await shot('05-protest-pick'); await tap(/^「もう体がもたない」/); await tick(5); continue;
      }
      if (s.ls.phase === 'side' && s.top === 'lsBoard' && !shots.has('side') && (await page.locator('.ls-c-btn').count())) { shots.add('side'); await page.waitForTimeout(300); await shot('05-side'); }
      // INFO1=1：変電室だけを早く確かめる（ステージ2で入って、戻って報告したら終わり）
      const want = (process.env.INFO1 ? { 2: 'info' } : { 2: 'supply', 3: 'info', 4: 'food', 5: 'water' })[s.ls.stage];
      if (process.env.INFO1 && visited.has(2) && shots.has('inforep')) break;
      // 確認を最後まで（ステージ5の備品室まで）回すため、会議の間に主人公のゲージを戻しておく
      if (s.ls.phase === 'meet' && s.ls.hero?.alive && s.ls.stage <= 5) await page.evaluate(() => { const g = window.__fc.G.state.match.state.p.hero.g; for (const k of ['w', 'f', 't', 'r']) g[k] = Math.max(g[k], 70); });
      // 段階③：ステージ4は食糧庫・キッチン・トイレをロックして、扉の札・黒焦げのキッチン・使用不可の札を撮る
      if (!process.env.INFO1 && s.ls.stage === 4 && s.ls.phase === 'meet' && !shots.has('locks')) {
        // 朝の寝室から共用部屋に戻ってから撮る
        if (s.pos?.room !== 'ls_common' || s.top) { if (s.top) await page.keyboard.press('Escape'); await tick(5); continue; }
        shots.add('locks');
        await page.evaluate(() => { const st = window.__fc.G.state.match.state; st.teams[st.p.hero.team].locks = ['food', 'kitchen', 'toilet']; });
        await page.waitForTimeout(800); await shot('06-locks-room');
        if ((await page.evaluate(() => window.__lsGather?.())) === 'walk') { await setPos(10, 10); await walk('ArrowUp', 400); await page.locator('.ls-statusv').waitFor({ state: 'visible', timeout: 5000 }).catch(() => {}); }
        await page.waitForTimeout(500); await shot('06-locks-board');
        const bad = await page.evaluate(() => window.__fcSubmit ? (window.__fc.G.state.match.state.p.hero.plan === 'food') : false);
        if (bad) throw Error('locked room was planned');
      }
      if (want && s.ls.phase === 'meet' && !s.ls.hero.plan) { await page.evaluate((d) => { window.__fcSubmit({ t: 'plan', dest: d }); window.__fcSubmit({ t: 'ready' }); }, want); await tick(5); continue; }
      if (want && s.ls.phase === 'rooms' && !s.ls.hero.room && !visited.has(s.ls.stage)) { await roomVisit(s.ls.hero.plan, s.ls.stage); continue; }
      // 段階②：調理の担当（ステージ2は主人公が立候補して作る。満腹を下げて担当になりやすくする）
      if (s.ls.stage === 2 && s.ls.phase === 'cook' && !shots.has('cookvol')) {
        shots.add('cookvol');
        await page.evaluate(() => { const st = window.__fc.G.state.match.state; st.p.hero.g.f = Math.min(st.p.hero.g.f, 25); window.__fcSubmit({ t: 'cookVote', vote: 'vol' }); });
        await tick(5); continue;
      }
      // NPC の担当がキッチンで煮ている所（共用部屋の絵：鍋・火・湯気）
      if (s.ls.phase === 'kitchen' && !shots.has('fieldcook') && (await page.evaluate(() => { const G = window.__fc.G.state, st = G.match.state, g = st.teams[st.p.hero.team]; const a = g.cook && G.actors[g.cook]; if (!g.cook || g.cook === 'hero' || g.meal || !a) return false; a.pos.x = 1; a.pos.y = 6; a.path = []; a.step = undefined; return true; }))) {
        shots.add('fieldcook'); if (await page.locator('.ls-x').first().isVisible().catch(() => false)) await page.locator('.ls-x').first().tap(); await page.waitForTimeout(260); await shot('05-field-cooking'); console.log('fieldcook phase', (await snap()).ls.phase);
      }
      if (s.ls.phase === 'kitchen' && shots.has('cookvol') && !shots.has('kitchen') && (await page.evaluate(() => { const st = window.__fc.G.state.match.state; const g = st.teams[st.p.hero.team]; return g.cook === 'hero' && !g.meal; }))) {
        // 12-14 本人：コマンドで移動しない。キッチンの前まで歩いて、右下の丸い行動ボタン「調理する」
        if ((await snap()).top) await page.keyboard.press('Escape');
        await setPos(2, 6); await page.waitForTimeout(400);
        const act = await page.evaluate(() => window.__fc.G.hall.hooks.fieldAct?.()?.act ?? null);
        if (!same(act, '調理する')) throw Error('kitchen action missing ' + act);
        await shot('05-kitchen-walk');
        await page.evaluate(() => window.__fc.G.hall.hooks.fieldAct?.()?.run());
        await page.locator('.ls-ck').waitFor({ state: 'visible', timeout: 5000 });
        shots.add('kitchen'); await page.waitForTimeout(400); await fits('kitchen'); await shot('05-kitchen');
        const f0 = await page.evaluate(() => window.__fc.G.state.match.state.p.hero.g.f);
        await page.locator('.ls-ck .fc-redbtn').nth(1).tap();
        // わざと失敗：つまみ → 火 → スプーンでこっそり一口 → 焦げた鍋と煙（約 1.6 秒後にエンジンへ）
        await page.waitForTimeout(800); await shot('05-kitchen-sneak');
        await page.waitForTimeout(1300); await shot('05-kitchen-fail');
        const r = await page.evaluate(() => { const st = window.__fc.G.state.match.state; const g = st.teams[st.p.hero.team]; return { meal: g.meal, sneak: g.sneak, f: st.p.hero.g.f }; });
        if (r.meal !== 'fail' || !r.sneak || r.f <= f0) throw Error('kitchen sabotage did not apply ' + JSON.stringify({ f0, ...r }));
        continue;
      }
      if (s.ls.phase === 'next' && !(await snap()).top && s.ls.stage <= 2 && !shots.has('wc' + s.ls.stage)) {
        // トイレ：左の壁（キッチンの下）の入口で行動ボタン「入る」。入ったのは全員に見える
        shots.add('wc' + s.ls.stage);
        await enterDoor(2, 12, 'ArrowLeft', '.ls-wc-room');
        await page.locator('.ls-wc-room').waitFor({ state: 'visible', timeout: 5000 });
        await page.waitForTimeout(700); await fits('wc'); await shot('05-wc');
        if (await page.locator('.ls-wc-red:enabled').count()) { await page.locator('.ls-wc-red').tap(); await page.waitForTimeout(200); await shot('05-wc-sneak'); }
        await tap(/^出る$/);
        await page.locator('.ls-wc-room').waitFor({ state: 'detached', timeout: 3000 });
        await page.waitForTimeout(600);
        const seen = await page.evaluate(() => { const st = window.__fc.G.state.match.state; return st.events[st.p.hero.team].some((e) => e.kind === 'toilet' && e.who === 'hero' && e.stage === st.stage); });
        if (!seen) throw Error('toilet visit not recorded ' + JSON.stringify(await page.evaluate(() => { const st = window.__fc.G.state.match.state; const p = st.p.hero; return { next: p.next, wc: p.wc, phase: st.phase, stage: st.stage, ev: st.events[p.team].filter((e) => e.stage === st.stage).map((e) => e.kind + ':' + e.who) }; })));
        continue;
      }
      // 寝室：ステージ3は主人公が外されて足元へ（疑いをまく）、ステージ4は外された仲間が主人公たちの足元へ（状態を直接そろえる）
      if (s.ls.phase === 'sleep' && s.ls.hero.alive && (s.ls.stage === 3 || s.ls.stage === 4) && !shots.has('visit' + s.ls.stage)) {
        const room = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
        if (room !== 'ls_bed') { await tick(10); continue; }
        shots.add('visit' + s.ls.stage);
        const stage = s.ls.stage;
        const ok = await page.evaluate((stage) => {
          const m = window.__fc.G.state.match.state; const g = m.teams[m.p.hero.team];
          const mates = g.ids.filter((id) => id !== 'hero' && m.p[id].alive);
          if (mates.length < 2) return false;
          const [x, y] = mates;
          g.bedAsks = [];
          for (const id of g.ids) Object.assign(m.p[id], { bed: undefined, leftOut: undefined, visited: undefined });
          if (stage === 3) { g.beds = [{ good: true, people: [x, y] }]; m.p[x].bed = 0; m.p[y].bed = 0; m.p.hero.bed = -1; m.p.hero.leftOut = true; }
          else { g.beds = [{ good: true, people: ['hero', x] }]; m.p.hero.bed = 0; m.p[x].bed = 0; m.p[y].bed = -1; m.p[y].leftOut = true; }
          return true;
        }, stage);
        if (!ok) continue;
        if (stage === 3) {
          // 12-25：横になった後の一言は押すまで残る。読み終わってから、行くか聞かれる
          for (let k = 0; k < 40 && !(await page.getByRole('button', { name: /^疑いをまく/ }).count()); k++) { await page.locator('.ls-night-veil').click({ timeout: 400 }).catch(() => {}); await page.waitForTimeout(250); }
          await page.getByRole('button', { name: /^疑いをまく/ }).first().waitFor({ timeout: 8000 });
          await page.waitForTimeout(700); // 開いてすぐの押し間違いよけが切れるまで
          await shot('08-3-visit-ask');
          await tap(/^疑いをまく/, false);
          const seen = () => page.evaluate(() => { const m = window.__fc.G.state.match.state; return m.events[m.p.hero.team].some((e) => e.kind === 'visit' && e.who === 'hero' && e.n === 2); });
          let v = false;
          for (let k = 0; k < 60 && !v; k++) { await page.waitForTimeout(150); v = await seen(); }
          await page.waitForTimeout(250);
          await shot('08-3-visit-said');
          if (!v) throw Error('hero visit not recorded');
        } else {
          let said = false;
          for (let k = 0; k < 200 && !said; k++) { await page.waitForTimeout(150); if (await page.locator('.ls-night-tip.on').count()) await page.locator('.ls-night-veil').click({ timeout: 400 }).catch(() => {}); said = await page.evaluate((st) => { const m = window.__fc.G.state.match.state; return m.events[m.p.hero.team].some((e) => e.kind === 'visit' && e.stage === st); }, stage); }
          await page.waitForTimeout(250);
          await shot('08-4-visit-npc');
          if (!said) throw Error('npc visit not recorded');
        }
        continue;
      }
      // 夜中の徘徊（12-14 本人）：ステージ1、横になる前に寝室の出口から共用部屋へ出て、こっそり口にして戻る（寝ないと朝にならない）
      if (s.ls.phase === 'sleep' && s.ls.hero.alive && s.ls.stage === 1 && !shots.has('nightout')) {
        const room = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
        if (room !== 'ls_bed') { await tick(10); continue; }
        shots.add('nightout');
        await setPos(6, 5); await page.waitForTimeout(300); await walk('ArrowDown', 1000);
        if ((await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room)) !== 'ls_bed') throw Error('night: left the bedroom just by walking');
        await shot('08-1-bed-exit'); await pressAct('外へ出る'); await page.waitForTimeout(900);
        if ((await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room)) !== 'ls_common') throw Error('night: could not leave the bedroom');
        await shot('08-1-night-common');
        await tick(60);
        if ((await snap()).ls.phase !== 'sleep') throw Error('night ended while the hero was out');
        const ate = await page.evaluate(() => { const p = window.__fc.G.state.match.state.p.hero; const it = p.bag.water > 0 ? 'water' : p.bag.bread > 0 ? 'bread' : null; if (!it) return 'none'; const eat = { water: 0, bread: 0, can: 0, kairo: 0, cook: 0, coat1: 0, coat2: 0, blanket: 0, heater: 0, spoiled: 0 }; eat[it] = 1; const b = p.bag[it]; window.__fcSubmit({ t: 'nightSnack', eat }); return window.__fc.G.state.match.state.p.hero.bag[it] < b ? 'ok' : 'fail'; });
        if (ate === 'fail') throw Error('night snack failed');
        await setPos(17, 7); await page.waitForTimeout(300); await walk('ArrowRight', 700); await pressAct('入る'); await page.waitForTimeout(900);
        if ((await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room)) !== 'ls_bed') throw Error('night: could not return to the bedroom');
        continue;
      }
      // 寝室（12-14 極寒）：ステージ1は先に横になって寝たふりの話、ステージ2は寝ている仲間に「一緒に寝たい」、それ以降は自動
      if (s.ls.phase === 'sleep' && s.ls.hero.alive && s.ls.stage <= 2) {
        const st = await page.evaluate(() => { const m = window.__fc.G.state.match.state; const g = m.teams[m.p.hero.team]; return { bed: m.p.hero.bed, beds: g.beds.map((b) => b.people), asks: (g.bedAsks || []).map((x) => x.from + '>' + x.to), room: window.__fc.G.state.actors.hero.pos.room }; });
        if (st.room !== 'ls_bed') { await tick(10); continue; }
        if (!shots.has('bedroom' + s.ls.stage)) { shots.add('bedroom' + s.ls.stage); await page.waitForTimeout(500); await fits('bedroom'); await shot(`08-${s.ls.stage}-bedroom`); console.log('beds', JSON.stringify(st)); }
        if (st.bed === undefined && !st.asks.some((x) => x.startsWith('hero>'))) {
          if (s.ls.stage === 1) {
            const free = st.beds.findIndex((p) => p.length === 0);
            await page.evaluate((i) => window.__lsBed(i), shots.has('lie1') ? -1 : free); shots.add('lie1'); await page.waitForTimeout(400);
            const feign = await page.locator('.ls-wall').isVisible().catch(() => false);
            if (feign) { for (let k = 0; k < 3; k++) { await tick(40); await page.waitForTimeout(1500); } shots.add('feign'); await shot('08-1-feign'); await tap(/^目を閉じる$/, false); }
            await shot('08-1-lying');
          } else if (shots.has('bedask' + s.ls.stage)) {
            // 12-14：夜は主人公が寝るまで終わらない。断られた後は床で寝る
            await page.evaluate(() => window.__lsBed(-1)); await page.waitForTimeout(400);
          } else {
            const occ = st.beds.findIndex((p) => p.length === 1);
            if (occ < 0) { await tick(20); if ((await snap()).ls.phase === 'sleep' && st.beds.every((p) => p.length === 0)) continue; }
            const i = occ >= 0 ? occ : st.beds.findIndex((p) => p.length === 0);
            await page.evaluate((i) => window.__lsBed(i), i); await page.waitForTimeout(400); shots.add('bedask'); shots.add('bedask' + s.ls.stage); await shot(`08-${s.ls.stage}-ask`);
          }
          continue;
        }
        await tick(20); continue;
      }
      // 次の部屋へは歩いて（自動の手で「次へ」を出すと、トイレの確認の前に進んでしまう）
      // 食事も自動の手では食べない：見てから押すまでの間に食事の画面が開くと、裏で食べ終えて画面だけが残り、そこで止まっていた（上の食事の所で押す）
      const moved = s.ls.phase === 'next' || (s.ls.phase === 'sleep' && s.ls.stage <= 2) ? false : await page.evaluate(() => (['meal', 'next'].includes(window.__fc.G.state.match?.state?.phase) || !window.__fcAuto ? false : window.__fcAuto()));
      if (!moved) await tick(30);
      if (s.ls.phase === 'next' && !(await snap()).top) { await setPos(17, 7); await page.waitForTimeout(300); await walk('ArrowRight', 600); if ((await snap()).ls.phase !== 'next') throw Error('entered the bedroom just by walking'); if (!shots.has('beddoor')) { shots.add('beddoor'); await page.waitForTimeout(500); await shot('05-bed-door'); } await pressAct('入る'); await page.waitForTimeout(800); }
    }
    s = await snap();
    if (s.ls && s.ls.phase !== 'done') {
      for (let k = 0; k < 900 && (await snap()).ls?.phase !== 'done'; k++) {
        const top = (await snap()).top;
        if (await scene(top)) continue;
        if (top === 'lsBoard') await page.keyboard.press('Escape');
        await page.evaluate(() => window.__lsSkip?.());
        if (!(await auto())) await tick(30);
      }
    }
    if (process.env.LAST) {
      s = await snap(); if (s.ls.phase !== 'done' || !s.ls.hero.alive) throw Error('LAST: hero should reach the end alive ' + JSON.stringify(s.ls));
      if (s.top !== 'lsNight' || s.pos.room !== 'ls_bed') throw Error('LAST: the last night was cut ' + JSON.stringify(s));
      const n0 = nightTaps; for (let k = 0; k < 30 && (await snap()).top === 'lsNight'; k++) await scene('lsNight');
      console.log('last night lines read', nightTaps - n0); // 最後の夜は「明日はもっと寒いのか」の独り言を出さない（この夜を越えれば終わり）。弱っている人・2人で寝る人がいない夜は、言う事が無いので静かなまま進む
      const quiet = await page.evaluate(() => { const m = window.__fc.G.state.match.state, g = m.teams[m.p.hero.team], mates = g.ids.filter((id) => id !== 'hero' && m.p[id].alive); return mates.every((id) => Math.min(m.p[id].g.w, m.p[id].g.f, m.p[id].g.t, m.p[id].g.r) >= 25) && !(g.lastNight?.beds ?? []).some((x) => x.people.length >= 2); });
      if (nightTaps === n0 && !quiet) throw Error('LAST: no line was read on the last night');
      for (let k = 0; k < 6 && (await snap()).top === 'lsWall'; k++) await scene('lsWall');
      await page.waitForFunction(() => window.__scenes.lsGain || window.__scenes.lsFinale, null, { timeout: 15000 });
    }
    for (let k = 0; k < 40; k++) { const top = (await snap()).top; if (!(await scene(top))) { if (k > 2) break; await page.waitForTimeout(400); } }
    const shown = await page.evaluate(() => window.__scenes); for (const need of ['lsGain', 'lsStage', 'lsFinale']) if (!seen[need] && !shown[need]) throw Error('scene never shown: ' + need);
    s = await snap();
    await page.waitForTimeout(800);
    await shot('09-end');
    if (s.ls && s.ls.phase !== 'done') throw Error('match did not finish ' + JSON.stringify(s.ls));
    if (errors.length) throw Error(errors.join('\n'));
    for (const need of ['wc1', 'bedroom1', 'bedroom2']) if (!shots.has(need)) throw Error('stage-2 check skipped: ' + need);
    if (!nightTaps) throw Error('no bedroom line waited for a tap');
    console.log(JSON.stringify({ nightTaps, viewport: page.viewportSize(), stage: s.ls?.stage, heroAlive: s.ls?.hero?.alive, shots: [...shots], errors: errors.length }));
  } catch (e) {
    await shot('ERROR'); console.error(JSON.stringify(await snap().catch(() => null))); throw e;
  } finally { await browser.close(); }
})().catch((e) => { console.error(e); process.exitCode = 1; });
