/**
 * DAY9 クラウン・ホールデムの始まり（app/game.ts の rules → ui/latearrival.ts）：
 * ホールのスクリーンの拡大 → 説明のスライド → 暗転して卓を置く → 受付でメダルをチップに替える → 卓へ歩いて席につく → 練習 2 回。
 * NPC も、替える人は自分で受付へ行ってから席へ向かう（何枚替えたかは、席につくと見える）。瞬間移動はしない。
 * 途中で閉じて読み直した時は、済んだ所から続ける（flags の印）。
 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { sayHost } from '../audio/hostVoice';
import { requestRender } from '../display/renderGate';
import { PK, type PkState } from '../matches/pk';
import { PK_STANDS, pkCanSit } from '../matches/pk_table';
import { clearTbSideTables } from '../matches/tb_table';
import { setMatchFurniture } from '../world/furniture';
import { RECEPTION, SERVICE_TILE } from '../world/reception';
import { standAll } from '../world/seats';
import { moveActor, setPathTo, setRouteTo, speedOf } from '../world/sim';
import { Sound } from '../audio/audio';
import { shortName } from '../core/state';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { portraitUrl } from './art';
import { choose, clear, closeLayer, fade, h, openLayer, toast } from './dom';
import { pkLine } from './games/pklines';
import { pkPractice } from './games/pkpractice';
import { pkExchange } from './games/pkstage';
import { runHall, type HallHooks } from './hall';
import { setScreenProvider } from './worldscreen';

const HALL = 'main_arena', DESK_MS = 2600;
const frames = () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** 受付の画面：替える枚数を決める。やめた時は null */
function exchangeScreen(bank: number): Promise<number | null> {
  return new Promise((resolve) => {
    let n = bank;
    const body = h('div', { class: 'pk-desk-in' }), el = h('div', { class: 'overlay pk-desk' }, body);
    const done = (x: number | null) => { closeLayer(layer); resolve(x); };
    const draw = () => { clear(body); body.append(h('img', { class: 'clerk', src: portraitUrl('reception_clerk'), alt: '' }), h('div', { class: 'pk-desk-card' }, pkExchange(bank, n, (x) => { n = Math.max(0, Math.min(bank, x)); Sound.se('chip'); draw(); }, () => { Sound.se('coins'); done(n); }))); };
    const layer = openLayer(el, { pausesClock: true, name: 'pkDesk', onCancel: () => done(null) });
    draw();
  });
}

