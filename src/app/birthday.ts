/**
 * サプライズの誕生日会の流れ（決まりは core/birthday.ts、台詞は data/birthday.json）。
 * - 持ちかけ：言い出し役に話しかけた時（言い出し役は自分から近づいてくる）。app/talkEvents.ts から呼ぶ
 * - 会：夜、アロー・ナイトと同じ時刻・部屋に主人公がいる時。時刻を過ぎたら、主人公なしで開かれたことにする
 */
import { G } from './game';
import { fillLine, toStory } from './life';
import { choose, fade, toast } from '../ui/dom';
import { notify } from '../core/bonds';
import { shortName } from '../core/state';
import { ARROW, arrowRoom } from '../core/arrowNight';
import { clockMinutes } from '../core/clock';
import {
  BDAY, afterLine, birthdayOf, cancelParty, chooseRole, fillBday, inviteTargets, orgLines, partyPossible, partyTonight, reactLines,
  resolveMissed, resolveParty, type Gift, type Role,
} from '../core/birthday';
import { todaysTalk, type TalkPlan } from '../core/talkEvents';
import type { NpcId } from '../data/characters';
import { assemble, castReady, comeIn, release, stepOut } from './stage';

type L = { s: string; t: string; e?: string };
let busy = false;
let armed: { key: string; at: number } | null = null;
const DELAY = 2000;
export const birthdayBusy = (): boolean => busy;
/** 始まる直前と最中。NPC から主人公へ話しかけるのを止める */
export const birthdayHolding = (): boolean => busy || armed !== null;

