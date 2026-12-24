/**
 * クラウン・ゲートの締切の後の全画面の公開（2026-12-11 本人の確定：アセンブルパズルの説明のような大画面で、
 * 全員の顔が素早く一人ずつ、締切前に選んだ門へ向かう。門の実物はホールに置かない。超過した門は最後に赤く光って全員 0 点を見せ場に。
 * 公開は 1 ラウンド 10 秒前後。全員の行き先を全部見せる）。
 *
 * 流れ：ホールのスクリーンから枠が広がる → 小太鼓のロール → 顔が 1 人ずつ門へ（0.42 秒ごと、入るたびに人数が増える）
 * → 定員内の門に点が付く → 超過した門が赤く光って「定員超過・全員 0 点」→ 結果の表へ。
 * 顔の順は、ラウンドごとに決まった並び（毎回同じ人から始まらない）。超過した門の「定員を超えた分」の人だけは最後に回す
 * （最後の一人が入るまで、あふれるかどうか分からない）。タップで早送り。
 *
 * 結果（誰がどの門・人数・点）は確定した view.history から作る。ここは見せ方だけで、点や順位は変えない。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { GATES, capOf, ptsOf, type CgView, type Gate } from '../../matches/cg';
import { bgUrl, day12, day12Url, face } from '../art';
import { closeLayer, h, openLayer, type Layer } from '../dom';
import './cgreveal.css';

/** 顔が門へ向かう順（ラウンドごとに決まる並び。超過した門の、定員を超えた分の人を最後に） */
export function revealOrder(v: CgView, round: number): CharId[] {
  const res = v.history[round];
  const c = v.conf[round];
  let x = (round + 1) * 2654435761 >>> 0;
  const rnd = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; };
  const order = [...v.players];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  const late: CharId[] = [];
  const seen: Record<string, number> = {};
  const head = order.filter((p) => {
    const g = res.picks[p];
    seen[g] = (seen[g] ?? 0) + 1;
    if (res.over[g] && seen[g] > capOf(c, g)) { late.push(p); return false; }
    return true;
  });
  return [...head, ...late];
}

