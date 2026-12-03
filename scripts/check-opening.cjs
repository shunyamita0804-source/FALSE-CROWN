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
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^オープニングから/ }).tap(); await page.waitForTimeout(1500);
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
  const choice = page.getByRole('button', { name: /どこまでやれるか/ });
  check('招待状のあとに参加の理由を選べる', await advance(async () => (await choice.count()) > 0), JSON.stringify(seen.slice(0, 6)));
  const inv = seen.find((l) => l[1].includes('ご招待'));
  check('招待状の文に主人公の名前・人数・日数が入る', !!inv && inv[1].includes('アレックス') && inv[1].includes('12人') && inv[1].includes('11日間'), inv && inv[1]);
  await shot('op_2_choice');
  await choice.tap(); await page.waitForTimeout(400);
  const inArrival = async () => (await ev(() => !!window.__fc.G.arrival));
  check('3 人の場面のあと、玄関ホールを歩ける', await advance(inArrival, 120), seen.length + ' lines');
  const names = [...new Set(seen.map((l) => l[0]))];
  check('3 人と脇役が話す', ['ロザリー', 'ダニー', 'エミリー', 'マネージャー', '後輩芸人', '友達', '監督', '管理人'].every((n) => names.includes(n)), names.join(','));
  const ops = [...new Set(seen.map((l) => (l[2].match(/opening\/(OP\d+)/) || [])[1]).filter(Boolean))];
  check('台詞ごとの声が鳴る（場面の 21 本。玄関ホールの 3 本は別）', ops.length === 21, ops.join(','));
  const bgs = [...new Set(seen.map((l) => l[3]).filter(Boolean))];
  check('8 枚の背景・一枚絵が出る', ['op_hero_room', 'op_invitation', 'op_studio', 'op_stage', 'op_greenroom', 'op_cafe', 'op_city_night', 'op_arrival_morning'].every((b) => bgs.includes(b)), bgs.join(','));
  const extraArt = [...new Set(seen.map((l) => l[4]).filter((x) => /^op_/.test(x)))];
  check('脇役 3 人の立ち絵が表情どおりに出る', ['op_manager/portrait_normal', 'op_manager/portrait_wary', 'op_kouhai/portrait_smile', 'op_kouhai/portrait_normal', 'op_friend/portrait_smile', 'op_friend/portrait_normal'].every((x) => extraArt.includes(x)), extraArt.join(','));
  check('名前の差し込みが残っていない', seen.every((l) => !/\{/.test(l[1])), seen.filter((l) => /\{/.test(l[1])).map((l) => l[1]).join(' / '));
  await page.waitForTimeout(800);
  const st = await ev(() => { const s = window.__fc.G.state; return { room: s.actors.hero.pos.room, phase: s.phase, motive: s.flags.heroMotive, npcs: Object.values(s.actors).filter((a) => a.id !== 'hero').map((a) => a.pos.room) }; });
  check('主人公と参加者が玄関ホールにいる', st.room === 'entrance_side' && st.npcs.every((r) => r === 'entrance_side'), JSON.stringify(st));
  check('選んだ理由が残る', st.motive === 'test', String(st.motive));
  const labels = await ev(() => [...window.__fc.field().actors.values()].map((v) => [v.id, v.label.text]));
  const shown = labels.filter((l) => l[0] !== 'hero');
  check('名札は 3 人だけ名前、ほかは ？？？', shown.every(([id, n]) => (['npc_11_kisaragi', 'npc_07_tachibana', 'npc_09_asahina'].includes(id) ? n !== '？？？' : n === '？？？')), JSON.stringify(shown));
  await shot('op_3_arrival');
  // ダニーに話しかける（隣へ置いて向き合わせる）
  await ev(() => { const s = window.__fc.G.state; const d = s.actors.npc_07_tachibana; window.__fc.sim.placeIn(s, 'hero', 'entrance_side', { x: d.pos.x - 1, y: d.pos.y }); s.actors.hero.pos.dir = 'right'; window.__fc.G.interact({ kind: 'npc', id: 'npc_07_tachibana' }); });
  await page.waitForTimeout(500);
  const dl = (await page.locator('.dlg-text').innerText().catch(() => '')).trim();
  check('ダニーの到着の一言（声付き）', dl.includes('緊張してる') && /opening\/OP12/.test(String(await ev(() => window.__fc.Sound.lastVoice))), dl);
  await shot('op_4_danny');
  await page.locator('.dlg-box').click(); await page.waitForTimeout(400);
  // 名前の伏せた人に話しかけると、会話の名札も ？？？
  const other = await ev(() => Object.keys(window.__fc.G.state.actors).find((x) => x !== 'hero' && !['npc_11_kisaragi', 'npc_07_tachibana', 'npc_09_asahina'].includes(x)));
  await ev((id) => window.__fc.G.interact({ kind: 'npc', id }), other); await page.waitForTimeout(500);
  const on = (await page.locator('.dlg-name').innerText().catch(() => '')).trim();
  check('名前を知らない人の会話の名札は ？？？', on === '？？？', on);
  await page.locator('.dlg-box').click(); await page.waitForTimeout(400);
  // 正面玄関からは出られない、上の扉で開会式へ
  const doors = await ev(() => window.__fc.rooms.entrance_side.doors.map((d) => d.id));
  await ev(() => { const d = window.__fc.rooms.entrance_side.doors.find((x) => x.id === 'to_living'); window.__fc.G.interact({ kind: 'door', door: d }, true); });
  await page.waitForTimeout(600);
  const call = (await page.locator('.dlg-text').innerText().catch(() => '')).trim();
  check('上の扉で開会式の呼び出し', call.includes('開会式が始まります'), call + ' ' + doors.join(','));
  await page.locator('.dlg-box').click(); await page.waitForTimeout(1500);
  check('開会式が始まる（開会式の曲）', (await ev(() => window.__fc.Sound.bgmId)) === 'opening', String(await ev(() => window.__fc.Sound.bgmId)));
  check('到着の場面が終わっている', !(await inArrival()));
  await shot('op_5_ceremony');
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  if (out) require('fs').writeFileSync(`${out}/op_lines.json`, JSON.stringify(seen, null, 1));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
