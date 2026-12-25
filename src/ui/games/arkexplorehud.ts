/**
 * PANDEMIC ARK 探索の手持ちの札・スタンプ・拾う/納品の演出（2026-12-10 本人 OK、design_1211 ARK 探索 UI 17 枚）。
 * - 右下の札：手持ち 4 マス（空き／満）と「物資 12/56」。物資が増えると光の帯が左から右へ走る。満杯は橙に明滅
 * - スタンプ：小さい 1 ボタンから 4 つ（助けて・OK/ありがとう・市民アピール・警戒）が放射状に開く。
 *   出すと自分の頭の上に吹き出し（見えている人にだけ見える）。会議の公開記録には載らない
 * - 拾う：頭の上に光と「+1」、SE。納品：光と SE。満杯：SE（iPhone の小さいスピーカーでも聞こえる音、tools/se/ark_explore_se.py）
 */
import { h, openLayer, closeLayer, setHidden } from '../dom';
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { addFieldPop, stampBubbleText } from '../fieldpop';
import { requestRender } from '../../display/renderGate';
import type { CharId } from '../../data/characters';
import {
  ARK2_RULES,
  ARK2_STAMPS,
  ARK2_STAMP_COOL,
  ARK2_STAMP_SHOW,
  ark2Visible,
  type Ark2State,
  type Ark2StampKind,
} from '../../matches/ark_deduction';
import './arkexplorehud.css';

const ART = (n: string) => `${import.meta.env.BASE_URL}assets/ui/ark/explore/${n}.png`;
const img = (n: string, cls = '') => h('img', { class: cls, src: ART(n), alt: '', draggable: false });
export const STAMP_NAME: Record<Ark2StampKind, string> = { help: '助けて', ok: 'OK・ありがとう', citizen: '市民アピール', warn: '警戒' };

