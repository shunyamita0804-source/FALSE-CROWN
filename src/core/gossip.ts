/**
 * 陰口の出来事（2026-12-23。案は共有フォルダ npc_balance_1217/ の A3、台詞は data/gossip_scenes.json）。
 *
 * - 本人のいない部屋で 2 人が悪口を言い、主人公が通りかかる。場面そのものは生活の出来事（core/lifeScenes.ts の PairScene）と同じ仕組み。
 * - 乗る・かばうは、会話イベントの噂（core/talkEvents.ts の rumors）に載る。翌日から本人に届くことがあり、届けば本人が主人公に確かめに来る（お礼を言いに来る）。
 * - 聞いた中身は手帳に残り、個室で本人に「誰が言っていたか伝える／名前は伏せる」話題になる（core/topics.ts の gossip）。
 */
import type { NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { noteAfter } from './afterline';
import { addFriend } from './friendship';
import type { PairOption, PairScene } from './lifeScenes';
import { Rng } from './rng';
import { addInfo, adjustRel, shortName } from './state';
import { talkOf } from './talkEvents';
import type { GameState, Info } from './types';

/** 調整値（仮の値） */
export const GOSSIP = {
  /** 名前まで伝えた時の、本人から言った 2 人への気持ち */
  named: { like: -10, trust: -8, hostility: 6 },
  /** 名前まで伝えた時に、告げ口したと言った側に知られる見込みと、その人との友好度 */
  found: 0.5, foundFriend: -2,
  friendNamed: 2, friendHint: 1,
} as const;

/** 場面の後：聞いた中身を手帳に残し、乗った・かばったことを噂に載せる */
export function noteGossip(s: GameState, scene: Pick<PairScene, 'id' | 'a' | 'b' | 'gossip'>, opt: PairOption | null): Info | null {
  const g = scene.gossip;
  if (!g || !scene.a || !scene.b) return null;
  s.flags.gossipDay = s.day;
  const id = `gossip:${scene.id}:${s.day}`;
  const info = s.infos[id] ?? addInfo(s, {
    id, kind: 'rumor', text: t('tp.info.gossip', { day: s.day, a: shortName(s, scene.a), b: shortName(s, scene.b), c: shortName(s, g.about), why: g.why }),
    truth: true, about: [scene.a, scene.b, g.about], source: 'hero', value: 1, tags: ['gossip'], data: { target: g.about, a: scene.a, b: scene.b },
  });
  s.actors.hero.knows[id] = { conf: 1, from: 'self', day: s.day };
  if (opt?.gossip) {
    talkOf(s).rumors.push({ about: g.about, teller: scene.a, kind: opt.gossip, day: s.day });
    // その場の 2 人から本人への気持ちも、主人公の一言で少し動く
    const d = opt.gossip === 'agree' ? { like: -3, hostility: 2 } : { like: 2, hostility: -2 };
    adjustRel(s, scene.b, g.about, d);
  }
  return info;
}

export const gossipParts = (i: Info): { target: NpcId; a: NpcId; b: NpcId } => i.data as unknown as { target: NpcId; a: NpcId; b: NpcId };

/** 本人に伝えた結果。found＝告げ口したと知った人（次に話しかけた時の最初の一言になる） */
export function tellGossip(s: GameState, i: Info, named: boolean, foundLine: (npc: NpcId) => string): { friend: number; found: NpcId | null } {
  const { target, a, b } = gossipParts(i);
  const friend = addFriend(s, 'hero', target, named ? GOSSIP.friendNamed : GOSSIP.friendHint, `gossip:${i.id}`);
  adjustRel(s, target, 'hero', { trust: named ? 4 : 2, wary: -2 });
  if (!named) return { friend, found: null };
  for (const x of [a, b]) adjustRel(s, target, x, GOSSIP.named);
  if (!s.actors[a]?.alive || !Rng.derive(s.seed, `gossipFound:${i.id}`).chance(GOSSIP.found)) return { friend, found: null };
  addFriend(s, 'hero', a, GOSSIP.foundFriend, `gossipFound:${i.id}`);
  noteAfter(s, a, { id: `gossip:${i.id}`, tone: 'awkward', lines: [[foundLine(a), 'wary']] });
  // 自分も乗っていたなら、言い返しに「あなたも笑っていた」と本人へ伝わる
  const r = talkOf(s).rumors.find((x) => x.about === target && x.teller === a && x.kind === 'agree' && !x.reached);
  if (r) r.reached = true;
  return { friend, found: a };
}
