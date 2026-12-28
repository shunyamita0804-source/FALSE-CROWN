/**
 * 英語版の訳の道具。日本語が正で、訳のずれと残りをここで数える（決まりは docs/english.md）。
 *   node scripts/locale/en.mjs status            残り（未訳・古くなった訳）を所ごとに出す
 *   node scripts/locale/en.mjs batch <所> [数]    次に訳す文を番号つきで出す
 *   node scripts/locale/en.mjs add <ファイル>     「番号|英語」の行を読み、確かめてから訳のファイルへ入れる（差し込み口をわざと省く時は「番号|!英語」。
 *                                              code の所で、画面に出ない言葉は「番号|-」）
 *   node scripts/locale/en.mjs check             入っている訳の点検（差し込み口・日本語の残り・言葉の決まり）
 *   node scripts/locale/en.mjs seen <ファイル>      意味の変わらない直しだった古い印を、番号の一覧で消す
 * 訳の置き場所は 2 つ。鍵で引く文は src/locales/en/<ファイル>.json、データや台詞の文は src/locales/en/lines/<所>.json（原文 → 訳）。
 * 鍵で引く文は原文が変わっても鍵が残るので、訳した時の原文の印を scripts/locale/en_src.json に残して比べる。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { codeTexts } from './code.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const JA = join(ROOT, 'src/locales/ja'), EN = join(ROOT, 'src/locales/en'), DATA = join(ROOT, 'src/data');
const SRC = join(ROOT, 'scripts/locale/en_src.json');
/** プログラムの中の日本語のうち、画面に出ない物（比べるための言葉・日本語の時だけの文） */
const NOT_SHOWN = join(ROOT, 'scripts/locale/en_not_shown.json');
export const JP = /[\u3040-\u30ff\u4e00-\u9fff]/;
const read = (f) => JSON.parse(readFileSync(f, 'utf8'));
const hash = (s) => createHash('sha1').update(s).digest('hex').slice(0, 8);

