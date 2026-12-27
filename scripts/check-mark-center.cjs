// 調べる印（▽）と出入口の矢印が、物の見た目の中央に出ているかを、本物の画面で全部の部屋について測る。
// - ▽：画面に出ている印の x と、物の見える範囲（絵の影と余白を除く。data/mark_boxes.json とは別に、ここで絵から測り直す）の中央の差
// - 上下の出入口の矢印：矢印のまわりの絵の、左右が対称になる軸との差（扉・柱の間の開口部は左右対称に描かれている）
// 使い方：sh scripts/with-preview.sh node scripts/check-mark-center.cjs [写真のフォルダ]
//   SHARD=0/3 のように付けると、部屋を分けて同時に流せる
const { chromium } = require('playwright');
const fs = require('fs');
const LIMIT = 4; // これより大きいずれ（部屋のピクセル。画面では約 2.5px）は失敗
const out = process.argv[2];
if (out) fs.mkdirSync(out, { recursive: true });
/** 前の競技の部屋（今の本編では入らない）と、2 人目以降の個室（同じ絵） */
const SKIP = /^(quest_|ark_|bedroom_npc)/;
/** 縦の格子が並ぶ鉄格子の扉は、1 本ずれた所でも対称に見えて軸を測れない。枠の左右の端から測って確かめた物（2026-12-27） */
const NO_AXIS = new Set(['prison_cells:to_hall', 'prison_cells:to_arena', 'prison_arena:to_hall', 'cell_zero:from_cells']);
/** 対称の軸のはっきりさ（矢印の所の差 ÷ いちばん合う所の差）。これより小さい時は、模様の無い床などで軸が決まらないので、失敗にしない */
const SURE = 1.35;
/** 旗で出る印（脱獄の道・書斎の隠し本棚・決勝前の卓など）も全部出して測る */
const FLAGS = { study_shelf_open: true, h04_open: true, drainKeyTaken: true, escDraft: true, hiddenLayout: 'two_wing' };

