/**
 * DAY1 のクラウン・マッチ前の待機（core/hallwait.ts）の場面と画面の札。
 * - beginHallWait：パズルの順位の発表の後、暗転して全員をゲームホールの輪に置き、時計を 11:30 にする（1 回だけ）。
 * - openWaitPanel：待機の間の札（ホールから出られない・会議室は使えない、「準備できた」で早めに始める）。
 */
import { G } from './game';
import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { alertDialog, button, closeLayer, fade, h, openLayer, type Layer } from '../ui/dom';
import { HALL_WAIT_MIN, WAIT_ROOM, waitPlacement } from '../core/hallwait';
import { CLOCK } from '../core/clock';
import { clearSocial } from '../npc/social';
import { placeIn } from '../world/sim';
import { seatActor, standAll } from '../world/seats';

/** 時計を待機の始まり（12:00 の 30 分前）にする。朝の自由時間は 12:00 まで（core/clock.ts） */
export function setWaitClock(): void {
  const s = G.state!;
  s.phaseLeft = HALL_WAIT_MIN * (1000 / CLOCK.minutesPerSecond);
}

/** 暗転して全員をゲームホールの輪に置き、待機の案内を出す */
export async function beginHallWait(): Promise<void> {
  const s = G.state!;
  await fade(true, 400);
  standAll(s);
  clearSocial(s);
  for (const p of waitPlacement(s)) {
    const a = s.actors[p.id];
    placeIn(s, p.id, WAIT_ROOM, { x: p.x, y: p.y });
    a.pos.dir = p.dir;
    // ラウンジの椅子の人は座らせておく
    if (p.seat) seatActor(s, p.id, WAIT_ROOM, p.seat);
    // しばらくは決めた所で過ごす（椅子の人は座ったまま）。そのあとは脳が歩かせる（立ち話・ほかのたまり場へ）
    a.goal = p.id === 'hero' ? undefined : { kind: 'wander', room: WAIT_ROOM, spot: { x: p.x, y: p.y }, seat: p.seat ?? '-', inside: true, until: s.simTime + 8_000 + ((p.x * 131 + p.y * 71) % 14_000) };
    a.bubble = undefined;
    a.busyUntil = 0;
    a.waitUntil = 0;
    // 置いた直後に一斉に歩き出さないよう、考え始めを人ごとにずらす
    a.nextThink = s.simTime + 2500 + (p.x * 37 + p.y * 53) % 4000;
  }
  setWaitClock();
  s.flags.hallWaitPlaced = true;
  G.save();
  G.fieldVisible = true;
  G.fieldActive = false;
  G.ui.hudShow(false);
  await fade(false, 500);
  Sound.se('gong', { volume: 0.5 });
  await alertDialog(t('wait.title'), t('wait.text', { n: HALL_WAIT_MIN }), t('common.next'), true);
}

/** 待機の間の札。onReady は「準備できた」。返り値で札を閉じる */
export function openWaitPanel(onReady: () => void): () => void {
  let layer: Layer | null = null;
  const ready = button(t('wait.ready'), () => onReady(), { small: true, kind: 'ghost' });
  const el = h('div', { class: 'strat-panel gather-panel hud-box' },
    h('div', { class: 'strat-head' }, h('span', null, t('wait.panel')), ready),
    h('div', { class: 'gather-dest' }, t('wait.note')));
  layer = openLayer(h('div', null, el), { modal: false, name: 'hallWaitPanel' });
  return () => { if (layer) closeLayer(layer); layer = null; };
}
