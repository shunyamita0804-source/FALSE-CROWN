/**
 * 奈落棟の脱獄の画面と流れ（決まりと計算は story/escape.ts、2026-12-21 本人の案）。
 * - 足りない物がある所では、答えを書かずに「何か○○な物があれば」とだけ示す（12-21 本人「初見では難しいので補足を」）。
 * - メダルをすべて没収されうる行動（本物の鍵の持ち出し・見張りを打ち明ける・布なしで削る）の前には、確かめる窓を出す。
 */
import { G, type StoryLine } from './game';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, confirmDialog, h, toast } from '../ui/dom';
import { assetUrl } from '../assets/registry';
import { shortName } from '../core/state';
import type { GameState } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { releaseSeat } from '../world/seats';
import { CELLS } from '../world/cells';
import {
  ESC, ESC_ITEM, clothTaken, copyKey, escItemName, isEscRoom, copyKeysHeld, craftKeys, craftLacks, cellOccupant, confiscate, digBlock, digOnce, digToday, escItemArt, fishKey, hangCloth,
  hasItem, heroInCellOne, holeCovered, holeStage, holeWayOpen, lookoutCandidates, lookoutOf, lookoutVerdict, LOOKOUT_SPOT, mateAgrees, mateOf, moldsOf,
  openGuardDoor, pickOnce, picked, realKey, returnReal, rollCall, sealHole, setLookout, setMate, sharedTonight, shareWithMate, steal, stealable, stolenTotal,
  takeCloth, takeMold, takeReal, underOwner, unlockGate, cellIdOf, escExpr, escLines, type ClothSpot, type EscLineKey, type EscMorning,
} from '../story/escape';

const N = (text: string): StoryLine => ({ speaker: 'narrator', text });
const say = (lines: string[]) => G.ui.playStory(lines.map(N));
const nm = (id: CharId) => shortName(G.state!, id);
/** 地の文（前）→ その人の台詞（1 箱 1 文）→ 地の文（後） */
const talk = (who: NpcId, key: EscLineKey, before: string[] = [], after: string[] = []) =>
  G.ui.playStory([...before.map(N), ...escLines(who, key).map((text): StoryLine => ({ speaker: who, text, expr: escExpr(key) })), ...after.map(N)]);

/** 手に入れた物を、絵つきで見せる */
async function got(id: string): Promise<void> {
  Sound.se('confirm');
  const art = escItemArt(id);
  const url = art ? assetUrl(art) : null;
  const body = h('div', { style: 'display:flex;align-items:center;gap:14px' }, url ? h('img', { src: url, style: 'width:88px;height:88px;object-fit:contain' }) : null, h('div', null, t('esc.got', { name: escItemName(id) })));
  await choose('', body, [{ label: t('esc.ok'), value: true }]);
}

/** 旗を今の状態に合わせる（穴の扉・格子の調べる印・縦穴の扉。描き直しは FieldScene が旗を見て行う） */
export function escSync(s: GameState): void {
  s.flags.escHoleWay = holeWayOpen(s);
  s.flags.escGateUi = s.phase === 'curfew' && s.actors.hero.house === 'prison' && copyKeysHeld(s).length > 0;
  const mate = mateOf(s);
  // 縦穴は相方の肩を借りて登る：相方が一緒に抜け道まで来ている間だけ（相方が後から付いて登れるよう、上の床下にいる間も開けておく）
  s.flags.escShaftWay = !!mate && s.actors[mate].goal?.note === 'escMate' && isEscRoom(s.actors[mate].pos.room) && isEscRoom(s.actors.hero.pos.room);
}

// ---------------- 調べる ----------------