(async () => {
  const [shard, shards] = (process.env.SHARD || '0/1').split('/').map(Number);
  const browser = await chromium.launch();
  const page = await (await browser.newContext({ viewport: { width: 844, height: 390 }, isMobile: true, hasTouch: true })).newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto('http://localhost:4173/FALSE-CROWN/'); await page.waitForTimeout(1500);
  await page.getByText('開発者メニュー').tap(); await page.waitForTimeout(400);
  await page.getByRole('button', { name: '生活棟 廊下', exact: true }).tap(); await page.waitForTimeout(900);
  for (const n of ['断る', '会話を終える', 'OK', '閉じる']) { const b = page.getByRole('button', { name: n, exact: true }); if (await b.count()) { await b.first().tap(); await page.waitForTimeout(300); } }
  const todo = await page.evaluate((flags) => {
    const { G, sim, rooms } = window.__fc, s = G.state; s.phaseLeft = 1e9;
    for (const a of Object.values(s.actors)) { a.goal = undefined; a.path = []; a.route = []; a.step = undefined; a.busyUntil = 1e15; a.nextThink = 1e15; a.talkCd = { hero: 1e15 }; }
    sim.standAll(s); for (const id of Object.keys(s.actors)) if (id !== 'hero') sim.placeIn(s, id, `bedroom_${id}`);
    Object.assign(s.flags, flags);
    // どの扉からも入れない部屋（外した部屋）は測らない
    const seen = new Set(['living_hallway']), q = [...seen];
    while (q.length) for (const d of rooms[q.pop()].doors) if (!d.lock?.startsWith('pending:') && !seen.has(d.to) && rooms[d.to]) { seen.add(d.to); q.push(d.to); }
    return [...seen].flatMap((r) => (r === 'prison_cells' ? [[r, {}], [r, { escHoleWay: true, escHole: true, escGateUi: true }]] : r === 'esc_gap' ? [[r, {}], [r, { escShaftWay: true }]] : [[r, {}]]));
  }, FLAGS);
  let bad = 0, n = 0;
  for (const [room, flags] of todo.filter(([r]) => !SKIP.test(r)).filter((_, i) => i % shards === shard)) {
    await page.evaluate(([room, flags]) => {
      const { G, sim, rooms } = window.__fc, R = rooms[room], at = R.inspects[0] ?? R.doors[0].tiles[0];
      G.camFocus = null; G.state.phaseLeft = 1e9; sim.placeIn(G.state, 'hero', room, { x: at.x, y: at.y });
      for (const k of ['escHoleWay', 'escHole', 'escGateUi', 'escShaftWay']) G.state.flags[k] = !!flags[k];
      // 旗を立てた形で部屋を組み直す
      if (window.__fc.field().roomId === room) window.__fc.field().roomId = '';
    }, [room, flags]);
    for (let i = 0; i < 80; i++) { await page.waitForTimeout(100); if (await page.evaluate((r) => { const f = window.__fc.field(); return f.roomId === r && f.loading.size === 0 && f.roomObjects.length > 0; }, room)) break; }
    await page.waitForTimeout(300);
    const r = await page.evaluate(([withPhoto, room]) => {
      const f = window.__fc.field(), { G, rooms, sim, marks } = window.__fc, R = rooms[room], W = R.w * 64, H = R.ph ?? R.h * 64;
      // 部屋の絵を、画面の外の一枚に重ねる（人・印・札は除く）
      const cv = document.createElement('canvas'); cv.width = W; cv.height = H + 60; const g = cv.getContext('2d', { willReadFrequently: true });
      for (const o of f.children.list.filter((o) => (o.type === 'Image' || o.type === 'Sprite') && o.visible && o.depth < 8000 && !/^(char|chard|stand|standd|sit|sitd|shadow):?|^fld:|^(arrow|mark)$/.test(o.texture.key)).slice().sort((a, b) => a.depth - b.depth)) {
        const t = o.frame, kx = o.displayWidth / t.width, ky = o.displayHeight / t.height, c = o.isCropped && o._crop ? [o._crop.x, o._crop.y, o._crop.width, o._crop.height] : [0, 0, t.cutWidth, t.cutHeight];
        g.globalAlpha = o.alpha; g.globalCompositeOperation = o.blendMode === 1 ? 'lighter' : 'source-over';
        g.drawImage(o.texture.getSourceImage(), t.cutX + c[0], t.cutY + c[1], c[2], c[3], o.x - o.originX * o.displayWidth + c[0] * kx, o.y - o.originY * o.displayHeight + c[1] * ky, c[2] * kx, c[3] * ky);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      // 絵の見える範囲を、読み込んだ絵そのものから測り直す
      const solid = (img) => {
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const q = c.getContext('2d'); q.drawImage(img, 0, 0);
        const a = q.getImageData(0, 0, c.width, c.height).data; let l = c.width, r2 = 0;
        for (let i = 3, k = 0; i < a.length; i += 4, k++) if (a[i] >= 160) { const x = k % c.width; if (x < l) l = x; if (x > r2) r2 = x; }
        return r2 < l ? [0, 1] : [l / c.width, (r2 + 1) / c.width]; // 何も描いていない絵（掘る前の穴など）は枠のまま
      };
      const parts = [...(sim.furnitureOf(room)?.props ?? []).map((p) => ({ name: p.id, img: p.img, x: p.x, w: p.w })), ...(R.decals ?? []).map((d) => ({ name: d.image.split('/').pop(), img: d.image, x: d.x, w: d.w }))];
      const rows = [], lines = [];
      for (const ins of marks.inspectsOf(R, G.state.flags)) {
        const m = f.inspectMarks.get(ins.id); if (!m) continue;
        const box = marks.inspectBox(R, ins); let c = box ? box[0] + box[2] / 2 : NaN;
        if (box && typeof ins.on !== 'object') {
          const hit = parts.map((p) => { const key = [...f.children.list].find((o) => o.texture?.key?.endsWith(p.img)); if (!key || (ins.on && p.name !== ins.on)) return null; const [l, r2] = solid(key.texture.getSourceImage()); return p.x + (p.w * (l + r2)) / 2; }).filter((v) => v !== null);
          if (hit.length) c = hit.reduce((a, v) => (Math.abs(v - c) < Math.abs(a - c) ? v : a));
        }
        rows.push({ id: ins.id, x: m.x, d: m.x - c }); lines.push([m.x, m.y, 14, c]);
      }
      const px = g.getImageData(0, 0, W, H).data, lum = (x, y) => { const i = (y * W + x) * 4; return px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; };
      const arrows = f.marks.filter((o) => /exit_arrow_(north|south)/.test(o.texture?.key ?? ''));
      for (const d of R.doors.filter((d) => d.dir === 'up' || d.dir === 'down')) {
        const near = d.markX ?? (d.tiles.reduce((a, t) => a + t.x, 0) / d.tiles.length + 0.5) * 64;
        const m = arrows.filter((o) => o.texture.key.endsWith(d.dir === 'up' ? 'north' : 'south')).sort((a, b) => Math.abs(a.x - near) - Math.abs(b.x - near))[0];
        if (!m || Math.abs(m.x - near) > 60) continue;
        // 上の扉は矢印の上の扉そのもの（足元の敷物やかごを含めない）、下の出入口は矢印のまわりの開口部で、左右の濃淡の差がいちばん小さい軸を探す
        const x0 = Math.round(m.x), [up, down] = d.dir === 'up' ? [190, -30] : [60, 60], y0 = Math.max(2, Math.round(m.y) - up), y1 = Math.min(H - 2, Math.round(m.y) + down), half = 84;
        let best = 0, bestV = Infinity; const at0 = [];
        for (let s = -36; s <= 36; s++) {
          let v = 0, k = 0;
          for (let y = y0; y < y1; y += 4) for (let u = 6; u <= half; u += 3) { const a = x0 + s - u, b = x0 + s + u; if (a < 1 || b >= W - 1) continue; const ga = lum(a + 1, y) - lum(a - 1, y), gb = lum(b - 1, y) - lum(b + 1, y); v += Math.min(60, Math.abs(ga - gb)) + Math.min(60, Math.abs(lum(a, y) - lum(b, y))) * 0.5; k++; }
          v /= k || 1; if (s === 0) at0.push(v); if (v < bestV - 1e-6) { bestV = v; best = s; }
        }
        rows.push({ id: `扉 ${d.id}`, x: m.x, d: -best, axis: true, sure: at0[0] / Math.max(0.01, bestV) }); lines.push([m.x, m.y, 14, m.x + best]);
      }
      let url;
      if (withPhoto) { for (const [x, y, h, c] of lines) { g.fillStyle = '#0c0'; g.beginPath(); g.moveTo(x - h, y - h); g.lineTo(x + h, y - h); g.lineTo(x, y + h); g.fill(); g.fillStyle = '#0ff'; g.fillRect(c - 1, y - 50, 2, 110); } url = cv.toDataURL('image/jpeg', 0.88); }
      return { rows, url };
    }, [!!out, room]);
    if (r.url) fs.writeFileSync(`${out}/${room}${Object.keys(flags).length ? '_escape' : ''}.jpg`, Buffer.from(r.url.split(',')[1], 'base64'));
    for (const m of r.rows) {
      if (m.axis && NO_AXIS.has(`${room}:${m.id.slice(2)}`)) continue;
      const vague = m.axis && Math.abs(m.d) > LIMIT && m.sure < SURE, ok = vague || Math.abs(m.d) <= LIMIT; n++; if (!ok) bad++;
      if (!ok || vague || process.env.ALL) console.log(`${vague ? '--' : ok ? 'OK' : 'NG'} ${room} ${m.id}：ずれ ${m.d.toFixed(1)}px（印 x=${Math.round(m.x)}）${m.axis ? ` 確かさ ${m.sure.toFixed(2)}` : ''}`);
    }
  }
  if (errs.length) { bad++; console.log('NG 画面のエラー', errs.slice(0, 3).join(' / ')); }
  console.log(bad ? `${bad} 件失敗 / ${n}` : `全 ${n} 件成功`);
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
