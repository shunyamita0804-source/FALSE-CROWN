/**
 * 奈落マッチ速報（本人の決定 2026-11-28）。
 * 主人公が生活棟にいる日は、18:00〜19:00 も生活棟の自由時間のまま。3F リビング兼ダイニング（dining）のモニターに、
 * 奈落マッチの公開できる途中経過・暫定順位・最終結果を時刻に合わせて出す。対戦の再現はしない。
 *
 * - 試合は 18:00 に最後まで（runToEnd と同じ手順・同じ結果で）進め、1 手ごとに「観客向けの表示（view の spectator）」から
 *   公開されている段階名と合計点だけを記録する。持ち札や答えなどの非公開情報は記録しない（spectator の表示に含まれないため）。
 * - 記録は 18:05〜18:45 に均等に公開し、18:50 に最終結果を出す。19:00 に自由時間が終わり、いつもの奈落マッチの結果発表と脱落へ進む。
 * - 結果（脱落など）は 19:00 の発表まで状態に反映しない（手帳や会話で先に分からないように）。
 * - 生活棟から参加者へ助言を送る手段はない。
 */
import type { CharId } from '../data/characters';
import { consumePledges, settlePlans } from '../npc/negotiation';
import { settleDraftPromises } from '../npc/pairPledge';
import { CLOCK } from './clock';
import { noteMatchFacts } from './matchFacts';
import { engineOf, resolveTies, runToEndWatched } from './runner';
import { applyPrisonResult } from './tournament';
import type { GameState, MatchSlot } from './types';

export interface BroadcastSnap {
  /** 段階名（例：ラウンド 3 / 6） */
  label: string;
  /** 公開されている合計点（競技の観客向け表示に合計点が無い時は null） */
  standings: { id: CharId; v: number }[] | null;
}

export interface Broadcast {
  day: number;
  match: string;
  players: CharId[];
  snaps: BroadcastSnap[];
  /** 最終結果（同点の決定戦の後）。公開は 18:50 */
  ranking: CharId[];
  scores: Partial<Record<CharId, number>>;
  notes: string[];
}

/** 公開の時刻（その日の 0:00 からの分） */
export const BC_TIME = { first: CLOCK.prison + 5, last: CLOCK.prison + 45, final: CLOCK.prison + 50 } as const;
/** 記録しておく途中経過の数の上限（多い時は間引く。最後の 1 つは必ず残す） */
const MAX_SNAPS = 40;

/** 観客向けの表示から、公開されている合計点を取り出す（合計・得点・勝ち点の順に探す） */
export function publicStandings(view: unknown, players: CharId[]): BroadcastSnap['standings'] {
  if (!view || typeof view !== 'object') return null;
  const v = view as Record<string, unknown>;
  for (const k of ['totals', 'scores', 'points', 'counts']) {
    const rec = v[k];
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue;
    const r = rec as Record<string, unknown>;
    if (!players.every((p) => typeof r[p] === 'number')) continue;
    return players.map((id) => ({ id, v: r[id] as number })).sort((a, b) => b.v - a.v);
  }
  return null;
}

/** 試合を最後まで進め、公開できる途中経過を記録する（主人公が出ない奈落マッチ用） */
export async function recordBroadcast(state: GameState, slot: MatchSlot, notesFor: (e: { players: CharId[]; lottery: boolean; result: CharId[] }) => string): Promise<Broadcast> {
  const engine = engineOf(slot.id);
  const snaps: BroadcastSnap[] = [];
  const take = () => {
    const label = engine.stage(slot.state).label;
    const standings = publicStandings(engine.view(slot.state, 'spectator'), slot.players);
    const last = snaps[snaps.length - 1];
    if (last && last.label === label && JSON.stringify(last.standings) === JSON.stringify(standings)) return;
    snaps.push({ label, standings });
  };
  take();
  runToEndWatched(state, slot, take);
  const notes: string[] = [];
  const ranking = await resolveTies(state, engine.ranking(slot.state), async () => { /* 主人公は出ていない */ }, (e) => notes.push(notesFor(e)));
  return { day: state.day, match: slot.id, players: [...slot.players], snaps: thin(snaps), ranking, scores: engine.scores(slot.state), notes };
}

function thin(snaps: BroadcastSnap[]): BroadcastSnap[] {
  if (snaps.length <= MAX_SNAPS) return snaps;
  const out: BroadcastSnap[] = [];
  for (let i = 0; i < MAX_SNAPS; i++) out.push(snaps[Math.round((i * (snaps.length - 1)) / (MAX_SNAPS - 1))]);
  return out;
}

