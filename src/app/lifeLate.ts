/**
 * 生活パートの第3弾（後半）の流れ。決まりは core/lifeLate.ts、台詞は data/life_late.json。
 * - 置き土産：脱落の発表の後（app/game.ts の elimination から farewellScene）
 * - 空いた部屋：脱落の翌朝（morning から missScene）
 * - 決勝前夜：最後の 2 人の夜（night の始まりに eveScene）
 * - 夜の抜け出し：消灯後、廊下の先の扉に触れた時（app/game.ts の interact から sneakScene）
 * イベントの間は画面の層が時計を止める。
 */
import { G, type StoryLine } from './game';
import { fillLine } from './life';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { choose, confirmDialog, fade, toast } from '../ui/dom';
import { shortName } from '../core/state';
import { notify } from '../core/bonds';
import { itemName } from '../core/life';
import { FINAL_DAY } from '../data/config';
import { LATE, SNEAK_PLACES, buddyOk, eveRival, finishEve, latePerson, leaveFarewell, missOf, safePlace, sneakAllowed, sneakBuddyLines, sneakCandidates, sneakOut, type SneakPlace } from '../core/lifeLate';
import { friendOf } from '../core/friendship';
import { placeIn } from '../world/sim';
import { homeOf } from '../world/rooms';
import type { CharId, NpcId } from '../data/characters';

/** 置き土産：脱落した人が、仲のよかった主人公に手紙を残す */
export async function farewellScene(out: CharId): Promise<void> {
  const s = G.state!;
  const f = leaveFarewell(s, out);
  if (!f) return;
  const name = shortName(s, f.npc);
  const lines: StoryLine[] = [
    { speaker: 'narrator', text: t('late.letterFound', { name }) },
    { speaker: 'narrator', text: fillLine(f.text) },
  ];
  if (f.item) lines.push({ speaker: 'narrator', text: t('late.letterItem', { name, item: itemName(f.item) }) });
  if (f.allianceInfo) lines.push({ speaker: 'narrator', text: t('late.letterAlly', { info: f.allianceInfo }) });
  Sound.se('page');
  await G.ui.playStory(lines);
  notify(s, { kind: 'gift', title: t('late.letterTitle', { name }), text: fillLine(f.text), from: f.npc, people: [f.npc] });
  G.save();
}

/** 空いた部屋：脱落の翌朝、仲のよかった人のつぶやき */
export async function missScene(): Promise<void> {
  const s = G.state!;
  const m = missOf(s);
  if (!m) return;
  const gone = shortName(s, m.gone);
  await G.ui.playStory([
    { speaker: 'narrator', text: t('late.missNarr', { name: shortName(s, m.who), gone }) },
    { speaker: m.who, text: fillLine(m.text.replace(/\{gone\}/g, gone)), expr: 'sad' },
  ]);
  G.save();
}

/** 決勝前夜：最後の 2 人で話す */
export async function eveScene(): Promise<void> {
  const s = G.state!;
  const npc = eveRival(s, FINAL_DAY);
  if (!npc) return;
  const p = latePerson(npc);
  if (!p) return;
  const hi = friendOf(s, npc) >= LATE.eveHi;
  const name = shortName(s, npc);
  await G.ui.playStory([
    { speaker: 'narrator', text: t('late.eveNarr', { name }) },
    { speaker: npc, text: fillLine(hi ? p.eve.hi : p.eve.lo), expr: hi ? 'smile' : 'normal' },
  ]);
  const pick = await choose<'shake' | 'rival'>(t('late.eveTitle'), t('late.eveText', { name }), [
    { label: t('late.eveShake'), value: 'shake', kind: 'primary' },
    { label: t('late.eveRival'), value: 'rival' },
  ], { cancel: 'shake' });
  finishEve(s, npc, pick);
  await G.ui.playStory([{ speaker: npc, text: fillLine(pick === 'shake' ? p.eve.shake : p.eve.rival), expr: pick === 'shake' ? 'smile' : 'smirk' }]);
  G.save();
}

/** 夜の抜け出し：消灯後、廊下の先へ。誰かを誘うか、どこへ行くかを選ぶ。終わったら部屋へ戻って眠る */
export async function sneakScene(): Promise<boolean> {
  const s = G.state!;
  if (!sneakAllowed(s)) return false;
  const go = await confirmDialog(t('late.sneakTitle'), t('late.sneakText', { n: LATE.sneakFine }), { ok: t('late.sneakGo'), cancel: t('late.sneakNo') });
  if (!go || G.state !== s) return true;
  // 誘う人（ロザリー、クロエ。生活棟に残っている人だけ）
  let buddy: NpcId | null = null;
  const cands = sneakCandidates(s);
  if (cands.length) {
    const who = await choose<NpcId | null>(t('late.sneakTitle'), t('late.sneakWho'), [
      ...cands.map((n) => ({ label: t('late.sneakInvite', { name: shortName(s, n) }), value: n as NpcId | null })),
      { label: t('late.sneakAlone'), value: null, kind: 'primary' as const },
    ], { cancel: null });
    if (who) {
      const l = sneakBuddyLines(who)!;
      if (buddyOk(s, who)) {
        buddy = who;
        await G.ui.playStory([{ speaker: who, text: fillLine(l.invite), expr: 'smirk' }]);
      } else {
        await G.ui.playStory([{ speaker: who, text: fillLine(l.refuse), expr: 'normal' }]);
      }
    }
  }
  const bl = buddy ? sneakBuddyLines(buddy) : undefined;
  // クロエは、見回りが来ない場所を一つ教えてくれる
  if (bl?.safe) await G.ui.playStory([{ speaker: 'narrator', text: fillLine(bl.safe.replace('{place}', t(`late.place.${safePlace(s)}`))) }]);
  const place = await choose<SneakPlace>(t('late.sneakTitle'), t('late.sneakWhere'), SNEAK_PLACES.map((p) => ({ label: t(`late.place.${p}`), value: p })), { cancel: 'living' });
  await fade(true, 260, '');
  const r = sneakOut(s, place, buddy);
  await fade(false, 200);
  const lines: StoryLine[] = [];
  if (r.caught) {
    Sound.se('notice');
    lines.push({ speaker: 'narrator', text: t('late.caught') });
    if (r.saved && bl?.act) lines.push({ speaker: 'narrator', text: fillLine(bl.act) });
    else lines.push({ speaker: 'narrator', text: r.fine ? t('late.caughtFine', { n: r.fine }) : t('late.caughtNone') });
  } else if (place === 'living') {
    lines.push({ speaker: 'narrator', text: r.item ? t('late.found.item', { item: itemName(r.item) }) : t('late.found.full') });
  } else if (place === 'study') {
    lines.push({ speaker: 'narrator', text: r.allianceInfo ? t('late.found.ally', { info: r.allianceInfo }) : t('late.found.study') });
  } else {
    lines.push({ speaker: 'narrator', text: r.taste ? t('late.found.taste', { name: shortName(s, r.taste.npc), item: itemName(r.taste.item) }) : t('late.found.stairs') });
  }
  if (buddy && bl) lines.push({ speaker: buddy, text: fillLine(bl.end), expr: 'smile' });
  lines.push({ speaker: 'narrator', text: t('late.back') });
  await G.ui.playStory(lines);
  if (r.fine) toast(t('late.caughtFine', { n: r.fine }), 'bad', 2600);
  G.save();
  // 自分の部屋へ戻って眠る（翌朝）
  await fade(true, 300, '');
  placeIn(s, 'hero', homeOf(s, 'hero'));
  await fade(false, 200);
  G.skipFree();
  return true;
}
