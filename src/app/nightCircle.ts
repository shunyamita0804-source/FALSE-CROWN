/**
 * 部屋着の時間の小さな出来事の流れ（決まりは core/nightCircle.ts、台詞は data/night_circle.json）。
 * 輪になっている部屋に主人公が入ると、数秒で声がかかる（大きな出来事と同じ起き方。断れば、その夜はもう出ない）。
 * 消灯前の個室の訪問は、招かれて入った部屋で少しすると出る。その夜は相手から切り出す話（app/game.ts の onBrainEvent）の代わり。
 */
import { faceForTalk } from '../world/sim';
import { isLover, loverEventDue } from '../core/lover';
import { playLoverEvent } from './lover';
import { G } from './game';
import { freezeCast } from '../world/presence';
import { fillLine, toStory } from './life';
import { choose, h, toast } from '../ui/dom';
import { pkCard } from '../ui/games/pkstage';
import { setSpecialWear } from '../ui/art';
import { shortName } from '../core/state';
import { greetFace } from '../npc/speech';
import { markSawNight, sawNightKey, visitGreet, visitWarm } from '../core/nightCircle';
import {
  CIRCLE, byStyle, cardBettors, cardName, circleDone, circleKindOf, circleMembers, dealHiLo, fillCircle, hiloRight, listenCaught, markCircle,
  namesOf, resolveHiLo, visitDue, resolveTalk, resolveVisit, visitReply, talkPlan, type VisitTopic, type CircleKind, type TalkPick, type TalkPlan,
} from '../core/nightCircle';
import { nightDue } from '../core/nightEvents';
import { nightEventHolding } from './nightEvents';
import { gatheringHolding } from './gathering';
import type { CharId, NpcId } from '../data/characters';
import { isPrivateRoom, ownerOfRoom } from '../world/rooms';
import { withCg } from './sceneCg';

type L = { s: string; t: string; e?: string };
const DELAY = 2500;
const VISIT_DELAY = 900;
let busy = false;
let armed: { key: string; at: number } | null = null;
const story = (lines: L[]) => G.ui.playStory(toStory(lines));
/** 声がかかる直前と最中。NPC から主人公へ話しかけるのを止める */
export const nightCircleHolding = (): boolean => busy || armed !== null;

export function nightCircleTick(): void {
  const s = G.state;
  if (!s || busy || G.heroBusy || nightEventHolding() || gatheringHolding()) { armed = null; return; }
  // 部屋着の姿をもう見た人を覚える（個室の訪問の出だしが変わる）
  const room = s.actors.hero.pos.room;
  // 個室の中は数えない（訪ねた相手は、出だしの台詞の前に「もう見た」にならないように）
  if (s.phase === 'night' && !isPrivateRoom(room)) markSawNight(s);
  // 消灯前の個室の訪問：招かれて入った部屋で、相手が部屋着なら少しして軽い話の場面
  const owner = ownerOfRoom(s, room);
  if (owner && owner !== 'hero' && isPrivateRoom(room)) {
    if (!visitDue(s, owner as NpcId)) { armed = null; return; }
    const vkey = `visit:${owner}:${s.day}`;
    if (!armed || armed.key !== vkey) { armed = { key: vkey, at: s.simTime }; return; }
    if (s.simTime - armed.at < VISIT_DELAY) return;
    armed = null;
    void nightVisitScene(owner as NpcId);
    return;
  }
  const kind = circleKindOf(s, room);
  // 大きな出来事（ナイト・ブラフ・深夜ラジオ）がこの部屋で起きる時間は、そちらを優先する
  const big = nightDue(s);
  if (!kind || circleDone(s, kind) || (big && big.room === room)) { armed = null; return; }
  const members = circleMembers(s, room);
  if (!members.length) { armed = null; return; }
  const key = `${kind}:${s.day}`;
  if (!armed || armed.key !== key) { armed = { key, at: s.simTime }; return; }
  if (s.simTime - armed.at < DELAY) return;
  armed = null;
  void play(kind, members);
}

