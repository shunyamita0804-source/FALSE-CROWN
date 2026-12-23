// 画面の点検用フック：既存の確認スクリプトに差し込んで、通った画面すべてで
// 「文字が枠からはみ出す・切れる」「文字どうしが重なる」「ボタンどうしが重なる」「ボタンが他の物に隠れる」「画面の外」を拾う。
// 使い方（npm run build の後）：
//   AUDIT_OUT=/tmp/audit AUDIT_LANG=en sh scripts/with-preview.sh node -r ./scripts/ui-audit-hook.cjs scripts/check-xxx.cjs
// AUDIT_LANG=en で最初から英語（保存済みの設定に lang を書く）。見つけた物は AUDIT_OUT/issues.jsonl に 1 行ずつ、初出は写真（赤枠つき）。
const fs = require('fs');
const path = require('path');
const pw = require('playwright');
const { iosFonts } = require('./iphone.cjs');

const OUT = process.env.AUDIT_OUT || '/tmp/ui-audit';
const LANG = process.env.AUDIT_LANG || '';
const TAG = process.env.AUDIT_TAG || path.basename(process.argv[1] || 'run', '.cjs');
fs.mkdirSync(OUT, { recursive: true });
const seen = new Set();
let shotN = 0;

// ページの中で動く検出（文字列で渡す）
const DETECT = `(() => {
  if (window.__uiAudit) return;
  const vis = (e) => { if (!e || !e.isConnected) return false; const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none') return false; const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; let p = e; while (p && p !== document.body) { const s = getComputedStyle(p); if (parseFloat(s.opacity) < 0.05) return false; p = p.parentElement; } return true; };
  const skipRoot = (e) => !!e.closest('.dev-sec, [data-dev], .devmenu, .layer-covered, #fade, .toast, .fx-only, [aria-hidden="true"]');
  const isFrame = (e) => {
    if (e.matches('button, .btn, .tag, .panel, .card, input, .chip, .hud-cell, .bubble, .dlg, .dlg-box, .plate, .badge')) return true;
    const cs = getComputedStyle(e);
    const bg = cs.backgroundColor; const hasBg = bg && bg !== 'transparent' && !/rgba\\([^)]*,\\s*0\\)$/.test(bg);
    const hasImg = cs.backgroundImage && cs.backgroundImage !== 'none';
    const hasBorder = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderLeftWidth) > 0 && cs.borderTopStyle !== 'none';
    const hasBI = cs.borderImageSource && cs.borderImageSource !== 'none';
    return hasBg || hasImg || hasBorder || hasBI;
  };
  const desc = (e) => { const c = (typeof e.className === 'string' ? e.className : '').split(/\\s+/).filter(Boolean).slice(0, 3).join('.'); return e.tagName.toLowerCase() + (c ? '.' + c : ''); };
  const clipAnc = (e) => { let p = e.parentElement; while (p && p !== document.body) { const s = getComputedStyle(p); if (/(auto|scroll)/.test(s.overflowY + s.overflowX)) return p; p = p.parentElement; } return null; };
  // 祖先の overflow で切られた後の、実際に見えている範囲
  const visRect = (e, r0) => { let r = r0 || e.getBoundingClientRect(); let L = r.left, T = r.top, R = r.right, B = r.bottom; let p = e.parentElement; while (p && p !== document.body) { const s = getComputedStyle(p); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const q = p.getBoundingClientRect(); L = Math.max(L, q.left); T = Math.max(T, q.top); R = Math.min(R, q.right); B = Math.min(B, q.bottom); } p = p.parentElement; } return R - L > 1 && B - T > 1 ? { left: L, top: T, right: R, bottom: B, width: R - L, height: B - T } : null; };
  window.__uiAudit = () => {
    const out = [];
    const W = window.innerWidth, H = window.innerHeight;
    const sp = getComputedStyle(document.getElementById('safe-probe') || document.body); const SL = parseFloat(sp.paddingLeft) || 0, SR = W - (parseFloat(sp.paddingRight) || 0), SB = H - (parseFloat(sp.paddingBottom) || 0);
    const all = [...document.querySelectorAll('#ui > .layer')]; let lm = -1; all.forEach((l, i) => { if (!l.classList.contains('layer-passive') && !l.classList.contains('layer-covered')) lm = i; });
    const roots = all.filter((l, i) => i >= lm && !l.classList.contains('layer-covered') && !l.querySelector('.dev-sec'));
    // ホールの大型スクリーン・題名の演出（#ui の外、body に直に置く物）
    const extra = [...document.querySelectorAll('#world-screen.on .ws-inner, .world-panel.on, .scr-zoom-frame, .cin-chat-full, .daycard')].filter(vis);
    const texts = [];
    for (const root of [...roots, ...extra]) {
      const inWorld = extra.includes(root);
      const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) {
        const n = w.currentNode; const v = n.textContent.trim(); if (!v) continue;
        const el = n.parentElement; if (!el || (!inWorld && skipRoot(el)) || !vis(el)) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        const rects = [...rg.getClientRects()].filter((r) => r.width > 1 && r.height > 1);
        if (!rects.length) continue;
        const sc = clipAnc(el); const scR = sc ? sc.getBoundingClientRect() : null;
        // スクロールの中で見えていない部分は数えない
        const vr = scR ? rects.filter((r) => r.bottom > scR.top + 2 && r.top < scR.bottom - 2) : rects;
        if (!vr.length) continue;
        texts.push({ n, el, v, rects: vr });
        // B：文字が枠の外へ
        let f = el; while (f && f !== root && !isFrame(f)) f = f.parentElement;
        if (f && f !== root && f.isConnected) {
          const fr = f.getBoundingClientRect();
          const tol = 3;
          const bad = vr.find((r) => r.left < fr.left - tol || r.right > fr.right + tol || r.top < fr.top - tol - 2 || r.bottom > fr.bottom + tol + 2);
          if (bad && fr.width > 8 && fr.height > 8) out.push({ kind: 'text-outside-frame', text: v.slice(0, 40), el: desc(el), frame: desc(f), r: [bad.left, bad.top, bad.right, bad.bottom].map(Math.round), fr: [fr.left, fr.top, fr.right, fr.bottom].map(Math.round) });
        }
        // E：画面の外
        const off = vr.find((r) => r.left < SL - 2 || r.right > SR + 2 || r.top < -2 || r.bottom > SB + 2);
        if (off && !sc && !inWorld) out.push({ kind: 'text-offscreen', text: v.slice(0, 40), el: desc(el), r: [off.left, off.top, off.right, off.bottom].map(Math.round) });
      }
      // G：縦に送らないと見えない部分がある欄（本人が「見切れ」と感じやすい。一覧など、わざと送る欄は見て除く）
      root.querySelectorAll('*').forEach((e) => {
        if (!vis(e) || skipRoot(e)) return; const cs = getComputedStyle(e);
        if (!/(auto|scroll)/.test(cs.overflowY) || e.scrollHeight <= e.clientHeight + 4 || !e.textContent.trim()) return;
        const er = e.getBoundingClientRect(); out.push({ kind: 'scrolls', text: e.textContent.trim().slice(0, 24), el: desc(e), hidden: e.scrollHeight - e.clientHeight, r: [er.left, er.top, er.right, er.bottom].map(Math.round) });
      });
      // A：切れている（overflow:hidden で中身がはみ出す・省略記号）
      [...(inWorld ? [root] : []), ...root.querySelectorAll('*')].forEach((e) => {
        if ((!inWorld && skipRoot(e)) || !vis(e) || !e.textContent.trim()) return;
        if (e.matches('svg, svg *, canvas, img')) return;
        const cs = getComputedStyle(e);
        const clipX = /(hidden|clip)/.test(cs.overflowX), clipY = /(hidden|clip)/.test(cs.overflowY);
        if (!clipX && !clipY) return;
        const ox = clipX && e.scrollWidth > e.clientWidth + 2, oy = clipY && e.scrollHeight > e.clientHeight + 3;
        if (ox || oy) {
          // 中の文字が本当に枠の外にあるか（装飾の絵だけのはみ出しは除く）
          const er = e.getBoundingClientRect();
          const w2 = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let hit = null;
          while (w2.nextNode()) { const t = w2.currentNode; if (!t.textContent.trim() || !vis(t.parentElement)) continue; const rg = document.createRange(); rg.selectNodeContents(t); for (const r of rg.getClientRects()) { if (r.width < 1) continue; if (r.right > er.right + 1.5 || r.left < er.left - 1.5 || r.bottom > er.bottom + 2 || r.top < er.top - 2) { hit = t.textContent.trim(); break; } } if (hit) break; }
          if (hit) out.push({ kind: 'clipped', text: hit.slice(0, 40), el: desc(e), r: [er.left, er.top, er.right, er.bottom].map(Math.round) });
        }
        if (cs.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) { const er = e.getBoundingClientRect(); out.push({ kind: 'ellipsis', text: e.textContent.trim().slice(0, 40), el: desc(e), r: [er.left, er.top, er.right, er.bottom].map(Math.round) }); }
      });
      // D：ボタンが他の物に隠れて押せない（中心が別の物）
      root.querySelectorAll('button, .btn').forEach((b) => {
        if (skipRoot(b) || !vis(b) || b.disabled) return;
        const r = b.getBoundingClientRect(); const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
        if (cx < 0 || cy < 0 || cx > W || cy > H) return;
        const sc = clipAnc(b); if (sc) { const s = sc.getBoundingClientRect(); if (cy < s.top || cy > s.bottom) return; }
        const top = document.elementFromPoint(cx, cy);
        if (top && !b.contains(top) && !top.contains(b) && !top.closest('#fade, .toast') && getComputedStyle(top).pointerEvents !== 'none') out.push({ kind: 'button-covered', text: (b.textContent.trim() || b.getAttribute('aria-label') || '').slice(0, 30), el: desc(b), by: desc(top) + ' ' + (top.textContent || '').trim().slice(0, 20), r: [r.left, r.top, r.right, r.bottom].map(Math.round) });
      });
    }
    // C：文字どうしの重なり（別の文字の行どうしが大きく重なる）
    const runs = [];
    for (const t of texts) for (const r0 of t.rects) { const r = visRect(t.el, r0); if (r) runs.push({ t, r }); }
    for (let i = 0; i < runs.length; i++) for (let j = i + 1; j < runs.length; j++) {
      const a = runs[i], b = runs[j]; if (a.t === b.t) continue;
      if (a.t.el.contains(b.t.el) && a.t.el === b.t.el) continue;
      const ix = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), iy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (ix <= 2 || iy <= 2) continue;
      const area = ix * iy, small = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
      if (area < small * 0.25) continue;
      // 同じ文字の影・縁取り（同じ文字が同じ位置）は除く
      if (a.t.v === b.t.v) continue;
      out.push({ kind: 'text-overlap', text: a.t.v.slice(0, 24) + ' × ' + b.t.v.slice(0, 24), el: desc(a.t.el) + ' / ' + desc(b.t.el), r: [Math.max(a.r.left, b.r.left), Math.max(a.r.top, b.r.top), Math.min(a.r.right, b.r.right), Math.min(a.r.bottom, b.r.bottom)].map(Math.round) });
    }
    // F：ボタンどうしの重なり
    const btns = roots.flatMap((rt) => [...rt.querySelectorAll('button, .btn')]).filter((b) => vis(b) && !skipRoot(b));
    for (let i = 0; i < btns.length; i++) for (let j = i + 1; j < btns.length; j++) {
      const a = btns[i], b = btns[j]; if (a.contains(b) || b.contains(a)) continue;
      const ra = visRect(a), rb = visRect(b); if (!ra || !rb) continue;
      const ix = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left), iy = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
      if (ix > 3 && iy > 3) out.push({ kind: 'button-overlap', text: (a.textContent.trim().slice(0, 16) || desc(a)) + ' × ' + (b.textContent.trim().slice(0, 16) || desc(b)), el: desc(a) + ' / ' + desc(b), r: [Math.max(ra.left, rb.left), Math.max(ra.top, rb.top), Math.min(ra.right, rb.right), Math.min(ra.bottom, rb.bottom)].map(Math.round) });
    }
    return out;
  };
  let busy = false;
  setInterval(async () => {
    if (busy || !window.__uiAuditReport || !document.getElementById('ui')) return;
    busy = true;
    try { const iss = window.__uiAudit(); if (iss.length) await window.__uiAuditReport(iss, document.documentElement.lang); } catch (e) { /* 次へ */ }
    busy = false;
  }, 600);
})();`;

