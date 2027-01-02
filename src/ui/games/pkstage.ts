/**
 * クラウン・ホールデム（pk、DAY9。docs/pk.md）の卓。座り絵で卓を囲み、1 手ずつ「チップを置く・言う・札を開く」を見せる。
 *
 * 競技の画面（matchui.ts）は 1 手ごとに中身を作り直すので、動きが続く物はここにまとめ、消さずに持ち続ける。
 * update(v) は前の view との差を見て、増えた分を順番に見せる。見せ終えてから、主人公のボタンか NPC の次の手へ進む。
 * 座標は 844×390 の設計の大きさ（.pks-w の中）。左右のノッチと下の余白は --sl・--sr・--sb に直して渡す。
 */
import { Sound } from '../../audio/audio';
import type { SeName } from '../../audio/audio';
import { assetUrl, charFolder } from '../../assets/registry';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { sayHost } from '../../audio/hostVoice';
import { PK, PK_CONF, PK_HANDS, PK_ROUND, openAsk, pkTopics, raiseRange, type PkKind, type PkLog, type PkMove, type PkPromise, type PkResult, type PkSeenFace, type PkState, type PkTell, type PkView } from '../../matches/pk';
import { RANK_TEXT, SUIT_TEXT, catOf, handValue, madeBy, rankOf, suitOf, winChance, type PkCard } from '../../matches/pk_cards';
import { face, portraitUrl } from '../art';
import { numStepper } from '../stepper';
import { append, clear, clockPaused, closeX, h, type Child } from '../dom';
import { DuoRoom, duoHero, duoSay, type DuoLine, type DuoOpt } from './duoroom';
import { pkDoubt, pkHash, pkLine, pkSaid } from './pklines';
import './pk.css';

/** 練習の案内：文と、押せるボタン */
export interface PkGuide { title: string; text: string; allow: string }
export interface PkHost {
  state(): PkState;
  name(p: CharId): string;
  /** 主人公の手を出す */
  submit(m: PkMove): void;
  /** NPC の手を出す */
  npc(p: CharId, m: PkMove): void;
  /** NPC の考えた手 */
  think(p: CharId): PkMove;
  /** 演出の間、手番の時計を止めておく */
  resetClock(ms?: number): void;
  over(): boolean;
  /** やさしい難しさの時：場の札が開く前に、手札の強さの目安を出す */
  hint?: boolean;
  gender: 'm' | 'f';
  /** 右上のボタン（本番は「ルール」、練習は「練習を飛ばす」） */
  corner?: { label: string; run(): void };
  practice?: { no: number; guide(v: PkView): PkGuide | null };
}

const P = PK_CONF.provisional;
type Seat = 'left' | 'back' | 'right' | 'front';
const NPC_SEATS: Seat[] = ['left', 'back', 'right'];
const SEAT: Record<Seat, { x: number; y: number; w: number; tag: [number, number]; hand: [number, number] }> = {
  left: { x: 47, y: 42, w: 173, tag: [238, 152], hand: [238, 157] },
  back: { x: 343, y: -20, w: 158, tag: [352, 128], hand: [422, 82] },
  right: { x: 624, y: 42, w: 173, tag: [634, 153], hand: [606, 157] },
  front: { x: 330, y: 205, w: 184, tag: [312, 234], hand: [650, 275] },
};
/** 座り絵の頭の上と、腰の切れ目（192×256 で測った数字）。頭が画面の上で切れず、切れ目が見えないように合わせる */
const CUT: Record<string, { sit: [number, number]; diag: [number, number] }> = {
  npc_02_julius: { sit: [38.8, 218.8], diag: [39.6, 218.5] },
  npc_02_kanzaki: { sit: [32.7, 207.3], diag: [29.6, 214.2] },
  npc_03_kurose: { sit: [48.5, 218.1], diag: [49.2, 218.1] },
  npc_04_mido: { sit: [40.0, 208.8], diag: [39.6, 208.5] },
  npc_05_shiraishi: { sit: [41.5, 199.6], diag: [33.8, 201.5] },
  npc_06_kiryu: { sit: [40.8, 208.1], diag: [40.4, 214.2] },
  npc_07_tachibana: { sit: [38.5, 216.5], diag: [38.1, 216.2] },
  npc_09_asahina: { sit: [38.8, 210.0], diag: [39.2, 205.8] },
  npc_10_kujo: { sit: [31.9, 206.5], diag: [30.8, 199.6] },
  npc_11_kisaragi: { sit: [25.8, 196.2], diag: [28.1, 198.5] },
  npc_15_helena: { sit: [47.7, 208.5], diag: [44.6, 205.8] },
  npc_16_yulia: { sit: [36.2, 196.5], diag: [44.2, 205.8] },
  npc_17_allen: { sit: [27.7, 197.7], diag: [39.6, 207.3] },
  npc_18_lance: { sit: [39.2, 211.2], diag: [40.0, 213.1] },
  npc_19_celine: { sit: [39.6, 203.5], diag: [40.8, 207.7] },
  npc_20_marlene: { sit: [42.3, 209.2], diag: [44.6, 214.2] },
  npc_21_noir: { sit: [37.7, 215.4], diag: [39.6, 217.3] },
  npc_22_niveal: { sit: [35.0, 215.4], diag: [36.2, 214.2] },
  npc_23_sebastian: { sit: [39.6, 220.8], diag: [33.5, 216.2] },
  npc_24_watt: { sit: [51.5, 219.2], diag: [38.8, 208.8] },
  npc_25_rex: { sit: [16.9, 194.2], diag: [17.7, 192.7] },
  npc_26_monica: { sit: [45.4, 213.8], diag: [40.8, 201.2] },
};
/** 絵の置き場所（1688×780 で測った数字） */
const POS: Record<string, [number, number, number, number]> = {
  cards_left: [375, 287, 568, 402], cards_right: [1120, 288, 1330, 403], cards_back: [740, 236, 964, 386], bet_back_1: [690, 292, 843, 374],
  bet_back_2: [665, 242, 885, 367], bet_back_3: [648, 227, 866, 383], bet_front_1: [585, 463, 713, 602], bet_front_2: [624, 453, 809, 642],
  bet_front_3: [597, 489, 796, 603], bet_left_1: [443, 333, 566, 440], bet_left_2: [489, 324, 666, 508], bet_left_3: [461, 363, 628, 486],
  bet_right_1: [1110, 387, 1196, 438], bet_right_2: [1101, 379, 1243, 458], bet_right_3: [1040, 309, 1297, 476], pot_1: [720, 385, 875, 506],
  pot_2: [756, 431, 941, 566], pot_3: [694, 365, 923, 547], pot_4: [712, 401, 956, 566], st_back_1: [992, 248, 1200, 373],
  st_back_2: [992, 236, 1211, 419], st_back_3: [975, 226, 1211, 419], st_back_4: [960, 213, 1231, 418], st_front_1: [503, 527, 607, 602],
  st_front_2: [452, 462, 623, 602], st_front_3: [425, 453, 677, 654], st_front_4: [442, 493, 649, 614], st_left_1: [301, 378, 452, 533],
  st_left_2: [315, 419, 466, 554], st_left_3: [274, 357, 526, 554], st_left_4: [268, 345, 538, 554], st_right_1: [1250, 431, 1418, 533],
  st_right_2: [1198, 366, 1376, 546], st_right_3: [1229, 410, 1423, 553], st_right_4: [1202, 398, 1409, 554],
};
const BOARD_X = [-2, -1, 0, 1, 2].map((i) => 401 + i * 49), BOARD_Y = 159, BOARD_W = 43, HOLE_X = 488, HOLE_Y = 251, HOLE_W = 53;
const stackLevel = (n: number) => (n <= 0 ? 0 : n <= 45 ? 1 : n <= 110 ? 2 : n <= 200 ? 3 : 4);
const betLevel = (n: number) => (n <= 0 ? 0 : n <= 6 ? 1 : n <= 30 ? 2 : 3);
const potLevel = (n: number) => (n <= 0 ? 0 : n <= 12 ? 1 : n <= 45 ? 2 : n <= 110 ? 3 : 4);
/** 台詞に合う顔。弱い札の癖と強気は同じ顔で言う（顔ではなく、言葉を聞いて見抜く） */
const FACE: Record<string, string> = { open: 'smile', habit: 'smirk', boast: 'smirk', bet: 'normal', call: 'normal', fold: 'think', check: 'normal', allin: 'wary', doubt: 'wary', ask: 'think', cool: 'smirk', win: 'smile', steal: 'smirk', lose: 'sad', caught: 'surprise', see: 'surprise', bust: 'sad', offer: 'smile', yes: 'smile', no: 'think', betray: 'think', betrayBluff: 'think', betrayed: 'anger', last: 'wary' };
const px = (n: number) => `${n}px`;
const url = (n: string) => assetUrl(`ui/pk/${n}`) ?? '';
const pic = (n: string, cls = ''): HTMLImageElement => h('img', { src: url(n), alt: '', draggable: false, class: cls });
const center = (k: string): [number, number] => { const q = POS[k]; return [(q[0] + q[2]) / 4, (q[1] + q[3]) / 4]; };
const kindText = (k: PkKind | null, by: string, to: string) => t(`pks.kind.${k}`, { by, to });
export const weakShown = (hole: PkCard[], board: PkCard[]) => catOf(handValue([...hole, ...board])) === catOf(handValue(board));
export const catText = (cards: PkCard[]) => t(`pk.cat.${catOf(handValue(cards))}`);

/** 台詞を 2 行に分ける：one 文字までは 1 行（左右の席は、長い1行だと正面の人の顔に重なるので短めに折る）。長ければ、真ん中に近い読点・句切りの後で折る（言葉の途中で折れない） */
export function pkFold(text: string, one = 14): string[] {
  if (text.length <= one) return [text];
  if (!/[぀-ヿ]/.test(text)) return [text];
  let cut = 0;
  for (let i = 3; i < text.length - 2; i++) if (/[、。…！？　]/.test(text[i - 1]) && !/[、。…！？　]/.test(text[i]) && Math.abs(i - text.length / 2) < Math.abs(cut - text.length / 2)) cut = i;
  if (!cut || Math.max(cut, text.length - cut) > 17) for (let i = 4; i < text.length - 3; i++) if (/[はがをにでともの]/.test(text[i - 1]) && /[一-龠ァ-ヶ]/.test(text[i]) && (!cut || Math.max(cut, text.length - cut) > 17 || Math.abs(i - text.length / 2) < Math.abs(cut - text.length / 2))) cut = i;
  return cut ? [text.slice(0, cut), text.slice(cut).replace(/^　/, '')] : [text];
}

/** 1 枚の札（表と裏を持ち、めくれる） */
export function pkCard(c: PkCard | null, w: number, open = c !== null): HTMLElement {
  const s = c === null ? 0 : suitOf(c), r = c === null ? 0 : rankOf(c), court = c !== null && r >= 9 && r <= 11 ? ['j', 'q', 'k'][r - 9] : '';
  return h('div', { class: `pks-card${open ? ' open' : ''}`, style: `width:${w}px;height:${w * 1.4}px;font-size:${w * 0.52}px`, 'aria-label': c === null ? '' : `${SUIT_TEXT[s]}${RANK_TEXT[r]}` },
    h('div', { class: 'pks-back', style: `background-image:url(${url('back')})` }),
    c === null ? null : h('div', { class: `pks-face${s === 1 || s === 2 ? ' red' : ''}${court ? ' court' : ''}`, style: court ? `background-image:url(${url(`court_${court}`)})` : '' }, h('b', null, RANK_TEXT[r]), h('span', null, SUIT_TEXT[s])));
}

interface Shown {
  hand: number; street: number; chips: Record<string, number>; bet: Record<string, number>; pot: number;
  tag: Partial<Record<CharId, [string, string, string]>>; folded: Record<string, boolean>; out: Record<string, boolean>;
  board: PkCard[]; cards: boolean; hole: PkCard[]; turn: CharId | null; button: CharId | null;
  open: Partial<Record<CharId, PkCard[]>>; cat: Partial<Record<CharId, { text: string; win: boolean }>>; glow: PkCard[]; step: string;
}