/** 言い出し役から持ちかけられる（会話イベントの枠） */
export async function playBirthdayAsk(npc: NpcId, p: TalkPlan): Promise<void> {
  const s = G.state!;
  const b = birthdayOf(s);
  p.done = true;
  if (!b.who || !b.org) return;
  const L0 = orgLines(npc);
  await G.ui.playStory(toStory(L0.open.map((t, i) => ({ s: npc, t: fillBday(s, t, b), e: i === 0 ? 'think' : 'smile' }))));
  const q = fillBday(s, L0.q ?? BDAY.organizers.npc_07_tachibana.q!, b);
  const role = await choose<Role>(shortName(s, npc), fillLine(q), BDAY.choices.map((c, i) => ({ label: c.label, value: c.id, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: 'guest' });
  let told: NpcId | undefined;
  if (role === 'invite') {
    const ts = inviteTargets(s, b);
    if (ts.length) told = await choose<NpcId>(BDAY.inviteQ, fillLine(fillBday(s, '{b}本人にばれないように、夜のことを伝える。最初に誰へ？', b)), ts.map((x) => ({ label: shortName(s, x), value: x, kind: 'secondary' as const })), { cancel: ts[0] });
  }
  const after = chooseRole(s, role, told);
  const lines: L[] = [{ s: npc, t: fillBday(s, afterLine(npc, role), after), e: 'smile' }];
  if (told) {
    lines.push({ s: 'narrator', t: fillBday(s, BDAY.inviteTold, after, { t: told }) });
    if (after.leaked) lines.push({ s: 'narrator', t: fillBday(s, BDAY.leakHint, after, { t: told }) });
  }
  await G.ui.playStory(toStory(lines));
  notify(s, { kind: 'report', title: '誕生日会', text: fillBday(s, '今夜、{room}で{b}の誕生日会（{o}が言い出した）', after), from: npc, people: [npc, after.who!] });
  toast(fillBday(s, '今夜、{room}で{b}の誕生日会。手帳に記録した', after), 'info', 3000);
  G.save();
}

/** 毎フレーム：今夜が会の夜なら、部屋に来た時に開く。時刻を過ぎたら主人公なしで済ませる */
export function birthdayTick(): void {
  const s = G.state;
  if (!s || busy || G.heroBusy) return;
  // 開発者メニュー「持ちかけから」：言い出し役がすぐ持ちかける
  if (s.flags.devBirthday) {
    const p = todaysTalk(s);
    delete s.flags.devBirthday;
    if (p?.id === 'birthday' && !p.done) { busy = true; void playBirthdayAsk(p.npc, p).finally(() => { busy = false; }); return; }
  }
  const b = partyTonight(s);
  if (!b) { armed = null; return; }
  if (s.phase !== 'night') return;
  const m = clockMinutes(s);
  if (!partyPossible(s, b)) {
    if (m >= ARROW.from) { cancelParty(s, b); void cancelled(b.org!, b); }
    return;
  }
  if (m >= ARROW.to) { resolveMissed(s, b); armed = null; G.save(); return; }
  if (m < ARROW.from || s.actors.hero.pos.room !== arrowRoom(b.wing ?? 'living')) { armed = null; return; }
  const key = `${s.day}`;
  if (!armed || armed.key !== key) { armed = { key, at: s.simTime }; return; }
  if (s.simTime - armed.at < DELAY) return;
  // 言い出し役と主役が、その部屋にいるか見えない所から呼べるまで待つ（2026-12-18）
  if (!castReady(s, [b.org, b.who], arrowRoom(b.wing ?? 'living'), s.simTime - armed.at - DELAY)) return;
  armed = null;
  void party();
}

async function cancelled(org: NpcId, b: ReturnType<typeof birthdayOf>): Promise<void> {
  const s = G.state!;
  if (!s.actors[org]?.alive) return;
  notify(s, { kind: 'report', title: '誕生日会', text: fillBday(s, orgLines(org).cancel, b), from: org, people: [org] });
  G.save();
}

async function party(): Promise<void> {
  const s = G.state!;
  const b = partyTonight(s);
  if (!b?.who || !b.org) return;
  busy = true;
  G.heroBusy = true;
  let cast: NpcId[] = [];
  try {
    s.flags[`big:${s.day}`] = 'birthday';
    const org = b.org;
    const who = b.who;
    const O = orgLines(org);
    const R = reactLines(who);
    const room = arrowRoom(b.wing ?? 'living');
    // 言い出し役は先に部屋で待っている。主役は「入ってきた」の所で、入口から入ってくる（前は別の部屋にいるまま祝われていた。2026-12-18）
    // 主役がもう部屋にいる時は、短い暗転の間に廊下へ出てもらう（目の前にいる人が「入ってきた」にならないように。2026-12-24）
    if (s.actors[who].pos.room === room) {
      await fade(true, 220);
      stepOut(s, who, room);
      s.actors[who].goal = undefined;
      s.actors[who].path = [];
      s.actors[who].route = [];
      s.actors[who].busyUntil = Math.max(s.actors[who].busyUntil ?? 0, s.simTime + 20_000);
      cast = await assemble(s, [org], room);
      await fade(false, 220);
    } else cast = await assemble(s, [org], room);
    const [open0, ...openRest] = BDAY.partyOpen.map((t: string) => ({ s: 'narrator', t: fillBday(s, t, b) }));
    if (open0) await G.ui.playStory(toStory([open0]));
    if (s.actors[who].pos.room !== room) comeIn(s, who, room);
    cast.push(...await assemble(s, [who], room));
    await G.ui.playStory(toStory([
      ...openRest,
      { s: org, t: fillBday(s, O.start, b), e: 'smile' },
      { s: org, t: fillBday(s, O.cheer, b), e: 'smile' },
      { s: who, t: b.leaked ? R.knew : R.surprise, e: b.leaked ? 'smile' : 'surprise' },
    ]));
    const cs = BDAY.heroChoices.filter((c) => c.cond !== 'piece' || s.actors.hero.pieces > 0);
    const gift = await choose<Gift>(shortName(s, who), fillLine(fillBday(s, BDAY.heroQ, b)), cs.map((c, i) => ({ label: c.label, value: c.id, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: 'plain' });
    resolveParty(s, b, gift);
    const helped = b.role === 'food' || b.role === 'invite';
    await G.ui.playStory(toStory([
      { s: 'hero', t: BDAY.heroLine[gift] },
      { s: who, t: R.thanks, e: 'smile' },
      { s: org, t: fillBday(s, helped ? O.end : O.endGuest, b), e: 'smile' },
    ]));
    toast(`${shortName(s, who)}の誕生日を祝った。手帳に記録した`, 'good', 3000);
    G.save();
  } finally {
    release(s, cast);
    busy = false;
    G.heroBusy = false;
  }
}
