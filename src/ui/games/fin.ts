/**
 * DAY11 の決勝（id fin、docs/fin.md）の画面の外側：くじ → 競技の題 → 競技 → その競技の勝者 → 優勝。
 * 競技の画面は 1 枚の舞台として最初に作り、描き直しのたびに作り直さない（動きが途中で切れないようにするため）。
 * matchui の描き直しの中には目印だけを返し、舞台は .match の上に重ねる。
 */
import { BGM, Sound, type BgmId } from '../../audio/audio';
import { cheerCut } from '../../core/lateVolume';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { FIN, FIN_NEED, finLive, finWinKey, type FinGame, type FinState, type FinView } from '../../matches/fin';
import { rushRedeal, type RushState } from '../../matches/fin_rush';
import { foe, type Side } from '../../matches/fin_util';
import { face } from '../art';
import { playCheer } from '../latevolume';
import { clear, clockPaused, h, type Child } from '../dom';
import type { HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import { matchSub } from '../slidekit';
import { HB_BG, hbPart } from './fin_hb_ui';
import { BOX_H, BOX_W, art, at, btn, burst, flash, img, npcLine, pic, Seq, setPic, shake, type Host, type Part } from './fin_kit';
import { MON_BG, monPart } from './fin_mon_ui';
import { RUSH_BG, rushPart } from './fin_rush_ui';
import './fin.css';

const PARTS: Record<FinGame, (host: Host) => Part<any>> = { hb: hbPart, mon: monPart, rush: rushPart };
const BG: Record<FinGame, Part['bg']> = { hb: HB_BG, mon: MON_BG, rush: RUSH_BG };
/** 会場を歩く段階は無い（最初から最後まで競技の画面。docs/late_days.md） */
export const finHall: ((slot: MatchSlot, ui: MatchUi) => HallHooks) | undefined = undefined;
const shells = new WeakMap<MatchSlot, Shell>();

export function renderFin(v: FinView, ui: MatchUi): { main: Child } {
  let s = shells.get(ui.slot);
  if (!s) {
    const st = ui.slot.state as FinState;
    // 解いている途中で閉じた早解き：考える時間を足せないように、同じ番号の別の問題から
    if (st.live && st.sub && st.phase === 'play' && st.order[st.idx] === 'rush') rushRedeal(st.sub as RushState);
    finLive(st);
    s = new Shell(ui);
    shells.set(ui.slot, s);
    v = FIN.view(st, v.me === null ? 'spectator' : 'hero');
  }
  s.ui = ui;
  s.mount();
  s.update(v);
  return { main: h('div', { class: 'fn-anchor' }, h('div', { 'data-done-slot': '1' })) };
}

class Shell implements Host {
  root: HTMLElement; box: HTMLElement;
  private stage: HTMLElement; private back: HTMLImageElement; private far: HTMLElement;
  private chips: HTMLElement[]; private clock: HTMLElement; private says: HTMLElement[];
  private seq: Seq | null = null;
  private part: Part<any> | null = null;
  private key = '';
  private v!: FinView;
  private sayT: ReturnType<typeof setTimeout>[] = [];
  private iv: ReturnType<typeof setInterval> | null = null;

  constructor(public ui: MatchUi) {
    this.back = img('bg_hall', 'fn-bg') as HTMLImageElement;
    this.far = h('div', { class: 'fn-far' });
    this.stage = h('div', { class: 'fn-stage' });
    this.clock = h('div', { class: 'fn-clock' });
    this.chips = ([0, 1] as Side[]).map((p) => this.chip(p));
    this.says = [0, 1].map((p) => h('div', { class: `fn-say ${p ? 'r' : 'l'}` }));
    const rules = h('button', { type: 'button', class: 'fn-rules', 'aria-label': t('match.rules'), onclick: () => (this.root.closest('.match')?.querySelector('.mu-rules') as HTMLElement | null)?.click() }, h('span', null, '？'));
    this.box = h('div', { class: 'fn-box' }, this.back, this.stage, ...this.chips, this.clock, rules, ...this.says);
    this.root = h('div', { class: 'fin' }, this.far, this.box, h('div', { class: 'fn-curtain' }));
    this.root.addEventListener('pointerdown', () => this.seq?.skip(), true);
  }
  /** .match の上に重ねる。画面を開き直した時も同じ舞台を使う */
  mount(): void {
    queueMicrotask(() => {
      const m = document.querySelector('.fn-anchor')?.closest('.match');
      if (!m || this.root.parentElement === m) return;
      m.append(this.root);
      const fit = () => {
        if (!this.root.isConnected) return;
        const cs = getComputedStyle(this.root), safe = (k: string) => parseFloat(cs.getPropertyValue(`--safe-${k}`)) || 0;
        const W = this.root.clientWidth, H = this.root.clientHeight, l = safe('left'), r = safe('right');
        const k = Math.min((W - l - r) / BOX_W, H / BOX_H);
        this.box.style.transform = `translate(${l + (W - l - r - BOX_W * k) / 2}px, ${(H - BOX_H * k) / 2}px) scale(${k})`;
      };
      const ro = new ResizeObserver(fit);
      ro.observe(this.root);
      fit();
      this.iv ??= setInterval(() => this.tick(), 200);
    });
  }
  private tick(): void {
    if (!this.root.isConnected) { if (this.iv) clearInterval(this.iv); this.iv = null; this.seq?.kill(); this.part?.dispose?.(); return; }
    const st = this.state(), time = FIN.stage(st).time, mine = !!time && FIN.pending(st).includes('hero') && !this.ui.finished;
    const left = Math.max(0, Math.ceil(this.ui.slot.stageLeft / 1000));
    this.clock.textContent = mine ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : '';
    this.clock.classList.toggle('low', mine && left <= 10);
    if (clockPaused() || document.hidden) return;
    this.part?.tick?.();
  }

  // ---- Host ----
  who = (p: Side): CharId => this.state().players[p];
  name = (p: Side): string => (this.who(p) === 'hero' ? t('fin.you') : this.ui.name(this.who(p)));
  state = (): FinState => this.ui.slot.state as FinState;
  run(f: (q: Seq) => Promise<void>): void {
    this.seq?.kill();
    const q = new Seq();
    this.seq = q;
    void f(q).catch((e) => { if (!q.dead) { console.error(e); } }).finally(() => { if (this.seq === q) this.seq = null; });
  }
  async ready(): Promise<void> { while (clockPaused() || document.hidden) await new Promise((r) => setTimeout(r, 200)); }
  next(): void { if (!this.ui.finished) this.ui.submit({ t: 'next' }); }
  /** 競技の合間：リビングの大画面で見ている人たちの応援を挟んでから、次へ（12-28 本人。D-3290）。競技の状態は触らない */
  private cheering = false;
  private async cheerNext(v: FinView, winner: Side | null): Promise<void> {
    if (this.cheering) return;
    const s = this.ui.state, no = v.results.length;
    const cut = v.me === null ? [] : cheerCut(s, no, winner === null ? null : this.who(winner));
    if (cut.length) {
      this.cheering = true;
      this.seq?.kill();
      this.says.forEach((e, p) => { clearTimeout(this.sayT[p]); e.classList.remove('on'); });
      await playCheer({
        title: winner === null ? t('lvl.cheer.first') : t('lvl.cheer.after', { game: t(`fin.${v.results[no - 1].game}.name`), name: this.name(winner) }),
        screen: ([0, 1] as Side[]).map((p) => ({ id: this.who(p), name: this.name(p), wins: v.wins[p], expr: winner === null ? 'resolve' : p === winner ? 'smile' : 'sad' })),
        rows: cut.map((x) => ({ id: x.npc, text: x.text, expr: x.mood === 'go' ? 'resolve' : x.mood === 'win' ? 'smile' : 'surprise', sideId: x.side, side: t('lvl.cheer.side', { x: x.side === 'hero' ? t('fin.you') : this.ui.name(x.side) }) })),
      });
      this.cheering = false;
    }
    if (this.root.isConnected) this.next();
  }
  think(p: Side): unknown {
    const st = this.state(), id = this.who(p), m = FIN.ai(FIN.view(st, id), buildCtx(this.ui.state, id, 'fin', rngOf(this.ui.state)));
    return FIN.validate(st, id, m) ? m : FIN.defaultMove(st, id);
  }
  npc(p: Side, move: unknown): void { this.ui.npc?.(this.who(p), move); }
  say(p: Side, key: string, stay = false): void {
    const text = npcLine(key, this.who(p)), e = this.says[p];
    if (!text) return;
    clearTimeout(this.sayT[p]);
    e.textContent = text;
    e.classList.add('on');
    if (!stay) this.sayT[p] = setTimeout(() => e.classList.remove('on'), 2600 + text.length * 110);
  }
  async tell(q: Seq, p: Side, key: string): Promise<void> {
    if (this.who(p) === 'hero' || q.dead) { await q.wait(1800); return; }
    this.say(p, key, true);
    const e = this.says[p], nx = h('i', { class: 'fn-nx' }, '▼'); e.append(nx);
    await q.read(2400);
    nx.remove();
    if (!q.dead) e.classList.remove('on');
  }

  // ---- 共通の帯 ----
  private chip(p: Side): HTMLElement {
    return h('div', { class: `fn-chip ${p ? 'r' : 'l'}` }, face(this.who(p), 'fn-face'), h('div', { class: 'fn-cname' }, h('b', null, this.name(p)), h('div', { class: 'fn-wins' }, Array.from({ length: FIN_NEED }, () => h('i', { style: `background-image:url("${art('mon_crown')}")` })))));
  }
  private wins(w: [number, number]): void {
    this.chips.forEach((c, p) => c.querySelectorAll('.fn-wins i').forEach((i, k) => i.classList.toggle('on', k < w[p])));
  }
  private background(b: Part['bg']): void {
    if (this.back.getAttribute('src') !== art(b.src)) { this.back.src = art(b.src); this.far.style.backgroundImage = `url("${art(b.src)}")`; }
    this.back.style.cssText = at(b.x, b.y, b.w);
  }

  update(v: FinView): void {
    const prev = this.v as FinView | undefined;
    this.v = v;
    const key = `${v.phase}:${v.idx}`;
    if (key !== this.key) {
      this.part?.dispose?.();
      this.part = null;
      this.key = key;
      this.seq?.kill();
      this.says.forEach((e, p) => { clearTimeout(this.sayT[p]); e.classList.remove('on'); });
      this.box.classList.remove('won');
      this.root.dataset.phase = v.phase;
      this.root.dataset.game = v.order[v.idx];
      if (prev) this.curtain();
      this.music(v);
      clear(this.stage);
      if (v.phase !== 'won' && v.phase !== 'done') this.wins(v.wins);
      if (v.phase === 'play') {
        this.part = PARTS[v.order[v.idx]](this);
        this.background(this.part.bg);
        this.stage.append(this.part.el);
      } else if (v.phase === 'draw') this.draw(v);
      else if (v.phase === 'intro') this.intro(v);
      else if (v.phase === 'won') this.won(v);
      else this.done(v);
    }
    // 残り時間は 0.2 秒ごとに書きかえるので、自分の番が終わった時はここですぐ消す（次の場面の見出しに重なる）
    const st = this.state();
    if (!FIN.stage(st).time || !FIN.pending(st).includes('hero')) this.clock.textContent = '';
    if (v.phase === 'play' && v.sub) this.part?.update(v.sub, v);
  }
  /** 競技ごとの曲。くじと競技の合間はいつもの曲、優勝の場面は一度静かにする（曲がまだ登録されていない間は、いつもの曲のまま） */
  private music(v: FinView): void {
    const id = `match_fin_${v.order[v.idx]}` as BgmId;
    if (v.phase === 'done') Sound.bgm(null, 900);
    else Sound.bgm((v.phase === 'intro' || v.phase === 'play') && BGM[id]?.file ? id : 'match_main', 900);
  }
  private curtain(): void {
    const c = this.root.querySelector('.fn-curtain') as HTMLElement;
    c.animate([{ opacity: 1 }, { opacity: 1, offset: 0.25 }, { opacity: 0 }], { duration: 620, easing: 'ease-out' });
  }
  private hall(): void { this.background({ src: 'bg_hall', x: -120, y: -110, w: 1720 }); }

  // ---- くじ ----
  private draw(v: FinView): void {
    this.hall();
    Sound.preload(['fhxOpen', 'shuffle', 'fhxRoll', 'fhxFlip', 'finDrop']);
    const l = pic(this.who(0), 'resolve', 'fn-duel l'), r = pic(this.who(1), 'resolve', 'fn-duel r');
    const title = h('div', { class: 'fn-title' }, h('small', null, 'FINAL'), h('b', null, t('fin.title')), h('span', { class: 'fn-sub' }, matchSub('fin')));
    const line = h('div', { class: 'fn-line', style: 'top:560px' });
    const cards = v.order.map((g, i) => h('div', { class: 'fn-lot', style: `left:${740 + (i - 1) * 270 - 115}px;top:190px;opacity:0` },
      h('div', { class: 'fn-lot-in' }, h('div', { class: 'fn-lot-b' }, img('em_final')), h('div', { class: 'fn-lot-f' }, h('small', null, t('fin.nth', { n: i + 1 })), img(`em_final_${g}`), h('b', null, t(`fin.${g}.name`))))));
    const go = btn(t('fin.toFirst'), () => void this.cheerNext(v, null), { cls: 'fn-go', style: 'opacity:0;pointer-events:none' });
    this.stage.append(l, r, title, ...cards, line, go);
    this.run(async (q) => {
      q.se('fhxOpen');
      void q.play(l, [{ transform: 'translateX(-420px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 700);
      await q.play(r, [{ transform: 'translateX(420px) scaleX(1)', opacity: 0 }, { transform: 'none', opacity: 1 }], 700);
      q.se('finDrop');
      await q.play(title, [{ transform: 'translateX(-50%) scale(2.2)', opacity: 0 }, { transform: 'translateX(-50%) scale(1)', opacity: 1 }], 420);
      flash(q, this.box, '#ffe2a0', 420, 0.55); shake(q, this.stage, 8);
      if (q.dead) return;
      this.say(1, 'open', true);
      await q.wait(1700);
      line.textContent = t('fin.draw.line');
      void q.play(title, [{ opacity: 1 }, { opacity: 0 }], 300);
      void q.play(l, [{ opacity: 1 }, { opacity: 0.34 }], 400); void q.play(r, [{ opacity: 1 }, { opacity: 0.34 }], 400);
      for (const c of cards) { q.se('cardSlide'); await q.play(c, [{ transform: 'translateY(-560px) rotate(-14deg)', opacity: 1 }, { transform: 'none', opacity: 1 }], 330); }
      await q.wait(250);
      // 混ぜる：3 枚の位置を入れ替える
      q.se('shuffle');
      for (const [a, b] of [[0, 1], [1, 2], [0, 2], [0, 1], [1, 2], [0, 2]]) {
        const d = (b - a) * 270;
        await Promise.all([q.play(cards[a], [{ transform: 'none', zIndex: '2' }, { transform: `translate(${d / 2}px,-46px) rotate(5deg)` }, { transform: `translate(${d}px,0)` }], 190), q.play(cards[b], [{ transform: 'none', zIndex: '1' }, { transform: `translate(${-d / 2}px,46px) rotate(-5deg)` }, { transform: `translate(${-d}px,0)` }], 190)]);
        cards[a].style.transform = cards[b].style.transform = 'none';
      }
      await q.wait(300);
      for (const c of cards) {
        q.se('fhxRoll');
        const lift = c.querySelector('.fn-lot-in')!;
        await q.play(c, [{ transform: 'none' }, { transform: 'translateY(-26px) scale(1.07)' }], 620);
        q.se('fhxFlip');
        await q.play(lift, [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], 380);
        burst(q, this.stage, c.offsetLeft + 115, 350, { n: 14, r: 170 });
        await q.play(c, [{ transform: 'translateY(-26px) scale(1.07)' }, { transform: 'none' }], 260);
        await q.wait(420);
      }
      line.textContent = t(v.only ? 'fin.only' : 'fin.need');
      await q.play(line, [{ transform: 'translateX(-50%) scale(.9)', opacity: 0 }, { transform: 'translateX(-50%) scale(1)', opacity: 1 }], 300);
      await q.play(go, [{ opacity: 0 }, { opacity: 1 }], 250);
      go.style.pointerEvents = '';
    });
  }

  // ---- 競技の題 ----
  private intro(v: FinView): void {
    const g = v.order[v.idx], ahead = ([0, 1] as Side[]).filter((p) => v.wins[p] === FIN_NEED - 1);
    // 優勝が懸かる競技は、始まる前に知らせる
    const decide = v.only || !ahead.length ? '' : ahead.length > 1 ? t('fin.decide.both') : t('fin.decide.one', { name: this.name(ahead[0]) });
    this.background(BG[g]);
    const em = img(`em_final_${g}`, 'fn-in-em'), name = h('div', { class: 'fn-in-name' }, h('small', null, v.only ? 'FINAL' : t('fin.nth', { n: v.idx + 1 }), decide ? h('i', { class: 'decide' }, decide) : null), h('b', null, t(`fin.${g}.name`)), h('em', null, t(`fin.${g}.goal`)));
    const pts = [0, 1, 2].map((i) => h('div', { class: 'fn-in-pt' }, h('i', null, img(INTRO_ICON[g][i])), h('p', null, t(`fin.${g}.pt.${i}`))));
    const go = btn(t('fin.start'), () => { Sound.se('finDrop'); this.next(); }, { cls: 'fn-go', style: 'opacity:0;pointer-events:none' }); // 出そろう前の、見えないボタンは押せない
    const veil = h('div', { class: 'fn-veil' });
    this.stage.append(veil, em, name, ...pts, go);
    pts.forEach((e, i) => { e.style.left = `${100 + i * 435}px`; e.style.opacity = '0'; });
    this.run(async (q) => {
      q.se('fhxOpen');
      await q.play(em, [{ transform: 'translate(-50%,0) scale(2.6) rotate(-20deg)', opacity: 0 }, { transform: 'translate(-50%,0) scale(1) rotate(0deg)', opacity: 1 }], 460);
      q.se('finDrop'); shake(q, this.stage, 9); burst(q, this.stage, 740, 170, { n: 22, r: 260 });
      await q.play(name, [{ opacity: 0, transform: 'translate(-50%,16px)' }, { opacity: 1, transform: 'translate(-50%,0)' }], 320);
      await q.wait(350);
      for (const e of pts) { q.se('cardSlide'); await q.play(e, [{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'none' }], 300); await q.wait(120); }
      await q.play(go, [{ opacity: 0 }, { opacity: 1 }], 220);
      go.style.pointerEvents = '';
      // 次の場面へ進んだ後に出すと、消えないまま駒を選ぶ窓にかぶさる（12-25 通し）
      if (q.dead) return;
      this.say(1, `intro.${g}`, true);
    });
  }

  // ---- その競技の勝者 ----
  private won(v: FinView): void {
    this.hall();
    this.box.classList.add('won'); // 題が上の真ん中に出る場面。吹き出しを左右の人の幅に収める
    const last = v.results[v.results.length - 1], w = last.winner, need = v.only ? 1 : FIN_NEED, over = Math.max(...v.wins) >= need;
    const before: [number, number] = [...v.wins]; before[w]--;
    this.wins(before);
    const P = ([0, 1] as Side[]).map((p) => pic(this.who(p), 'normal', `fn-duel ${p ? 'r' : 'l'}`));
    const head = h('div', { class: 'fn-title small' }, h('small', null, t(v.only ? 'fin.title' : 'fin.nth', { n: v.idx + 1 })), h('b', null, t(`fin.${last.game}.name`)));
    const tally = h('div', { class: 'fn-tally' }, h('b', null, String(before[0])), h('i', null, '−'), h('b', null, String(before[1])));
    const res = h('div', { class: `fn-winner ${w ? 'r' : 'l'}`, style: 'opacity:0' }, h('small', null, t('fin.winner')), h('b', null, this.name(w)));
    const line = h('div', { class: 'fn-line', style: 'top:560px;opacity:0' }, over ? '' : v.wins[0] === v.wins[1] ? t('fin.tied') : t('fin.reach', { name: this.name(w) }));
    const go = btn(t(over ? 'fin.toEnd' : 'fin.toNext'), () => (over ? this.next() : void this.cheerNext(v, w)), { cls: 'fn-go', style: 'opacity:0;pointer-events:none' });
    this.stage.append(...P, head, tally, res, line, go);
    this.run(async (q) => {
      q.se('finDrop');
      await q.play(head, [{ opacity: 0, transform: 'translateX(-50%) scale(1.5)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], 380);
      await q.wait(500);
      q.se('fhxRoll');
      // 光が 2 人の間を行き来して、勝った人で止まる
      for (let i = 0; i < 5; i++) { const p = (i + (w === 0 ? 0 : 1)) % 2; P[p].classList.add('lit'); P[1 - p].classList.remove('lit'); await q.wait(150 + i * 60); }
      P[w].classList.add('lit'); P[1 - w].classList.remove('lit');
      setPic(P[w], this.who(w), 'smile'); setPic(P[1 - w], this.who(foe(w)), 'sad');
      q.se(w === 0 && this.who(0) === 'hero' ? 'fhxWin' : 'rankTop'); flash(q, this.box, '#ffe2a0', 520, 0.6); shake(q, this.stage, 8);
      void q.play(P[1 - w], [{ filter: 'brightness(1)' }, { filter: 'brightness(.42) grayscale(.5)' }], 500);
      await q.play(res, [{ opacity: 0, transform: 'scale(1.8)' }, { opacity: 1, transform: 'scale(1)' }], 380);
      burst(q, this.stage, w ? 1200 : 280, 360, { n: 26, r: 300 });
      await q.wait(500);
      // 王冠の印が、勝った人の名前の横へ飛ぶ
      const c = img('crown', 'fn-flycrown'), tx = w ? 1480 - 128 : 118, big = tally.querySelectorAll('b')[w];
      this.stage.append(c);
      await q.play(c, [{ transform: 'translate(-50%,-50%) translate(740px,300px) scale(0)' }, { transform: 'translate(-50%,-50%) translate(740px,300px) scale(1)' }], 300);
      await q.wait(250);
      await q.play(c, [{ transform: 'translate(-50%,-50%) translate(740px,300px) scale(1)' }, { transform: `translate(-50%,-50%) translate(${tx}px,52px) scale(.16)` }], { duration: 480, easing: 'cubic-bezier(.6,0,.9,.6)' });
      c.remove(); q.se('chip'); this.wins(v.wins);
      big.textContent = String(v.wins[w]);
      await q.play(big, [{ transform: 'scale(1.9)' }, { transform: 'scale(1)' }], 320);
      if (q.dead) return;
      this.say(w, finWinKey(v.wins, need), true); if (this.who(w) === 'hero') this.say(foe(w), over ? 'loseAll' : 'lose', true);
      if (line.textContent) await q.play(line, [{ opacity: 0 }, { opacity: 1 }], 260);
      await q.play(go, [{ opacity: 0 }, { opacity: 1 }], 250);
      go.style.pointerEvents = '';
    });
  }

  // ---- 優勝 ----
  private done(v: FinView): void {
    this.hall();
    this.wins(v.wins);
    const w: Side = v.wins[1] > v.wins[0] ? 1 : 0, only = !!v.only;
    const P = pic(this.who(w), 'normal', 'fn-champ'), crown = img('crown', 'fn-champ-crown'), beam = h('div', { class: 'fn-beam' });
    const res = h('div', { class: 'fn-champ-name', style: 'opacity:0' }, h('small', null, t(only ? 'fin.winner' : 'fin.champion')), h('b', null, this.name(w)));
    const go = btn(t('match.toResult'), () => { Sound.se('confirm'); (this.root.closest('.match')?.querySelector('.fn-anchor .btn') as HTMLElement | null)?.click(); }, { cls: 'fn-go', style: 'opacity:0;pointer-events:none' });
    const dark = h('div', { class: 'fn-dark' });
    this.stage.append(dark, beam, P, crown, res, go);
    crown.style.opacity = '0'; P.style.opacity = '0'; beam.style.opacity = '0';
    this.run(async (q) => {
      await q.wait(500);
      q.se('finDrop');
      await q.play(beam, [{ opacity: 0 }, { opacity: 1 }], 300);
      await q.wait(500);
      await q.play(P, [{ opacity: 0, transform: 'translateX(-50%) translateY(30px)' }, { opacity: 1, transform: 'translateX(-50%)' }], 800);
      await q.wait(500);
      q.se('fhxRoll');
      setPic(P, this.who(w), 'resolve');
      await q.play(crown, [{ opacity: 0, transform: 'translate(-50%,-260px)' }, { opacity: 1, transform: 'translate(-50%,-120px)', offset: 0.4 }, { opacity: 1, transform: 'translate(-50%,0)' }], { duration: 2200, easing: 'cubic-bezier(.5,0,.4,1)' });
      q.se('rankTop'); q.se('jingle', 0.8);
      if (!q.dead) Sound.bgm('match_main', 1600);
      setPic(P, this.who(w), 'smile');
      void q.play(dark, [{ opacity: 1 }, { opacity: 0 }], 500);
      flash(q, this.box, '#fff0c0', 700, 0.95); shake(q, this.stage, 12, 520);
      for (const [x, y] of [[740, 200], [420, 260], [1060, 260]]) burst(q, this.stage, x, y, { n: 26, r: 380, ms: 1300, size: 12 });
      await q.play(res, [{ opacity: 0, transform: 'translateX(-50%) scale(2)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], 460);
      await q.wait(700);
      if (q.dead) return;
      this.say(w, 'champion', true);
      for (let i = 0; i < 3 && !q.fast; i++) { burst(q, this.stage, 300 + i * 440, 180, { n: 20, r: 300, ms: 1400, size: 11 }); await q.wait(420); }
      await q.play(go, [{ opacity: 0 }, { opacity: 1 }], 300);
      go.style.pointerEvents = '';
    });
  }
}
const INTRO_ICON: Record<FinGame, string[]> = { hb: ['hb_hit', 'hb_blow', 'gate_open'], mon: ['cloth_navy', 'crown', 'sk_leap'], rush: ['rush_blocks', 'cart', 'crown_fallen'] };
