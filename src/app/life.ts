/**
 * 生活パートのイベントの流れ（第1弾）。決まりは core/life.ts、台詞は data/life.json。
 * - 冷蔵庫（リビングの飲料台）：品を選んで「ここで食べる」か「持っていく」
 * - 差し入れ：会話の「話をする」から（ui/talk.ts が giftMenu を呼ぶ）
 * - 夜の訪問：消灯後に生活棟の廊下へ出て、扉をノック（app/game.ts の knockAt から nightKnock）
 * - トイレ・シャワーのハプニング：異性用の扉で「それでも入る」（app/game.ts）と、中で居合わせた時（tick から checkMishap）
 * イベントの間は画面の層が時計を止める（playStory・choose はどちらも時計を止める層）。
 */
import { recordCam } from '../core/tvshow';
import { zukanSee } from './zukan';
import { G } from './game';
import { assetUrl } from '../assets/registry';
import { requestLines } from '../core/lifeScenes';
import { noteOutcome } from '../core/afterEvents';
import { aLine, nextFrag, nightMood } from '../core/aftermath';
import type { StoryLine } from './game';
import { t } from '../i18n/i18n';
import { lineText } from '../i18n/data';
import { Sound } from '../audio/audio';
import { choose, fade, toast } from '../ui/dom';
import { fridgeWindow, hasFridgeArt, itemIcon } from '../ui/fridge';
import { fridgeView } from '../world/furniture';
import { NPC_BY_ID, fillNames, type NpcId } from '../data/characters';
import { matchDayWord, shortName } from '../core/state';
import { notify } from '../core/bonds';
import { actorsIn, placeIn } from '../world/sim';
import { freezeCast, inCubicle, justEntered } from '../world/presence';
import { ROOMS } from '../world/maps';
import { genderOf } from '../world/access';
import { noteSource } from '../audio/voice';
import { homeOf, isPrivateRoom } from '../world/rooms';
import { sneakAllowed, sneakBuddyLines } from '../core/lifeLate';
import { inviteSneak } from './lifeLate';
import { jobMishapLine } from '../core/heroJob';
import { fleeToCubicle } from '../world/toilet';
import { fillWash } from '../core/washEvents';
import { KNOCK, LINGER_MS, dareOut, knockLines, knockUi, knockWhoAt, priorMeet, trustAsk, markStageOne, resolveKnock, resolveToilet, toiletKind, toiletLines, type KnockPick, type ToiletPick } from '../core/wcKnock';
import {
  LIFE, ITEMS, canGift, lovedItem, mishapAnswer, mishapGather, mishapOpen, lifeFriend, makeRequests, eatHint, eatText, finishNight, fridgeOf, giveItem, itemName, knownLovers, lifeOf, mishapTargets, nightLines, nightVerdict,
  nightRomance, refuseNight, takeFromFridge, type GatherKind, type ItemId, type MishapPick,
  buyItem, itemDef, shopItems, shopOf, type ShopKind,
} from '../core/life';

type Line = { s: string; t: string; e?: string };

export const fillLine = (str: string): string => {
  const raw = fillNames(lineText(str)).replace(/\{player\}/g, G.state?.hero.name ?? '');
  const out = G.state ? matchDayWord(G.state, raw) : raw;
  noteSource(out, str);
  return out;
};

export function toStory(lines: Line[]): StoryLine[] {
  return lines.map((l) => ({ speaker: l.s, text: fillLine(l.t), expr: l.e }));
}

/** 1 人の 1 行だけの台詞（表情つき） */
const say1 = (npc: NpcId, [text, expr]: [string, string]): StoryLine => ({ speaker: text.startsWith('（') ? 'narrator' : npc, text: fillLine(text), expr });

// ---------------- 冷蔵庫 ----------------