async function play(kind: CircleKind, members: NpcId[]): Promise<void> {
  busy = true;
  G.heroBusy = true;
  // 話の間は輪の人をその場に留める（2026-12-18）
  freezeCast(members, true);
  try {
    if (kind === 'cards') await cards(members);
    else if (kind === 'prison') await talk(kind, members);
    else await withCg('circle_living', () => talk(kind, members));
    G.save();
  } finally {
    freezeCast(members, false);
    busy = false;
    G.heroBusy = false;
  }
}

// ---------------- 話の輪 ----------------

async function talk(kind: 'lounge' | 'prison', members: NpcId[]): Promise<void> {
  const s = G.state!;
  const C = CIRCLE.lounge;
  const p = talkPlan(s, kind, members);
  const names = namesOf(s, members);
  const intro = kind === 'prison' ? CIRCLE.prison.intro : C.intro;
  const pick0 = await choose<'join' | 'listen' | 'pass'>(kind === 'prison' ? '奈落棟の夜' : '夜のリビング', fillLine(fillCircle(s, intro, { names })), [
    { label: C.join, value: 'join', kind: 'primary' },
    { label: C.listen, value: 'listen', kind: 'secondary', hint: '話は聞けるが、気づかれることもある' },
    { label: C.pass, value: 'pass', kind: 'secondary' },
  ], { cancel: 'pass' });
  if (pick0 === 'pass') { markCircle(s, kind); return; }
  if (pick0 === 'listen') {
    const n = listenCaught(s, members);
    if (n) {
      await story([{ s: 'narrator', t: fillCircle(s, C.caught, { n }) }]);
      resolveTalk(s, kind, members, p, 'caught');
      return;
    }
    await topicLines(kind, p);
    resolveTalk(s, kind, members, p, 'listen');
    toast('聞いた話を、手帳の「情報」に記録した', 'info', 2800);
    return;
  }
  await story([{ s: 'narrator', t: fillCircle(s, C.joinLine, p) }]);
  const tp = topicOf(kind, p);
  await topicLines(kind, p);
  const pick = await choose<TalkPick>(shortName(s, p.a), fillLine('何と言おう？'), [
    ...tp.choices.map((c, i) => ({ label: fillCircle(s, c.label, p), value: c.id as TalkPick, kind: i === 0 ? 'primary' as const : 'secondary' as const })),
    { label: C.silent, value: 'silent' as TalkPick, kind: 'secondary' },
  ], { cancel: 'silent' });
  const c = tp.choices.find((x) => x.id === pick);
  if (c) await story([{ s: 'hero', t: fillCircle(s, c.line, p) }, { s: 'narrator', t: fillCircle(s, c.react, p) }]);
  resolveTalk(s, kind, members, p, pick);
  if (kind === 'prison') await withCg('cards_prison', () => prisonCards(members));
  else toast('聞いた話を、手帳の「情報」に記録した', 'info', 2800);
}

function topicOf(kind: 'lounge' | 'prison', p: TalkPlan) {
  return kind === 'prison' ? CIRCLE.prison.topics[p.topic === 'rival' ? 'rival' : 'gripe'] : CIRCLE.lounge.topics[p.topic];
}

async function topicLines(kind: 'lounge' | 'prison', p: TalkPlan): Promise<void> {
  const s = G.state!;
  const tp = topicOf(kind, p);
  const open = fillCircle(s, byStyle(s, tp.open, p.a), p, p.a);
  const reply = fillCircle(s, byStyle(s, tp.reply, p.b), p, p.b);
  await story([{ s: p.a, t: open, e: p.topic === 'love' ? 'smile' : p.topic === 'gripe' ? 'tired' : 'think' }, { s: p.b, t: reply, e: p.topic === 'love' ? 'smile' : 'normal' }]);
}

// ---------------- ハイ＆ロー ----------------

