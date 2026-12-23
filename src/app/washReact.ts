/**
 * 異性用のトイレ・シャワーのまわりの反応の、画面の側（2026-12-23 本人）。決まりと台詞は core/washReact.ts、data/wash_react.json。
 * - gateBefore：「それでも入る」を選んだ後、前室にいる人が頭の上の吹き出しで一言（最大 2 人が順に）。言い終わってから扉を通る
 * - gateReturn：前室へ戻ってきた時の一言（見つかって追い出された・何事もなく出てきた）
 * - gateDenied：女性の主人公が男性用に入ろうとして断られた時の一言
 * - washLater：後で別の所で話しかけた時の、最初の一言（その後はふだんの会話）
 * 言うのは「それでも入る」を見ていた人だけ（後から来た人が「だから言ったのに」と言わない）。
 */
import { G } from './game';
import type { StoryLine } from './game';
import type { CharId, NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { denyLine, gateLine, gateOutLine, gateSpeakers, laterDue, laterLine } from '../core/washReact';
import { wearingNight } from '../core/nightCircle';
import { actorsIn, dirTo } from '../world/sim';
import { ROOMS } from '../world/maps';
import { genderOf } from '../world/access';
import { heroInWash } from '../world/toilet';
import { engaged, freezeCast, onStage } from '../world/presence';
import type { GameState } from '../core/types';

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** 吹き出しを出す長さと、次の人が言い出すまで（ms） */
const SHOW = 2600;
const NEXT = 1500;

function turn(s: GameState, who: CharId, to: CharId): void {
  const a = s.actors[who].pos;
  const b = s.actors[to].pos;
  if (a.room === b.room && !s.actors[who].seat && (a.x !== b.x || a.y !== b.y)) a.dir = dirTo(a.x, a.y, b.x, b.y);
}
/** 主人公と相手が向き合う */
export function faceEach(s: GameState, n: NpcId): void {
  turn(s, n, 'hero');
  turn(s, 'hero', n);
}

/** 部屋着のアップ絵は通常・笑顔・悲しい顔だけ。怒り・驚きの行が通常（笑って見える人がいる）で出ないように、困った顔へ寄せる */
export const wearFace = (s: GameState, n: NpcId, e?: string): string | undefined =>
  (e && wearingNight(s, n) && ['anger', 'wary', 'surprise', 'sp_dark', 'sp_rage'].includes(e) ? 'sad' : e);

/** 主人公と同じ部屋（前室）にいて、今すぐ一言言える人 */
const bystanders = (s: GameState): NpcId[] =>
  actorsIn(s, s.actors.hero.pos.room).map((a) => a.id).filter((id): id is NpcId => id !== 'hero' && onStage(s, id) && !engaged(id, s));

function say(s: GameState, n: NpcId, text: string, delay = 0): void {
  turn(s, n, 'hero');
  s.actors[n].bubble = { text: lineText(text), from: s.simTime + delay, until: s.simTime + delay + SHOW };
}

/** 扉を通る前に、前室の人がツッコむ。誰もいなければすぐ終わる */
export async function gateBefore(room: string): Promise<void> {
  const s = G.state;
  if (!s) return;
  const who = gateSpeakers(s, bystanders(s));
  if (!who.length) return;
  freezeCast(who, true);
  try {
    for (const n of who) {
      if (G.state !== s || !s.actors[n].alive) return;
      say(s, n, gateLine(s, n, room));
      await sleep(n === who[who.length - 1] ? NEXT + 400 : NEXT);
    }
  } finally {
    freezeCast(who, false);
  }
}

/** 前室へ戻ってきた：「それでも入る」を見ていた人のうち 1 人が一言 */
export function gateReturn(room: string, kicked: boolean): void {
  const s = G.state;
  if (!s) return;
  // 中にまだ人がいる時は「誰もいなかった」と言わない
  if (!kicked && actorsIn(s, room).some((a) => a.alive && a.id !== 'hero')) return;
  const n = gateSpeakers(s, bystanders(s).filter((x) => s.flags[`wrGate:${s.day}:${x}`]), 1)[0];
  if (!n) return;
  freezeCast([n], true);
  say(s, n, gateOutLine(s, n, kicked), 350);
  setTimeout(() => freezeCast([n], false), SHOW);
}
/** 扉を通って部屋を移った時（app/game.ts）：異性用の部屋から自分で出てきたか */
export function gateLeft(from: string): void {
  const s = G.state;
  const g = ROOMS[from]?.gender;
  if (s && g && g !== genderOf(s, 'hero')) gateReturn(from, false);
}

/** 男性用に入れなかった女性の主人公に、前室の人が軽く一言（1 人 1 日 1 回） */
export function gateDenied(room: string): void {
  const s = G.state;
  const g = ROOMS[room]?.gender;
  if (!s || !g || g === genderOf(s, 'hero')) return;
  const x = denyLine(s, bystanders(s));
  if (x) say(s, x.npc, x.text);
}

/** 後で話しかけた時に「さっきのこと」へ触れるか（水回りの外で） */
export const washLaterDue = (n: NpcId): boolean => !!G.state && !heroInWash(G.state) && laterDue(G.state, n);
export async function washLater(n: NpcId): Promise<void> {
  const s = G.state!;
  const [text, expr] = laterLine(s, n);
  const line: StoryLine = { speaker: n, text: lineText(text), expr: wearFace(s, n, expr) };
  G.heroBusy = true;
  try { await G.ui.playStory([line]); } finally { G.heroBusy = false; }
  if (G.state === s) await G.ui.talkTo(n);
}
