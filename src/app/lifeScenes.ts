/**
 * 生活パートの第2弾の流れ：困りごとと、NPC どうしの出来事。決まりは core/lifeScenes.ts、台詞は data/life_scenes.json。
 * - 毎フレーム lifeSceneTick（app/game.ts の tick）：その日の困っている人と話し込む 2 人を決め、決めた部屋に留める。
 *   頭の上に「…」。主人公の見ていない所で部屋へ移す（目の前で瞬間移動はしない）。
 * - 困っている人に話しかける（個室ならノックする）と困りごとの場面（troubleScene）。
 * - 話し込んでいる 2 人に近づくと、その場面が始まる（pairScene）。
 * 場面の間は画面の層が時計を止める。
 */
import { zukanSee } from './zukan';
import { tvHolding } from './tvshow';
import { dramaHolding, dramaInteract, dramaTick, hushInteract, walkTo } from './drama';
import { noteSceneAfter } from '../core/sceneAfter';
import { dueCinChat } from '../core/cin_social';
import { G } from './game';
import { fillLine, toStory } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, toast } from '../ui/dom';
import { type NpcId } from '../data/characters';
import { shortName } from '../core/state';
import { distance, placeIn } from '../world/sim';
import { seatActor, seatTaker, standUp } from '../world/seats';
import { seatsOf } from '../world/furniture';
import { awaitsHero, engaged, freezeCast, inCubicle, onStage, summonable } from '../world/presence';
import { ROOMS } from '../world/maps';
import { homeOf, placeTitle } from '../world/rooms';
import {
  applyPairExtras, askCandidates, castLines, dueEcho, ECHO_NEAR, finishPair, followable, laterFor, followTrouble, heroWing, pairTime, SCENES, sceneById, sceneIn, sceneTime, scenesOf, solveTrouble, todaysPair, todaysTrouble, troubleHelpers, troubleOf, troubledNpc, visibleOptions,
  troubleHint,
} from '../core/lifeScenes';
import { itemName } from '../core/life';
import { noteGossip } from '../core/gossip';
import { afterOf, afterPairLines, aLine, finishAfterPair, mournOf, mournRoom } from '../core/aftermath';
import { claimed, justTalked, mayHold, newHoldSpell, noteSceneEnd, sceneBreath } from '../core/sceneHold';
import { loverCallDue } from '../core/lover';
import { clockMinutes } from '../core/clock';
import { asleep } from '../core/morning';
import { callFetching } from '../core/callon';
import type { GameState } from '../core/types';
import { pairing } from '../ui/pairtalk';
import { watchQuiet } from '../npc/smalltalk';

const HOLD = 3000;
/** 話し込む人たちを留めている長さ（core/sceneHold.ts） */
const pairSpell = newHoldSpell();
/** 話し込む 2 人に、これだけ近づくと場面が始まる（マス） */
const NEAR = 5;
/** 話し込む人どうしは、このマス数より離れていたら歩いて集まる（離れた席どうしで「話し込んでいる」形にしない） */
const APART = 3;
/** 集まるのを待つ長さ（道がふさがっていて寄れない時は、その場で始める） */
const GATHER_MAX = 12_000;
/** 目の前にいて、ほかに何も起きていないのに始まらない時、これだけ経ったら始める（固まったままにしない） */
const STALL = 5_000;
let busy = false;
let lastSim = -1;
/** 今日の話し込みを留め始めた時刻と、主人公が目の前で待っている長さ */
let talk = { key: '', since: 0, near: 0 };
/** いま留めている話し込みの人 */
let talking: NpcId[] = [];

