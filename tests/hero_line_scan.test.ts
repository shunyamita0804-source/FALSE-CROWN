import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { HERO_ALT } from '../src/npc/heroAlt';
import { NPC_BY_ID, type NpcId } from '../src/data/characters';
import reactions from '../src/data/job_reactions.json';
import okLines from './data/hero_line_ok.json';

/**
 * 主人公の性別に合わない台詞の漏れを見つける点検（2026-12-23 本人「ランスとかは男性主人公なのに今日もいいねその髪、とか言ってた」）。
 * 台詞の JSON を全部見て、同性の主人公に言うと口説き・甘えに聞こえる言い方を拾う。拾った行は、次のどれかでなければ止まる。
 *   1. src/data/hero_alt.json に、その性別の主人公の時の言い方がある
 *   2. 異性の主人公にしか出ない場面にある（下の OPPOSITE_ONLY、または雑談の reactM・一言集の g・職業の反応の g）
 *   3. 主人公に向けた口説きではないと読んで確かめ、tests/data/hero_line_ok.json に理由つきで書いてある
 * 止まったら：まず 1 で直す。言葉が引っかかっただけの行は 3 に、文と理由を 1 行足す。
 */
type G = 'm' | 'f';
interface Row { at: string; who: string; text: string; g?: G }

/** 男の NPC が男の主人公に言うとおかしい言い方（見た目をほめる・口説く） */
const TO_MAN = /かわい(?!た|そう)|可愛|惚れ|好きにな|好きでしょ|そういう人、好き|会いたかった|夜這い|デート|妬い|妬け|(二|[2２])人だけ(?!だった|に、?な)|(二|[2２])人っ?きり|ふたりっ?きり|帰したくな|俺の愛情|俺とキミの秘密|フラれた誘い、|俺のこと気に|前髪いい感じ|顔、もうちょい見たい|髪も褒め|独り占め|運命|いい髪|髪(が|、)?(きれい|キマ|決ま)|髪.{0,4}触|髪.{0,8}伸びた|(その|今日の)(服|髪)、?いい|寝ぐせ、直し|肌きれい|口説|相手してあげ|キミのため|怒った顔|期待しちゃ|夢に.{0,3}俺/;
/** 女の NPC が女の主人公に言うとおかしい言い方（男向けの甘え） */
const TO_WOMAN = /♡|好きにな|(キミ|あなた|君)[^。]{0,8}好きだよ|会いたかった|間接|口説|指名して|慰めて|手、握|妬い|やきもち|(二|[2２])人っ?きり|ふたりっ?きり|(二|[2２])人だけの約束|だけ、特別|見つめないで|さみしかった？|顔、かわいかった|ドキドキしちゃ|わたしのこと守って|だけ見て|女の子の喜ばせ|落としがい/;