export async function openFridge(): Promise<void> {
  const s = G.state!;
  if (s.phase === 'curfew') { await G.ui.showInspect(t('life.fridgeNight')); return; }
  const f = fridgeOf(s);
  const l = lifeOf(s);
  const left = LIFE.fridgePerDay - f.taken;
  const head = [t('life.fridgeHead', { n: Math.max(0, left), max: LIFE.fridgePerDay }), l.bag.length ? t('life.bagNow', { items: l.bag.map((b) => itemName(b.id)).join('、') }) : ''].filter(Boolean).join('\n');
  const list = ITEMS.filter((i) => (f.stock[i.id] ?? 0) > 0);
  if (!list.length) { await G.ui.showInspect(t('life.fridgeEmpty')); return; }
  Sound.se('doorOpen', { volume: 0.4 });
  // 窓を開いている間は、リビングの冷蔵庫の扉を開いた絵にする（FieldScene が fridgeView を見る）
  fridgeView.open = true;
  let pick: ItemId | null;
  let how: 'eat' | 'keep' | null = null;
  try {
    if (hasFridgeArt()) {
      // UI 第8便：扉を開けて棚を見る窓（品の絵・数・大好きな人の印）
      // 値段は品ごとの札（ワゴンと同じ「1 メダル」）、残りの数は品の右の「×2」。見出しは今日あと何個かだけ（前の ❋ の並びはやめた。2026-12-18 本人）
      pick = await fridgeWindow({
        title: t('life.fridgeTitle'), head: t('life.fridgeLeft', { n: Math.max(0, left), max: LIFE.fridgePerDay }),
        bag: l.bag.length ? t('life.bagNow', { items: l.bag.map((b) => itemName(b.id)).join('、') }) : '',
        left: Math.max(0, left), max: LIFE.fridgePerDay, noTakes: true,
        slots: list.map((i) => ({ id: i.id, name: itemName(i.id), count: f.stock[i.id] ?? 0, price: LIFE.fridgePrice === 1 ? t('life.price1') : t('life.price', { n: LIFE.fridgePrice }), lovers: knownLovers(s, i.id).map((n) => shortName(s, n)) })),
      }) as ItemId | null;
    } else {
      pick = await choose<ItemId | null>(t('life.fridgeTitle'), head, [
        ...list.map((i) => {
          const lovers = knownLovers(s, i.id).map((n) => shortName(s, n));
          return { label: `${i.name}　×${f.stock[i.id]}`, value: i.id as ItemId | null, disabled: left <= 0, hint: lovers.length ? t('life.loversHint', { names: lovers.join(t('eng.listSep')) }) : undefined };
        }),
        { label: t('common.cancel'), value: null },
      ], { cancel: null });
    }
    if (pick) {
      how = await choose<'eat' | 'keep' | null>(itemName(pick), t('life.howText'), [
        { label: t('life.eat'), value: 'eat', kind: 'primary' },
        { label: t('life.keep'), value: 'keep', disabled: l.bag.length >= LIFE.bagMax, hint: l.bag.length >= LIFE.bagMax ? t('life.bagFull', { n: LIFE.bagMax }) : undefined },
        { label: t('common.cancel'), value: null },
      ], { cancel: null });
    }
  } finally {
    fridgeView.open = false;
  }
  if (!pick || !how) return;
  const r = takeFromFridge(s, pick, how === 'keep');
  if (r !== 'ok') { toast(t(`life.take.${r}`, { n: LIFE.bagMax }), 'info', 2600); return; }
  Sound.se('confirm');
  if (how === 'keep') {
    toast(t('life.kept', { item: itemName(pick) }), 'good', 2600);
    G.save();
    return;
  }
  // その場で食べる：近くにいる人が大好きなら、ひと言で好みが分かる
  await G.ui.showInspect(eatText(pick));
  const here = actorsIn(s, s.actors.hero.pos.room).map((a) => a.id).filter((id): id is NpcId => id !== 'hero' && s.actors[id].alive);
  const hint = eatHint(s, pick, here);
  if (hint) await G.ui.playStory([{ speaker: hint.npc, text: fillLine(hint.text), expr: 'smile' }]);
  G.save();
}

// ---------------- ワゴン・奈落棟の売店（2026-12-06） ----------------