/** めくった札を大きく見せる（文字だけにしない） */
function cardEl(n: number, turn: number, note: string): HTMLElement {
  // n は 1（A）〜13（K）。同じ数が続いても同じ札に見えないよう、マークは順番ごとに変える
  const card = pkCard((n === 1 ? 12 : n - 2) * 4 + ((n + turn) % 4), 84);
  card.style.position = 'relative';
  return h('div', { class: 'col', style: 'gap:10px;align-items:center' }, card, h('div', null, note));
}

/** 3 回の読み（主人公）。null＝見ているだけ */
async function heroCalls(cards: number[]): Promise<boolean[]> {
  const C = CIRCLE.cards;
  const calls: boolean[] = [];
  for (let i = 0; i < 3; i++) {
    const high = await choose<boolean>(`ハイ＆ロー ${i + 1}/3`, cardEl(cards[i], i, C.turnQ.replace('{card}', cardName(cards[i]))), [
      { label: C.high, value: true, kind: 'secondary' },
      { label: C.low, value: false, kind: 'secondary' },
    ], { cancel: false });
    calls.push(high);
    const same = cards[i + 1] === cards[i];
    await story([{ s: 'narrator', t: `${C.next.replace('{card}', cardName(cards[i + 1]))}　${same ? C.tie : hiloRight(cards, i, high) ? C.right : C.wrong}` }]);
  }
  return calls;
}

function scoreLine(scores: Map<CharId, number>): string {
  const s = G.state!;
  return CIRCLE.cards.score.replace('{list}', [...scores.entries()].map(([id, n]) => `${shortName(s, id)} ${n}`).join('・'));
}

async function cards(members: NpcId[]): Promise<void> {
  const s = G.state!;
  const C = CIRCLE.cards;
  const host = [...members].sort((a, b) => (cardBettors(s, [b]).length - cardBettors(s, [a]).length) || a.localeCompare(b))[0];
  await story([{ s: 'narrator', t: fillCircle(s, C.intro, { names: namesOf(s, members) }) }, { s: host, t: fillCircle(s, byStyle(s, C.invite, host), {}, host), e: 'smile' }]);
  const has = s.actors.hero.pieces >= 1;
  const bet = await choose<'bet' | 'free' | 'pass'>('夜の遊び', fillLine(C.rules), [
    ...(has ? [{ label: C.bet, value: 'bet' as const, kind: 'primary' as const, hint: `手持ち ${s.actors.hero.pieces} メダル` }] : []),
    { label: C.free, value: 'free', kind: has ? 'secondary' : 'primary' },
    { label: C.pass, value: 'pass', kind: 'secondary' },
  ], { cancel: 'pass' });
  if (bet === 'pass') { markCircle(s, 'cards'); return; }
  if (!has) await story([{ s: 'narrator', t: C.noPiece }]);
  const npcBet = cardBettors(s, members);
  const heroBet = bet === 'bet';
  if (heroBet && !npcBet.length) await story([{ s: 'narrator', t: C.aloneBet }]);
  else if (npcBet.length + (heroBet ? 1 : 0) >= 2) await story([{ s: 'narrator', t: fillCircle(s, C.bettors, { names: namesOf(s, [...npcBet, ...(heroBet ? ['hero' as CharId] : [])]) }) }]);
  const deal = dealHiLo(s, 'cards', members);
  const calls = await heroCalls(deal.cards);
  const r = resolveHiLo(s, 'cards', members, deal, calls, heroBet);
  const lines: L[] = [{ s: 'narrator', t: scoreLine(r.scores) }];
  if (r.winner === 'hero') {
    lines.push({ s: 'narrator', t: C.heroWin });
    const loser = members.find((n) => n !== host) ?? host;
    lines.push({ s: loser, t: byStyle(s, C.lose, loser), e: 'smile' });
  } else if (r.winner) lines.push({ s: r.winner, t: byStyle(s, C.win, r.winner), e: 'smile' });
  else lines.push({ s: 'narrator', t: C.draw });
  if (r.potWinner) lines.push({ s: 'narrator', t: fillCircle(s, C.potWin.replace('{pot}', String(r.pot)), { w: r.potWinner }) });
  else if (npcBet.length + (heroBet ? 1 : 0) >= 2) lines.push({ s: 'narrator', t: C.potBack });
  await story(lines);
  if (r.potWinner === 'hero') toast(`+${r.pot - 1} メダル`, 'good', 2400);
  else if (r.potWinner && heroBet) toast('-1 メダル', 'info', 2400);
}

