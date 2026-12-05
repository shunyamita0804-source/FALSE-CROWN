// オープニングと玄関ホールの到着の確認（2026-12-03 本人 OK の台本 v1）。
// npm run build の後に sh scripts/with-preview.sh node scripts/check-opening.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const ev = (f, a) => page.evaluate(f, a);
  const shot = async (n) => { if (out) await page.screenshot({ path: `${out}/${n}.png` }); };
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  // HERO_F=1 で女性の主人公（部屋・招待状の寄りが女性版、職業を選んだ後は机に美容師の小物）
  const female = process.env.HERO_F === '1';
  await ev((g) => localStorage.setItem('fc.devGender', g), female ? 'f' : 'm');
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^オープニングから/ }).tap(); await page.waitForTimeout(1500);
  const heroName = await ev(() => window.__fc.G.state.hero.name);
  const cast = await ev(() => Object.keys(window.__fc.G.state.actors));
  check('冒頭の 3 人が今回の顔ぶれにいる', ['npc_11_kisaragi', 'npc_07_tachibana', 'npc_09_asahina'].every((x) => cast.includes(x)), cast.join(','));
  // 台詞を送りながら、出た台詞を記録する
  const seen = [];
  const shotBg = new Set();
  const advance = async (until, max = 80) => {
    for (let i = 0; i < max; i++) {
      if (await until()) return true;
      const box = page.locator('.dlg-box');
      if (await box.count()) {
        const name = (await page.locator('.dlg-name').innerText().catch(() => '')).trim();
        const txt = (await page.locator('.dlg-text').innerText().catch(() => '')).trim();
        if (!seen.length || seen[seen.length - 1][1] !== txt) {
          await page.waitForTimeout(150);
          // 背景（会話の後ろ・一枚絵）と立ち絵の絵の名前も記録する
          const art = await ev(() => {
            const pick = (sel) => { const e = [...document.querySelectorAll(sel)].pop(); const m = e && getComputedStyle(e).backgroundImage.match(/\/([^/]+)\.(?:png|webp|jpg)/); return m ? m[1] : ''; };
            const p = document.querySelector('.dlg-portrait');
            return [pick('.dlg-screen.story-bg') || pick('.cg-back'), p && p.style.display !== 'none' ? (p.style.backgroundImage.match(/characters\/([^/]+)\/(portrait_\w+)/) || []).slice(1).join('/') : ''];
          });
          seen.push([name, txt, String(await ev(() => window.__fc.Sound.lastVoice || '')), ...art]);
          if (art[0] && !shotBg.has(art[0])) { shotBg.add(art[0]); await shot(`bg_${art[0]}`); }
        }
        if (seen.length === 1) await shot('op_1_hero');
        await box.first().click(); await page.waitForTimeout(260);
      } else await page.waitForTimeout(300);
    }
    return false;
  };
  // 職業（2026-12-04 本人：登録で選ぶ。開発者メニューで職業を決めていない時は、オープニングの最初に選ぶ。2026-12-05 職業ごとの場面）
  const job = page.getByRole('button', { name: /^美容師$/ });
  for (let i = 0; i < 20 && !(await job.count()); i++) await page.waitForTimeout(300);
  check('職業が決まっていなければ、最初に職業を選べる', (await job.count()) > 0);
  await page.waitForTimeout(300); await shot('op_2b_job');
  await job.tap(); await page.waitForTimeout(400);
  const choice = page.getByRole('button', { name: /どこまでやれるか/ });
  check('招待状のあとに参加の理由を選べる', await advance(async () => (await choice.count()) > 0), JSON.stringify(seen.slice(0, 6)));
  const inv = seen.find((l) => l[1].includes('ご招待'));
  check('招待状の文に主人公の名前・人数・日数が入る', !!inv && inv[1].includes(heroName) && inv[1].includes('12人') && inv[1].includes('11日間'), inv && inv[1]);
  await shot('op_2_choice');
  await choice.tap(); await page.waitForTimeout(400);
  const inArrival = async () => (await ev(() => !!window.__fc.G.arrival));
  check('3 人の場面のあと、玄関ホールを歩ける', await advance(inArrival, 120), seen.length + ' lines');
  const names = [...new Set(seen.map((l) => l[0]))];
  check('3 人と脇役が話す', ['ロザリー', 'ダニー', 'エミリー', 'マネージャー', '後輩芸人', '友達', '監督', '管理人'].every((n) => names.includes(n)), names.join(','));
  const ops = [...new Set(seen.map((l) => (l[2].match(/opening\/(OP\d+)/) || [])[1]).filter(Boolean))];
  check('台詞ごとの声が鳴る（場面の 21 本。玄関ホールの 3 本は別）', ops.length === 21, ops.join(','));
  const bgs = [...new Set(seen.map((l) => l[3]).filter(Boolean))];
  const roomBgs = female ? ['op_work_stylist', 'op_hero_room_f_stylist', 'op_invitation_f'] : ['op_work_stylist', 'op_hero_room_m_stylist', 'op_invitation_m'];
  check('美容室の場面 → 職業の小物の部屋・性別の招待状', roomBgs.every((b) => bgs.includes(b)) && bgs.indexOf(roomBgs[0]) < bgs.indexOf(roomBgs[1]), bgs.join(','));
  check('8 枚の背景・一枚絵が出る', [roomBgs[0], roomBgs[roomBgs.length - 1], 'op_studio', 'op_stage', 'op_greenroom', 'op_cafe', 'op_city_night', 'op_arrival_morning'].every((b) => bgs.includes(b)), bgs.join(','));
  const extraArt = [...new Set(seen.map((l) => l[4]).filter((x) => /^op_/.test(x)))];
  check('脇役 3 人の立ち絵が表情どおりに出る', ['op_manager/portrait_normal', 'op_manager/portrait_wary', 'op_kouhai/portrait_smile', 'op_kouhai/portrait_normal', 'op_friend/portrait_smile', 'op_friend/portrait_normal'].every((x) => extraArt.includes(x)), extraArt.join(','));
  check('名前の差し込みが残っていない', seen.every((l) => !/\{/.test(l[1])), seen.filter((l) => /\{/.test(l[1])).map((l) => l[1]).join(' / '));
  // 玄関ホール（2026-12-03 作り直し）：主人公ひとり、呼び出しのあと上の扉まで自動で歩いて暗転→開会式
  await page.waitForTimeout(200);
  const st = await ev(() => { const s = window.__fc.G.state; const h = s.actors.hero.pos; return { room: h.room, x: h.x, y: h.y, phase: s.phase, motive: s.flags.heroMotive, npcs: Object.values(s.actors).filter((a) => a.id !== 'hero').map((a) => a.pos.room), active: window.__fc.G.fieldActive, pillar: window.__fc.sim.collisionOf(s, 'entrance_side')[8][6] }; });
  check('玄関ホールは主人公ひとり（参加者は先に会場）', st.room === 'entrance_side' && st.npcs.every((r) => r !== 'entrance_side'), JSON.stringify(st.npcs));
  check('主人公は正面玄関の前から', st.x === 3 && st.y === 8, `${st.x},${st.y}`);
  check('操作はさせない（自動で歩く）', st.active === false);
  check('柱の側面の根元（横 6・縦 8）には立てない', st.pillar === true);
  check('選んだ理由が残る', st.motive === 'test', String(st.motive));
  check('選んだ職業が残る', (await ev(() => window.__fc.G.state.flags.heroJob)) === 'stylist');
  check('職業の場面の台詞が出る（後輩アシスタント）', seen.some((l) => l[0] === '後輩アシスタント') && seen.some((l) => l[1].includes('指名')), '');
  let call = '';
  for (let i = 0; i < 20 && !call.includes('開会式が始まります'); i++) { await page.waitForTimeout(200); call = (await page.locator('.dlg-text').innerText().catch(() => '')).trim(); }
  check('玄関で開会式の呼び出し', call.includes('開会式が始まります'), call);
  await shot('op_3_arrival');
  await page.locator('.dlg-box').click();
  const trail = [];
  let faded = false;
  for (let i = 0; i < 40 && !faded; i++) {
    await page.waitForTimeout(250);
    const p = await ev(() => { const h = window.__fc.G.state.actors.hero.pos; return [h.x, h.y, h.dir, document.getElementById('fade')?.classList.contains('on')]; });
    trail.push(p.slice(0, 2).join(','));
    if (i === 6) await shot('op_4_walk');
    faded = !!p[3];
    if (faded) check('上の扉の前まで歩いて、扉の方を向いて暗転', p[1] === 8 && p[0] >= 16 && p[0] <= 19 && p[2] === 'up', p.join(','));
  }
  check('暗転まで 10 秒以内', faded, trail.join(' '));
  await shot('op_4b_door');
  await page.waitForTimeout(1600);
  check('開会式が始まる（開会式の曲）', (await ev(() => window.__fc.Sound.bgmId)) === 'opening', String(await ev(() => window.__fc.Sound.bgmId)));
  check('開会式の画面が出て、暗転が明けている', (await page.locator('.cer-say').count()) > 0 && !(await ev(() => document.getElementById('fade')?.classList.contains('on'))));
  check('到着の場面が終わっている', !(await inArrival()));
  await shot('op_5_ceremony');
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  if (out) require('fs').writeFileSync(`${out}/op_lines.json`, JSON.stringify(seen, null, 1));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