/** 脱獄の調べる所。扱ったら true */
export async function escInspect(event: string): Promise<boolean> {
  const s = G.state!;
  switch (event) {
    case 'drain_look': await drain(s); return true;
    case 'esc_guard_door': await guardDoor(s); return true;
    case 'esc_candle': await candle(s); return true;
    case 'esc_cloth': await cloth(s, 'screen'); return true;
    case 'esc_cloth_left': await cloth(s, 'left'); return true;
    case 'esc_cloth_right': await cloth(s, 'right'); return true;
    case 'esc_wall': await wall(s); return true;
    case 'esc_gap_dead': await say([t('esc.gap.dead')]); return true;
    case 'esc_gap_breaker': await say([t('esc.gap.breaker')]); return true;
    case 'esc_shaft': await shaft(s); return true;
  }
  const g = /^esc_gate_(\d)$/.exec(event);
  if (g) { await gate(s, Number(g[1])); escSync(s); return true; }
  const u = /^esc_under_(\d+)$/.exec(event);
  if (u) { await under(s, Number(u[1])); return true; }
  return false;
}

/** ② 排水溝：格子の下の古い鍵。針金があればすくえる */
async function drain(s: GameState): Promise<void> {
  const taken = !!s.flags.drainKeyTaken;
  const url = assetUrl(taken ? 'cg/wing/drain_empty' : 'cg/wing/drain_key');
  const hide = url ? G.ui.showCg(url) : null;
  try {
    const keys = taken ? ['drain.look1', 'drain.empty'] : ['drain.look1', 'drain.look2', 'drain.look3'];
    await G.ui.playStory(keys.map((k) => N(t(k))), { cg: !!url });
    if (taken) return;
    if (!hasItem(s, ESC_ITEM.wire)) { await G.ui.playStory([N(t('esc.drain.hint'))], { cg: !!url }); return; }
    const go = await choose('', t('esc.drain.fishQ'), [{ label: t('esc.drain.fish'), value: true }, { label: t('esc.leave'), value: false, kind: 'secondary' }]);
    if (!go) return;
    await G.ui.playStory([N(t('esc.drain.fish1')), N(t('esc.drain.fish2'))], { cg: !!url });
    if (fishKey(s)) { hide?.(); await got(ESC_ITEM.oldKey); }
  } finally { hide?.(); }
}

/** ① 自分の房のふとん：針金。扱ったら true（寝る・休むの前に 1 回だけ） */
export async function escBed(): Promise<boolean> {
  const s = G.state!;
  if (!heroInCellOne(s) || picked(s, 'wire') || s.actors.hero.pos.room !== CELLS[0]?.room) return false;
  await say([t('esc.bed.1'), t('esc.bed.2')]);
  if (pickOnce(s, 'wire')) await got(ESC_ITEM.wire);
  return true;
}

/** ④ 奈落棟のシャワーの個室の石鹸。扱ったら true（入る前に 1 回だけ） */
export async function escSoap(room: string): Promise<void> {
  const s = G.state!;
  if (!room.startsWith('prison_shower_') || picked(s, 'soap')) return;
  await say([t('esc.soap.look')]);
  const take = await choose('', t('esc.soap.look'), [{ label: t('esc.take'), value: true }, { label: t('esc.leave'), value: false, kind: 'secondary' }]);
  if (take && pickOnce(s, 'soap')) { await say([t('esc.soap.taken')]); await got(ESC_ITEM.soap); }
}

/** ⑤ 本棚の前の腰かけのろうそく：1 回だけ持っていける */
async function candle(s: GameState): Promise<void> {
  if (picked(s, 'candle')) { await say([t('esc.candle.gone')]); return; }
  if (!(await takeAsk('esc.candle.look')) || !pickOnce(s, 'candle')) return;
  await got(ESC_ITEM.candle);
}

