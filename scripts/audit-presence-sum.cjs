// audit-presence.cjs の結果をまとめる：node scripts/audit-presence-sum.cjs 結果.json [比べる結果.json]
// 扉ごし・個室の中から届く声の出来事（水回りの wc_paper・x_stuck・sh_forgot）と、会話の中から始まる出来事（入れ子）は、正しい形なので数えない。
const fs = require('fs');
const W = JSON.parse(fs.readFileSync(require('path').join(__dirname, '../src/data/wash_events.json'), 'utf8'));
const OFF = [];
const walk = (v) => { if (typeof v === 'string') { for (const p of v.split(/\{[^}]*\}/)) if (p.trim().length >= 6) OFF.push(p.trim().slice(0, 12)); } else if (v && typeof v === 'object') for (const x of Object.values(v)) walk(x); };
for (const k of ['wc_paper', 'x_stuck', 'sh_forgot']) walk(W[k]);
const offstage = (e) => { const f = String(e.extra?.first ?? ''); return OFF.some((p) => f.startsWith(p) || f.includes(p)); };

function classify(r) {
  const out = [];
  for (const e of r.events) {
    let bad = [...new Set(e.who.flatMap((w) => w.bad))];
    if (offstage(e)) bad = bad.filter((b) => b !== 'room' && b !== 'cubicle');
    // 空いた部屋のつぶやき（生活棟）は扉の外から聞こえる形
    if ((e.at || []).some((f) => /missScene/.test(f)) && /扉の外から/.test(String(e.extra?.first ?? ''))) bad = bad.filter((b) => b !== 'room');
    // 主人公から話しかけた相手が歩いている途中なのは、主人公が選んだこと（相手はその場で止まる）
    if (e.kind === 'talk' && (e.at || []).some((f) => /Object\.interact/.test(f))) bad = bad.filter((b) => b !== 'moving');
    // 困りごとを、その場にいない人に頼む時は「探して」話す（時間が進む）
    if ((e.at || []).some((f) => /troubleScene/.test(f)) && /を探して/.test(String(e.extra?.first ?? ''))) bad = bad.filter((b) => b !== 'room');
    // 館を出る前のインタビュー（奈落棟の告白部屋の一枚絵。脱落した本人が話す）は別の場所の場面
    if ((e.at || []).some((f) => /InterviewScene/.test(f))) bad = bad.filter((b) => b !== 'room' && b !== 'dead');
    if (e.depth > 0 && !(e.outer || []).some((o) => String(o).startsWith('talk:'))) bad.push('nested');
    if (!bad.length) continue;
    const at = (e.at || []).map((s) => s.split(' ')[0]).filter((x) => !/check|eval|playStory|talkTo|^async$|^Object\.tick$/.test(x)).slice(0, 2).join('>');
    out.push({ key: `${e.kind} ${at} | ${bad.join(',')}`, e });
  }
  for (const i of r.issues) out.push({ key: `${i.kind} | ${(i.at || []).map((s) => s.split(' ')[0]).filter((x) => !/scan|eval|tick|update|step/i.test(x)).slice(0, 2).join('>')}`, e: i });
  return out;
}
const sum = (file) => {
  const r = JSON.parse(fs.readFileSync(file, 'utf8'));
  const c = classify(r);
  const by = {};
  for (const x of c) by[x.key] = (by[x.key] || 0) + 1;
  return { runs: r.runs.length, events: r.events.length, bad: c.length, by, list: c };
};
const a = sum(process.argv[2]);
console.log(`${process.argv[2]}: 場面 ${a.runs}・出来事/会話 ${a.events}・ありえない状態 ${a.bad}`);
for (const [k, v] of Object.entries(a.by).sort((x, y) => y[1] - x[1])) console.log(`  ${v}\t${k}`);
if (process.env.DETAIL) for (const x of a.list) console.log(x.e.run ?? '', x.key, 'hero:', x.e.heroRoom, (x.e.who || []).map((w) => `${w.id}@${w.room}${w.cub ? '/' + w.cub : ''}`).join(' '), JSON.stringify(x.e.extra ?? '').slice(0, 60));
if (process.argv[3]) {
  const b = sum(process.argv[3]);
  console.log(`${process.argv[3]}: 場面 ${b.runs}・出来事/会話 ${b.events}・ありえない状態 ${b.bad}`);
  for (const [k, v] of Object.entries(b.by).sort((x, y) => y[1] - x[1])) console.log(`  ${v}\t${k}`);
}
