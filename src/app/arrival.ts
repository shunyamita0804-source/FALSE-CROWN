/**
 * 到着（オープニングの最後）。玄関ホールに着いた主人公が、呼び出しを聞いて開会式の会場へ向かう。
 * 2026-12-03 本人の実機の指摘で作り直し（台本 v1 の「玄関ホールを自由に歩く」からの変更）：
 * - 参加者が全員玄関に集まっているのは不自然 → 玄関ホールは主人公ひとり（ほかの参加者は先に会場＝ゲームホールにいる）。
 * - 歩くだけで何も起きない区間は作らない → 操作させず、正面玄関の前から上の扉まで自動で歩いて、暗転して開会式へ。
 * 時計は動かない（大会はまだ始まっていない）。上の帯（日付・時刻・手帳）とスティックは出さない。
 * 立ち位置・呼び出しの台詞は data/opening.json の arrival。
 */
import { G } from './game';
import { Sound } from '../audio/audio';
import { t } from '../i18n/i18n';
import { fade } from '../ui/dom';
import { moveActor, placeIn, setPathTo, showDoorPass, speedOf } from '../world/sim';
import { aliveIds } from '../core/state';
import { ROOMS, doorApproach } from '../world/maps';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import type { Target } from '../scenes/FieldScene';
import { OPENING, fillOpening } from '../ui/opening';
import data from '../data/opening.json';

interface ArrivalData {
  room: string; hero: [number, number]; exit: string; venue: string; call: string;
}
export const ARRIVAL = (data as unknown as { arrival: ArrivalData }).arrival;

/** 到着の場面の名札（自己紹介まで ？？？。オープニングで見た 3 人だけ名前）。玄関に参加者はいないが、会話の名札の決まりとして残す */
export function arrivalName(id: CharId): string | null {
  if (!G.arrival || id === 'hero') return null;
  return OPENING.cast.includes(id) ? NPC_BY_ID[id as NpcId].short : t('arrival.unknown');
}

/** 到着の場面は自動で歩くので、調べる・話しかけるは受け付けない */
export function arrivalInteract(_target: Target, _quiet: boolean): void { /* 何もしない */ }

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 玄関ホール：呼び出し → 上の扉まで自動で歩く → 扉が開いて暗転。暗転したまま返す（開会式が明ける） */
export async function runArrival(): Promise<void> {
  const s = G.state!;
  // ほかの参加者は先に会場へ着いている（玄関には出さない）
  for (const id of aliveIds(s)) {
    if (id === 'hero') continue;
    placeIn(s, id, ARRIVAL.venue);
    const a = s.actors[id];
    a.goal = undefined;
  }
  placeIn(s, 'hero', ARRIVAL.room, { x: ARRIVAL.hero[0], y: ARRIVAL.hero[1] });
  const hero = s.actors.hero;
  hero.pos.dir = 'down';
  const room = ROOMS[ARRIVAL.room];
  const door = room.doors.find((d) => d.id === ARRIVAL.exit)!;
  // 扉の前のマス（4 マスのうち、左から 2 つ目＝扉の真ん中寄り）
  const front = doorApproach(room, door);
  const goal = front[Math.min(1, front.length - 1)];

  G.arrival = true;
  // 大会はまだ始まっていないので、上の帯（日付・時刻・次の予定・手帳）は隠す（style.css の .fc-arrival）
  document.body.classList.add('fc-arrival');
  G.fieldVisible = true;
  // 操作はさせない（スティックも出さない）。歩かせるのは下の cutscene
  G.fieldActive = false;
  G.ui.hudShow(false);
  let walking = false;
  G.cutscene = (dt: number) => {
    if (walking) moveActor(s, hero, dt, speedOf('hero'));
  };
  try {
    await fade(false, 450);
    await wait(500);
    Sound.se('gong', { volume: 0.4 });
    await G.ui.playStory([{ speaker: 'narrator', text: fillOpening(ARRIVAL.call) }]);
    // 扉まで歩く（約 4 秒）。経路が引けない時も止まらないよう、見張りの時間で切り上げる
    walking = setPathTo(s, hero, goal.x, goal.y);
    const until = performance.now() + 9000;
    while (walking && (hero.path.length || hero.step) && performance.now() < until) await wait(50);
    walking = false;
    hero.pos.dir = 'up';
    showDoorPass(ARRIVAL.room, door.id, 'hero');
    Sound.se('doorOpen', { volume: 0.45 });
    await wait(380);
    await fade(true, 600, '');
  } finally {
    G.cutscene = null;
    G.arrival = false;
    document.body.classList.remove('fc-arrival');
    G.fieldActive = false;
    G.ui.hudShow(false);
  }
}
