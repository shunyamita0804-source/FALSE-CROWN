/**
 * 競技の途中の「1対1の時間」の画面（2026-12-28 本人の決定。D-3290、docs/late_volume.md）。DAY9 ポーカーの差し向かい（pkstage.ts）と、DAY10 フォートの幕間の会議室（fort.ts）が同じ部品を使う。
 *
 * show(view) は状態から描く作り。前の view との差を見て、新しい台詞だけを順に出す。回が替わる時は、2人の顔の札を先に見せる。
 * 座標は 844×390 の設計の大きさ（.duo-w の中）。左に相手の立ち絵、右に話の記録、下に選べる事。
 */
import { Sound } from '../../audio/audio';
import type { CharId } from '../../data/characters';
import FACETALK from '../../data/facetalk.json';
import { lineIf } from '../../i18n/data';
import { t } from '../../i18n/i18n';
import type { Pair } from '../../matches/pairs';
import { bgUrl, face, portraitUrl } from '../art';
import { append, clear, clockPaused, h, type Child } from '../dom';
import './duoroom.css';

export interface DuoLine { id: string; who: CharId; text: string; expr?: string; mark?: { text: string; cls: string } }
export interface DuoOpt { k: string; label: Child; sub?: Child; cls?: string; on?: boolean; disabled?: boolean; run(): void }
export interface DuoView {
  /** 何回目か（0 から）と、全部の回の組 */
  no: number; meets: Pair[][];
  me: CharId; mate: CharId | null;
  lines: DuoLine[];
  /** 選べる事の上の1行。wait は待っている時の弱い見た目 */
  prompt: Child; wait?: boolean;
  /** 選べる事の代わりに置く物（砦の選び方・札） */
  extra?: Child; opts: DuoOpt[];
}
export interface DuoHost {
  name(p: CharId): string;
  title: string; bg: string;
  /** 最初の回の前に1度だけ出す説明 */
  rules: string[];
  /** 残り時間（ミリ秒。0 なら出さない） */
  left(): number;
  /** 見せている間は時計を止める：残りを ms に戻す。null は最初から（回の始まりの札の間） */
  hold(ms: number | null): void;
  /** その回の組が席を立つ時の様子（外から見える手がかり） */
  seen(no: number, pair: Pair): string;
}

/** その人の言葉（data/facetalk.json。{n}＝第何回、{k}{a}{b}＝砦の番号） */
export function duoSay(who: CharId, key: string, vars: Record<string, number> = {}): string {
  const src = (FACETALK.people as unknown as Record<string, Record<string, string>>)[who]?.[key];
  return ((src && lineIf(src)) || t(`duo.say.${key}`)).replace(/\{(\w)\}/g, (_, k: string) => String(vars[k] ?? ''));
}
/** 主人公の言葉（性別や職業で口調を変えない短い文） */
export const duoHero = (key: string, vars: Record<string, number> = {}): string => t(`duo.hero.${key}`, vars);

const auto = () => !!(window as unknown as { __fcReadAuto?: boolean }).__fcReadAuto;

export class DuoRoom {
  readonly root: HTMLElement;
  /** 札・説明・新しい台詞を見せている間。この間は NPC の手を待たせる */
  busy = false;
  private w = h('div', { class: 'duo-w' });
  private man = h('div', { class: 'duo-man' });
  private title = h('div', { class: 'duo-title' });
  private log = h('div', { class: 'duo-log' });
  private prompt = h('div', { class: 'duo-prompt' });
  private extra = h('div', { class: 'duo-extra' });
  private opts = h('div', { class: 'duo-opts' });
  private card = h('div', { class: 'duo-card' });
  private clock = h('b');
  private no = -1;
  private seenIds = new Set<string>();
  private quiet = 0;
  private keep: number | null = null;
  private taps = 0;
  private rush = false;
  private dead = false;
  private obs: ResizeObserver | null = null;
  private tick: ReturnType<typeof setInterval>;
  private queue: Promise<void> = Promise.resolve();

