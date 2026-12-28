/**
 * 仲介の流れ（2026-12-28 本人）。決まりは core/mediate.ts、台詞は data/mediate.json、説明は docs/mediate.md。
 * 主人公が頼むと、仲介役が自分の足で相手の所へ行き、話して、結果を持って主人公の所へ戻る。
 * 主人公が誘いを断った後は、その人と仲の良い人が主人公を探して頼みに来る。条件を付けると、伝えに行って返事を持って戻る。
 */
import { Sound } from '../audio/audio';
import { approachedRecently, heroStill, noteAnyApproach, noteTalkClosed } from '../core/approachChat';
import { notify } from '../core/bonds';
import { callTime } from '../core/callon';
import { clockMinutes } from '../core/clock';
import {
  answerOpen, cantToday, checkOaths, closeErrand, condInfo, condMedal, dropErrand, feeOf, isBacker, jealousOf, medBlocked, medCant, MEDIATE, medTargets, noteCant, notePlea, openFor, planPlea,
  reachable, refusePlea, settleErrand, startErrand, takePlea, tidyMediate, tie,
} from '../core/mediate';
import { medLines, medOf, type Errand, type MedKey, type MedOpen } from '../core/mediatePact';
import { noteSceneEnd, noteTalkedWith, sceneBreath } from '../core/sceneHold';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import type { NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { heroSideTile } from '../npc/brain';
import type { Said } from '../npc/topicPlay';
import { choose, toast } from '../ui/dom';
import { pairing } from '../ui/pairtalk';
import { doorApproach, ROOMS } from '../world/maps';
import { engaged, freezeCast, inCubicle, onStage } from '../world/presence';
import { homeOf, isPrivateRoom } from '../world/rooms';
import { dirTo, distance, moveActor, speedOf } from '../world/sim';
import { isWashRoom } from '../world/toilet';
import { face, goTo, hold, letGo } from './callon';
import { G, type StoryLine } from './game';

let busy = false;
let lastSim = -1;
let nextTry = 0;
let nearAt = 0;
let bubbled = -1e12;
let tidied = '';
/** これより長く時計が飛んだら「時間を進める」とみなす（館の時計のミリ秒） */
const SKIP = 15_000;
/** 仲介の場面の最中か */
export const medHolding = (): boolean => busy;
/** 仲介役が主人公の所へ来る途中か（ほかの誘いを重ねない） */
export const medComing = (): boolean => { const e = G.state && medOf(G.state).cur; return busy || (!!e && e.step === 'back'); };

const story = (s: GameState, npc: NpcId, key: MedKey, x?: NpcId, n?: number): StoryLine[] => medLines(s, npc, key, x).slice(0, n).map(([text, expr]) => ({ speaker: npc, text, expr }));
const narr = (text: string): StoryLine => ({ speaker: 'narrator', text });
const names = (s: GameState, e: { med: NpcId; who: NpcId }) => ({ name: shortName(s, e.med), med: shortName(s, e.med), x: shortName(s, e.who) });

// ---------------- 毎コマ ----------------

/** otherHold＝ほかの大きな出来事の最中。その間は歩みを止めて待つ */
export function medTick(otherHold: boolean): void {
  const s = G.state;
  if (!s || busy) return;
  const gone = lastSim < 0 || s.simTime < lastSim ? 0 : s.simTime - lastSim, dt = Math.min(100, gone);
  lastSim = s.simTime;
  const m = medOf(s), key = `${s.seed}:${s.day}:${s.phase}`;
  if (tidied !== key) { tidied = key; nextTry = 0; tidyMediate(s); checkOaths(s); }
  let e = m.cur;
  if (!e) {
    if (!m.heroNo.length || s.simTime < nextTry || G.heroBusy || otherHold || pairing() || sceneBreath(s) || approachedRecently(s)) return;
    nextTry = s.simTime + 3000;
    e = planPlea(s) ?? undefined;
    if (!e) return;
    nearAt = 0;
  }
  if (e.day !== s.day || e.phase !== s.phase || String(s.actors.hero.house) !== e.wing || !s.actors[e.med]?.alive || s.actors[e.med].house !== s.actors.hero.house) { stop(s, e); return; }
  // 「時間を進める」で飛ばした間に、話は済んでいる
  if (gone > SKIP && e.step !== 'back' && s.actors[e.who]?.alive) { if (e.step === 'talk') letGo(s, e.who, 500); settleErrand(s, e); home(s, e); return; }
  if (gone > SKIP) e.until = Math.max(e.until, s.simTime + MEDIATE.back / 2);
  if (otherHold || inCubicle(s, e.med)) { e.until += dt; return; }
  if (e.step === 'back') { back(s, e, dt); return; }
  hold(s, e.med);
  if (e.step === 'go') go(s, e, dt);
  else talk(s, e);
}

/** 時間・棟が替わった。話が済んでいた分は、手帳の知らせで届ける */
function stop(s: GameState, e: Errand): void {
  if (s.actors[e.med]?.alive) letGo(s, e.med, 500);
  if (e.step === 'talk') letGo(s, e.who, 500);
  if (e.side === 'hero' && e.result && e.result !== 'miss') {
    const pay = closeErrand(s, e), v = names(s, e), ok = e.result !== 'no';
    const key: MedKey = e.result === 'ally' ? 'okA' : e.result === 'pledge' ? 'okP' : 'ng';
    notify(s, { kind: 'report', title: t(ok ? 'med.noticeOk' : 'med.noticeNo'), text: [...medLines(s, e.med, key, e.who).map((l) => l[0]), ...(pay ? [t('med.paid', { ...v, n: pay })] : []), ...(ok ? [known(s, e)] : [])].join('\n'), from: e.med, people: [e.med, e.who] });
    toast(t(ok ? 'med.noticeOk' : 'med.noticeNo'), 'info', 2600);
    return;
  }
  dropErrand(s);
  if (e.side === 'hero') toast(t('med.lost', names(s, e)), 'info', 3200);
  else if (e.cond) toast(t('med.condLost', names(s, e)), 'info', 3200);
}
const known = (s: GameState, e: Errand): string => t(e.result === 'ally' ? 'med.knowAlly' : 'med.knowPledge', { ...names(s, e), day: s.day + MEDIATE.openDays });

/** 相手の所へ。相手が個室・水回りにいる間や、ほかの人と話している間は待つ */
function go(s: GameState, e: Errand, dt: number): void {
  const a = s.actors[e.med], w = s.actors[e.who];
  if (s.simTime > e.until || !w?.alive) { e.result = 'miss'; return home(s, e); }
  const beside = (): boolean => a.pos.room === w.pos.room;
  // 相手が自分の部屋にいる時は、廊下から扉をノックして、扉ごしに話す（部屋へは入らない）
  const door = reachable(s, e.who) && isPrivateRoom(w.pos.room) && w.pos.room === homeOf(s, e.who) ? doorOf(w.pos.room) : null;
  const open = reachable(s, e.who) && !isPrivateRoom(w.pos.room) && !isWashRoom(w.pos.room);
  // お風呂やトイレから出てくるのを待つ間は、諦めるまでの時間に数えない
  if (!open && !door) { e.until += dt; if (a.step) moveActor(s, a, dt, speedOf(e.med), true); return; }
  // 声の届く所まで来たら、相手は立ち止まって待つ
  if (open && beside() && distance(a, w) <= 5 && !w.step && !engaged(e.who, s)) w.busyUntil = Math.max(w.busyUntil ?? 0, s.simTime + 700);
  // 相手の左右の隣へ（座っている人の席の上に重ならない）。空いていなければ 2 マス手前
  const next = beside() && Math.abs(a.pos.x - w.pos.x) === 1 && a.pos.y === w.pos.y, side = open && beside() && !next ? heroSideTile(s, a, w) : null;
  const there = next && !a.step ? true : goTo(s, e.med, door ? 'living_hallway' : w.pos.room, door ?? side ?? w.pos, door ? 1 : side ? 0 : 2, dt);
  if (there === null) { e.result = 'miss'; return home(s, e); }
  if (!there || (!door && !beside()) || w.step || engaged(e.who, s) || (!door && a.pos.x === w.pos.x && a.pos.y === w.pos.y)) return;
  w.path = [];
  w.route = [];
  hold(s, e.who);
  if (!door) a.pos.dir = dirTo(a.pos.x, a.pos.y, w.pos.x, w.pos.y);
  if (!door && !w.seat) w.pos.dir = dirTo(w.pos.x, w.pos.y, a.pos.x, a.pos.y);
  e.step = 'talk';
  e.until = s.simTime + MEDIATE.talk;
  a.bubble = { text: medLines(s, e.med, 'b1', e.who)[0][0], until: s.simTime + 3200 };
}

function talk(s: GameState, e: Errand): void {
  const w = s.actors[e.who];
  if (!w?.alive || (w.pos.room !== s.actors[e.med].pos.room && w.pos.room !== homeOf(s, e.who))) { e.result = 'miss'; return home(s, e); }
  hold(s, e.who);
  if (e.until - s.simTime < MEDIATE.talk - 3300 && !w.bubble) w.bubble = { text: medLines(s, e.who, 'b2')[0][0], until: e.until };
  if (s.simTime < e.until) return;
  settleErrand(s, e);
  letGo(s, e.who);
  home(s, e);
}

function home(s: GameState, e: Errand): void {
  e.step = 'back';
  e.until = s.simTime + MEDIATE.back;
  nearAt = 0;
}

/** 個室の扉の前（廊下側） */
function doorOf(room: string): { x: number; y: number } | null {
  const d = ROOMS.living_hallway.doors.find((x) => x.to === room);
  return d ? doorApproach(ROOMS.living_hallway, d)[0] : null;
}

/** 主人公の所へ来る（結果を伝える・頼みに来る）。個室にいれば廊下から扉をノックする */
function back(s: GameState, e: Errand, dt: number): void {
  const hero = s.actors.hero, npc = e.med, a = s.actors[npc], fresh = e.side === 'npc' && !e.cond;
  // 探すのをやめた：頼みに来た人はそのまま帰る。結果を持っている人は、話しかければ伝える（時間が替わる時は知らせで届く）
  if (s.simTime > e.until) { if (a.sceneUntil) letGo(s, npc, 500); if (fresh) dropErrand(s); return; }
  hold(s, npc);
  const idle = () => { if (a.step) moveActor(s, a, dt, speedOf(npc), true); };
  if (isWashRoom(hero.pos.room) || (fresh && !callTime(s))) return idle();
  noteAnyApproach(s);
  const inside = isPrivateRoom(hero.pos.room), door = inside && hero.pos.room === homeOf(s, 'hero') ? doorOf(hero.pos.room) : null;
  if (inside && !door) return idle();
  const beside = !door && a.pos.room === hero.pos.room && (a.pos.y !== hero.pos.y || Math.abs(a.pos.x - hero.pos.x) !== 1) ? heroSideTile(s, a, hero) : null;
  const there = goTo(s, npc, door ? 'living_hallway' : hero.pos.room, door ?? beside ?? hero.pos, door ? 1 : beside ? 0 : 2, dt);
  if (!there) { nearAt = 0; if (there === null) idle(); }
  const free = !G.heroBusy && !sceneBreath(s) && !pairing() && heroStill(s);
  if (door) { if (there && free) void meet(s, e, true); return; }
  if (a.pos.room === hero.pos.room && distance(a, hero) <= 7 && s.simTime - bubbled > 6000) { bubbled = s.simTime; a.bubble = { text: '！', until: s.simTime + 2200 }; }
  if (!there) return;
  face(s, npc);
  nearAt ||= s.simTime;
  if (s.simTime - nearAt >= 300 && free && onStage(s, npc)) void meet(s, e, false);
}

// ---------------- 場面 ----------------

async function scene(s: GameState, npc: NpcId, run: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  G.heroBusy = true;
  freezeCast([npc], true);
  face(s, npc);
  try { await run(); } finally {
    freezeCast([npc], false);
    busy = false;
    G.heroBusy = false;
    if (G.state === s) {
      s.flags[`heroTalk:${s.day}:${npc}`] = clockMinutes(s);
      s.flags[`heroMet_${npc}`] = true;
      noteTalkedWith(npc, s.simTime);
      noteTalkClosed(s);
      noteSceneEnd(s);
      G.save();
    }
  }
}

/** 仲介役が主人公の前に来た */
const meet = (s: GameState, e: Errand, door: boolean): Promise<void> => scene(s, e.med, async () => {
  const v = names(s, e), lead = door ? [narr(t('med.knock')), narr(t('med.door', v))] : [];
  if (door) Sound.knock(); else Sound.se('notice');
  if (e.side === 'npc') await plead(s, e, lead); else await report(s, e, lead);
  if (G.state === s && medOf(s).cur !== e) letGo(s, e.med);
});

async function report(s: GameState, e: Errand, lead: StoryLine[]): Promise<void> {
  const key: MedKey = e.result === 'ally' ? 'okA' : e.result === 'pledge' ? 'okP' : e.result === 'no' ? 'ng' : 'miss';
  const lines = [...lead, ...story(s, e.med, key, e.who)], ok = e.result === 'ally' || e.result === 'pledge';
  const pay = closeErrand(s, e);
  if (pay) lines.push(narr(t('med.paid', { ...names(s, e), n: pay })));
  if (ok) lines.push(narr(known(s, e)));
  await G.ui.playStory(lines);
  if (pay) Sound.se('coins');
}

async function plead(s: GameState, e: Errand, lead: StoryLine[]): Promise<void> {
  const v = names(s, e), me = e.med;
  type Ans = 'yes' | 'medal' | 'info' | 'no';
  if (!e.cond) {
    notePlea(s);
    const said = story(s, me, 'plead', e.who);
    await G.ui.playStory([...lead, ...said]);
    if (G.state !== s) return;
    const a = await choose<Ans>(t('med.pleaTitle', v), t('med.pleaText', v), [
      { label: t('med.pleaYes'), value: 'yes', kind: 'primary' },
      ...(condMedal(s, e.who) ? [{ label: t('med.pleaMedal', { n: MEDIATE.cond }), value: 'medal' as const, hint: t('med.pleaCondHint', v) }] : []),
      ...(condInfo(s, e.who) ? [{ label: t('med.pleaInfo'), value: 'info' as const, hint: t('med.pleaCondHint', v) }] : []),
      { label: t('med.pleaNo'), value: 'no', hint: t('med.pleaNoHint', v) },
    ]);
    if (G.state !== s) return;
    if (a === 'medal' || a === 'info') {
      e.cond = a;
      await G.ui.playStory(story(s, me, 'go', e.who, 1));
      if (G.state !== s) return;
      e.step = 'go';
      e.until = s.simTime + MEDIATE.seek;
      toast(t('med.left', v), 'info', 3000);
      return;
    }
    await finish(s, e, a === 'yes', false);
    return;
  }
  if (e.result === 'pledge') {
    // 情報の時は手渡す物が無いので、最初の一文だけ
    await G.ui.playStory([...lead, ...story(s, me, 'cOk', e.who, e.cond === 'info' ? 1 : undefined)]);
    if (G.state === s) await finish(s, e, true, true);
    return;
  }
  await G.ui.playStory([...lead, ...story(s, me, e.result === 'miss' ? 'miss' : 'cNo', e.who, e.result === 'miss' ? 1 : undefined)]);
  if (G.state !== s) return;
  const go = await choose<boolean>(t('med.noCondTitle'), t('med.noCondText', v), [{ label: t('med.noCondYes'), value: true, kind: 'primary' }, { label: t('med.pleaNo'), value: false, hint: t('med.pleaNoHint', v) }]);
  if (G.state === s) await finish(s, e, go, false);
}

async function finish(s: GameState, e: Errand, yes: boolean, paid: boolean): Promise<void> {
  const v = names(s, e);
  if (!yes) { refusePlea(s, e); await G.ui.playStory(story(s, e.med, 'no', e.who)); return; }
  const info = takePlea(s, e, paid), tail: StoryLine[] = [];
  if (paid && e.cond === 'medal') { Sound.se('coins'); tail.push(narr(t('med.gotMedal', { ...v, n: MEDIATE.cond }))); }
  if (info) tail.push(narr(t('med.gotInfo', v)), narr(`「${info.text}」`));
  // 条件が通った時は「早く教えてあげなきゃ」ではなく、もう話がついている
  await G.ui.playStory(paid ? tail : story(s, e.med, 'got', e.who));
  toast(t('med.joinedPledge', v), 'good', 3000);
}

/** 話がついた相手に、主人公が会いに来た */
const openScene = (s: GameState, o: MedOpen): Promise<void> => scene(s, o.who, async () => {
  const v = names(s, o);
  await G.ui.playStory(story(s, o.who, o.boast ? 'boastQ' : 'open', o.med));
  if (G.state !== s) return;
  const what = t(o.kind === 'ally' ? 'med.openAlly' : 'med.openPledge', v);
  const a = await choose<'join' | 'oath' | 'honest' | 'leave'>(shortName(s, o.who), o.boast ? `${t('med.openBoast', v)}\n${what}` : what, [
    ...(o.boast ? [{ label: t('med.oath'), value: 'oath' as const, kind: 'primary' as const, hint: t('med.oathHint', v) }, { label: t('med.honest'), value: 'honest' as const, hint: t('med.honestHint') }] : [{ label: t('med.join'), value: 'join' as const, kind: 'primary' as const }]),
    { label: t('med.leave'), value: 'leave', hint: t('med.leaveHint', v) },
  ], { cls: 'mediate' });
  if (G.state !== s) return;
  const ok = answerOpen(s, o, a);
  await G.ui.playStory([...(a === 'honest' ? story(s, o.who, 'fix', o.med) : []), ...story(s, o.who, ok ? 'yes' : a === 'leave' ? 'nah' : 'pass', o.med)]);
  if (!ok) return;
  Sound.se('confirm');
  toast(t(o.kind === 'ally' ? 'ally.formed' : 'med.joinedPledge', v), 'good', 3000);
});

/** 話しかけられる所にいるか（歩いている途中なら、その 1 歩を終えてから話す。ふつうの会話と同じ） */
const here = (s: GameState, npc: NpcId): boolean => s.actors[npc].pos.room === s.actors.hero.pos.room && !inCubicle(s, npc);
/** 仲介に関わっている人に、主人公の方から話しかけた。扱ったら true（ふつうの会話を開かない） */
export function medInteract(npc: NpcId): boolean {
  const s = G.state;
  if (!s || busy) return false;
  const e = medOf(s).cur;
  if (e && e.day === s.day && e.phase === s.phase && (npc === e.med || (npc === e.who && e.step === 'talk'))) {
    if (e.step === 'back') { if (!here(s, npc)) return false; void meet(s, e, false); } else toast(t(e.step === 'talk' ? 'med.talking' : 'med.onWay', names(s, e)), 'info', 2600);
    return true;
  }
  const o = openFor(s, npc);
  if (!o || !here(s, npc)) return false;
  void openScene(s, o);
  return true;
}

// ---------------- 会話の中から頼む ----------------

/** 会話の画面（ui/talk.ts）の側の用事 */
export interface MedTalk { play: (said: Said[]) => Promise<void>; next: () => Promise<void>; closed: () => boolean; close: () => void }
/** この人に仲介を頼めるか。出さない時は null、出すが今は押せない時は why */
export function medCommand(npc: NpcId): { why?: string } | null {
  const s = G.state;
  if (!s || !medTargets(s, npc).length) return null;
  const b = medBlocked(s);
  return b ? { why: t(b === 'used' ? 'med.used' : 'med.busy') } : {};
}
export async function askMediate(npc: NpcId, ui: MedTalk): Promise<void> {
  const s = G.state!, name = shortName(s, npc);
  if (medBlocked(s)) return;
  const say = (...keys: MedKey[]): Promise<void> => ui.play(keys.flatMap((k) => medLines(s, npc, k, who!)).map(([text, expr]) => ({ text, expr })));
  const who = await choose<NpcId | null>(t('med.pickTitle'), t('med.pickText', { name }), [
    ...medTargets(s, npc).map((x) => ({ label: shortName(s, x), value: x as NpcId | null, disabled: cantToday(s, npc, x), hint: cantToday(s, npc, x) ? t('med.cantToday') : undefined })),
    { label: t('common.cancel'), value: null },
  ], { cancel: null, pauses: false });
  if (!who || ui.closed()) return;
  if (medCant(s, npc, who)) { noteCant(s, npc, who); return say('cant'); }
  const jeal = jealousOf(s, npc, who), fee = feeOf(s, npc), v = { name, x: shortName(s, who) };
  await say(...(jeal ? ['jeal' as const] : []), tie(s, npc, who) >= MEDIATE.sure ? 'sure' : 'unsure', ...(fee ? ['fee' as const] : []));
  if (ui.closed()) return;
  await ui.next();
  if (ui.closed()) return;
  const have = s.actors.hero.pieces;
  const ok = await choose<boolean>(t('med.askTitle', v), [t('med.askText', v), ...(fee ? [t('med.askFee', { ...v, n: fee, have })] : []), ...(jeal ? [t('med.askJeal', v)] : [])].join('\n'), [
    { label: t('med.ask'), value: true, kind: 'primary', disabled: have < fee, hint: have < fee ? t('med.noFee') : undefined }, { label: t('med.leave'), value: false },
  ], { cancel: false, pauses: false });
  if (!ok || ui.closed() || !isBacker(s, npc)) return;
  Sound.se('confirm');
  startErrand(s, npc, who);
  await say(jeal ? 'jealGo' : 'go');
  await ui.next();
  ui.close();
  toast(t('med.left', v), 'info', 3000);
  G.save();
}

// ---------------- 開発メニュー・点検用 ----------------

/** 主人公が断った人のために、すぐ頼みに来る状態にする */
export function devPlea(s: GameState, med: NpcId, who: NpcId): void {
  const m = medOf(s);
  m.came = 0;
  nextTry = 0;
  nearAt = 0;
  m.cur = { side: 'npc', med, who, kind: 'pledge', day: s.day, phase: s.phase, wing: String(s.actors.hero.house), step: 'back', until: s.simTime + MEDIATE.back };
}
