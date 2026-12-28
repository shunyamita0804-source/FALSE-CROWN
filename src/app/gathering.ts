/**
 * NPC が開く集会の流れ（決まりは core/gathering.ts、台詞は data/gathering.json、地の文と選択肢は locales の gathering.json）。
 * - 時刻になり、主人公がリビングにいると数秒で始まる。別の部屋にいる時は、話し声の知らせが 1 回出て、入っていけば加わる。
 *   入らないまま時間が過ぎたら、主人公抜きで開かれた事になる。
 * - 主人公が対象の集会の夜は、その場にいた人が裏で中身を伝えに来る。消灯までに会えなければ、消灯の直前に来る（gatherNightClose）。
 */
import { G } from './game';
import { choose, toast } from '../ui/dom';
import { seatedRow } from '../ui/peoplecard';
import { withCg } from './sceneCg';
import { assemble, castReady, goHome, release } from './stage';
import { heroInToilet, heroInWash } from '../world/toilet';
import { walkUpToHero } from './tvshow';
import { inCubicle } from '../world/presence';
import { faceForTalk } from '../world/sim';
import { clockMinutes } from '../core/clock';
import { shortName } from '../core/state';
import {
  GATHER, counterProof, dropGathering, explainWorks, gatherAlive, gatherCast, gatherDue, gatherLine, gatherToday, heroReplies, resolveAway, resolveOnHero, resolveTell, resolveWithHero,
  sideIds, tellerDue, type GatherPlan, type HeroReply, type HeroSide,
} from '../core/gathering';
import type { StoryLine } from './game';
import type { GameState } from '../core/types';
import type { NpcId } from '../data/characters';
import { t } from '../i18n/i18n';

const ROOM = 'dining';
const DELAY = 2500;
/** 伝えに来た人は、主人公の隣に立つ（正面に重なって、主人公が隠れない） */
const BESIDE = { x: 2, y: 0 };
let busy = false;
let armed: { key: string; at: number } | null = null;
/** 始まる直前と最中。NPC から主人公へ話しかけるのを止める */
export const gatheringHolding = (): boolean => busy || armed !== null;

type Key = Parameters<typeof gatherLine>[2];
const narr = (text: string): StoryLine => ({ speaker: 'narrator', text });
const said = (s: GameState, n: NpcId, key: Key, v?: Parameters<typeof gatherLine>[3]): StoryLine[] => {
  const [boxes, expr] = gatherLine(s, n, key, v);
  return boxes.map((text) => ({ speaker: n, text, expr }));
};

export function gatheringTick(hold: boolean): void {
  const s = G.state;
  if (!s || busy || G.heroBusy || hold) { armed = null; return; }
  const p = gatherToday(s);
  if (!p) { armed = null; return; }
  if (!p.done) {
    if (s.phase !== 'night') { armed = null; return; }
    if (!gatherAlive(s, p)) { dropGathering(s); armed = null; return; }
    if (clockMinutes(s) >= GATHER.to) { resolveAway(s, p); armed = null; G.save(); return; }
    if (!gatherDue(s)) { armed = null; return; }
    if (s.actors.hero.pos.room !== ROOM) {
      armed = null;
      // 別の部屋にいる間に始まった：話し声だけ聞こえる
      if (!s.flags[`gather:near:${s.day}`]) { s.flags[`gather:near:${s.day}`] = true; toast(t('gth.near'), 'info', 4200); }
      return;
    }
    if (!wait(s, `meet:${s.day}`, gatherCast(p), ROOM)) return;
    void run(gatherCast(p), ROOM, () => (p.t === 'hero' ? onHero(p) : withHero(p)));
    return;
  }
  const who = tellerDue(s), room = s.actors.hero.pos.room;
  if (!who || heroInToilet(s) || heroInWash(s)) { armed = null; return; }
  // 発起人のいる前では話さない（しばらく待っても離れなければ、そのまま来る）
  if (!wait(s, `tell:${s.day}`, [who], room, s.actors[p.c].pos.room === room ? 25_000 : 0)) return;
  void run([who], room, () => tell(p), BESIDE);
}

/** 少し間を置き、出る人がそろえられるまで待つ */
function wait(s: GameState, key: string, cast: NpcId[], room: string, more = 0): boolean {
  if (!armed || armed.key !== key) { armed = { key, at: s.simTime }; return false; }
  if (s.simTime - armed.at < DELAY + more || !castReady(s, cast, room, s.simTime - armed.at - DELAY)) return false;
  armed = null;
  return true;
}