async function hook(ctx) {
  if (ctx.__audited) return ctx; ctx.__audited = true;
  await iosFonts(ctx);
  if (LANG) await ctx.addInitScript((lang) => { try { const k = 'fc.meta'; const m = JSON.parse(localStorage.getItem(k) || '{}'); m.settings = { ...(m.settings || {}), lang }; localStorage.setItem(k, JSON.stringify(m)); } catch {} }, LANG);
  await ctx.addInitScript({ content: `document.addEventListener('DOMContentLoaded', () => { ${DETECT} });` });
  await ctx.exposeBinding('__uiAuditReport', async (src, issues, lang) => {
    const page = src.page; const fresh = [];
    for (const i of issues) { const key = i.kind === 'scrolls' ? `${lang}|${i.kind}|${i.el}` : `${lang}|${i.kind}|${i.text}|${i.el}`; if (seen.has(key)) continue; seen.add(key); fresh.push(i); }
    if (!fresh.length) return;
    const n = ++shotN; const file = `${TAG}_${lang}_${String(n).padStart(3, '0')}.png`;
    try {
      await page.evaluate((rs) => { for (const r of rs) { const d = document.createElement('div'); d.className = '__audit_box'; d.style.cssText = `position:fixed;left:${r[0] - 2}px;top:${r[1] - 2}px;width:${r[2] - r[0] + 4}px;height:${r[3] - r[1] + 4}px;border:2px solid red;z-index:99999;pointer-events:none`; document.body.append(d); } }, fresh.map((i) => i.r));
      await page.screenshot({ path: path.join(OUT, file) });
      await page.evaluate(() => document.querySelectorAll('.__audit_box').forEach((d) => d.remove()));
    } catch { /* 閉じた */ }
    for (const i of fresh) { fs.appendFileSync(path.join(OUT, 'issues.jsonl'), JSON.stringify({ run: TAG, lang, shot: file, ...i }) + '\n'); console.log(`  [audit ${lang}] ${i.kind} 「${i.text}」 ${i.el} ${i.frame ? 'in ' + i.frame : ''}${i.by ? ' by ' + i.by : ''} → ${file}`); }
  });
  return ctx;
}

const BrowserProto = Object.getPrototypeOf(Object.getPrototypeOf(pw.chromium)) ; // 使わない
const origLaunch = pw.chromium.launch.bind(pw.chromium);
pw.chromium.launch = async (...a) => {
  const b = await origLaunch(...a);
  const nc = b.newContext.bind(b);
  b.newContext = async (...x) => hook(await nc(...x));
  const np = b.newPage.bind(b);
  b.newPage = async (...x) => { const p = await np(...x); await hook(p.context()); return p; };
  return b;
};
void BrowserProto;
