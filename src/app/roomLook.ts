/**
 * 個室の私物・クローゼットを調べる流れと、消灯後に入れてもらった部屋を歩ける時間（2026-12-23 本人の依頼）。
 * 決まりは core/roomLook.ts、入浴と着替えは core/heroBath.ts。文は data/room_look.json・locales の room_look.json。
 * - 調べると主人公の一言 → 部屋の主がその場で返す（1 つ目は軽く、2 つ目で止められ、3 つ目で会話へ）。
 * - 夜の訪問は、部屋に入ってから自由に歩ける。主に話しかけるか 3 つ目を調べると夜の話（app/life.ts の nightTalk）。
 * - 左上の案内：入浴の時間の「個室へ戻る → 着替えを取る → シャワー」と、夜の訪問の「話しかけると夜の話」。
 */
import { G } from './game';
import type { NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { shortName } from '../core/state';
import { bathGuideLong, bathStep, heroHasNightwear, openOwnCloset } from '../core/heroBath';
import { DESK_ITEMS, heroLook, lookLearn, lookPerson, lookReply, nightGuestOf, setNightGuest, type LookItem } from '../core/roomLook';
import { refuseNight } from '../core/life';
import { homeOf, isPrivateRoom, ownerOfRoom } from '../world/rooms';
import { NIGHT_HALL } from '../world/access';
import { ROOMS, type DoorDef } from '../world/maps';
import { placeIn } from '../world/sim';
import { engaged, freezeCast, inCubicle } from '../world/presence';
import { anyModal, choose, confirmDialog, fade, h, toast } from '../ui/dom';
import { fxPop } from '../ui/art';
import { Sound } from '../audio/audio';
import { fillLine, nightTalk } from './life';
import { faceEach, wearFace } from './washReact';
import { leakGuide, leakNightTalk } from './leakNight';
import { leakActive, leakStage } from '../core/leakNight';

/** 調べた物の id（world/maps.ts の bedroom）→ 種類。机は上の物を選ぶ */
const kindOf = (id: string): 'bag' | 'desk' | 'bed' | 'closet' | null => (/^(bag|desk|bed|closet)_/.exec(id)?.[1] as 'bag' | 'desk' | 'bed' | 'closet' | undefined) ?? null;

/** 個室の物を調べた（game.ts の inspect から）。ここで扱ったら true */
export async function inspectBedroom(id: string): Promise<boolean> {
  const s = G.state!;
  const room = s.actors.hero.pos.room;
  const kind = kindOf(id);
  if (!kind || !isPrivateRoom(room)) return false;
  const owner = ownerOfRoom(s, room);
  if (owner === 'hero') {
    if (kind === 'bag') { await G.ui.showInspect(t('look.ownBag')); return true; }
    if (kind === 'closet') { await ownCloset(); return true; }
    return false; // 机の見取り図・寝台で休む（これまでどおり）
  }
  const npc = owner as NpcId | null;
  if (!npc || !lookPerson(npc)) return false;
  if (G.heroBusy) return true;
  const a = s.actors[npc];
  // 主が部屋を出ている間は触らない（留守の物色はしない。2026-12-23 本人の訂正）
  if (a.pos.room !== room || inCubicle(s, npc)) { await G.ui.showInspect(t('look.away', { name: shortName(s, npc) })); return true; }
  G.heroBusy = true;
  // 話の間、主をその場に留める。歩きかけの 1 マスは歩き切る
  const held = !engaged(npc, s);
  if (held) freezeCast([npc], true);
  let next: 'talk' | null = null;
  try {
    const item = await pickItem(kind, npc);
    if (item) next = await lookAt(npc, item);
  } finally {
    G.heroBusy = false;
    if (held) freezeCast([npc], false);
  }
  if (next && G.state === s) await startTalk(npc);
  return true;
}

/** 机は、上の 3 つから選ぶ。ほかはその物 */
async function pickItem(kind: 'bag' | 'desk' | 'bed' | 'closet', npc: NpcId): Promise<LookItem | null> {
  if (kind !== 'desk') return kind;
  const p = lookPerson(npc)!;
  return choose<LookItem | null>(t('look.deskTitle', { name: shortName(G.state!, npc) }), t('look.deskText'), [
    ...DESK_ITEMS.map((x) => ({ label: lineText(p.items[x].name), value: x as LookItem | null })),
    { label: t('look.stop'), value: null },
  ], { cancel: null });
}

async function lookAt(npc: NpcId, item: LookItem): Promise<'talk' | null> {
  const s = G.state!;
  await G.ui.playStory([{ speaker: 'hero', text: fillLine(heroLook(s, npc, item)), expr: 'normal' }]);
  if (G.state !== s) return null;
  if (lookLearn(s, npc, item)) {
    fxPop('discovery', t('fx.discovery'));
    toast(t('toast.noted'), 'good');
  }
  faceEach(s, npc);
  const r = lookReply(s, npc, item);
  await G.ui.playStory([r.text === null
    ? { speaker: 'narrator', text: t('look.used', { name: shortName(s, npc) }) }
    : { speaker: npc, text: fillLine(r.text), expr: wearFace(s, npc, r.expr) }], { plainHk: true });
  G.save();
  return r.step === 'end' ? 'talk' : null;
}

/** 主との会話へ：夜の訪問なら夜の話、昼はふだんの会話 */
async function startTalk(npc: NpcId): Promise<void> {
  const s = G.state!;
  if (nightGuestOf(s) === npc) { await nightVisitTalk(); return; }
  await G.ui.talkTo(npc, {});
}

// ---------------- 自分の個室のクローゼット ----------------

async function ownCloset(): Promise<void> {
  const s = G.state!;
  if (s.actors.hero.house === 'prison') return;
  const r = openOwnCloset(s);
  if (r === 'change') {
    // 着替えを持たずに浴びてきた：ここで着替える
    G.heroBusy = true;
    try {
      await fade(true, 220, '');
      Sound.se('page');
      await fade(false, 260);
    } finally { G.heroBusy = false; }
  }
  await G.ui.showInspect(t(`look.closet.${r}`));
  if (r === 'take' || r === 'change') G.save();
}

/** シャワー室の前まで来て、着替えを忘れたことに気づく（1 晩に 1 回。止めはしない） */
function forgotTick(): void {
  const s = G.state!;
  const step = bathStep(s);
  const room = s.actors.hero.pos.room;
  const k = `heroNwMiss:${s.day}`;
  if (room !== 'shower_vestibule' || step !== 'room' || heroHasNightwear(s) || s.flags[k] || G.heroBusy || anyModal() || s.actors.hero.step) return;
  s.flags[k] = 1;
  void G.ui.playStory([{ speaker: 'hero', text: t('look.forgot'), expr: 'normal' }, { speaker: 'hero', text: t('look.forgot2'), expr: 'normal' }]);
}

// ---------------- 夜の訪問（部屋の中を歩ける） ----------------

/** 入れてもらった部屋を歩いている間か（NPC から話しかけない・扉は「部屋を出る」の確認になる） */
export const nightVisiting = (): boolean => !!nightGuestOf(G.state);

/** 訪問の間、主をその場に留める（読み込み直した時も。1 人だけ） */
let heldOwner: NpcId | null = null;
function hold(n: NpcId | null): void {
  if (heldOwner === n) return;
  if (heldOwner) freezeCast([heldOwner], false);
  if (n) freezeCast([n], true);
  heldOwner = n;
}

/** 入れてもらった直後（app/life.ts の nightKnock から）。扉のそばに立ち、主は部屋の真ん中で待つ */
export function beginNightVisit(owner: NpcId, room: string, story = ''): void {
  const s = G.state!;
  const d = ROOMS[room].doors[0].tiles[0];
  placeIn(s, 'hero', room, { x: d.x, y: d.y - 1 });
  s.actors.hero.pos.dir = 'up';
  const spot = ROOMS[room].spots[0];
  const a = s.actors[owner];
  a.goal = undefined; a.path = []; a.route = []; a.step = undefined;
  placeIn(s, owner, room, spot);
  a.pos.dir = 'down';
  setNightGuest(s, owner, story);
  hold(owner);
  G.doorHold = true;
}

/** 話の始まりの文に合う場所（机・寝台・窓辺・部屋の真ん中）と、主人公の立つ所。少し時間がたったことを暗転で見せる */
export async function settleIn(owner: NpcId, opening: string): Promise<void> {
  const s = G.state!;
  const room = s.actors.hero.pos.room;
  const [ox, oy, od, hx, hy, hd] = /ベッド|枕|毛布/.test(opening) ? [5, 6, 'right', 7, 6, 'left'] as const
    : /机|ノート|便せん|手帳|地図|帳簿/.test(opening) ? [15, 6, 'down', 13, 6, 'right'] as const
      : /窓/.test(opening) ? [10, 4, 'down', 10, 6, 'up'] as const
        : [10, 7, 'right', 12, 7, 'left'] as const;
  await fade(true, 280, t('look.after'));
  await new Promise((r) => setTimeout(r, 350));
  if (G.state !== s) return;
  placeIn(s, owner, room, { x: ox, y: oy });
  placeIn(s, 'hero', room, { x: hx, y: hy });
  s.actors[owner].pos.dir = od;
  s.actors.hero.pos.dir = hd;
  await fade(false, 280);
}

/** 主に話しかけた・3 つ目を調べた：夜の話へ（そのまま朝まで） */
export async function nightVisitTalk(): Promise<void> {
  const s = G.state!;
  const owner = nightGuestOf(s);
  if (!owner || G.heroBusy) return;
  G.heroBusy = true;
  faceEach(s, owner);
  try {
    if (leakStage(s) === 'in') await leakNightTalk(); else await nightTalk(owner);
  } finally {
    if (!nightGuestOf(G.state)) hold(null);
    G.heroBusy = false;
  }
}

/** 話をせずに出ようとした：確かめてから廊下へ。その夜はもう入れてもらえない */
export async function nightVisitLeave(d: DoorDef): Promise<void> {
  const s = G.state!;
  const owner = nightGuestOf(s);
  if (!owner || G.heroBusy) return;
  // 水漏れの夜は、ほかに寝る所がない
  if (leakStage(s) === 'in') { G.doorHold = true; toast(t('leak.stayIn'), 'info', 2600); return; }
  G.heroBusy = true;
  G.doorHold = true;
  try {
    const name = shortName(s, owner);
    const ok = await confirmDialog(t('look.leaveTitle'), t('look.leaveText', { name }), { ok: t('look.leaveOk'), cancel: t('look.leaveNo') });
    G.doorHold = true;
    if (!ok || G.state !== s) return;
    refuseNight(s, owner);
    setNightGuest(s, null);
    hold(null);
    Sound.se('doorOpen');
    await fade(true, 200, '');
    const back = ROOMS[NIGHT_HALL].doors.find((x) => x.to === s.actors.hero.pos.room);
    placeIn(s, 'hero', d.to, back?.tiles[0]);
    await fade(false, 240);
    G.save();
  } finally {
    G.heroBusy = false;
  }
}

// ---------------- 左上の案内 ----------------

let el: HTMLElement | null = null;
let shown = '';

function guideText(): string {
  const s = G.state;
  if (!s || !G.inFreePhase() || !G.fieldVisible || G.hall || G.strategy || G.gather || G.merge || G.cutscene || anyModal()) return '';
  if (leakActive(s)) return leakGuide();
  const guest = nightGuestOf(s);
  if (guest) return s.actors.hero.pos.room === homeOf(s, guest) ? t('look.guide.visit', { name: shortName(s, guest) }) : '';
  const step = bathStep(s);
  if (!step) return '';
  return t(bathGuideLong(s) ? `look.guide.${step}` : `look.guide.short.${step}`);
}

/** 毎コマ（game.ts の tick） */
export function roomLookTick(): void {
  const s = G.state;
  if (s) {
    const guest = nightGuestOf(s);
    const here = !!guest && s.actors.hero.pos.room === homeOf(s, guest);
    if (guest && !here && !G.heroBusy) setNightGuest(s, null);
    if (!G.heroBusy) hold(here ? guest : null);
    forgotTick();
  }
}

/** 左上の 1 行。時計が止まっている間も呼ぶ（画面が開いたら消す） */
export function roomLookGuide(): void {
  const text = guideText();
  if (text === shown && (!text || el?.isConnected)) return;
  shown = text;
  el?.remove();
  el = null;
  if (!text) return;
  el = h('div', { class: 'life-guide' }, text);
  (document.getElementById('ui') ?? document.body).append(el);
}
