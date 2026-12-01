// 全部屋の見た目の機械点検（2026-12-01 夜の監査）。人の目で 1 部屋ずつ歩かなくても、次の不具合を数字で洗い出す。
//  1. 足が切れる：歩けるマスに立った人の足元が、人より手前に描く絵（前景の切り抜き・家具の前の絵）に覆われる
//  2. めり込む：歩けるマスに立った人の足元が、人より奥に描く家具の絵の上に乗る（当たり判定が絵より甘い）
//  3. 名札が人を貫通する：出入口・房の名札（人より上に描く文字）が、歩けるマスに立った人の体に重なる
//  4. 黒い領域：カメラの動ける範囲が、描いている絵の外へはみ出す（画面の大きさごと）
//  5. 調べる位置：印の位置と、調べる時に立つマスの離れ具合（写真つき）
//  6. 座り姿：全部の席に人を座らせ、頭や体が手前の絵に隠れる割合・切り落とす割合を数える（写真つき）
// 使い方：
//   DUMP_GRID=/tmp/grid.json npx vitest run tests/mapaudit.test.ts
//   npm run build && sh scripts/with-preview.sh node scripts/audit-rooms.cjs /tmp/grid.json 保存先 [部屋…]
// 環境変数：SHOTS=0 で写真なし、VIEWS=844x390,932x430,… で黒い領域を調べる画面の大きさ
const { chromium } = require('playwright');
const fs = require('fs');

const VIEWS = process.env.VIEWS === 'none' ? [] : (process.env.VIEWS || '844x390,932x430,667x375,1180x820,1366x1024').split(',').map((v) => v.split('x').map(Number));
const SHOTS = process.env.SHOTS !== '0';
// SHOTS=tiles で、調べる位置と席の写真を省く（足元の写真だけ）
const ONLY_TILES = process.env.SHOTS === 'tiles';

