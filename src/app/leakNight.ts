/**
 * 水漏れの夜の流れ（決まりは core/leakNight.ts、台詞は data/leak_night.json、文は locales の leak.json）。
 * 消灯 → 部屋の天井から水 → 廊下へ出て、泊めてくれる人の扉を叩く（断られたら次の人へ。リビングのソファでも寝られる）
 * → 布団を敷いてもらう → 話しかけるか布団に横になると、競技の話と異性の話 → 翌朝。
 * 途中で閉じても、同じ段階から続けられる（core の LeakState をセーブに残す）。
 */
import { G, type StoryLine } from './game';
import type { NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, fade, toast } from '../ui/dom';
import { learn, shortName } from '../core/state';
import { MATCHES } from '../matches/registry';
import { lineText } from '../i18n/data';
import { inOwnWords } from '../npc/ownWords';
import { finishChance } from '../core/chanceEvents';
import { recordCam } from '../core/tvshow';
import {
  clashes, feelKey, finishLeak, gossipOf, heartTold, heroLoves, leakAnswer, leakDoorsLeft, leakDue, leakEnter, leakLines, leakMorning, leakOf, leakPerson, leakRefuse, leakStage, leakTalk,
  learnHeart, loveChoices, matchReply, mouthLooks, ownMatch, playedWith, startLeak, tasteFrom, tasteKnown, waryChoices, waryOf, LEAK, type LeakVars,
} from '../core/leakNight';
import { friendOf } from '../core/friendship';
import { homeOf } from '../world/rooms';
import { placeIn } from '../world/sim';
import { beginNightVisit } from './roomLook';
import { setNightGuest } from '../core/roomLook';
import { withCg } from './sceneCg';
import { wearFace } from './washReact';

const CG = { room: 'leak_room', stay: 'leak_stay' };
const hero = (text: string, expr = 'normal'): StoryLine => ({ speaker: 'hero', text, expr });
const tell = (text: string): StoryLine => ({ speaker: 'narrator', text });
const say = (n: NpcId, key: string, v?: LeakVars): StoryLine[] => (leakLines(G.state!, n, key, v) ?? []).map(([text, e]) => ({ speaker: n, text, expr: wearFace(G.state!, n, e) }));
const play = (lines: StoryLine[]): Promise<void> => (lines.length ? G.ui.playStory(lines, { plainHk: true }) : Promise.resolve());

/** 消灯の直後（game.ts の curfew から）。今夜でなければ何もしない */
export async function leakOpening(): Promise<void> {
  const s = G.state!;
  // 部屋に入れてもらった直後に閉じて開き直した時：布団は敷き終えた形から
  const host = leakStage(s) === 'in' ? leakOf(s)!.host : undefined;
  if (host) layFuton(homeOf(s, host), true);
  if (!leakDue(s)) return;
  startLeak(s);
  finishChance(s, 'leak');
  G.save();
  await withCg(CG.room, () => play([
    tell(t('leak.o1')), hero(t('leak.o2'), 'surprise'), tell(t('leak.o3')), hero(t('leak.o4'), 'sad'),
    ...['leak.o5', 'leak.o6', 'leak.o7', 'leak.o8'].map((k) => ({ speaker: 'host_observer', text: t(k, { name: shortName(s, 'hero') }) })),
    hero(t('leak.o9'), 'think'),
  ]));
}

/** 左上の案内 */
export function leakGuide(): string {
  const s = G.state!;
  const st = leakStage(s);
  if (st === 'search') return t(s.actors.hero.pos.room === homeOf(s, 'hero') ? 'leak.guide.room' : leakDoorsLeft(s) ? 'leak.guide.hall' : 'leak.guide.last');
  const h = leakOf(s)?.host;
  return st === 'in' && h && s.actors.hero.pos.room === homeOf(s, h) ? t('leak.guide.in', { name: shortName(s, h) }) : '';
}

/** 扉を叩いた（app/life.ts の nightKnock から） */
export async function leakKnock(owner: NpcId, room: string): Promise<void> {
  const s = G.state!;
  const a = leakAnswer(s, owner);
  if (a === 'gender') { toast(t('leak.gender'), 'info', 2800); return; }
  if (a === 'again') { toast(t('leak.again', { name: shortName(s, owner) }), 'info', 2600); return; }
  Sound.knock();
  await new Promise((r) => setTimeout(r, 900));
  if (G.state !== s) return;
  if (a === 'no') {
    await play(say(owner, 'no'));
    leakRefuse(s, owner);
    G.save();
    return;
  }
  await play(say(owner, friendOf(s, owner) >= LEAK.close ? 'okH' : 'okL'));
  await fade(true, 260, '');
  beginNightVisit(owner, room, 'leak');
  Sound.se('doorClose');
  // 棚の前で、下ろした布団のそばに立つ → 床に敷いてもらう
  placeIn(s, owner, room, CLOSET_AT);
  s.actors[owner].pos.dir = 'down';
  leakEnter(s, owner);
  layFuton(room, false);
  await fade(false, 260);
  await play(say(owner, 'futon'));
  await fade(true, 260, '');
  layFuton(room, true);
  placeIn(s, owner, room, HOST_AT);
  s.actors[owner].pos.dir = 'left';
  await fade(false, 260);
  await play([tell(t('leak.enter', { name: shortName(s, owner) }))]);
  G.save();
}
/** 布団：畳んで棚の前（false）か、床に敷いた形（true） */
function layFuton(room: string, down: boolean): void {
  const f = G.state!.flags;
  delete f[`leak${down ? 'Fold' : 'Futon'}:${room}`];
  f[`leak${down ? 'Futon' : 'Fold'}:${room}`] = true;
}
const HOST_AT = { x: 12, y: 8 }, CLOSET_AT = { x: 14, y: 5 };