async function run(people: NpcId[], room: string, play: () => Promise<void>, at?: { x: number; y: number }): Promise<void> {
  const s = G.state!;
  busy = true;
  G.heroBusy = true;
  let cast: NpcId[] = [];
  try {
    cast = await assemble(s, people, room, at);
    if (people.length === 1) { await walkUpToHero(s, people[0]); faceForTalk(s, people[0]); }
    await play();
    if (G.state === s) G.save();
  } finally {
    release(s, cast);
    busy = false;
    G.heroBusy = false;
  }
}

/** 呼び集める所から、言い分まで */
function opening(s: GameState, p: GatherPlan): StoryLine[] {
  const c = shortName(s, p.c), away = !!s.flags[`gather:near:${s.day}`] && p.t === 'hero';
  const start = away ? [narr(t('gth.hush')), narr(t('gth.hush2', { c }))]
    : [narr(p.kind === 's' && p.t !== 'hero' ? t('gth.gatherAway', { c, t: shortName(s, p.t) }) : t('gth.gather', { c })), ...said(s, p.c, 'call')];
  return [...start, ...said(s, p.c, p.why, { t: p.t }), narr(p.fact)];
}
const voices = (s: GameState, p: GatherPlan, who: NpcId[], side: 'yes' | 'no' | 'mid'): StoryLine[] =>
  who.flatMap((n) => said(s, n, side === 'mid' ? 'mid' : `${side}_${p.kind}`, { t: p.t }));

/** 主人公が対象 */
async function onHero(p: GatherPlan): Promise<void> {
  const s = G.state!, c = shortName(s, p.c), sfx = p.kind === 's' ? '.s' : '';
  const yes = sideIds(p, 'yes', 'face'), no = sideIds(p, 'no'), proof = counterProof(s, p.c) ?? '';
  await withCg('circle_living', async () => {
    await G.ui.playStory([...opening(s, p), narr(t('gth.look')), ...voices(s, p, yes.slice(0, 1), 'yes'), ...voices(s, p, no.slice(0, 1), 'no')]);
    if (G.state !== s) return;
    const label = (r: HeroReply): string => (r === 'explain' ? t(`gth.r.explain${sfx}`) : t(`gth.r.${r}`, { c }));
    const reply = await choose<HeroReply>(t(`gth.title.${p.kind}`), t('gth.onHero'), heroReplies(s, p).map((r, i) => ({
      label: label(r), value: r, kind: i === 0 ? 'primary' as const : 'secondary' as const, ...(r === 'point' ? { hint: t('gth.h.point', { proof }) } : r === 'leave' ? { hint: t('gth.h.leave') } : {}),
    })));
    if (G.state !== s) return;
    const worked = reply === 'explain' && explainWorks(s, p);
    const mine: StoryLine = reply === 'sorry' || reply === 'point' ? { speaker: 'hero', text: t(`gth.say.${reply}`) } : reply === 'defy' ? { speaker: 'hero', text: t(`gth.say.defy${sfx}`) } : narr(t(`gth.say.${reply}${reply === 'explain' ? sfx : ''}`));
    const back = said(s, p.c, reply === 'explain' ? (worked ? 'r_ok' : 'r_ng') : `r_${reply}`);
    if (reply === 'leave') await G.ui.playStory([mine, ...back, narr(t('gth.leaveNarr'))]);
    else {
      const eased = worked || reply === 'sorry';
      await G.ui.playStory([
        mine, ...back,
        ...(reply === 'point' ? [narr(t('gth.point', { c }))] : [narr(t(eased ? 'gth.ok' : 'gth.ng'))]),
        ...voices(s, p, no.slice(1, 2), 'no'), ...voices(s, p, sideIds(p, 'mid').slice(0, 1), 'mid'),
        ...(eased || reply === 'point' ? [] : voices(s, p, yes.slice(1, 2), 'yes')),
        ...said(s, p.c, 'end'),
      ]);
    }
    if (G.state !== s) return;
    resolveOnHero(s, p, reply, worked);
  }, seatedRow([...gatherCast(p), 'hero']));
  // 席を立ったなら、廊下に出ている
  if (G.state === s && p.left) await G.warpHero('living_hallway');
  if (G.state === s && !p.left && no[0]) toast(t('gth.defToast', { n: shortName(s, no[0]) }), 'info', 3200);
}