/** ⑨ 穴を隠す布：ついたてと、両端の壁 */
async function cloth(s: GameState, at: ClothSpot): Promise<void> {
  const where = at === 'screen' ? 'screen' : 'wall';
  if (clothTaken(s, at)) { await say([t('esc.cloth.gone')]); return; }
  if (hasItem(s, ESC_ITEM.cloth)) { await say([t(`esc.cloth.look.${where}`), t('esc.cloth.have1'), t('esc.cloth.have2')]); return; }
  if (!(await takeAsk(`esc.cloth.look.${where}`)) || !takeCloth(s, at)) return;
  Sound.se('page');
  await say([t('esc.cloth.taken')]);
  await got(ESC_ITEM.cloth);
}
const takeAsk = (look: string) => choose('', t(look), [{ label: t('esc.take'), value: true }, { label: t('esc.leave'), value: false, kind: 'secondary' }]);

/** ⑨ 夕食の大画面：バターナイフをポケットへ（奈落棟の夕食の後。持っていない時だけ） */
export async function escDinner(): Promise<void> {
  const s = G.state!;
  if (s.actors.hero.house !== 'prison' || s.actors.hero.pos.room !== 'prison_cells' || hasItem(s, ESC_ITEM.knife)) return;
  const url = assetUrl('cg/wing/dinner_knife');
  let hide = url ? G.ui.showCg(url) : null;
  try {
    await G.ui.playStory([N(t('esc.dinner.1')), N(t('esc.dinner.2'))], { cg: !!url });
    const take = await choose('', t('esc.dinner.2'), [{ label: t('esc.dinner.pocket'), value: true }, { label: t('esc.dinner.back'), value: false, kind: 'secondary' }]);
    if (!take) return;
    giveKnife(s);
    const u2 = assetUrl('cg/wing/dinner_noknife');
    if (u2) { const h2 = G.ui.showCg(u2); hide?.(); hide = h2; }
    await G.ui.playStory([N(t('esc.dinner.done'))], { cg: !!u2 });
  } finally { hide?.(); }
  await got(ESC_ITEM.knife);
}
function giveKnife(s: GameState): void {
  // 夕食のたびに出るので、取り上げられた後も次の夕食で持ち出せる
  s.claimed = s.claimed.filter((k) => k !== 'esc:knife');
  pickOnce(s, 'knife');
}

// ---------------- ③ 詰所の扉と鍵掛け ----------------

async function guardDoor(s: GameState): Promise<void> {
  if (!s.flags.escDoor) {
    if (!hasItem(s, ESC_ITEM.oldKey)) { Sound.se('locked'); await say([t('esc.door.look'), t('esc.door.locked')]); return; }
    await say([t('esc.door.look'), t('esc.door.open1'), t('esc.door.open2')]);
    Sound.se('creak');
    openGuardDoor(s);
    await say([t('esc.door.inside')]);
  }
  await rack(s);
}

async function rack(s: GameState): Promise<void> {
  for (;;) {
    const n = await choose(t('esc.rack.title'), t('esc.rack.text'), [...[1, 2, 3, 4].map((k) => ({ label: t('esc.rack.n', { n: k }), value: k })), { label: t('esc.wall.close'), value: 0, kind: 'secondary' as const }], { cancel: 0 });
    if (!n) return;
    const molds = moldsOf(s);
    const soap = hasItem(s, ESC_ITEM.soap) || hasItem(s, ESC_ITEM.moldSoap);
    const holding = hasItem(s, realKey(n));
    type A = 'mold' | 'real' | 'back' | 'none';
    const opts: { label: string; value: A; kind?: 'primary' | 'secondary' | 'danger'; disabled?: boolean; hint?: string }[] = [];
    if (soap) opts.push({ label: t(molds.length ? 'esc.rack.moldBack' : 'esc.rack.mold'), value: 'mold', disabled: molds.includes(n) || molds.length >= ESC.keyMax, hint: molds.includes(n) ? t('esc.rack.moldHas') : molds.length >= ESC.keyMax ? t('esc.rack.moldFull') : undefined });
    opts.push(holding ? { label: t('esc.rack.putBack'), value: 'back' } : { label: t('esc.rack.takeReal'), value: 'real', kind: 'danger' });
    opts.push({ label: t('esc.wall.close'), value: 'none', kind: 'secondary' });
    const what = await choose(t('esc.rack.title'), soap ? t('esc.rack.what', { n }) : `${t('esc.rack.what', { n })}\n${t('esc.rack.noSoap')}`, opts, { cancel: 'none' as A });
    if (what === 'mold' && takeMold(s, n)) { Sound.se('drop'); await say([t('esc.rack.moldDone', { n })]); await got(ESC_ITEM.moldSoap); }
    else if (what === 'real') {
      const ok = await confirmDialog(t('esc.rack.realWarnTitle'), t('esc.rack.realWarn'), { ok: t('esc.rack.realOk'), cancel: t('common.cancel'), danger: true });
      if (ok) { takeReal(s, n); Sound.se('latch'); await say([t('esc.rack.realTaken', { n })]); }
    } else if (what === 'back') { returnReal(s, n); Sound.se('latch'); await say([t('esc.rack.putBackDone', { n })]); }
  }
}

