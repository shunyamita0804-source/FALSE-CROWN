/**
 * 声の一言と台詞の組み合わせの点検（2026-12-24）。台詞のデータを全部たどり、画面と同じ選び方（src/audio/hkFit.ts）で
 * 「どの台詞の頭に、どの声が鳴るか」を書き出す。Claude も人も、声を聞く前に文どうしの食い違いを読んで見つけるための物。
 *
 *   node --experimental-strip-types scripts/voice/fit_audit.mjs 出力.tsv [--all]
 *     --all：まだ録っていない一言も、録った物として数える（録った後の姿の見込み）
 * 列：人・その場面の最初の台詞か返事か・選んだ段・表情・鳴る声・台詞・出どころ
 * 地の文やメモも少し混じる（データの形が場面ごとに違うため）。人が話さない物は画面では鳴らない。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fitHitokoto } from '../../src/audio/hkFit.ts';

const [outFile, ...flags] = process.argv.slice(2);
if (!outFile) { console.error('使い方：node --experimental-strip-types scripts/voice/fit_audit.mjs 出力.tsv [--all]'); process.exit(2); }
const all = flags.includes('--all');
const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const HK = J('src/data/hitokoto.json').characters, VL = J('src/data/voice_lines.json').characters;

const JP = /[぀-ヿ一-鿿]/;
// 台詞ではないデータ
const SKIP = /^(npc_names|npc_hidden|npc_profiles|voice|portraits|stand_align|furniture|bgm|hitokoto|cin_questions|insight_q|tutorial|zukan|belong|fort_map|announcer|wp_q|safe_p|shiri|puzzle|cbank_voice|npc_ab|match_ab|match_guide|slides)/;
const NOTE = /^(note|_note|label|place|id|img|file|dir|source|rumor|hint|q|quote|habit|name|job|kana|short|telop|comments|when|if|memo|tag|en|spokenName|title|topic|icon|scene|act)$/;
const lines = new Map();
const add = (who, text, expr, src) => { if (who && typeof text === 'string' && JP.test(text)) lines.set([who, text, expr ?? ''].join('\t'), { who, text, expr: expr || undefined, src }); };
const npc = (x) => typeof x === 'string' && /^npc_\d/.test(x);
function walk(v, who, src, key) {
  if (typeof v === 'string') { if (who && !(key && NOTE.test(key))) add(who, v, null, src); return; }
  if (Array.isArray(v)) {
    if (v.length && v.length <= 3 && v.every((x) => typeof x === 'string')) {
      if (v.length === 2 && JP.test(v[0]) && /^[a-z_]+$/.test(v[1])) return add(who, v[0], v[1], src);
      if (v.length === 3 && npc(v[0])) return add(v[0], v[1], v[2], src);
      if (v.length === 2 && /^(npc_|narrator|hero)/.test(v[0])) return npc(v[0]) ? add(v[0], v[1], null, src) : undefined;
    }
    for (const x of v) walk(x, who, src, key);
    return;
  }
  if (!v || typeof v !== 'object') return;
  const s = v.s ?? v.speaker ?? v.by, t = v.t ?? v.text;
  if (typeof s === 'string' && typeof t === 'string') { if (npc(s)) add(s, t, v.e ?? v.expr, src); return; }
  const w = v.npc ?? v.who ?? v.npcId;
  if (npc(w)) who = w;
  if (typeof v.text === 'string' && who) {
    add(who, v.text, v.expr ?? v.e, src);
    for (const [k, x] of Object.entries(v)) if (typeof x !== 'string') walk(x, who, src, k);
    return;
  }
  for (const [k, x] of Object.entries(v)) if (!NOTE.test(k)) walk(x, npc(k) ? k : who, npc(k) ? src : `${src}.${k}`.slice(0, 80), k);
}
for (const dir of ['src/data', 'src/data/persona', 'src/locales/ja']) {
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && !SKIP.test(x)).sort()) {
    const base = path.basename(f, '.json');
    walk(J(`${dir}/${f}`), npc(base) ? base : null, base, null);
  }
}

const clips = Object.fromEntries(Object.entries(HK).map(([id, h]) => [id, Object.entries(h)
  .filter(([k, e]) => !e.off && (all || VL[id]?.hitokoto?.[k]) && !/_l\d*$/.test(k)).map(([code, e]) => ({ code, text: e.t }))]));
const rows = [], sum = {};
for (const { who, text, expr, src } of lines.values()) {
  if (!clips[who]?.length) continue;
  for (const mode of ['first', 'reply']) {
    const fit = fitHitokoto({ text, expr, first: mode === 'first', reply: mode === 'reply', toHero: true }, clips[who]);
    const why = fit?.why ?? 'none';
    ((sum[who] ??= {})[mode] ??= {})[why] = (sum[who][mode][why] ?? 0) + 1;
    rows.push([who, mode, why, expr ?? '', fit ? fit.codes.map((c) => HK[who][c].t).join('|') : '', text.replace(/\s+/g, ' '), src].join('\t'));
  }
}
fs.writeFileSync(outFile, `人\t場所\t段\t表情\t声\t台詞\t出どころ\n${rows.join('\n')}\n`);
console.log(`台詞 ${lines.size} 件 → ${outFile}`);
for (const [who, m] of Object.entries(sum)) console.log(who, Object.entries(m).map(([k, v]) => `${k === 'first' ? '最初' : '返事'} ${Object.entries(v).map(([a, n]) => `${a}:${n}`).join(' ')}`).join(' / '));