/** その時刻にモニターに出ている内容：最新の途中経過（まだ無ければ null）と、最終結果を出しているか */
export function broadcastAt(b: Broadcast, minute: number): { snap: BroadcastSnap | null; shown: number; final: boolean; started: boolean } {
  const final = minute >= BC_TIME.final;
  if (minute < BC_TIME.first) return { snap: null, shown: 0, final: false, started: minute >= CLOCK.prison };
  const n = b.snaps.length;
  const span = BC_TIME.last - BC_TIME.first;
  const shown = final ? n : Math.min(n, 1 + Math.floor(((minute - BC_TIME.first) / span) * Math.max(0, n - 1)));
  return { snap: b.snaps[shown - 1] ?? null, shown, final, started: true };
}

/** 19:00：記録しておいた結果を確定する（作戦の履行、約束の消化、脱落） */
export function settleBroadcast(state: GameState): Broadcast | null {
  const b = state.broadcast;
  if (!b) return null;
  const slot = state.match;
  if (slot && slot.kind === 'prison' && slot.day === state.day && slot.id === b.match) {
    const engine = engineOf(slot.id);
    settlePlans(state, slot.id, (plan, actor, obs) => engine.checkPlan?.(slot.state, plan, actor, obs) ?? 'unknown');
    settleDraftPromises(state, slot.state, slot.players);
  }
  consumePledges(state, b.players);
  applyPrisonResult(state, b.ranking, b.scores);
  if (slot && slot.kind === 'prison' && slot.day === state.day && slot.id === b.match) noteMatchFacts(state, slot);
  state.match = null;
  state.broadcast = undefined;
  return b;
}

/**
 * 立って観戦する所（dining のマス。スクリーンは上の壁の中央、横 31〜45 マス）と、その時の向き。先に書いた所から埋まる。
 * スクリーンのすぐ前（縦 6〜7）には立たない：頭が得点に重なり、一列に並んで誰の台詞か分からなかった（2026-12-26 本人）。
 * 脇に立つ人は横顔が見える向き。ソファの間の予約通路（横 36〜37、縦 9 から下）には立たない。
 */
export const WATCH_SPOTS: readonly { x: number; y: number; dir: 'up' | 'left' | 'right' }[] = [
  { x: 38, y: 8, dir: 'up' }, { x: 47, y: 9, dir: 'left' }, { x: 29, y: 6, dir: 'right' }, { x: 27, y: 8, dir: 'right' }, { x: 49, y: 9, dir: 'left' }, { x: 26, y: 9, dir: 'right' },
];
/** 観戦で NPC が座るソファの席（スクリーン向き）。左端の席は画面の移動の輪の下になり、台詞の持ち主が分かりにくいので使わない */
export const isWatchSeat = (seatId: string): boolean => seatId.startsWith('sofa_') && seatId !== 'sofa_1_1';
/** ソファに座って見る NPC はこの人数まで（6 席のうち 2 席は、主人公が座れるように空けておく） */
export const WATCH_SEATED_MAX = 4;

/**
 * 観戦している NPC の短い一言（吹き出し）。モニターに出ている公開の内容だけを話題にする（非公開の情報は使わない）。
 * 文言は ui.json の bc.say.*。
 */
export function watchLine(state: GameState, minute: number, pick: <T>(xs: T[]) => T, name: (id: CharId) => string, tr: (k: string, v?: Record<string, string | number>) => string): string {
  const b = state.broadcast;
  if (!b) return '';
  const at = broadcastAt(b, minute);
  if (at.final) {
    const last = b.ranking[b.ranking.length - 1];
    return pick([tr('bc.say.final1'), tr('bc.say.final2', { name: name(last) }), tr('bc.say.final3')]);
  }
  if (!at.snap) return pick([tr('bc.say.wait1'), tr('bc.say.wait2'), tr('bc.say.wait3')]);
  const st = at.snap.standings;
  const lines = [tr('bc.say.mid1'), tr('bc.say.mid2'), tr('bc.say.mid3')];
  // 先頭・最下位の話は、点に差がついている時だけ（2026-12-21 通しの確認：全員 0 点なのに「クロエが先頭か」「レックス、苦しいな」と言っていた）
  if (st && st.length) {
    if (st[0].v > (st[1]?.v ?? -Infinity)) lines.push(tr('bc.say.lead', { name: name(st[0].id) }));
    if (st.length > 1 && st[st.length - 1].v < st[st.length - 2].v) lines.push(tr('bc.say.behind', { name: name(st[st.length - 1].id) }));
    if (st[0].v === st[st.length - 1].v) lines.push(tr('bc.say.player', { name: name(pick(b.players)) }));
  } else lines.push(tr('bc.say.player', { name: name(pick(b.players)) }));
  return pick(lines);
}