/** その人を部屋に留める（「！」の吹き出しつき。2人目からは「…」）。まだ部屋にいなければ、主人公から見えない時だけ移す */
function holdIn(s: GameState, npc: NpcId, room: string, dry = false, mark: string | null = '！', by?: { x: number; y: number }): boolean {
  const a = s.actors[npc];
  const hero = s.actors.hero;
  if (!a?.alive) return false;
  if (a.pos.room !== room) {
    if (hero.pos.room === a.pos.room || hero.pos.room === room || a.goal?.target === 'hero') return false;
    // 個室にこもっている人・ほかの出来事に出ている人・さっきまで主人公が見ていた人は移さない（2026-12-18 本人「ありえない状態で」：
    // トイレの出来事に出ている最中の人を、話し込む部屋へ連れて行ってしまっていた）
    if (!summonable(s, npc, room)) return false;
    if (dry) return true;
    placeIn(s, npc, room, by);
  // 「2人で話す」に応じて主人公の後ろを歩き出した人・話しに来る途中の人は留めない（応じてくれた直後に「やめになった」と出て、
  // 話し込む場面が始まっていた。2026-12-25）
  } else if (asleep(s, npc) || inCubicle(s, npc) || engaged(npc) || awaitsHero(a) || a.goal?.target === 'hero') return false;
  if (dry) return true;
  a.busyUntil = s.simTime + HOLD;
  // この部屋の出来事に出ている間は、ほかの出来事（トイレの「出られない」など）に呼ばない（2026-12-19 本人の指摘：
  // 「ワットとココが話し込んでいる」の知らせの直後に、女性トイレの中からココの声。話し込む場面に留めていたココを、トイレへ呼んでいた）
  a.sceneUntil = s.simTime + HOLD;
  a.goal = undefined;
  a.path = [];
  a.route = [];
  // 話しかける・近づくと場面が始まる人は「！」（ただの立ち話の「…」と見分けがつかなかった。2026-12-25）
  a.bubble = mark ? { text: mark, until: s.simTime + HOLD } : a.bubble?.text === '！' || a.bubble?.text === '…' ? undefined : a.bubble;
  return true;
}

const apart = (s: GameState, a: NpcId, b: NpcId): number => Math.abs(s.actors[a].pos.x - s.actors[b].pos.x) + Math.abs(s.actors[a].pos.y - s.actors[b].pos.y);

/**
 * 話し込む人たちを留めて、離れていれば先頭の人の所へ歩いて集まらせる。そろって立ち止まっていれば true。
 * 前は、同じ部屋の端と端にいるまま留めていて、2 人とも動かず、話しているようにも見えなかった（2026-12-30 本人の実機、ロザリーとアレン）
 */
function gatherPair(s: GameState, ids: readonly NpcId[], room: string, dt: number, sat: boolean): boolean {
  const lead = ids[0];
  const late = s.simTime - talk.since > GATHER_MAX;
  const far = sat || late ? [] : ids.slice(1).filter((n) => s.actors[n].pos.room === room && (s.actors[n].step || apart(s, lead, n) > APART));
  for (const [i, n] of ids.entries()) {
    if (far.includes(n)) {
      s.actors[n].sceneUntil = s.simTime + HOLD;
      if (walkTo(s, n, s.actors[lead].pos, 2, dt)) far.splice(far.indexOf(n), 1);
      continue;
    }
    const by = i ? { x: s.actors[lead].pos.x + (i % 2 ? 1 : -1), y: s.actors[lead].pos.y } : undefined;
    holdIn(s, n, room, false, far.length ? null : i ? '…' : '！', by);
  }
  return !far.length;
}

/** 座って話す出来事：主人公が見ていない間に、決めた席へ座らせる。全員の席が空いている時だけ（一人だけ立っている形にしない） */
function seatCast(s: GameState, st: { id: string; room: string }, ids: NpcId[]): void {
  const seats = sceneById(st.id)?.sit?.[st.room];
  if (!seats || seats.length !== ids.length || s.actors.hero.pos.room === st.room) return;
  if (ids.every((n, i) => s.actors[n].seat?.id === seats[i])) return;
  if (!seats.every((q) => seatsOf(st.room).some((x) => x.id === q))) return;
  if (seats.some((q) => { const by = seatTaker(s, st.room, q); return !!by && !ids.includes(by as NpcId); })) return;
  ids.forEach((n) => standUp(s, n));
  ids.forEach((n, i) => seatActor(s, n, st.room, { id: seats[i] }));
}

/** 親しい人を亡くした翌日、いつもと違う部屋で静かに過ごす（吹き出しなし。話しかければ応じる） */
function holdMourner(s: GameState): void {
  if (s.phase === 'night') return;
  const m = mournOf(s);
  if (!m) return;
  const a = s.actors[m.npc];
  const room = mournRoom(m.npc);
  if (!a?.alive || a.goal?.target === 'hero') return;
  if (a.pos.room !== room) {
    const hero = s.actors.hero;
    if (hero.pos.room === a.pos.room || hero.pos.room === room || !summonable(s, m.npc, room)) return;
    placeIn(s, m.npc, room);
  }
  a.busyUntil = Math.max(a.busyUntil ?? 0, s.simTime + HOLD);
  a.goal = undefined;
  a.path = [];
  a.route = [];
}

