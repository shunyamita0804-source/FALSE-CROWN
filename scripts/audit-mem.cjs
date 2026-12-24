// メモリの計測（実機ではない）。ほかの確認の台本をそのまま走らせ、その間 2 秒ごとに
//  ・Phaser のテクスチャ（GPU に載る絵）の数と画素の量（幅×高さ×4 バイト）を種類別に
//  ・画面（DOM）に出ている絵の数と画素の量、キャンバスの大きさ
//  ・Chromium の描画プロセスと GPU プロセスの使用メモリ（/proc の RSS）
// を記録し、最後に一番多かった時点と、場面ごとの最大を出す。
//   sh scripts/with-preview.sh node scripts/audit-mem.cjs scripts/check-newday1.cjs [結果の JSON]
// SOAK=30 を付けると、30 秒ごとにごみ集めをしてから「手放されずに残っている物」（JS の記憶・画面の外のキャンバス・音・DOM の数）も測り、
// 日をまたいで増え続けないかを見る。大会を続けて遊ぶのは check-resume.cjs の SPAN：
//   SOAK=30 DAYS=1 SPAN=11 EVERY=99999 sh scripts/with-preview.sh node scripts/audit-mem.cjs scripts/check-resume.cjs out.json
const fs = require('fs');
const path = require('path');
const pw = require('playwright');
const target = process.argv[2];
const outFile = process.argv[3] || null;
process.argv.splice(2, 2);
const samples = [];
const probe = () => {
  const r = { t: performance.now() | 0, tex: {}, texMB: 0, texN: 0, dom: 0, domMB: 0, canvasMB: 0, heapMB: 0, scene: '' };
  try {
    const f = window.__fc && window.__fc.field && window.__fc.field();
    const list = f && f.textures && f.textures.list;
    if (list) for (const [k, tx] of Object.entries(list)) {
      if (k === '__DEFAULT' || k === '__MISSING' || k === '__WHITE' || k === '__NORMAL') continue;
      let px = 0; for (const s of tx.source || []) px += (s.width || 0) * (s.height || 0);
      const kind = k.includes(':') ? k.split(':')[0] + (k.startsWith('asset:') ? ':' + k.split('/')[0].slice(6) : '') : 'other';
      r.tex[kind] = (r.tex[kind] || 0) + px * 4 / 1048576; r.texMB += px * 4 / 1048576; r.texN++;
    }
    const seen = new Map();
    const add = (u, w, h) => { if (u && w && h && !seen.has(u)) seen.set(u, w * h * 4 / 1048576); };
    for (const im of document.images) if (im.complete && im.naturalWidth) add(im.currentSrc || im.src, im.naturalWidth, im.naturalHeight);
    window.__memDims = window.__memDims || new Map();
    for (const el of document.querySelectorAll('#ui *, body > *')) {
      const cs = getComputedStyle(el);
      for (const prop of [cs.backgroundImage, cs.borderImageSource]) {
        if (!prop || prop === 'none') continue;
        for (const m of prop.matchAll(/url\("?([^")]+)"?\)/g)) {
          const u = m[1]; const d = window.__memDims.get(u);
          if (d) add(u, d[0], d[1]); else { window.__memDims.set(u, [0, 0]); const im = new Image(); im.onload = () => window.__memDims.set(u, [im.naturalWidth, im.naturalHeight]); im.src = u; }
        }
      }
    }
    r.dom = seen.size; for (const v of seen.values()) r.domMB += v;
    r.domTop = [...seen.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([u, v]) => `${u.replace(/.*\/assets\//, '')}:${v.toFixed(1)}`);
    for (const c of document.querySelectorAll('canvas')) r.canvasMB += c.width * c.height * 4 / 1048576;
    if (window.__fc && window.__fc.renderStats) r.drawn = window.__fc.renderStats.drawn;
    if (performance.memory) r.heapMB = performance.memory.usedJSHeapSize / 1048576;
    const top = document.querySelector('#ui > .layer.open:last-of-type');
    r.scene = (window.__fc && window.__fc.G && window.__fc.G.state ? `D${window.__fc.G.state.day}:${window.__fc.G.state.actors.hero.pos.room}` : 'title') + (top ? ' ' + (top.className.replace(/\s+/g, '.').slice(0, 40)) : '');
  } catch (e) { r.err = String(e); }
  return r;
};
// 作った物のうち、まだ手放されていない物を数える（WeakRef なので、数えることで残ることはない）
const track = () => {
  const T = { canvas: [], img: [], audio: [] };
  const make = Document.prototype.createElement;
  Document.prototype.createElement = function (n, ...a) { const e = make.call(this, n, ...a); const k = String(n).toLowerCase(); if (k === 'canvas') T.canvas.push(new WeakRef(e)); else if (k === 'img') T.img.push(new WeakRef(e)); return e; };
  const I = window.Image; window.Image = function (...a) { const e = new I(...a); T.img.push(new WeakRef(e)); return e; }; window.Image.prototype = I.prototype;
  const dec = BaseAudioContext.prototype.decodeAudioData;
  BaseAudioContext.prototype.decodeAudioData = function (b, ok, ng) { const p = dec.call(this, b, (x) => { T.audio.push(new WeakRef(x)); ok?.(x); }, ng); p.catch(() => {}); return p; };
  window.__held = () => {
    const out = {}; const MB = 1048576;
    for (const k of ['canvas', 'img', 'audio']) T[k] = T[k].filter((r) => r.deref());
    const cs = T.canvas.map((r) => r.deref()).filter(Boolean), as = T.audio.map((r) => r.deref()).filter(Boolean), im = T.img.map((r) => r.deref()).filter((e) => e && !e.isConnected && e.naturalWidth);
    out.canvasN = cs.length; out.canvasMB = cs.reduce((a, c) => a + c.width * c.height * 4, 0) / MB;
    out.audioN = as.length; out.audioMB = as.reduce((a, b) => a + b.length * b.numberOfChannels * 4, 0) / MB;
    const by = new Map(); for (const e of im) by.set(e.src, e.naturalWidth * e.naturalHeight * 4 / MB);
    out.imgN = by.size; out.imgMB = [...by.values()].reduce((a, b) => a + b, 0);
    const dir = {}; for (const [u, v] of by) { const d = u.replace(/.*\/assets\//, '').split('/').slice(0, 3).join('/'); dir[d] = (dir[d] || 0) + v; }
    out.imgTop = Object.entries(dir).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([d, v]) => `${d}:${v.toFixed(0)}`);
    out.canvasTop = cs.sort((a, b) => b.width * b.height - a.width * a.height).slice(0, 5).map((c) => `${c.width}x${c.height}${c.isConnected ? '' : '(外)'}`);
    return out;
  };
};
const held = [];
const rss = (pid) => { try { return +(/VmRSS:\s+(\d+)/.exec(fs.readFileSync(`/proc/${pid}/status`, 'utf8'))[1]) / 1024; } catch { return 0; } };
const procs = () => {
  const out = { renderer: 0, gpu: 0 };
  for (const d of fs.readdirSync('/proc')) {
    if (!/^\d+$/.test(d)) continue;
    let cmd = ''; try { cmd = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8'); } catch { continue; }
    if (!/chrom/i.test(cmd)) continue;
    if (cmd.includes('--type=renderer')) out.renderer = Math.max(out.renderer, rss(d));
    else if (cmd.includes('--type=gpu-process')) out.gpu += rss(d);
  }
  return out;
};
const origLaunch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (o = {}) => {
  const b = await origLaunch({ ...o, args: [...(o.args || []), '--enable-precise-memory-info'] });
  const origCtx = b.newContext.bind(b);
  b.newContext = async (co) => {
    const ctx = await origCtx(process.env.DPR ? { ...co, deviceScaleFactor: +process.env.DPR } : co);
    if (process.env.SOAK) await ctx.addInitScript(track);
    const origPage = ctx.newPage.bind(ctx);
    ctx.newPage = async () => {
      const page = await origPage();
      // 合成レイヤー（GPU に載る DOM の板）の数と面積：CDP の LayerTree
      let layers = { n: 0, MB: 0 };
      try {
        const cdp = await ctx.newCDPSession(page);
        await cdp.send('LayerTree.enable');
        cdp.on('LayerTree.layerTreeDidChange', (e) => { if (!e.layers) return; let a = 0; for (const l of e.layers) if (l.drawsContent) a += l.width * l.height; layers = { n: e.layers.filter((l) => l.drawsContent).length, MB: a * 4 / 1048576 }; });
      } catch {}
      const iv = setInterval(async () => {
        try { const s = await page.evaluate(probe); Object.assign(s, procs()); s.layers = layers.n; s.layerMB = layers.MB; samples.push(s); } catch {}
      }, 2000);
      page.on('close', () => clearInterval(iv));
      if (process.env.SOAK) {
        const cdp = await ctx.newCDPSession(page); let busy = false;
        const at = Date.now();
        const hv = setInterval(async () => {
          if (busy) return; busy = true;
          try {
            await cdp.send('HeapProfiler.collectGarbage');
            const heap = await cdp.send('Runtime.getHeapUsage'), dom = await cdp.send('Memory.getDOMCounters');
            const h = await page.evaluate(() => window.__held()), s = await page.evaluate(probe);
            const r = { min: +((Date.now() - at) / 60000).toFixed(1), scene: s.scene, tex: s.texMB, texN: s.texN, heap: heap.usedSize / 1048576, nodes: dom.nodes, listeners: dom.jsEventListeners, ...h };
            held.push(r);
            console.log(`[soak] ${r.min}分 ${r.scene} 絵${r.tex.toFixed(0)}MB(${r.texN}) 記憶${r.heap.toFixed(1)}MB DOM${r.nodes} 聞き手${r.listeners} キャンバス${r.canvasMB.toFixed(0)}MB(${r.canvasN}) ${r.canvasTop.slice(0, 3)} 控えの絵${r.imgMB.toFixed(0)}MB(${r.imgN}) ${r.imgTop.slice(0, 4)} 音${r.audioMB.toFixed(0)}MB(${r.audioN})`);
          } catch {} finally { busy = false; }
        }, +process.env.SOAK * 1000);
        page.on('close', () => clearInterval(hv));
      }
      return page;
    };
    return ctx;
  };
  const origClose = b.close.bind(b);
  b.close = async () => { report(); return origClose(); };
  return b;
};
let reported = false;
function report() {
  if (reported) return; reported = true;
  const f = (n) => n.toFixed(0);
  const max = (k) => samples.reduce((a, s) => (s[k] > (a ? a[k] : -1) ? s : a), null);
  for (const k of ['texMB', 'domMB', 'layerMB', 'gpu', 'renderer']) { const s = max(k); if (s) console.log(`[mem] 最大 ${k}=${f(s[k])}MB @${s.scene} tex=${f(s.texMB)}(${s.texN}) dom=${f(s.domMB)}(${s.dom}) canvas=${f(s.canvasMB)} layers=${s.layers}/${f(s.layerMB)}MB heap=${f(s.heapMB)} rend=${f(s.renderer)} gpu=${f(s.gpu)}`); }
  for (let i = 1; i < samples.length; i++) samples[i].fps = samples[i].drawn != null && samples[i - 1].drawn != null ? (samples[i].drawn - samples[i - 1].drawn) * 1000 / Math.max(1, samples[i].t - samples[i - 1].t) : 0;
  const by = {};
  for (const s of samples) { const k = s.scene.split(' ').slice(0, 2).join(' '); by[k] = by[k] || { tex: 0, dom: 0, gpu: 0, rend: 0, lay: 0 }; by[k].lay = Math.max(by[k].lay, s.layerMB || 0); by[k].fps = (by[k].fps || []).concat([+(s.fps || 0).toFixed(0)]); by[k].tex = Math.max(by[k].tex, s.texMB); by[k].dom = Math.max(by[k].dom, s.domMB); by[k].gpu = Math.max(by[k].gpu, s.gpu); by[k].rend = Math.max(by[k].rend, s.renderer); }
  for (const [k, v] of Object.entries(by)) console.log(`[mem] ${k}  tex ${f(v.tex)}  dom ${f(v.dom)}  layers ${f(v.lay)}  gpu ${f(v.gpu)}  renderer ${f(v.rend)}  描いたコマ/秒 ${v.fps.join(',')}`);
  const big = max('texMB'); if (big) console.log('[mem] テクスチャの内訳', JSON.stringify(Object.fromEntries(Object.entries(big.tex).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, +v.toFixed(1)]))));
  const bd = max('domMB'); if (bd) console.log('[mem] 画面の絵の上位', JSON.stringify(bd.domTop));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(held.length ? { samples, held } : samples));
}
process.on('exit', report);
require(path.resolve(target));
