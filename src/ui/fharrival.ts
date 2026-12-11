/**
 * フォールス・ハンドの始まり（2026-12-11 本人）：受付でカード（12 枚の手札）を受け取る → ホールに戻る →
 * スクリーンが大画面になって説明（ゲートと同じ型）。間延びしないよう、NPC は速く歩き、受け取りは一瞬。
 * PANDEMIC ARK の受け取り（ui/arkarrival.ts）を元に、役職の確認を外した短い版。
 */
import { G, save } from '../app/game';
import { Sound } from '../audio/audio';
import type { MatchSlot } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { FH_COLORS, FH_PER_COLOR } from '../matches/fh';
import { moveActor, placeIn, setPathTo, setRouteTo, speedOf } from '../world/sim';
import { RECEPTION } from '../world/reception';
import { setReceptionCounter } from '../world/furniture';
import { reserveSeat, seatTile, sitDown } from '../world/seats';
import { runHall, type HallHooks } from './hall';
import { h, toast } from './dom';
import { setScreenProvider } from './worldscreen';
import { releaseZoom, screenZoom } from './asmbrief';
import { fhCard } from './games/fh';

const key = (day: number, id: CharId) => `fhCard:${day}:${id}`;

async function fhReception(slot: MatchSlot): Promise<void> {
  const game = G.state!;
  const doneKey = `fhDistribution:${game.day}`;
  if (game.flags[doneKey]) return;
  setReceptionCounter(true);
  delete game.flags.rcpNoCounter;
  const got = (id: CharId) => !!game.flags[key(game.day, id)];
  const parked = new Set<NpcId>();
  let toldAt = 0;
  const hooks: HallHooks = {
    title: () => t('fh.arr.title'),
    timeText: () => `${slot.players.filter(got).length}/${slot.players.length}`,
    screenHidden: () => true,
    noReady: true,
    ready: () => {},
    approach: () => null,
    talk: () => [],
    notes: () => [got('hero') ? t('fh.arr.back') : t('fh.arr.go')],
    desk: {
      items: () => (got('hero') ? [] : [{ id: 'fhCard', label: t('fh.arr.item'), detail: t('fh.arr.itemNote', { n: FH_PER_COLOR }), cost: 0, free: true }]),
      buy: () => {
        game.flags[key(game.day, 'hero')] = true;
        save();
        Sound.se('confirm');
        return h('div', { class: 'col', style: 'gap:8px;align-items:center' }, h('b', null, t('fh.arr.got')), h('div', { class: 'fh' }, h('div', { class: 'fh-hand' }, FH_COLORS.map((c) => fhCard(c, { n: FH_PER_COLOR })))));
      },
    },
    door: (from, to) => (from === 'main_arena' && to === RECEPTION) || (from === RECEPTION && to === 'main_arena'),
    move(dt) {
      for (const id of slot.players.filter((p): p is NpcId => p !== 'hero')) {
        const a = game.actors[id];
        if (!a) continue;
        // 受付へ行き、受け取ったらホールの席へ（速く歩く）
        if (!got(id)) {
          if (a.pos.room === RECEPTION) {
            game.flags[key(game.day, id)] = true;
            a.goal = { kind: 'goto', room: 'main_arena', note: 'fh_back', until: game.simTime + 600_000 };
            setRouteTo(game, a, 'main_arena');
          } else if (a.goal?.note !== 'fh_card') {
            a.goal = { kind: 'goto', room: RECEPTION, note: 'fh_card', until: game.simTime + 600_000 };
            if (!setRouteTo(game, a, RECEPTION)) game.flags[key(game.day, id)] = true;
          }
        } else if (a.pos.room === 'main_arena' && !a.step && !a.path.length && !a.route.length && !parked.has(id)) {
          a.goal = undefined;
          parked.add(id);
          const seat = reserveSeat(game, id, 'main_arena');
          if (seat) { const p = seatTile(seat); setPathTo(game, a, p.x, p.y); }
        }
        moveActor(game, a, dt, speedOf(id) * 2.5);
        if (parked.has(id) && a.pos.room === 'main_arena' && !a.path.length && !a.step) sitDown(game, id);
      }
      if (!got('hero') && game.actors.hero.pos.room === 'main_arena') {
        const now = performance.now();
        if (!toldAt || now - toldAt > 25_000) { Sound.se('notice'); toast(t(toldAt ? 'fh.arr.remind' : 'fh.arr.host'), 'info', toldAt ? 3600 : 5200); toldAt = now; }
      }
      G.guide = !got('hero') ? { to: RECEPTION, label: t('fh.arr.go') } : game.actors.hero.pos.room === RECEPTION ? { to: 'main_arena', label: t('fh.arr.back') } : null;
    },
    finish: () => { G.guide = null; },
  };
  await runHall(slot, hooks, {
    left: () => 1,
    total: 1,
    over: () => slot.players.every((id) => got(id) && game.actors[id].pos.room === 'main_arena' && (id === 'hero' || (!game.actors[id].step && !game.actors[id].route.length))),
    screen: async () => {},
  });
  // 戻れずに残った NPC がいても、説明は始める（ホールへ置く）
  slot.players.forEach((id, i) => { if (id !== 'hero' && game.actors[id].pos.room !== 'main_arena') placeIn(game, id, 'main_arena', { x: 14 + (i % 5) * 2, y: 8 + Math.floor(i / 5) * 2 }); });
  game.flags[doneKey] = true;
  game.flags.rcpNoCounter = true;
  setReceptionCounter(false);
  save();
}

/** 受け取り → 大画面の説明（ルールは tutorialScreen の fh） */
export async function fhBriefing(slot: MatchSlot): Promise<void> {
  await fhReception(slot);
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  const labels = { order: t('fh.zoom.order', { day: G.state!.day }), sub: t('fh.zoom.sub', { n: slot.players.length }) };
  setScreenProvider('main_arena', () => ({
    key: 'fh-brief',
    build: () => h('div', { class: 'ark-screen-preview' }, h('small', null, labels.order), h('h1', null, 'FALSE HAND'), h('b', { class: 'ark2-kana' }, t('eng.fh.name')), h('p', null, t('fh.zoom.tag'))),
  }));
  await new Promise((r) => setTimeout(r, 700));
  await screenZoom('FALSE HAND', 'in', labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen('fh', { prison: false });
    await screenZoom('FALSE HAND', 'out', labels);
  } finally {
    G.camFocus = null;
    setScreenProvider('main_arena', null);
  }
}
