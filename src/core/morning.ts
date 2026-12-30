/**
 * 朝（本人の依頼 2026-11-30）。台詞は data/life_morning.json、流れは app/game.ts（寝台・ノック・朝のつぶやき）と ui/talk.ts（朝のあいさつ）。
 * - 寝る時にアラームを掛ける：朝 6:00 から 30 分ごと（奈落棟は格子が開く 7:00 から）。起きた時刻から朝の自由時間が始まる。
 * - NPC の起きる時刻は人ごとにばらける（data の wake の幅の中で、日と人で決まる）。起きるまでは個室で眠っている。
 * - 眠っている人の扉を叩くと、眠りの浅い人は起きてくる。深い人は返事がないことが多い（日と人で決まる）。
 * - 朝の間、その日に初めて話しかけた時は朝のあいさつ。起きている人の頭の上に、ときどき朝の独り言・立ち話が出る。
 * 主人公への補正は無い。乱数は日と人で決まる派生乱数だけ。
 */
import { lineText } from '../i18n/data';
import morningJson from '../data/life_morning.json';
import type { CharId, NpcId } from '../data/characters';
import { Rng } from './rng';
import { CLOCK, clockMinutes } from './clock';
import { homeOf } from '../world/rooms';
import { rankEdge, tvOf } from './tvshow';
import type { GameState } from './types';

export const MORNING = {
  /** アラームを掛けられる時刻（分）。30 分ごと */
  alarms: [360, 390, 420, 450, 480, 510],
  /** 奈落棟で掛けられるいちばん早い時刻（格子が開く 7:00） */
  prisonEarliest: 420,
  /** 何もしなければ 7:00 */
  standard: CLOCK.wake as number,
  /** 眠りの深い人が、ノックで起きてくる見込み */
  deepWake: 0.25,
  /** 朝のあいさつ・独り言を出すのは朝食が終わるまで（9:00） */
  until: CLOCK.free as number,
  /** 独り言・立ち話の間隔（シミュレーション時間ミリ秒、だいたい） */
  chatEvery: 14_000,
  chatShow: 3_200,
} as const;

interface MorningPerson { wake: [number, number]; deep: boolean; sleepy: [string, string]; greet: string[]; chat: MorningChat }
/** 頭の上の独り言。any 以外は、その朝に本当に当てはまる時だけ候補に入る（chatPool） */
export interface MorningChat { any: string[]; food: string[]; prison: string[]; top: string[]; gone: string[]; gossip: string[] }
const DATA = morningJson as unknown as { people: Partial<Record<NpcId, MorningPerson>>; livingOnly: string[] };
/** 光や天気の話。地下の奈落棟では言わない */
const LIVING_ONLY = new Set(DATA.livingOnly);
export const morningOf = (npc: NpcId): MorningPerson | undefined => DATA.people[npc];

/** アラームの選択肢（奈落棟の房なら 7:00 から） */
export function alarmChoices(prison: boolean): number[] {
  return MORNING.alarms.filter((m) => !prison || m >= MORNING.prisonEarliest);
}

/** 主人公の起きる時刻（その朝。掛けていなければ 7:00） */
export function heroWake(s: GameState): number {
  const v = Number(s.flags.alarm ?? MORNING.standard);
  return Number.isFinite(v) ? v : MORNING.standard;
}

/** NPC の起きる時刻（その日。5 分刻み）。1 日目は開会式があるので全員 7:00 */
export function wakeAt(s: GameState, npc: CharId): number {
  const p = morningOf(npc as NpcId);
  if (!p || s.day <= 1) return MORNING.standard;
  const [lo, hi] = p.wake;
  const m = Rng.derive(s.seed, `wake:${s.day}:${npc}`).int(lo, hi);
  return Math.round(m / 5) * 5;
}

/** いま眠っているか（朝のフェーズで、起きる時刻の前、自分の部屋にいて、まだ起こされていない） */
export function asleep(s: GameState, npc: CharId): boolean {
  if (npc === 'hero' || s.phase !== 'morning' || s.day <= 1) return false;
  const a = s.actors[npc];
  if (!a?.alive || a.pos.room !== homeOf(s, npc)) return false;
  if (s.flags[`woke:${s.day}:${npc}`]) return false;
  return clockMinutes(s) < wakeAt(s, npc);
}

/**
 * 朝、自分の部屋の外にいる人は、もう起きている（番組を見た・出来事に出た・悲鳴で駆けつけた）。毎コマ見て、印を付ける（npc/brain.ts）。
 * 前は、起きる時刻より早く部屋の外で話していた人が、部屋へ戻ると「寝ているみたい」に戻っていた（2026-12-30 本人の実機、モニカ）
 */