// ---------------- ⑨ 房の奥の壁 ----------------

async function wall(s: GameState): Promise<void> {
  s.flags.escDraft = true; // 自分で見つけた時も、以後は印を出す
  if (!heroInCellOne(s) || s.actors.hero.pos.room !== CELLS[0]?.room) { await say([t('esc.wall.notMine')]); return; }
  const stage = holeStage(s);
  const knife = hasItem(s, ESC_ITEM.knife);
  // 削る前でナイフが無い時は、メニューが出る時も「金属の物で壊せるかも」を添える
  const lookText = stage >= ESC.digNights ? t('esc.wall.open') : stage > 0 || digToday(s) > 0 ? t(holeCovered(s) ? 'esc.wall.halfHidden' : 'esc.wall.half') : knife ? t('esc.wall.lookKnife') : `${t('esc.wall.look')}\n${t('esc.wall.knifeHint')}`;
  type W = 'dig' | 'hang' | 'craft' | 'none';
  const opts: { label: string; value: W; kind?: 'primary' | 'secondary' | 'danger' }[] = [];
  if (stage < ESC.digNights && knife) opts.push({ label: t('esc.wall.dig'), value: 'dig' });
  if (!holeCovered(s) && hasItem(s, ESC_ITEM.cloth) && (stage > 0 || digToday(s) > 0)) opts.push({ label: t('esc.wall.hang'), value: 'hang' });
  // 鍵の材料が 1 つでもそろい始めたら、ランプの火で作れることを見せる（足りなければ、まだ何か足りないとだけ言う）
  if (hasItem(s, ESC_ITEM.moldSoap) || (hasItem(s, ESC_ITEM.candle) && hasItem(s, ESC_ITEM.soap))) opts.push({ label: t('esc.wall.craft'), value: 'craft' });
  if (!opts.length) {
    await say(lookText.split('\n'));
    return;
  }
  opts.push({ label: t('esc.wall.close'), value: 'none', kind: 'secondary' });
  const w = await choose(t('esc.wall.title'), lookText, opts, { cancel: 'none' as W });
  if (w === 'dig') await dig(s);
  else if (w === 'hang' && hangCloth(s)) { Sound.se('page'); await say([t('esc.wall.hung')]); }
  else if (w === 'craft') await craft(s);
}

async function craft(s: GameState): Promise<void> {
  const lacks = craftLacks(s);
  // 足りない物を、名前を出さずにそれとなく知らせる（12-21 本人「初見では難しいので補足を」）
  if (lacks.length) { await say([t('esc.craft.lack'), ...lacks.map((l) => t(`esc.craft.lack${l[0].toUpperCase()}${l.slice(1)}`))]); return; }
  const made = craftKeys(s);
  await say([t('esc.craft.1'), t('esc.craft.2')]);
  toast(t('esc.craft.made', { list: made.join('・') }), 'good', 2600);
  for (const n of made) await got(copyKey(n));
}

