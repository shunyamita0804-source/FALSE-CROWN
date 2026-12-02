// 素材の点検（2026-12-01 夜の監査）：使っていない素材と、参照しているのに無い素材を洗い出す。
// 参照の探し方：src の全ファイル（ts・json・css）と index.html の中に、素材のパス（拡張子なし、@2x なし）か、その最後の名前が文字列として出てくるか。
// 人物の絵（characters/<人>/…）と声（audio/voice/<人>/…）は、フォルダ名（人の ID）と種類（walk・portrait_smile など）の組み合わせで作るので、種類の名前で探す。
// node scripts/audit-assets.cjs [書き出し先.json]
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const walk = (d, out = []) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };
const assets = walk(path.join(root, 'public/assets')).map((p) => ({ rel: path.relative(path.join(root, 'public/assets'), p).split(path.sep).join('/'), size: fs.statSync(p).size })).filter((a) => !/\.(gitkeep|txt|md|csv)$/.test(a.rel));
const srcFiles = [...walk(path.join(root, 'src')), path.join(root, 'index.html'), path.join(root, 'vite.config.ts')].filter((p) => /\.(ts|json|css|html)$/.test(p));
const text = srcFiles.map((p) => fs.readFileSync(p, 'utf8')).join('\n');
const has = (s) => text.includes(s);
const unused = []; const used = [];
for (const a of assets) {
  const noext = a.rel.replace(/\.[a-z0-9]+$/i, '');
  const base = noext.replace(/@2x$/, '');
  const name = base.split('/').pop();
  const dir = base.split('/').slice(0, -1).join('/');
  let ok = has(base) || has(noext);
  // 人物：characters/<id>/<種類>。種類の名前（walk、stand、sit、face、portrait_xxx …）がコードにあれば使っている
  if (!ok && /^characters\//.test(base)) ok = has(`/${name}`) || has(`'${name}'`) || has(`"${name}"`) || has(`\`${name}`) || (/^portrait_/.test(name) && (has(`'${name.slice(9)}'`) || has(`"${name.slice(9)}"`)));
  // 声：フォルダ（dir）と、ファイル名（番号つき）のどちらかが表にあれば使っている
  if (!ok && /^audio\//.test(base)) ok = has(`${name}.`) || has(`"${name}"`) || has(`'${name}'`) || has(`/${name}`);
  // 名前を組み立てて読む素材（ui/…/xxx_${状態} など）：フォルダがコードにあり、名前の前半（最後の _ より前）もコードにある
  if (!ok && dir && has(dir + '/')) { const stem = name.replace(/_[^_]+$/, ''); ok = stem.length > 2 && (has(`${stem}_`) || has(`'${stem}'`)); if (ok) a.weak = true; }
  (ok ? used : unused).push(a);
}
const sum = (xs) => xs.reduce((n, a) => n + a.size, 0);
const byDir = {};
for (const a of unused) { const k = a.rel.split('/').slice(0, 2).join('/'); (byDir[k] ??= { n: 0, size: 0 }); byDir[k].n++; byDir[k].size += a.size; }
console.log(`素材 ${assets.length} 個 ${(sum(assets) / 1e6).toFixed(0)}MB ／ 使っている ${used.length} 個（うち名前の前半だけ一致 ${used.filter((a) => a.weak).length}）／ 参照が見つからない ${unused.length} 個 ${(sum(unused) / 1e6).toFixed(0)}MB`);
for (const [k, v] of Object.entries(byDir).sort((a, b) => b[1].size - a[1].size)) console.log(`  ${k.padEnd(28)} ${String(v.n).padStart(4)} 個 ${(v.size / 1e6).toFixed(1).padStart(6)}MB`);
// 参照しているのに無い素材：コードの中の 'maps/…' 'props/…' 'ui/…' 'backgrounds/…' 'audio/…' の形の文字列
const set = new Set(assets.map((a) => a.rel.replace(/\.[a-z0-9]+$/i, '').replace(/@2x$/, '')));
const full = new Set(assets.map((a) => a.rel));
const missing = new Set();
for (const m of text.matchAll(/['"`]((?:maps|props|ui|backgrounds|audio|characters|tilesets)\/[A-Za-z0-9_\-./@]+)['"`]/g)) {
  const p = m[1]; if (p.endsWith('/') || p.includes('${')) continue;
  const noext = p.replace(/\.[a-z0-9]+$/i, '');
  if (!set.has(noext) && !full.has(p) && !set.has(noext.replace(/@2x$/, '')) && ![...set].some((s) => s.startsWith(p + '/') || s.startsWith(p))) missing.add(p);
}
console.log(`参照しているのに無い（名前を組み立てる途中の文字列も混じる）：${missing.size} 個`);
console.log([...missing].slice(0, 80).join('\n'));
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ unused: unused.map((a) => [a.rel, a.size]), missing: [...missing], byDir }, null, 1));