export async function pkBriefing(slot: MatchSlot): Promise<void> {
  const g = G.state!, sat = `pkSat:${g.day}`, told = `pkTold:${g.day}`, trained = `pkTrained:${g.day}`, state = () => slot.state as PkState;
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero');
  // 卓の画面と同じ席：主人公の次の人から、左・奥・右
  const i = state().players.indexOf('hero'), seats = [...state().players.slice(i + 1), ...state().players.slice(0, i)] as NpcId[];
  const swapped = () => state().phase !== 'exchange' || state().exchanged.hero !== undefined;

  if (!g.flags[told]) {
    G.fieldVisible = true; G.camFocus = { x: 8, y: 4 }; setMatchFurniture(null); standAll(g, HALL);
    const labels = mainZoomLabels(g.day, 'pk'), name = t('eng.pk.name');
    setScreenProvider(HALL, () => ({ key: 'pk-brief', build: () => mainScreenPreview(name, labels, t('pks.arr.tag')) }));
    try { await wait(700); await screenZoom(name, 'in', labels); releaseZoom(); await G.ui.rulesScreen('pk', { prison: false }); await screenZoom(name, 'out', labels); }
    finally { G.camFocus = null; setScreenProvider(HALL, null); }
    g.flags[told] = true;
  }
  if (!g.flags[sat]) {
    standAll(g, HALL);
    for (const p of slot.players) { const a = g.actors[p]; a.goal = undefined; a.route = []; a.path = []; a.step = undefined; }
    G.gather = null; G.heroBusy = false;
    const restore = clearTbSideTables();
    await fade(true, 200); G.fieldVisible = false; requestRender(3); await frames();
    setMatchFurniture('pk'); G.fieldVisible = true; requestRender(3); await frames(); await fade(false, 200);
    Sound.se('pkxSlam');
    sayHost(t('pks.arr.host')); toast(t('pks.arr.host'), 'info', 4600);
    const bank = () => state().bank.hero ?? 0;
    const exchange = async () => {
      if (swapped()) { toast(t('pks.arr.done', { n: state().chips.hero }), 'info', 2600); return; }
      if (!bank()) { toast(t('pks.arr.noMedal'), 'info', 3000); return; }
      const n = await exchangeScreen(bank());
      if (n === null || swapped()) return;
      PK.submit(state(), 'hero', { t: 'exchange', n }); PK.settle?.(g, state()); save(); G.ui.hudUpdate();
      toast(t('pks.arr.got', { n: state().chips.hero }), 'good', 3200);
    };
    const begin = async () => {
      if (!pkCanSit(g)) return;
      if (!swapped()) {
        if (bank() > 0 && !(await choose<boolean>(t('pks.arr.skipTitle'), t('pks.arr.skipText', { n: bank() }), [{ label: t('pks.arr.toDesk'), value: false, kind: 'primary' }, { label: t('pks.arr.sitNow'), value: true }], { cancel: false }))) return;
        if (!swapped()) PK.submit(state(), 'hero', { t: 'exchange', n: 0 });
      }
      Sound.se('select'); g.flags[sat] = true; save();
    };
    // NPC：メダルのある人は受付へ行ってから席へ。順番に出て、入口で重ならないようにする
    const step = new Map<NpcId, { ph: 'wait' | 'go' | 'at' | 'seat' | 'done'; at: number }>(npcs.map((p, k) => [p, { ph: 'wait', at: 900 + k * 1500 }]));
    let clock = 0;
    const toSeat = (id: NpcId) => { const a = g.actors[id], sp = PK_STANDS[seats.indexOf(id)] ?? PK_STANDS[1]; a.goal = undefined; a.route = []; a.path = []; return a.pos.room === HALL ? setPathTo(g, a, sp.x, sp.y) : setRouteTo(g, a, HALL, sp); };
    const deskSpot = (id: NpcId) => ({ x: SERVICE_TILE.x + (seats.indexOf(id) % 2 ? 1 : -1), y: SERVICE_TILE.y + 1 });
    const hooks: HallHooks = {
      title: () => t('pks.arr.title'), timeText: () => '', noReady: true, ready: () => {}, screenHidden: () => true, approach: () => null, talk: () => [],
      greet: (npc) => ({ text: pkLine(npc as CharId, 'open', 'hall') }),
      notes: () => [], door: () => false,
      urge: () => (pkCanSit(g) ? null : t(swapped() || !bank() ? 'pks.arr.prompt' : 'pks.arr.promptDesk')),
      desk: { items: () => [], buy: () => null }, reception: exchange,
      fieldAct: () => (pkCanSit(g) ? { act: t('pks.arr.act'), prompt: t('pks.arr.sit'), run: () => void begin() } : null),
      move(dt) {
        clock += dt;
        for (const id of npcs) {
          const a = g.actors[id], m = step.get(id)!, idle = !a.step && !a.path.length && !a.route.length;
          if (m.ph === 'wait' && clock >= m.at) { m.ph = (state().bank[id] ?? 0) > 0 && setRouteTo(g, a, RECEPTION, deskSpot(id)) ? 'go' : 'seat'; if (m.ph === 'seat') toSeat(id); }
          else if (m.ph === 'go' && idle) {
            const sp = deskSpot(id);
            if (a.pos.room === RECEPTION && (a.pos.x === sp.x && a.pos.y === sp.y || !setPathTo(g, a, sp.x, sp.y))) { m.ph = 'at'; m.at = clock + DESK_MS; a.pos.dir = 'up'; }
            else if (a.pos.room !== RECEPTION && !setRouteTo(g, a, RECEPTION, sp)) { m.ph = 'seat'; toSeat(id); }
          } else if (m.ph === 'at' && clock >= m.at) { m.ph = 'seat'; toSeat(id); m.at = clock; }
          else if (m.ph === 'seat' && idle) {
            const sp = PK_STANDS[seats.indexOf(id)];
            if (a.pos.room === HALL && sp && a.pos.x === sp.x && a.pos.y === sp.y) { a.pos.dir = sp.dir; m.ph = 'done'; }
            else if (clock - m.at > 700) { m.at = clock; toSeat(id); }
          }
          moveActor(g, a, dt, speedOf(id));
        }
      },
      finish: restore,
    };
    await runHall(slot, hooks, { left: () => 1, total: 1, over: () => !!g.flags[sat], screen: async () => {} });
  } else setMatchFurniture('pk');
  if (!g.flags[trained]) {
    await fade(true, 260);
    const run = pkPractice(['hero', ...seats], (p) => (p === 'hero' ? t('pk.you') : shortName(g, p)), g.hero.gender);
    await fade(false, 260);
    await run;
    g.flags[trained] = true; save();
  }
}