export function noteAwake(s: GameState, npc: CharId): void {
  if (s.phase !== 'morning' || s.day <= 1 || npc === 'hero') return;
  const a = s.actors[npc];
  if (!a?.alive || a.pos.room === homeOf(s, npc)) return;
  const k = `woke:${s.day}:${npc}`;
  if (!s.flags[k] && clockMinutes(s) < wakeAt(s, npc)) s.flags[k] = true;
}

/** 扉を叩いた時、起きてくるか（眠りの浅い人は起きる。深い人は日と人で決まる見込みで）。起きたら、その日はもう眠らない */
export function knockWake(s: GameState, npc: NpcId): boolean {
  const p = morningOf(npc);
  if (!p) return true;
  const woke = !p.deep || Rng.derive(s.seed, `knockWake:${s.day}:${npc}`).chance(MORNING.deepWake);
  if (woke) s.flags[`woke:${s.day}:${npc}`] = true;
  return woke;
}

/** その日に初めて話しかけた時の朝のあいさつ（朝食が終わるまで。1 人 1 日 1 回）。無ければ null */
export function greetLine(s: GameState, npc: NpcId): string | null {
  return greetLineSrc(s, npc)?.text ?? null;
}

/** 「早いな」と言うのはここまで（分。7:30） */
const EARLY_UNTIL = 450;
/** そのあいさつが、いまの棟・時刻・朝食・眠っている人に合うか（2026-12-25：8 時半の「早いな」、食べ終わった人の「朝飯で回復してくる」） */
export function greetFits(s: GameState, npc: NpcId, text: string): boolean {
  if (s.actors[npc]?.house === 'prison' && LIVING_ONLY.has(text)) return false;
  if (/早いな|早いね|早えな|早いわね/.test(text) && clockMinutes(s) > EARLY_UNTIL) return false;
  if (/朝飯/.test(text) && s.flags[`ate:${s.day}:breakfast:${npc}`]) return false;
  if (/妹は、まだ寝ている/.test(text) && !asleep(s, 'npc_22_niveal')) return false;
  return true;
}
/** ほかの人がまだ眠っている時だけの独り言（「まだ寝ている者がいるのか」など） */
const SLEEPER = /まだ寝て(い)?る|誰か起きて/;

/** 朝のあいさつと、その日本語の元の文（録音済みの台詞ごとの声を引くため。2026-12-03） */
export function greetLineSrc(s: GameState, npc: NpcId): { text: string; src: string } | null {
  const p = morningOf(npc);
  if (!p?.greet.length || s.phase !== 'morning' || clockMinutes(s) >= MORNING.until) return null;
  const k = `greet:${s.day}:${npc}`;
  if (s.flags[k]) return null;
  s.flags[k] = true;
  const fit = p.greet.filter((x) => greetFits(s, npc, x));
  const src = Rng.derive(s.seed, k).pick(fit.length ? fit : p.greet);
  return { text: lineText(src), src };
}

/**
 * いま言ってよい朝の独り言（2026-12-22 本人「モニカの頭に出てるコメント、セリフがおかしい」＝話題の名前だけが出ていた）。
 * 時刻・棟・前の日にあった事に合う物だけを候補にする
 */
export function chatPool(s: GameState, npc: NpcId): string[] {
  const c = morningOf(npc)?.chat;
  if (!c) return [];
  const y = s.day - 1;
  const others = Object.keys(s.actors).some((id) => id !== npc && id !== 'hero' && asleep(s, id as NpcId));
  const out = c.any.filter((x) => others || !SLEEPER.test(x));
  const wing = s.actors[npc]?.house;
  if (!s.flags[`ate:${s.day}:breakfast:${npc}`]) out.push(...c.food);
  if (wing === 'prison') out.push(...c.prison);
  const h = s.history.find((x) => x.day === y);
  const rank = h?.mainRanking.indexOf(npc) ?? -1;
  if (rank >= 0 && rank < rankEdge(h!.mainRanking.length)) out.push(...c.top);
  // 誰かが脱落した次の朝は、昨夜の盛り上がりを話さない
  if (h?.eliminated.length) out.push(...c.gone);
  else if ((wing === 'living' && tvOf(s).goukon?.day === y) || s.flags[`arrow:${wing}`] === y) out.push(...c.gossip);
  return out;
}

/** 朝の独り言・立ち話（日と人で並びが決まり、順に使う。候補を使い切るまで同じ文をくり返さない） */
export function chatLine(s: GameState, npc: NpcId, n: number): string | null {
  const pool = chatPool(s, npc);
  if (!pool.length) return null;
  return lineText(Rng.derive(s.seed, `mchat:${s.day}:${npc}`).shuffle([...pool])[n % pool.length]);
}
