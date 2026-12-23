/**
 * 図鑑（2026-12-06 本人：「NPC がばーっと載っていて主人公の選択の時と同じような並べ方。2 周目からの人も同じ黒のシルエットで ❔。
 * その人物を押すとイベント一覧。実際に見たやつだけ空けて残りは黒とか ❔ で。コンプリートを目指したくなるような」）。
 *
 * ここは表（誰にどんな出来事があるか）と、見たかどうかの判定だけ。見た印は端末に残る（save の Meta.zukan。周回をまたいで貯まる）。
 * 印を付けるのは app/zukan.ts の zukanSee（場面を流す所から呼ぶ）。
 *
 * 出来事の種類と印の名前：
 * - trouble:<人>          困りごと（life_scenes.json の troubles）
 * - request:<人>          奈落棟へ移る時の頼みごと（requests）
 * - pair:<出来事の id>    人どうしの出来事（pairs。2〜4 人。出てくる全員の一覧に載る）
 * - drama:<場面の id>     揉め事と良い出来事（drama_1223.json。部屋へ入った後の場面は、誘いの場面と 1 つに数える）
 * - talk:<id>:<人>        会話イベント（talk_events.json。言い出す人ごとに台詞が違うので人ごとに 1 つ）
 * - night:<人>            夜の館内で会う（night_out.json）
 * - letter:<人>           脱落した人の置き土産の手紙（life_late.json）
 * - lover:<人>            恋人になる（lover.json の人だけ）／ lover:<人>:<場所> 恋人の場面
 */
import lifeData from '../data/life_scenes.json';
import lifeExtra from '../data/life_scenes_1216.json';
import gossipData from '../data/gossip_scenes.json';
import dramaData from '../data/drama_1223.json';
import talkData from '../data/talk_events.json';
import nightData from '../data/night_out.json';
import lateData from '../data/life_late.json';
import loverData from '../data/lover.json';
import zukanData from '../data/zukan.json';
import { POOL_IDS, fillNames, isSecondCast, type NpcId } from '../data/characters';
import type { SecretId } from '../save/save';

export type ZukanKind = 'trouble' | 'request' | 'pair' | 'talk' | 'night' | 'letter' | 'lover';
export interface ZukanEntry {
  key: string;
  kind: ZukanKind;
  /** 題名（見た時だけ出す） */
  title: string;
  /** 一緒に出てくる人（人どうしの出来事の相手） */
  with?: NpcId[];
}

interface PairRow { id: string; a?: string; b?: string; members?: string[]; fam?: string; title?: string }
const L = lifeData as unknown as { troubles: Record<string, unknown>; requests: Record<string, unknown>; pairs: PairRow[] };
const X = lifeExtra as unknown as { pairs: PairRow[] };
const TALK = (talkData as unknown as { events: Record<string, { title?: string; lines?: Record<string, unknown> }> }).events;
const NIGHT = (nightData as unknown as { people: Record<string, { place?: string }> }).people;
const LATE = (lateData as unknown as { people: Record<string, { letter?: unknown }> }).people;
const LOVER = (loverData as unknown as { people: Record<string, { events?: Record<string, unknown> }> }).people;
const Z = zukanData as unknown as { pairs: Record<string, string>; troubles: Record<string, string>; endings: { head: string; marks: [SecretId, string][]; rows: [string, string, string][] } };
/** 隠れた結末の枠（2 ページ目の下。見るまで「？？？」。印は謎を解いた端末の記録＝Meta.secrets） */
export const ZUKAN_ENDINGS = Z.endings;

/** 夜の館内の場所の呼び名 */
const NIGHT_PLACE: Record<string, string> = { fridge: '深夜の冷蔵庫の前で', talk_room: '眠れない夜の談話室で', game_room: '夜ふかしの遊戯室で', entrance_side: '夜の玄関わきで' };
const LOVER_PLACE: Record<string, string> = { shower: '恋人とシャワー室の前で', toilet: '恋人とトイレの前で', room: '恋人と個室で' };

const membersOf = (p: PairRow): string[] => p.members ?? [p.a ?? '', p.b ?? ''];

interface DramaRow { id: string; kind: string; title: string; when?: { from?: string[] }; with?: Record<string, string>; roles?: Record<string, { by?: string; from?: string[] }> }
const DRAMA = (dramaData as unknown as { scenes: DramaRow[] }).scenes.filter((x) => x.kind !== 'visit');
/** 揉め事と良い出来事に載せる人：いつも出る人と、2 人までに決まっている役（相手がその時に決まる役は載せない） */
function dramaPeople(x: DramaRow): string[] {
  const role = (r: string): string[] => {
    if (r.startsWith('npc_')) return [r];
    const d = x.roles?.[r];
    return d?.by === 'wv' || (d?.by === 'keep' && x.id[0] === 'W') ? ['npc_03_kurose', 'npc_26_monica'] : d?.from && d.from.length <= 2 ? d.from : [];
  };
  return [...new Set([...(x.when?.from ?? []), ...Object.keys(x.with ?? {}), ...(x.roles?.V ? ['V'] : []), ...(x.id[0] === 'W' ? ['npc_24_watt'] : x.id[0] === 'R' ? ['npc_25_rex'] : x.id[0] === 'M' ? ['npc_26_monica'] : [])].flatMap(role))];
}

