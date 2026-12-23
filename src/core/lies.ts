/**
 * 生活の会話で NPC が主人公につく嘘（2026-12-23 本人。数と考え方は docs/npc_lies.md）。
 *
 * - 割合は性格（腹黒さ − 素直さ）と友好度で決まる。原則の人（素直さ 9 以上・約束 8 以上）、真同盟の相手、
 *   DAY1 のアレン・ユリア（主人公にだけ正直）は 0。組んでいる相手には、性格しだいでたまにつく。
 * - 中身は、知っている話の相手を別の人にすり替えるか、知らないのに見てきたように話すか。あとで裏が取れる形だけにする。
 * - 嘘だったと分かる条件は core/lieMarks.ts。
 */
import { t } from '../i18n/i18n';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import type { Personality } from '../data/characters';
import { principled } from './allianceArc';
import { FRIEND, friendOf, isTrueAlly } from './friendship';
import { lieEase } from './lieEase';
import { lieData, lieMark } from './lieMarks';
import { honestToHero } from './rival';
import { Rng } from './rng';
import { addInfo, allied, nameOf, shortName } from './state';
import type { GameState, Info } from './types';

export { lieEase } from './lieEase';
export { lieMark } from './lieMarks';

export const LIES = {
  /** 腹黒さと素直さが同じ人の割合（0〜1） */
  base: 0.12,
  /** 腹黒さ − 素直さ 1 段（10）ごとに足す割合 */
  perStep: 0.06,
  /** 割合の上限 */
  max: 0.45,
  /** 組んでいる相手への倍率の上限 */
  ally: 0.2,
  /** 知っている話を曲げる時、もとの話に使える種類 */
  kinds: ['rumor', 'fact', 'deal'] as Info['kind'][],
  /** 曲げない話：恋の話・公の記録・本人の身の上など（すり替えると、あり得ない組み合わせになる） */
  skipTags: ['dating', 'lover', 'arrow', 'life', 'birthday', 'loan', 'cards', 'letter', 'job', 'foe', 'denial', 'ripple'],
  /** 自分に都合の悪い本当の話を、本人が「違う」と否定する割合の倍率 */
  deny: 1.5,
};

/** 性格と友好度から決まる、嘘をつく割合（0〜LIES.max）。原則の人の判定は呼ぶ側で行う */
export function lieChance(p: Pick<Personality, 'honesty' | 'scheming'>, friend: number, ally = false): number {
  const base = Math.max(0, Math.min(LIES.max, LIES.base + ((p.scheming - p.honesty) / 10) * LIES.perStep));
  return base * (ally ? Math.min(LIES.ally, lieEase(friend)) : lieEase(friend));
}

/** npc が asker につく嘘の割合。原則の人・真同盟・主人公にだけ正直な人は 0 */
export function lieRateTo(s: GameState, npc: NpcId, asker: CharId): number {
  const def = NPC_BY_ID[npc];
  if (!def || principled(npc) || isTrueAlly(s, npc, asker) || (asker === 'hero' && honestToHero(s, npc))) return 0;
  return lieChance(def.personality, asker === 'hero' ? friendOf(s, npc) : FRIEND.unlock.consult, !!allied(s, npc, asker));
}

const others = (s: GameState, skip: CharId[]): NpcId[] => (Object.keys(s.actors) as CharId[]).filter((x): x is NpcId => x !== 'hero' && !!s.actors[x].alive && !skip.includes(x)).sort();

/** 文の中の人の名前を別の人に置き換える。名前がちょうど 1 回だけ出てくる文だけ（それ以外は null） */
function swapName(s: GameState, text: string, from: CharId, to: CharId): string | null {
  for (const f of [nameOf, shortName]) {
    const parts = text.split(f(s, from));
    if (parts.length === 2) return parts.join(f(s, to));
  }
  return null;
}

/** 知っている話のうち 1 つを、target の相手だけ別の人にすり替える */
function twist(s: GameState, npc: NpcId, target: CharId, known: Info[], rng: Rng): Info | null {
  const base = known.filter((i) => i.truth && LIES.kinds.includes(i.kind) && i.about.length === 2 && i.about.every((x) => x !== 'hero' && !!s.actors[x]?.alive) && !i.tags.some((x) => LIES.skipTags.includes(x)));
  if (!base.length) return null;
  const real = rng.pick(base);
  const partner = real.about.find((x) => x !== target)!;
  const cands = others(s, [npc, target, partner]);
  if (!cands.length) return null;
  const to = rng.pick(cands);
  const text = swapName(s, real.text, partner, to);
  if (!text || trueAlready(s, text, real.kind, [target, to])) return null;
  return addInfo(s, { kind: 'rumor', text, truth: false, about: real.about.map((x) => (x === partner ? to : x)), source: npc, value: real.value, tags: real.tags.filter((x) => x === 'sighting' || x === 'deal'), data: { lie: true, lieOf: real.id } });
}

