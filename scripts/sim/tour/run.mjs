#!/usr/bin/env node
/**
 * 大会全体の難しさを測る（docs/tour_difficulty.md）。
 *   node scripts/sim/tour/run.mjs [--n 200] [--from 0] [--hero pro,mid,new] [--level easy,normal,hard] [--what '{"medals":10}'] [--tag base] [--out /tmp/tour] [--jobs 4] [--sec 540] [--chunk 5] [--report]
 * 終わった分は残るので、同じ指定でもう一度流すと続きから。--report は数字だけ出す。
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus } from 'node:os';
import { fileURLToPath } from 'node:url';

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i < 0 ? d : process.argv[i + 1]; };
const root = fileURLToPath(new URL('../../..', import.meta.url)), OUT = arg('out', '/tmp/tour'), TAG = arg('tag', 'base');
const heroes = arg('hero', 'pro,mid,new').split(','), levels = arg('level', 'easy,normal,hard').split(',');
const N = Number(arg('n', 200)), FROM = Number(arg('from', 0)), CHUNK = Number(arg('chunk', 5)), what = JSON.parse(arg('what', '{}'));
const dir = `${OUT}/${TAG}`, dist = `${OUT}/dist-${TAG}`;
mkdirSync(dir, { recursive: true });
const run = (cmd, args, env = {}) => new Promise((ok) => { const p = spawn(cmd, args, { cwd: root, stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, ...env } }); p.on('exit', (c) => ok(c)); });

if (!process.argv.includes('--report')) {
  if (await run('npx', ['vite', 'build', '--config', 'scripts/sim/tour/build.config.mjs'], { TOUR_DIST: dist })) process.exit(1);
  const jobs = [];
  for (let i = 0; i < N; i += CHUNK) for (const level of levels) for (const hero of heroes) jobs.push({ hero, level, from: FROM + i, n: Math.min(CHUNK, N - i), what });
  const end = Date.now() + Number(arg('sec', 540)) * 1000;
  let left = jobs.filter((j) => !existsSync(`${dir}/${j.hero}_${j.level}_${j.from}.json`));
  await Promise.all(Array.from({ length: Number(arg('jobs', cpus().length)) }, async () => {
    while (left.length && Date.now() < end) { const j = left.shift(); await run('node', [`${dist}/tour.js`, JSON.stringify(j), `${dir}/${j.hero}_${j.level}_${j.from}.json`]); }
  }));
  if (left.length) console.log(`時間で止めた。残り ${left.length} 束（同じ指定でもう一度流すと続きから）`);
}

// ---------------- まとめ ----------------
const pct = (a, n) => (n ? Math.round((1000 * a) / n) / 10 : NaN), se = (p, n) => (n ? Math.round(10 * Math.sqrt(Math.max(p * (100 - p), 1) / n)) / 10 : NaN);
const cells = {};
for (const f of readdirSync(dir).filter((x) => /^[a-z]+_[a-z]+_\d+\.json$/.test(x))) { const x = JSON.parse(readFileSync(`${dir}/${f}`)); const c = (cells[`${x.job.hero}_${x.job.level}`] ??= { runs: [], bad: {} }); c.runs.push(...x.runs); for (const [k, n] of Object.entries(x.bad)) c.bad[k] = (c.bad[k] ?? 0) + n; }
const sum = {};
for (const [key, { runs, bad }] of Object.entries(cells)) {
  const ok = runs.filter((r) => !r.err), n = ok.length, days = [];
  let live = 1;
  for (let d = 1; d <= 10; d++) {
    const xs = ok.map((r) => r.days[d - 1]), ab = xs.filter((x) => x.abyss).length, go = xs.filter((x) => x.pr), out = xs.filter((x) => x.out).length;
    const p = out / n; live *= 1 - p;
    days.push({ d, main: xs[0]?.main, abyss: pct(ab, n), top: pct(xs.filter((x) => x.rank === 1).length, n), saved: pct(xs.filter((x) => x.saved).length, n), go: pct(go.length, n), winAbyss: pct(go.filter((x) => x.prank === 1).length, go.length), outAbyss: pct(out, go.length), out: pct(out, n), left: Math.round(live * 1000) / 10, real: pct(ok.filter((r) => !r.dead || r.dead > d).length, n), medals: Math.round(10 * xs.reduce((a, x) => a + x.medals, 0) / n) / 10 });
  }
  const fw = ok.filter((r) => r.finalWin).length / n, win = pct(ok.filter((r) => r.win).length, n), est = Math.round(live * fw * 1000) / 10;
  const pr = {}; for (const r of ok) for (const x of r.days) if (x.pr) { const q = (pr[`${x.pr}/${x.pn}`] ??= [0, 0, 0]); q[0]++; q[1] += x.out; q[2] += x.prank === 1 ? 1 : 0; }
  sum[key] = { n, err: runs.length - n, err1: runs.find((r) => r.err)?.err, bad, puzzle1: pct(ok.filter((r) => r.tie === 1).length, n), puzzleAvg: Math.round(10 * ok.reduce((a, r) => a + r.tie, 0) / n) / 10, win, winSe: se(win, n), est, final: pct(fw * n, n), avgDay: Math.round(10 * ok.reduce((a, r) => a + (r.dead || 11), 0) / n) / 10, days, prison: Object.fromEntries(Object.entries(pr).sort().map(([k, [a, b, c]]) => [k, { n: a, out: pct(b, a), top: pct(c, a) }])) };
}
writeFileSync(`${dir}/summary.json`, JSON.stringify(sum, null, 1));
for (const [key, c] of Object.entries(sum)) {
  console.log(`\n■ ${key}  ${c.n}回${c.err ? `（失敗 ${c.err}：${c.err1}）` : ''}  優勝 ${c.win}%±${c.winSe}（日ごとの割合を掛けた値 ${c.est}%）  決勝に出た時の勝率 ${c.final}%  パズル1位 ${c.puzzle1}%・平均${c.puzzleAvg}位  平均で残った日 ${c.avgDay}${Object.keys(c.bad).length ? `  無効な手 ${JSON.stringify(c.bad)}` : ''}`);
  console.log(' 日  競技   奈落へ  1位  救い | 奈落で最下位  奈落で1位 | その日に脱落  残る率(計算) 残る率(実際)  持ちメダル');
  for (const x of c.days) console.log(` ${String(x.d).padStart(2)}  ${(x.main ?? '').padEnd(6)}${String(x.abyss).padStart(5)} ${String(x.top).padStart(5)} ${String(x.saved).padStart(5)} | ${String(x.outAbyss).padStart(8)} ${String(x.winAbyss).padStart(10)} | ${String(x.out).padStart(8)} ${String(x.left).padStart(10)} ${String(x.real).padStart(10)} ${String(x.medals).padStart(9)}`);
}