/** 異性の主人公にしか出ない場面（出す側のコードで性別を見ている）と、主人公に向けた言葉ではない場面 */
const OPPOSITE_ONLY: [RegExp, string][] = [
  [/^voice\.json\/.*\/introduction/, '自己紹介（みんなの前）'],
  [/^lover\.json/, '恋人（異性だけ）'],
  [/^ending_mates\.json\/mates\/[^/]+\/lover\//, '結末の恋人の場面（異性だけ）'],
  [/^ending_true\.json\/gate\/[^/]+\/lover/, '門で待つ恋人の最後の1行（異性だけ）'],
  [/^wc_knock\.json/, '異性のトイレ・シャワーの扉ごし'],
  [/^life\.json\/mishap/, '異性の部屋に入った時'],
  [/^wash_react\.json\/inside/, '異性の部屋に入った時（女の主人公は男性用に入れない）'],
  [/^after_lines\.json\/[^/]+\/mishap/, '異性の部屋に入った後の一言'],
  [/^job_reactions\.json\/mishap/, '異性の部屋に入った時（職業）'],
  [/^wash_events\.json\/x_/, '異性の水回りの出来事'],
  [/^leak_night\.json\/people\/[^/]+\/lines\/x[LC]\//, '水漏れの夜の翌日、好きだと名前を出された本人の一言（異性だけ）'],
  [/\/romance\//, '個室の夜の色恋の続き（異性だけ）'],
  [/^goukon_talk\.json/, '合コンの答え（性別で出し分け済み：tM・tF・honestSame など）'],
  [/^tvshow\.json\/(confession|goukon\/matchHero)/, '告白部屋・合コンの相手（異性だけ）'],
  [/^talk_events\.json\/events\/spec_(date|clash|clashHero|triangle|beg)\//, '付き合いのふり・取り合い・男へのおねだり（異性だけ）'],
  [/^talk_events\.json\/events\/love_crush\/.*\/me$/, '自分は候補に入るかと聞く選択肢（異性だけ）'],
  [/^cheer_lines\.json\/[^/]+\/bcc\.(jealous|pout)/, 'やきもち（異性だけ：core/cheer.ts の jealousOf）'],
  [/^life_scenes(_1216)?\.json\/pairs\/\d+\/(prison\/)?pre\//, 'NPC どうしのやり取り'],
  [/^fame\.json\/(scenes|reactions\/npc_)/, '自己紹介の NPC どうしの反応'],
  [/^after_lines\.json\/[^/]+\/lover(Miss)?\//, '告白・恋人になった後の一言（異性だけ）'],
  [/^pair_lines\.json\/[^/]+\/pt\.arrow\.me\//, '矢印の夜で主人公を選んだ人の一言（相手の性別の側だけを指す）'],
  [/^arrow_night\.json/, '矢印の夜（相手の性別の側だけを指す）'],
  [/^elim_interview\.json\/people\/[^/]+\/cheerLover/, '恋人への言葉'],
  [/\.lover(\/|$)/, '恋人への言葉（競技）'],
  [/\/(greet|open|call|bye)_[a-z_]*l\d/, '恋人段の一言（異性だけ）'],
  [/\/love_[a-z]+\d/, '恋人段の一言（異性だけ）'],
];
const SKIP = /^(hero_alt|voice_lines|voice_lock|tutorial_voice|zukan|npc_hidden|npc_profiles|npc_names|introductions)\.json$/;
const NPC = /^npc_\d\d_[a-z]+$/;

function collect(): Row[] {
  const rows: Row[] = [];
  const walk = (o: unknown, at: string, who: string, g?: G): void => {
    if (typeof o === 'string') { rows.push({ at, who, text: o, g }); return; }
    if (Array.isArray(o)) { o.forEach((v, i) => walk(v, `${at}/${i}`, who, g)); return; }
    if (!o || typeof o !== 'object') return;
    const r = o as Record<string, unknown>;
    // 結末の台本の mate は、その場面の相方
    const sp = [r.s, r.npcId, r.by].find((x): x is string => typeof x === 'string' && x !== 'mate') ?? who;
    // 出し分けのある行：g・hero は、その性別の主人公だけ。reactM は男の主人公の返事なので、react は女の主人公だけになる
    const only = (['m', 'f'] as const).find((x) => r.g === x || r.hero === x) ?? g;
    for (const [k, v] of Object.entries(r)) walk(v, `${at}/${k}`, NPC.test(k) ? k : sp, k === 'f' && typeof r.t === 'string' ? 'f' : k === 't' && typeof r.f === 'string' ? 'm' : k === 'react' && r.reactM ? 'f' : k === 'reactM' ? 'm' : only);
  };
  for (const d of ['src/data', 'src/data/persona', 'src/locales/ja']) {
    for (const f of readdirSync(d)) if (f.endsWith('.json') && !SKIP.test(f)) walk(JSON.parse(readFileSync(`${d}/${f}`, 'utf8')), f, NPC.test(f.slice(0, -5)) ? f.slice(0, -5) : '');
  }
  // 補助台詞（src/npc/lines.ts）：「npc_… : {」から次の人までを、その人の台詞とみる
  let who = '';
  for (const [i, line] of readFileSync('src/npc/lines.ts', 'utf8').split('\n').entries()) {
    who = /^\s*(npc_\d\d_[a-z]+): \{/.exec(line)?.[1] ?? (/^\S/.test(line) ? '' : who);
    if (who) for (const m of line.replace(/\/\/.*$/, '').matchAll(/'((?:[^'\\]|\\.)*[ぁ-んァ-ヶ一-龠](?:[^'\\]|\\.)*)'/g)) rows.push({ at: `lines.ts:${i + 1}`, who, text: m[1] });
  }
  return rows;
}

const rows = collect();
const OK = okLines.lines as Record<string, string>;
/** 口説き・甘えに聞こえるのに、手当ての無い行 */
function leaks(): Row[] {
  return rows.filter((r) => {
    const me = NPC_BY_ID[r.who as NpcId]?.gender as G | undefined;
    if (!me || (r.g && r.g !== me)) return false;
    if (!(me === 'm' ? TO_MAN : TO_WOMAN).test(r.text)) return false;
    return !(r.text in HERO_ALT[me]) && !(r.text in OK) && !OPPOSITE_ONLY.some(([re]) => re.test(r.at));
  });
}

describe('主人公の性別に合わない台詞の漏れ', () => {
  it('台詞を話す人つきで拾えている（点検が空振りしていない）', () => {
    for (const id of ['npc_18_lance', 'npc_19_celine', 'npc_26_monica', 'npc_24_watt', 'npc_25_rex', 'npc_11_kisaragi']) expect(rows.filter((r) => r.who === id).length, id).toBeGreaterThan(300);
    expect(rows.some((r) => r.who === 'npc_18_lance' && r.at.startsWith('approach_talk.json') && r.text in HERO_ALT.m)).toBe(true);
    expect(rows.filter((r) => r.who === 'npc_19_celine' && r.at.startsWith('lines.ts')).length).toBeGreaterThan(20);
    expect(rows.some((r) => r.who === 'npc_18_lance' && r.at.startsWith('dialogue.json') && r.text in HERO_ALT.m)).toBe(true);
  });

  it('同性の主人公に口説き・甘えに聞こえる台詞には、差し替えか、出し分けか、確かめた印がある', () => {
    expect(leaks().map((r) => `${r.at}（${r.who}）${r.text}`)).toEqual([]);
  });

  it('差し替えた後の文にも、口説き・見た目ほめを残さない', () => {
    // 元の文が異性にしか出ない場面のもの（職業つきの部屋まちがい）は、色恋ではなく職業の言い方を直しただけなので除く
    const mishap = new Set(Object.values(reactions.mishap).flatMap((x) => Object.values(x)));
    for (const [k, v] of Object.entries(HERO_ALT.m)) if (!mishap.has(k)) expect(v, k).not.toMatch(TO_MAN);
    for (const [k, v] of Object.entries(HERO_ALT.f)) if (!mishap.has(k)) expect(v, k).not.toMatch(TO_WOMAN);
  });

  it('部屋まちがいの反応は、主人公の職業と性別に合う呼び方をする（アイドルを画家と呼ばない・女優を俳優と呼ばない）', () => {
    const wrong: string[] = [];
    for (const [job, by] of Object.entries(reactions.mishap)) for (const [npc, src] of Object.entries(by)) {
      const hero: G = NPC_BY_ID[npc as NpcId]?.gender === 'm' ? 'f' : 'm'; // 異性の部屋にしか入らない
      const t = HERO_ALT[hero][src] ?? src;
      const bad = /画家|絵の具/.test(t) || (hero === 'f' ? /俳優|ホスト|御曹司|息子/ : /女優|キャバ嬢|令嬢|お嬢|娘さん/).test(t);
      if (bad) wrong.push(`${job}/${npc}：${t}`);
    }
    expect(wrong).toEqual([]);
  });
});