/** その 2 人の同じ種類の話が、たまたま本当にある（嘘にならない） */
const trueAlready = (s: GameState, text: string, kind: Info['kind'], pair: CharId[]): boolean =>
  Object.values(s.infos).some((i) => i.truth && (i.text === text || (i.kind === kind && i.about.length === 2 && pair.every((x) => i.about.includes(x)))));

/** 何も知らないのに、target が誰かと約束していたと話す */
function invent(s: GameState, npc: NpcId, target: CharId, rng: Rng): Info | null {
  const cands = others(s, [npc, target]).filter((x) => !allied(s, x, target) && !trueAlready(s, '', 'deal', [target, x]));
  if (!cands.length) return null;
  const to = rng.pick(cands);
  return addInfo(s, { kind: 'rumor', text: t('ng.sawDeal', { a: nameOf(s, target), b: nameOf(s, to) }), truth: false, about: [target, to], source: npc, value: 1, tags: ['deal'], data: { lie: true } });
}

/**
 * npc が asker に target の動向を聞かれた時の嘘。つかない時は null。
 * その日のうちは、同じ人について聞き直しても答えを変えない（聞き直して当たりを引けないようにする）
 */
export function lieAbout(s: GameState, npc: NpcId, asker: CharId, target: CharId, known: Info[]): Info | null {
  const told = Object.values(s.infos).find((i) => lieData(i).lie && !lieData(i).denies && i.source === npc && i.day === s.day && i.about.includes(target) && i.about[0] !== npc);
  if (told) return told;
  const rng = Rng.derive(s.seed, `lie:${s.day}:${npc}:${asker}:${target}`);
  if (!rng.chance(lieRateTo(s, npc, asker))) return null;
  return twist(s, npc, target, known, rng) ?? invent(s, npc, target, rng);
}

/**
 * 主人公が「npc と target の話」をよそで聞いてから、npc 本人に target のことを尋ねた時の否定。
 * 嘘の話なら、本人は正直に否定する。本当の話でも、都合が悪ければ嘘で否定することがある。否定しない時は null
 */
export function denyAbout(s: GameState, npc: NpcId, target: CharId): Info | null {
  const hero = s.actors.hero.knows;
  const infos = Object.keys(hero).map((k) => s.infos[k]).filter((i): i is Info => !!i);
  const heard = infos
    .filter((i) => i.source !== npc && hero[i.id].from !== npc && hero[i.id].from !== 'public' && LIES.kinds.includes(i.kind) && i.about.length === 2 && i.about.includes(npc) && i.about.includes(target) && !lieData(i).denies && !i.tags.some((x) => LIES.skipTags.includes(x)))
    .sort((a, b) => b.day - a.day);
  for (const i of heard) {
    if (infos.some((x) => lieData(x).denies === i.id && x.source === npc)) continue;
    const lie = !lieData(i).lie;
    if (lie && !(i.truth && Rng.derive(s.seed, `deny:${npc}:${i.id}`).chance(Math.min(LIES.max, lieRateTo(s, npc, 'hero') * LIES.deny)))) continue;
    return addInfo(s, {
      kind: 'rumor', text: t('lie.denied', { a: shortName(s, npc), b: shortName(s, target) }), truth: !lie, about: [npc, target], source: npc, value: 0, tags: ['denial'],
      data: lie ? { lie: true, lieOf: i.id, denies: i.id } : { denies: i.id },
    });
  }
  return null;
}

const confrontKey = (id: string) => `lieConfront:${id}`;
/** 突きつけた後に付ける印。同じ話を 2 回は突きつけられない */
export function markConfronted(s: GameState, infoId: string): void {
  s.flags[confrontKey(infoId)] = true;
}

/** npc から直接聞いた話のうち、食い違いに気づいていて、まだ突きつけていない物（本当の話のこともある） */
export function mismatches(s: GameState, npc: CharId): Info[] {
  return Object.entries(s.actors.hero.knows).filter(([id, k]) => k.from === npc && !s.flags[confrontKey(id)] && lieMark(s, id)).map(([id]) => s.infos[id]);
}

/** npc が主人公についた嘘のうち、嘘だと分かっていて、まだ突きつけていない物 */
export function exposedLies(s: GameState, npc: CharId): Info[] {
  return mismatches(s, npc).filter((i) => i.source === npc && !!lieData(i).lie && lieMark(s, i.id) === 'exposed');
}
