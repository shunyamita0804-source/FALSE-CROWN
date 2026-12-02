// 台詞の点検（2026-12-01 夜の監査）：人ごとの口調のぶれと、台詞の重複を数える。
//  - 人ごとに、一人称（俺・僕・私…）・相手の呼び方（お前・君・あなた・あんた）・丁寧語の割合を出し、少数派の言い方の台詞を「ぶれの候補」として挙げる
//  - 同じ文を複数の人が言っている台詞、同じ人の中で重複している台詞を挙げる
// データの中で、鍵が人の ID（npc_…）になっている所の下の文と、{s: 話し手, t: 文} の形の文を、その人の台詞として集める。
// node scripts/audit-lines.cjs [書き出し先.json]
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const NAMES = JSON.parse(fs.readFileSync(path.join(root, 'src/data/npc_names.json'), 'utf8')).characters;
const short = (id) => NAMES[id]?.ja?.short ?? id;
const lines = []; // {who, text, src}
const JP = /[぀-ヿ一-鿿]/;
const add = (who, text, src) => { if (typeof text === 'string' && JP.test(text) && text.length >= 2) lines.push({ who, text, src }); };
function walk(v, who, src, key) {
  if (typeof v === 'string') { if (who && !/^(place|id|img|file|dir|source|rumor|hint|q|quote|habit|name|job|kana|short)$/.test(key ?? '')) add(who, v, src); return; }
  if (Array.isArray(v)) { v.forEach((x) => walk(x, who, src, key)); return; }
  if (!v || typeof v !== 'object') return;
  // {s: 話し手, t: 文}
  if (typeof v.s === 'string' && typeof v.t === 'string') { if (/^npc_/.test(v.s)) add(v.s, v.t, src); return; }
  for (const [k, x] of Object.entries(v)) {
    if (/^(note|_note)$/.test(k)) continue;
    walk(x, /^npc_\d+_/.test(k) ? k : who, src, k);
  }
}
for (const f of fs.readdirSync(path.join(root, 'src/data')).filter((x) => x.endsWith('.json'))) {
  if (/^(npc_names|npc_hidden|npc_profiles|voice|portraits|stand_align|furniture|bgm)/.test(f)) continue;
  walk(JSON.parse(fs.readFileSync(path.join(root, 'src/data', f), 'utf8')), null, f, null);
}
// 録音済みの声（基準）
const voice = JSON.parse(fs.readFileSync(path.join(root, 'src/data/voice.json'), 'utf8'));
// 文末ごとに分ける
const sentences = (t) => t.replace(/\{[^}]*\}/g, '○').split(/(?<=[。！？!?])|\n/).map((x) => x.trim()).filter(Boolean);
const FIRST = { 俺: /俺|オレ/, 僕: /僕|ボク|ぼく(?!ろ)/, 私: /私|わたし(?!て)|わたくし/, あたし: /あたし|アタシ/, わし: /わし(?![づ])|ワシ/, 自分: /(?<![ご御])自分(は|が|の|も)/ };
const SECOND = { お前: /お前|おまえ|てめ/, 君: /(?<![諸名主])君(?![臨主])|きみ(?!ょ)/, あなた: /あなた|貴方/, あんた: /あんた|アンタ/ };
const POLITE = /(です|ます|ません|でした|ました|でしょう|ください|ましょう)(よ|ね|か|わ|よね|かね)?[。！？!?…」]*$/;
const PLAIN = /(だ|だよ|だね|だな|だろ|だろう|だぞ|じゃん|じゃない|よな|ぜ|かな|ないか|するな|しろ|した|ない|ある|いる|する|なる|思う|わね|わよ|のよ|かしら)[。！？!?…」]*$/;
const by = {};
for (const l of lines) {
  const b = (by[l.who] ??= { n: 0, first: {}, second: {}, polite: 0, plain: 0, sents: 0, list: [] });
  b.n++; b.list.push(l);
  for (const [k, re] of Object.entries(FIRST)) if (re.test(l.text)) b.first[k] = (b.first[k] ?? 0) + 1;
  for (const [k, re] of Object.entries(SECOND)) if (re.test(l.text)) b.second[k] = (b.second[k] ?? 0) + 1;
  for (const s of sentences(l.text)) { b.sents++; if (POLITE.test(s)) b.polite++; else if (PLAIN.test(s)) b.plain++; }
}
const out = { people: {}, crossDup: [], selfDup: [] };
console.log('人ごとの口調（台詞の数／一人称／相手の呼び方／丁寧語の文の割合）');
for (const [id, b] of Object.entries(by).sort()) {
  const top = (o) => Object.entries(o).sort((a, c) => c[1] - a[1]);
  const f = top(b.first), s = top(b.second);
  const pr = b.polite / Math.max(1, b.polite + b.plain);
  const style = pr > 0.7 ? '丁寧' : pr < 0.3 ? 'くだけた' : '混ざる';
  // ぶれの候補：少数派の一人称・呼び方（全体の 25% 未満）、丁寧語の少数派（主流が 70% 以上の時の反対側）
  const odd = [];
  const minor = (cnt, table, kind) => { const tot = cnt.reduce((n, x) => n + x[1], 0); for (const [k, v] of cnt.slice(1)) if (v / tot < 0.25) for (const l of b.list) if (table[k].test(l.text)) odd.push({ kind: `${kind}「${k}」（主は「${cnt[0][0]}」）`, text: l.text, src: l.src }); };
  minor(f, FIRST, '一人称'); minor(s, SECOND, '呼び方');
  if (pr > 0.75 || pr < 0.25) for (const l of b.list) for (const st of sentences(l.text)) { if (pr > 0.75 && PLAIN.test(st) && !POLITE.test(st) && /(だよ|だね|だな|だろ|だぞ|じゃん|ぜ)[。！？!?…」]*$/.test(st)) odd.push({ kind: '丁寧語の人のくだけた文末', text: st, src: l.src }); if (pr < 0.25 && POLITE.test(st)) odd.push({ kind: 'くだけた人の丁寧語', text: st, src: l.src }); }
  out.people[id] = { name: short(id), n: b.n, first: f, second: s, polite: +pr.toFixed(2), style, odd };
  console.log(`  ${short(id).padEnd(7)} ${String(b.n).padStart(4)} 台詞｜一人称 ${f.map((x) => x.join(' ')).join('・') || '—'}｜呼び方 ${s.map((x) => x.join(' ')).join('・') || '—'}｜丁寧 ${(pr * 100).toFixed(0)}%（${style}）｜ぶれの候補 ${odd.length}`);
}
// 重複
const norm = (t) => t.replace(/[\s　]/g, '');
const map = new Map();
for (const l of lines) { const k = norm(l.text); if (k.length < 8) continue; (map.get(k) ?? map.set(k, []).get(k)).push(l); }
for (const [k, ls] of map) {
  const whos = [...new Set(ls.map((l) => l.who))];
  if (whos.length > 1) out.crossDup.push({ text: ls[0].text, who: whos.map(short), src: [...new Set(ls.map((l) => l.src))] });
  else if (ls.length > 1 && new Set(ls.map((l) => l.src)).size >= 1) out.selfDup.push({ text: ls[0].text, who: short(whos[0]), n: ls.length, src: [...new Set(ls.map((l) => l.src))] });
}
console.log(`\n同じ文を複数の人が言っている：${out.crossDup.length} 件`);
for (const d of out.crossDup.slice(0, 25)) console.log(`  「${d.text.slice(0, 44)}」 ${d.who.join('・')}（${d.src.join(',')}）`);
console.log(`同じ人の中で重複：${out.selfDup.length} 件`);
for (const d of out.selfDup.sort((a, b) => b.n - a.n).slice(0, 15)) console.log(`  ${d.who} ×${d.n}「${d.text.slice(0, 44)}」（${d.src.join(',')}）`);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