const inLiving = (s: GameState) => ROOMS[s.actors.hero.pos.room]?.area === 'living';
/** 主人公が自分の棟の中にいるか（奈落棟の人は奈落棟の部屋、生活棟の人は生活棟の部屋） */
const inOwnWing = (s: GameState) => (heroWing(s) === 'prison' ? ROOMS[s.actors.hero.pos.room]?.area === 'prison' : inLiving(s));
/** 出来事に出る人（3 人以上の出来事は全員） */
const membersOf = (st: { a: NpcId; b: NpcId; members?: NpcId[] }): NpcId[] => st.members ?? [st.a, st.b];
/** 名前を「A と B」「A・B・C」の形に */
const namesOf = (s: GameState, ids: NpcId[]) => (ids.length === 2 ? t('life.pairTitle', { a: shortName(s, ids[0]), b: shortName(s, ids[1]) }) : ids.map((n) => shortName(s, n)).join(t('eng.listSep')));

export function lifeSceneTick(): void {
  const s = G.state;
  if (!s || busy) return;
  const dt = lastSim < 0 || s.simTime < lastSim ? 0 : Math.min(100, s.simTime - lastSim);
  lastSim = s.simTime;
  const was = talking;
  talking = [];
  pairTick(s, dt);
  // 留めるのをやめた人は、「！」を消してふだんの行動へ戻す
  for (const n of was) if (!talking.includes(n) && !busy && s.actors[n]?.alive && !s.actors[n].goal && !engaged(n)) release(s, n);
}

function pairTick(s: GameState, dt: number): void {
  // 揉め事と良い出来事（専用の枠）・ワットの付きまとい・普段の一言（app/drama.ts）
  dramaTick();
  if (dramaHolding()) return;
  if (sceneTime(s)) {
    holdMourner(s);
    const tr = todaysTrouble(s, (n) => homeOf(s, n));
    if (tr && !tr.done && troubledNpc(s) === tr.npc && !claimed([tr.npc], s.simTime)) {
      const held = holdIn(s, tr.npc, tr.room);
      if (held && !tr.told && !justTalked(tr.npc, s.simTime) && inLiving(s) && s.actors.hero.pos.room !== tr.room) {
        tr.told = true;
        toast(fillLine(troubleOf(tr.npc)!.rumor), 'info', 4200);
      }
    }
  }
  if (!pairTime(s)) return;
  echoTick(s);
  const st = todaysPair(s);
  if (st && !st.done) {
    const ids = membersOf(st);
    // 全員を留める（一人でも留められなければ、その時は始めない。先に全員を確かめ、一人だけ部屋へ移すことはしない）
    // 恋人が誘いに来る時間は、恋人をここで待たせない
    const may = mayHold(pairSpell, `${s.seed}:${s.day}:${st.id}`, s.simTime, s.actors.hero.pos.room === st.room || callFetching(s, st.room)) && !claimed(ids, s.simTime) && !ids.includes(loverCallDue(s, clockMinutes(s)) as NpcId);
    const hero = s.actors.hero;
    // 陰口は、言われている本人がその部屋にいる間は始めない（「！」を出したまま待たせることもしない）
    const about = sceneById(st.id)?.gossip?.about;
    const held = may && !(about && s.actors[about]?.alive && s.actors[about].pos.room === st.room) && ids.every((n) => holdIn(s, n, st.room, true));
    if (!held) { talk = { key: '', since: 0, near: 0 }; return; }
    const key = `${s.seed}:${s.day}:${st.id}`;
    if (talk.key !== key || s.simTime < talk.since) talk = { key, since: s.simTime, near: 0 };
    talking = ids;
    const seats = sceneById(st.id)?.sit?.[st.room];
    const sat = !!seats && ids.every((n, i) => s.actors[n].seat?.id === seats[i]);
    const ready = gatherPair(s, ids, st.room, dt, sat);
    seatCast(s, st, ids);
    if (!st.told && inOwnWing(s) && hero.pos.room !== st.room) {
      st.told = true;
      toast(ids.length === 2
        ? t('life.pairRumor', { a: shortName(s, st.a), b: shortName(s, st.b), room: placeTitle(s, st.room) })
        : t('life.groupRumor', { names: namesOf(s, ids), room: placeTitle(s, st.room) }), 'info', 4200);
    }
    const idle = hero.pos.room === st.room && !G.heroBusy && !sceneBreath(s) && !pairing() && !tvHolding();
    if (!idle || !ready || !ids.some((n) => distance(hero, s.actors[n]) <= NEAR)) { talk.near = 0; return; }
    talk.near += dt;
    // 話し込む全員が、その部屋で立ち止まっている時だけ（歩きかけ・扉を通った直後は待つ）。
    // 目の前で待っているのに始まらない時は、待ち続けずに始める
    if (ids.every((n) => onStage(s, n, st.room)) || talk.near > STALL) void pairScene();
  }
}

