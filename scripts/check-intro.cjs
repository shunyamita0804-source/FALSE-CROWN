// 開会式と参加者の自己紹介の確認。npm run build の後に sh scripts/with-preview.sh node scripts/check-intro.cjs [写真の保存先]
const { chromium, devices } = require('playwright');
(async () => {
  const out = process.argv[2] || null;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const ctx = await browser.newContext({ ...devices['iPhone 13 landscape'] });
  const page = await ctx.newPage();
  const errs = []; page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); }); page.on('pageerror', (e) => errs.push(String(e)));
  const res = []; const check = (n, ok, d = '') => { res.push(ok); console.log(`${ok ? 'OK  ' : 'FAIL'} ${n} ${d}`); };
  const ev = (f) => page.evaluate(f);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  // 開会式：専用の曲
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: /^開会式から/ }).tap(); await page.waitForTimeout(1500);
  check('開会式で専用の曲（Stay the Course）が鳴る', await ev(() => window.__fc.Sound.bgmId) === 'opening', await ev(() => window.__fc.Sound.bgmId));
  if (out) await page.screenshot({ path: out + '/intro_0_ceremony.png' });
  // 説明を最後まで送る
  for (let i = 0; i < 40; i++) {
    const end = page.getByRole('button', { name: '開会式を終える' });
    if (await end.count()) { await end.tap(); break; }
    await page.getByRole('button', { name: '次へ' }).first().tap(); await page.waitForTimeout(120);
  }
  await page.waitForTimeout(600);
  const ho = (await page.locator('.layer').allInnerTexts()).join('|');
  // 開会式の後は支給品の受け取り（v0.9x〜）→ そのまま自己紹介。前の形（自己紹介の案内 →「ホールへ」）にも対応
  check('説明の後すぐ自由時間にならず、受け取りか自己紹介の案内が出る', (ho.includes('自己紹介') || ho.includes('受け取り')) && !ho.includes('正午まで自由時間'), ho.replace(/\s+/g, ' ').slice(0, 120));
  check('説明の終わりで開会式の曲を止める', await ev(() => window.__fc.Sound.bgmId) === null, String(await ev(() => window.__fc.Sound.bgmId)));
  for (let i = 0; i < 20 && !(await page.locator('.intro').count()); i++) { const b = page.getByRole('button', { name: /受け取りました|ホールへ|次へ|進む/ }); if (await b.count()) await b.first().tap().catch(() => {}); await page.waitForTimeout(400); }
  await page.waitForTimeout(800);
  // 名札：本人の頭のすぐ上にあり（横は名札の幅の半分以内、縦は頭の上 2 段以内）、上の見出しの帯に重ならない（2026-12-04 本人の指摘）
  const labels = () => ev(() => {
    const f = window.__fc.field(); const cam = f.cameras.main; const wv = cam.worldView; const cv = f.game.canvas.getBoundingClientRect();
    const sx = (x) => cv.left + ((x - wv.x) / wv.width) * cv.width, sy = (y) => cv.top + ((y - wv.y) / wv.height) * cv.height;
    const bands = [...document.querySelectorAll('.intro-top > *')].map((e) => e.getBoundingClientRect());
    const out = [];
    for (const v of f.actors.values()) {
      if (!v.label.visible || !v.label.text) continue;
      const head = v.sprite.y - v.sprite.displayHeight * v.sprite.originY; // 絵の上端（頭の上の余白を含む）
      const lw = v.label.displayWidth, lh = v.label.displayHeight;
      const l = { x: sx(v.label.x - lw / 2), y: sy(v.label.y - lh), w: (lw / wv.width) * cv.width, h: (lh / wv.height) * cv.height };
      const over = bands.filter((b) => l.x < b.right && l.x + l.w > b.left);
      // 足元まで帯に隠れている人（帯の下から入ってくる途中）は数えない。札を帯のすぐ下へ下げた人は、札が体にかかってもよい
      const onScreen = over.every((b) => sy(v.sprite.y) > b.bottom + 14) && sy(v.sprite.y) > cv.top && sx(v.sprite.x) > cv.left && sx(v.sprite.x) < cv.right;
      const under = over.some((b) => l.y < b.bottom - 1);
      const pinned = bands.some((b) => l.x < b.right + l.w && l.x + l.w > b.left - l.w && l.y >= b.bottom - 1 && l.y <= b.bottom + l.h * 2 + 2); // 左右に少しずらした札も含む // 帯の下へ下げた札（重なりよけでもう 1 段下がることがある）
      out.push({ id: v.label.text, dx: Math.abs(v.label.x - v.sprite.x) / lw, dy: (v.label.y - head) / lh, onScreen, under, pinned });
    }
    return out;
  });
  const near = (x) => x.dx <= 0.5 && x.dy > -2.2 && (x.dy < 1.6 || x.pinned) && !x.under;
  const labelOk = (ls) => ls.filter((x) => x.onScreen).every(near);
  const gl = [];
  for (let i = 0; i < 6; i++) { gl.push(...(await labels()).map((x) => ({ ...x, i }))); await page.waitForTimeout(500); }
  const badG = gl.filter((x) => x.onScreen && !near(x));
  check('集まる途中も、名札は本人の頭の上に付いてくる・上の帯に重ならない', gl.length > 20 && badG.length === 0, JSON.stringify(badG.slice(0, 4)));
  const st = () => ev(() => { const s = window.__fc.G.state; return { phase: s.phase, left: s.phaseLeft, room: s.actors.hero.pos.room, cut: !!window.__fc.G.cutscene }; });
  const venue = await ev(() => window.__fc.G.state.actors.hero.pos.room);
  const a = await st();
  check('自己紹介は中央ホールで、時計が止まっている', a.room === venue && a.cut, JSON.stringify(a));
  check('自己紹介の曲に切り替わる', await ev(() => window.__fc.Sound.bgmId) === 'introduction');
  if (out) await page.screenshot({ path: out + '/intro_1_gather.png' });
  // 全員が揃うまで待つ
  for (let i = 0; i < 40 && !(await page.locator('.intro-name').count()); i++) await page.waitForTimeout(500);
  const ring = await ev(() => { const s = window.__fc.G.state; return Object.values(s.actors).filter((x) => x.alive).map((x) => [x.id, x.pos.room, x.pos.x, x.pos.y, !!x.step]); });
  const tl = await labels();
  check('紹介が始まった時、11 人の名札が画面の中で本人の頭の上にあり、上の帯に重ならない', tl.filter((x) => x.onScreen).length === 11 && labelOk(tl), JSON.stringify(tl));
  check('12 人全員が中央ホールで立ち止まっている', ring.length === 12 && ring.every((r) => r[1] === venue && !r[4]), JSON.stringify(ring.map((r) => r.slice(2, 4))));
  const card1 = ((await page.locator('.intro-tab').innerText()) + ' | ' + (await page.locator('.intro-card').innerText())).replace(/\s+/g, ' ');
  const box = async (sel) => page.locator(sel).first().boundingBox();
  const [pb, cb, sb] = [await box('.intro-profile .intro-bust'), await box('.intro-card'), await box('.intro-top')];
  const [nb, mb, tb] = [await box('.intro-name'), await box('.intro-meta'), await box('.intro-card .intro-text')];
  // 名札（名前｜年齢 職業を 1 行）は台詞の枠の上の縁の左寄りに半分かぶせる。人物は枠の後ろから上に出る。台詞は名札の少し下から（本人の指示、2026-11-28）
  const gb = await box('.intro-tab');
  const layerOk = () => page.evaluate(() => {
    const at = (el, fx, fy) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.x + r.width * fx, r.y + r.height * fy); };
    const meta = document.querySelector('.intro-meta'); const txt = document.querySelector('.intro-card .intro-text');
    const m = at(meta, 0.95, 0.5); const t = at(txt, 0.02, 0.3);
    return !!m && !!m.closest('.intro-tab') && !!t && !!t.closest('.intro-card');
  });
  check('人物の絵・名札・台詞の文字が重ならない', pb && cb && sb && gb && (await layerOk()) && gb.y < cb.y && gb.y + gb.height > cb.y && gb.y + gb.height <= tb.y && mb.x >= nb.x + nb.width && gb.height < 60 && pb.y < cb.y - 60 && pb.y >= sb.y + sb.height, JSON.stringify([pb, nb, mb, cb, tb]));
  check('台詞の枠に絵は入れない（名前と年齢は枠の上の名札）', !(await page.locator('.intro-card .bust').count()) && (await page.locator('.intro-card .intro-tab.on').count()) === 1);
  check('話す人の名前、年齢、職業、字幕が出る', /歳/.test(card1) && card1.length > 20, card1);
  const v1 = await ev(() => window.__fc.Sound.lastVoice);
  // 改名した人の古い自己紹介（旧名を名乗る声）は鳴らさない。新しい名前で録り直した声が届いていれば鳴らす
  const fresh = await ev(() => { const id = window.__fc.G.cutscene?.speaker ?? null; return id; });
  const named = /♪/.test(card1);
  check(named ? '自己紹介の声を鳴らす' : '旧名を名乗る古い声は鳴らさない（字幕だけ）', named ? /11_intro/.test(v1) : !/11_intro/.test(v1 || ''), `${v1} ${fresh ?? ''}`);
  if (out) await page.screenshot({ path: out + '/intro_2_talk.png' });
  const b = await st();
  await page.waitForTimeout(1500);
  check('紹介の間は時計が進まない', (await st()).left === b.left);
  // 能力チャートは台詞と同時に、台詞の枠の右上（本人の指示 2026-11-30）
  { const rb = await box('.intro-radar'); const cb2 = await box('.intro-card'); const tb2 = await box('.intro-card .intro-text');
    check('能力チャートが台詞と同時に枠の右上に出る（台詞の枠にかぶらない）', !!rb && rb.x > cb2.x + cb2.width / 2 && rb.y + rb.height <= cb2.y && rb.y >= 0 && !!tb2, JSON.stringify([rb, cb2]));
    if (out) await page.screenshot({ path: out + '/intro_2b_radar.png' }); }
  // 自動では次へ進まない（押すまで待つ）
  const first = await page.locator('.intro-name b').innerText();
  await page.waitForTimeout(9000);
  check('自動では次へ進まない', (await page.locator('.intro-name b').innerText()) === first, first);
  // 画面のどこを押しても送る（台詞の枠の外、画面の上の方を押す）
  await page.mouse.click(420, 120); await page.waitForTimeout(400);
  check('画面を押すと次へ送る', (await page.locator('.intro-name b').innerText()) !== first);
  // 有名人・知っている人の紹介の後に、まわりの反応が出る
  let reacted = null;
  for (let i = 0; i < 40 && !reacted; i++) {
    if (await page.locator('.intro-card.react').count()) { reacted = ((await page.locator('.intro-tab').innerText()) + ' | ' + (await page.locator('.intro-card .intro-text').innerText())).replace(/\s+/g, ' '); break; }
    if (!(await page.locator('.intro-card.talk').count())) break;
    const meta = (await page.locator('.intro-meta').count()) ? await page.locator('.intro-meta').innerText() : '';
    if (meta.includes('あなた')) break;
    await page.locator('.intro-card.talk').tap(); await page.waitForTimeout(250);
  }
  check('まわりの反応（知っている・有名だ）が出る', !!reacted, reacted ?? '');
  if (out && reacted) await page.screenshot({ path: out + '/intro_2c_react.png' });
  check('反応の時は能力チャートを出さない', !(await page.locator('.intro-card.react .intro-radar').count()));
  check('反応に見出し（まわりの反応）を出さない', !(await page.locator('.intro-card.react .intro-meta').count()));
  check('有名・ちょっと有名の印を出さない', !(await page.locator('.intro-fame').count()));
  // 全員分を送って、主人公（最後）は声なし
  let heroSeen = false;
  let overlapOk = 0;
  let reacts = 0, reactFit = 0, reactShot = 0;
  for (let i = 0; i < 90; i++) {
    if (!(await page.locator('.intro-name').count())) break;
    if (await page.locator('.intro-card.react').count()) {
      // 長めの反応・本人の返しも、台詞の枠からはみ出さない（v0.67.0）
      reacts++;
      const [c2, t2] = [await box('.intro-card'), await box('.intro-card .intro-text')];
      if (t2 && t2.y + t2.height <= c2.y + c2.height + 1 && t2.x + t2.width <= c2.x + c2.width + 1) reactFit++;
      else check('反応の台詞が枠に収まる', false, (await page.locator('.intro-card .intro-text').innerText()).slice(0, 40));
      const len = (await page.locator('.intro-card .intro-text').innerText()).length;
      if (out && len >= 50 && reactShot < 3) await page.screenshot({ path: out + `/intro_2d_react_long${reactShot++}.png` });
      await page.locator('.intro-card.talk').tap(); await page.waitForTimeout(300); continue;
    }
    const meta = await page.locator('.intro-meta').innerText();
    { const [p1, c1, s1, n1, m1] = [await box('.intro-profile .intro-bust'), await box('.intro-card'), await box('.intro-top'), await box('.intro-name'), await box('.intro-meta')];
      const t1 = await box('.intro-card .intro-text');
      const g1 = await box('.intro-tab');
      const vis = await layerOk();
      // 名札は枠の上の縁にかかり、台詞はその下から。年齢・職業は名前の右で、名札の中に収まる。人物の絵は枠より手前に出ない
      if (!(vis && g1.y < c1.y && g1.y + g1.height > c1.y && g1.y + g1.height <= t1.y && m1.x >= n1.x + n1.width && m1.x + m1.width <= g1.x + g1.width && g1.x >= 0 && p1.y < c1.y - 60 && p1.y >= s1.y + s1.height && t1.y + t1.height <= c1.y + c1.height + 1)) check('全員：枠と文字が重ならない', false, meta + JSON.stringify([p1, c1, s1, t1])); else overlapOk++; }
    if (meta.includes('あなた')) { heroSeen = true; const lv = await ev(() => window.__fc.Sound.voicePlaying); check('主人公は文字だけ（声を鳴らさない）', !lv); if (out) await page.screenshot({ path: out + '/intro_3_hero.png' }); }
    if (await page.locator('.intro-card.talk').count()) await page.locator('.intro-card.talk').tap();
    await page.waitForTimeout(350);
  }
  check('主人公の自己紹介がある', heroSeen);
  check('反応が何件も出て、どれも枠に収まる', reacts >= 8 && reactFit === reacts, `${reactFit}/${reacts}`);
  check('全員：上段・下段・文字が重ならない', overlapOk >= 8, String(overlapOk));
  // 検査の環境が遅いと、主人公の字幕と解散の演出が測っている間に自動で終わることがある。その時は案内の文を表から確かめる
  const done = (await page.locator('.intro-card.wait').count()) ? (await page.locator('.intro-card.wait').innerText()).replace(/\s+/g, ' ') : null;
  const flags = await ev(() => ({ done: !!window.__fc.G.state.flags.introDone }));
  check('紹介が終わると次の案内（新しい DAY1 はホールに残ってアセンブルパズルへ）', done ? /自由時間|ゲームホール/.test(done) : flags.done, done ?? '（自動で解散まで進んだ）');
  if (out) await page.screenshot({ path: out + '/intro_4_after.png' });
  // 新しい DAY1（v0.4x〜）は自己紹介の後もホールに残り、アセンブルパズルの案内へ進む。自由時間と手帳の確認は check-day1 側で行う
  check('エラーなし', errs.length === 0, errs.slice(0, 3).join(' | '));
  await browser.close();
  process.exit(res.every(Boolean) ? 0 : 1);
})();
