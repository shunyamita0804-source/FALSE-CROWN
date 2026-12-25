// オフライン用の保存（Service Worker）の確認。配る所もこの台本が持つので、with-preview は要らない。
//   node scripts/check-offline.cjs <dist> [新しい dist] [前に公開した dist]
// - 初めて開いた時に読む量（最初の画面の分＋後ろで貯める分）が多すぎない事、二重に読み込み直さない事
// - 通信を切って開き直しても、タイトルが出て「はじめから」が押せる事。続きからも開ける事
// - 新しい版（または前に公開した版から）に替わった時、1回開くだけで新しい版になり、「新しい版があります」が残らない事
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');
const { chromium } = require('playwright');
const [A, B, OLD] = process.argv.slice(2), PORT = Number(process.env.PORT ?? 4179), BASE = '/FALSE-CROWN/', URL0 = `http://localhost:${PORT}${BASE}`;
const TYPE = { html: 'text/html', js: 'text/javascript', css: 'text/css', json: 'application/json', webmanifest: 'application/manifest+json', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', m4a: 'audio/mp4', mp3: 'audio/mpeg' };
let root = A, up = true, log = [];
const server = http.createServer((q, r) => {
  if (!up) return void q.socket.destroy();
  const u = decodeURIComponent(q.url.split('?')[0]); let f = path.join(root, u.startsWith(BASE) ? u.slice(BASE.length) : 'x'); if (u === BASE) f = path.join(root, 'index.html');
  if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) return void r.writeHead(404).end();
  const st = fs.statSync(f), tag = `"${st.size}-${Math.round(st.mtimeMs)}"`, head = { 'content-type': TYPE[f.split('.').pop()] ?? 'application/octet-stream', etag: tag, 'cache-control': 'max-age=600' };
  if (q.headers['if-none-match'] === tag) { log.push([u, 0]); return void r.writeHead(304, head).end(); }
  log.push([u, st.size]); r.writeHead(200, { ...head, 'content-length': st.size }); fs.createReadStream(f).pipe(r);
});
const build = (d) => JSON.parse(fs.readFileSync(path.join(d, 'version.json'), 'utf8')).build, mb = (n) => +(n / 1e6).toFixed(1), sum = (l) => l.reduce((s, x) => s + x[1], 0);
let bad = 0; const ok = (n, c, d = '') => { if (!c) bad++; console.log(c ? 'OK  ' : 'NG  ', n, d); };
(async () => {
  await new Promise((r) => server.listen(PORT, r)); 
  // 毎回まっさらな、ふつうのブラウザで開く（シークレットの窓は大きなファイルを覚えないので、読む量が実際と変わる）
  const open = async () => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fc-offline-')), c = await chromium.launchPersistentContext(dir, { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }), p = await c.newPage(), errs = []; c.on('close', () => fs.rmSync(dir, { recursive: true, force: true })); p.on('pageerror', (e) => errs.push(String(e).slice(0, 200))); return { c, p, errs }; };
  const title = (p) => p.getByRole('button', { name: 'はじめから', exact: true }).waitFor({ timeout: 25000 }).then(() => true, () => false);
  const ready = (p) => p.evaluate(() => Promise.race([navigator.serviceWorker.ready.then((r) => new Promise((f) => { const go = () => (r.active?.state === 'activated' ? f(true) : setTimeout(go, 100)); go(); })), new Promise((f) => setTimeout(() => f(false), 30000))]));
  const src = (p) => p.evaluate(() => document.querySelector('script[type=module][src]').src.split('/').pop()), entry = (d) => /assets\/(index-[\w-]+\.js)/.exec(fs.readFileSync(path.join(d, 'index.html'), 'utf8'))[1];
  const pages = () => log.filter((x) => x[0] === BASE).length;

  // 1. 初めて開く
  let { c, p, errs } = await open(); await p.goto(URL0); ok('初めて開いてタイトルが出る', await title(p)); await p.waitForTimeout(1500);
  ok('オフライン用の保存が用意できる', await ready(p)); await p.waitForTimeout(4000);
  const again = new Map(); for (const [u, n] of log) again.set(u, [...(again.get(u) ?? []), n]); const dup = [...again.values()].reduce((s, a) => s + a.slice(1).reduce((x, y) => x + y, 0), 0);
  ok('読む量が 30MB まで（圧縮の前）', sum(log) < 30e6, `全部 ${mb(sum(log))}MB・${log.length}件、うち同じ物の読み直し ${mb(dup)}MB`); ok('読み込み直しが起きない', pages() === 1, `${pages()}回`);
  // 2. 遊んで、通信を切って続きから
  await p.evaluate(async () => { const a = await window.__fc.audit(), s = a.useNewDay1(a.newGame({ gender: 'm', name: '試験 太郎', seed: 5, castMode: 'random' })); Object.assign(s.flags, { heroJob: 'student', rules: 'v11', openingDone: true, introDone: true }); localStorage.setItem('fc.devDayLimitOff', '1'); await a.autoAdvance(s, 1, 'free').catch(() => 0); a.saveGame(s); });
  const cont = async () => { const x = p.getByRole('button', { name: 'つづきから', exact: true }); await x.waitFor({ timeout: 25000 }); await p.waitForTimeout(500); await x.tap(); await p.waitForTimeout(6000); return p.evaluate(() => ({ ph: window.__fc.G.state?.phase ?? null, room: window.__fc.G.state?.actors.hero.pos.room ?? null })); };
  await p.reload(); const on = await cont(); ok('通信ありで続きから', !!on.ph, JSON.stringify(on));
  up = false; server.closeAllConnections(); await p.reload(); const off = await cont(); ok('通信を切って続きから', off.ph === on.ph && off.room === on.room, JSON.stringify(off)); if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/offline_game.jpg` });
  ok('画面の誤りが無い', !errs.length, errs.join(' | ')); await c.close();
  // 3. 1回開いただけで、通信を切って開き直す
  up = true; ({ c, p, errs } = await open()); await p.goto(URL0); await title(p); await ready(p); up = false; server.closeAllConnections(); await p.reload(); ok('1回開いた後、通信を切ってもタイトルが出る', await title(p)); await p.waitForTimeout(1000); if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/offline_title.jpg` });
  await p.getByRole('button', { name: 'はじめから', exact: true }).tap(); await p.waitForTimeout(1500); if (process.env.SHOT) await p.screenshot({ path: `${process.env.SHOT}/offline_new.jpg` }); ok('通信なしで「はじめから」を押せる', !(await p.getByRole('button', { name: 'はじめから', exact: true }).isVisible().catch(() => false)) && !errs.length, errs.join(' | '));
  await c.close(); up = true;
  // 4. 版の入れ替え
  for (const [n, from, to] of [['新しい版へ', A, B], ['前に公開した版から', OLD, A]]) {
    if (!from || !to) continue; root = from; ({ c, p, errs } = await open()); await p.goto(URL0); await title(p); await p.waitForTimeout(from === OLD ? 6000 : 0); if (from !== OLD) await ready(p);
    root = to; log = []; await p.goto(URL0); await title(p); await p.waitForTimeout(8000); ok(`${n}：開くと新しい版になる`, (await src(p)) === entry(to), await src(p));
    ok(`${n}：くり返し読み込み直さない`, pages() <= 1, `${pages()}回・${mb(sum(log))}MB`); ok(`${n}：「新しい版があります」が出ない`, !(await p.locator('#update-pill').count()));
    await ready(p); const keys = await p.evaluate(() => caches.keys()); ok(`${n}：前の版の保存が残らない`, keys.filter((k) => k.startsWith('fc-')).every((k) => k.endsWith(build(to))), keys.join(' '));
    up = false; server.closeAllConnections(); await p.reload(); ok(`${n}：通信を切っても新しい版で開く`, (await title(p)) && (await src(p)) === entry(to)); up = true; ok(`${n}：画面の誤りが無い`, !errs.length, errs.join(' | ')); await c.close();
  }
  // 5. 開いたままで版が替わる（タイトルは1分ごとに確かめて入れ替わる。ここでは画面へ戻った時の確かめを使う）
  if (B) { root = A; ({ c, p, errs } = await open()); await p.goto(URL0); await title(p); await ready(p); root = B; log = []; await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(12000); ok('タイトルのまま版が替わると、入れ替わる', (await title(p)) && (await src(p)) === entry(B), `${pages()}回`); await p.waitForTimeout(8000); ok('入れ替わった後、くり返さない', pages() <= 2, `${pages()}回`); await c.close(); }
  server.close(); console.log(bad ? `NG ${bad}` : 'ALL OK'); process.exit(bad ? 1 : 0);
})();