export class PkStage {
  readonly root: HTMLElement;
  private w = h('div', { class: 'pks-w' });
  private scene = h('div', { class: 'pks-scene' });
  private seatEl = {} as Record<Seat, HTMLElement>;
  private stackEl = {} as Record<Seat, HTMLImageElement>;
  private cardsEl = {} as Record<Seat, HTMLImageElement>;
  private betEl = {} as Record<Seat, HTMLElement>;
  private plateEl = {} as Record<Seat, HTMLButtonElement>;
  private tagEl = {} as Record<Seat, HTMLElement>;
  private openEl = {} as Record<Seat, HTMLElement>;
  private potEl = pic('pot_1', 'pks-pot');
  private potTag = h('div', { class: 'pks-pottag' });
  private boardEl = h('div', { class: 'pks-board' });
  private holeEl = h('div', { class: 'pks-hole' });
  private nowEl = h('div', { class: 'pks-now' });
  private listBtn: HTMLButtonElement;
  private askBtn = h('button', { type: 'button', class: 'pks-ask' });
  private topL = h('div', { class: 'pks-pill l' });
  private topR = h('div', { class: 'pks-pill r' });
  private clock = h('div', { class: 'pks-clock' });
  private say = h('div', { class: 'pks-says' });
  private subEl = h('div', { class: 'pks-sub' });
  private panel = h('div', { class: 'pks-panel' });
  private bar = h('div', { class: 'pks-bar' });
  private dim = h('div', { class: 'pks-dim' });
  private gainEl = h('div', { class: 'pks-gains' });
  private full = h('div', { class: 'pks-full' });
  private box = h('div', { class: 'pks-boxes' });
  private seats: Partial<Record<CharId, Seat>> = {};
  private cur: PkView | null = null;
  private next: PkView | null = null;
  private running = false;
  private rush = false;
  private dead = false;
  private token = 0;
  private S!: Shown;
  private me: CharId = 'hero';
  private L: { panel?: 'raise' | 'allin'; raise?: number; to?: CharId; give?: PkKind | null; want?: PkKind | null; n?: number } = {};
  private duo: DuoRoom | null = null;
  private keep: ReturnType<typeof setInterval>;
  private obs: ResizeObserver | null = null;

  constructor(private host: PkHost) {
    this.root = h('div', { class: 'pks', 'data-pk-stage': '1' }, h('div', { class: 'pks-bg', style: `background-image:url(${url('bg')})` }), this.w, this.full, this.box);
    this.listBtn = h('button', { type: 'button', class: 'pks-list', onclick: () => { Sound.se('open'); this.openBox('cards'); } }, t('pk.cards.open'));
    const seat = (k: Seat) => (this.seatEl[k] = h('div', { class: `pks-seat ${k}`, style: `left:${px(SEAT[k].x)};top:${px(SEAT[k].y)};width:${px(SEAT[k].w)}` }));
    append(this.scene, [seat('back'), seat('left'), pic('near_left', 'pks-layer'), seat('right'), pic('near_right', 'pks-layer'), pic('table', 'pks-layer')]);
    for (const k of [...NPC_SEATS, 'front'] as Seat[]) {
      this.stackEl[k] = this.at(pic('st_left_1', 'pks-chip'), `st_${k}_1`);
      this.scene.append(this.stackEl[k]);
      if (k !== 'front') { this.cardsEl[k] = this.at(pic(`cards_${k}`, 'pks-chip'), `cards_${k}`); this.scene.append(this.cardsEl[k]); }
    }
    this.scene.append(this.potEl, this.boardEl);
    for (const k of [...NPC_SEATS, 'front'] as Seat[]) { this.betEl[k] = h('div', { class: 'pks-bet' }); this.scene.append(this.betEl[k]); }
    append(this.scene, [this.potTag, seat('front'), pic('near_front', 'pks-layer'), this.dim]);
    for (const k of [...NPC_SEATS, 'front'] as Seat[]) {
      const T = SEAT[k];
      this.openEl[k] = h('div', { class: `pks-open ${k}`, style: `left:${px(T.hand[0])};top:${px(T.hand[1])}` });
      this.plateEl[k] = h('button', { type: 'button', class: `pks-plate ${k}` });
      this.tagEl[k] = h('div', { class: 'pks-tag', style: `left:${px(T.tag[0])};top:${px(T.tag[1])}` });
    }
    append(this.w, [this.scene, this.holeEl, this.nowEl, this.listBtn, this.askBtn, Object.values(this.plateEl), Object.values(this.openEl), Object.values(this.tagEl), h('div', { class: 'pks-vig' }),
      h('div', { class: 'pks-top' }, this.topL, h('div', { class: 'pks-topr' }, this.topR, this.clock, host.corner ? h('button', { type: 'button', class: 'pks-rule', onclick: () => host.corner!.run() }, host.corner.label) : null)),
      this.gainEl, this.say, this.panel, this.subEl, this.bar]);
    // 見せている間に画面を押すと、その場面を早送りする
    this.root.addEventListener('pointerdown', (e) => { if (!(e.target as HTMLElement).closest('button')) this.hurry(); });
    this.keep = setInterval(() => { if (this.running && !this.duo) this.host.resetClock(); this.tickClock(); }, 200);
  }
  private at<T extends HTMLElement>(el: T, k: string): T { const q = POS[k]; el.style.left = px(q[0] / 2); el.style.top = px(q[1] / 2); el.style.width = px((q[2] - q[0]) / 2); return el; }

