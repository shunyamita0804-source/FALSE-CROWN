// 人物が前景（人物より手前に描く絵）に隠れる所を、全部屋の歩けるマスで洗い出す（2026-11-30 夜の点検）。
// 先に DUMP_GRID=… npx vitest run tests/mapaudit.test.ts でマスの表を書き出し、その JSON を渡す。
// 主人公を各マスに立たせた時、体の見本点のうち、足元より手前の絵に隠れる割合を数える。
// 隠れる割合が大きいマスは、写真（主人公のまわり）を残す。人の目で「見えない物に隠れていないか」を見る。
// sh scripts/with-preview.sh node scripts/check-occlusion.cjs grid.json 保存先 [部屋…]
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const grid = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const out = process.argv[3] || '/tmp/occ';
  const only = process.argv.slice(4);
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const W = (ms) => page.waitForTimeout(ms);
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await W(1500);
  await page.getByText('開発者メニュー').tap(); await W(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await W(900);
  for (const n of ['断る', '会話を終える', 'OK']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await W(300); } }
  await page.evaluate(() => {
    const { G, sim } = window.__fc; const s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s);
    for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
  });
  const report = [];
  for (const [rid, info] of Object.entries(grid)) {
    if (only.length && !only.includes(rid)) continue;
    const tiles = [];
    info.grid.forEach((row, y) => row.forEach((b, x) => { if (!b) tiles.push([x, y]); }));
    if (!tiles.length) continue;
    await page.evaluate(([rid, t]) => { const { G, sim } = window.__fc; G.state.phaseLeft = 1e9; sim.placeIn(G.state, 'hero', rid, { x: t[0], y: t[1] }); }, [rid, tiles[0]]);
    await W(1200);
    const res = await page.evaluate(([tiles]) => {
      const sc = window.__fc.field(); const s = window.__fc.G.state; const a = s.actors.hero;
      if (a.pos.room !== window.__fc.G.state.actors.hero.pos.room) return null;
      const hv = [...sc.children.list].find((o) => o.type === 'Sprite' || (o.texture && /^(char|stand):/.test(o.texture.key)));
      const heroSpr = [...sc.children.list].filter((o) => o.texture && /^(char|stand):/.test(o.texture.key) && o.visible).find((o) => Math.abs(o.x - (a.pos.x * 64 + 32)) < 40);
      if (!heroSpr) return { err: 'no hero sprite' };
      const offY = heroSpr.y - a.pos.y * 64; const offX = heroSpr.x - a.pos.x * 64;
      const imgs = sc.children.list.filter((o) => o.type === 'Image' && o.visible && o.alpha > 0.5 && o.depth >= 1 && o.blendMode === 0 && o.texture && !/^(char|stand):/.test(o.texture.key));
      const info = imgs.map((o) => {
        const fr = o.frame; const L = o.x - o.originX * o.displayWidth; const T = o.y - o.originY * o.displayHeight;
        const cr = o.isCropped ? o._crop : null;
        return { o, L, T, R: L + o.displayWidth, B: T + o.displayHeight, sx: fr.width / o.displayWidth, sy: fr.height / o.displayHeight, cr };
      });
      const res = [];
      for (const [x, y] of tiles) {
        const fx = x * 64 + offX, fy = y * 64 + offY;
        let tot = 0, hid = 0, hidTop = 0, totTop = 0, who = new Set();
        // 体の見本：横 ±22px、縦 足元から 150px 上まで（1.3 倍の絵の頭から足まで）
        for (let dy = 4; dy <= 150; dy += 6) for (let dx = -22; dx <= 22; dx += 11) {
          const wx = fx + dx, wy = fy - dy; tot++; const top = dy > 80; if (top) totTop++;
          for (const f of info) {
            if (f.o.depth <= fy) continue;
            if (wx < f.L || wx >= f.R || wy < f.T || wy >= f.B) continue;
            const u = Math.floor((wx - f.L) * f.sx), v = Math.floor((wy - f.T) * f.sy);
            if (f.cr && (u < f.cr.x || v < f.cr.y || u >= f.cr.x + f.cr.width || v >= f.cr.y + f.cr.height)) continue;
            const al = sc.textures.getPixelAlpha(u + f.o.frame.cutX, v + f.o.frame.cutY, f.o.texture.key, f.o.frame.name);
            if (al > 180) { hid++; if (top) hidTop++; who.add(f.o.texture.key.replace('asset:', '')); break; }
          }
        }
        if (hid / tot > 0.12) res.push({ x, y, hid: +(hid / tot).toFixed(2), top: +(hidTop / totTop).toFixed(2), by: [...who] });
      }
      return { res };
    }, [tiles]);
    if (!res || res.err) { console.log(rid, 'SKIP', res && res.err); continue; }
    console.log(`${rid}: 歩けるマス ${tiles.length}、隠れるマス ${res.res.length}`);
    report.push({ rid, n: tiles.length, items: res.res });
    // 写真：隠れるマスごと
    let k = 0;
    for (const t of res.res) {
      if (k++ > 40) break;
      await page.evaluate(([rid, t]) => { const { G, sim } = window.__fc; sim.placeIn(G.state, 'hero', rid, { x: t.x, y: t.y }); }, [rid, t]);
      await W(350);
      const box = await page.evaluate(() => { const sc = window.__fc.field(); const a = window.__fc.G.state.actors.hero; const cam = sc.cameras.main; const wx = a.pos.x * 64 + 32, wy = a.pos.y * 64 + 40; const p = { x: (wx - cam.worldView.x) * cam.zoom, y: (wy - cam.worldView.y) * cam.zoom }; return { x: p.x, y: p.y, z: cam.zoom }; });
      const w = 150 * box.z + 60, h = 220 * box.z + 40;
      const clip = { x: Math.max(0, box.x - w / 2), y: Math.max(0, box.y - h + 50 * box.z), width: w, height: h };
      clip.width = Math.min(clip.width, 844 - clip.x); clip.height = Math.min(clip.height, 390 - clip.y);
      if (clip.width > 10 && clip.height > 10) await page.screenshot({ path: `${out}/${rid}__${t.x}_${t.y}.png`, clip });
    }
  }
  fs.writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 1));
  await browser.close();
})();