/** 所：遊ぶ順。k＝鍵のファイル（ja/ の名前）、d＝データのファイル（src/data）、p＝人ごとの台詞（ja/ のデータ） */
export const AREAS = {
  ui: { k: ['ui', 'slides', 'keys', 'notebook'] },
  opening: { d: ['opening', 'announcer', 'introductions', 'match_intro', 'lineup', 'difficulty', 'hero_honest', 'life_morning'] },
  insight: { k: ['cin_call', 'lies'], d: ['cin', 'pm_tree', 'day1_proto'] },
  wing: { k: ['npc_life', 'room_look', 'recover'], d: ['wing_tour', 'wing', 'smalltalk', 'greet_close', 'wing_morning', 'match_talk', 'piece_share', 'pair_remarks', 'room_look', 'zukan', 'job_affinity', 'job_reactions'] },
  // 一言の声：あいさつ・第一声・呼びかけ・別れ際は、鳴らした声の文を字幕に出す
  hk: { d: ['hitokoto', 'voice'] },
  talk: { k: ['chat', 'mediate'], d: ['mediate', 'approach_talk', 'talk_judge', 'sell_unsure', 'life', 'npc_gift', 'gather_talk', 'market_lines'] },
  night: { k: ['late_nights', 'gathering'], d: ['late_nights', 'late_talks', 'gathering', 'night_circle', 'night_events', 'wash_events', 'wash_react', 'wc_knock', 'story_events', 'safe_puzzles', 'tvshow', 'tv_confess', 'tv_viewers'], p: ['react_lines'] },
  abyss: { k: ['abyss', 'escape'], d: ['escape_lines', 'elim_interview', 'reversal_lines'] },
  day2: { k: ['arkc'], p: ['arkc_lines'] },
  day3: { k: ['gate', 'pair'], d: ['gate_lines', 'pair_draft'] },
  day4: { k: ['ls'], d: ['ls'] },
  life: { k: [], d: ['meal_scenes', 'scene_after', 'drama_1223', 'talk_events', 'birthday', 'gossip_scenes', 'ripple', 'after_lines', 'life_after', 'life_scenes_1216', 'life_scenes', 'night_out', 'match_impressions', 'fame', 'dialogue'] },
  love: { k: [], d: ['lover', 'arrow_night', 'goukon_talk'] },
  day6: { k: ['cbank'], d: ['cbank', 'cbank_voice'], p: ['cbank_lines'] },
  day7: { k: ['tb'], d: ['tb'] },
  day8: { k: ['park'], d: ['park'] },
  day9: { k: ['pk', 'cheer'], d: ['pk', 'pk_lines'] },
  day10: { k: ['fort'], d: ['fort_lines', 'fort'] },
  final: { k: ['fin'], d: ['fin', 'life_late', 'ending_hero', 'ending_true', 'ending_mates', 'endings'] },
  alt: { d: ['hero_alt', 'twin_alt'] },
  // プログラムの中に書かれた文（code.mjs が集める）
  code: {},
  company: { k: ['comp'], d: ['comp'], p: ['comp_lines', 'comp_boss_lines', 'comp_news_lines'] },
  persona: { p: ['npc_lines', 'cheer_lines', 'fin_lines', 'ls_lines', 'pair_lines', 'pm_lines', 'tb_lines'], persona: true },
  // いまの日程に出ない競技（データは残してある）。最後でよい
  retired: { k: ['cc', 'cq', 'ct', 'fh', 'quest', 'wp', 'ark'], d: ['achievements', 'puzzle_data', 'match_guide', 'ct_lines', 'quest', 'fh', 'wp', 'ct', 'cq'], p: ['ark_council'] },
};
/** データの中で画面に出ない所（メモ・道具の印・声だけの表） */
/** 一言の声のうち、字幕に出る所だけ（ほかは、台詞に合わせて鳴らすだけで文は出ない） */
const ONLY = { hitokoto: /\/(greet|open|call|bye)_\w+\/t$/, voice: /\/(greeting|hello|callout|introduction|ceremony)\/text$/ };
const HIDDEN = /(^|\/)(_(?!default|common|cue|dodge)[^/]*(?=\/|$)|([a-zA-Z]*[nN]otes?|memo|why|comment|src|voice|style|tags?|sprite|file|art)(\/\d+)*$)|npc_08_dojima|npc_12_kuze/;

function* strings(o, path = '') {
  if (typeof o === 'string') yield [path, o];
  else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) yield* strings(v, `${path}/${k}`);
}

/** 鍵で引く訳。日本語のまま写してある所（日程に出ない競技に多い）は未訳として扱う */
function enKeys(f) {
  const p = join(EN, `${f}.json`);
  return existsSync(p) ? Object.fromEntries(Object.entries(read(p)).filter(([, v]) => !JP.test(v))) : {};
}

/** 所の文を全部並べる：{ area, file, key?, ja, en?, stale } */
export function load() {
  const lines = {};
  for (const f of readdirSync(join(EN, 'lines'))) Object.assign(lines, read(join(EN, 'lines', f)));
  const src = existsSync(SRC) ? read(SRC) : {};
  const out = [], seen = new Set();
  for (const [area, a] of Object.entries(AREAS)) {
    for (const f of a.k ?? []) {
      if (!existsSync(join(JA, `${f}.json`))) continue;
      const ja = read(join(JA, `${f}.json`)), en = enKeys(f);
      for (const [key, v] of Object.entries(ja)) {
        // 口調ごとの文（鍵@型）は、英語では元の鍵の文で足りる
        if (typeof v !== 'string' || !JP.test(v) || key.startsWith('_') || (key.includes('@') && en[key] === undefined)) continue;
        out.push({ area: (f === 'ui' && OLD_UI.test(key)) || key.startsWith('cin.pm.') ? 'retired' : area, file: f, key, ja: v, en: en[key], stale: en[key] !== undefined && src[f]?.[key] !== undefined && src[f][key] !== hash(v) });
      }
    }
    const files = [...(a.d ?? []).map((f) => join(DATA, `${f}.json`)), ...(a.p ?? []).map((f) => join(JA, `${f}.json`)),
      ...(a.persona ? readdirSync(join(DATA, 'persona')).map((f) => join(DATA, 'persona', f)) : [])];
    for (const f of files) {
      if (!existsSync(f)) continue;
      for (const [path, v] of strings(read(f))) {
        if (!JP.test(v) || HIDDEN.test(path) || (ONLY[basename(f, '.json')] && !ONLY[basename(f, '.json')].test(path)) || seen.has(v)) continue;
        seen.add(v);
        out.push({ area, file: basename(f, '.json'), path, ja: v, en: lines[v], stale: false });
      }
    }
  }
  return { rows: out, lines, src };
}