/** インサイトの仲間どうしのやり取りで、返事が出るまで */
const CHAT_REPLY = 3400;
/** 元チームの2人のやり取りが終わる時刻（simTime）。試合の後は同じ部屋に何組もいるので、1組が終わるまで次の組は話し始めない */
let cinChatEnd = 0;
/** 翌日のひとこと：きのうの出来事の続きを、近くに来た主人公に一言だけ言う（頭の上の吹き出し。場面は始めない） */
function echoTick(s: GameState): void {
  if (G.heroBusy) return;
  const hero = s.actors.hero;
  if (s.phase === 'watch' && hero.pos.room === 'dining' && !watchQuiet(s)) return; // 観戦中のリビングは、一度に 1 人だけ話す
  const e = dueEcho(s, (n) => {
    const a = s.actors[n];
    return distance(hero, a) <= ECHO_NEAR && !(a.bubble && a.bubble.until > s.simTime);
  });
  if (e) { s.actors[e.npc].bubble = { text: fillLine(e.t), until: s.simTime + 5200 }; return; }
  // インサイトで同じチーム（や密約の相手）だった 2 人の短いやり取り（core/cin_social.ts）
  const free = (n: NpcId) => { const a = s.actors[n]; return distance(hero, a) <= ECHO_NEAR + 2 && !(a.bubble && a.bubble.until > s.simTime); };
  // はじめからやり直すと simTime は戻るので、先すぎる時刻は無かったことにする
  if (cinChatEnd > s.simTime && cinChatEnd < s.simTime + 9000) return;
  const c = dueCinChat(s, free);
  if (c) {
    // 返事が出る時に、言った側の一言は消える（2 人の台詞が同時に出ない。2026-12-26）
    cinChatEnd = s.simTime + CHAT_REPLY + 4600;
    s.actors[c.a].bubble = { text: c.lineA, until: s.simTime + CHAT_REPLY };
    s.actors[c.b].bubble = { text: c.lineB, from: s.simTime + CHAT_REPLY, until: cinChatEnd };
  }
}

function release(s: GameState, ...ids: NpcId[]): void {
  for (const id of ids) {
    const a = s.actors[id];
    if (!a) continue;
    a.busyUntil = s.simTime + 1500;
    a.sceneUntil = undefined;
    a.bubble = undefined;
  }
}

/** 時間を使った（一緒に取り組む・人に聞く）。時計を進めて、知らせる */
function spendTime(s: GameState, min: number): void {
  s.phaseLeft = Math.max(5000, s.phaseLeft - min * 1000);
  toast(t('life.troubleTime', { min }), 'info', 2400);
}