export interface ArkExploreHud {
  update(): void;
  /** スタンプの扇が開いているか */
  isOpen(): boolean;
  dispose(): void;
}
/** opts.plate＝false で手持ちと物資の札を出さない、opts.visible で頭の上のスタンプを見られる人を決める（PANDEMIC ARK 新、2026-12-12） */
export function installArkExploreHud(s: Ark2State, submit: (kind: Ark2StampKind) => boolean, opts: { plate?: boolean; visible?: (id: CharId) => boolean } = {}): ArkExploreHud {
  const seeable = opts.visible ?? ((id: CharId) => ark2Visible(s, 'hero', id));
  const slots = Array.from({ length: ARK2_RULES.bag }, () => h('i', { class: 'akx-slot' }, img('hand_slot', 'e'), img('hand_slot_full', 'f')));
  const count = h('b', { class: 'akx-count' }, '');
  const flash = img('counter_flash', 'akx-flash');
  const fullFx = img('hand_full_flash', 'akx-full');
  const plate = h('div', { class: 'akx-plate', 'data-testid': 'ark-hand' }, h('div', { class: 'akx-slots' }, slots), count, flash, fullFx);
  let open = false;
  const ring = h(
    'div',
    { class: 'akx-ring' },
    ARK2_STAMPS.map((k, i) =>
      h(
        'button',
        {
          class: `akx-stamp s${i}`,
          'aria-label': STAMP_NAME[k],
          'data-stamp': k,
          // 押した瞬間に反応させる（スティックに指を置いたままでも 2 本目の指が効く。2026-12-23 本人「歩きながら打てるように」）
          onpointerdown: (e: Event) => {
            e.preventDefault();
            e.stopPropagation();
            const b = e.currentTarget as HTMLElement;
            b.classList.add('pressed');
            setTimeout(() => b.classList.remove('pressed'), 120);
            if (submit(k)) Sound.se('arkStamp');
            open = false;
            sync();
          },
        },
        img('stamp_slot', 'bg'),
        img(`stamp_${k}`, 'ic'),
        h('small', null, STAMP_NAME[k]),
      ),
    ),
  );
  const coolEl = h('i', { class: 'akx-cool' });
  const btn = h(
    'button',
    {
      class: 'akx-btn',
      'aria-label': 'スタンプ',
      'data-testid': 'ark-stamp-btn',
      onpointerdown: (e: Event) => {
        e.preventDefault();
        e.stopPropagation();
        if (cooling()) return;
        open = !open;
        btn.classList.add('pressed');
        setTimeout(() => btn.classList.remove('pressed'), 80);
        Sound.se('select');
        sync();
      },
    },
    img('stamp_btn', 'n'),
    img('stamp_btn_pressed', 'p'),
    img('stamp_btn_cool', 'c'),
    coolEl,
    h('small', null, 'スタンプ'),
  );
  const stampBox = h('div', { class: 'akx-stampbox' }, ring, btn);
  const root = h('div', { class: 'akx-hud', 'data-testid': 'ark-explore-hud' }, plate, stampBox);
  const layer = openLayer(root, { name: 'arkExploreHud', modal: false, pausesClock: false });

  const hero = () => s.p.hero!;
  const cooling = () => (hero().nextStamp ?? 0) > s.t;
  let bag = hero().bag;
  let collected = s.collected;
  let wasFull = bag >= ARK2_RULES.bag;
  const shown = new Map<CharId, number>();
  const sync = () => {
    const p = hero();
    const explore = s.phase === 'explore' && p.alive;
    setHidden(root, s.phase !== 'explore');
    setHidden(stampBox, !explore);
    setHidden(plate, opts.plate === false);
    if (opts.plate === false) { stampBox.classList.toggle('open', open && explore && !cooling()); btn.classList.toggle('cool', cooling()); coolEl.style.setProperty('--p', String(cooling() ? Math.max(0, ((p.nextStamp ?? 0) - s.t) / ARK2_STAMP_COOL) : 0)); return; }
    slots.forEach((el, i) => el.classList.toggle('on', i < p.bag));
    count.textContent = `物資 ${s.collected}/${s.target}`;
    plate.classList.toggle('full', p.bag >= ARK2_RULES.bag);
    stampBox.classList.toggle('open', open && explore && !cooling());
    btn.classList.toggle('cool', cooling());
    coolEl.style.setProperty('--p', String(cooling() ? Math.max(0, ((p.nextStamp ?? 0) - s.t) / ARK2_STAMP_COOL) : 0));
  };
  const replay = (el: HTMLElement, cls: string) => {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  };
  const update = () => {
    const p = hero();
    if (opts.plate !== false && p.bag > bag) {
      Sound.se('arkPick');
      addFieldPop({ actor: 'hero', img: ART('fx_pick_burst'), size: 120, text: `+${p.bag - bag}`, ms: 520, rise: 16 });
      for (let i = bag; i < p.bag; i++) if (slots[i]) replay(slots[i], 'pop');
    }
    if (opts.plate !== false && p.bag >= ARK2_RULES.bag && !wasFull) Sound.se('arkFull');
    wasFull = p.bag >= ARK2_RULES.bag;
    if (opts.plate !== false && s.collected > collected) {
      const mine = p.bag < bag;
      if (mine) {
        Sound.se('arkDeliver');
        addFieldPop({ actor: 'hero', img: ART('fx_deliver_burst'), size: 200, text: `+${s.collected - collected}`, color: '#bff3e6', ms: 700, rise: 22 });
      }
      replay(flash, 'run');
    }
    bag = p.bag;
    collected = s.collected;
    // 頭の上のスタンプ：見えている人のものだけ（自分のは自分に見える）
    const game = G.state;
    if (game) {
      const live = (s.stamps ?? []).filter((x) => x.round === s.round && s.t - x.at < ARK2_STAMP_SHOW && s.phase === 'explore');
      const latest = new Map<CharId, (typeof live)[number]>();
      for (const x of live) if (x.from === 'hero' || seeable(x.from)) latest.set(x.from, x);
      for (const [id, x] of latest) {
        const a = game.actors[id];
        if (!a) continue;
        if (shown.get(id) !== x.id) {
          shown.set(id, x.id);
          if (id !== 'hero') Sound.se('arkStamp', { volume: 0.55 });
          requestRender();
        }
        a.bubble = { text: stampBubbleText(x.kind), until: game.simTime + 3600_000 };
      }
      for (const [id] of shown)
        if (!latest.has(id)) {
          shown.delete(id);
          const a = game.actors[id];
          if (a?.bubble?.text.startsWith('§stamp:')) a.bubble = undefined;
          requestRender();
        }
    }
    sync();
  };
  sync();
  return {
    update,
    isOpen: () => stampBox.classList.contains('open'),
    dispose() {
      const game = G.state;
      for (const [id] of shown) {
        const a = game?.actors[id];
        if (a?.bubble?.text.startsWith('§stamp:')) a.bubble = undefined;
      }
      closeLayer(layer);
    },
  };
}
