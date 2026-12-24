/**
 * 「2人で話す」の流れ（第一フェーズ集中開発指示 09 章）。
 * 1. 主人公が選ぶ → 2. 相手が承諾・拒否（social.inviteVerdict、主人公専用の補正なし）→ 3. 承諾なら同行を始める
 * 4. 生活棟：主人公の自室へ自動で歩く。5. 奈落棟：人の少ない一角へ歩く（「ここなら少し話せそうだ」。秘密は保証しない）
 * 6. 着いたら 2 人用の会話メニュー → 7・8. 終われば NPC は通常の行動へ、主人公も自由に動ける。
 * 会話終了・拒否・移動中の中断（スティックで歩き出した後に時間切れ、相手がついて来られない）・競技や集合の開始の
 * どの場合でも endPair で同行と操作制限を解く。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import type { NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { addInvite, dismissGuest, INVITE_TIME, inviteVerdict } from '../npc/social';
import { remarkPair } from '../npc/pairRemarks';
import { rngOf } from '../core/state';
import { cellAtTile } from '../world/cells';
import { ROOMS, doorApproach } from '../world/maps';
import { findPath } from '../world/path';
import { homeOf, isPrivateRoom } from '../world/rooms';
import { actorsIn, collisionOf, occupiedSet, setRouteTo } from '../world/sim';
import { anyModal, toast } from './dom';

export interface PairCtx {
  npc: NpcId;
  area: 'living' | 'prison';
  /** 向かう部屋と、着いてから立つマス（奈落棟の一角） */
  dest: string;
  spot?: { x: number; y: number };
  mode: 'walk' | 'talk';
  /** 歩き始めた時刻（シミュレーション時間） */
  at: number;
  /** 主人公がスティックで自分で歩き出した（自動の歩きをやめた） */
  manual?: boolean;
  /** この同行を始めた大会（別の大会を始めたら捨てる） */
  state: GameState;
}

let pair: PairCtx | null = null;
export const currentPair = (): PairCtx | null => pair;
/** 誰かと「2人で話す」の途中か（自室へ歩いている間・話している間） */
export const pairing = (): boolean => !!pair && pair.state === G.state;
export const pairWith = (npc: NpcId): boolean => pair?.npc === npc;

