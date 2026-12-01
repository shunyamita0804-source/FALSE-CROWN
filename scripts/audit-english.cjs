// 英語設定で日本語が出る所の洗い出し（2026-12-01 夜の監査）。画面を開かずに、文章の置き場所を全部数える。
//  1. 画面の文言（locales/ja/ui.json）のうち、英語（locales/en/ui.json）に無いキー
//  2. データ（src/data/*.json）の日本語の文のうち、英語の表（locales/en/data/）に訳が無いもの
//  3. プログラム（src/**/*.ts）に直接書いてある日本語の文字列（注釈は除く。開発者メニューは別に数える）
// 使い方：node scripts/audit-english.cjs [書き出し先.json]
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const JP = /[぀-ヿ一-鿿]/;
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));

// ---- 1. 画面の文言 ----
const ja = read('src/locales/ja/ui.json');
const en = read('src/locales/en/ui.json');
const missing = Object.keys(ja).filter((k) => !(k in en) && JP.test(ja[k]));
const stillJp = Object.keys(en).filter((k) => JP.test(en[k]));
const groupOf = (k) => k.replace(/@.*/, '').split('.')[0];
const uiBy = {};
for (const k of missing) (uiBy[groupOf(k)] ??= []).push(k);

// ---- 2. データ ----
// 英語の出し方が分かっている表：[データ, 英語の表, 訳の数え方]
const EN_DATA = fs.existsSync(path.join(root, 'src/locales/en/data')) ? fs.readdirSync(path.join(root, 'src/locales/en/data')).map((f) => f.replace('.json', '')) : [];
const countJp = (v, skip = /^(note|_note|memo|source|file|dir|id|img|image|bg)$/) => {
  let n = 0, chars = 0;
  const walk = (x) => {
    if (typeof x === 'string') { if (JP.test(x)) { n++; chars += x.length; } } else if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === 'object') for (const [k, y] of Object.entries(x)) { if (!skip.test(k)) walk(y); }
  };
  walk(v);
  return { n, chars };
};
const countAll = (v) => { let n = 0; const walk = (x) => { if (typeof x === 'string') n++; else if (x && typeof x === 'object') Object.values(x).forEach(walk); }; walk(v); return n; };
// データ → 英語の表の名前（同じ名前でない組）
const TABLE_OF = { story_events: 'story', introductions: 'intro', tutorial_voice: 'tutorial', npc_profiles: 'intro' };
const data = [];
for (const f of fs.readdirSync(path.join(root, 'src/data')).filter((x) => x.endsWith('.json'))) {
  const name = f.replace('.json', '');
  const c = countJp(read(`src/data/${f}`));
  if (!c.n) continue;
  const table = EN_DATA.includes(name) ? name : TABLE_OF[name] && EN_DATA.includes(TABLE_OF[name]) ? TABLE_OF[name] : null;
  let enLines = 0, enJp = 0;
  if (table) { const t = read(`src/locales/en/data/${table}.json`); enLines = countAll(t.lines ?? t); enJp = countJp(t).n; }
  data.push({ file: f, ja: c.n, chars: c.chars, table, enLines, enJp });
}