async function prisonCards(members: NpcId[]): Promise<void> {
  const s = G.state!;
  const P = CIRCLE.prison;
  const host = members[0];
  const go = await choose<boolean>('奈落棟の夜', fillLine(fillCircle(s, P.cards, { h: host })), [
    { label: P.play, value: true, kind: 'primary' },
    { label: P.watch, value: false, kind: 'secondary' },
  ], { cancel: false });
  const deal = dealHiLo(s, 'prison', members);
  if (!go) { resolveHiLo(s, 'prison', members, deal, null, false); return; }
  const calls = await heroCalls(deal.cards);
  const r = resolveHiLo(s, 'prison', members, deal, calls, false);
  const lines: L[] = [{ s: 'narrator', t: scoreLine(r.scores) }];
  if (r.winner === 'hero') lines.push({ s: 'narrator', t: P.breadWin });
  else if (r.winner) lines.push({ s: r.winner, t: byStyle(s, CIRCLE.cards.win, r.winner), e: 'smile' }, { s: 'narrator', t: fillCircle(s, P.breadLose, { w: r.winner }) });
  else lines.push({ s: 'narrator', t: CIRCLE.cards.draw });
  await story(lines);
}

// ---------------- 消灯前の個室の訪問 ----------------

export async function nightVisitScene(owner: NpcId): Promise<void> {
  const s = G.state!;
  const V = CIRCLE.visit;
  busy = true;
  G.heroBusy = true;
  freezeCast([owner], true);
  faceForTalk(s, owner);
  // 恋人の部屋では、恋人は特別な一着（d）で迎える（2026-12-21 本人）。場面の間だけ。絵の無い人は今夜の服のまま（ui/art.ts）
  const special = isLover(s, owner);
  if (special) setSpecialWear(owner, true);
  try {
    // 恋人の部屋：はじめての訪問は恋人の場面（各 1 パターン。app/lover.ts）
    if (isLover(s, owner) && loverEventDue(s, 'room')) {
      await playLoverEvent('room', owner);
      s.flags[sawNightKey(s, owner)] = 1;
      // この夜の訪問は済み（印が無いと、恋人の場面のすぐ後にふつうの訪問の「入れ」が続いていた）
      markCircle(s, `visit:${owner}`);
      G.save();
      return;
    }
    // 出だしは人ごと・友好度の段・その夜もう部屋着を見たかで変わる（core/nightCircle.ts の visitGreet）。最初の顔は控えめに
    const greet = visitGreet(s, owner);
    await story(greet.map((x, i) => ({ s: owner, t: fillCircle(s, x, {}, owner), e: i === 0 ? greetFace(owner) : 'smile' })));
    s.flags[sawNightKey(s, owner)] = 1;
    const warm = visitWarm(s, owner);
    const topic = await choose<VisitTopic>(V.q, fillLine(`${shortName(s, owner)}の部屋。`), V.topics.map((x, i) => ({ label: x.label, value: x.id, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: 'small' as VisitTopic });
    const fit = resolveVisit(s, owner, topic);
    await story([
      { s: 'hero', t: V.hero[topic] },
      { s: owner, t: fillCircle(s, visitReply(s, owner, topic), {}, owner), e: fit ? 'smile' : 'normal' },
      { s: 'narrator', t: fillCircle(s, fit ? V.good : V.plain, { a: owner }) },
      { s: owner, t: byStyle(s, warm ? V.byeWarm : V.bye, owner), e: 'smile' },
      { s: 'narrator', t: V.close },
    ]);
    G.save();
  } finally {
    if (special) setSpecialWear(owner, false);
    freezeCast([owner], false);
    busy = false;
    G.heroBusy = false;
  }
}