/** ワゴン（生活棟のリビング）・看守の窓口（奈落棟）で品を買う。買った品は袋に入り、会話の「差し入れ」で渡せる */
export async function openShop(kind: ShopKind): Promise<void> {
  const s = G.state!;
  if (s.phase === 'curfew') { await G.ui.showInspect(t('life.shopNight')); return; }
  const sh = shopOf(s, kind);
  const l = lifeOf(s);
  const list = shopItems(kind).filter((i) => (sh.stock[i.id] ?? 0) > 0);
  if (!list.length) { await G.ui.showInspect(t(kind === 'wagon' ? 'life.wagonEmpty' : 'life.canteenEmpty')); return; }
  const left = kind === 'canteen' ? Math.max(0, LIFE.canteenPerDay - sh.taken) : list.length;
  const title = t(kind === 'wagon' ? 'life.wagonTitle' : 'life.canteenTitle');
  const head = kind === 'wagon' ? t('life.wagonHead') : t('life.canteenHead', { n: left, max: LIFE.canteenPerDay });
  const bag = l.bag.length ? t('life.bagNow', { items: l.bag.map((b) => itemName(b.id)).join('、') }) : '';
  const price = (id: ItemId) => t('life.price', { n: itemDef(id).price ?? 1 });
  if (kind === 'canteen') await G.ui.playStory([{ speaker: 'guard', text: t('life.canteenOpen') }]);
  Sound.se('select', { volume: 0.5 });
  let pick: ItemId | null;
  if (hasFridgeArt()) {
    pick = await fridgeWindow({
      title, head, bag, left, max: kind === 'canteen' ? LIFE.canteenPerDay : left, noTakes: kind === 'wagon',
      slots: list.map((i) => ({ id: i.id, name: itemName(i.id), count: 1, price: price(i.id), lovers: knownLovers(s, i.id).map((n) => shortName(s, n)) })),
    }) as ItemId | null;
  } else {
    pick = await choose<ItemId | null>(title, [head, bag].filter(Boolean).join('\n'), [
      ...list.map((i) => {
        const lovers = knownLovers(s, i.id).map((n) => shortName(s, n));
        return { label: `${itemName(i.id)}　${price(i.id)}`, value: i.id as ItemId | null, disabled: left <= 0, hint: lovers.length ? t('life.loversHint', { names: lovers.join(t('eng.listSep')) }) : undefined };
      }),
      { label: t('common.cancel'), value: null },
    ], { cancel: null });
  }
  if (!pick) return;
  const full = l.bag.length >= LIFE.bagMax;
  const poor = s.actors.hero.pieces < (itemDef(pick).price ?? 1);
  const ok = await choose<boolean>(itemName(pick), t('life.buyText', { price: price(pick) }), [
    { label: t('life.buyOk', { price: price(pick) }), value: true, kind: 'primary', disabled: full || poor, hint: full ? t('life.bagFull', { n: LIFE.bagMax }) : poor ? t('talk.notEnough') : undefined },
    { label: t('common.cancel'), value: false },
  ], { cancel: false });
  if (!ok) return;
  const r = buyItem(s, kind, pick);
  if (r !== 'ok') { toast(t(`life.take.${r}`, { n: LIFE.bagMax }), 'info', 2600); return; }
  Sound.se('confirm');
  toast(t('life.bought', { item: itemName(pick) }), 'good', 2600);
  G.save();
}

// ---------------- 差し入れ ----------------

/** 会話の中で差し入れを渡す。返すのは相手の台詞と表情（渡さなかったら null） */
export async function giftMenu(npc: NpcId): Promise<{ text: string; expr: string; item: ItemId } | null> {
  const s = G.state!;
  const l = lifeOf(s);
  if (!l.bag.length) return null;
  // 渡せる物が 1 つだけなら、そのまま渡す（ボタンに品の名前が出ている。giftLabel）。2 つ以上なら選ぶ
  const pick = l.bag.length === 1 ? l.bag[0].id as ItemId : await choose<ItemId | null>(t('life.giftTitle'), t('life.giftText', { name: shortName(s, npc) }), [
    ...l.bag.map((b) => ({ label: itemName(b.id), value: b.id as ItemId | null, icon: itemIcon(b.id) ?? undefined })),
    { label: t('common.cancel'), value: null },
  ], { cancel: null, pauses: false });
  if (!pick) return null;
  const r = giveItem(s, npc, pick);
  if (!r) return null;
  Sound.se(r.taste === 'love' || r.kept ? 'confirm' : 'select');
  G.save();
  // 奈落棟へ移る時に頼まれた品を届けた：お礼の台詞
  const thanks = r.kept ? requestLines(npc)?.thanks : undefined;
  if (thanks) return { text: fillLine(thanks), expr: 'smile', item: pick };
  return { text: fillLine(r.text), expr: r.expr, item: pick };
}
/** 「差し入れを渡す」のボタンの文字。渡せる物が 1 つだけなら、その名前を添える */
export function giftLabel(): string {
  const bag = lifeOf(G.state!).bag;
  return bag.length === 1 ? t('life.giftOne', { item: itemName(bag[0].id) }) : t('life.giftTalk');
}