/** 困っている人に話しかけた（または個室の扉を叩いた）。助け方を選ぶ：一緒に取り組む／見かけた人に聞く／今は断る */
export async function troubleScene(npc: NpcId): Promise<void> {
  const s = G.state!;
  const tr = troubleOf(npc);
  if (!tr || busy) return;
  busy = true;
  G.heroBusy = true;
  try {
    Sound.se('notice');
    await G.ui.playStory(toStory(tr.pre));
    zukanSee(`trouble:${npc}`);
    const asks = askCandidates(s, npc).filter((n) => !inCubicle(s, n));
    const helper = asks[0];
    const opts = [
      { label: fillLine(tr.together.label), value: 'together' as const, kind: 'secondary' as const },
      ...(helper ? [{ label: t('life.troubleAsk', { name: shortName(s, helper), min: SCENES.askMin }), value: 'asked' as const, kind: 'secondary' as const }] : []),
      { label: t('life.troubleDecline'), value: 'declined' as const, kind: 'secondary' as const },
    ];
    const how = await choose(t('life.troubleTitle', { name: shortName(s, npc) }), t('life.troubleQ'), opts, {});
    if (how === 'together') {
      spendTime(s, tr.together.min);
      await G.ui.playStory([...toStory(tr.together.talk), ...toStory(tr.found), ...toStory(tr.ok)]);
      // 同じ部屋にいた人が手を貸してくれたら、その人にも少し伝わる
      const helpers = troubleHelpers(s, npc, s.actors.hero.pos.room);
      solveTrouble(s, npc, 'together', helpers);
      if (helpers.length) toast(t('life.troubleHelped', { names: helpers.map((h) => shortName(s, h)).join(t('eng.listSep')) }), 'good', 2800);
    } else if (how === 'asked' && helper) {
      spendTime(s, SCENES.askMin);
      await G.ui.playStory([
        // その場にいない人は探しに行って頼む（「近くにいた」と言わない。2026-12-18）
        { speaker: 'narrator', text: t(onStage(s, helper) ? 'life.troubleAskNarr' : 'life.troubleAskNarrFind', { name: shortName(s, helper) }) },
        { speaker: helper, text: fillLine(aLine('tr.askHelper', helper, { owner: shortName(s, npc) })), expr: 'think' },
        { speaker: helper, text: fillLine(troubleHint(tr, helper, npc)), expr: 'normal' },
        ...toStory(tr.found), ...toStory(tr.ok),
        { speaker: npc, text: fillLine(aLine('tr.askThanks', npc, { helper: shortName(s, helper) })), expr: 'smile' },
      ]);
      solveTrouble(s, npc, 'asked', [helper]);
    } else {
      await G.ui.playStory([{ speaker: 'narrator', text: t('life.troubleDeclineNarr') }, ...toStory(tr.decline)]);
      solveTrouble(s, npc, 'declined', []);
      toast(t('life.troubleLater', { name: shortName(s, npc) }), 'info', 3200);
    }
    release(s, npc);
    G.save();
  } finally {
    busy = false;
    G.heroBusy = false;
    noteSceneEnd(s);
  }
}

/** 断った困りごとを、後で気にかける（話しかけた時。ui/talk.ts から） */
export async function followScene(npc: NpcId): Promise<boolean> {
  const s = G.state!;
  const tr = troubleOf(npc);
  if (!tr || busy || !followable(s, npc)) return false;
  const yes = await choose(shortName(s, npc), t('life.followQ'), [
    { label: t('life.followYes'), value: true, kind: 'primary' as const },
    { label: t('life.followNo'), value: false, kind: 'secondary' as const },
  ], {});
  if (!yes) return false;
  await G.ui.playStory(toStory(tr.follow));
  followTrouble(s, npc);
  G.save();
  return true;
}

/** 競技の出来事について 2 人が話している（台本は実際の応じ方から。core/aftermath.ts） */
async function afterPairScene(st: NonNullable<ReturnType<typeof todaysPair>>): Promise<void> {
  const s = G.state!;
  const h = afterOf(s).haps.find((x) => `after:${x.id}` === st.id);
  if (!h) { st.done = true; return; }
  Sound.se('notice', { volume: 0.5 });
  await G.ui.playStory(toStory(afterPairLines(s, h)));
  const pick = await choose(t('life.pairTitle', { a: shortName(s, st.a), b: shortName(s, st.b) }), t('after.pairQ'), [
    { label: t('after.pairWatch'), value: 'watch' as const, kind: 'secondary' as const },
    { label: t('after.pairStep'), value: 'step' as const, kind: 'secondary' as const },
  ], {});
  if (pick === 'step') await G.ui.playStory([{ speaker: 'narrator', text: t('after.pairStepped', { a: shortName(s, st.a), b: shortName(s, st.b) }) }]);
  finishAfterPair(s, h, pick);
  st.done = true;
}

/** 「！」の付いた話し込みの人に、こちらから話しかけた：ふつうの会話ではなく、その場面を始める（app/game.ts） */
export function sceneInteract(npc: NpcId): boolean {
  const s = G.state;
  if (!s || busy) return false;
  if (dramaInteract(npc) || hushInteract(npc)) return true;
  const st = todaysPair(s);
  if (!talking.includes(npc) || !st || st.done || s.actors.hero.pos.room !== st.room) return false;
  void pairScene();
  return true;
}