  mount(parent: HTMLElement): void {
    if (this.root.parentElement === parent) return;
    parent.append(this.root);
    this.obs?.disconnect();
    this.obs = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => this.fit());
    this.obs?.observe(this.root);
    this.fit();
  }
  destroy(): void { this.dead = true; this.duo?.destroy(); this.token++; clearInterval(this.keep); this.obs?.disconnect(); this.root.remove(); }
  private fit(): void {
    const W = this.root.clientWidth, H = this.root.clientHeight;
    if (!W || !H) return;
    const s = Math.min(W / 844, H / 390), cs = getComputedStyle(this.root), safe = (k: string) => parseFloat(cs.getPropertyValue(`--safe-${k}`)) || 0;
    const mx = (W - 844 * s) / 2, my = (H - 390 * s) / 2;
    this.w.style.transform = `translate(${mx}px,${my}px) scale(${s})`;
    const set = (k: string, v: number) => this.root.style.setProperty(k, `${Math.max(0, v).toFixed(1)}px`);
    set('--sl', (safe('left') - mx) / s); set('--sr', (safe('right') - mx) / s); set('--sb', Math.min(14, (safe('bottom') - my) / s * 0.6)); set('--st', Math.min(10, (safe('top') - my) / s));
    this.root.style.setProperty('--k', String(s));
  }

  // ---------------- 時間 ----------------
  private taps = 0;
  private hurry(): void {
    this.taps++;
    if (!this.running && !this.next) { this.rush = true; return; }
    this.rush = true;
    for (const a of this.root.getAnimations?.({ subtree: true }) ?? []) if (a.effect && (a.effect.getTiming().iterations ?? 1) === 1) a.playbackRate = 5;
  }
  /** 待つ。手帳や設定を開いている間・画面を離れている間は進まない。押すと早送り */
  private sleep(ms: number): Promise<void> {
    return new Promise((res) => {
      let left = ms, last = performance.now();
      const tick = () => {
        const now = performance.now(), d = Math.min(120, now - last); last = now;
        if (this.dead) return;
        if (!clockPaused() && !document.hidden) left -= d * (this.rush ? 5 : 1);
        if (left <= 0) res(); else setTimeout(tick, Math.min(50, Math.max(8, left)));
      };
      setTimeout(tick, Math.min(50, ms));
    });
  }
  /** 見せ場の台詞・知らせ：押すまで待つ（▼ を出す）。早送りを選んだ後と、確認の台本が __fcReadAuto を付けた時だけ、ms 後に自動で進む */
  private async read(ms: number, on: Element): Promise<void> {
    const auto = this.host.state().fast || !!(window as unknown as { __fcReadAuto?: boolean }).__fcReadAuto;
    if (auto) return this.sleep(ms);
    this.rush = false;
    const nx = h('i', { class: 'pks-nx' }, '▼'); on.append(nx);
    // 出た直後の押しは、前の場面への押しなので数えない
    await this.sleep(250); this.rush = false;
    const n = this.taps;
    while (!this.dead && this.taps === n) await this.sleep(40);
    nx.remove(); this.rush = false;
  }
  private anim(el: Element, frames: Keyframe[], ms: number, easing = 'ease-out', delay = 0): Animation {
    const a = el.animate(frames, { duration: ms, easing, delay, fill: 'backwards' });
    if (this.rush) a.playbackRate = 5;
    return a;
  }
  private se(n: SeName, volume = 1): void { Sound.se(n, { volume }); }
  private tickClock(): void {
    const left = this.host.over() || this.running || this.host.practice ? 0 : this.left();
    const show = left > 0 && !!this.cur && PK.pending(this.host.state()).includes(this.me);
    this.clock.textContent = show ? String(Math.ceil(left / 1000)) : '';
    this.clock.classList.toggle('low', show && left < 10_000);
  }
  /** 残り時間（競技の画面から渡す） */
  left: () => number = () => 0;

  // ---------------- 状態 ----------------
  update(v: PkView): void {
    this.next = v;
    if (!this.running) void this.run();
  }
  private async run(): Promise<void> {
    this.running = true; this.token++; this.root.dataset.busy = '1';
    while (this.next && !this.dead) {
      const v = this.next; this.next = null;
      if (v.phase === 'done') break;
      const from = this.cur; this.cur = v;
      if (!from) this.setup(v);
      this.rush = false;
      await this.play(from, v);
      if (this.dead) return;
      this.exact(v);
    }
    this.running = false; this.rush = false; delete this.root.dataset.busy;
    if (this.dead || !this.cur) return;
    if (this.cur.phase !== 'face') this.host.resetClock();
    this.settle();
  }
  private setup(v: PkView): void {
    this.me = v.me ?? v.players[0];
    const i = v.players.indexOf(this.me), others = [...v.players.slice(i + 1), ...v.players.slice(0, i)];
    this.seats[this.me] = 'front';
    others.forEach((p, k) => { this.seats[p] = NPC_SEATS[others.length === 3 ? k : k * 2]; });
    for (const k of NPC_SEATS) if (!Object.values(this.seats).includes(k)) for (const e of [this.seatEl[k], this.stackEl[k], this.cardsEl[k], this.plateEl[k]]) e.style.display = 'none';
    for (const [p, k] of Object.entries(this.seats) as [CharId, Seat][]) {
      const box = this.seatEl[k];
      if (k === 'front') {
        const g = this.host.gender, f = charFolder('hero', g);
        box.append(h('img', { src: assetUrl(`ui/pk/seat/${f}_back`) ?? assetUrl(`ui/pk/seat/hero_${g}_freeter_back`) ?? '', alt: '', draggable: false }));
      } else {
        const back = k === 'back', cut = CUT[p] ?? { sit: [38, 210], diag: [38, 208] }, im = h('img', { src: assetUrl(`ui/pk/seat/${p}_${back ? 'sit' : 'sit_diag'}`) ?? '', alt: '', draggable: false });
        if (back) {
          const z = Math.min(1, 122 / (148 - cut.sit[0] * 158 / 192));
          im.style.transform = `scale(${z})`; im.style.transformOrigin = `50% ${148 / (158 / 192) / 2.56}%`;
          im.style.webkitMaskImage = im.style.maskImage = 'linear-gradient(#000 71%, transparent 77.5%)';
        } else im.style.webkitMaskImage = im.style.maskImage = `linear-gradient(#000 ${Math.min(184, cut.diag[1] - 14) / 2.56}%, transparent ${(cut.diag[1] - 3) / 2.56}%)`;
        box.append(im);
      }
      this.plateEl[k].onclick = () => { if (p === this.me) return; Sound.se('select'); this.openBox(p); };
    }
    this.exact(v);
  }
  private seat(p: CharId): Seat { return this.seats[p]!; }
  private nm(p: CharId): string { return this.host.name(p); }
  /** view のとおりに合わせる（動きは付けない） */
  private exact(v: PkView): void {
    const play = v.phase === 'bet' || v.phase === 'show', res = v.phase === 'show' ? v.results.at(-1) : undefined;
    const tag: Shown['tag'] = {};
    if (v.phase === 'bet') for (const l of v.log) if (l.hand === v.hand && (l.street === v.street || l.act === 'fold' || l.allin)) tag[l.who] = this.tagOf(l);
    const inBet = Object.values(v.bet).reduce((a, b) => a + b, 0);
    this.S = {
      hand: v.hand, street: v.street, chips: { ...v.chips }, bet: v.phase === 'bet' ? { ...v.bet } : {}, pot: v.phase === 'bet' ? v.pot - inBet : 0, tag,
      folded: play ? { ...v.folded } : {}, out: Object.fromEntries(Object.keys(v.out).map((p) => [p, true])), board: play ? [...v.board] : [], cards: play, hole: play ? [...v.hole] : [],
      turn: v.phase === 'bet' ? openAsk(v)?.to ?? v.turn : null, button: play ? v.button : null, open: res ? { ...res.shown } : {}, cat: res ? this.S?.cat ?? {} : {}, glow: res ? this.S?.glow ?? [] : [],
      step: v.phase === 'bet' ? t(`pks.street.${v.street}`) : v.phase === 'show' ? t('pks.street.show') : v.phase === 'talk' ? t('pks.street.talk') : '',
    };
    if (v.phase === 'bet' && v.hole.length && v.board.length) this.S.glow = this.made(v.hole, v.board);
    this.paint(v);
  }
  /** 今の役を作っている札（役なしの時は光らせない） */
  private made(hole: PkCard[], board: PkCard[]): PkCard[] { const all = [...hole, ...board]; return catOf(handValue(all)) > 0 ? madeBy(all) : []; }
  private tagOf(l: PkLog): [string, string, string] {
    if (l.act === 'small' || l.act === 'big') return ['blind', t('pks.tag.blind', { n: l.amount }), ''];
    if (l.act === 'fold') return ['fold', t('pks.do.fold'), t('pks.tag.fold')];
    if (l.act === 'check') return ['check', t('pks.do.check'), t('pks.tag.check')];
    if (l.allin) return ['raise', t('pks.do.allin'), t('pks.tag.allin')];
    if (l.act === 'call') return ['call', t('pks.do.callN', { n: l.amount }), t('pks.tag.call')];
    const first = !this.cur?.log.some((x) => x !== l && x.hand === l.hand && x.street === l.street && (x.act === 'raise' || x.act === 'big') && this.cur!.log.indexOf(x) < this.cur!.log.indexOf(l));
    return ['raise', t(first ? 'pks.do.betN' : 'pks.do.raiseN', { n: l.amount }), t(first ? 'pks.tag.bet' : 'pks.tag.raise')];
  }
  private paint(v: PkView): void {
    const S = this.S;
    for (const [p, k] of Object.entries(this.seats) as [CharId, Seat][]) {
      const st = this.seatEl[k], out = !!S.out[p], off = !!S.folded[p] || out;
      st.className = `pks-seat ${k}${off ? ' off' : ''}${out ? ' gone' : ''}${S.turn === p ? ' turn' : ''}`;
      const lv = stackLevel(S.chips[p]), sk = `st_${k}_${lv || 1}`;
      this.at(this.stackEl[k], sk); const src = url(sk); if (this.stackEl[k].getAttribute('src') !== src) this.stackEl[k].src = src;
      this.stackEl[k].style.opacity = lv ? '1' : '0';
      if (k !== 'front') this.cardsEl[k].style.opacity = S.cards && !off && !S.open[p] ? '1' : '0';
      this.paintBet(k, S.bet[p] ?? 0);
      const pl = this.plateEl[k], deal = v.promises.some((q) => q.round === v.round && q.status === 'open' && (q.by === p && q.to === this.me || q.to === p && q.by === this.me));
      pl.className = `pks-plate ${k}${S.turn === p ? ' turn' : ''}${off ? ' off' : ''}`; pl.dataset.seat = p;
      clear(pl); append(pl, [h('div', { class: 'n' }, h('span', null, this.nm(p)), S.button === p ? h('i', null, t('pk.dealer')) : null, deal ? h('em', null, t('pks.promised')) : null), h('div', { class: 'c' }, out ? t('pk.out') : t('pk.chips', { n: S.chips[p] }), p === this.me ? null : h('u', null, t('pks.recTag')))]);
      const tg = S.tag[p], te = this.tagEl[k];
      te.className = `pks-tag ${tg ? tg[0] : 'none'}`; clear(te); if (tg) append(te, [tg[1], tg[2] ? h('small', null, tg[2]) : null]);
      const op = this.openEl[k], cs = S.open[p], cat = S.cat[p];
      const key = `${cs?.join() ?? ''}|${cat?.text ?? ''}|${cat?.win ?? ''}|${S.glow.join()}`;
      if (op.dataset.key !== key) { op.dataset.key = key; clear(op); if (cs && k !== 'front') op.append(h('div', { class: 'cs' }, cs.map((c) => { const e = pkCard(c, 40); if (S.glow.includes(c) && cat?.win) e.classList.add('glow'); return e; }))); if (cat) op.append(h('div', { class: `cat${cat.win ? ' win' : ''}` }, cat.text)); }
    }
    const pn = S.pot, pk = potLevel(pn);
    if (pk) { this.at(this.potEl, `pot_${pk}`); this.potEl.src = url(`pot_${pk}`); }
    this.potEl.style.opacity = pk ? '1' : '0';
    this.paintPotTag();
    const bk = `${S.cards}|${S.board.join()}|${S.glow.join()}`;
    if (this.boardEl.dataset.key !== bk) {
      this.boardEl.dataset.key = bk; clear(this.boardEl);
      if (S.cards) for (let i = 0; i < 5; i++) { const c = S.board[i] ?? null, e = pkCard(c, BOARD_W); e.style.left = px(BOARD_X[i]); e.style.top = px(BOARD_Y); if (c !== null && S.glow.includes(c)) e.classList.add('glow'); this.boardEl.append(e); }
    }
    const hk = `${S.hole.join()}|${S.glow.join()}|${!!S.folded[this.me]}`;
    if (this.holeEl.dataset.key !== hk) {
      this.holeEl.dataset.key = hk; clear(this.holeEl); this.holeEl.classList.toggle('off', !!S.folded[this.me]);
      S.hole.forEach((c, i) => { const e = pkCard(c, HOLE_W); e.style.left = px(HOLE_X + i * 49); e.style.top = px(HOLE_Y); e.style.rotate = `${i ? 3 : -3}deg`; if (S.glow.includes(c) && !S.folded[this.me]) e.classList.add('glow'); this.holeEl.append(e); });
    }
    clear(this.nowEl); if (S.hole.length && !S.folded[this.me] && !S.cat[this.me]) append(this.nowEl, this.host.hint && !S.board.length ? [t('pks.handPower'), h('b', null, t(`pks.handPower.${this.power(S.hole, v.players.filter((p) => !S.out[p]).length - 1)}`))] : [t('pk.now'), h('b', null, catText([...S.hole, ...S.board]))]);
    this.nowEl.style.display = this.nowEl.childNodes.length ? '' : 'none';
    this.listBtn.style.display = v.phase === 'exchange' ? 'none' : '';
    clear(this.topL); clear(this.topR);
    if (this.host.practice) append(this.topL, [h('b', null, t('pks.practiceNo', { n: this.host.practice.no })), h('span', null, S.step)]);
    else if (v.phase === 'exchange') append(this.topL, h('b', null, t('eng.pk.name')));
    else append(this.topL, [h('b', null, t('pks.no', { n: v.hand + 1 })), h('small', null, `／${PK_HANDS}`), h('span', null, S.step)]);
    const left = PK_ROUND - (v.hand % PK_ROUND) - 1;
    this.topR.style.display = this.host.practice || v.phase === 'exchange' || v.phase === 'talk' ? 'none' : '';
    append(this.topR, v.hand === PK_HANDS - 1 ? t('pks.lastHand') : v.hand + left + 1 >= PK_HANDS ? t('pks.toEnd', { n: PK_HANDS - v.hand - 1 }) : left ? t('pks.toTalk', { n: left }) : t('pks.talkNext'));
  }
  private paintBet(k: Seat, n: number): void {
    const lv = betLevel(n), el = this.betEl[k], key = String(lv);
    if (el.dataset.lv === key) return;
    el.dataset.lv = key; clear(el);
    if (lv) el.append(this.at(pic(`bet_${k}_${lv}`, 'pks-chip'), `bet_${k}_${lv}`));
  }
  private paintPotTag(): void {
    const n = this.S.pot + Object.values(this.S.bet).reduce((a, b) => a + b, 0);
    clear(this.potTag); this.potTag.style.display = n ? '' : 'none'; append(this.potTag, [t('pk.pot'), h('b', null, String(n))]);
  }

  // ---------------- 見せる ----------------
  private async play(from: PkView | null, v: PkView): Promise<void> {
    clear(this.panel); clear(this.askBtn); this.askBtn.style.display = 'none'; this.askBtn.classList.remove('guide');
    this.L = {};
    if (v.phase === 'exchange') { this.idle(''); return; }
    if (v.phase === 'face') { await this.playFace(from, v); return; }
    if (from?.phase === 'face' && this.duo) { const last = from.meets?.[from.meet ?? 0] ?? []; const d = this.duo; this.duo = null; await d.close(last.filter((p) => !p.includes(this.me))); }
    // 途中から開いた時・何回も先へ飛んだ時は、今の形に合わせるだけ
    const fresh = v.log.filter((l) => l.hand === v.hand).length <= 2 && v.phase === 'bet';
    if (!from && v.phase === 'show') { this.idle(''); await this.endCard(v, false); return; }
    if (!from && !(v.phase === 'talk' || fresh)) { this.idle(''); return; }
    if (from && v.hand - from.hand > 1) { this.exact(v); return; }
    if (v.phase === 'talk') { await this.playTalk(from, v); return; }
    this.idle('');
    if (from?.phase === 'talk') this.sub(''); // 時間切れで相談が終わると send を通らず、相談の案内が残っていた
    const newHand = !from || from.phase === 'talk' || from.phase === 'exchange' || from.hand !== v.hand;
    if (newHand) await this.startHand(v);
    const logs = v.log.slice(from ? from.log.length : v.log.length - (fresh ? 2 : 0)).filter((l) => l.hand === v.hand);
    const res = v.results.length > (from?.results.length ?? 0) && v.phase === 'show' ? v.results.at(-1)! : null;
    // 声をかけた・答えた
    const a0 = from?.asks?.at(-1), a1 = v.asks?.at(-1);
    if (a1 && a1.hand === v.hand && (a1.from !== a0?.from || a1.hand !== a0?.hand || (v.asks!.length !== from?.asks?.length))) await this.playAsk(a1.from, a1.to, v);
    if (a1?.reply && !(a0 && a0.from === a1.from && a0.hand === a1.hand && a0.reply)) await this.playReply(a1.to, a1.reply, v);
    // 早送りで一度に来た手は、まとめて見せる
    const quick = logs.length > 4;
    if (quick) this.rush = true;
    for (const l of logs) {
      while (this.S.street < l.street) await this.openStreet(v, this.S.street + 1);
      await this.playAct(l, v, quick);
      if (quick) this.rush = true;
    }
    if (quick) this.rush = false;
    // 約束破り（降りると言って降りなかった）
    const broke = v.promises.filter((q) => q.status === 'broken' && from?.promises.find((x) => x.id === q.id)?.status === 'open' && (q.by === this.me || q.to === this.me));
    for (const q of broke.filter((x) => x.kind === 'fold')) await this.betrayal(q, v);
    if (res) {
      await this.showdown(v, res);
      for (const q of broke.filter((x) => x.kind === 'bluff')) await this.betrayal(q, v);
      for (const p of res.bust) await this.bust(p, v);
      if (!this.host.practice) await this.endCard(v, true);
      return;
    }
    while (this.S.street < v.street) await this.openStreet(v, this.S.street + 1);
  }

  /** 全画面の幕。hold が 0 の時は開いたままにする（endCard） */
  private async curtain(cls: string, body: Child, hold: number, se: SeName, press = false): Promise<void> {
    const f = this.full, was = f.classList.contains('on');
    clear(f); append(f, [h('div', { class: 'ln a' }), h('div', { class: 'ln b' }), h('div', { class: 'in' }, body)]);
    f.className = `pks-full on ${cls}`;
    this.se(se);
    if (!was) this.anim(f, [{ clipPath: 'polygon(112% 0,212% 0,200% 100%,100% 100%)' }, { clipPath: 'polygon(-12% 0,112% 0,100% 100%,-24% 100%)' }], 420, 'cubic-bezier(.2,.8,.3,1)');
    f.querySelectorAll('.ln').forEach((e, i) => this.anim(e, [{ transform: `translateX(${i ? 60 : -60}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 700));
    this.anim(f.querySelector('.in')!, [{ transform: 'scale(1.22)', opacity: 0 }, { transform: 'none', opacity: 1 }], 420, 'cubic-bezier(.2,.9,.3,1)', was ? 0 : 160);
    if (!hold) return;
    if (press) await this.read(hold, f.querySelector('.in')!); else await this.sleep(hold);
    await this.lift();
  }
  private async lift(): Promise<void> {
    const f = this.full;
    if (!f.classList.contains('on')) return;
    this.anim(f, [{ clipPath: 'polygon(-12% 0,112% 0,100% 100%,-24% 100%)' }, { clipPath: 'polygon(-112% 0,-12% 0,-24% 100%,-124% 100%)' }], 340, 'cubic-bezier(.6,0,.9,.5)');
    await this.sleep(320);
    f.className = 'pks-full'; clear(f);
  }
  private async startHand(v: PkView): Promise<void> {
    const S = this.S, [a, b] = v.blinds;
    const before = Object.fromEntries(v.players.map((p) => [p, v.before[p] ?? v.chips[p]]));
    const reset = () => { Object.assign(S, { hand: v.hand, street: 0, chips: before, bet: {}, pot: 0, tag: {}, folded: {}, board: [], cards: false, hole: [], turn: null, button: v.button, open: {}, cat: {}, glow: [], step: t('pks.street.0') }); this.paint(v); };
    if (!this.host.practice) {
      const left = PK_ROUND - (v.hand % PK_ROUND) - 1, up = v.hand % PK_ROUND === 0 && v.hand > 0;
      void this.sleep(420).then(reset);
      await this.curtain('round', [h('div', { class: 't1' }, t('eng.pk.name')), h('div', { class: 't2' }, t('pks.no', { n: v.hand + 1 }), h('small', null, `／ ${PK_HANDS}`)),
        h('div', { class: 't3' }, h('span', { class: up ? 'up' : '' }, t(up ? 'pks.blindsUp' : 'pks.blinds'), h('b', null, `${a}`), '・', h('b', null, `${b}`)), h('span', null, t('pks.dealerIs', { name: this.nm(v.button) })), v.hand === PK_HANDS - 1 ? h('span', { class: 'up' }, t('pks.lastHand')) : left ? h('span', null, t('pks.toTalk', { n: left })) : null)], v.hand === PK_HANDS - 1 ? 1900 : 1450, 'pkxRound');
      if (v.hand === PK_HANDS - 1) for (const p of v.players.filter((x) => x !== this.me && !v.out[x]).slice(0, 2)) await this.speak(p, 'last', `last${v.hand}`, true);
    } else reset();
    // 配る：親の次の人から 1 枚ずつ、2 周
    S.cards = true; this.paint(v);
    for (const p of v.order) { const k = this.seat(p); if (k !== 'front') this.cardsEl[k].style.opacity = '0'; }
    for (const [i, p] of v.order.entries()) {
      const k = this.seat(p); this.se('cardSlide', 0.8);
      if (k !== 'front') { const [x, y] = center(`cards_${k}`); this.cardsEl[k].style.opacity = '1'; this.anim(this.cardsEl[k], [{ transform: `translate(${422 - x}px,${190 - y}px) scale(.6) rotate(-40deg)`, opacity: 0 }, { transform: 'none', opacity: 1 }], 300); }
      else {
        S.hole = [...v.hole]; this.paint(v);
        this.holeEl.querySelectorAll<HTMLElement>('.pks-card').forEach((e, j) => { e.classList.remove('open'); this.anim(e, [{ transform: 'translate(-110px,-90px) scale(.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], 320, 'ease-out', j * 90); });
        this.nowEl.style.display = 'none';
      }
      await this.sleep(i === v.order.length - 1 ? 330 : 150);
    }
    for (const e of this.holeEl.querySelectorAll<HTMLElement>('.pks-card')) { e.classList.add('open'); this.se('card'); await this.sleep(190); }
    if (S.hole.length) this.nowEl.style.display = '';
    await this.sleep(200);
  }
  private shake(n: number): void { this.anim(this.scene, [{ transform: `translateY(${n}px)` }, { transform: `translateY(${-n * 0.6}px)` }, { transform: `translateY(${n * 0.3}px)` }, { transform: 'none' }], 240); }
  private async playAct(l: PkLog, v: PkView, quick = false): Promise<void> {
    const S = this.S, k = this.seat(l.who), blind = l.act === 'small' || l.act === 'big', mine = l.who === this.me;
    S.turn = blind ? null : l.who; S.tag[l.who] = this.tagOf(l);
    const pay = l.act === 'fold' || l.act === 'check' ? 0 : l.act === 'raise' ? l.amount - (S.bet[l.who] ?? 0) : l.amount;
    if (pay > 0) {
      S.bet[l.who] = (S.bet[l.who] ?? 0) + pay; S.chips[l.who] -= pay;
      this.betEl[k].dataset.lv = 'x'; this.paint(v);
      const el = this.betEl[k].firstElementChild, big = !!l.allin || pay >= 40;
      if (el) this.anim(el, [{ transform: `translateY(${big ? -92 : -62}px) scale(${big ? 1.4 : 1.22})`, opacity: 0 }, { transform: 'translateY(-10px) scale(1.05)', opacity: 1, offset: 0.75 }, { transform: 'none', opacity: 1 }], 230, 'cubic-bezier(.6,0,1,.7)');
      await this.sleep(200);
      this.se(l.allin ? 'pkxAllin' : big ? 'pkxSlam' : pay > 6 ? 'chipsHit' : 'chip');
      if (!blind) this.shake(big ? 5 : 2.4);
      if (!blind) { const [x, y] = center(`bet_${k}_${betLevel(S.bet[l.who]) || 1}`), ring = h('i', { class: 'pks-ring', style: `left:${px(x)};top:${px(y + 8)}` }); this.scene.append(ring); this.anim(ring, [{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 1 }, { transform: `translate(-50%,-50%) scale(${big ? 2.4 : 1.5})`, opacity: 0 }], 460).onfinish = () => ring.remove(); setTimeout(() => ring.remove(), 900); }
    } else if (l.act === 'fold') {
      this.se('cardSlide');
      if (k !== 'front') { this.anim(this.cardsEl[k], [{ transform: 'none', opacity: 1 }, { transform: `translate(${(422 - center(`cards_${k}`)[0]) * 0.35}px,14px) rotate(24deg)`, opacity: 0 }], 300); await this.sleep(240); }
      S.folded[l.who] = true; this.paint(v);
    } else { this.se('pkxKnock'); this.paint(v); }
    this.anim(this.tagEl[k], [{ transform: 'translate(-50%,-50%) scale(1.5)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }], 220);
    if (blind) { await this.sleep(300); return; }
    if (l.act === 'fold' && !mine) { const q = v.promises.find((x) => x.by === l.who && x.to === this.me && x.kind === 'fold' && x.hand === l.hand && x.status === 'open'); if (q) this.sub(t('pks.kept', { name: this.nm(l.who) }), 'good'); }
    if (l.allin) { this.sub(t('pks.allinBy', { name: this.nm(l.who) }), 'hot'); }
    const said = quick ? null : pkSaid(l);
    if (said) {
      await this.sleep(220);
      await this.speakText(l.who, said.key, said.text);
      // 賭けた人へ、次の人が疑いの一言（ときどき）
      if (l.act === 'raise' && v.turn && v.turn !== this.me && !this.rush && pkHash(`${l.hand}|${l.street}|${v.turn}|doubt`) % 100 < 30) await this.speakText(v.turn, 'doubt', pkDoubt(v.turn, l, v.log));
    } else await this.sleep(mine ? 380 : 560);
  }
  /** 出したチップを真ん中へ集める */
  private async collect(v: PkView): Promise<void> {
    const S = this.S, n = Object.values(S.bet).reduce((a, b) => a + b, 0);
    if (!n) return;
    for (const p of Object.keys(S.bet) as CharId[]) {
      const k = this.seat(p), el = this.betEl[k]?.firstElementChild; if (!el || !S.bet[p]) continue;
      const [x, y] = center(`bet_${k}_${betLevel(S.bet[p])}`);
      this.anim(el, [{ transform: 'none', opacity: 1 }, { transform: `translate(${412 - x}px,${232 - y}px) scale(.8)`, opacity: 1, offset: 0.85 }, { transform: `translate(${412 - x}px,${232 - y}px) scale(.7)`, opacity: 0 }], 420, 'cubic-bezier(.5,0,.5,1)');
    }
    this.se('chips'); await this.sleep(390);
    S.bet = {}; S.pot += n; this.paint(v);
    this.anim(this.potEl, [{ transform: 'scale(1.14)' }, { transform: 'none' }], 200);
  }
  private async openStreet(v: PkView, street: number, slow = false): Promise<void> {
    const S = this.S;
    await this.sleep(260); S.turn = null; await this.collect(v);
    const n = street + 2, all = v.board.slice(0, n), from = S.board.length;
    S.street = street; S.step = t(`pks.street.${street}`);
    for (const p of Object.keys(S.tag) as CharId[]) if (!S.folded[p] && S.tag[p]![1] !== t('pks.do.allin')) delete S.tag[p];
    S.glow = []; S.board = all; this.paint(v);
    const cards = [...this.boardEl.querySelectorAll<HTMLElement>('.pks-card')].slice(from, n);
    cards.forEach((c) => c.classList.remove('open'));
    if (street > 1 || slow) this.se('pkxHeart', 0.9);
    await this.sleep(slow ? 900 : street > 1 ? 520 : 220);
    for (const c of cards) { this.anim(c, [{ transform: 'none' }, { transform: 'translateY(-12px) scale(1.18)', offset: 0.45 }, { transform: 'none' }], 380); c.classList.add('open'); this.se('pkxFlip'); await this.sleep(street === 1 ? 210 : 420); }
    if (!S.folded[this.me] && S.hole.length) { const g = this.made(S.hole, S.board), better = catOf(handValue([...S.hole, ...S.board])) > catOf(handValue([...S.hole, ...S.board.slice(0, from)])); S.glow = g; this.paint(v); if (better) { this.se('notice', 0.7); this.anim(this.nowEl, [{ transform: 'scale(1.25)' }, { transform: 'none' }], 300); } }
    await this.sleep(slow ? 500 : 260);
  }
  private async playAsk(from: CharId, to: CharId, v: PkView): Promise<void> {
    this.S.turn = from; this.paint(v);
    if (from === this.me) await this.speakText(from, 'ask', t('pks.heroAsk')); else await this.speak(from, 'ask', `${v.hand}`);
    this.S.turn = to; this.paint(v);
  }
  private async playReply(p: CharId, tell: PkTell, v: PkView): Promise<void> {
    if (p === this.me) await this.speakText(p, 'cool', t(`pks.reply.${tell}.say`));
    else { await this.sleep(420); await this.speak(p, tell === 'uneasy' ? 'habit' : tell === 'confident' ? 'boast' : 'cool', `${v.hand}|reply`, true); }
  }

  private async showdown(v: PkView, r: PkResult): Promise<void> {
    const S = this.S, ids = Object.keys(r.shown) as CharId[];
    const all = { ...v, board: r.board };
    S.turn = null; S.chips = Object.fromEntries(v.players.map((p) => [p, v.chips[p] - (r.gains[p] ?? 0)]));
    if (!ids.length) {
      await this.sleep(250); await this.collect(v);
      const p = r.winners[0] ?? (Object.keys(r.gains)[0] as CharId);
      this.sub(t(p === this.me ? 'pks.stealMe' : 'pks.steal', { name: this.nm(p) }));
      await this.sleep(420); await this.payOut(v, r);
      if (p !== this.me && pkHash(`${v.hand}|steal`) % 100 < 70) await this.speak(p, 'steal', `${v.hand}`, true); else await this.sleep(700);
      this.sub(''); return;
    }
    if (S.board.length === 5 || !r.board.length) { await this.sleep(250); await this.collect(v); }
    S.step = t('pks.street.show'); S.tag = {}; this.paint(v);
    this.dim.classList.add('on'); this.sub(t('pks.showdown'), 'hot'); this.se('pkxHeart');
    await this.sleep(850);
    // 最後に賭けた人から、席の順に 1 人ずつ
    const last = [...v.log].reverse().find((l) => l.hand === v.hand && l.act === 'raise')?.who, at = Math.max(0, v.order.indexOf(last as CharId));
    const line = [...v.order.slice(at), ...v.order.slice(0, at)].filter((p) => ids.includes(p));
    const runout = S.board.length < 5;
    for (const p of line) {
      const k = this.seat(p), hole = r.shown[p]!, el = this.openEl[k];
      this.sub(t('pks.showOf', { name: this.nm(p) }));
      this.se('pkxHeart', 0.8); await this.sleep(520);
      if (k !== 'front') {
        S.open[p] = hole; this.paint(v);
        const cs = [...el.querySelectorAll<HTMLElement>('.pks-card')]; cs.forEach((c) => c.classList.remove('open'));
        this.anim(el, [{ transform: 'translate(-50%,24px) scale(.7)', opacity: 0 }, { transform: 'translate(-50%,0)', opacity: 1 }], 240); await this.sleep(300);
        for (const c of cs) { c.classList.add('open'); this.se('pkxFlip'); await this.sleep(430); }
      } else this.anim(this.holeEl, [{ transform: 'none' }, { transform: 'translateY(-12px) scale(1.04)', offset: 0.5 }, { transform: 'none' }], 420);
      if (!runout) { S.cat[p] = { text: catText([...hole, ...r.board]), win: false }; this.paint(v); this.se('select', 0.8); }
      await this.sleep(420);
    }
    if (runout) {
      this.sub(t('pks.runout'), 'hot');
      while (S.street < 3) await this.openStreet(all, S.street + 1, true);
      for (const p of line) S.cat[p] = { text: catText([...r.shown[p]!, ...r.board]), win: false };
      this.paint(v); await this.sleep(500);
    }
    // 勝った人：役を作った札が光る
    const val = (p: CharId) => handValue([...r.shown[p]!, ...r.board]), best = Math.max(...line.map(val)), tops = line.filter((p) => val(p) === best);
    for (const p of line) S.cat[p] = { text: catText([...r.shown[p]!, ...r.board]), win: tops.includes(p) };
    S.glow = madeBy([...r.shown[tops[0]]!, ...r.board]); S.folded = Object.fromEntries(v.players.map((p) => [p, !tops.includes(p)])); this.paint(v);
    this.se(tops.includes(this.me) ? 'pkxWin' : 'result');
    this.sub(t(tops.length > 1 ? 'pks.split' : tops[0] === this.me ? 'pks.winMe' : 'pks.win', { cat: catText([...r.shown[tops[0]]!, ...r.board]), name: tops.map((p) => this.nm(p)).join('・') }), 'good');
    await this.sleep(1000);
    await this.payOut(v, r);
    // 言った事との食い違い：強気・癖の言葉で賭けて、実は弱い札だった
    const liar = line.filter((p) => p !== this.me && weakShown(r.shown[p]!, r.board)).map((p) => ({ p, l: [...v.log].reverse().find((l) => l.hand === v.hand && l.who === p && l.act === 'raise' && pkSaid(l)) })).find((x) => x.l);
    if (liar) {
      this.sub(t('pks.liar', { name: this.nm(liar.p), said: pkSaid(liar.l!)!.text, cat: catText([...r.shown[liar.p]!, ...r.board]) }), 'hot'); this.se('tbxBusted', 0.8);
      await this.sleep(700); await this.speak(liar.p, tops.includes(liar.p) ? 'win' : 'caught', `${v.hand}`, true);
      const w = v.players.find((p) => p !== this.me && p !== liar.p && !v.out[p] && !tops.includes(p)); if (w) await this.speak(w, 'see', `${v.hand}`, true);
    } else {
      const w = tops.find((p) => p !== this.me), x = line.find((p) => p !== this.me && !tops.includes(p));
      if (w) await this.speak(w, 'win', `${v.hand}`, true);
      if (x && !r.bust.includes(x)) await this.speak(x, 'lose', `${v.hand}`, true);
    }
    this.sub(''); this.dim.classList.remove('on');
  }
  /** 場のチップが勝った人へ動き、＋n 枚 */
  private async payOut(v: PkView, r: PkResult): Promise<void> {
    const S = this.S, got = (Object.entries(r.gains) as [CharId, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const top = this.seat(got[0][0]), [x, y] = center(`st_${top}_2`), [cx, cy] = center(`pot_${potLevel(S.pot) || 1}`);
    this.anim(this.potEl, [{ transform: 'none', opacity: 1 }, { transform: `translate(${(x - cx) / 2}px,${(y - cy) / 2 - 30}px) scale(1.1)`, opacity: 1, offset: 0.5 }, { transform: `translate(${x - cx}px,${y - cy}px) scale(.9)`, opacity: 1, offset: 0.9 }, { transform: `translate(${x - cx}px,${y - cy}px) scale(.85)`, opacity: 0 }], 620, 'cubic-bezier(.4,0,.5,1)');
    this.se('cardSlide', 0.5); await this.sleep(560);
    S.pot = 0; this.se('pkxGain');
    for (const [p, n] of got) {
      const k = this.seat(p), at = k === 'front' ? [422, 214] : [SEAT[k].x + SEAT[k].w / 2, k === 'back' ? 84 : 150];
      S.chips[p] += n;
      // 自分が出した分が戻っただけの人には出さない
      if (n <= (r.delta[p] ?? 0) * -1 && got.length > 1) continue;
      const g = h('div', { class: `pks-gain${p === this.me ? ' me' : ''}`, style: `left:${px(at[0])};top:${px(at[1])}` }, `＋${n}`, h('small', null, t('pks.mai'))); this.gainEl.append(g);
      this.anim(g, [{ transform: 'translate(-50%,-10%) scale(1.7)', opacity: 0 }, { transform: 'translate(-50%,-50%) scale(1)', opacity: 1, offset: 0.2 }, { transform: 'translate(-50%,-60%) scale(1)', opacity: 1, offset: 0.8 }, { transform: 'translate(-50%,-110%) scale(1)', opacity: 0 }], 1500);
    }
    this.paint(v); this.shake(3);
    await this.sleep(1350); clear(this.gainEl);
  }
  private async betrayal(q: PkPromise, v: PkView): Promise<void> {
    this.sub('');
    await this.curtain('breach', [h('div', { class: 't1' }, t('pks.betray')), h('div', { class: 'pair' }, face(q.by), h('i', null, '→'), face(q.to)), h('div', { class: 't2 sm' }, t(q.by === this.me ? 'pks.betrayMe' : 'pks.betrayBy', { by: this.nm(q.by), to: this.nm(q.to) })), h('div', { class: 't3' }, h('span', null, `「${kindText(q.kind, this.nm(q.by), this.nm(q.to))}」`))], 2100, 'akcBetray', true);
    if (q.by === this.me) await this.speak(q.to, 'betrayed', `${v.hand}`, true); else await this.speak(q.by, q.kind === 'bluff' ? 'betrayBluff' : 'betray', `${v.hand}`, true);
  }
  private async bust(p: CharId, v: PkView): Promise<void> {
    this.S.out[p] = true; this.paint(v);
    if (p !== this.me) await this.speak(p, 'bust', `${v.hand}`, true);
    await this.curtain('broke', [h('div', { class: 't1' }, t('pks.no', { n: v.hand + 1 })), h('div', { class: 'pair' }, face(p)), h('div', { class: 't2 sm' }, t('pk.show.bust', { name: this.nm(p) })), h('div', { class: 't3' }, h('span', null, t('pks.bustNote', { n: v.players.filter((x) => !v.out[x]).length + 1 })))], 2200, 'fhxLose', true);
  }
  /** 「第 n 回 終了」：4 人の順位と増減。次へを押すまで開いておく */
  private async endCard(v: PkView, sound: boolean): Promise<void> {
    const r = v.results.at(-1)!, ids = PK.ranking(this.host.state()).flat(), win = r.winners;
    const last = v.hand === PK_HANDS - 1 || v.players.filter((p) => !v.out[p]).length < 2, talk = (v.hand + 1) % PK_ROUND === 0;
    const go = h('button', { type: 'button', class: 'pks-go gold', 'data-k': 'next', onclick: () => { if (v.out[this.me]) this.skip(); else this.send({ t: 'ready' }); } }, h('span', null, t(v.out[this.me] ? 'pk.skip' : last ? 'pk.toFinal' : talk ? 'pk.toTalk' : 'pks.nextHand', { n: v.hand + 2 })));
    await this.curtain('end', [h('div', { class: 't1 gap' }, t('pks.endOf', { n: v.hand + 1 }), last ? null : h('b', { class: ids.indexOf(this.me) > 1 ? 'chase' : '' }, this.gapText(v, ids))), h('div', { class: 't2 sm' }, win.length ? t(win.length > 1 ? 'pks.endSplit' : win[0] === this.me ? 'pks.endWinMe' : 'pks.endWin', { name: win.map((p) => this.nm(p)).join('・') }) : t('pks.endEven')),
      h('div', { class: 'rows' }, ids.map((p, i) => { const d = r.delta[p] ?? 0; return h('div', { class: `row${p === this.me ? ' me' : ''}${i > 1 ? ' low' : ''}` }, h('i', null, String(i + 1)), face(p), h('span', null, this.nm(p)), h('b', null, v.out[p] ? t('pk.out') : t('pk.chips', { n: v.chips[p] })), h('small', { class: d > 0 ? 'up' : d < 0 ? 'down' : '' }, d > 0 ? `＋${d}` : d < 0 ? `−${-d}` : '±0')); })),
      h('div', { class: 'lines' }, h('span', { class: 'live' }, t('pks.living')), h('span', { class: 'fall' }, t('pks.abyss'))), go], 0, sound ? 'phase' : 'open');
    this.full.querySelectorAll('.row').forEach((e, i) => this.anim(e, [{ transform: 'translateY(26px)', opacity: 0 }, { transform: 'none', opacity: 1 }], 280, 'ease-out', 260 + i * 90));
    await this.sleep(sound ? 700 : 50);
  }

  /** 生活棟に残る線（2 位と 3 位の間）までの枚数と、残りの回数 */
  private gapText(v: PkView, ids: CharId[]): string {
    const at = ids.indexOf(this.me), n = PK_HANDS - 1 - v.hand;
    if (v.out[this.me]) return t('pks.gap.rest', { n });
    if (at > 1 && v.chips[ids[1]] === v.chips[this.me]) return t('pks.gap.even', { n });
    return at > 1 ? t('pks.gap.chase', { n, k: v.chips[ids[1]] - v.chips[this.me] }) : t('pks.gap.lead', { n, k: v.chips[this.me] - (v.chips[ids[2]] ?? 0) });
  }

  // ---------------- 相談 ----------------
  private async playTalk(from: PkView | null, v: PkView): Promise<void> {
    if (!from || from.phase !== 'talk') {
      this.idle(''); this.sub('');
      void this.sleep(430).then(() => { this.dim.classList.remove('on'); this.exact(v); });
      await this.curtain('talk', [h('div', { class: 't1' }, t('pks.talkNo', { n: v.round + 1 })), h('div', { class: 't2' }, t('pks.talkTitle')), h('div', { class: 't3' }, h('span', null, t('pks.talkNote', { n: PK_ROUND })))], 1900, 'pkxRound');
      await this.playTruth(v);
      if (v.hand === 0) for (const p of v.players.filter((x) => x !== this.me)) await this.speak(p, 'open', 'open', true);
      return;
    }
    // 返事・新しい話
    for (const o of v.offers) {
      const was = from.offers.find((x) => x.id === o.id);
      if (!was) {
        if (o.from === this.me) { await this.speakText(this.me, 'offer', o.give && o.want ? t('pks.heroOffer.both') : t(o.give ? 'pks.heroOffer.give' : 'pks.heroOffer.want')); }
        else await this.speak(o.from, 'offer', `${v.hand}`, true);
      } else if (was.reply === 'pending' && (o.reply === 'yes' || o.reply === 'no')) {
        const yes = o.reply === 'yes', who = o.to;
        if (who !== this.me) await this.speak(who, yes ? 'yes' : 'no', `${v.hand}|${o.id}`, true);
        if (yes) { this.se('pkxWin', 0.7); this.sub(t('pk.talk.deal', { name: this.nm(o.from === this.me ? o.to : o.from) }), 'good'); await this.sleep(1000); }
        else if (who !== this.me) { this.sub(t('pk.talk.no', { name: this.nm(who) })); await this.sleep(700); }
      }
    }
    // ほかの 2 人がまとまったのは見える（中身は分からない）
    const pair = (s: PkView) => v.players.filter((p) => p !== this.me && !v.out[p] && this.busy(s, p)).sort().join();
    if (!v.partner && pair(from) !== pair(v) && this.pairs().length) { const [a, b] = this.pairs().at(-1)!; this.sub(t('pks.others', { a: this.nm(a), b: this.nm(b) })); this.se('notice', 0.6); await this.sleep(1900); }
  }
  // ---------------- 差し向かい（8 回目の後。画面は duoroom.ts） ----------------
  private topicKey(f: Pick<PkSeenFace, 'kind' | 'say'>): string { return f.say === 'hide' ? 'h' : `${f.kind === 'steal' ? 's' : 'f'}${f.say === 'strong' ? 's' : 'w'}`; }
  private async playFace(from: PkView | null, v: PkView): Promise<void> {
    this.idle(''); this.sub('');
    if (this.full.classList.contains('on')) void this.lift();
    this.duo ??= new DuoRoom({
      name: (p) => this.nm(p), title: t('pks.face.title'), bg: 'duo_pk', rules: [1, 2, 3].map((i) => t(`pks.face.rule${i}`)),
      left: () => (this.host.over() ? 0 : this.left()), hold: (ms) => this.host.resetClock(ms ?? undefined),
      seen: (no, [a, b]) => {
        const s = this.host.state(), with2 = (x: { from: CharId; to: CharId }) => [x.from, x.to].includes(a) && [x.from, x.to].includes(b), dice = pkHash(`${no}|${a}|${b}|seen`) % 100;
        const how = s.pacts?.some((x) => with2(x) && x.reply === 'yes') ? (dice < 65 ? 'shake' : 'nod') : dice < 45 ? 'nod' : 'apart';
        return t(`duo.seen.${how}`, { a: this.nm(a), b: this.nm(b) });
      },
    });
    this.duo.mount(this.root);
    await this.duo.show(this.faceView(v), !from);
  }
  private faceView(v: PkView) {
    const me = this.me, q = v.mate, ours = <T extends { from: CharId; to: CharId }>(x: T) => x.from === q || x.to === q;
    const say = (p: CharId, key: string, vars: Record<string, number> = {}) => (p === me ? duoHero(key, vars) : duoSay(p, key, vars));
    const lines: (DuoLine & { at: number })[] = [], opts: DuoOpt[] = [];
    for (const f of v.faces.filter(ours)) {
      lines.push({ at: f.id, id: `q${f.id}`, who: f.from, text: say(f.from, f.kind === 'steal' ? 'qs' : 'qf', { n: f.hand + 1 }), expr: 'think' });
      if (f.say) lines.push({ at: f.id, id: `a${f.id}`, who: f.to, text: say(f.to, this.topicKey(f)), expr: f.say === 'hide' ? 'think' : 'normal', mark: f.to === me && f.say !== 'hide' ? this.truth(f) : undefined });
    }
    for (const x of v.pacts.filter(ours)) {
      lines.push({ at: x.id, id: `p${x.id}`, who: x.from, text: say(x.from, 'po'), expr: 'smile' });
      if (x.reply !== 'pending') lines.push({ at: x.id, id: `r${x.id}`, who: x.to, text: say(x.to, x.reply === 'yes' ? 'py' : 'pn'), expr: x.reply === 'yes' ? 'smile' : 'think' });
    }
    lines.sort((a, b) => a.at - b.at);
    const base = { no: v.meet ?? 0, meets: v.meets ?? [], me, mate: q, lines };
    if (!q) return { ...base, prompt: t('duo.noHear'), opts: [{ k: 'skip', label: t('duo.skip'), cls: 'plain', run: () => this.skip() }] };
    const ask = v.faces.find((f) => f.to === me && !f.say), pact = v.pacts.find((x) => x.to === me && x.reply === 'pending'), name = this.nm(q);
    if (ask) {
      // 本当の答えには印を付ける（嘘をつくかどうかは、分かって選ぶ）
      for (const k of ['strong', 'weak'] as const) opts.push({ k: `say_${k}`, label: t(`pks.face.${k}.${ask.kind}`), sub: t(ask.strong === (k === 'strong') ? 'duo.true' : 'duo.lie'), run: () => this.send({ t: 'say', id: ask.id, say: k }) });
      opts.push({ k: 'say_hide', label: t('duo.sayNo'), cls: 'plain', run: () => this.send({ t: 'say', id: ask.id, say: 'hide' }) });
      return { ...base, prompt: t('pks.face.asked', { name }), opts, extra: h('div', { class: 'duo-cards' }, h('div', null, h('small', null, t('pks.face.cards', { n: ask.hand + 1 })), (ask.cards ?? []).map((c) => pkCard(c, 42))), ask.board?.length ? h('div', null, h('small', null, t('pks.face.board')), ask.board.map((c) => pkCard(c, 42))) : null) };
    }
    if (pact) return { ...base, prompt: t('pks.face.pacted', { name }), opts: [{ k: 'pact_no', label: t('pks.face.pactNo'), cls: 'plain', run: () => this.send({ t: 'pactAnswer', id: pact.id, yes: false }) }, { k: 'pact_yes', label: t('pks.face.pactYes'), cls: 'gold', disabled: !PK.validate(this.host.state(), me, { t: 'pactAnswer', id: pact.id, yes: true }), run: () => this.send({ t: 'pactAnswer', id: pact.id, yes: true }) }] };
    if (v.ready[me]) return { ...base, wait: true, prompt: t('duo.doneWait', { name }), opts };
    if (v.faces.some((f) => f.from === me && !f.say) || v.pacts.some((x) => x.from === me && x.reply === 'pending')) return { ...base, wait: true, prompt: t('duo.wait', { name }), opts };
    const s = this.host.state();
    for (const x of pkTopics(v, q)) { const m: PkMove = { t: 'question', hand: x.hand }; if (PK.validate(s, me, m)) opts.push({ k: `ask_${x.hand}`, label: t(x.kind === 'steal' ? 'pks.face.askSteal' : 'pks.face.askFold', { n: x.hand + 1 }), sub: t(x.kind === 'steal' ? 'pks.face.askStealNote' : 'pks.face.askFoldNote'), run: () => this.send(m) }); }
    if (PK.validate(s, me, { t: 'pact' })) opts.push({ k: 'pact', label: t('pks.face.pact'), sub: t('pks.face.pactNote'), run: () => this.send({ t: 'pact' }) });
    opts.push({ k: 'done', label: t('duo.done'), cls: opts.length ? 'plain' : 'gold', run: () => this.send({ t: 'ready' }) });
    return { ...base, prompt: t(opts.some((o) => o.k.startsWith('ask_')) ? 'pks.face.pick' : 'duo.pick'), opts };
  }
  /** 言った事と、札の食い違い */
  private truth(f: PkSeenFace): { text: string; cls: string } { const ok = (f.say === 'strong') === f.strong; return { text: t(ok ? 'duo.true' : 'duo.lie'), cls: ok ? 'true' : 'lie' }; }
  /** 最後の相談の前：差し向かいで聞いた手の札を、聞いた人だけが確かめる */
  private async playTruth(v: PkView): Promise<void> {
    const list = v.faces.filter((f) => f.from === this.me && f.shown);
    if (!list.length) return;
    const w = 36 * (parseFloat(this.root.style.getPropertyValue('--k')) || 1);
    await this.curtain('truth', [h('div', { class: 't2 sm' }, t('pks.truth.title')), h('div', { class: 'tru' }, list.map((f) => { const tr = this.truth(f); return h('div', null, face(f.to), h('span', null, h('small', null, t('pks.truth.said', { name: this.nm(f.to), n: f.hand + 1 })), h('b', null, f.say === 'hide' ? t('pks.truth.none') : `「${duoSay(f.to, this.topicKey(f))}」`)), h('div', { class: 'cs' }, (f.cards ?? []).map((c) => pkCard(c, w))), h('em', { class: f.strong ? 'strong' : 'weak' }, t(`pks.face.${f.strong ? 'strong' : 'weak'}.${f.kind}`)), h('i', { class: f.say === 'hide' ? '' : tr.cls }, f.say === 'hide' ? '' : tr.text)); }))], 2600, list.some((f) => f.say !== 'hide' && this.truth(f).cls === 'lie') ? 'akcBetray' : 'pkxFlip', true);
  }
  /** 手札だけの強さの目安（人数なりの並と比べて 3 段）。同じ手札にはいつも同じ答え */
  private power(hole: PkCard[], foes: number): 'high' | 'mid' | 'low' {
    const n = Math.max(1, foes), x = winChance(hole, [], n, hole[0] * 53 + hole[1], 400) * (n + 1);
    return x >= 1.35 ? 'high' : x >= 0.95 ? 'mid' : 'low';
  }
  private busy(v: PkView, p: CharId): boolean { return !v.askable.includes(p); }
  /** 主人公の入っていない約束の組 */
  private pairs(): [CharId, CharId][] {
    const s = this.host.state(), r = Math.floor(s.hand / PK_ROUND), out: [CharId, CharId][] = [];
    for (const q of s.promises) if (q.round === r && q.by !== this.me && q.to !== this.me && !out.some((x) => x.includes(q.by) && x.includes(q.to))) out.push([q.by, q.to]);
    return out;
  }

  // ---------------- 話す ----------------
  private speak(p: CharId, key: string, seed: string, press = false): Promise<void> { return this.speakText(p, key, pkLine(p, key, seed), press); }
  /** press：見せ場の台詞。読み終えて押すまで残す */
  private async speakText(p: CharId, key: string, text: string, press = false): Promise<void> {
    const k = this.seat(p), el = h('div', { class: `pks-say ${k}` }, h('div', { class: 'ci' }, h('img', { src: portraitUrl(p, FACE[key] ?? 'normal'), alt: '' })), h('div', { class: 'nm' }, this.nm(p)), h('div', { class: 'bx' }, pkFold(text, k === 'back' ? 14 : 10).map((x) => h('span', null, x))));
    clear(this.say); this.say.append(el); this.rush = false;
    this.se('pkxPop', 0.7);
    this.anim(el, [{ transform: 'translateY(-10px) scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], 200);
    const ms = Math.max(1500, 800 + text.length * 95);
    if (press) await this.read(ms, el.querySelector('.bx')!); else await this.sleep(ms);
    if (el.isConnected) { const a = this.anim(el, [{ opacity: 1 }, { opacity: 0 }], 160); a.onfinish = () => el.remove(); setTimeout(() => el.remove(), 260); }
    await this.sleep(120);
    this.rush = false;
  }
  private sub(text: string, cls = ''): void {
    const e = this.subEl;
    if (e.textContent === text) return;
    e.className = `pks-sub ${cls}${text ? ' on' : ''}`; clear(e); append(e, text);
    this.w.classList.toggle('subon', !!text);
    if (text) this.anim(e, [{ opacity: 0, transform: 'translateX(-50%) translateY(8px)' }, { opacity: 1, transform: 'translateX(-50%)' }], 220);
  }

  // ---------------- 操作 ----------------
  private send(m: PkMove): void {
    if (this.running || !PK.validate(this.host.state(), this.me, m)) return;
    this.token++; this.L = {}; clear(this.panel); clear(this.askBtn); this.askBtn.style.display = 'none'; this.askBtn.classList.remove('guide'); this.sub(''); this.idle('');
    this.host.submit(m);
  }
  private skip(): void {
    const s = this.host.state(); s.fast = true;
    const who = PK.pending(s).find((p) => p !== this.me);
    if (!who || this.running) return;
    this.token++; this.sub('');
    const m = this.host.think(who);
    this.host.npc(who, PK.validate(s, who, m) ? m : PK.defaultMove(s, who) as PkMove);
  }
  private idle(text: string, extra?: Child): void { clear(this.bar); this.bar.className = 'pks-bar idle'; this.w.classList.add('idle'); append(this.bar, [h('div', { class: 'wait' }, text), extra]); }
  /** 見せ終わった後：主人公のボタン、または NPC の次の手 */
  private settle(): void {
    const v = this.cur!;
    if (this.full.classList.contains('on') && v.phase !== 'show') void this.lift();
    this.controls();
    this.pace(v);
  }
  private pace(v: PkView): void {
    const s = this.host.state();
    if (!v.live || this.host.over()) return;
    const wait = PK.pending(s).filter((p) => PK.held!(s, p));
    // 相談：主人公への返事 → ほかの返事 → 席の順に持ちかける人
    const asked = (p: CharId, by?: CharId) => s.offers.some((o) => o.to === p && o.reply === 'pending' && (!by || o.from === by));
    const mate = v.phase === 'face' ? v.mate : null, owesFace = (p: CharId) => !!s.faces?.some((f) => f.to === p && !f.say) || !!s.pacts?.some((x) => x.to === p && x.reply === 'pending');
    // 差し向かい：目の前の人 → ほかの席の2人
    const who = v.phase === 'face' ? wait.find((p) => p === mate) ?? wait.find(owesFace) ?? wait[0] : v.phase === 'talk' ? wait.find((p) => asked(p, 'hero')) ?? wait.find((p) => asked(p)) ?? wait.find((p) => !s.ready[p] && !s.offers.some((o) => o.from === p && o.reply === 'pending')) : wait[0];
    if (!who) return;
    const token = this.token, firstTalk = v.phase === 'talk' && !s.offers.some((o) => o.round === v.round);
    const need = v.toMatch - (v.bet[who] ?? 0), gone = !!s.out.hero || !!s.folded.hero;
    let ms = v.phase === 'talk' ? (asked(who, 'hero') ? 900 : firstTalk ? P.npcFirstOfferMs : P.npcTalkMs) : v.phase === 'show' ? P.npcShowMs : P.npcActMs + (need > s.chips[who] * 0.35 ? 900 : 0);
    if (gone && v.phase === 'bet') ms *= 0.7;
    if (v.phase === 'face') ms = who === mate ? Math.max(this.duo?.hush() ?? 0, owesFace(who) ? 1000 : P.npcTalkMs) : mate ? 500 : 1300;
    void this.sleep(ms).then(() => {
      const now = this.host.state();
      if (this.dead || this.running || token !== this.token || this.host.over() || !PK.pending(now).includes(who)) return;
      this.rush = false;
      // 主人公が相談の相手を選んでいる間は、割り込まない
      if (v.phase === 'talk' && this.L.to && !asked(who, 'hero')) { this.pace(v); return; }
      const m = this.host.think(who);
      this.token++; this.host.npc(who, PK.validate(now, who, m) ? m : PK.defaultMove(now, who) as PkMove);
    });
  }

  private btn(k: string, cls: string, ic: string, name: string, note: string, run: (() => void) | null): HTMLButtonElement {
    const g = this.host.practice?.guide(this.cur!), lock = !!g && g.allow !== k;
    return h('button', { type: 'button', 'data-k': k, class: `pks-btn ${!run ? 'off' : cls}${g && !lock ? ' guide' : ''}${lock ? ' lock' : ''}`, disabled: !run || lock, onclick: () => run?.() }, pic(ic, 'ic'), h('span', null, h('b', null, name), h('small', null, note)));
  }
  /** 練習の案内で、いま読み上げた文（描き直しのたびに鳴らさない） */
  private said = '';
  private controls(): void {
    const v = this.cur!, me = this.me;
    clear(this.panel); clear(this.askBtn); this.askBtn.style.display = 'none'; this.askBtn.classList.remove('guide');
    if (this.host.over()) { this.idle(''); return; }
    const g = this.host.practice?.guide(v);
    if (g && g.text !== this.said) { this.said = g.text; sayHost(g.text); }
    if (g) this.panel.append(h('div', { class: 'pks-tut' }, face('host_observer'), h('div', null, h('small', null, g.title), h('p', null, g.text))));
    if (v.phase === 'exchange') { this.exchange(v); return; }
    if (v.phase === 'talk') { this.talk(v); return; }
    if (v.phase === 'show') { this.idle('', this.host.practice ? h('button', { type: 'button', class: 'pks-go gold in', 'data-k': 'next', onclick: () => this.send({ t: 'ready' }) }, h('span', null, t('pk.next'))) : null); return; }
    const ask = openAsk(v);
    if (ask?.to === me) { this.replyPanel(v); return; }
    if (ask || v.turn !== me) {
      const off = v.out[me] ? t('pk.heroOut') : v.folded[me] ? t('pk.folded') : t('pks.thinking', { name: this.nm(ask?.to ?? v.turn!) });
      this.idle(off, v.out[me] || v.folded[me] ? h('button', { type: 'button', class: 'pks-go gold in', 'data-k': 'skip', onclick: () => this.skip() }, h('span', null, t('pk.skip'))) : null);
      return;
    }
    // 主人公の番
    const need = v.toMatch - v.bet[me], left = v.chips[me], s = this.host.state(), r = raiseRange(v, me), can = !!r && PK.validate(s, me, { t: 'act', a: 'raise', to: r.max });
    const act = (m: PkMove) => () => this.send(m), first = v.toMatch === 0;
    clear(this.bar); this.bar.className = 'pks-bar'; this.w.classList.remove('idle');
    append(this.bar, [
      this.btn('fold', 'red', 'ic_fold', t('pks.do.fold'), t(need > 0 ? 'pks.note.fold' : 'pks.note.foldNo'), need > 0 ? act({ t: 'act', a: 'fold' }) : null),
      this.btn('check', 'green', 'ic_check', t('pks.do.check'), t(need > 0 ? 'pks.note.checkNo' : 'pks.note.check'), need > 0 ? null : act({ t: 'act', a: 'check' })),
      this.btn('call', 'green', 'ic_call', need > 0 && need < left ? t('pks.do.callN', { n: need }) : t('pks.do.call'), t(need <= 0 ? 'pks.note.callNo' : need >= left ? 'pks.note.callAll' : 'pks.note.call', { n: left }), need > 0 ? (need >= left ? () => { this.L.panel = 'allin'; this.controls(); } : act({ t: 'act', a: 'call' })) : null),
      this.btn('raise', 'gold', first ? 'ic_bet' : 'ic_raise', t(first ? 'pks.do.bet' : 'pks.do.raise'), t(can ? (first ? 'pks.note.bet' : 'pks.note.raise') : 'pks.note.raiseNo'), can ? () => { this.L.panel = this.L.panel === 'raise' ? undefined : 'raise'; this.controls(); } : null),
      this.btn('allin', 'gold', 'ic_allin', t('pks.do.allin'), t('pks.note.allin', { n: left }), can || need >= left ? () => { this.L.panel = 'allin'; this.controls(); } : null)]);
    if (can && r && this.L.panel === 'raise') this.raisePanel(v, r, need, first);
    if (this.L.panel === 'allin') this.panel.append(h('div', { class: 'pks-strip ask' }, h('p', null, t('pks.allinSure', { n: left })), h('div', { class: 'r' }, h('button', { type: 'button', class: 'pks-go', onclick: () => { this.L.panel = undefined; Sound.se('back'); this.controls(); } }, h('span', null, t('pks.stop'))), h('button', { type: 'button', class: 'pks-go gold', 'data-k': 'allinGo', onclick: () => this.send(can && r ? { t: 'act', a: 'raise', to: r.max } : { t: 'act', a: 'call' }) }, h('span', null, t('pks.allinGo'))))));
    // 約束の念押し
    const mine = v.promises.filter((q) => q.by === me && q.round === v.round && q.status === 'open'), must = mine.find((q) => q.kind === 'fold' && v.raisers.includes(q.to));
    const bl = v.hand % PK_ROUND === 0 && !v.raisers.includes(me) ? mine.find((q) => q.kind === 'bluff') : undefined;
    this.sub(this.L.panel || g ? '' : must ? t('pk.promise.warn', { name: this.nm(must.to) }) : bl ? t('pk.promise.warnBluff', { name: this.nm(bl.to) }) : '', 'hot');
    // 賭けた人に声をかける
    const to = [...v.log].reverse().find((l) => l.hand === v.hand && l.act === 'raise' && l.who !== me)?.who;
    if (to && need > 0 && PK.validate(s, me, { t: 'ask', to }) && (!g || g.allow === 'ask')) {
      this.askBtn.style.display = ''; this.askBtn.dataset.k = 'ask'; this.askBtn.classList.toggle('guide', g?.allow === 'ask'); append(this.askBtn, [h('b', null, t('pks.askTo', { name: this.nm(to) })), h('small', null, t('pks.askNote'))]);
      this.askBtn.onclick = () => this.send({ t: 'ask', to });
    }
  }
  private raisePanel(v: PkView, r: { min: number; max: number }, need: number, first: boolean): void {
    const pot = v.pot + need, fix = (x: number) => Math.max(r.min, Math.min(r.max, Math.round(x))), step = Math.max(1, v.blinds[0]);
    let to = fix(this.L.raise ?? v.toMatch + pot / 2);
    // 同じ枚数になる候補は 1 つにまとめる
    const picks: { k: string; x: number }[] = [];
    for (const [k, x] of [['min', r.min], ['half', v.toMatch + pot / 2], ['pot', v.toMatch + pot], ['stack', v.bet[this.me] + v.chips[this.me] / 2]] as [string, number][]) if (!picks.some((q) => q.x === fix(x))) picks.push({ k, x: fix(x) });
    picks.sort((a, b) => a.x - b.x);
    const set = (x: number) => { const y = fix(x); if (y === to) return; to = y; Sound.se('chip'); draw(); };
    const quick = picks.map(({ k, x }) => h('button', { type: 'button', onclick: () => set(x) }, t(`pk.do.${k}`), h('b', null, t('pk.chips', { n: x }))));
    const num = h('span'), note = h('small'), go = h('span');
    // ＋−は押し続けると続けて変わる
    const bump = (label: string, d: number) => {
      const b = h('button', { type: 'button', class: `s ${label === '−' ? 'minus' : 'plus'}`, 'aria-label': label }, label) as HTMLButtonElement;
      let hold = 0;
      const stop = () => { clearInterval(hold); hold = 0; };
      b.addEventListener('pointerdown', () => { set(to + d); stop(); let k = 0; hold = window.setInterval(() => { if (!b.isConnected || b.disabled) stop(); else if (++k > 3) set(to + d); }, 95); });
      for (const e of ['pointerup', 'pointercancel', 'pointerleave']) b.addEventListener(e, stop);
      return b;
    };
    const minus = bump('−', -step), plus = bump('＋', step);
    const draw = () => {
      this.L.raise = to;
      num.textContent = t('pk.chips', { n: to }); note.textContent = t('pks.raiseNote', { n: to - v.toMatch });
      go.textContent = t(to === r.max ? 'pks.allinGo' : first ? 'pks.betGo' : 'pks.raiseGo', { n: to });
      minus.disabled = to <= r.min; plus.disabled = to >= r.max;
      quick.forEach((b, i) => b.classList.toggle('on', picks[i].x === to));
    };
    draw();
    this.panel.append(h('div', { class: 'pks-strip' }, h('div', { class: 'q', style: `grid-template-columns:repeat(${quick.length}, 1fr)` }, quick),
      h('div', { class: 'r' }, minus, h('div', { class: 'v' }, num, note), plus, h('button', { type: 'button', class: 'pks-go gold', 'data-k': 'raiseGo', onclick: () => this.send({ t: 'act', a: 'raise', to }) }, go))));
  }
  private replyPanel(v: PkView): void {
    const from = openAsk(v)!.from;
    this.sub(t('pks.asked', { name: this.nm(from) }));
    clear(this.bar); this.bar.className = 'pks-bar three'; this.w.classList.remove('idle');
    append(this.bar, (['confident', 'calm', 'uneasy'] as PkTell[]).map((k) => h('button', { type: 'button', 'data-k': `reply_${k}`, class: 'pks-btn navy', onclick: () => this.send({ t: 'reply', tell: k }) }, h('span', null, h('b', null, t(`pks.reply.${k}`)), h('small', null, `「${t(`pks.reply.${k}.say`)}」`)))));
  }
  private exchange(v: PkView): void {
    const n = (this.L.n ??= v.bank), set = (x: number) => { this.L.n = Math.max(0, Math.min(v.bank, x)); Sound.se('chip'); this.controls(); };
    this.panel.append(pkExchange(v.bank, n, set, () => { Sound.se('coins'); this.send({ t: 'exchange', n }); }));
    this.idle('');
  }
  private talk(v: PkView): void {
    const me = this.me, s = this.host.state(), L = this.L;
    const begin = () => { s.fast = true; for (const o of v.offers.filter((x) => x.to === me && x.reply === 'pending')) PK.submit(s, me, { t: 'answer', id: o.id, yes: false }); this.send({ t: 'ready' }); };
    if (v.out[me]) { this.idle(t('pk.heroOut'), h('button', { type: 'button', class: 'pks-go gold in', 'data-k': 'skip', onclick: () => this.skip() }, h('span', null, t('pk.skip')))); return; }
    clear(this.bar); this.bar.className = 'pks-bar talk'; this.w.classList.remove('idle');
    const heroName = this.nm(me), start = h('button', { type: 'button', class: `pks-go in${v.partner ? ' gold' : ''}`, 'data-k': 'start', disabled: v.ready[me], onclick: begin }, h('span', null, t(v.partner ? 'pk.talk.start' : 'pks.startAlone')));
    const deal = (o: { give: PkKind | null; want: PkKind | null; from: CharId; to: CharId }) => h('div', { class: 'deal' }, h('div', null, pic(o.give === 'bluff' ? 'ic_deal_bluff' : 'ic_deal_fold', o.give ? '' : 'none'), h('p', null, h('small', null, t('pks.promiseOf', { name: this.nm(o.from) })), kindText(o.give, this.nm(o.from), this.nm(o.to)))), h('div', null, pic(o.want === 'bluff' ? 'ic_deal_bluff' : 'ic_deal_fold', o.want ? '' : 'none'), h('p', null, h('small', null, t('pks.promiseOf', { name: this.nm(o.to) })), kindText(o.want, this.nm(o.to), this.nm(o.from)))));
    const ask = v.offers.find((o) => o.to === me && o.reply === 'pending');
    if (ask) {
      this.sub('');
      this.panel.append(h('div', { class: 'pks-talk' }, h('h3', null, t('pk.talk.from', { name: this.nm(ask.from) })), deal(ask)));
      append(this.bar, [h('button', { type: 'button', class: 'pks-go in', 'data-k': 'no', onclick: () => this.send({ t: 'answer', id: ask.id, yes: false }) }, h('span', null, t('pk.talk.refuse'))), h('button', { type: 'button', class: 'pks-go gold in', 'data-k': 'yes', onclick: () => this.send({ t: 'answer', id: ask.id, yes: true }) }, h('span', null, t('pk.talk.yes')))]);
      return;
    }
    // 前の周に破られた話を、ほかの人へ
    const tells = v.promises.filter((q) => q.to === me && q.status === 'broken' && q.round === v.round - 1).flatMap((q) => v.players.filter((p) => PK.validate(s, me, { t: 'tell', to: p, id: q.id })).map((p) => h('button', { type: 'button', class: 'pks-tell', onclick: () => { Sound.se('select'); this.send({ t: 'tell', to: p, id: q.id }); } }, t('pks.tellTo', { to: this.nm(p), by: this.nm(q.by) }))));
    const heard = v.promises.filter((q) => q.heard.includes(me) && q.status === 'broken' && q.round === v.round - 1).map((q) => h('p', { class: 'heard' }, t('pk.talk.heard', { to: this.nm(q.to), by: this.nm(q.by) })));
    if (v.partner) {
      const q = v.promises.filter((x) => x.round === v.round && (x.by === me || x.to === me)), get = (by: CharId) => q.find((x) => x.by === by)?.kind ?? null;
      this.panel.append(h('div', { class: 'pks-talk' }, h('h3', null, t('pk.talk.deal', { name: this.nm(v.partner) })), deal({ from: me, to: v.partner, give: get(me), want: get(v.partner) }), heard, tells));
      this.sub(''); this.bar.append(start); return;
    }
    const wait = v.offers.find((o) => o.from === me && o.reply === 'pending');
    if (wait) { append(this.bar, [h('div', { class: 'wait' }, t('pk.talk.waiting', { name: this.nm(wait.to) }))]); return; }
    if (L.to && !v.askable.includes(L.to)) L.to = undefined;
    if (L.to) {
      const to = L.to; L.give ??= L.give === null ? null : 'fold'; L.want ??= L.want === null ? null : 'fold';
      const pick = (side: 'give' | 'want', by: CharId, tw: CharId) => h('div', { class: 'pick' }, h('small', null, t('pks.promiseOf', { name: this.nm(by) })), (['fold', 'bluff', null] as const).map((k) => h('button', { type: 'button', class: L[side] === k ? 'on' : '', 'data-k': `${side}_${k}`, onclick: () => { L[side] = k; Sound.se('select'); this.controls(); } }, kindText(k, this.nm(by), this.nm(tw)))));
      const m: PkMove = { t: 'offer', to, give: L.give ?? null, want: L.want ?? null };
      this.panel.append(h('div', { class: 'pks-talk pickers' }, pick('give', me, to), pick('want', to, me)));
      append(this.bar, [h('button', { type: 'button', class: 'pks-go in', 'data-k': 'back', onclick: () => { L.to = undefined; Sound.se('back'); this.controls(); } }, h('span', null, t('pks.stop'))), h('button', { type: 'button', class: 'pks-go gold in', 'data-k': 'offer', disabled: !PK.validate(s, me, m), onclick: () => this.send(m) }, h('span', null, t('pk.talk.pick', { name: this.nm(to) })))]);
      this.sub(''); return;
    }
    void heroName;
    this.sub(t('pks.talkGuide'));
    if (heard.length || tells.length) this.panel.append(h('div', { class: 'pks-talk small' }, heard, tells));
    append(this.bar, [v.players.filter((p) => p !== me && !v.out[p]).map((p) => h('button', { type: 'button', class: 'pks-btn navy who', 'data-k': `to_${p}`, disabled: !v.askable.includes(p), onclick: () => { L.to = p; Sound.se('select'); this.controls(); } }, face(p), h('span', null, h('b', null, this.nm(p)), h('small', null, t(v.askable.includes(p) ? 'pks.talkTo' : this.pairs().some((x) => x.includes(p)) ? 'pks.talkTaken' : v.offers.some((o) => o.round === v.round && o.from === me && o.to === p && o.reply === 'no') ? 'pks.talkNo1' : 'pks.talkBusy'))))), start]);
  }

  // ---------------- 小窓 ----------------
  private openBox(what: 'cards' | CharId): void {
    const v = this.cur; if (!v) return;
    clear(this.box); this.box.classList.add('on');
    const close = () => { this.box.classList.remove('on'); clear(this.box); };
    append(this.box, h('section', { class: 'pks-boxin', onclick: (e: MouseEvent) => e.stopPropagation() }, h('h2', null, what === 'cards' ? t('pk.cards.title') : t('pk.rec.title', { name: this.nm(what) })), closeX(t('common.close'), close, 'pks-x'), what === 'cards' ? pkCats(v.hole.length ? catOf(handValue([...v.hole, ...v.board])) : -1) : this.record(v, what)));
    this.box.onclick = close;
  }
  /** 賭け方の記録：言った言葉と、見えた札 */
  private record(v: PkView, p: CharId): Child {
    // 今の勝負で賭けた分も数える（賭けた直後に開くと「まだ一度も賭けていません」と出ていた）
    const r = v.record[p], raised = r.raised + (v.phase === 'bet' && v.raisers.includes(p) ? 1 : 0);
    const rows = v.results.flatMap((res) => {
      const ls = v.log.filter((l) => l.hand === res.hand && l.who === p && (l.act === 'raise' || l.act === 'call') && pkSaid(l)), l = [...ls].reverse().find((x) => x.tell !== 'calm') ?? ls.at(-1);
      if (!l) return [];
      const sh = res.shown[p];
      return [h('div', null, h('i', null, t('pks.no', { n: res.hand + 1 })), h('span', null, `「${pkSaid(l)!.text}」`), h('b', { class: sh ? (weakShown(sh, res.board) ? 'weak' : 'strong') : '' }, sh ? t(weakShown(sh, res.board) ? 'pk.rec.weakOne' : 'pk.rec.strong') : t('pk.rec.unknown')))];
    });
    // いま効いている約束の中身も、名札から見直せるように
    const deals = v.promises.filter((q) => q.round === v.round && q.status === 'open' && (q.by === p && q.to === this.me || q.to === p && q.by === this.me));
    const told = v.faces.filter((f) => f.from === this.me && f.to === p && f.say).map((f) => h('div', null, h('i', null, t('pks.no', { n: f.hand + 1 })), h('span', null, `${t('pks.face.title')}「${duoSay(p, this.topicKey(f))}」`), h('b', { class: f.shown ? (f.strong ? 'strong' : 'weak') : '' }, f.shown ? t(`pks.face.${f.strong ? 'strong' : 'weak'}.${f.kind}`) : t('pk.rec.unknown'))));
    return [deals.length ? h('div', { class: 'recdeal' }, deals.map((q) => h('p', null, h('small', null, t('pks.promiseOf', { name: this.nm(q.by) })), kindText(q.kind, this.nm(q.by), this.nm(q.to))))) : null, h('p', null, t('pk.rec.raised', { n: raised, max: r.hands }), ...(r.shown ? ['　', t('pk.rec.weak', { n: r.weak, max: r.shown })] : [])), h('div', { class: 'recrows' }, rows.length || told.length ? [told, rows.reverse()] : raised ? null : h('div', null, t('pk.rec.none')))];
  }
}

/** 役の強さの表（強い順。今の役を光らせる）。例の札つき */
const SAMPLE: Record<number, string> = { 8: '9♥ 8♥ 7♥ 6♥ 5♥', 7: 'Q♠ Q♥ Q♦ Q♣ 4♠', 6: 'K♠ K♥ K♦ 8♣ 8♠', 5: 'A♦ J♦ 9♦ 6♦ 3♦', 4: '8♠ 7♦ 6♣ 5♥ 4♠', 3: '7♠ 7♥ 7♣ K♦ 2♠', 2: 'J♠ J♦ 5♥ 5♣ 9♠', 1: '10♠ 10♥ K♣ 6♦ 3♠', 0: 'A♠ J♦ 8♣ 5♥ 2♠' };
export const pkCats = (now: number) => h('div', { class: 'pks-cats' }, [8, 7, 6, 5, 4, 3, 2, 1, 0].map((c, i) => h('div', { class: c === now ? 'on' : '' }, h('i', null, String(i + 1)), h('b', null, t(`pk.cat.${c}`)), h('em', null, SAMPLE[c].split(' ').map((x) => h('u', { class: /[♥♦]/.test(x) ? 'red' : '' }, x))), h('span', null, t(`pk.catNote.${c}`)))));

/** メダルをチップに替える札（受付と、受付を通らなかった時の卓で使う） */
export function pkExchange(bank: number, n: number, set: (x: number) => void, ok: () => void): HTMLElement {
  return h('div', { class: 'pks-ex' }, h('h3', null, t('pk.ex.title')), h('p', null, t('pk.ex.note')),
    h('div', { class: 'flow' }, h('div', null, h('small', null, t('pks.ex.medal', { n: bank })), numStepper({ min: 0, max: bank, value: n, onStep: (d) => set(n + d) }).el, h('div', { class: 'q' }, h('button', { type: 'button', onclick: () => set(0) }, t('pk.ex.none')), h('button', { type: 'button', onclick: () => set(bank) }, t('pk.ex.all')))),
      h('i', null, '→'), h('div', { class: 'to' }, h('small', null, t('pks.ex.chips')), h('b', null, t('pk.chips', { n: PK_CONF.approved.chips + n * PK_CONF.approved.medalToChip })), h('small', null, t('pks.ex.sum', { a: PK_CONF.approved.chips, b: n })))),
    h('button', { type: 'button', class: 'pks-go gold', 'data-k': 'exGo', onclick: ok }, h('span', null, t('pk.ex.ok'))));
}