/** 廊下からリビングへ出ようとした：ソファで寝るか */
export async function leakSofa(): Promise<void> {
  const s = G.state!;
  const left = leakDoorsLeft(s);
  const ok = await choose(t('leak.sofaTitle'), t(left ? 'leak.sofaText' : 'leak.sofaTextLast'), [
    { label: t('leak.sofaYes'), value: true, kind: left ? 'secondary' : 'primary' }, { label: t('leak.sofaNo'), value: false },
  ], { cancel: false });
  if (!ok || G.state !== s) return;
  await fade(true, 300, '');
  finishLeak(s);
  G.save();
  await play([tell(t('leak.s1')), hero(t('leak.s2'), 'think')]);
  toMorning();
}

/** 敷いてもらった布団を調べた */
export async function leakFuton(): Promise<boolean> {
  if (leakStage(G.state) !== 'in') { await G.ui.showInspect(t('leak.futon')); return false; }
  return choose(t('leak.futon'), t('leak.futonAsk'), [{ label: t('leak.futonYes'), value: true, kind: 'primary' }, { label: t('leak.futonNo'), value: false }], { cancel: false });
}

/** 寝る前の話：競技の話と異性の話の 2 本立て（どちらから始めるかは人による）→ その人だけの場面 → 朝へ */
export async function leakNightTalk(): Promise<void> {
  const s = G.state!;
  const n = leakOf(s)?.host;
  if (!n) return;
  const here = (): boolean => G.state === s;
  await fade(true, 280, '');
  // 途中で閉じた時は、話の始めから（友好度は同じ鍵で 2 度動かない）
  const l = leakOf(s)!;
  l.talk = 0; l.love = l.wary = undefined;
  await fade(false, 280);
  await withCg(CG.stay, async () => {
    await play([tell(t('leak.down', { name: shortName(s, n) }))]);
    const two = [matchTalk, loveTalk];
    for (const f of leakPerson(n)!.order === 'love' ? two.reverse() : two) { if (!here()) return; await f(n); }
    if (!here()) return;
    await play(say(n, 'q'));
    const ask = leakPerson(n)!.ask;
    const i = await choose(t('leak.title', { name: shortName(s, n) }), '', ask.map((a, k) => ({ label: lineText(a.label), value: k })));
    if (!here()) return;
    await play(say(n, i ? 'qBr' : 'qAr'));
    if (ask[i].friend) leakTalk(s, n, ask[i].friend > 0 ? 1 : -1, 'q');
    await play(say(n, 'bye'));
  });
  if (!here()) return;
  await fade(true, 300, '');
  finishLeak(s);
  recordCam(s, { kind: 'visit', a: 'hero', b: n });
  G.save();
  toMorning();
}
/** 自分の部屋（朝の始まりの場所）へ戻して、夜を終える */
function toMorning(): void {
  const s = G.state!;
  setNightGuest(s, null);
  placeIn(s, 'hero', homeOf(s, 'hero'));
  G.skipFree();
}

const title = (n: NpcId): string => t('leak.title', { name: shortName(G.state!, n) });
const mouth = (n: NpcId): string => t(`leak.mouth.${mouthLooks(G.state!, n)}`, { name: shortName(G.state!, n) });

/** その人が知っている、x についての話を 1 つ教えてくれる（主人公の知らない本当に持っている情報だけ） */
function shareInfo(n: NpcId, x: NpcId): StoryLine[] {
  const s = G.state!;
  const i = gossipOf(s, n, x);
  if (!i) return [];
  const text = inOwnWords(s, n, i);
  learn(s, 'hero', i.id, n, Math.min(0.9, s.actors[n].knows[i.id]?.conf ?? 0.6));
  return [tell(t('leak.gossip', { name: shortName(s, n) })), { speaker: n, text: `「${text}」`, expr: 'think' }, tell(t('leak.noted'))];
}