// ---------------- 奈落棟の人への頼みごと ----------------

/** 結果発表の後、奈落棟へ移る仲のいい人が、翌日の集合で届けてほしい品を頼む（本人の案 2026-11-30） */
export async function prisonRequests(): Promise<void> {
  const s = G.state!;
  const asks = makeRequests(s);
  if (!asks.length) return;
  const lines: StoryLine[] = asks.map((a) => ({ speaker: a.npc, text: fillLine(lineText(requestLines(a.npc)?.ask ?? '').replace('{item}', itemName(a.item))), expr: 'normal' }));
  await G.ui.playStory(lines);
  for (const a of asks) zukanSee(`request:${a.npc}`);
  for (const a of asks) notify(s, { kind: 'gift', title: t('life.requestTitle'), text: t('life.requestNote', { name: shortName(s, a.npc), item: itemName(a.item) }), from: a.npc, people: [a.npc] });
  G.save();
}

// ---------------- 夜の訪問 ----------------

/** 消灯後に、生活棟の個室の扉を叩いた。入れてくれたら夜の話をして、朝を迎える */
export async function nightKnock(owner: NpcId, room: string, back = false): Promise<void> {
  const s = G.state!;
  // back：抜け出しから 2 人で戻ってきて、そのまま相手の部屋で話す（ノックも扉の前のやり取りも無い。app/lifeLate.ts）
  if (!back) {
    Sound.knock();
    await new Promise((r) => setTimeout(r, 900));
  }
  if (G.state !== s) return;
  const v = nightVerdict(s, owner);
  if (!v.ok) {
    if (v.why === 'done') { toast(t('life.nightDone'), 'info', 2600); return; }
    if (v.why === 'again') { toast(t('life.nightAgainNo', { name: shortName(s, owner) }), 'info', 2600); return; }
    await G.ui.playStory([say1(owner, refuseNight(s, owner))]);
    noteOutcome(s, owner, 'nightNo', 'nightNo');
    G.save();
    return;
  }
  // その日の出来事で、応対が変わる（core/aftermath.ts）。親しかった人が脱落した夜は「一人でいたい」と断られることもある
  const mood = nightMood(s, owner);
  if (mood?.kind === 'grief') {
    refuseNight(s, owner);
    await G.ui.playStory([{ speaker: owner, text: aLine('nv.grief', owner), expr: 'sad' }]);
    G.save();
    return;
  }
  const n = nightLines(owner);
  // 扉の前のやり取り（「扉が開いて…」「入って」まで）は、廊下にいるうちに見せる。部屋へ入るのはその後
  // （前は先に部屋へ入ってから「扉が少しだけ開いて」と出ていた。2026-12-02 本人の指摘）
  const door = v.story ? Math.min(v.story.door ?? 0, v.story.pre.length) : 0;
  if (v.story && door && !back) await G.ui.playStory(toStory(v.story.pre.slice(0, door)));
  // 部屋へ入る（扉の前から、相手の部屋の中へ）
  await fade(true, 260, '');
  placeIn(s, 'hero', room);
  await fade(false, 260);
  // 迎える台詞が先、差し入れは自分で選ぶ（2026-12-23 本人「ショートケーキの台詞が先に出る。迎える台詞を最初にし、差し入れを渡すを選べるように」）。
  // 扉の前で迎えられた時はもう済んでいる。初めての訪問で扉の場面が無い話は、話の最初の一言が迎える台詞になる
  const visited = n.stories.some((x) => s.seen.includes(x.id));
  let used = door;
  if (!back && !v.story) await G.ui.playStory([say1(owner, n.again)]);
  else if (!back && v.story && !v.story.pre.slice(0, door).some((x) => x.s === owner)) {
    if (visited) await G.ui.playStory([say1(owner, n.again)]);
    else {
      used = Math.max(door, v.story.pre.findIndex((x) => x.s === owner) + 1);
      await G.ui.playStory(toStory(v.story.pre.slice(door, used)));
    }
  }
  if (G.state !== s) return;
  const lines: StoryLine[] = [];
  // 出来事に応じた入り方：助けてもらった夜は礼を、約束を破られた夜は理由を聞く。身の上は出来事をきっかけに少しずつ
  // 身の上のかけら：礼・問いただしの夜、または残りが少なくなって不安な夜だけ（毎晩は明かさない）。いつもの夜の話の後に
  const deep = !!mood && (mood.kind !== 'anxious' || Object.values(s.actors).filter((a) => a.alive).length <= 6);
  const frag = deep ? nextFrag(s, owner) : null;
  if (mood?.kind === 'thanks') { lines.push({ speaker: owner, text: fillLine(aLine('nv.thanks', owner)), expr: 'smile' }); lifeFriend(s, owner, 2, `nightThanks:d${s.day}`); }
  if (mood?.kind === 'askWhy') lines.push({ speaker: 'narrator', text: t('after.night.askWhy', { name: shortName(s, owner) }) }, { speaker: owner, text: aLine('nv.askWhy', owner), expr: 'sad' });
  if (lines.length) await G.ui.playStory(lines);
  // 話す・差し入れを渡す（1 回の訪問で 1 回）・抜け出しに誘う（2 日目から。2026-12-03 本人「個室で誘ってからがスタート」。来てくれたら、夜の話はせずに 2 人で廊下へ）
  let fav = v.fav;
  let sneak = !back && sneakAllowed(s) && !!sneakBuddyLines(owner);
  for (;;) {
    if (G.state !== s) return;
    const gift = canGift(s, owner);
    if (!gift && !sneak) break;
    const what = await choose<'talk' | 'gift' | 'sneak'>(t('life.nightTitle', { name: shortName(s, owner) }), t('late.roomAsk', { name: shortName(s, owner) }), [
      { label: t('late.roomTalk'), value: 'talk', kind: 'primary' },
      ...(gift ? [{ label: giftLabel(), value: 'gift' as const }] : []),
      ...(sneak ? [{ label: t('late.roomSneak'), value: 'sneak' as const }] : []),
    ], { cancel: 'talk' });
    if (what === 'talk') break;
    if (what === 'sneak') {
      if (await inviteSneak(owner)) return;
      sneak = false;
      continue;
    }
    const g = await giftMenu(owner);
    if (!g) continue;
    fav = lifeOf(s).gifted[`${s.day}:${owner}`] === 'love';
    // 夜だけの喜び方（n.fav）は、いちばんの好物の名前を言う台詞なので、その品の時だけ
    await G.ui.playStory([fav && g.item === lovedItem(owner) ? say1(owner, n.fav) : { speaker: owner, text: g.text, expr: g.expr }]);
  }
  let pick: { friend?: number; respect?: number; flag?: string } | undefined;
  /** 身の上のかけら：ぽつりと漏らした一言と、それを受け止める間（言いっぱなしで終わらせない） */
  const fragLines = (): StoryLine[] => (frag ? [
    { speaker: owner, text: fillLine(frag), expr: 'think' },
    { speaker: 'narrator', text: t('life.nightFragAfter', { name: shortName(s, owner) }) },
  ] : []);
  if (v.story) {
    // 一番深い夜の話（家族や過去の打ち明け話）は、立ち絵ではなく一枚絵で見せる（2026-12-02 本人「作る」、人物担当の納品）。
    // 扉の前のやり取りは廊下で済んでいるので、一枚絵は部屋に入った後の話から
    const cg = cgFor(owner, v.story);
    const hideCg = cg ? G.ui.showCg(cg) : null;
    try {
      const pre = toStory(v.story.pre.slice(used));
      if (pre.length) await G.ui.playStory(pre, { cg: !!cg });
      const opt = await choose(t('life.nightTitle', { name: shortName(s, owner) }), fillLine(v.story.q), v.story.options.map((o, i) => ({ label: fillLine(o.label), value: i, kind: 'secondary' as const })), {});
      const o = v.story.options[opt];
      pick = { friend: o.friend, respect: o.respect, flag: o.flag };
      // 身の上のかけらは「お帰りなさい」より前に（前は別れの言葉の後に重い一言が出て、そのまま朝になっていた。2026-12-05 本人の実機指摘）
      await G.ui.playStory([...toStory(o.lines), ...fragLines(), ...toStory(v.story.post), ...toStory(nightRomance(s, owner, v.story))], { cg: !!cg });
    } finally {
      hideCg?.();
    }
  } else {
    await G.ui.playStory([...fragLines(), { speaker: 'narrator', text: t('life.nightAgainEnd') }]);
  }
  const tail: StoryLine[] = [];
  // 翌日の再会が不安な夜：また話したいと伝えてくる
  if (mood?.kind === 'anxious') tail.push({ speaker: owner, text: aLine('nv.anxious', owner), expr: 'smile' });
  if (tail.length) await G.ui.playStory(tail);
  finishNight(s, owner, v.story, fav, pick);
  // 廊下の固定カメラに、夜に部屋を訪ねたところが映る（翌朝の番組。2026-12-10）
  recordCam(s, { kind: 'visit', a: 'hero', b: owner });
  G.save();
  // 自分の部屋へ戻って眠る（翌朝）。黙って飛ばさず、戻って眠ったことを一言で見せる（2026-12-05 本人「強制的に部屋に戻り朝になった」）
  await G.ui.playStory([{ speaker: 'narrator', text: t('life.nightBackToBed', { name: shortName(s, owner) }) }]);
  await fade(true, 300, '');
  placeIn(s, 'hero', homeOf(s, 'hero'));
  await fade(false, 200);
  G.skipFree();
}