  constructor(private host: DuoHost) {
    this.root = h('div', { class: 'duo', 'data-duo': '1' }, h('div', { class: 'duo-bg', style: `background-image:url(${bgUrl(host.bg) ?? ''})` }), h('div', { class: 'duo-shade' }), this.w);
    append(this.w, [this.man, h('div', { class: 'duo-side' }, this.title, this.log, this.prompt, this.extra, this.opts), this.card]);
    this.root.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('button')) { this.taps++; this.rush = true; } });
    this.tick = setInterval(() => {
      if (this.busy) this.host.hold(this.keep);
      const left = this.host.left();
      this.clock.textContent = left > 0 ? t('duo.sec', { n: Math.ceil(left / 1000) }) : '';
      this.clock.classList.toggle('low', left > 0 && left < 10_000);
    }, 200);
  }
  mount(parent: HTMLElement): void {
    if (this.root.parentElement === parent) return;
    parent.append(this.root);
    this.obs?.disconnect();
    this.obs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.fit());
    this.obs?.observe(this.root); this.fit();
  }
  destroy(): void { this.dead = true; this.busy = false; clearInterval(this.tick); this.obs?.disconnect(); this.root.remove(); }
  private fit(): void {
    const W = this.root.clientWidth, H = this.root.clientHeight;
    if (!W || !H) return;
    const s = Math.min(W / 844, H / 390), cs = getComputedStyle(this.root), safe = (k: string) => parseFloat(cs.getPropertyValue(`--safe-${k}`)) || 0;
    const mx = (W - 844 * s) / 2, my = (H - 390 * s) / 2;
    this.w.style.transform = `translate(${mx}px,${my}px) scale(${s})`;
    for (const [k, v] of [['--sl', (safe('left') - mx) / s], ['--sr', (safe('right') - mx) / s], ['--sb', Math.min(14, (safe('bottom') - my) / s * 0.6)]] as const) this.root.style.setProperty(k, `${Math.max(0, v).toFixed(1)}px`);
  }

  /** 読んでいる間（最後の台詞の長さ）。NPC の次の手は、これが 0 になってから */
  hush(): number { return this.busy ? 400 : Math.max(0, this.quiet - performance.now()); }

  // ---------------- 時間 ----------------
  private sleep(ms: number): Promise<void> {
    return new Promise((res) => {
      let left = ms, last = performance.now();
      const step = () => {
        const now = performance.now(), d = Math.min(120, now - last); last = now;
        if (this.dead) { res(); return; }
        if (!clockPaused() && !document.hidden) left -= d * (this.rush ? 6 : 1);
        if (left <= 0) res(); else setTimeout(step, 30);
      };
      setTimeout(step, 20);
    });
  }
  /** 押すまで待つ（▼ を出す） */
  private async press(on: Element): Promise<void> {
    this.rush = false; await this.sleep(300); this.rush = false;
    if (auto()) { await this.sleep(1500); return; }
    const nx = h('i', { class: 'duo-nx' }, '▼'), n = this.taps; on.append(nx);
    while (!this.dead && this.taps === n) await this.sleep(40);
    nx.remove(); this.rush = false;
  }

  // ---------------- 描く ----------------
  /** 今の形に合わせる。前の回から続いている時だけ、動きを付ける（resume：途中のセーブから開いた時は、出ていた台詞をそのまま並べる） */
  show(v: DuoView, resume = false): Promise<void> {
    if (!this.busy) this.keep = this.host.left() || null;
    this.busy = true; return (this.queue = this.queue.then(() => this.draw(v, resume)));
  }
  /** 最後の回が終わった：席を立つ様子を見せてから閉じる */
  close(last: Pair[]): Promise<void> {
    this.busy = true; this.keep = null;
    return (this.queue = this.queue.then(async () => {
      if (this.dead) return;
      this.idle();
      await this.cardOf(h('h2', null, t('duo.over', { title: this.host.title })), [this.leaving(last)], 'end');
      if (this.dead) return;
      this.root.classList.add('out'); await this.sleep(260); this.destroy();
    }));
  }
  private idle(): void { clear(this.prompt); clear(this.extra); clear(this.opts); }
  private leaving(pairs: Pair[]): Child {
    return pairs.map((p) => h('p', { class: 'seen' }, h('span', { class: 'fs' }, face(p[0]), face(p[1])), this.host.seen(this.no, p)));
  }
  private async draw(v: DuoView, resume: boolean): Promise<void> {
    if (this.dead) return;
    if (v.no !== this.no) {
      const before = this.no; this.idle(); if (!resume) this.keep = null;
      if (before < 0 && v.no === 0 && !resume) await this.cardOf(h('h2', null, this.host.title), h('div', { class: 'rules' }, this.host.rules.map((r) => h('p', null, r))), 'rule', true);
      if (this.dead) return;
      const mine = v.meets[v.no].find((p) => p.includes(v.me)) ?? v.meets[v.no][0], rest = v.meets[v.no].filter((p) => p !== mine), a = v.mate ? v.me : mine[0], b = v.mate ?? mine[1];
      const big = (p: CharId, cls: string) => h('div', { class: `ci ${cls}` }, h('img', { src: portraitUrl(p, 'normal'), alt: '', draggable: false }), h('b', null, this.host.name(p)));
      const was = before >= 0 ? v.meets[before]?.filter((p) => !p.includes(v.me)) ?? [] : [];
      const body = [h('div', { class: 'vs' }, big(a, 'l'), h('div', { class: 'mid' }, h('small', null, `${v.no + 1}／${v.meets.length}`), h('h2', null, this.host.title), v.mate ? null : h('p', null, t('duo.outside'))), big(b, 'r')),
        h('div', { class: 'under' }, rest.map((p) => h('p', { class: 'seen' }, h('span', { class: 'fs' }, face(p[0]), face(p[1])), t('duo.rest', { a: this.host.name(p[0]), b: this.host.name(p[1]) }))), was.length ? this.leaving(was) : null)];
      if (!resume) {
        this.card.dataset.no = String(v.no);
        const swap = () => { this.no = v.no; this.stage(v); };
        await this.cardOf(null, body, 'meet', false, swap);
      } else { this.no = v.no; this.stage(v); }
      if (this.dead) return;
    }
    const fresh = v.lines.filter((l) => !this.seenIds.has(l.id));
    if (fresh.length) this.idle();
    for (const l of fresh) {
      this.seenIds.add(l.id);
      if (resume) { this.say(l, v, false); continue; }
      this.rush = false; this.say(l, v, true); await this.sleep(l.who === v.me ? 420 : 620);
      if (this.dead) return;
      if (l.who !== v.me) this.quiet = performance.now() + 700 + l.text.length * 90;
    }
    this.rush = false;
    clear(this.prompt); append(this.prompt, v.prompt); this.prompt.className = `duo-prompt${v.wait ? ' wait' : ''}`;
    clear(this.extra); if (v.extra) append(this.extra, v.extra);
    clear(this.opts); this.opts.className = `duo-opts n${v.opts.length}${v.extra ? ' low' : ''}`;
    append(this.opts, v.opts.map((o) => h('button', { type: 'button', 'data-k': o.k, class: `duo-opt ${o.cls ?? ''}${o.on ? ' on' : ''}`, disabled: !!o.disabled, onclick: o.run }, h('b', null, o.label), o.sub ? h('small', null, o.sub) : null)));
    this.log.scrollTop = this.log.scrollHeight;
    this.host.hold(this.keep); this.busy = false;
  }
  /** 回の始まり：立ち絵と題を入れ替えて、記録を空にする */
  private stage(v: DuoView): void {
    clear(this.log); clear(this.man); clear(this.title); this.quiet = 0;
    this.root.classList.toggle('outside', !v.mate);
    const pair = v.meets[v.no][0];
    append(this.man, v.mate ? h('img', { src: portraitUrl(v.mate, 'normal'), alt: '', draggable: false, 'data-who': v.mate }) : h('div', { class: 'duo-glass' }, pair.map((p, i) => h('img', { class: i ? 'r' : 'l', src: portraitUrl(p, 'normal'), alt: '', draggable: false }))));
    append(this.title, [h('span', null, this.host.title), h('i', null, `${v.no + 1}／${v.meets.length}`), v.mate ? h('em', null, this.host.name(v.mate)) : null, this.clock]);
  }
  private say(l: DuoLine, v: DuoView, move: boolean): void {
    const mine = l.who === v.me, el = h('div', { class: `duo-line${mine ? ' mine' : ''}` }, h('p', null, l.text), l.mark ? h('i', { class: l.mark.cls }, l.mark.text) : null);
    this.log.append(el); this.log.scrollTop = this.log.scrollHeight;
    if (!mine) { const im = this.man.querySelector<HTMLImageElement>('img[data-who]'), u = portraitUrl(l.who, l.expr ?? 'normal'); if (im && im.getAttribute('src') !== u) im.src = u; }
    if (!move) return;
    Sound.se(mine ? 'select' : 'pkxPop', { volume: 0.7 });
    el.animate?.([{ transform: `translateX(${mine ? 18 : -18}px) scale(.94)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 220, easing: 'cubic-bezier(.2,.9,.3,1.2)' });
  }
  /** 全画面の札。mid は札が画面を覆っている間に、後ろを入れ替える */
  private async cardOf(head: Child, body: Child, cls: string, press = false, mid?: () => void): Promise<void> {
    clear(this.card); this.card.className = `duo-card on ${cls}`; const box = h('div', { class: 'in' }, head, body); this.card.append(box);
    Sound.se('phase', { volume: 0.8 }); this.rush = false;
    await this.sleep(360); mid?.();
    if (press) await this.press(box); else await this.sleep(cls === 'end' ? 2300 : 2500);
    this.card.classList.remove('on'); this.rush = false; await this.sleep(240); clear(this.card);
  }
}