/** 奈落棟の「会話用の一角」：房の外の歩ける床で、ほかの人からいちばん離れたマス（主人公から行けるもの） */
export function talkCorner(s: GameState, roomId: string, npc: NpcId): { x: number; y: number } | null {
  const grid = collisionOf(s, roomId);
  const hero = s.actors.hero;
  const others = actorsIn(s, roomId).filter((a) => a.id !== 'hero' && a.id !== npc);
  const room = ROOMS[roomId];
  const doorTiles = room.doors.flatMap((d) => doorApproach(room, d));
  const nearDoor = (x: number, y: number) => doorTiles.some((d) => Math.abs(d.x - x) + Math.abs(d.y - y) <= 3);
  let best: { x: number; y: number; score: number } | null = null;
  for (let y = 1; y < grid.length - 1; y++) {
    for (let x = 1; x < (grid[0]?.length ?? 0) - 1; x++) {
      if (grid[y][x] !== false || cellAtTile(roomId, x, y) || nearDoor(x, y)) continue;
      // 隣（話し相手が立つマス）も歩けること
      if (![[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => grid[y + dy]?.[x + dx] === false)) continue;
      const far = others.length ? Math.min(8, ...others.map((o) => Math.hypot(o.pos.x - x, o.pos.y - y))) : 8;
      const score = far * 10 - Math.hypot(hero.pos.x - x, hero.pos.y - y);
      if (!best || score > best.score) best = { x, y, score };
    }
  }
  if (!best) return null;
  return findPath(grid, hero.pos, best, occupiedSet(s, roomId, 'hero')) ? { x: best.x, y: best.y } : null;
}

export type PairStart = { ok: true; area: 'living' | 'prison' } | { ok: false; reason: 'busy' | 'distrust' | 'deadline' | 'full' | 'noPlace' };

/** 「2人で話す」を持ちかける。承諾されたら同行を始め、行き先へ自動で歩き出す */
export function beginPair(npc: NpcId): PairStart {
  const s = G.state!;
  const hero = s.actors.hero;
  const A = s.actors[npc];
  if (pair) endPair('replace');
  // 合流の時間は会場から出られない（app/merge.ts）
  if (G.merge) return { ok: false, reason: 'noPlace' };
  const area = ROOMS[hero.pos.room]?.area === 'prison' ? 'prison' : 'living';
  const v = inviteVerdict(s, 'hero', npc, rngOf(s));
  if (!v.accept) return { ok: false, reason: v.reason === 'ok' ? 'busy' : v.reason };
  let dest = hero.pos.room;
  let spot: { x: number; y: number } | undefined;
  if (area === 'living') {
    dest = homeOf(s, 'hero');
    if (!isPrivateRoom(dest)) return { ok: false, reason: 'noPlace' };
    if (!addInvite(s, 'hero', npc)) return { ok: false, reason: 'full' };
  } else {
    spot = talkCorner(s, hero.pos.room, npc) ?? undefined;
    if (!spot) return { ok: false, reason: 'noPlace' };
  }
  // 同じ部屋で見ていた人の頭の上に一言（「〇〇と〇〇か」。npc/pairRemarks.ts）
  remarkPair(s, 'hero', npc, actorsIn(s, hero.pos.room).map((x) => x.id), rngOf(s));
  A.goal = { kind: 'follow', target: 'hero', note: area === 'living' ? 'private' : 'pair', until: s.simTime + INVITE_TIME };
  A.path = [];
  A.route = [];
  hero.path = [];
  hero.route = [];
  if (!setRouteTo(s, hero, dest, spot)) {
    dismissGuest(s, npc);
    return { ok: false, reason: 'noPlace' };
  }
  pair = { npc, area, dest, spot, mode: 'walk', at: s.simTime, state: s };
  Sound.se('confirm');
  return { ok: true, area };
}

/** 同行と操作制限を解く（どの終わり方でも必ずここを通す） */
export function endPair(why: 'done' | 'cancel' | 'interrupt' | 'match' | 'lost' | 'replace'): void {
  const s = G.state;
  const p = pair;
  pair = null;
  if (!s || !p) return;
  const A = s.actors[p.npc];
  if (A && A.goal?.kind === 'follow' && A.goal.target === 'hero') dismissGuest(s, p.npc);
  const hero = s.actors.hero;
  if (p.mode === 'walk' && !p.manual) { hero.path = []; hero.route = []; }
  // 歩いている間は操作を止めていないので、ここで解くのは 2 人の会話が残した分だけ
  // （ほかの出来事の最中に同行が時間切れになると、その出来事の「手がふさがっている」印まで消していた）
  if (p.mode === 'talk' && !anyModal()) G.heroBusy = false;
  if (why === 'interrupt' || why === 'lost') toast(t('pair.stopped', { name: shortName(s, p.npc) }), 'info', 2600);
  else if (why === 'match') toast(t('pair.cut'), 'info', 2600);
}

function arrived(s: GameState, p: PairCtx): boolean {
  const hero = s.actors.hero;
  if (hero.pos.room !== p.dest) return false;
  if (!p.spot) return true;
  return Math.max(Math.abs(hero.pos.x - p.spot.x), Math.abs(hero.pos.y - p.spot.y)) <= 2;
}

/** 毎フレーム：着いたら 2 人用の会話を開く。行けなくなったら終える */
export function pairTick(): void {
  const p = pair;
  const s = G.state;
  if (!p || !s) return;
  // 開発メニューなどで別の大会を始めた：前の同行は捨てる
  if (p.state !== s) { pair = null; return; }
  const hero = s.actors.hero;
  const A = s.actors[p.npc];
  // 競技・集合・作戦時間・消灯・自由時間の終わり：同行を切る
  if (G.hall || G.strategy || G.gather || s.phase === 'curfew' || !G.inFreePhase()) return endPair('match');
  if (!A?.alive || !hero.alive) return endPair('lost');
  if (p.mode !== 'walk') return;
  if (!(A.goal?.kind === 'follow' && A.goal.target === 'hero')) return endPair('lost');
  const auto = hero.route.length > 0 || hero.path.length > 0;
  // スティックで歩き出した（自動の経路が消えた）：同行は続けるが、時間内に着かなければ終える
  if (!auto && !hero.step && !arrived(s, p)) p.manual = true;
  if (s.simTime - p.at > INVITE_TIME) return endPair('interrupt');
  if (auto || hero.step || !arrived(s, p) || anyModal() || G.heroBusy) return;
  const close = A.pos.room === p.dest && Math.max(Math.abs(A.pos.x - hero.pos.x), Math.abs(A.pos.y - hero.pos.y)) <= 3;
  if (!close) return;
  // 生活棟：自室に 2 人きりになってから。奈落棟：決めた一角（ほかの人が来ても話せるが、秘密は保証しない）
  if (p.area === 'living') {
    const extra = actorsIn(s, p.dest).filter((x) => x.id !== 'hero' && x.id !== p.npc);
    if (extra.length) {
      // 先に部屋に残っていた人（前に話した相手など）には出ていってもらう。主人公に話しかけて 3 人目にならないようにする（2026-12-01 本人）
      for (const x of extra) {
        if (x.goal?.kind !== 'goto' || x.goal.room === p.dest) dismissGuest(s, x.id);
        x.talkCd.hero = Math.max(x.talkCd.hero ?? 0, s.simTime + 30_000);
      }
      return;
    }
  }
  p.mode = 'talk';
  hero.path = [];
  hero.route = [];
  A.path = [];
  // 向かい合う
  hero.pos.dir = Math.abs(A.pos.x - hero.pos.x) >= Math.abs(A.pos.y - hero.pos.y) ? (A.pos.x > hero.pos.x ? 'right' : 'left') : (A.pos.y > hero.pos.y ? 'down' : 'up');
  if (p.area === 'prison') toast(t('pair.corner'), 'info', 2600);
  void G.ui.talkTo(p.npc, { pair: true }).finally(() => { if (pair === p) endPair('done'); });
}
