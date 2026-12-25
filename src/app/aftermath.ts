/**
 * 競技の結果から生まれる生活イベントの流れ（決まりは core/aftermath.ts、台詞は data/life_after.json、案内の文は ui.json の after.*）。
 * - 棟へ歩く：結果発表の後、全員がゲームホールから各棟へ歩きながらつぶやく（wingWalk）
 * - 話しかけた時：その人の出来事への反応を、いつもの会話の前に一度だけ（playReaction。ui/talk.ts の talkTo から）
 * - 自分から近づいてくる：謝りたい・礼を言いたい人（npc/brain.ts の近づく決まりから wantsApproach）
 * - 消灯後に部屋を訪ねてくる（npcVisitTick）
 * - 奈落棟：配給・練習の誘い・翌日の共同作戦・格子越しの夜話（prisonTick）
 * - 食事の卓の話題（mealAftermath。app/game.ts の eatMeal から）
 * 場面の間は画面の層が時計を止める（playStory・choose）。所要時間のある選択（困りごとの「一緒に探す」など）は、時計を明示して進める。
 */
import { noteSceneEnd, sceneBreath } from '../core/sceneHold';
import { recordCam } from '../core/tvshow';
import { noteTalkClosed } from '../core/approachChat';
import { G, type StoryLine } from './game';
import { fillLine, toStory } from './life';
import { t } from '../i18n/i18n';
import { mealScene, soloMealScene } from './mealScene';
import { mealKey, seatAtMeal } from './meal';
import { Sound } from '../audio/audio';
import { choose, fade, toast } from '../ui/dom';
import { pledged, rel, shortName } from '../core/state';
import { notify, joinAlliance } from '../core/bonds';
import { lifeFriend, lifeOf } from '../core/life';
import { addRespect } from '../core/friendship';
import { jobVisitLine } from '../core/heroJob';
import { placeIn } from '../world/sim';
import { assemble, castReady, comeIn, goHome, release } from './stage';
import { freezeCast } from '../world/presence';
import { homeOf, isCell, isPrivateRoom } from '../world/rooms';
import { ROOMS } from '../world/maps';
import { isWashRoom } from '../world/toilet';
import { cellAtTile, cellOf } from '../world/cells';
import {
  aLine, applyMealTopic, applyReaction, barsPartner, emptySeat, finishBars, heroHabit, makePledge, markPrison, mealTopic, mediatorStyle, noteMealWith,
  pactAccepts, PACT_NOTE, practice, practiceInviter, prisonDone, prisonMates, rationReply, reactionChoices, reactionFor, reactionOpen, visitCandidate,
  walkLine, afterOf, type Reaction,
} from '../core/aftermath';
import { NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import type { GameState } from '../core/types';
import { phaseDuration } from '../core/clock';
import { pairing } from '../ui/pairtalk';

let busy = false;
export const afterBusy = (): boolean => busy;

// ---------------- 棟へ歩く ----------------

/** 結果発表の後、歩き出した人の頭の上につぶやき。全員が一度にしゃべると吹き出しが重なるので、1 人ずつ間をあけて順に出す。
 * 奈落棟へ行く人は全員、生活棟へ行く人は WALK.living 人まで */
const WALK = { gap: 1400, show: 2800, living: 3 };
let walkQueue: { id: CharId; line: string; at: number }[] = [];

export function wingWalk(walkers: CharId[]): void {
  const s = G.state;
  if (!s) return;
  const prison = walkers.filter((id) => s.actors[id]?.house === 'prison');
  const living = walkers.filter((id) => s.actors[id]?.house !== 'prison').slice(0, WALK.living);
  // 奈落棟へ行く人と生活棟へ行く人を交互に
  const order: CharId[] = [];
  for (let i = 0; i < Math.max(prison.length, living.length); i++) { if (prison[i]) order.push(prison[i]); if (living[i]) order.push(living[i]); }
  walkQueue = [];
  order.forEach((id, i) => {
    const line = walkLine(s, id as NpcId);
    if (line) walkQueue.push({ id, line, at: s.simTime + 300 + i * WALK.gap });
  });
}

function walkTick(s: GameState): void {
  if (!walkQueue.length) return;
  const due = walkQueue.filter((w) => s.simTime >= w.at);
  if (!due.length) return;
  walkQueue = walkQueue.filter((w) => s.simTime < w.at);
  for (const w of due) {
    const a = s.actors[w.id];
    if (a?.alive) a.bubble = { text: w.line, until: s.simTime + WALK.show };
  }
}

// ---------------- 話しかけた時の反応 ----------------

/** いつもの会話の前に、その人の出来事への反応を流す（無ければ何もしない）。ui/talk.ts から */
export async function playReaction(npc: NpcId): Promise<boolean> {
  const s = G.state;
  if (!s || busy) return false;
  const r = reactionFor(s, npc);
  if (!r) return false;
  busy = true;
  try { await runReaction(s, r); } finally { busy = false; }
  return true;
}

async function runReaction(s: GameState, r: Reaction, intro: StoryLine[] = []): Promise<void> {
  const name = shortName(s, r.npc);
  await G.ui.playStory([...intro, ...toStory(reactionOpen(s, r))]);
  const choices = reactionChoices(s, r, t);
  let pick: string | null = null;
  if (choices.length) pick = await choose<string>(t('after.title', { name }), t(`after.q.${r.role}${r.role === 'survivor' && r.hap?.day === s.day ? 'Today' : ''}`, { name, match: r.hap?.match ?? '' }), choices.map((c, i) => ({ label: c.label, value: c.id, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: choices[choices.length - 1].id });
  const res = applyReaction(s, r, pick);
  if (res.lines.length) await G.ui.playStory(toStory(res.lines));
  if (res.note) {
    const text = t(res.note.key, res.note.vars);
    toast(text, 'good', 3200);
    notify(s, { kind: 'report', title: t('after.noteTitle'), text, from: r.npc, people: [r.npc] });
  }
  G.save();
}

// ---------------- 消灯後、NPC が訪ねてくる ----------------

let curfewSince = -1;

/** 消灯後、主人公が自分の部屋にいる時、明確な理由のある人が訪ねてくる（毎晩ではない。その夜の訪問・抜け出しとは両立しない） */
function npcVisitTick(s: GameState): void {
  if (s.phase !== 'curfew') { curfewSince = -1; return; }
  if (curfewSince < 0) curfewSince = s.simTime;
  const hero = s.actors.hero;
  if (busy || G.heroBusy || hero.pos.room !== homeOf(s, 'hero') || !isPrivateRoom(hero.pos.room) || isCell(hero.pos.room)) return;
  if (s.simTime - curfewSince < 3500) return;
  const c = visitCandidate(s);
  s.flags[`visitTried:${s.day}`] = true;
  if (!c) return;
  busy = true;
  G.heroBusy = true;
  let visitor: NpcId | null = null;
  void (async () => {
    try {
      Sound.knock();
      await new Promise((r) => setTimeout(r, 800));
      const name = shortName(s, c.npc);
      const open = await choose<boolean>(t('after.visitTitle'), t('after.visitText', { name }), [
        { label: t('after.visitOpen'), value: true, kind: 'primary' },
        { label: t('after.visitIgnore'), value: false },
      ], { cancel: false });
      afterOf(s).visitDay = s.day;
      if (!open) { await G.ui.playStory([{ speaker: 'narrator', text: t('after.visitIgnored', { name }) }]); G.save(); return; }
      // 訪ねてきた人が、扉を通って部屋に入ってくる（前は自分の部屋にいるまま話していた。2026-12-18）
      visitor = c.npc;
      comeIn(s, c.npc, hero.pos.room);
      freezeCast([c.npc], true);
      // 訪ねてきた人と話した夜は、夜の訪問・抜け出しはしない（1 晩に 1 つ）
      lifeOf(s).nightDay = s.day;
      // 廊下の固定カメラに、その人が主人公の部屋へ入るところが映る（翌朝の番組。2026-12-10）
      recordCam(s, { kind: 'visit', a: c.npc, b: 'hero' });
      // 有名な職業の主人公の部屋：扉を開けた時の最初の一言（その人と 1 回だけ。謝り・抗議の夜は出さない）
      const serious = c.why.kind === 'reaction' && ['heroBroke', 'theyBroke'].includes(c.why.r.role);
      const jv = serious ? null : jobVisitLine(s, c.npc);
      const intro: StoryLine[] = [{ speaker: 'narrator', text: t('after.visitIn', { name }) }, ...(jv ? [{ speaker: c.npc, text: jv, expr: 'smile' }] : []), { speaker: c.npc, text: aLine('vi.intro', c.npc), expr: 'normal' }];
      if (c.why.kind === 'reaction') {
        await runReaction(s, c.why.r, intro);
      } else {
        await G.ui.playStory([...intro, { speaker: c.npc, text: fillLine(aLine('vi.ally', c.npc)), expr: 'normal' }]);
        const yes = await choose<boolean>(t('after.title', { name }), t('after.q.ally', { name }), [
          { label: t('after.c.ally.yes'), value: true, kind: 'primary' },
          { label: t('after.c.ally.no'), value: false },
        ], { cancel: false });
        if (yes) {
          joinAlliance(s, c.npc, 'hero');
          notify(s, { kind: 'alliance', title: t('after.noteTitle'), text: t('after.note.ally', { name }), from: c.npc, people: [c.npc] });
        }
        await G.ui.playStory([{ speaker: c.npc, text: aLine(yes ? 'vi.allyYes' : 'vi.allyNo', c.npc), expr: yes ? 'smile' : 'normal' }]);
      }
      if (c.why.kind === 'reaction' && ['heroBroke'].includes(c.why.r.role)) await G.ui.playStory([{ speaker: c.npc, text: aLine('vi.bye', c.npc), expr: 'normal' }]);
      G.save();
      // 話し終えたら眠る（翌朝）。訪ねてきた人は暗転の間に自分の部屋へ
      await fade(true, 300, '');
      goHome(s, c.npc);
      await fade(false, 200);
      G.skipFree();
    } finally {
      if (visitor) freezeCast([visitor], false);
      busy = false;
      G.heroBusy = false;
    }
  })();
}

// ---------------- 奈落棟 ----------------

/** 奈落棟の午後（14:30〜18:00）と消灯後の出来事。主人公が奈落棟にいる時だけ */
function prisonTick(s: GameState): void {
  if (busy || G.heroBusy || sceneBreath(s) || pairing() || s.actors.hero.house !== 'prison') return;
  const room = ROOMS[s.actors.hero.pos.room];
  if (room?.area !== 'prison') return;
  // 水回り（前室・男女の中）では、練習の誘いや共同作戦の話を持ちかけない（2026-12-06 本人の実機。出てから）
  if (isWashRoom(s.actors.hero.pos.room)) return;
  const mates = prisonMates(s);
  if (!mates.length) return;
  // 待ち始めた時刻は、その日の午後の間だけ（前の日の分が残ると、待たずに呼び寄せてしまう）
  if (s.phase !== 'house' || prisonWaitDay !== s.day) { prisonWaitFrom = undefined; prisonWaitDay = s.day; }
  if (s.phase === 'house') {
    // 奈落棟の顔ぶれが共同牢にいるか、見えない所から呼べる時だけ（水回りの個室にこもっている人と話し始めない。2026-12-18）。
    // 話の間はその場に留める
    if (!castReady(s, mates, 'prison_cells', s.simTime - (prisonWaitFrom ??= s.simTime))) return;
    const total = phaseDuration('house');
    const left = total ? s.phaseLeft / total : 1;
    // 配給：棟に着いたら、奈落棟の顔ぶれで盆を囲む
    // もう自分で食べ終えていたら、配給は済んだ扱い（2 回食べない）
    if (!prisonDone(s, 'ration') && (s.flags[mealKey(s)] || s.flags[`mealHouse:${s.day}`])) markPrison(s, 'ration');
    if (!prisonDone(s, 'ration') && s.actors.hero.pos.room === 'prison_cells' && !heroInCell(s)) { runWith(s, mates, () => rationScene(s, mates)); return; }
    // 練習の誘い：午後の半ばに、今夜の相手の一人から
    if (!prisonDone(s, 'practice') && left < 0.6) { runWith(s, mates, () => practiceScene(s)); return; }
    // 翌日の共同作戦：奈落マッチの前に、今夜戦う相手から（まだ約束していなければ）
    if (!prisonDone(s, 'pact') && left < 0.3) { runWith(s, mates, () => pactScene(s, null)); return; }
    prisonWaitFrom = undefined;
  }
  // 格子越しの夜話は、主人公が自分の房の中にいる時だけ（2026-12-06 本人の実機：消灯後に房の外にいるのに始まった。isCell は共同牢の部屋全体）
  if (s.phase === 'curfew' && isCell(s.actors.hero.pos.room) && heroInOwnCell(s) && !prisonDone(s, 'bars') && s.flags[`gathered:${s.day}:prison`]) {
    run(() => barsScene(s));
  }
}

/** 主人公が自分の房の中（房の床のマス）にいるか */
/** 主人公がどこかの房の中にいる（配給は共同の床に出てから。12-06 本人「個室にいるのにこのイベントが」） */
function heroInCell(s: GameState): boolean {
  const h = s.actors.hero.pos;
  return !!cellAtTile(h.room, h.x, h.y);
}

function heroInOwnCell(s: GameState): boolean {
  const c = cellOf(s, 'hero');
  const h = s.actors.hero.pos;
  return !!c && c.room === h.room && cellAtTile(h.room, h.x, h.y)?.cell.id === c.cell.id;
}

function run(f: () => Promise<void>): void {
  busy = true;
  G.heroBusy = true;
  // 場面の後すぐに、別の人が「ちょっといい？」と声をかけてこない（会話を閉じた時と同じ間を置く。2026-12-21 DAY6 奈落棟）
  void f().finally(() => { busy = false; G.heroBusy = false; if (G.state) { noteTalkClosed(G.state); noteSceneEnd(G.state); } G.save(); });
}

/** 奈落棟の顔ぶれと話す出来事：来ていない人は暗転の間に共同牢へ、話の間はその場に留める */
let prisonWaitFrom: number | undefined;
let prisonWaitDay = 0;
function runWith(s: GameState, mates: NpcId[], f: () => Promise<void>): void {
  prisonWaitFrom = undefined;
  run(async () => {
    const cast = await assemble(s, mates, 'prison_cells');
    try { await f(); } finally { release(s, cast); }
  });
}

/** 配給を囲む短い食事：競争相手に声をかける／自分の準備を優先する */
async function rationScene(s: GameState, mates: NpcId[]): Promise<void> {
  markPrison(s, 'ration');
  s.flags[mealKey(s)] = true;
  s.flags[`rationAte:${s.day}`] = true;
  Sound.se('notice', { volume: 0.5 });
  // 文の通りに、全員が食卓に着いてから始める（立ったまま・離れた所にいるのに「腰を下ろした」と出ていた。2026-12-24 通し点検）
  await fade(true, 250);
  seatAtMeal(s, mates);
  await fade(false, 250);
  const names = mates.map((n) => shortName(s, n)).join(t('eng.listSep'));
  await G.ui.playStory([{ speaker: 'narrator', text: t('after.ration', { names }) }]);
  const pick = await choose<NpcId | 'prep'>(t('after.rationTitle'), t('after.rationQ'), [
    ...mates.slice(0, 3).map((n) => ({ label: t('after.rationTalk', { name: shortName(s, n) }), value: n as NpcId | 'prep' })),
    { label: t('after.rationPrep'), value: 'prep', kind: 'primary' },
  ], { cancel: 'prep' });
  if (pick === 'prep') {
    // 自分の準備を優先した：合理的な人・勝ちにこだわる人は、その集中ぶりに一目置く（競技の中身は何も分からない）
    const seen = mates.find((n) => (NPC_BY_ID[n]?.personality.rational ?? 0) >= 60 || (NPC_BY_ID[n]?.personality.ambition ?? 0) >= 65);
    const lines: StoryLine[] = [{ speaker: 'narrator', text: t('after.rationPrepDone') }];
    if (seen) { lines.push({ speaker: seen, text: aLine('ra.prepSeen', seen), expr: 'think' }); addRespect(s, seen, 1, `ration:${s.day}`); }
    await G.ui.playStory(lines);
    return;
  }
  const how = rationReply(s, pick);
  await G.ui.playStory([{ speaker: pick, text: aLine(how === 'warm' ? 'ra.warm' : 'ra.cold', pick), expr: how === 'warm' ? 'smile' : 'wary' }]);
  // 冷たく断った人は、同じ午後に練習へ誘ってこない（core/aftermath.ts の practiceInviter）
  if (how !== 'warm') { s.flags[`rationCold:${s.day}`] = pick; return; }
  lifeFriend(s, pick, 2, `ration:${s.day}`);
  if (!prisonDone(s, 'pact')) await pactScene(s, pick);
}

/** 「今夜どちらが残っても恨みっこなし。二人とも残ったら明日は組もう」。from が null なら相手から持ちかけてくる */
async function pactScene(s: GameState, withNpc: NpcId | null): Promise<void> {
  // 奈落棟に相手が 1 人だけ（DAY10）：どちらかが必ず落ちるので「二人とも残ったら」は成り立たない（2026-12-24）
  if (prisonMates(s).length < 2) return;
  // もう明日の約束がある相手とは、同じ約束をもう一度交わさない（昼に「明日は組もう」と決めた人が、夕方にまた持ちかけてきた。12-25 通し）
  if (withNpc && pledged(s, withNpc, 'hero')) return;
  markPrison(s, 'pact');
  if (withNpc) {
    const go = await choose<boolean>(t('after.pactTitle'), t('after.pactQ', { name: shortName(s, withNpc) }), [
      { label: t('after.pactAsk'), value: true, kind: 'primary' },
      { label: t('after.pactSkip'), value: false },
    ], { cancel: false });
    if (!go) return;
    const ok = pactAccepts(s, withNpc);
    await G.ui.playStory([{ speaker: withNpc, text: aLine(ok ? 'ra.pactYes' : 'ra.pactNo', withNpc), expr: ok ? 'smile' : 'normal' }]);
    if (ok) pactMade(s, withNpc);
    return;
  }
  // 相手から：今夜の相手のうち、主人公と組んでもいいと思っている人
  const from = prisonMates(s).filter((n) => pactAccepts(s, n) && !pledged(s, n, 'hero') && rel(s, n, 'hero').wary <= 60).sort()[0]; // 話しかけると身構える人は、自分からは持ちかけない
  if (!from) return;
  Sound.se('notice', { volume: 0.5 });
  await G.ui.playStory([{ speaker: from, text: aLine('ra.pactAsk', from), expr: 'think' }]);
  const yes = await choose<boolean>(t('after.pactTitle'), t('after.pactFromQ', { name: shortName(s, from) }), [
    { label: t('after.pactYes'), value: true, kind: 'primary' },
    { label: t('after.pactNo'), value: false },
  ], { cancel: false });
  if (yes) pactMade(s, from);
}

function pactMade(s: GameState, npc: NpcId): void {
  makePledge(s, npc, 'hero', PACT_NOTE);
  toast(t('after.note.pact', { name: shortName(s, npc) }), 'good', 3000);
}

/** マッチ前の練習への誘い：相手の癖を知る代わりに、自分の癖も見せる（本番の問題や正解は分からない） */
async function practiceScene(s: GameState): Promise<void> {
  markPrison(s, 'practice');
  const npc = practiceInviter(s);
  if (!npc) return;
  Sound.se('notice', { volume: 0.5 });
  await G.ui.playStory([{ speaker: npc, text: aLine('pr.invite', npc), expr: 'think' }]);
  const yes = await choose<boolean>(t('after.practiceTitle'), t('after.practiceQ', { name: shortName(s, npc) }), [
    { label: t('after.practiceYes'), value: true, kind: 'primary' },
    { label: t('after.practiceNo'), value: false },
  ], { cancel: false });
  if (!yes) { await G.ui.playStory([{ speaker: npc, text: aLine('pr.no', npc), expr: 'normal' }]); return; }
  const r = practice(s, npc, heroHabit(s, t));
  // 主人公にまだ目立った癖が無い時は、「あなたの癖、分かりました」と言わせない（地の文と食い違うため。2026-12-21）
  const none = r.mine === t('after.habit.none');
  await G.ui.playStory([
    { speaker: 'narrator', text: t('after.practiceDone') },
    ...(none ? [] : [{ speaker: npc, text: aLine('pr.done', npc), expr: 'smirk' }]),
    { speaker: 'narrator', text: t(none ? 'after.practiceLearnedNone' : r.again ? 'after.practiceLearnedAgain' : 'after.practiceLearned', { name: shortName(s, npc), theirs: r.theirs, mine: r.mine }) },
  ]);
}

/** 格子越しの夜話：今日の敗因を話す／弱みを伏せる */
async function barsScene(s: GameState): Promise<void> {
  const npc = barsPartner(s);
  markPrison(s, 'bars');
  if (!npc) return;
  await G.ui.playStory([
    { speaker: 'narrator', text: t('after.barsNarr', { name: shortName(s, npc) }) },
    { speaker: npc, text: aLine('bars.npc', npc), expr: 'sad' },
  ]);
  // 救いの鍵の入れ替えで来た日は、負けて来たのではない（「何で負けたのか」と聞かせない。2026-12-25 通し）
  const swapped = !!s.today.rescueDay?.uses.some((u) => u.swapped === 'hero');
  const pick = await choose<'share' | 'hide'>(t('after.barsTitle'), t(swapped ? 'after.barsQSwap' : 'after.barsQ'), [
    { label: t(swapped ? 'after.barsShareSwap' : 'after.barsShare'), value: 'share', kind: 'primary' },
    { label: t('after.barsHide'), value: 'hide' },
  ], { cancel: 'hide' });
  const r = finishBars(s, npc, pick);
  await G.ui.playStory([
    { speaker: npc, text: aLine(r === 'share' ? 'bars.share' : r === 'hideOk' ? 'bars.hideOk' : 'bars.hideSad', npc), expr: 'normal' },
    { speaker: 'narrator', text: t('after.barsEnd') },
  ]);
}

// ---------------- 食事の卓 ----------------

/** 食事の卓を囲んだ後：空いた席、その日の出来事の短いやり取り（全組み合わせの台本は作らず、型と性格で作る） */
export async function mealAftermath(at: NpcId[]): Promise<void> {
  const s = G.state;
  if (!s) return;
  noteMealWith(s, at);
  const lines: StoryLine[] = [];
  const empty = emptySeat(s, at);
  if (empty) {
    lines.push({ speaker: 'narrator', text: t('after.emptySeat', { gone: shortName(s, empty.gone) }) });
    if (empty.who) lines.push({ speaker: empty.who, text: aLine('me.emptyLine', empty.who, { gone: shortName(s, empty.gone) }), expr: 'sad' });
  }
  if (lines.length) await G.ui.playStory(lines);
  const m = mealTopic(s, at);
  // その日の出来事の話が無ければ、人ごとの短い出来事を 1 つ（app/mealScene.ts。2026-12-23 本人「食事に誘っても何も起こらない」）
  if (!m) return at.length ? mealScene(at) : lines.length ? undefined : soloMealScene();
  const a = shortName(s, m.a), b = m.b ? shortName(s, m.b) : '';
  const narrKey = m.kind === 'broke' ? (m.known ? 'after.meal.broke' : 'after.meal.brokeVague') : m.kind === 'survivor' ? (m.hap?.day === s.day ? 'after.meal.survivorToday' : 'after.meal.survivor') : 'after.meal.ally';
  await G.ui.playStory([{ speaker: 'narrator', text: t(narrKey, { a, b, match: m.hap?.match ?? '' }) }]);
  const pick = await choose<'match' | 'change' | 'listen'>(t('after.mealTitle'), t('after.mealQ'), [
    { label: t('after.meal.match'), value: 'match' },
    { label: t('after.meal.change'), value: 'change' },
    { label: t(m.kind === 'survivor' ? 'after.meal.listenOne' : 'after.meal.listen', { a, b }), value: 'listen', kind: 'primary' },
  ], { cancel: 'change' });
  const out: StoryLine[] = [];
  const say = (who: CharId | undefined, key: string, expr = 'normal') => { if (who && who !== 'hero') out.push({ speaker: who, text: aLine(key, who), expr }); };
  if (m.kind === 'broke') {
    const victim = m.b as CharId, breaker = m.a as CharId;
    if (pick === 'match') {
      say(victim, 'me.victim', 'wary');
      if (m.mediator && m.style) say(m.mediator, `me.med.${m.style}`, m.style === 'stir' ? 'smirk' : 'normal');
      else if (m.mediator) out.push({ speaker: 'narrator', text: t('after.meal.silent', { name: shortName(s, m.mediator) }) });
    } else if (pick === 'change') out.push({ speaker: 'narrator', text: t('after.meal.changed') });
    else { say(breaker, 'me.breaker', 'sad'); say(victim, 'me.victim2', 'normal'); }
  } else if (m.kind === 'survivor') {
    if (pick === 'change') out.push({ speaker: 'narrator', text: t('after.meal.changed') });
    else say(m.a, pick === 'listen' ? 'sv.r.listen' : 'sv.open', 'normal');
  } else {
    if (pick === 'match') say(m.a, 'me.ally', 'smirk');
    else if (pick === 'change') out.push({ speaker: 'narrator', text: t('after.meal.changed') });
    else out.push({ speaker: 'narrator', text: t('after.meal.allyListen', { a, b }) });
  }
  applyMealTopic(s, m, pick);
  if (out.length) await G.ui.playStory(out);
  G.save();
}

/** 仲裁する人の出方の説明（確認用） */
export const mediatorOf = mediatorStyle;

// ---------------- 毎フレーム ----------------

export function aftermathTick(): void {
  const s = G.state;
  if (!s) return;
  walkTick(s);
  npcVisitTick(s);
  prisonTick(s);
}

/** 主人公を自分の部屋へ戻す（訪問の後など） */
export function backHome(s: GameState): void { placeIn(s, 'hero', homeOf(s, 'hero')); }