/** 夜の話の一枚絵（その人の最後の話だけ。public/assets/cg/night/<id>）。絵が無ければ null */
export function cgFor(npc: NpcId, story: { id: string }): string | null {
  const all = nightLines(npc).stories;
  return all[all.length - 1]?.id === story.id ? assetUrl(`cg/night/${npc}`) : null;
}

/** 消灯後に廊下へ出られるか（生活棟の個室で寝起きしている時だけ。奈落棟は房から出られない） */
export function nightOutAllowed(): boolean {
  const s = G.state;
  if (!s || s.phase !== 'curfew') return false;
  const home = homeOf(s, 'hero');
  return isPrivateRoom(home) && ROOMS[home]?.area === 'living' && lifeOf(s).nightDay !== s.day;
}

// ---------------- トイレ・シャワーのハプニング ----------------

let mishapBusy = false;

/** 前室の外（男女共通の前室）へ出る */
async function stepOut(room: string): Promise<void> {
  const out = ROOMS[room]?.doors[0]?.to;
  await fade(true, 200, '');
  if (out) placeIn(G.state!, 'hero', out);
  await fade(false, 200);
}

/**
 * 異性用の部屋で、使用中の個室の扉の前に立つと、行動ボタンが「ノック」になる（2026-12-06 本人の実機「前室イベントは前室に入ると起きる、
 * もう 1 段階上の個室のイベントは個室のドアを叩くコマンドを出して、押したらイベント発生。差が分かりづらかった」）。
 * 前は部屋に入っただけで扉ごしの声（1 段目）が始まり、もう一度入るとノックを選ぶ形で、入った時の鉢合わせとの違いが分かりにくかった。
 * ノックできるのは、ノックの台詞のある人が個室の中（閉めて使用中）にいて、その日その部屋でまだノックしていない時。
 */
