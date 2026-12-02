// 英語の画面文言の足し込み：node scripts/merge-en-ui.cjs 追加分.json
// locales/en/ui.json の並びや改行を崩さず、末尾に 1 行で足す。日本語側に無いキー、{変数} が合わないキーは止める。
const fs = require('fs');
const path = require('path');
const enPath = path.join(__dirname, '../src/locales/en/ui.json');
const ja = JSON.parse(fs.readFileSync(path.join(__dirname, '../src/locales/ja/ui.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
const add = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const vars = (s) => [...new Set(s.match(/\{[a-zA-Z0-9_:]+\}/g) ?? [])].sort().join(',');
const bad = [];
const parts = [];
for (const [k, v] of Object.entries(add)) {
  if (!(k in ja)) { bad.push(`日本語に無い: ${k}`); continue; }
  if (k in en) { bad.push(`英語に既にある: ${k}`); continue; }
  if (vars(ja[k]) !== vars(v)) { bad.push(`変数が違う: ${k}  ${vars(ja[k])} / ${vars(v)}`); continue; }
  if (/[぀-ヿ一-鿿]/.test(v)) { bad.push(`日本語が残る: ${k}`); continue; }
  parts.push(`${JSON.stringify(k)}: ${JSON.stringify(v)}`);
}
if (bad.length) { console.log(bad.join('\n')); process.exit(1); }
const raw = fs.readFileSync(enPath, 'utf8').replace(/\s*\}\s*$/, '');
fs.writeFileSync(enPath, `${raw},\n  ${parts.join(', ')}\n}\n`);
JSON.parse(fs.readFileSync(enPath, 'utf8'));
console.log(`足した ${parts.length} キー`);