// ---- 3. プログラムに直接書いてある日本語 ----
/** 注釈を取り除き、文字列（'…' "…" `…`）の中身だけを取り出す */
function literals(src) {
  const out = [];
  let i = 0; const n = src.length; let line = 1;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '\n') { line++; i++; continue; }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') { i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { if (src[i] === '\n') line++; i++; } i += 2; continue; }
    if (c === "'" || c === '"') {
      const q = c; let s = ''; const at = line; i++;
      while (i < n && src[i] !== q && src[i] !== '\n') { if (src[i] === '\\') { s += src[i + 1]; i += 2; } else s += src[i++]; }
      i++; out.push({ line: at, text: s }); continue;
    }
    if (c === '`') {
      let s = ''; const at = line; i++; let depth = 0;
      while (i < n) {
        if (src[i] === '\\') { s += src[i + 1]; i += 2; continue; }
        if (depth === 0 && src[i] === '`') break;
        if (src[i] === '$' && src[i + 1] === '{') { depth++; s += '${'; i += 2; continue; }
        if (depth > 0 && src[i] === '}') { depth--; s += '}'; i++; continue; }
        if (src[i] === '\n') line++;
        // 埋め込みの式の中は文として数えない（中の文字列は別に拾えないが、数は少ない）
        if (depth === 0) s += src[i];
        i++;
      }
      i++; out.push({ line: at, text: s }); continue;
    }
    // 正規表現は文字列として拾わない（/[ぁ-ん]/ など）
    if (c === '/' && /[=(,:;!&|?{}\[\s]/.test(src[i - 1] ?? ' ') && d !== ' ') {
      let j = i + 1; let ok = false; let cls = false;
      while (j < n && src[j] !== '\n') { if (src[j] === '\\') { j += 2; continue; } if (src[j] === '[') cls = true; else if (src[j] === ']') cls = false; else if (src[j] === '/' && !cls) { ok = true; break; } j++; }
      if (ok) { i = j + 1; continue; }
    }
    i++;
  }
  return out;
}
const code = [];
const walkDir = (d) => { for (const e of fs.readdirSync(path.join(root, d), { withFileTypes: true })) { const p = `${d}/${e.name}`; if (e.isDirectory()) walkDir(p); else if (/\.ts$/.test(e.name) && !/\.d\.ts$/.test(e.name)) code.push(p); } };
walkDir('src');
const hard = [];
for (const p of code) {
  const lits = literals(fs.readFileSync(path.join(root, p), 'utf8')).filter((l) => JP.test(l.text));
  // 文言の鍵の探し方・口調の判定などに使う 1〜2 文字の記号や、フォント名は文ではない
  const real = lits.filter((l) => !/^[「」、。・…　！？（）：／〜]+$/.test(l.text) && !/Hiragino|Yu Gothic|Noto Sans/.test(l.text));
  if (real.length) hard.push({ file: p, n: real.length, chars: real.reduce((a, l) => a + l.text.length, 0), sample: real.slice(0, 4).map((l) => `${l.line}: ${l.text.slice(0, 40)}`), all: real });
}
hard.sort((a, b) => b.n - a.n);

const report = {
  ui: { ja: Object.keys(ja).length, en: Object.keys(en).length, missing: missing.length, stillJp, groups: Object.fromEntries(Object.entries(uiBy).sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [k, v.length])) },
  data,
  code: hard.map(({ all, ...h }) => h),
};
console.log(`画面の文言：日本語 ${report.ui.ja} キー、英語に無い ${report.ui.missing} キー（英語の中に日本語が残る ${stillJp.length}）`);
console.log('  まとまりごと：' + Object.entries(report.ui.groups).map(([k, v]) => `${k} ${v}`).join('、'));
console.log('データ（日本語の文の数／英語の表）：');
for (const d of data.sort((a, b) => b.ja - a.ja)) console.log(`  ${d.file.padEnd(24)} ${String(d.ja).padStart(5)} 文 ${String(d.chars).padStart(6)} 字  ${d.table ? `英語の表 ${d.table}（${d.enLines} 行）` : '英語の表なし'}`);
const dev = hard.filter((h) => /^src\/dev\//.test(h.file));
const game = hard.filter((h) => !/^src\/dev\//.test(h.file));
console.log(`プログラムに直接書いた日本語：${game.reduce((a, h) => a + h.n, 0)} 個（${game.length} ファイル）＋開発者メニュー ${dev.reduce((a, h) => a + h.n, 0)} 個`);
for (const h of game.slice(0, 40)) console.log(`  ${h.file.padEnd(34)} ${String(h.n).padStart(4)}  ${h.sample[0]}`);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify({ ...report, uiMissing: uiBy, codeAll: hard }, null, 1));