export function cubicleKnockWho(room: string, cubicle: string): NpcId | null {
  const s = G.state;
  return !s || mishapBusy ? null : knockWhoAt(s, room, cubicle);
}

/** 個室の扉をノックした（行動ボタン。app/game.ts の個室を調べた時）。扉は開かない */
export async function knockScene(n: NpcId, room: string): Promise<void> {
  const s = G.state!;
  // 前に鉢合わせ・扉ごしの声があったか。無ければ「さっき」に触れない言い方（core/wcKnock.ts の fresh）
  const prior = priorMeet(s, room, n);
  const U = knockUi(prior);
  const nm = shortName(s, n);
  mishapBusy = true;
  try {
    const shower = /shower/.test(room);
    markStageOne(s, room, n);
    // トイレは人によって分ける（繊細な人＝心配してノック、芯の強い人＝人目のない場所で内密の話）。扉の前に立つと中の様子が聞こえる
    const TL = shower ? null : toiletLines(s, n, prior);
    if (TL) await G.ui.playStory([{ speaker: 'narrator', text: TL.hear }]);
    Sound.knock();
    if (TL) { await toiletKnock(n, room, TL, U); return; }
    const L = knockLines(s, n, shower, prior);
    await G.ui.playStory([{ speaker: 'narrator', text: U.knocked }, { speaker: n, text: shower ? L.open_s : L.open, expr: 'surprise' }]);
    const pick = await choose<KnockPick>(nm, U.afterQ, [
      { label: U.sorry, value: 'sorry', kind: 'secondary' },
      { label: U.talk, value: 'talk', kind: 'secondary' },
      { label: U.joke, value: 'joke', kind: 'secondary' },
    ], { cancel: 'sorry' });
    const d = resolveKnock(s, room, n, pick);
    await G.ui.playStory([
      { speaker: 'hero', text: U[`${pick}Line`] },
      { speaker: n, text: fillWash(s, L[pick], {}, n), expr: d > 0 ? 'smile' : 'wary' },
      { speaker: 'narrator', text: dareOut(s, n, shower, pick) ? U.dareOut : U.end },
    ]);
    await stepOut(room);
    G.save();
  } finally {
    mishapBusy = false;
  }
}