/** 壁を削る：見張り → 布の確かめ → 10 回 */
async function dig(s: GameState): Promise<void> {
  let block = digBlock(s);
  if (block === 'curfew') { await say([t('esc.wall.curfew')]); return; }
  if (block === 'tomorrow') { await say([t('esc.wall.tomorrow')]); return; }
  if (block === 'lookout') {
    if (!(await askLookout(s))) return;
    block = digBlock(s);
  }
  if (block) return;
  // 布が無い：削った跡が翌朝見つかる（メダル全没収）ことを先に確かめる
  if (!holeCovered(s) && !hasItem(s, ESC_ITEM.cloth) && digToday(s) === 0) {
    const ok = await confirmDialog(t('esc.dig.noClothTitle'), t('esc.dig.noCloth'), { ok: t('esc.dig.noClothOk'), cancel: t('common.cancel'), danger: true });
    if (!ok) return;
  }
  for (;;) {
    const go = await choose(t('esc.dig.title'), t('esc.dig.text', { n: digToday(s), max: ESC.digTaps }), [{ label: t('esc.dig.go'), value: true }, { label: t('esc.dig.stop'), value: false, kind: 'secondary' }], { cancel: false });
    if (!go) return;
    Sound.se('chip');
    s.phaseLeft = Math.max(5000, s.phaseLeft - 2000);
    const r = digOnce(s);
    if (!r.session) continue;
    if (r.opened) { Sound.se('drop'); await say([t('esc.dig.opened'), t('esc.dig.openedNext')]); }
    else await say([t('esc.dig.session')]);
    if (!holeCovered(s) && hangCloth(s)) await say([t('esc.wall.hung')]);
    else if (!holeCovered(s)) await say([t('esc.dig.exposed')]);
    const lk = lookoutOf(s);
    if (lk) { await talk(lk, 'lookDone'); releaseLookout(s, lk); }
    return;
  }
}

/** 見張りを頼む（打ち明ける前に、告げ口のおそれを確かめる） */
async function askLookout(s: GameState): Promise<boolean> {
  const cands = lookoutCandidates(s);
  if (!cands.length) { await say([t('esc.look.none')]); return false; }
  const who = await choose<NpcId | ''>(t('esc.look.title'), t('esc.look.text'), [...cands.map((id) => ({ label: nm(id), value: id })), { label: t('esc.wall.close'), value: '' as const, kind: 'secondary' as const }], { cancel: '' });
  if (!who) return false;
  const ok = await confirmDialog(t('esc.look.warnTitle'), t('esc.look.warn'), { ok: t('esc.look.ask'), cancel: t('common.cancel'), danger: true });
  if (!ok) return false;
  const v = lookoutVerdict(s, who);
  if (v === 'refuse') { await talk(who, 'lookNo', [t('esc.look.refuse', { name: nm(who) })]); return false; }
  if (v === 'tattle') {
    await talk(who, 'lookTattle', [], [t('esc.look.tattle1', { name: nm(who) }), t('esc.look.tattle2')]);
    sealHole(s);
    const lost = confiscate(s, 'esc_tattle');
    Sound.se('error');
    await say([t('esc.look.tattle3', { n: lost })]);
    return false;
  }
  setLookout(s, who);
  const a = s.actors[who];
  releaseSeat(s, who);
  a.goal = { kind: 'rest', room: 'prison_cells', spot: { ...LOOKOUT_SPOT }, note: 'escLookout', until: s.simTime + 600_000 };
  a.path = [];
  a.route = [];
  await talk(who, 'lookYes', [], [t('esc.look.accept', { name: nm(who) })]);
  return true;
}
function releaseLookout(s: GameState, npc: NpcId): void {
  const a = s.actors[npc];
  if (a.goal?.note === 'escLookout') a.goal = undefined;
  setLookout(s, null);
}

// ---------------- ⑩ 消灯後 ----------------