async function matchTalk(n: NpcId): Promise<void> {
  const s = G.state!;
  const list = playedWith(s, n);
  if (list.length) {
    await play(say(n, 'mA'));
    const p = await choose(title(n), t('leak.askMatch'), list.map((x) => ({ label: x.today ? t('leak.today', { match: lineText(MATCHES[x.id].name) }) : lineText(MATCHES[x.id].name), value: x })));
    const own = ownMatch(s, n, p);
    await play([...say(n, matchReply(p, n), { match: p.id, today: p.today }), ...(own ? say(n, own.key, { match: own.p.id, today: own.p.today }) : [])]);
  }
  const w = waryOf(s, n);
  if (!w || G.state !== s) return;
  await play(say(n, 'mF', { x: w }));
  const y = await choose<NpcId | null>(title(n), t('leak.askWary', { mouth: mouth(n) }), [
    ...waryChoices(s, n, w).map((x) => ({ label: shortName(s, x), value: x })), { label: t('leak.noName'), value: null },
  ]);
  if (y) { leakOf(s)!.wary = y; leakTalk(s, n, 1, 'wary'); }
  await play([...say(n, !y ? 'mDodge' : y === w ? 'mSame' : 'mOther', { x: w, y: y ?? undefined }), ...(y ? shareInfo(n, y) : [])]);
}

async function loveTalk(n: NpcId): Promise<void> {
  const s = G.state!;
  await play(say(n, 'lA'));
  type Pick = { k: 'now' | 'name'; x: NpcId } | { k: 'none' | 'hide' };
  const now = heroLoves(s);
  const pick = await choose<Pick>(title(n), t('leak.askLove', { mouth: mouth(n) }), [
    ...now.map((x) => ({ label: t('leak.loveNow', { name: shortName(s, x) }), value: { k: 'now', x } as Pick })),
    ...loveChoices(s).filter((x) => !now.includes(x)).slice(0, Math.max(0, 4 - now.length)).map((x) => ({ label: shortName(s, x), value: { k: 'name', x } as Pick })),
    ...(now.length ? [] : [{ label: t('leak.loveNone'), value: { k: 'none' } as Pick }]),
    { label: t('leak.loveHide'), value: { k: 'hide' } as Pick },
  ]);
  let clash = false;
  if (pick.k === 'name') {
    const x = pick.x;
    leakOf(s)!.love = x;
    clash = clashes(s, n, x);
    const taste = clash ? null : tasteFrom(s, n, x);
    await play([
      ...say(n, clash ? 'lClash' : 'lName', { x }),
      ...(clash ? [] : [...say(n, feelKey(s, x), { x }), ...(taste ? [tell(t('leak.taste', { x: shortName(s, x), item: taste }))] : []), ...shareInfo(n, x)]),
    ]);
    if (!clash) leakTalk(s, n, 1, 'love');
  } else await play(say(n, pick.k === 'now' ? 'lLover' : pick.k === 'none' ? 'lNone' : 'lHide', { x: pick.k === 'now' ? pick.x : undefined }));
  if (G.state !== s) return;
  // 聞き返す。同じ人が気になっていると分かった後は、もう一度は言わせない
  const h = heartTold(s, n);
  const same = clash && h.key === 'oCrush';
  if (!same) await play([hero(t('leak.back')), ...say(n, h.key, { x: h.x })]);
  if (learnHeart(s, n, h)) await play([tell(t('leak.noted'))]);
  if (h.key === 'oDodge') return;
  const item = h.x && h.key === 'oCrush' && !same ? tasteKnown(s, h.x) : null;
  const re = await choose<'pCheer' | 'pTease' | 'pQuiet' | 'tell'>(title(n), t('leak.askReply'), [
    ...(item ? [{ label: t('leak.tell', { x: shortName(s, h.x!) }), value: 'tell' as const }] : []),
    { label: t('leak.cheer'), value: 'pCheer' }, { label: t('leak.tease'), value: 'pTease' }, { label: t('leak.quiet'), value: 'pQuiet' },
  ]);
  const key = re === 'tell' ? 'pCheer' : re;
  await play([...(re === 'tell' ? [hero(t('leak.tellSay', { x: shortName(s, h.x!), item: item! }), 'smile')] : []), ...say(n, key)]);
  // からかわれて喜ぶか怒るかは、その人の返事の表情のとおり
  const face = leakPerson(n)!.lines[key]!.at(-1)!;
  const d = key === 'pCheer' ? 1 : ['smile', 'smirk'].includes(face) ? 1 : key === 'pTease' && ['anger', 'wary', 'sad'].includes(face) ? -1 : 0;
  if (d) leakTalk(s, n, d as 1 | -1, 'reply');
}

/** 翌朝、泊まった部屋（ソファ）で目を覚ます（game.ts の morning から。1 回だけ） */
export const leakWakeDue = (): boolean => { const s = G.state; const l = s && leakOf(s); return !!l && l.stage === 'done' && !l.woke && s!.day === l.day + 1; };
export async function leakWake(): Promise<void> {
  const s = G.state!;
  const l = leakOf(s)!;
  const h = l.host && s.actors[l.host]?.alive ? l.host : undefined;
  if (h) await withCg(CG.stay, () => play([tell(t('leak.wake', { name: shortName(s, h) })), ...say(h, 'morn'), tell(t('leak.fixed'))]));
  else await play([tell(t('leak.wakeSofa')), tell(t('leak.fixed'))]);
  l.woke = true;
  leakMorning(s);
  G.save();
}

