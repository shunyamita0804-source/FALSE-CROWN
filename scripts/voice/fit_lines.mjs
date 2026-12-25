/**
 * 台詞のデータ（src/data・src/data/persona・src/locales/ja）を全部たどって、人・文・表情・出どころを集める。
 * 点検の道具（fit_audit.mjs）と自動テスト（tests/hk_guard.test.ts）が同じ物を使う。
 */
import fs from 'node:fs';
import path from 'node:path';

const J = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const JP = /[぀-ヿ一-鿿]/;
// 台詞ではないデータ
const SKIP = /^(npc_names|npc_hidden|npc_profiles|voice|portraits|stand_align|furniture|bgm|hitokoto|hk_picks|cin_questions|insight_q|tutorial|zukan|belong|fort_map|announcer|wp_q|safe_p|shiri|puzzle|cbank_voice|npc_ab|match_ab|match_guide|slides)/;
const NOTE = /^(note|_note|label|place|id|img|file|dir|source|rumor|hint|q|quote|habit|name|job|kana|short|telop|comments|when|if|memo|tag|en|spokenName|title|topic|icon|scene|act)$/;

/** openOnly：試合の感想（match_impressions）だけ */
export function collectLines(openOnly = false) {
  const lines = new Map();
  const VARS = { you: 'ナギ', youS: 'ナギ', x: 'ミドウ', xS: 'ミドウ', n: '3', match: 'インサイト' };
  const add = (who, text0, expr, src) => { const text = typeof text0 === 'string' ? text0.replace(/\{(\w+)\}/g, (a, k) => VARS[k] ?? a) : text0; if (who && typeof text === 'string' && JP.test(text)) lines.set([who, text, expr ?? ''].join('\t'), { who, text, expr: expr || undefined, src }); };
  const npc = (x) => typeof x === 'string' && /^npc_\d/.test(x);
  function walk(v, who, src, key) {
    if (typeof v === 'string') { if (who && !(key && NOTE.test(key))) add(who, v, null, src); return; }
    if (Array.isArray(v)) {
      // 試合の感想 [[1 文目, 2 文目…], 表情]：声が鳴るのは 1 文目だけ
      if (v.length === 2 && Array.isArray(v[0]) && v[0].every((x) => typeof x === 'string') && typeof v[1] === 'string' && /^[a-z_]+$/.test(v[1])) return add(who, v[0][0], v[1], src);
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
    for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.json') && !SKIP.test(x) && (!openOnly || x === 'match_impressions.json')).sort()) {
      const base = path.basename(f, '.json');
      walk(J(`${dir}/${f}`), npc(base) ? base : null, base, null);
    }
  }
  return lines;
}