/** ui.json の中の、いまの日程に出ない競技の鍵（chat.json の cin.pm. は個別チャット。cin.json の privateChat が false の間は出ない） */
const OLD_UI = /^(tut\.|hall\.)?(m0\d|m1[01]|mk)\./;

const holes = (s) => [...s.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]).sort();
/** 英語では文の形しだいで書かなくてよい差し込み口（呼び方・一人称は you・I と直に書く） */
const FREE = new Set(['you', 'youS', 'I', 'chan', 'nameS', 'san', 'kun']);
/** 訳の 1 文の点検。困る所を言葉で返す（無ければ null） */
export function problem(ja, en) {
  // 数え方（枚・個など）は、英語では無くてよい
  if (typeof en !== 'string' || (!en.trim() && ja.length > 2)) return '空の訳';
  if (JP.test(en)) return '日本語が残っている';
  if (/[、。「」『』！？（）]/.test(en)) return '全角の記号が残っている';
  const a = new Set(holes(ja)), b = new Set(holes(en));
  for (const h of b) if (!a.has(h) && !h.startsWith('short:') && !(h === 'name' && a.has('nameS')) && !(h === 'x' && a.has('xS'))) return `原文に無い差し込み口 {${h}}`;
  for (const h of a) if (!b.has(h) && !FREE.has(h) && !(h === 'name' && a.has('nameS'))) return `差し込み口 {${h}} が無い`;
  if (/protagonist/i.test(en)) return '「protagonist」ではなく you';
  if (/メダル/.test(ja) && !/ピース|駒|コマ/.test(ja) && /\bpieces?\b/i.test(en)) return 'メダルは medal（piece にしない）';
  if (/奈落/.test(ja) && /\bprison\b/i.test(en)) return '奈落は Abyss（prison にしない）';
  return null;
}

const BATCH = join(tmpdir(), 'fc_en_batch.json');
/** 訳のファイルは 1 行に 1 文（ぶつかりにくく、差が見やすい） */
const save = (f, o) => writeFileSync(f, `{\n${Object.entries(o).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(',\n')}\n}\n`);

function status(rows) {
  let n = 0, c = 0;
  for (const area of Object.keys(AREAS)) {
    const all = rows.filter((r) => r.area === area), miss = all.filter((r) => r.en === undefined), stale = all.filter((r) => r.stale);
    const chars = miss.reduce((s, r) => s + r.ja.length, 0);
    if (area !== 'persona' && area !== 'retired') { n += miss.length; c += chars; }
    console.log(`${area.padEnd(9)} 全 ${String(all.length).padStart(6)}　未訳 ${String(miss.length).padStart(6)}（${String(chars).padStart(6)} 字）　古い訳 ${stale.length}`);
  }
  console.log(`必須の残り ${n} 文・${c} 字（persona＝人ごとの言い回しは、無い時に共通の文が出る。retired＝日程に出ない競技）`);
}

async function codeRows(lines) {
  const skip = new Set(existsSync(NOT_SHOWN) ? read(NOT_SHOWN) : []), seen = new Set();
  return (await codeTexts(ROOT) ?? []).filter((r) => !skip.has(r.ja) && !seen.has(r.ja) && seen.add(r.ja))
    .map((r) => ({ area: 'code', file: r.file, path: `/${r.line}`, ja: r.ja, en: lines[r.ja], stale: false }));
}