/** 全画面の公開を流す。閉じたら（見終えた・飛ばした）解決する */
export function playGateReveal(v: CgView, round: number, name: (id: CharId) => string): Promise<void> {
  return new Promise((resolve) => {
    const res = v.history[round];
    const c = v.conf[round];
    const me = v.self as CharId;
    const day = G.state?.day ?? 3;
    const counts: Record<Gate, number> = { red: 0, blue: 0, white: 0 };
    const counter = {} as Record<Gate, HTMLElement>;
    const slot = {} as Record<Gate, HTMLElement>;
    const col = {} as Record<Gate, HTMLElement>;
    const door = {} as Record<Gate, HTMLImageElement | null>;
    const stamp = {} as Record<Gate, HTMLElement>;
    const capText = (g: Gate) => (capOf(c, g) === Infinity ? `${counts[g]}` : `${counts[g]} / ${capOf(c, g)}`);
    for (const g of GATES) {
      counter[g] = h('div', { class: 'cgx-count' }, capText(g));
      slot[g] = h('div', { class: 'cgx-slot' });
      stamp[g] = h('div', { class: 'cgx-stamp' });
      door[g] = day12(`gate_${g}_closed`, 'cgx-door') as HTMLImageElement | null;
      col[g] = h('div', { class: `cgx-gate g-${g}` },
        h('div', { class: 'cgx-gtop' }, door[g], h('div', { class: 'cgx-glabel' },
          h('b', null, t(`cgx.door.${g}`)),
          h('small', null, g === 'white' ? t('cgx.ruleWhite', { pts: ptsOf(c, g) }) : t('cgx.rule', { cap: capOf(c, g), pts: ptsOf(c, g) })),
          counter[g])),
        slot[g], stamp[g]);
    }
    const chips = new Map<CharId, HTMLElement>();
    const queue = h('div', { class: 'cgx-queue' });
    for (const p of v.players) {
      const el = h('div', { class: `cgx-chip${p === me ? ' me' : ''}` }, face(p), h('span', { class: 'nm' }, p === me ? t('cgx.you') : name(p)), h('b', { class: 'cgx-gain' }));
      chips.set(p, el);
      queue.append(el);
    }
    const hint = h('div', { class: 'cgx-hint' }, t('cgx.skip'));
    const banner = h('div', { class: 'cgx-banner' });
    const bg = bgUrl('tut_bg_cg');
    const frame = h('div', { class: 'cgx-frame' },
      h('div', { class: 'cgx-head' }, h('small', null, t('cgx.head', { d: day })), h('b', null, t('cg.revealTitle', { n: round + 1 }))),
      h('div', { class: 'cgx-gates' }, GATES.map((g) => col[g])),
      queue, banner, hint);
    const root = h('div', { class: 'overlay cgx', style: bg ? `--cgx-bg:url("${bg}")` : '' }, frame);
    let layer: Layer;
    const order = revealOrder(v, round);
    let i = 0;
    let stage: 'fly' | 'safe' | 'over' | 'end' | 'closed' = 'fly';
    const timers: ReturnType<typeof setTimeout>[] = [];
    const later = (ms: number, f: () => void) => { timers.push(setTimeout(f, ms)); };
    const clearTimers = () => { while (timers.length) clearTimeout(timers.pop()!); };

    /** 1 人を門へ動かす（FLIP：今の位置を測ってから移し、差分を戻してから消す） */
    const land = (p: CharId, quiet = false) => {
      const g = res.picks[p];
      const el = chips.get(p)!;
      const first = el.getBoundingClientRect();
      slot[g].append(el);
      if (!quiet) {
        const last = el.getBoundingClientRect();
        el.style.transform = `translate(${first.left - last.left}px, ${first.top - last.top}px) scale(1.25)`;
        el.getBoundingClientRect();
        el.classList.add('fly');
        el.style.transform = '';
      }
      counts[g]++;
      // 2 段になる人数から顔を小さくする（前は 9 人からで、4〜8 人の時に人数の数字に重なり、枠の下へはみ出した）
      slot[g].classList.toggle('dense', counts[g] > 3);
      slot[g].classList.toggle('dense2', counts[g] > 8);
      counter[g].textContent = capText(g);
      const cap = capOf(c, g);
      col[g].classList.toggle('full', counts[g] === cap);
      col[g].classList.toggle('brim', counts[g] > cap);
      if (res.auto.includes(p)) el.append(h('small', { class: 'cgx-auto' }, t('cg.auto')));
      if (quiet) return;
      if (counts[g] > cap) { counter[g].classList.remove('bump'); void counter[g].offsetWidth; counter[g].classList.add('bump'); }
      Sound.se(counts[g] === cap ? 'cgxFull' : 'cgxLand', { gap: 0 });
    };
    const safeStep = () => {
      stage = 'safe';
      let any = false;
      for (const g of GATES) {
        if (res.over[g] || !counts[g]) continue;
        any = true;
        col[g].classList.add('win');
        const u = day12Url(`gate_${g}_open`);
        if (door[g] && u) door[g]!.src = u;
        stamp[g].textContent = `+${ptsOf(c, g)}`;
        stamp[g].className = 'cgx-stamp gain';
      }
      for (const p of v.players) if (!res.over[res.picks[p]]) { const el = chips.get(p)!; el.classList.add('got'); el.querySelector('.cgx-gain')!.textContent = `+${res.gain[p]}`; }
      if (!counts.red && !counts.blue && !counts.white) return;
      if (any) Sound.se('cgxSafe');
    };
    const overStep = () => {
      stage = 'over';
      const bad = GATES.filter((g) => res.over[g]);
      for (const g of bad) {
        col[g].classList.add('burst');
        const u = day12Url(`gate_${g}_overcapacity`);
        if (door[g] && u) door[g]!.src = u;
        stamp[g].replaceChildren(h('b', null, t('cgx.over')), h('span', null, t('cgx.overAll')));
        stamp[g].className = 'cgx-stamp over';
        for (const p of v.players) if (res.picks[p] === g) { const el = chips.get(p)!; el.classList.add('zero'); el.querySelector('.cgx-gain')!.textContent = '+0'; }
      }
      if (bad.length) { frame.classList.add('shake'); Sound.se('cgxOver'); }
      else { banner.textContent = t('cgx.safeAll'); banner.classList.add('on'); }
    };
    const endStep = () => {
      stage = 'end';
      hint.textContent = t('cgx.next');
      hint.classList.add('next');
      later(2600, close);
    };
    const close = () => {
      if (stage === 'closed') return;
      stage = 'closed';
      clearTimers();
      root.classList.add('out');
      setTimeout(() => { closeLayer(layer); resolve(); }, 380);
    };
    /** 早送り：残りの人を一度に門へ入れ、点と超過をすぐ見せる */
    const skip = () => {
      if (stage === 'end') { close(); return; }
      if (stage === 'closed') return;
      clearTimers();
      while (i < order.length) land(order[i++], true);
      if (stage === 'fly') safeStep();
      if (stage === 'safe') overStep();
      endStep();
    };
    const next = () => {
      if (stage !== 'fly') return;
      const p = order[i++];
      if (!p) { later(450, () => { safeStep(); later(res.over.red || res.over.blue ? 1100 : 500, () => { overStep(); later(900, endStep); }); }); return; }
      land(p);
      // 最後の数人は少しためる（あふれるかどうかの間）
      const left = order.length - i;
      later(left < 2 ? 640 : 420, next);
    };
    root.addEventListener('click', skip);
    // sticky：後から開き直される競技の画面（match）より上に残す
    layer = openLayer(root, { modal: true, pausesClock: false, name: 'cgReveal', onCancel: skip, sticky: true });
    requestAnimationFrame(() => frame.classList.add('in'));
    later(380, () => Sound.se('cgxRoll'));
    later(1650, next);
  });
}