/** 消灯の始まり（奈落棟の夜）：本物の鍵の点呼、穴と格子の旗 */
export async function escCurfew(): Promise<void> {
  const s = G.state!;
  if (s.actors.hero.house !== 'prison') { escSync(s); return; }
  const r = rollCall(s);
  if (r) {
    Sound.se('error');
    await say([t('esc.rollcall.1'), t('esc.rollcall.2'), t('esc.rollcall.3'), t('esc.rollcall.4', { n: r.lost })]);
  }
  escSync(s);
  if (s.flags.escHoleWay) await say([t('esc.night.hole')]);
  // 1 番の房で初めて迎える消灯：奥の壁のすき間風。ここで初めて壁の調べる印が出る（12-21 本人：隠し場所の印はきっかけの後）
  else if (!s.flags.escDraft && heroInCellOne(s) && holeStage(s) === 0) { s.flags.escDraft = true; await say([t('esc.night.draft1'), t('esc.night.draft2')]); }
}

/** 房の格子（消灯後、自作の鍵で） */
async function gate(s: GameState, n: number): Promise<void> {
  const id = cellIdOf(n);
  if (!id) return;
  const mine = n === 1;
  const occ = mine ? null : cellOccupant(s, n);
  if (!hasItem(s, copyKey(n))) { await say([t('esc.gate.noKey')]); return; }
  if (!mine && !occ) { await say([t('esc.gate.empty')]); return; }
  if (!s.flags[`escGate:${s.day}:${id}`]) {
    // 相手の房：抜け道が開いていない夜は、起こして話すことが無い
    if (!mine && !holeWayOpen(s)) { await say([t('esc.gate.notYet')]); return; }
    unlockGate(s, n);
    Sound.se('latch');
    await say([mine ? t('esc.gate.own') : t('esc.gate.other', { n, name: nm(occ!) })]);
  }
  if (mine || !occ) return;
  const cur = mateOf(s);
  if (cur) { await say([t('esc.mate.has', { name: nm(cur) })]); return; }
  await talk(occ, 'wake', [t('esc.gate.wake', { name: nm(occ) })]);
  const go = await choose('', t('esc.gate.wake', { name: nm(occ) }), [{ label: t('esc.gate.talk'), value: true }, { label: t('esc.gate.leave'), value: false, kind: 'secondary' }], { cancel: false });
  if (!go) return;
  if (!mateAgrees(s, occ)) { await talk(occ, 'mateNo', [t('esc.mate.no', { name: nm(occ) })]); return; }
  setMate(s, occ);
  const a = s.actors[occ];
  releaseSeat(s, occ);
  a.goal = { kind: 'follow', target: 'hero', note: 'escMate', until: s.simTime + 3_600_000 };
  a.path = [];
  a.route = [];
  await talk(occ, 'mateYes', [t('esc.mate.yes', { name: nm(occ) })]);
}

async function shaft(s: GameState): Promise<void> {
  escSync(s);
  if (!s.flags.escShaftWay) await say([t('esc.shaft.alone'), ...(mateOf(s) ? [] : [t('esc.shaft.aloneHint')])]);
}

/** 抜け道にいる間、相方が追いついたら縦穴を登れるようにする（app/game.ts の毎コマ。旗が変わる時だけ書く） */
export function escTick(s: GameState): void {
  if (s.phase !== 'curfew' || !isEscRoom(s.actors.hero.pos.room)) return;
  const before = !!s.flags.escShaftWay;
  escSync(s);
  if (!before && s.flags.escShaftWay) toast(t('esc.shaft.ready', { name: nm(mateOf(s)!) }), 'info', 2600);
}

