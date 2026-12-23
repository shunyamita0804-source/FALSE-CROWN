// 裏ゲーム 2 系統（生活棟：賢者の金庫、奈落棟：影の対戦者）の確認。npm run build の後、sh scripts/with-preview.sh node scripts/check-backgames.cjs [写真の保存先]
// 開発者メニューの「裏ゲーム 2 系統の検証」から始める。調べる所は行動ボタンと同じ処理（G.interact）で調べ、そのあとの画面はタップで進める。
// 謎の答えは大会ごとに変わる（2026-12-23）。並べる順は、画面に出た手掛かりの文から読み取る（答えをプログラムから取らない）。
const { chromium } = require('playwright');
const { newPhoneContext, offscreen } = require('./iphone.cjs');
(async () => {
  const out = process.argv[2] && process.argv[2] !== '-' ? process.argv[2] : null;
  if (out) require('fs').mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await newPhoneContext(browser);
  const page = await ctx.newPage();
  page.setDefaultTimeout(6000);
  const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  const res = []; const check = (n, ok, d = '') => { res.push(!!ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/bg_${n}.png` }); };
  const W = (ms) => page.waitForTimeout(ms);
  const S = () => page.evaluate(() => { const s = window.__fc.G.state; return { room: s.actors.hero.pos.room, pieces: s.actors.hero.pieces, flags: { ...s.flags }, claimed: [...s.claimed], bg: JSON.parse(JSON.stringify(s.backGames || null)), match: !!s.match }; });
  const st = () => page.evaluate(() => { const s = window.__fcSlot && window.__fcSlot.state; return s ? JSON.parse(JSON.stringify(s)) : null; });
  const hint = () => page.evaluate(() => window.__fcHint && window.__fcHint());
  const body = () => page.locator('body').innerText();
  const open = async (label) => {
    await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
    await page.getByText('開発者メニュー').tap(); await W(400);
    await page.getByRole('button', { name: label }).tap(); await W(2500);
  };
  const inspect = async (insId) => {
    await page.evaluate((insId) => { const { G, rooms } = window.__fc; const r = rooms[G.state.actors.hero.pos.room]; const ins = r.inspects.find((i) => i.id === insId); G.interact({ kind: 'inspect', ins }); }, insId);
    await W(500);
  };
  const tap = async (name, timeout = 8000) => { const b = page.getByRole('button', { name }); await b.last().waitFor({ timeout }); await b.last().tap(); await W(400); };
  const shut = async () => !(await page.evaluate(() => window.__fc.layer().modal));
  const advance = async (until, max = 20) => {
    for (let i = 0; i < max; i++) {
      if (await until()) return true;
      const b = page.getByRole('button', { name: /^(次へ|閉じる|OK|進む|結果へ進む)$/ });
      if (await b.count()) await b.last().tap(); else await page.touchscreen.tap(466, 200);
      await W(400);
    }
    return until();
  };
  const skipTut = async () => { const sk = page.getByRole('button', { name: /飛ばす|スキップ/ }); if (await sk.count()) { await sk.first().tap(); await W(900); } };
  const notebook = async () => { await page.getByRole('button', { name: /手帳/ }).first().tap(); await W(400); await page.getByRole('button', { name: '約束と持ち物', exact: true }).tap(); await W(300); };
  const oddTab = () => page.getByRole('button', { name: '気になること', exact: true });
  const closeBook = async () => { await page.evaluate(() => { const l = [...document.querySelectorAll('.layer')].at(-1); [...l.querySelectorAll('button')].find((b) => /閉じる/.test(b.getAttribute('aria-label') || b.innerText))?.click(); }); await W(400); };
  // 主人公を書斎の隠し本棚の前（3,6）へ（リビングの書斎の扉から入る）
  const toStudyShelf = async () => {
    await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const s = G.state; const a = s.actors.hero; const d = rooms.dining.doors.find((x) => x.id === 'to_study'); a.pos = { room: 'dining', x: d.tiles[0].x, y: d.tiles[0].y, dir: 'down' }; a.step = undefined; a.path = []; sim.enterDoor(s, a, d); });
    await W(800);
    await walkHero(3, 6, 1);
    await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'left'; });
  };
  // 着くまで歩く。部屋に入った時に NPC の出来事が始まることがある（抽選）ので、始まったら見終えてから歩き直す
  // near：目的のマスに NPC が立っている時のために、何マス手前まで着いた事にするか
  // 目的のマスが扉のマスなら、着いた時に次の部屋へ移る。そこで終わりにする
  const walkHero = async (x, y, near = 0) => {
    const from = await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room);
    for (let i = 0; i < 60; i++) {
      if (!(await shut())) {
        const sk = page.getByRole('button', { name: 'スキップ', exact: true });
        if (await sk.count()) { await sk.last().tap(); await W(400); }
        await advance(shut, 20);
      }
      const at = await page.evaluate(([x, y, from, near]) => {
        const { G, sim } = window.__fc; const a = G.state.actors.hero;
        if (a.pos.room !== from) return true;
        if (a.step || (a.path || []).length) return false;
        if (Math.abs(a.pos.x - x) + Math.abs(a.pos.y - y) <= near) return true;
        sim.setPathTo(G.state, a, x, y); return false;
      }, [x, y, from, near]);
      if (at) return;
      await W(200);
    }
    throw new Error(`(${x},${y}) に着かない：${JSON.stringify(await page.evaluate(() => window.__fc.G.state.actors.hero.pos))}`);
  };
  // 開いた本棚の奥の扉（奥の壁）まで歩き、隠し金庫室へ入り、金庫の前まで歩く
  const enterVault = async () => {
    const d = await page.evaluate(() => { const t = window.__fc.rooms.study.doors.find((x) => x.id === 'to_vault').tiles; return t[Math.floor(t.length / 2)]; });
    await walkHero(d.x, d.y);
    await page.evaluate(() => { const { G, sim, rooms } = window.__fc; const a = G.state.actors.hero; if (a.pos.room === 'study') sim.enterDoor(G.state, a, rooms.study.doors.find((x) => x.id === 'to_vault')); });
    await W(800);
    await walkHero(10, 5, 1);
    await page.evaluate(() => { window.__fc.G.state.actors.hero.pos.dir = 'up'; });
  };
  const tiles = async (xs) => { for (const x of xs) { await page.locator(`.bg-tile[data-tile="${x}"]`).first().tap(); await W(120); } };

  // ---- 生活棟：手掛かり無しの朝。手帳に欄が無い → 遊戯室の空箱を調べると欄ができる ----
  await open('DAY1 朝・遊戯室（手掛かり無し）');
  await advance(shut, 6);
  await notebook();
  check('手掛かりに気づく前は、手帳に「気になること」の欄が無い', !(await oddTab().count()));
  await closeBook();
  await inspect('game_shelf');
  await advance(shut, 6);
  await notebook();
  check('遊戯室の王冠の空箱を調べると、「気になること」の欄ができる', (await oddTab().count()) === 1);
  await oddTab().tap(); await W(300);
  const t1 = await page.locator('.panel.book').innerText();
  check('1 つ目の手掛かりと、まだほかにある旨。確かめるは押せない', /(王冠|月|星|太陽)は、いちばん前にも/.test(t1) && t1.includes('ほかにも') && await page.getByRole('button', { name: '確かめる' }).isDisabled());
  await shot('odd_one');
  await closeBook();

  // ---- 生活棟：3 つそろった状態でパズル → 本棚 → 金庫 ----
  await open('DAY2 朝・リビング（生活棟の手掛かり 3 つ）');
  await advance(shut, 6);
  await notebook(); await oddTab().tap(); await W(300);
  // 手掛かりの文から答えを組み立てる
  const SIGN = { 王冠: '♛', 月: '☾', 星: '★', 太陽: '☀' };
  const lt = await page.locator('.bg-wing').first().innerText();
  const mid = SIGN[/「(..?)は、いちばん前/.exec(lt)[1]], [, bf, bn] = /「(..?)が鳴ったら、すぐ(..?)が続く/.exec(lt), lastS = SIGN[/「(..?)は、いちばん最後/.exec(lt)[1]];
  const liveAns = [SIGN[bf], SIGN[bn], mid, lastS];
  check('手掛かりの文だけから、4 つの印の並びが組み立てられる', new Set(liveAns).size === 4 && liveAns.every(Boolean), liveAns.join(' '));
  await tiles([mid, liveAns[0], liveAns[1], lastS]);
  await tap('確かめる'); await W(300);
  check('違う並び：食い違う手掛かりに × が付く', (await page.locator('.bg-clue.miss').count()) === 1);
  await shot('odd_wrong');
  await tap('並べ直す');
  await tiles(liveAns);
  await tap('確かめる'); await W(400);
  check('正しい並び：並べ方が分かった', (await body()).includes('並べ方が分かった'));
  await shot('odd_solved');
  await advance(async () => (await page.locator('.bg-wing').count()) > 0 && !(await page.locator('.panel.dialog').count()), 4);
  let s = await S();
  check('解放（挑戦権）が記録され、報酬はまだ', s.bg.living.unlockedDay === 2 && s.bg.living.rewardDay === null && s.bg.prison.unlockedDay === null);
  await closeBook();
  // 錠は書斎の左の壁の隠し本棚（2026-11-29 談話室・書斎 完成素材）。押すと本棚が滑り、開き切ってから奥の通路で挑む
  await toStudyShelf();
  await inspect('study_hidden_shelf');
  await advance(async () => (await page.getByRole('button', { name: '押す' }).count()) > 0, 4);
  await tap('押す');
  await advance(shut, 4);
  await W(2200);
  s = await S();
  check('押すと本棚が開き切る（通路の奥に調べる所が出る）', s.flags.study_shelf_open === true);
  await enterVault();
  check('通路の奥の扉から隠し金庫室に入る', (await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room)) === 'secret_vault');
  await inspect('vault_safe');
  await advance(async () => (await page.getByRole('button', { name: '挑戦する' }).count()) > 0, 4);
  const conf = await body();
  check('挑戦の前に、時間（15 分）と報酬（逆転の鍵、1 大会に 1 本）を出す', conf.includes('15 分') && conf.includes('逆転の鍵') && conf.includes('1 大会に 1 本'));
  await shot('live_confirm');
  const p0 = s.pieces;
  await tap('挑戦する'); await W(600);
  await skipTut();
  await shot('safe_start');
  check('金庫：条件が 6 つ、メモの表が 36 マス。どれも画面の中', (await page.locator('.match .hd-clue').count()) === 6 && (await page.locator('.hd-memo-c').count()) === 36 && !(await offscreen(page, '.match .hd-clue, .hd-memo, .match .sg-key, .match .sg-ok')).length, (await offscreen(page, '.match .hd-clue, .hd-memo, .match .sg-key, .match .sg-ok')).join(' '));
  const cut = await page.evaluate(() => { const m = document.querySelector('.match-main').getBoundingClientRect(); return [...document.querySelectorAll('.match .hd-clue, .hd-memo-c, .match .sg-key, .match .sg-ok')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < m.left - 1 || r.right > m.right + 1 || r.bottom > m.bottom + 1; }).map((e) => e.className + ' ' + e.innerText); });
  check('金庫：押す物が枠で切れていない', !cut.length, cut.slice(0, 5).join(' / '));
  const cell = await page.locator('.hd-memo-c').first().boundingBox();
  check('メモのマスの大きさ', cell.width >= 36 && cell.height >= 22, `${cell.width.toFixed(0)}x${cell.height.toFixed(0)}`);
  await page.locator('.hd-memo-c').nth(8).tap(); await W(100); await page.locator('.hd-memo-c').nth(9).tap(); await W(100); await page.locator('.hd-memo-c').nth(9).tap(); await W(100);
  check('メモ：1 回で ×、2 回で ○', (await page.locator('.hd-memo-c').nth(8).innerText()) === '×' && (await page.locator('.hd-memo-c').nth(9).innerText()) === '○');
  await page.locator('.match .hd-clue').nth(2).tap(); await W(100);
  await shot('safe_memo');
  const mv = await hint();
  for (const d of mv.code) { await page.locator(`.match .sg-key[data-key="${d}"]`).tap(); await W(40); }
  await page.locator('.match .sg-ok').tap(); await W(800);
  // 前ぶれの一言（data/ending_true.json の omen）の後に、鍵の画面
  await advance(async () => (await body()).includes('古い招待状'), 6);
  check('金庫の奥の古い招待状（結末の前ぶれ）', (await body()).includes('古い招待状')); await shot('live_omen');
  await advance(async () => (await page.locator('.key-got').count()) > 0, 10);
  await shot('live_result');
  check('金庫が開き、逆転の鍵を手に入れる', (await body()).includes('「逆転の鍵」を手に入れた') && !(await offscreen(page, '.key-got')).length);
  await advance(shut, 6);
  s = await S();
  check('解いた記録が端末に残る（生活棟だけ）', JSON.stringify(await page.evaluate(() => window.__fc.G.meta.secrets)) === '["living"]');
  check('報酬受領済み。メダルは増えない', s.pieces === p0 && s.bg.living.rewardDay === 2 && s.claimed.includes('bg:living:reward'));
  s = await S();
  if (s.actors?.hero?.pos?.room !== 'secret_vault' && (await page.evaluate(() => window.__fc.G.state.actors.hero.pos.room)) !== 'secret_vault') {
    if (!s.flags.study_shelf_open) { await toStudyShelf(); await inspect('study_hidden_shelf'); await advance(shut, 4); await W(2200); }
    await enterVault();
  }
  await inspect('vault_safe');
  await advance(async () => (await page.getByRole('button', { name: '腕試しをする' }).count()) > 0, 4);
  check('2 回目は腕試し（報酬なし、時間は先に出す）', (await body()).includes('腕試し') && (await body()).includes('15 分'));
  await shot('live_practice');
  await tap('やめる');

  // ---- 奈落棟：手帳で図形を並べる → 銘板 → 第零牢 → 影の対戦者 ----
  await open('DAY3 朝・共同牢（奈落棟の手掛かり 3 つ）');
  await advance(shut, 6);
  await notebook(); await oddTab().tap(); await W(300);
  const pt = await page.locator('.bg-wing').first().innerText();
  const num = Object.fromEntries([...pt.matchAll(/([■▲●◆]) (IV|I{1,3})/g)].map((m) => [m[1], String(['I', 'II', 'III', 'IV'].indexOf(m[2]) + 1)]));
  const [, ps, pe] = /「([■▲●◆]) から始めて、([■▲●◆]) で終える/.exec(pt), [, p1, p2] = /「([■▲●◆]) は ([■▲●◆]) より先に/.exec(pt);
  const pAns = [ps, p1, p2, pe], code = pAns.map((x) => num[x]).join('');
  await tiles(pAns);
  const digits = await page.locator('.bg-slots').innerText();
  check('並べた図形の下に数字が出る', digits.replace(/\s+/g, '').includes(pAns.map((x) => x + num[x]).join('')), digits.replace(/\s+/g, ' '));
  await tap('確かめる'); await W(400);
  check('合図が分かった（手掛かりから読んだ 4 桁）', (await body()).includes(code), code);
  await shot('prison_solved');
  await advance(async () => !(await page.locator('.panel.dialog').count()), 4);
  await closeBook();
  s = await S();
  check('奈落棟は、生活棟を解かずに解放できる', s.bg.prison.unlockedDay === 3 && s.bg.living.unlockedDay === null);
  await inspect('cells_plate');
  await advance(async () => (await page.getByRole('button', { name: '回す' }).count()) > 0, 4);
  await tap('回す');
  await advance(shut, 6);
  s = await S();
  check('銘板を回すと、第零牢への道が開く', s.flags.h04_open === true && s.bg.prison.openedDay === 3);
  await shot('prison_open');
  await page.evaluate(() => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', 'cell_zero'); });
  await W(600);
  await inspect('zero_letters');
  await advance(async () => (await page.getByRole('button', { name: '挑戦する' }).count()) > 0, 4);
  const pc = await body();
  check('影の対戦者の確認：25 分、参加費なし、逆転の鍵', pc.includes('25 分') && pc.includes('参加費はありません') && pc.includes('逆転の鍵'));
  // もう一方の謎を先に解いていた時は、メダル 5 枚
  await tap(/^(やめる|戻る|キャンセル)$/);
  await page.evaluate(() => { window.__fc.G.state.reversal = { status: 'used', day: 2, wing: 'living' }; });
  await inspect('zero_letters');
  await advance(async () => (await page.getByRole('button', { name: '挑戦する' }).count()) > 0, 4);
  check('2 つ目の謎なら、報酬はメダル 5 枚と出る', (await body()).includes('5 メダル'));
  await shot('prison_confirm2');
  await tap('挑戦する'); await W(600);
  await skipTut();
  await W(800);
  const ms = await st();
  check('盤面は矢じりの配置、点は上下の端の合図のマス', ms && ms.pieces.length === 6 && (await page.locator('.pz7.h06 .pzb-cell.center').count()) === 2);
  await shot('h06_board');

  const bad = errs.filter((e) => !/favicon|Failed to load resource/.test(e));
  check('エラーが出ない', !bad.length, bad.slice(0, 3).join(' | '));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
