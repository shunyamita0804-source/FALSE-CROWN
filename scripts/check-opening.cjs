// オープニングと到着の確認（2026-12-03 本人 OK の台本 v1、2026-12-10 主人公だけ・玄関から自分で歩く形に）。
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
  const job = page.getByRole('button', { name: /^大学生$/ });
  for (let i = 0; i < 20 && !(await job.count()); i++) await page.waitForTimeout(300);
  check('職業が決まっていなければ、最初に職業を選べる', (await job.count()) > 0);
  await page.waitForTimeout(300); await shot('op_2b_job');
  await job.tap(); await page.waitForTimeout(400);
  const choice = page.getByRole('button', { name: /どこまでやれるか/ });
  check('招待状のあとに参加の理由を選べる', await advance(async () => (await choice.count()) > 0), JSON.stringify(seen.slice(0, 6)));
  const inv = seen.find((l) => l[1].includes('ご招待'));
  // 招待状の文（12-10 から人数・日数は書かない）。12-18 本人：宛名は左上・本文はまん中・右下に「FALSE CROWN スタッフより」（ふりがな付き）
  check('招待状の文に主人公の名前と差出人が入る', !!inv && inv[1].startsWith(`${heroName}様`) && inv[1].includes('十億円') && /FALSE CROWN[\s\S]*スタッフより$/.test(inv[1]), inv && inv[1]);
  await shot('op_2_choice');
  await choice.tap(); await page.waitForTimeout(400);
  const inArrival = async () => (await ev(() => !!window.__fc.G.arrival));
  check('主人公の場面と到着の朝のあと、到着の場面になる', await advance(inArrival, 120), seen.length + ' lines');
  const names = [...new Set(seen.map((l) => l[0]))];
  check('3 人と脇役の場面は出ない（主人公だけ）', !['ロザリー', 'ダニー', 'エミリー', 'マネージャー', '後輩芸人', '友達', '監督'].some((n) => names.includes(n)), names.join(','));
  const bgs = [...new Set(seen.map((l) => l[3]).filter(Boolean))];
  const roomBgs = female ? ['op_work_student', 'op_hero_room_f_student', 'op_invitation_f'] : ['op_work_student', 'op_hero_room_m_student', 'op_invitation_m'];
  check('大学の場面 → 職業の小物の部屋・性別の招待状', roomBgs.every((b) => bgs.includes(b)) && bgs.indexOf(roomBgs[0]) < bgs.indexOf(roomBgs[1]), bgs.join(','));
  check('封筒の一枚絵は出ず、到着の朝で終わる', !bgs.some((b) => ['op_studio', 'op_stage', 'op_greenroom', 'op_cafe', 'op_city_night'].includes(b)) && bgs[bgs.length - 1] === 'op_arrival_morning', bgs.join(','));
  check('管理人の一言（ほかの皆様はもうお揃い）', seen.some((l) => l[0] === '管理人' && l[1].includes('お揃い')));
  check('名前の差し込みが残っていない', seen.every((l) => !/\{/.test(l[1])), seen.filter((l) => /\{/.test(l[1])).map((l) => l[1]).join(' / '));
  check('職業の場面の台詞が出る（ゼミの友達）', seen.some((l) => l[0] === 'ゼミの友達') && seen.some((l) => l[1].includes('説明会')), '');
  // 到着（2026-12-10）：扉の音 → 正面玄関の前から一歩入る → 扉が閉まって操作できる
  const S = () => ev(() => { const G = window.__fc.G; const s = G.state; const h = s.actors.hero.pos; return { room: h.room, x: h.x, y: h.y, dir: h.dir, active: G.fieldActive, arrival: G.arrival, guide: G.guide && G.guide.to, hint: document.querySelector('.arrival-hint-box')?.textContent || '', npcs: Object.values(s.actors).filter((a) => a.id !== 'hero').map((a) => a.pos.room), plate: window.__fc.field().actors?.size, fade: document.getElementById('fade')?.classList.contains('on') }; });
  let st = await S();
  // 扉の外の光が差した所（暗転が明けた直後）
  for (let i = 0; i < 30 && (await S()).fade; i++) await page.waitForTimeout(80);
  // 正面玄関の開き方（2026-12-10 納品の絵）：閉（主人公はまだ描かない）→ 半開き → 全開（光）→ 主人公が入る → 半開き → 閉
  const D = () => ev(() => { const f = window.__fc.field(); const d = f.frontDoorImg; const l = f.frontLightImg; return { door: d && d.active && d.visible ? d.texture.key.split('_').pop() : 'closed', hidden: window.__fc.G.heroHidden, light: l && l.active ? +l.alpha.toFixed(2) : 0, active: window.__fc.G.fieldActive, ready: !!f.frontDoorReady() }; });
  const doorSeq = [];
  let shotClosed = false, shotOpen = false, shotClosing = false;
  for (let i = 0; i < 160; i++) {
    const d = await D();
    const last = doorSeq[doorSeq.length - 1];
    if (!last || last.door !== d.door || last.hidden !== d.hidden) doorSeq.push(d);
    if (!shotClosed && d.door === 'closed' && d.hidden) { shotClosed = true; await shot('op_3a0_door_closed'); }
    if (!shotOpen && d.door === 'open' && d.light > 0.6) { shotOpen = true; await shot('op_3a_door'); }
    if (!shotClosing && d.door === 'half' && doorSeq.some((x) => x.door === 'open')) { shotClosing = true; await shot('op_3a2_door_closing'); }
    if (d.active) break;
    await page.waitForTimeout(40);
  }
  const seqTxt = doorSeq.map((d) => `${d.door}${d.hidden ? '(外)' : ''}`).join('→');
  check('開いた扉の絵が読めている', doorSeq.every((d) => d.ready), seqTxt);
  check('正面玄関：閉（主人公はまだ外）→ 半開き → 全開 → 半開き → 閉', /^closed\(外\)→half\(外\)→open\(外\)→open→half→closed$/.test(seqTxt), seqTxt);
  check('全開の間は床に朝の光が差す', shotOpen, JSON.stringify(doorSeq));
  st = await S();
  for (let i = 0; i < 40 && !st.active; i++) { await page.waitForTimeout(150); st = await S(); }
  const dEnd = await D();
  check('扉が閉まったら光は消えている', dEnd.light < 0.05 && dEnd.door === 'closed', JSON.stringify(dEnd));
  const t0 = Date.now();
  await page.waitForTimeout(200); st = await S();
  check('扉が閉まったあと、玄関ホールで操作できる', st.active && st.room === 'entrance_side', JSON.stringify(st));
  check('入ってきた正面玄関の前から一歩入った所', st.x === 3 && st.y === 9, `${st.x},${st.y}`);
  check('玄関ホールとリビングは無人（参加者は全員ゲームホール）', st.npcs.every((r) => r === 'main_arena'), [...new Set(st.npcs)].join(','));
  check('パッドの案内が出る', /パッド|方向キー/.test(st.hint), st.hint);
  check('選んだ理由・職業が残る', (await ev(() => [window.__fc.G.state.flags.heroMotive, window.__fc.G.state.flags.heroJob].join(','))) === 'test,student');
  await page.waitForTimeout(600); await shot('op_3b_pad');
  // キーで歩く（パッドの代わり。歩く処理は同じ）
  const walk = async (key, until, max = 40) => {
    await page.keyboard.down(key);
    for (let i = 0; i < max; i++) { await page.waitForTimeout(90); const p = await S(); if (until(p)) break; }
    await page.keyboard.up(key); await page.waitForTimeout(250);
  };
  await walk('ArrowRight', (p) => p.x >= 7);
  st = await S();
  check('3 マス歩くと「調べる」の案内に変わる', /調べ/.test(st.hint), st.hint);
  // 芳名帳を調べる前に上の扉から出ようとすると止める
  await walk('ArrowRight', (p) => p.x >= 17);
  await walk('ArrowUp', (p) => p.y <= 8);
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(700); await page.keyboard.up('ArrowUp'); await page.waitForTimeout(300);
  st = await S();
  const toast1 = await page.locator('.toast').allInnerTexts().catch(() => []);
  check('芳名帳の前は玄関ホールから出られない（先に調べよう）', st.room === 'entrance_side' && toast1.join('').includes('光っている台'), toast1.join('|'));
  await walk('ArrowRight', (p) => p.x >= 25);
  st = await S();
  const tgt = await ev(() => { const t = window.__fc.field().target; return t && t.kind === 'inspect' ? t.ins.id : (t && t.kind); });
  check('光っている台の前に立つと、調べる対象になる', tgt === 'entrance_guestbook', `${tgt} @${st.x},${st.y}`);
  check('行動ボタンが光る', await ev(() => document.body.classList.contains('fc-hint-act-on')));
  await shot('op_3c_guestbook');
  await page.keyboard.down('KeyZ'); await page.waitForTimeout(120); await page.keyboard.up('KeyZ'); await page.waitForTimeout(600);
  const book = [];
  for (let i = 0; i < 8 && (await page.locator('.dlg-box').count()); i++) { book.push((await page.locator('.dlg-text').innerText()).trim()); if (i === 0) await shot('op_3d_sign'); await page.locator('.dlg-box').first().click(); await page.waitForTimeout(350); }
  check('芳名帳：12人分のうち11人分が埋まっている', book.some((x) => x.includes('12人分') && x.includes('11人分')), book.join(' / '));
  await page.waitForTimeout(300);
  st = await S();
  check('名前を書くとゲームホールへの矢印', st.guide === 'main_arena' && !st.hint, JSON.stringify(st));
  check('芳名帳の光が消える', !(await ev(() => window.__fc.G.state.flags.arrivalGlow)));
  await shot('op_3e_arrow');
  // ほかの扉・物は寄り道できない。上の扉からリビングへ
  await walk('ArrowLeft', (p) => p.x <= 18);
  await walk('ArrowUp', (p) => p.room !== 'entrance_side', 30);
  for (let i = 0; i < 10 && (await S()).fade; i++) await page.waitForTimeout(150);
  st = await S();
  check('上の扉からリビングへ（無人）', st.room === 'dining', st.room);
  await page.waitForTimeout(400); await shot('op_3f_living');
  // リビング：ゲームホールの扉（左上）まで。ここは道を引いて歩かせる（家具をよけるため）
  await ev(() => { const s = window.__fc.G.state; window.__fc.sim.setPathTo(s, s.actors.hero, 5, 6); });
  for (let i = 0; i < 80; i++) { await page.waitForTimeout(100); const p = await S(); if (p.x === 5 && p.y === 6) break; }
  await page.keyboard.down('ArrowUp'); await page.waitForTimeout(600); await page.keyboard.up('ArrowUp');
  for (let i = 0; i < 20 && (await S()).room !== 'main_arena'; i++) await page.waitForTimeout(150);
  const secs = (Date.now() - t0) / 1000;
  st = await S();
  check('ゲームホールに着く', st.room === 'main_arena', st.room);
  console.log(`     操作できてからホールまで ${secs.toFixed(1)} 秒（確認用の動かし方。芳名帳の台詞を読む時間を含む）`);
  // ホール：全員がそろっていて、名札は ？？？。主人公は輪の空いた所へ歩いて入る
  await page.waitForTimeout(1600);
  const labels = await ev(() => [...window.__fc.field().actors.entries()].filter(([id]) => id !== 'hero').map(([, v]) => v.label.text));
  check('ホールに全員（11人）、名札は ？？？', labels.length === 11 && labels.every((x) => x === '？？？'), labels.join(','));
  check('ホールでは操作を止める', !(await S()).active);
  await shot('op_4_hall');
  let call = '';
  for (let i = 0; i < 30 && !call.includes('開会式を始めます'); i++) {
    await page.waitForTimeout(250);
    if (await page.locator('.dlg-box').count()) { call = (await page.locator('.dlg-text').innerText().catch(() => '')).trim(); if (!call.includes('開会式')) { if (call.includes('知らない顔')) await shot('op_4b_meet'); await page.locator('.dlg-box').first().click(); } }
  }
  check('開会式の呼び出し', call.includes('開会式を始めます'), call);
  await page.locator('.dlg-box').click();
  await page.waitForTimeout(2600);
  check('開会式が始まる（開会式の曲）', (await ev(() => window.__fc.Sound.bgmId)) === 'opening', String(await ev(() => window.__fc.Sound.bgmId)));
  check('開会式の画面が出て、暗転が明けている', (await page.locator('.cer-say').count()) > 0 && !(await ev(() => document.getElementById('fade')?.classList.contains('on'))));
  check('到着の場面が終わっている', !(await inArrival()) && !(await ev(() => window.__fc.G.state.flags.arrivalWalk)));
  await shot('op_5_ceremony');
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  if (out) require('fs').writeFileSync(`${out}/op_lines.json`, JSON.stringify(seen, null, 1));
  await browser.close();
  console.log(res.every(Boolean) ? 'ALL OK' : 'SOME FAILED');
  process.exit(res.every(Boolean) ? 0 : 1);
})();