/** その人の出来事の一覧（図鑑の並び順：困りごと → 人どうし → 会話 → 夜 → 頼みごと → 手紙 → 恋人） */
export function zukanEntries(npc: NpcId): ZukanEntry[] {
  const out: ZukanEntry[] = [];
  if (L.troubles[npc]) out.push({ key: `trouble:${npc}`, kind: 'trouble', title: Z.troubles[npc] ?? '困りごと' });
  // 2026-12-16 の出来事（life_scenes_1216.json）も並べる。出る人が違う版（fam）は 1 つにまとめる
  const seen = new Set<string>();
  for (const p of [...L.pairs, ...X.pairs, ...(gossipData as unknown as { pairs: PairRow[] }).pairs]) {
    const m = membersOf(p);
    if (!m.includes(npc)) continue;
    const key = `pair:${p.fam ?? p.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ key, kind: 'pair', title: fillNames(Z.pairs[p.id] ?? p.title ?? ''), with: m.filter((x) => x !== npc) as NpcId[] });
  }
  for (const x of DRAMA) {
    const m = dramaPeople(x);
    if (m.includes(npc)) out.push({ key: `drama:${x.id}`, kind: 'pair', title: x.title, with: m.filter((n) => n !== npc) as NpcId[] });
  }
  for (const [id, ev] of Object.entries(TALK)) {
    if (ev.lines?.[npc]) out.push({ key: `talk:${id}:${npc}`, kind: 'talk', title: ev.title ?? id });
  }
  if (NIGHT[npc]) out.push({ key: `night:${npc}`, kind: 'night', title: NIGHT_PLACE[NIGHT[npc].place ?? ''] ?? '夜の館内で' });
  if (L.requests[npc]) out.push({ key: `request:${npc}`, kind: 'request', title: '奈落棟への届け物' });
  if (LATE[npc]?.letter) out.push({ key: `letter:${npc}`, kind: 'letter', title: '置き土産の手紙' });
  if (LOVER[npc]) {
    out.push({ key: `lover:${npc}`, kind: 'lover', title: '恋人になる' });
    for (const place of Object.keys(LOVER[npc].events ?? {})) out.push({ key: `lover:${npc}:${place}`, kind: 'lover', title: LOVER_PLACE[place] ?? '恋人と' });
  }
  return out;
}

/** 見た数と全部の数 */
export function zukanCount(npc: NpcId, seen: readonly string[]): { seen: number; total: number } {
  const all = zukanEntries(npc);
  const set = new Set(seen);
  return { seen: all.filter((e) => set.has(e.key)).length, total: all.length };
}

/** 図鑑に載る全部の印（同じ出来事に何人出ても 1 つ） */
export function zukanAllKeys(): string[] {
  return [...new Set([...ZUKAN_SHOWN, ...ZUKAN_SECOND.map((x) => x.npc)].flatMap((n) => zukanEntries(n).map((e) => e.key)))];
}

/**
 * 2 周目から出る人の枠（2026-12-06 本人：「一旦今はユリウスの枠と女性姉妹、チャンピオンの 4 人」）。
 * 2026-12-23 に 4 人とも本編に入った：優勝して解放するまでは黒いシルエット、解放したら 1 ページ目の人と同じように開ける（ui/zukan.ts）。シルエットの絵は ui/zukan/sil_<id>（ユリウスは本人の絵から作った黒い影。
 * 姉妹とチャンピオンはまだ人物が決まっていないので、仮の影）
 */
export const ZUKAN_SECOND: readonly { id: string; npc: NpcId; sil: string; unlock: 'hard' | 'normal' | 'easy' }[] = [
  // 解放条件（2026-12-08 本人）：むずかしいで優勝→チャンピオン（セバスチャン）、ふつう→ユリウス、やさしい→姉妹（双子）。図鑑の 2 ページ目に書く
  // 並び（2026-12-18 本人）：左から双子、ユリウス、セバスチャン。解放条件は各枠についているので並びと一緒に動く
  { id: 'sister1', npc: 'npc_21_noir', sil: 'sister1', unlock: 'easy' },
  { id: 'sister2', npc: 'npc_22_niveal', sil: 'sister2', unlock: 'easy' },
  { id: 'julius', npc: 'npc_02_julius', sil: 'julius', unlock: 'normal' },
  { id: 'champion', npc: 'npc_23_sebastian', sil: 'champion', unlock: 'hard' },
];

/**
 * 図鑑に出さない人（2026-12-08 本人：1 周目の顔ぶれからヴィクターとアルバートを外す）。データとコードは消さず、図鑑に出さないだけ。
 * 本編から外す作業は別。
 */
export const ZUKAN_HIDDEN: readonly NpcId[] = ['npc_08_dojima', 'npc_12_kuze'];
/** 図鑑の 1 ページ目に出る今の NPC */
export const ZUKAN_SHOWN: readonly NpcId[] = POOL_IDS.filter((n) => !ZUKAN_HIDDEN.includes(n) && !isSecondCast(n));

/**
 * 1 周目に加わる 5 人（2026-12-08 本人決定）。まだゲームのデータ（能力・声・台詞・出来事）が無いので、図鑑では立ち絵・名前・職業・紹介文だけ。
 * 枠 ID は人物納品の番号（r1_01…）。絵は public/assets/ui/zukan/new_<id>.webp（通常の立ち絵）。
 * 年齢が決まっていない人は age を書かない（図鑑では「？歳」）。紹介文はほかの人と同じ「職業と一言」の長さ（仮。本編に入れる時に見直す）
 */
export interface ZukanNew { id: string; gender: 'm' | 'f'; age?: number; ageText?: { ja: string; en: string }; name: { ja: string; en: string }; job: { ja: string; en: string }; profile: { ja: string; en: string } }
/** 2026-12-09 に 5 人とも本編に入った（ZUKAN_SHOWN に並ぶ）ので空。2 周目の新しい人の仮置きに使う */
export const ZUKAN_NEW: readonly ZukanNew[] = [];