/** トイレのノックの続き（core/wcKnock.ts の toilet。2026-12-05 本人「人によって分ける」） */
async function toiletKnock(n: NpcId, room: string, TL: NonNullable<ReturnType<typeof toiletLines>>, U: Record<string, string>): Promise<void> {
  const s = G.state!;
  const nm = shortName(s, n);
  const worry = toiletKind(n) === 'worry';
  const second = trustAsk(s, n);
  await G.ui.playStory([{ speaker: 'narrator', text: worry ? U.w_knock : U.s_knock }, { speaker: n, text: fillWash(s, TL.open, {}, n), expr: worry ? 'sad' : 'normal' }]);
  const opts: { label: string; value: ToiletPick; kind: 'secondary' }[] = worry
    ? [{ label: U.w_ask, value: 'ask', kind: 'secondary' }, { label: U.w_pretend, value: 'pretend', kind: 'secondary' }, { label: U.w_stay, value: 'stay', kind: 'secondary' }]
    : [{ label: second ? U.s_ask2 : U.s_ask, value: 'ask', kind: 'secondary' }, { label: U.s_ally, value: 'ally', kind: 'secondary' }, { label: U.s_drop, value: 'drop', kind: 'secondary' }];
  const pick = await choose<ToiletPick>(nm, U.afterQ, opts, { cancel: worry ? 'pretend' : 'drop' });
  const r = resolveToilet(s, room, n, pick);
  const heroLine = worry ? U[`w_${pick}Line`] : U[pick === 'ask' && second ? 's_ask2Line' : `s_${pick}Line`];
  const reply = fillWash(s, TL[r.key], {}, n).replace(/\{t\}/g, r.t ? shortName(s, r.t) : '');
  const story: StoryLine[] = [
    worry && pick === 'stay' ? { speaker: 'narrator', text: heroLine } : { speaker: 'hero', text: heroLine },
    { speaker: n, text: reply, expr: worry ? (pick === 'pretend' ? 'normal' : 'smile') : r.d > 0 ? 'smile' : 'normal' },
  ];
  if (r.noted) story.push({ speaker: 'narrator', text: U.s_noted });
  story.push({ speaker: 'narrator', text: worry ? U.w_end : U.s_end });
  await G.ui.playStory(story);
  await stepOut(room);
  G.save();
}

