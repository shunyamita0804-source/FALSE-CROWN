/**
 * クラウン・ゲートの始まり（2026-12-11 本人の確定）：競技の開始 → 受付で「ゲート端末」（色を選ぶボタン）を受け取る → 説明 → 考える・動く時間。
 * 受け取りは PANDEMIC ARK のタブレット配布（ui/arkarrival.ts）と同じく一瞬で、歩きもほぼ無し。役職の確認が無いので、受付台で受け取るだけ。
 * NPC は少しずつずらして受付室へ入り、入った時点で受け取ったことにしてすぐホールへ戻る（ARK のように 1 人ずつ並ばせない＝待たない）。
 * 受け取りと説明は 1 試合に 1 回だけ（state.flags の cgDevice:<日>）。点・順位・ルールには触れない。
 */
import { G, save } from '../app/game';
import { Sound } from '../audio/audio';
import type { MatchSlot } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { GATES } from '../matches/cg';
import { setReceptionCounter } from '../world/furniture';
import { RECEPTION, releaseReception } from '../world/reception';
import { moveActor, setRouteTo, speedOf } from '../world/sim';
import { screenZoom, releaseZoom } from './asmbrief';
import { button, closeLayer, h, openLayer } from './dom';
import { runHall, type HallHooks } from './hall';
import { setScreenProvider } from './worldscreen';
import { emblem } from './art';
import './games/cgreveal.css';

const KEY = (day: number) => `cgDevice:${day}`;
const GOT = (day: number, id: CharId) => `cgDevice:${day}:${id}`;

/** 受け取った端末の見せ方（3 つの色のボタン。押した色は自分にしか見えない） */
export function deviceCard(): Promise<void> {
  return new Promise((resolve) => {
    let layer: ReturnType<typeof openLayer>;
    Sound.se('cgxDevice');
    const pad = h('div', { class: 'cgd-pad' }, GATES.map((g) => h('div', { class: `cgd-btn g-${g}` }, h('i'), h('span', null, t(`cgx.door.${g}`)))));
    const panel = h('div', { class: 'panel cgd' },
      h('small', { class: 'cgd-tag' }, t('cgd.tag')),
      h('div', { class: 'cgd-dev' }, h('div', { class: 'cgd-screen' }, emblem('cg', 'cgd-emblem'), h('b', null, t('cgd.screen'))), pad),
      h('ul', { class: 'cgd-notes' }, ['cgd.n1', 'cgd.n2', 'cgd.n3'].map((k) => h('li', null, t(k)))),
      button(t('cgd.ok'), () => { closeLayer(layer); resolve(); }, { kind: 'primary', autofocus: true }));
    layer = openLayer(h('div', { class: 'overlay cgd-overlay' }, panel), { pausesClock: true, name: 'cgDevice' });
  });
}

/** 受付で端末を配る（ホールの時間。全員が受け取ってホールへ戻れば終わり） */
async function cgReception(slot: MatchSlot): Promise<void> {
  const game = G.state!;
  const day = game.day;
  if (game.flags[KEY(day)]) return;
  const got = (id: CharId) => !!game.flags[GOT(day, id)];
  setReceptionCounter(true);
  delete game.flags.rcpNoCounter;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero');
  // 出発をずらす（扉に全員が詰まらないように。0.5 秒ずつ）
  const leaveAt = new Map<NpcId, number>(npcs.map((id, i) => [id, game.simTime + 600 + i * 500]));
  for (const id of npcs) releaseReception(game, id);
  let opened = false;
  const receive = async () => {
    if (opened) return;
    opened = true;
    try { await deviceCard(); } finally { opened = false; }
  };
  const hooks: HallHooks = {
    title: () => t('cgd.title'),
    timeText: () => `${slot.players.filter(got).length}/${slot.players.length}`,
    screenHidden: () => true,
    noReady: true,
    ready: () => {},
    approach: () => null,
    talk: () => [],
    notes: () => [got('hero') ? t('cgd.back') : t('cgd.go')],
    desk: {
      items: () => (got('hero') ? [] : [{ id: 'cgDevice', label: t('cgd.take'), detail: t('cgd.takeDetail'), cost: 0, free: true }]),
      hello: () => t('cgd.hello'),
      quick: true,
      buy: () => {
        game.flags[GOT(day, 'hero')] = true;
        save();
        // 窓口の画面が閉じてから、受け取った端末を見せる
        window.setTimeout(() => void receive(), 60);
        return t('cgd.got');
      },
    },
    door: (from, to) => (from === 'main_arena' && to === RECEPTION) || (from === RECEPTION && to === 'main_arena'),
    move(dt) {
      for (const id of npcs) {
        const a = game.actors[id];
        if (!got(id)) {
          if (game.simTime < (leaveAt.get(id) ?? 0)) continue;
          // 受付室に入った時点で受け取ったことにして、すぐホールへ戻る（受付台の前で 1 人ずつ待たせない）
          if (a.pos.room === RECEPTION) { game.flags[GOT(day, id)] = true; a.goal = undefined; a.path = []; a.route = []; setRouteTo(game, a, 'main_arena'); }
          else if (a.goal?.note !== 'cgDevice') { a.goal = { kind: 'goto', room: RECEPTION, note: 'cgDevice', until: game.simTime + 600_000 }; setRouteTo(game, a, RECEPTION); }
        } else if (a.pos.room === RECEPTION && !a.route.length && !a.path.length && !a.step) setRouteTo(game, a, 'main_arena');
        moveActor(game, a, dt, speedOf(id) * 2.5);
      }
      G.guide = !got('hero') ? { to: RECEPTION, label: t('cgd.take') } : game.actors.hero.pos.room === RECEPTION ? { to: 'main_arena', label: t('cgd.backShort') } : null;
    },
    finish: () => { G.guide = null; },
  };
  await runHall(slot, hooks, {
    left: () => 1,
    total: 1,
    over: () => slot.players.every((id) => got(id) && game.actors[id].pos.room === 'main_arena' && (id === 'hero' || (!game.actors[id].step && !game.actors[id].path.length && !game.actors[id].route.length))),
    screen: async () => { if (got('hero')) await receive(); },
  });
  for (const id of npcs) { const a = game.actors[id]; if (a.goal?.note === 'cgDevice') a.goal = undefined; }
  game.flags[KEY(day)] = true;
  save();
}

/** 受付で端末を受け取ってから、ホールのスクリーンで説明（ARK の arkBriefing と同じつなぎ方） */
export async function cgBriefing(slot: MatchSlot): Promise<void> {
  const day = G.state!.day;
  const first = !G.state!.flags[KEY(day)];
  await cgReception(slot);
  if (!first && G.state!.flags[`cgTut:${day}`]) return;
  G.fieldVisible = true;
  G.camFocus = { x: 8, y: 4 };
  const labels = { order: `DAY ${day} · MAIN MATCH`, sub: t('cgd.zoomSub', { n: slot.players.length }) };
  setScreenProvider('main_arena', () => ({ key: 'cg-brief', build: () => h('div', { class: 'ark-screen-preview' }, h('small', null, labels.order), h('h1', null, 'CROWN GATE'), h('b', { class: 'ark2-kana' }, t('eng.cg.name'))) }));
  await new Promise((r) => setTimeout(r, 700));
  await screenZoom('CROWN GATE', 'in', labels);
  releaseZoom();
  try {
    await G.ui.rulesScreen('cg', { prison: false });
    G.state!.flags[`cgTut:${day}`] = true;
    save();
    await screenZoom('CROWN GATE', 'out', labels);
  } finally {
    G.camFocus = null;
    setScreenProvider('main_arena', null);
  }
}
