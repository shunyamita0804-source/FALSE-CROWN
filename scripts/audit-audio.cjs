// 音の点検（2026-12-01 夜の監査）。画面を開かずに、表と置いてある音源を突き合わせる。
//  1. ボイス（data/voice.json）：表にあるのに音源が無い／置いてあるのに表に無い／改名で鳴らない（spokenName）
//  2. 進行役の声（tutorial_voice・match_intro・announcer・introductions）：表にあるのに音源が無い
//  3. BGM（data/bgm.json）：音源の有無、プログラムから呼ばれない場面、表に無い音源
//  4. 効果音：表にあるのに音源が無い
// 使い方：node scripts/audit-audio.cjs [書き出し先.json]
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const A = path.join(root, 'public/assets');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const has = (p) => fs.existsSync(path.join(A, p));
const ls = (d) => (fs.existsSync(path.join(A, d)) ? fs.readdirSync(path.join(A, d), { withFileTypes: true }) : []);
const walk = (d, out = []) => { for (const e of ls(d)) { if (e.isDirectory()) walk(`${d}/${e.name}`, out); else out.push(`${d}/${e.name}`); } return out; };
const src = (() => { const out = []; const w = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) w(p); else if (/\.(ts|json)$/.test(e.name)) out.push(fs.readFileSync(p, 'utf8')); } }; w(path.join(root, 'src')); return out.join('\n'); })();
const rep = {};

// 1. ボイス
const voice = read('src/data/voice.json');
const names = read('src/data/npc_names.json');
const used = new Set();
const v = { missing: [], perChar: {}, renamed: [] };
for (const [id, c] of Object.entries(voice.characters)) {
  const all = { ...c.clips, ...(c.extra ?? {}) };
  let ok = 0;
  for (const [cat, clip] of Object.entries(all)) {
    const p = `${c.dir}/${clip.file}`;
    used.add(p);
    if (has(p)) ok++; else v.missing.push(`${id} ${cat} ${clip.file}`);
    if (clip.spokenName) v.renamed.push(`${id} ${cat} 名乗り「${clip.spokenName}」`);
  }
  v.perChar[id] = `${ok}/${Object.keys(all).length}`;
}
// 2. 進行役など：file と dir を持つ表を全部たどる
const gm = { missing: [], total: 0 };
const collect = (x, dir) => {
  if (Array.isArray(x)) return x.forEach((y) => collect(y, dir));
  if (!x || typeof x !== 'object') return;
  const d = typeof x.dir === 'string' ? x.dir : dir;
  if (typeof x.file === 'string' && /\.(mp3|ogg|wav|m4a)$/.test(x.file)) {
    const p = x.file.includes('/') ? x.file : d ? `${d}/${x.file}` : null;
    if (p) { gm.total++; used.add(p); if (!has(p)) gm.missing.push(p); }
  }
  for (const y of Object.values(x)) collect(y, d);
};
for (const f of ['tutorial_voice', 'match_intro', 'announcer', 'introductions', 'story_events', 'life_scenes']) { try { collect(read(`src/data/${f}.json`), null); } catch { /* 無い表は飛ばす */ } }
const onDisk = walk('audio/voice');
const stray = onDisk.filter((p) => !used.has(p) && !src.includes(path.basename(p)));
rep.voice = { ...v, gm, onDisk: onDisk.length, stray: stray.length, strayByDir: stray.reduce((a, p) => { const k = path.dirname(p); a[k] = (a[k] ?? 0) + 1; return a; }, {}), strayList: stray };

// 3. BGM
const bgm = read('src/data/bgm.json');
const b = { scenes: Object.keys(bgm.scenes).length, missing: [], uncalled: [], strayFiles: [] };
const bgmFiles = new Set();
for (const [id, def] of Object.entries(bgm.scenes)) {
  const cand = [`audio/bgm/${def.file}`, `audio/bgm/${def.file}.mp3`, `audio/bgm/${def.file}.ogg`, `audio/bgm/${def.file}.m4a`];
  const hit = cand.find(has);
  if (hit) bgmFiles.add(hit); else b.missing.push(`${id} ${def.file}`);
  const code = src.replace(/"scenes"[\s\S]*?"credits"/, '');
  if (!new RegExp(`['"\`]${id}['"\`]`).test(code)) b.uncalled.push(id);
}
b.strayFiles = walk('audio/bgm').filter((p) => /\.(mp3|ogg|m4a|wav)$/.test(p) && !bgmFiles.has(p)).map((p) => `${p} ${(fs.statSync(path.join(A, p)).size / 1e6).toFixed(1)}MB`);
rep.bgm = b;

// 4. 効果音
const m = /export const SE = \{([\s\S]*?)\} as const/.exec(fs.readFileSync(path.join(root, 'src/audio/audio.ts'), 'utf8'));
const seNames = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
const seFiles = walk('audio/se').map((p) => path.basename(p));
rep.se = { names: seNames.length, missing: seNames.filter((n) => !seFiles.some((f) => f === n || f.replace(/\.[a-z0-9]+$/, '') === n)), onDisk: seFiles.length, unused: seFiles.filter((f) => !seNames.some((n) => f === n || f.replace(/\.[a-z0-9]+$/, '') === n)).length };

console.log(`ボイス：音源 ${rep.voice.onDisk} 個。表にあるのに無い ${v.missing.length}、進行役など ${gm.total} 個中 無い ${gm.missing.length}、表から呼ばれない音源 ${stray.length}`);
for (const x of [...v.missing, ...gm.missing].slice(0, 30)) console.log('  無い: ' + x);
console.log('  呼ばれない音源（置き場所ごと）:', JSON.stringify(rep.voice.strayByDir));
console.log(`BGM：場面 ${b.scenes}。音源が無い ${b.missing.length}（${b.missing.join('、')}）、呼ばれない場面 ${b.uncalled.length}（${b.uncalled.join('、')}）`);
console.log('  表に無い音源:', b.strayFiles.join('、'));
console.log(`効果音：論理名の音源 ${rep.se.names} 個、無い ${rep.se.missing.length}（${rep.se.missing.join('、')}）、置いてあるが使わない ${rep.se.unused} 個／${rep.se.onDisk}`);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(rep, null, 1));