/** 話し込んでいる 2 人に近づいた */
async function pairScene(): Promise<void> {
  const s = G.state!;
  const st = scenesOf(s).staged;
  if (st?.id.startsWith('after:') && !st.done && !busy) {
    busy = true;
    G.heroBusy = true;
    freezeCast([st.a, st.b], true);
    try {
      await afterPairScene(st);
      release(s, st.a, st.b);
      G.save();
    } finally {
      freezeCast([st.a, st.b], false);
      busy = false;
      G.heroBusy = false;
      noteSceneEnd(s);
    }
    return;
  }
  const sc0 = st && sceneById(st.id);
  if (!st || !sc0 || st.done || busy) return;
  // 奈落棟の出来事は、奈落棟の版（前置き・問い・選択肢）で
  const sc = { ...sceneIn(sc0, st.wing ?? 'living'), post: sc0.post };
  busy = true;
  G.heroBusy = true;
  const cast = membersOf(st);
  freezeCast(cast, true);
  // 話し込んでいる人たちを画面の真ん中に映す（主人公が少し離れた所で始まると、2 人が会話の窓の下に隠れて、
  // 誰もいない床を見ながら話を聞くことになっていた。12-21 通し、リビングのリチャードとユリア）
  const here = cast.map((id) => s.actors[id]).filter((a) => a && a.pos.room === s.actors.hero.pos.room);
  const focusSet = !G.camFocus && here.length > 0;
  if (focusSet) G.camFocus = { x: here.reduce((n, a) => n + a.pos.x, 0) / here.length, y: here.reduce((n, a) => n + a.pos.y, 0) / here.length + 1 };
  try {
    Sound.se('notice', { volume: 0.5 });
    await G.ui.playStory(toStory(castLines(sc.pre, st.a, st.b)));
    // 持ち物の選択肢は持っている時だけ、関係の選択肢は仲がいい時だけ出る。どちらも、なぜ出ているかを横に書く
    const pick = await choose(namesOf(s, membersOf(st)), fillLine(castLines([{ s: 'narrator', t: sc.q }], st.a, st.b)[0].t),
      visibleOptions(s, sc.options).map(({ opt: o, index }) => ({
        label: fillLine(castLines([{ s: 'narrator', t: o.label }], st.a, st.b)[0].t), value: index, kind: 'secondary' as const,
        hint: [o.need ? t('life.pairNeed', { item: itemName(o.need) }) : '', o.close ? t('life.pairClose', { name: shortName(s, o.close.npc) }) : '', o.min ? t('life.pairMin', { min: o.min }) : ''].filter(Boolean).join('　') || undefined,
      })), {});
    const o = sc.options[pick];
    await G.ui.playStory(toStory(castLines([...o.lines, ...(sc.post ?? [])], st.a, st.b)));
    finishPair(s, st, o);
    noteSceneAfter(s, sc0.id, heroWing(s) === 'prison', membersOf(st), pick, o); // 次に話した時の最初の一言
    zukanSee(`pair:${sc0.fam ?? sc0.id}`);
    const ex = applyPairExtras(s, st, { ...sc, predictEcho: sc0.predictEcho }, o);
    if (ex.min) spendTime(s, ex.min);
    if (sc0.gossip) noteGossip(s, sc0, o);
    // 使った品と覚えた好みは、場面の最後の地の文で伝える（知らせは 3 つまでしか並ばず、友好度の知らせに押し出されるため）
    const memo = [ex.used ? t('life.pairUsed', { item: itemName(ex.used) }) : '', ...ex.learned.map((k) => t(`life.pairLearn.${k.taste}`, { name: shortName(s, k.npc), item: itemName(k.item) })), ex.learned.length ? t('life.pairLearnEnd') : ''].join('');
    if (memo) await G.ui.playStory([{ speaker: 'narrator', text: memo }]);
    release(s, ...membersOf(st));
    G.save();
  } finally {
    if (focusSet) G.camFocus = null;
    freezeCast(cast, false);
    busy = false;
    G.heroBusy = false;
    noteSceneEnd(s);
  }
}

/** あとで話しかけた時の一言が残っている人か（出来事の選択 PairOption.later。2026-12-16 本人「後でユリアに話しかけた時に」） */
export function laterTalkDue(npc: NpcId): boolean {
  const s = G.state;
  return !!s && !busy && !!laterFor(s, npc);
}

/** あとで話しかけた時の一言：その人から短く切り出して、それだけで終わる */
export async function laterTalk(npc: NpcId): Promise<void> {
  const s = G.state!;
  const x = laterFor(s, npc);
  if (!x || busy) return;
  busy = true;
  G.heroBusy = true;
  try {
    x.done = true;
    await G.ui.playStory(toStory(x.lines));
    G.save();
  } finally {
    busy = false;
    G.heroBusy = false;
    noteSceneEnd(s);
  }
}