/** 主人公は参加者 */
async function withHero(p: GatherPlan): Promise<void> {
  const s = G.state!, x = p.t as NpcId, v = { c: shortName(s, p.c), t: shortName(s, x) };
  const yes = sideIds(p, 'yes', 'face'), no = sideIds(p, 'no'), face = sideIds(p, 'face')[0];
  await withCg('circle_living', async () => {
    // 包囲網は、対象の人がいない所で開かれる。絵が出ている間に、部屋から外す
    if (p.kind === 's' && s.actors[x].pos.room === ROOM && !inCubicle(s, x)) goHome(s, x);
    await G.ui.playStory([...opening(s, p), ...(p.kind === 'g' ? said(s, x, 't_g') : []), ...voices(s, p, yes.slice(0, 1), 'yes'), ...voices(s, p, no.slice(0, 1), 'no')]);
    if (G.state !== s) return;
    const opts: HeroSide[] = p.kind === 'g' ? ['no', 'yes', 'quiet'] : ['yes', 'no', 'tell', 'quiet'];
    const side = await choose<HeroSide>(t(`gth.title.${p.kind}`), t(`gth.withHero.${p.kind}`, v), opts.map((o, i) => ({
      label: o === 'yes' || o === 'no' ? t(`gth.s.${o}.${p.kind}`, v) : t(`gth.s.${o}`, v), value: o, kind: i === 0 ? 'primary' as const : 'secondary' as const, ...(o === 'tell' ? { hint: t('gth.h.tell', v) } : {}),
    })));
    if (G.state !== s) return;
    const agree = side === 'yes' || side === 'tell';
    const mine: StoryLine = side === 'quiet' ? narr(t('gth.say.quietNarr')) : { speaker: 'hero', text: t(`gth.say.${agree ? 'yes' : 'no'}.${p.kind}`) };
    await G.ui.playStory([
      mine, ...(side === 'quiet' ? [] : said(s, p.c, agree ? 'c_yes' : 'c_no')),
      ...(p.kind === 'g' && side !== 'quiet' ? said(s, x, side === 'no' ? 't_thx' : 't_hurt') : []),
      ...voices(s, p, sideIds(p, 'mid').slice(0, 1), 'mid'), ...said(s, p.c, 'end'),
    ]);
    if (G.state !== s) return;
    const { caught } = resolveWithHero(s, p, side);
    if (side === 'tell') await G.ui.playStory([narr(t('gth.told', v)), ...said(s, x, 't_told'), ...(caught ? [narr(t('gth.caught', v))] : [])]);
    else if (face) await G.ui.playStory([narr(t(`gth.faceNarr.${p.kind}`, { ...v, b: shortName(s, face) }))]);
  }, seatedRow([...gatherCast(p), 'hero']));
}

/** 裏で伝えに来た */
async function tell(p: GatherPlan): Promise<void> {
  const s = G.state!, { npc, names } = p.teller!, face = sideIds(p, 'face');
  const real = [p.c, ...sideIds(p, 'yes')].filter((n) => n !== npc).slice(0, 2), other = face.filter((n) => n !== npc);
  const own = [...face, ...sideIds(p, 'yes')].includes(npc);
  await G.ui.playStory([
    narr(t('gth.tellCome', { x: shortName(s, npc) })), ...said(s, npc, 'tell'),
    ...(names ? [...said(s, npc, 'real', { a: real }), ...(other.length ? said(s, npc, 'face', { b: other }) : [])] : []),
    ...(own ? said(s, npc, 'me') : []), ...(names ? said(s, npc, 'tend') : []),
    narr(names ? t('gth.tellNote') : t('gth.tellHint', { x: shortName(s, npc) })),
  ]);
  if (G.state === s) resolveTell(s, p);
}

/** 消灯の直前：時間内に開けなかった分を片づけ、まだ伝えに来ていない人が来る（app/game.ts の夜の終わり） */
export async function gatherNightClose(): Promise<void> {
  const s = G.state, p = s && gatherToday(s);
  if (!s || !p) return;
  if (!p.done) { if (gatherAlive(s, p)) resolveAway(s, p); else { dropGathering(s); return; } }
  const who = tellerDue(s);
  if (!who || busy) return;
  if (heroInToilet(s) || heroInWash(s)) await G.warpHero('living_hallway');
  await run([who], s.actors.hero.pos.room, () => tell(p), BESIDE);
}