/** 床下：真上の部屋の人のメダルを盗む */
async function under(s: GameState, i: number): Promise<void> {
  const o = underOwner(s, i);
  if (!o) { await say([t('esc.under.empty')]); return; }
  const left = ESC.stealCap - stolenTotal(s);
  if (left <= 0) { await say([t('esc.under.who', { name: nm(o) }), t('esc.under.full')]); return; }
  const max = stealable(s, o);
  if (max <= 0) { await say([t('esc.under.who', { name: nm(o) }), t('esc.under.none', { name: nm(o) })]); return; }
  const n = await choose(t('esc.under.title'), `${t('esc.under.who', { name: nm(o) })}\n${t('esc.under.text', { name: nm(o), left })}`, [...Array.from({ length: max }, (_, k) => ({ label: t('esc.under.n', { n: k + 1 }), value: k + 1 })), { label: t('esc.leave'), value: 0, kind: 'secondary' as const }], { cancel: 0 });
  if (!n) return;
  const k = steal(s, o, n);
  if (k) { Sound.se('coins'); await say([t('esc.under.took', { name: nm(o), n: k })]); G.ui.hudUpdate(); }
  if (stolenTotal(s) >= ESC.stealCap) await say([t('esc.under.full')]);
}

/** 部屋を移った後（扉を通った後。app/game.ts） */
export async function escEntered(from: string, to: string): Promise<void> {
  const s = G.state!;
  escSync(s);
  if (to === 'esc_gap' && from === 'prison_cells' && !s.flags[`escGapSeen:${s.day}`]) {
    s.flags[`escGapSeen:${s.day}`] = true;
    await say([t('esc.gap.enter')]);
  }
  if (to === 'esc_under' && from === 'esc_gap') {
    const mate = mateOf(s);
    if (mate) await talk(mate, 'lift', [], [t('esc.shaft.climb', { name: nm(mate) })]);
    if (!s.flags[`escUnderSeen:${s.day}`]) await say([t('esc.under.enter')]);
    s.flags[`escUnderSeen:${s.day}`] = true;
  }
  if (to === 'prison_cells' && from === 'esc_gap') await shareScene(s);
}

/** 房へ戻って相方に分ける（本人：1 枚以上なら文句なし） */
async function shareScene(s: GameState): Promise<void> {
  const mate = mateOf(s);
  const got = stolenTotal(s);
  if (!mate || got <= 0 || sharedTonight(s)) return;
  const n = await choose(t('esc.share.title'), t('esc.share.text', { n: got, name: nm(mate) }), [...Array.from({ length: got }, (_, k) => ({ label: t('esc.share.n', { n: k + 1 }), value: k + 1 })), { label: t('esc.share.zero'), value: 0, kind: 'secondary' as const }]);
  const r = shareWithMate(s, n);
  if (r === 'ok') { Sound.se('coins'); await talk(mate, 'shareOk', [t('esc.share.ok', { name: nm(mate) })]); }
  else if (r === 'grudge') await talk(mate, 'shareGrudge', [t('esc.share.grudge', { name: nm(mate) })]);
  G.ui.hudUpdate();
  // 相方は自分の房へ戻って寝る（同行を解く）
  const a = s.actors[mate];
  if (a.goal?.note === 'escMate') { a.goal = undefined; a.path = []; a.route = []; }
}

// ---------------- 翌朝 ----------------

/** 朝の知らせ（core の escapeMorning の結果を見せる） */
export async function escMorningScene(r: EscMorning): Promise<void> {
  const s = G.state!;
  const lines: string[] = [];
  if (r.sealed) {
    if (r.sealed.away) lines.push(t('esc.morning.sealedAway'));
    else lines.push(t('esc.morning.sealed1'), t('esc.morning.sealed2'));
    lines.push(t('esc.morning.lost', { n: r.sealed.lost }));
  }
  if (r.victims.length) lines.push(t('esc.morning.theft', { names: r.victims.map((v) => nm(v.id)).join('・') }), t('esc.morning.suspect'));
  for (const k of ['escHoleWay', 'escGateUi', 'escShaftWay']) s.flags[k] = false;
  if (lines.length) { if (r.sealed) Sound.se('error'); await say(lines); G.ui.hudUpdate(); }
}