/**
 * 主人公が異性用の部屋にいる時、その性別の人が居合わせたら反応のイベント（1 人ずつ、最大 2 人）。
 * 終わったら前室へ追い出される。tick から毎フレーム呼ばれる（何もなければすぐ返る）。
 */
export function checkMishap(): void {
  const s = G.state;
  if (!s || mishapBusy) return;
  const room = s.actors.hero.pos.room;
  const def = ROOMS[room];
  if (!def?.gender || def.gender === genderOf(s, 'hero')) return;
  const present = actorsIn(s, room).map((a) => a.id).filter((id): id is NpcId => id !== 'hero' && s.actors[id].alive && NPC_BY_ID[id as NpcId]?.gender === def.gender);
  // 個室にこもっている人には、入っただけでは何も起きない。扉の前に立って「ノック」を押すと個室の出来事（cubicleKnockWho・knockScene）。
  // 入った時に起きるのは、部屋の中（個室の外）に居合わせた人との鉢合わせだけ（2026-12-06 本人）
  // 個室の出入りの途中の人（扉の奥にいる・扉を開けて出てくる途中）も、まだ鉢合わせない（2026-12-18 本人「ありえない状態で」）。
  // 扉を通った直後・1 歩の途中の人は、立ち止まってから
  const who = mishapTargets(s, room, present.filter((n) => !inCubicle(s, n) && !s.actors[n].step && !justEntered(s, n))).slice(0, 2);
  if (!who.length) return;
  mishapBusy = true;
  // 話の間は、相手をその場に留める（逃げ込む時は外す）
  freezeCast(who, true);
  const held = new Set(who);
  void (async () => {
    try {
      const shower = /shower/.test(room);
      Sound.se('notice');
      let gather: { by: NpcId; kind: GatherKind } | null = null;
      for (const n of who) {
        // 相手の最初の一言 → 主人公の 3 択 → 選んだものに合った返事（本人の依頼 2026-12-02：一方的に話されるだけにしない）
        const o = mishapOpen(s, room, n, shower);
        // 特別な職業の主人公：その人との 1 回目だけ、職業を踏まえた一言を先に（トイレ・シャワー共通）
        const jm = o.scene.endsWith('1') ? jobMishapLine(s, n) : null;
        await G.ui.playStory(toStory(jm ? [{ s: n, t: jm, e: o.lines.find((l) => l.s === n)?.e ?? 'surprise' }, ...o.lines] : o.lines));
        const pick = await choose<MishapPick>(shortName(s, n), t('life.mishapAsk'), [
          { label: t('life.mishapPick.sorry'), value: 'sorry' },
          { label: t('life.mishapPick.excuse'), value: 'excuse' },
          { label: t('life.mishapPick.joke'), value: 'joke' },
        ], { cancel: 'excuse' });
        const r = mishapAnswer(s, room, n, o.scene, present, pick);
        await G.ui.playStory(toStory(r.lines));
        if (r.gather) gather = { by: n, kind: r.gather };
        // 気まずくて個室に逃げ込む（しばらくこもる）。もう一度来ればノックできる。説教に人を集めた人は除く
        else if (KNOCK.people[n]) {
          freezeCast([n], false);
          held.delete(n);
          markStageOne(s, room, n);
          fleeToCubicle(s, n, LINGER_MS);
          await G.ui.playStory([{ speaker: 'narrator', text: KNOCK.ui.flee.replace('{a}', shortName(s, n)) }]);
        }
      }
      // 前室へ出される
      const out = def.doors[0]?.to;
      await fade(true, 200, '');
      if (out) placeIn(s, 'hero', out);
      await fade(false, 200);
      toast(t('life.mishapOut'), 'bad', 2600);
      // 集合の説教：同じ棟の男性が並ばされる（立ち絵の会話）
      if (gather) {
        const g = mishapGather(s, gather.by, gather.kind);
        await G.ui.playStory([{ speaker: 'narrator', text: t(g.lined.length ? 'life.gatherIntro' : 'life.gatherAlone', { name: shortName(s, gather.by) }) }, ...toStory(g.lines)]);
        if (g.lined.length) toast(t('life.gatherBlame'), 'bad', 2600);
      }
      G.save();
    } finally {
      freezeCast([...held], false);
      mishapBusy = false;
    }
  })();
}