async function open(browser, w, h) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    window.__park = () => { for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`); };
    window.__park();
    // 画素の透明度の表（絵ごとに 1 回だけ読む）
    const cache = new Map();
    window.__alpha = (sc, o) => {
      const key = o.texture.key + '|' + o.frame.name;
      let c = cache.get(key);
      if (!c) {
        const src = o.texture.getSourceImage();
        const cv = document.createElement('canvas'); cv.width = o.frame.width; cv.height = o.frame.height;
        const g = cv.getContext('2d', { willReadFrequently: true });
        g.drawImage(src, o.frame.cutX, o.frame.cutY, o.frame.width, o.frame.height, 0, 0, o.frame.width, o.frame.height);
        const d = g.getImageData(0, 0, cv.width, cv.height).data;
        const a = new Uint8Array(cv.width * cv.height);
        for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
        c = { a, w: cv.width, h: cv.height };
        cache.set(key, c);
      }
      return c;
    };
    // 絵 o の、世界の座標 (wx, wy) の透明度（切り抜きの外は 0）
    window.__at = (sc, o, wx, wy) => {
      const L = o.x - o.originX * o.displayWidth, T = o.y - o.originY * o.displayHeight;
      if (wx < L || wy < T || wx >= L + o.displayWidth || wy >= T + o.displayHeight) return 0;
      const c = window.__alpha(sc, o);
      const u = Math.floor((wx - L) * c.w / o.displayWidth), v = Math.floor((wy - T) * c.h / o.displayHeight);
      if (o.isCropped) { const cr = o._crop; if (u < cr.x || v < cr.y || u >= cr.x + cr.width || v >= cr.y + cr.height) return 0; }
      return c.a[v * c.w + u];
    };
    window.__imgs = (sc) => sc.children.list.filter((o) => (o.type === 'Image' || o.type === 'Sprite') && o.visible && o.alpha > 0.5 && o.blendMode === 0 && o.texture && !/^(char|chard|stand|standd|sit|sitd|shadow|fld):|^(shadow|arrow|mark)$/.test(o.texture.key));
  });
  return { ctx, page, errs, W };
}

async function enter(page, W, rid, tile) {
  await page.evaluate(([rid, t]) => { const { G, sim } = window.__fc; G.state.phaseLeft = 1e9; G.camFocus = null; sim.standAll(G.state); window.__park(); sim.placeIn(G.state, 'hero', rid, { x: t[0], y: t[1] }); }, [rid, tile]);
  // 絵の読み込みを待つ
  for (let i = 0; i < 40; i++) {
    await W(250);
    const ok = await page.evaluate((rid) => { const sc = window.__fc.field(); return sc.roomId === rid && sc.loading.size === 0 && sc.roomObjects.length > 0; }, rid);
    if (ok) break;
  }
  await W(400);
}

(async () => {
  const grid = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const out = process.argv[3] || '/tmp/audit-rooms';
  const only = process.argv.slice(4);
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const report = {};
  const rooms = Object.entries(grid).filter(([rid]) => !only.length || only.includes(rid));

  // ---- 1〜3、5、6：844×390 で ----
  const { page, errs, W } = await open(browser, 844, 390);
  for (const [rid, info] of rooms) {
    const tiles = [];
    info.grid.forEach((row, y) => row.forEach((b, x) => { if (!b) tiles.push([x, y]); }));
    if (!tiles.length) continue;
    await enter(page, W, rid, tiles[0]);
    const r = await page.evaluate(([tiles]) => {
      const sc = window.__fc.field(); const s = window.__fc.G.state;
      const imgs = window.__imgs(sc);
      const at = (o, x, y) => window.__at(sc, o, x, y);
      const name = (o) => o.texture.key.replace('asset:', '') + (o.isCropped ? `#crop${Math.round(o._crop.x)},${Math.round(o._crop.y)}` : '');
      const flat = (o) => o.depth <= 2 || /rug|carpet|doormat|mat_|_mat|shadow|floor_|light|glow|under:/.test(o.texture.key);
      const foot = [], onTop = [], body = [], glue = [];
      // 床の色の見本：歩けるマスの足元のうち、背景より上の絵に何も覆われていない点の背景の色
      const bg = sc.roomObjects.find((o) => o.type === 'Image' && o.depth === 0);
      const rgbOf = (o, wx, wy) => {
        const key = 'rgb|' + o.texture.key + '|' + o.frame.name;
        let c = (window.__rgb ??= new Map()).get(key);
        if (!c) {
          const src = o.texture.getSourceImage();
          const cv = document.createElement('canvas'); cv.width = o.frame.width; cv.height = o.frame.height;
          const g = cv.getContext('2d', { willReadFrequently: true });
          g.drawImage(src, o.frame.cutX, o.frame.cutY, o.frame.width, o.frame.height, 0, 0, o.frame.width, o.frame.height);
          c = { d: g.getImageData(0, 0, cv.width, cv.height).data, w: cv.width, h: cv.height };
          window.__rgb.set(key, c);
        }
        const L = o.x - o.originX * o.displayWidth, T = o.y - o.originY * o.displayHeight;
        const u = Math.floor((wx - L) * c.w / o.displayWidth), v = Math.floor((wy - T) * c.h / o.displayHeight);
        if (u < 0 || v < 0 || u >= c.w || v >= c.h) return null;
        const i = (v * c.w + u) * 4; return [c.d[i], c.d[i + 1], c.d[i + 2]];
      };
      const palette = [];
      if (bg) for (const [x, y] of tiles) for (const [dx, dy] of [[32, 50], [14, 58], [50, 58]]) {
        const wx = x * 64 + dx, wy = y * 64 + dy;
        if (imgs.some((o) => o.depth >= 1 && o.depth < 8000 && at(o, wx, wy) >= 60)) continue;
        const c = rgbOf(bg, wx, wy); if (c) palette.push(c);
      }
      const floorLike = (o, wx, wy) => {
        const c = rgbOf(o, wx, wy); if (!c) return false;
        // 背景から切り抜いた前景は、背景と同じ画素。家具の絵は、床の色の見本のどれかに十分近い時だけ床とみなす
        for (const p of palette) { if (Math.abs(p[0] - c[0]) + Math.abs(p[1] - c[1]) + Math.abs(p[2] - c[2]) < 30) return true; }
        return false;
      };
      for (const [x, y] of tiles) {
        const fx = x * 64 + 32, fy = y * 64 + 54;
        // 足元の見本（横 ±12、足元から 14px 上まで）
        let n = 0, cut = 0, on = 0, glueN = 0; const cutBy = new Set(), onBy = new Set(), glueBy = new Set();
        for (const dx of [-12, -6, 0, 6, 12]) for (const dy of [2, 8, 14]) {
          n++;
          let c = false, t = false, g = false;
          for (const o of imgs) {
            if (o.depth >= 8000 || o.depth < 1) continue;
            if (at(o, fx + dx, fy - dy) < 160) continue;
            if (o.depth > fy) {
              c = true; cutBy.add(name(o));
              // 床のくっつき：足元を覆う手前の絵の色が、この部屋の床の色とほぼ同じ（壁・柱・家具ではなく床を一緒に切り抜いている）
              if (floorLike(o, fx + dx, fy - dy)) { g = true; glueBy.add(name(o)); }
            } else if (!flat(o)) { t = true; onBy.add(name(o)); }
          }
          if (c) cut++;
          if (t) on++;
          if (g) glueN++;
        }
        // 体の見本（横 ±20、足元の 20〜140px 上）
        let bn = 0, bh = 0, top = 0, topn = 0; const hidBy = new Set();
        for (let dy = 20; dy <= 140; dy += 8) for (const dx of [-20, -10, 0, 10, 20]) {
          bn++; const isTop = dy > 84; if (isTop) topn++;
          for (const o of imgs) { if (o.depth >= 8000 || o.depth <= fy) continue; if (at(o, fx + dx, fy - dy) >= 160) { bh++; if (isTop) top++; hidBy.add(name(o)); break; } }
        }
        if (cut / n >= 0.3) foot.push({ x, y, cut: +(cut / n).toFixed(2), body: +(bh / bn).toFixed(2), by: [...cutBy] });
        if (on / n >= 0.3) onTop.push({ x, y, on: +(on / n).toFixed(2), cut: +(cut / n).toFixed(2), by: [...onBy] });
        if (glueN / n >= 0.2) glue.push({ x, y, glue: +(glueN / n).toFixed(2), by: [...glueBy] });
        if (bh / bn >= 0.25) body.push({ x, y, hid: +(bh / bn).toFixed(2), top: +(top / topn).toFixed(2), feet: +(cut / n).toFixed(2), by: [...hidBy] });
      }
      // 名札（人より上に描く文字）と、立った人の体の重なり
      const labels = sc.marks.filter((o) => o.type === 'Text' && o.visible && o.depth >= 8000 && o.text).map((o) => { const b = o.getBounds(); return { text: o.text, x: b.x, y: b.y, w: b.width, h: b.height }; });
      const pierce = [];
      for (const l of labels) {
        const hits = [];
        for (const [x, y] of tiles) {
          const fx = x * 64 + 32, fy = y * 64 + 54;
          const ox = Math.min(l.x + l.w, fx + 20) - Math.max(l.x, fx - 20), oy = Math.min(l.y + l.h, fy - 4) - Math.max(l.y, fy - 140);
          if (ox > 6 && oy > 6) hits.push({ x, y, part: (fy - (l.y + l.h / 2)) > 96 ? '頭' : (fy - (l.y + l.h / 2)) > 40 ? '胴' : '脚', area: Math.round(ox * oy) });
        }
        if (hits.length) pierce.push({ label: l.text, at: [Math.round(l.x), Math.round(l.y), Math.round(l.w), Math.round(l.h)], hits });
      }
      // 調べる印
      const room = window.__fc.rooms[sc.roomId];
      const inspects = window.__fc.marks.inspectsOf(room, s.flags).map((ins) => {
        const [mx, my] = window.__fc.marks.inspectMark(room, ins);
        const sx = ins.x * 64 + 32, sy = ins.y * 64 + 32;
        return { id: ins.id, tile: [ins.x, ins.y], mark: [Math.round(mx), Math.round(my)], dist: Math.round(Math.hypot(mx - sx, my - sy)), glow: ins.glow, area: ins.area };
      });
      const f = window.__fc.sim.furnitureOf(sc.roomId);
      return { foot, onTop, body, glue, pierce, inspects, labels, seats: (f?.seats ?? []).map((q) => ({ id: q.id, facing: q.facing, hip: q.hip, prop: q.prop })) };
    }, [tiles]);
    report[rid] = { tiles: tiles.length, ...r };
    console.log(`${rid}: マス ${tiles.length}｜足が切れる ${r.foot.length}｜めり込む ${r.onTop.length}｜床のくっつき ${r.glue.length}｜体が隠れる ${r.body.length}｜名札の貫通 ${r.pierce.length}｜調べる ${r.inspects.length}｜席 ${r.seats.length}`);

    // 部屋全体の写真（主人公を真ん中に置けないので、カメラを引いて全体を 1 枚に）
    const shot = async (name, focus, clipWorld) => {
      if (!SHOTS) return;
      if (focus) await page.evaluate((f) => { window.__fc.G.camFocus = f; }, focus);
      await W(focus ? 900 : 300);
      let clip;
      if (clipWorld) {
        clip = await page.evaluate((c) => { const cam = window.__fc.field().cameras.main; const k = cam.zoom / (window.devicePixelRatio || 1); const z = window.__fc.field().game.scale.zoom || 1; void z; return { x: (c[0] - cam.worldView.x) * cam.zoom, y: (c[1] - cam.worldView.y) * cam.zoom, width: c[2] * cam.zoom, height: c[3] * cam.zoom, k }; }, clipWorld);
        clip.x = Math.max(0, clip.x); clip.y = Math.max(0, clip.y); clip.width = Math.min(clip.width, 844 - clip.x); clip.height = Math.min(clip.height, 390 - clip.y);
        if (clip.width < 20 || clip.height < 20) clip = undefined;
      }
      await page.screenshot({ path: `${out}/${name}.png`, ...(clip ? { clip } : {}) });
    };
    // 調べる位置：主人公をそのマスに立たせて写す
    for (const ins of ONLY_TILES ? [] : r.inspects) {
      await page.evaluate(([rid, t]) => { const { G, sim } = window.__fc; G.camFocus = null; sim.placeIn(G.state, 'hero', rid, { x: t[0], y: t[1] }); }, [rid, ins.tile]);
      await shot(`inspect__${rid}__${ins.id}`, { x: (ins.tile[0] * 64 + 32 + ins.mark[0]) / 128, y: (ins.tile[1] * 64 + ins.mark[1]) / 128 });
    }
    // 足が切れる・めり込む：悪い順に最大 6 マスずつ写す
    const MAXS = Number(process.env.MAX_SHOTS || 6);
    const worst = [...r.foot.map((t) => ({ ...t, k: 'foot', v: t.cut })), ...r.onTop.map((t) => ({ ...t, k: 'ontop', v: t.on })), ...r.glue.map((t) => ({ ...t, k: 'glue', v: t.glue }))].sort((a, b) => b.v - a.v);
    const seen = { foot: 0, ontop: 0, glue: 0 };
    for (const t of worst) {
      if (seen[t.k]++ >= MAXS) continue;
      await page.evaluate(([rid, t]) => { const { G, sim } = window.__fc; G.camFocus = null; sim.placeIn(G.state, 'hero', rid, { x: t.x, y: t.y }); }, [rid, t]);
      await shot(`${t.k}__${rid}__${t.x}_${t.y}`, { x: t.x + 0.5, y: t.y }, [t.x * 64 - 130, t.y * 64 - 170, 324, 290]);
    }
    // 座り姿：席を 12 人ずつ座らせて数え、写す
    const seatRes = [];
    for (let c = 0; c < r.seats.length; c += 12) {
      const ids = r.seats.slice(c, c + 12).map((q) => q.id);
      const m = await page.evaluate(([rid, ids, c]) => {
        const { G, sim } = window.__fc; const s = G.state; sim.standAll(s); window.__park();
        const all = Object.keys(s.actors);
        const f = sim.furnitureOf(rid);
        const who = {};
        // 人は席ごとに順に回す（どの人もどこかの席に座る）
        ids.forEach((id, i) => { const w = all[(i + c) % all.length]; if (w !== 'hero') sim.placeIn(s, w, rid); if (sim.seatActor(s, w, rid, id)) who[id] = w; });
        const ss = f.seats.filter((q) => ids.includes(q.id));
        G.camFocus = { x: ss.reduce((n, q) => n + q.hip[0], 0) / ss.length / 64, y: ss.reduce((n, q) => n + q.hip[1], 0) / ss.length / 64 };
        return who;
      }, [rid, ids, c]);
      await W(1300);
      const met = await page.evaluate(([who]) => {
        const sc = window.__fc.field(); const imgs = window.__imgs(sc);
        const res = [];
        for (const [seat, id] of Object.entries(who)) {
          const v = sc.actors.get(id); if (!v) { res.push({ seat, id, err: '描かれていない' }); continue; }
          const sp = v.sprite; const c = window.__alpha(sc, sp);
          const L = sp.x - sp.originX * sp.displayWidth, T = sp.y - sp.originY * sp.displayHeight;
          const kx = sp.displayWidth / c.w, ky = sp.displayHeight / c.h;
          // 絵の不透明な範囲
          let y0 = 1e9, y1 = -1;
          for (let yy = 0; yy < c.h; yy += 2) for (let xx = 0; xx < c.w; xx += 2) if (c.a[yy * c.w + xx] > 128) { if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
          const cropRows = sp.isCropped ? sp._crop.height : c.h;
          const over = v.over && v.over.visible ? v.over : null;
          let n = 0, hid = 0, cropped = 0, hn = 0, hh = 0; const by = new Set();
          for (let yy = y0; yy <= y1; yy += 3) for (let xx = 0; xx < c.w; xx += 3) {
            if (c.a[yy * c.w + xx] <= 128) continue;
            n++; const head = yy < y0 + (y1 - y0) * 0.3; if (head) hn++;
            if (yy >= cropRows) { cropped++; continue; }
            const wx = L + xx * kx, wy = T + yy * ky;
            // 上半身を家具の手前に重ねる席（over）は、重ねた分はその深さで比べる
            const d = over && yy < over._crop.height ? over.depth : sp.depth;
            for (const o of imgs) { if (o.depth <= d || o.depth >= 8000) continue; if (window.__at(sc, o, wx, wy) >= 160) { hid++; if (head) hh++; by.add(o.texture.key.replace('asset:', '')); break; } }
          }
          res.push({ seat, id, tex: sp.texture.key, frame: sp.frame.name, hid: +(hid / n).toFixed(2), head: +(hh / Math.max(1, hn)).toFixed(2), cropped: +(cropped / n).toFixed(2), by: [...by] });
        }
        return res;
      }, [m]);
      seatRes.push(...met);
      if (SHOTS && !ONLY_TILES) await page.screenshot({ path: `${out}/seats__${rid}__${c / 12 + 1}.png` });
    }
    report[rid].seatCheck = seatRes;
    const badSeats = seatRes.filter((q) => q.err || q.head > 0.15 || q.hid > 0.6 || q.cropped > 0.45);
    if (seatRes.length) console.log(`   席 ${seatRes.length}：頭が隠れる・大きく切れる ${badSeats.length} ${badSeats.map((q) => `${q.seat}(${q.id} 頭${q.head} 隠${q.hid} 切${q.cropped})`).join(' ')}`);
    await page.evaluate(() => { const { G, sim } = window.__fc; sim.standAll(G.state); window.__park(); G.camFocus = null; });
  }
  report._errors = errs;
  await page.context().close();

  // ---- 4：黒い領域（画面の大きさごと） ----
  for (const [vw, vh] of VIEWS) {
    const o = await open(browser, vw, vh);
    for (const [rid, info] of rooms) {
      const tiles = [];
      info.grid.forEach((row, y) => row.forEach((b, x) => { if (!b) tiles.push([x, y]); }));
      if (!tiles.length) continue;
      await enter(o.page, o.W, rid, tiles[0]);
      // 四隅に近いマスへ順に立たせ、実際に写る範囲が絵の外へ出るかを測る
      const ext = [tiles.reduce((a, b) => (b[0] < a[0] ? b : a)), tiles.reduce((a, b) => (b[0] > a[0] ? b : a)), tiles.reduce((a, b) => (b[1] < a[1] ? b : a)), tiles.reduce((a, b) => (b[1] > a[1] ? b : a))];
      let worst = { l: 0, r: 0, t: 0, b: 0 };
      for (const t of ext) {
        await o.page.evaluate(([rid, t]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: t[0], y: t[1] }); const sc = window.__fc.field(); const h = sc.actors.get('hero'); if (h) { sc.cameras.main.centerOn(t[0] * 64 + 32, t[1] * 64 + 14); } }, [rid, t]);
        await o.W(700);
        const m = await o.page.evaluate(() => {
          const sc = window.__fc.field(); const cam = sc.cameras.main; const wv = cam.worldView;
          // 描いている絵（背景と左右の続き）の範囲
          let L = 1e9, T = 1e9, R = -1e9, B = -1e9;
          for (const im of sc.roomObjects) { if (im.type !== 'Image' || im.depth > 0.1 || !im.visible) continue; const x = im.x - im.originX * im.displayWidth, y = im.y - im.originY * im.displayHeight; L = Math.min(L, x); T = Math.min(T, y); R = Math.max(R, x + im.displayWidth); B = Math.max(B, y + im.displayHeight); }
          return { l: Math.max(0, L - wv.x), r: Math.max(0, wv.right - R), t: Math.max(0, T - wv.y), b: Math.max(0, wv.bottom - B), zoom: cam.zoom, view: [Math.round(wv.width), Math.round(wv.height)], art: [L, T, R, B] };
        });
        for (const k of ['l', 'r', 't', 'b']) worst[k] = Math.max(worst[k], Math.round(m[k]));
        worst.view = m.view; worst.art = m.art;
      }
      (report[rid].black ??= {})[`${vw}x${vh}`] = worst;
      if (worst.l + worst.r + worst.t + worst.b > 2) {
        console.log(`黒 ${vw}x${vh} ${rid}: 左${worst.l} 右${worst.r} 上${worst.t} 下${worst.b}（写る範囲 ${worst.view}）`);
        if (SHOTS) await o.page.screenshot({ path: `${out}/black__${vw}x${vh}__${rid}.png` });
      }
    }
    await o.page.context().close();
  }
  fs.writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
  console.log('画面のエラー', errs.length, errs.slice(0, 5).join(' | '));
  await browser.close();
})();
