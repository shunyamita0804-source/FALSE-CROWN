// iPhone と同じ中身のブラウザ（WebKit）で、使っているメモリを測る。Mac でだけ動く（.github/workflows/webkit-mem.yml が GitHub の Mac で走らせる）。
// 実機ではないが、iPhone の Safari が落ちるのは「ページの処理（WebContent）」か「絵の処理（GPU）」のメモリが上限を超えた時なので、その2つを footprint で見る。
//   node scripts/webkit-mem.cjs scripts/check-resume.cjs [結果の JSON]
// ほかの確認の台本をそのまま走らせ、3 秒ごとに記録する。一番多かった時は vmmap の内訳も残す
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const pw = require('playwright');
const target = process.argv[2], outFile = process.argv[3] || null;
process.argv.splice(2, 2);
const sh = (cmd, ...a) => new Promise((r) => execFile(cmd, a, { maxBuffer: 1 << 29, timeout: 120000 }, (_e, so) => r(String(so ?? ''))));
const pids = async (name) => (await sh('pgrep', '-f', name)).split('\n').filter(Boolean);
const mb = (t) => { const m = /Footprint: ([\d.]+) ([KMG])B/.exec(t); return m ? +m[1] * { K: 1 / 1024, M: 1, G: 1024 }[m[2]] : 0; };
const top = async (name) => { let best = { mb: 0, pid: null }; for (const p of await pids(name)) { const v = mb(await sh('sudo', 'footprint', '-p', p)); if (v > best.mb) best = { mb: v, pid: p }; } return best; };
const where = (page) => page.evaluate(() => {
  const w = window.__fc, s = w?.G?.state; let tex = 0;
  for (const t of Object.values(w?.field?.()?.textures?.list ?? {})) for (const x of t.source ?? []) tex += (x.width || 0) * (x.height || 0) * 4 / 1048576;
  let cv = 0; for (const c of document.querySelectorAll('canvas')) cv += c.width * c.height * 4 / 1048576;
  return { at: s ? `D${s.day} ${s.phase} ${s.match?.id ?? s.actors.hero.pos.room} ${w.layer().top ?? ''}` : 'title', tex: Math.round(tex), cv: Math.round(cv), dom: document.querySelectorAll('*').length };
});
const rows = [], floor = []; let peak = 0, squeezed = Date.now(); const t0 = Date.now();
const detail = async (pid, title) => { const t = await sh('sudo', 'vmmap', '-summary', pid); console.log(`[vmmap] ${title}\n` + t.split('\n').filter((l) => /WebKit Malloc|JS |Gigacage|IOSurface|IOAccel|CG |Image|MALLOC|CoreAnim|VM_ALLOCATE|mapped file|TOTAL|Physical footprint/i.test(l)).map((l) => l.slice(0, 140)).join('\n')); };
// HEAP=1：WebKit のメモリをシステムの malloc に替えて動かし、残っている物の大きさごとの数と、確保した所（呼び出しの並び）を出す。
// 絶対の量は普段と変わるので、場面どうしの差だけを見る
if (process.env.HEAP) Object.assign(process.env, { Malloc: '1', __XPC_Malloc: '1', MallocStackLogging: 'lite', __XPC_MallocStackLogging: 'lite' });
const heapOf = async (pid, title) => {
  const h = await sh('sudo', 'heap', '-s', '-showSizes', pid), rows = h.split('\n').filter((l) => /^\s*\d+\s+\d+\s/.test(l));
  console.log(`[heap] ${title}\n` + (h.split('\n').filter((l) => /All zones|nodes malloced/.test(l)).slice(0, 3).concat(rows.slice(0, 22).map((l) => l.trim().slice(0, 110)))).join('\n'));
  const m = await sh('sudo', 'malloc_history', pid, '-allBySize'), by = new Map();
  for (const l of m.split('\n')) {
    const k = /^(\d+) calls? for (\d+) bytes: (.*)$/.exec(l); if (!k) continue;
    const f = k[3].split(' | ').map((x) => x.replace(/^0x\S+ /, '').replace(/\s*\((in|at) .*$/, '').replace(/\(.*$/, '').slice(0, 70)).filter((x) => !/^(start|thread|malloc|_malloc|bmalloc|WTF::(fast|tryFast)|pas_|\?\?\?)/i.test(x)).slice(-9).reverse().join(' < ');
    const o = by.get(f) ?? [0, 0]; o[0] += +k[1]; o[1] += +k[2]; by.set(f, o);
  }
  console.log(`[確保した所] ${title} ${m.length}字 ${m.length < 400 ? m : ''}\n` + [...by].sort((a, b) => b[1][1] - a[1][1]).slice(0, 28).map(([f, [n, v]]) => `${(v / 1048576).toFixed(1)}MB(${n}) ${f}`).join('\n'));
};
// SNAP=1：ごみ集めの後に JS の側で残っている物を、種類ごとに数える（WebKit の中の口を借りるので、Playwright の版が変わると動かないことがある）
const snapshot = async (page, title) => {
  try {
    const s = page._connection.toImpl(page).delegate._session;
    const d = JSON.parse((await s.send('Heap.snapshot')).snapshotData), by = new Map(), w = d.type === 'GCDebugging' ? 7 : 4; let total = 0;
    for (let i = 0; i < d.nodes.length; i += w) { const k = d.nodeClassNames[d.nodes[i + 2]], o = by.get(k) ?? [0, 0]; o[0]++; o[1] += d.nodes[i + 1]; by.set(k, o); total += d.nodes[i + 1]; }
    console.log(`[残る物] ${title}：JS の側 ${Math.round(total / 1048576)}MB　` + [...by].sort((a, b) => b[1][1] - a[1][1]).slice(0, 14).map(([k, [n, v]]) => `${k} ${(v / 1048576).toFixed(1)}MB(${n})`).join('・')
      + '｜部品 ' + [...by].filter(([k]) => /^(HTML|SVG|Text$|CSS|Image|Web|Audio|Canvas|Blob|ArrayBuffer|Event)/.test(k)).sort((a, b) => b[1][0] - a[1][0]).slice(0, 14).map(([k, [n]]) => `${k} ${n}`).join('・'));
  } catch (e) { console.log(`[残る物] 数えられなかった ${String(e).slice(0, 300)}`); }
};
pw.chromium.launch = async () => {
  const b = await pw.webkit.launch(), ctx0 = b.newContext.bind(b);
  b.newContext = async (o) => {
    const ctx = await ctx0({ ...o, deviceScaleFactor: +(process.env.DPR ?? 3) }), page0 = ctx.newPage.bind(ctx);
    ctx.newPage = async () => {
      const page = await page0(); let live = true;
      page.on('close', () => { live = false; }); page.on('crash', () => console.log(`[crash] ページが落ちた ${JSON.stringify(rows.at(-1))}`));
      (async () => {
        while (live) {
          const [w, c, g] = [await where(page).catch(() => null), await top('WebKit.WebContent'), await top('WebKit.GPU')];
          if (w) {
            const r = { s: Math.round((Date.now() - t0) / 1000), ...w, content: Math.round(c.mb), gpu: Math.round(g.mb) }; rows.push(r);
            console.log(`[wk] ${r.s}s 中身${r.content} 絵${r.gpu} 計${r.content + r.gpu}MB｜館内の絵${r.tex} canvas${r.cv} 部品${r.dom}｜${r.at}`);
            // GC=1：15 秒ごとに、ごみ集めと「メモリが足りない」の知らせ（iPhone が落とす前に出すのと同じ物）を送り、それでも残る量を見る
            if (process.env.GC && Date.now() - squeezed > 15000 && c.pid) {
              squeezed = Date.now();
              await page.requestGC().catch(() => {}); await sh('notifyutil', '-p', 'org.WebKit.lowMemory'); await new Promise((q) => setTimeout(q, 1500));
              const c2 = await top('WebKit.WebContent'), g2 = await top('WebKit.GPU'); floor.push({ at: r.at, c: c2.mb, g: g2.mb });
              console.log(`[しぼる] ${r.s}s 中身${r.content}→${Math.round(c2.mb)} 絵${r.gpu}→${Math.round(g2.mb)}｜${r.at}`);
              if (process.env.SNAP && floor.length % 4 === 1) await snapshot(page, r.at);
              if (process.env.HEAP && floor.length % 4 === 1) await heapOf(c2.pid, r.at);
              if (floor.length % 4 === 1) await detail(c.pid, `しぼった後の中身 ${r.at}`);
            }
            if (r.content + r.gpu > peak + 60) { peak = r.content + r.gpu; await detail(c.pid, `中身 ${r.at}`); await detail(g.pid, `絵 ${r.at}`); }
          }
          await new Promise((r) => setTimeout(r, 3000));
        }
      })();
      return page;
    };
    return ctx;
  };
  return b;
};
process.on('exit', () => {
  const by = new Map(); for (const r of rows) { const k = r.at.split(' ').slice(0, 3).join(' '), o = by.get(k) ?? { c: 0, g: 0, t: 0, x: 0, all: [] }; o.all.push([r.content, r.gpu]); by.set(k, { all: o.all, c: Math.max(o.c, r.content), g: Math.max(o.g, r.gpu), t: Math.max(o.t, r.content + r.gpu), x: Math.max(o.x, r.tex) }); }
  const mid = (a) => [...a].sort((x, y) => x - y)[a.length >> 1];
  for (const [k, v] of by) console.log(`[場面] ${k}：最大 中身 ${v.c} 絵 ${v.g} 計 ${v.t}MB／ふだん（中央の値） 中身 ${mid(v.all.map((x) => x[0]))} 絵 ${mid(v.all.map((x) => x[1]))} 計 ${mid(v.all.map((x) => x[0] + x[1]))}MB（館内の絵 ${v.x}）`);
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(rows));
});
require(path.resolve(target));