async function main([cmd, a, b]) {
  const { rows, src, lines } = load();
  rows.push(...await codeRows(lines));
  if (cmd === 'status') return status(rows);
  if (cmd === 'batch') {
    const [area, file] = a.split('/');
    const todo = rows.filter((r) => r.area === area && (!file || r.file === file) && (r.en === undefined || r.stale)).slice(0, Number(b ?? 200));
    writeFileSync(BATCH, JSON.stringify(todo));
    let last = '';
    todo.forEach((r, i) => {
      const at = r.key ? r.file : `${r.file} ${/npc_\d+_[a-z]+/.exec(r.path)?.[0] ?? r.path.split('/')[1]}`;
      if (at !== last) console.log(`# ${last = at}`);
      console.log(`${i}|${r.key ? `${r.key}|` : ''}${r.ja.replace(/\n/g, '\\n')}${r.stale ? `　［今の訳：${r.en.replace(/\n/g, '\\n')}］` : ''}`);
    });
    return undefined;
  }
  if (cmd === 'add') {
    const todo = read(BATCH), bad = [], put = {}, hide = [];
    let n = 0;
    for (const line of readFileSync(a, 'utf8').split('\n')) {
      const m = /^(\d+)\|(.*)$/.exec(line);
      if (!m) { if (line.trim() && !line.startsWith('#')) bad.push(`読めない行：${line.slice(0, 60)}`); continue; }
      const r = todo[Number(m[1])], sure = m[2].startsWith('!'), en = m[2].slice(sure ? 1 : 0).replace(/\\n/g, '\n').trim();
      if (!r) { bad.push(`番号が無い：${m[1]}`); continue; }
      if (en === '-' && r.area === 'code') { hide.push(r.ja); continue; }
      const why = problem(r.ja, en);
      if (why && !(sure && why.endsWith('が無い'))) { bad.push(`${m[1]}｜${why}｜${r.ja}｜${en}`); continue; }
      const f = r.key ? join(EN, `${r.file}.json`) : join(EN, 'lines', `${r.area}.json`);
      (put[f] ??= {})[r.key ?? r.ja] = en;
      if (r.key) (src[r.file] ??= {})[r.key] = hash(r.ja);
      n += 1;
    }
    for (const [f, o] of Object.entries(put)) save(f, { ...(existsSync(f) ? read(f) : {}), ...o });
    writeFileSync(SRC, `${JSON.stringify(src, null, 1)}\n`);
    if (hide.length) writeFileSync(NOT_SHOWN, `${JSON.stringify([...new Set([...(existsSync(NOT_SHOWN) ? read(NOT_SHOWN) : []), ...hide])].sort(), null, 1)}\n`);
    console.log(`${n} 文を入れました${bad.length ? `。入れなかった ${bad.length} 文：\n${bad.join('\n')}` : ''}`);
    return undefined;
  }
  if (cmd === 'seen') {
    const todo = read(BATCH);
    for (const i of readFileSync(a, 'utf8').split(/\D+/).filter(Boolean)) { const r = todo[Number(i)]; if (r?.key) src[r.file][r.key] = hash(r.ja); }
    writeFileSync(SRC, `${JSON.stringify(src, null, 1)}\n`);
    return undefined;
  }
  if (cmd === 'check') {
    const bad = rows.filter((r) => r.en !== undefined).map((r) => [r, problem(r.ja, r.en)]).filter(([, w]) => w);
    bad.forEach(([r, w]) => console.log(`${r.file}${r.key ? `:${r.key}` : ''}｜${w}｜${r.ja.slice(0, 80)}｜${r.en.slice(0, 80)}`));
    console.log(`${bad.length} 件`);
    return undefined;
  }
  console.log('使い方：status / batch <所>[/ファイル] [数] / add <ファイル> / seen <ファイル> / check');
  return undefined;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
