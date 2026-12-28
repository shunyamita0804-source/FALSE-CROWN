/**
 * クラウン・フォート（DAY10、matches/fort.ts。docs/fort.md）の画面。全面が立体の盤（ui/games/fortscene.ts）で、会場は歩かない。
 * - 配置：砦を選ぶ → 兵の数を仮に置く（何度でも直せる）→「これで確定しますか？」→ 覆いの馬車が走る。NPC の馬車も同時に走る。
 * - 全員の配置が終わる → 蓋が閉まり、馬車が消えて兵だけになる。
 * - 開ける：砦へ寄る → 蓋が上がる → 1 人ずつ兵が出る（言っていた数と見比べる）→ 打ち消し → 勝者。タップで早送り。
 * - 相談：聞く・伝える（本当でも嘘でも）・頼む。兵の移し替えは 1 回だけ。
 * 画面の部品は 1 つの FortScreen が持ち続ける（描き直しのたびに作り直すと、馬車や蓋の動きが途切れるため）。
 */
import LINES from '../../data/fort_lines.json';
import { Sound, type SeName } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { lineIf } from '../../i18n/data';
import { FORT, FORT_BOUTS, FORT_CONF, FORT_MEN, FORT_N, FORT_POINTS, FORT_RULES, fortCaught, fortLoseKey, type FortMove, type FortPleaKind, type FortResult, type FortRule, type FortState, type FortView } from '../../matches/fort';
import { tn } from '../../npc/speech';
import { bust, emblem, face, setBust } from '../art';
import { clear, clockPaused, h, type Child } from '../dom';
import type { HallHooks } from '../hall';
import type { MatchUi } from '../matchui';
import { DuoRoom, duoHero, duoSay, type DuoLine, type DuoOpt, type DuoView } from './duoroom';
import { pkHash } from './pklines';
import { FortBoard, FortClose, FORT_MAP, FH, FW, preloadOpen, type Lamp, type Lane, type Seat } from './fortscene';
import './fort.css';

/** 会場は歩かない。登録は、NPC の馬車と相談を 1 つずつ見せる進み方（live）を使うため */
export const fortHall: ((slot: MatchSlot, ui: MatchUi) => HallHooks) | undefined = () => ({ title: () => t('eng.fort.name'), noReady: true, notes: () => [], move: () => {}, ready: () => {}, approach: () => null, talk: () => [] });

const ART = `${import.meta.env.BASE_URL}assets/ui/fort/`;
const NPC = FORT_CONF.npc;
const ic = (name: string, cls = '') => h('img', { class: `fort-ic ${cls}`, src: `${ART}ic_${name}.webp`, alt: '', draggable: false });
const ruleIc = (r: FortRule) => ic(r === 'most' ? 'high' : 'mid');
const ruleText = (r: FortRule) => t(`fort.rule.${r}`);
const fortName = (k: number) => t('fort.fort', { n: k + 1 });

type SayKey = 'ans' | 'hide' | 'ask' | 'tell' | 'stay' | 'leave' | 'yes' | 'no' | 'lie' | 'win' | 'lose' | 'cancel' | 'win2' | 'lose2' | 'cancel2' | 'heard' | 'fooled' | 'over' | 'none' | 'last';
/** その人の一言（人ごとの口調。無い人は口調の型） */
export function fortSay(key: SayKey, npc: CharId, vars: { k?: number; n?: number } = {}): string {
  const src = (LINES as unknown as Record<string, Record<string, string>>)[npc]?.[key], own = src && lineIf(src);
  return own ? own.replace('{k}', String(vars.k ?? '')).replace('{n}', String(vars.n ?? '')) : tn(`fort.say.${key}`, npc, vars as Record<string, number>);
}

type Verb = 'ask' | 'tell' | 'plea' | 'move';
type FortRecord = FortView['past'][number];
interface Pick { verb: Verb; to?: CharId; fort?: number; from?: number; n?: number; kind?: FortPleaKind; sure?: boolean }

class FortScreen {
  readonly root: HTMLElement;
  private readonly board = new FortBoard();
  private readonly close = new FortClose();
  private readonly fb = h('div', { class: 'fort-board' });
  private readonly glow = h('div', { class: 'fort-glow' });
  private readonly labels = h('div', { class: 'fort-labels' });
  private readonly cb = h('div', { class: 'fort-close', style: 'display:none' });
  private readonly plates = h('div', { class: 'fort-plates' });
  private readonly bar = h('div', { class: 'fort-bar' });
  private readonly busts = h('div', { class: 'fort-busts' });
  private readonly riv = h('div', { class: 'fort-riv' });
  private readonly panel = h('div', { class: 'fort-panel' });
  private readonly note = h('div', { class: 'fort-note' });
  private readonly bubble = h('div', { class: 'fort-bubble' });
  private readonly rank = h('div', { class: 'fort-rank' });
  private readonly foot = h('div', { class: 'fort-foot' });
  private readonly banner = h('div', { class: 'fort-banner' });
  private readonly probe = h('div', { class: 'fort-probe' });
  private readonly final = h('div', { class: 'fort-final', style: 'display:none' });
  private readonly record = h('div', { class: 'fort-final fort-record', style: 'display:none' });
  private readonly recordBtn = h('button', { type: 'button', class: 'fort-recbtn', onclick: () => { this.se('select'); this.showRecord(this.pastBout(), 'look'); } });
  private v!: FortView;
  /** いま画面に出している戦い（0＝第1戦） */
  private bout = 0;
  /** 仮に置いた数（確定前。null はまだ置いていない） */
  private tent: (number | null)[] = Array<number | null>(FORT_N).fill(null);
  private sel = 0;
  private sure = false;
  private pick: Pick | null = null;
  private seenSent = 0;
  private seenMoves = 0;
  /** 見せ終わった砦の数 */
  private shown = -1;
  private playing = false;
  /** 開いた砦の結果を出したまま、次へ進むのを待っている */
  private reading = false;
  private boost = false;
  private taps = 0;
  /** 吹き出し・知らせを読み終えるまで、NPC の次の手を待たせる時刻 */
  private quiet = 0;
  private drag = false;
  /** 指が触れた時刻（離したら負の値） */
  private press = 0;
  private readonly due = new Set<string>();
  private stage = '';
  private seenIds = new Set<string>();
  private heardAt = 0;
  private noteTimer = 0;
  private bubTimer = 0;
  private finalDone = false;
  private answerN = 0;
  private answerFor = -1;
  /** 同じ場面の一言が続いた時に、別の言い方へ替える */
  private readonly saidTimes: Record<string, number> = {};

  constructor(private readonly ui: MatchUi) {
    this.fb.append(this.board.el, this.glow, this.labels);
    this.cb.append(this.close.el, h('div', { class: 'fort-vig' }));
    this.root = h('div', { class: 'fort' }, h('div', { class: 'fort-back' }), this.fb, this.cb, this.busts, this.bar, this.plates, this.rank, this.riv, this.bubble, this.note, this.panel, this.foot, this.banner, this.recordBtn, this.record, this.final, this.probe);
    // 指が触れている間は NPC の手を待たせる（押している途中でボタンが作り直されて、押したのに反応しない、を防ぐ）
    this.root.addEventListener('pointerdown', () => { this.press = performance.now(); });
    for (const ev of ['pointerup', 'pointercancel'] as const) this.root.addEventListener(ev, () => { this.press = -Math.abs(performance.now()); });
    this.root.addEventListener('pointerdown', (e) => { if (this.playing && !(e.target as HTMLElement).closest('button')) { this.boost = true; this.taps++; } });
    const fit = () => {
      // 下の余白（iPhone の横棒）の分だけ操作盤が上がるので、盤もその分だけ小さくする
      const W = this.root.clientWidth, H = this.root.clientHeight - (parseFloat(getComputedStyle(this.probe).height) || 0);
      if (!W || !H) return;
      // 盤は全部見える大きさ。縦に余る画面では上に寄せ、下の操作盤と重ならないようにする
      const w = Math.min(W, H * (1688 / 780)), hh = w / (1688 / 780), top = Math.max(0, (H - hh) * 0.3);
      const put = (el: HTMLElement, ew: number, eh: number, y: number) => { el.style.width = `${ew}px`; el.style.height = `${eh}px`; el.style.left = `${(W - ew) / 2}px`; el.style.top = `${y}px`; };
      put(this.fb, w, hh, top);
      // 寄りの絵の上には札が無いので、画面の端まで広げる（端に四角い切れ目と黒い余白を残さない）
      const FH = this.root.clientHeight, cw = Math.max(W, FH * (1688 / 780));
      put(this.cb, cw, cw / (1688 / 780), 0);
      this.root.style.setProperty('--fk', String(w / 1558));
    };
    new ResizeObserver(fit).observe(this.root);
    requestAnimationFrame(fit);
  }

  // ---- 共通 ----
  private get me(): CharId { return this.v.me ?? this.v.players[0]; }
  private get others(): CharId[] { return this.v.players.filter((p) => p !== this.me); }
  /** 座席の色：自分＝金、残りの 2 人＝左の緑・右の紫 */
  private seat(p: CharId): Seat { return p === this.me ? 'you' : p === this.others[0] ? 'leo' : 'ros'; }
  /** 寄りの画面の並び：左・真ん中（自分）・右 */
  private get line(): CharId[] { return [this.others[0], this.me, this.others[1]]; }
  private name(p: CharId): string { return p === 'hero' ? t('fort.you') : this.ui.name(p); }
  private alive(): boolean { return this.root.isConnected; }
  private se(name: SeName, volume = 1): void { if (this.alive()) Sound.se(name, { volume }); }
  private send(m: FortMove): void { this.ui.submit(m); }
  /** 時間をかけて動かす（タップで早送り。画面を離れている間・小窓が開いている間は止まる） */
  private tween(ms: number, on: (t: number) => void = () => {}): Promise<void> {
    return new Promise((done) => {
      let last = performance.now(), at = 0, gone = 0;
      const step = (now: number) => {
        const dt = Math.min(80, now - last); last = now;
        if (!this.alive()) { if (++gone > 240) return; requestAnimationFrame(step); return; }
        gone = 0;
        if (!clockPaused()) at += dt * (this.boost ? 6 : 1);
        on(Math.min(1, at / ms));
        if (at >= ms) done(); else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    });
  }
  private toast(text: Child, ms = 2600): void {
    clear(this.note); this.note.append(h('span', null, text)); this.note.classList.add('on');
    clearTimeout(this.noteTimer); this.noteTimer = window.setTimeout(() => this.note.classList.remove('on'), ms);
  }
  /** 読む間（文の長さで決める）。相談では、この間は次の人が話し始めない */
  private hush(chars: number): void { this.quiet = Math.max(this.quiet, performance.now() + 900 + chars * 100); }
  private speak(p: CharId, text: string, ms = 3400): void {
    ms = Math.max(ms, 1800 + text.length * 130); this.hush(text.length);
    clear(this.bubble);
    this.bubble.className = `fort-bubble on s-${this.seat(p)}`;
    this.bubble.append(face(p), h('div', null, h('small', null, this.name(p)), h('b', null, text)));
    clearTimeout(this.bubTimer); this.bubTimer = window.setTimeout(() => this.bubble.classList.remove('on'), ms);
  }
  /** 砦を開く見せ場の台詞：押すまで残す（確認の台本が __fcReadAuto を付けた時だけ、自動で進む） */
  private async tell(p: CharId, text: string, least = 500): Promise<void> {
    this.speak(p, text, 600_000); this.boost = false;
    await this.tween(least); this.boost = false;
    if ((window as unknown as { __fcReadAuto?: boolean }).__fcReadAuto) await this.tween(1500);
    else { const nx = h('i', { class: 'fort-nx' }, '▼'), n = this.taps; this.bubble.append(nx); while (this.taps === n) await this.tween(40); nx.remove(); }
    this.boost = false; this.bubble.classList.remove('on');
  }
  private again(p: CharId, key: 'win' | 'lose' | 'cancel'): string { const n = this.saidTimes[`${p}${key}`] ?? 0; this.saidTimes[`${p}${key}`] = n + 1; return fortSay(n % 2 ? `${key}2` : key, p); }
  private shake(px: number, ms: number): void { this.root.animate?.([0, 1, 2, 3, 4, 5, 6].map((i) => ({ transform: `translate(${i % 2 ? px : -px}px, ${i % 3 ? -px * 0.5 : px * 0.6}px)` })).concat({ transform: 'none' }), { duration: ms }); }

  // ---- 2 戦 ----
  private boutName(b: number): string { return t('fort.bout', { n: b + 1 }); }
  /** 前の戦いまでの点 */
  private base(p: CharId): number { return this.v.past.reduce((a, b) => a + this.sumOf(b.results, p), 0); }
  private sumOf(rs: FortResult[], p: CharId): number { return rs.reduce((a, r) => a + (r.winner === p ? r.points : 0), 0); }
  private pastBout(): FortRecord { return this.v.past.at(-1) ?? this.v; }
  /** 次の戦いへ：盤を配置の前に戻す */
  private newBout(): void {
    this.bout = this.v.bout; this.leaveClose(); this.hideRecord();
    this.tent = Array<number | null>(FORT_N).fill(null); this.sel = 0; this.seenSent = 0; this.seenMoves = 0; this.shown = 0; this.pick = null; this.sure = false;
    this.board.look.fill('park'); this.board.parked.fill(0); this.board.setLamps(this.lamps()); this.board.draw();
    void preloadOpen(0);
    // 場面の切り替わりの札（第2戦　兵の配置）が消えてから、大きな帯を出す
    window.setTimeout(() => { if (this.alive() && this.bout === this.v.bout && this.v.phase === 'place' && !this.duo) this.start(); }, 1900);
  }

  // ---- 幕間の会議室（第1戦と第2戦の間。画面は duoroom.ts） ----
  private duo: DuoRoom | null = null;
  private dealPick: { give?: number; want?: number } | null = null;
  /** 待たずに進む（自分のいない回だけ） */
  private rushMeet = -1;
  private roomMeet = 0;
  private room(first: boolean): void {
    this.duo ??= new DuoRoom({
      name: (p) => this.name(p), title: t('fort.room.title'), bg: 'confession_room', rules: [1, 2, 3].map((i) => t(`fort.room.rule${i}`)),
      left: () => (this.ui.finished ? 0 : this.ui.slot.stageLeft), hold: (ms) => { this.ui.slot.stageLeft = ms ?? FORT.stage(this.ui.slot.state as FortState).time ?? 0; },
      seen: (no, [a, b]) => {
        const d = (this.ui.slot.state as FortState).deals?.find((x) => x.reply === 'yes' && [x.from, x.to].includes(a) && [x.from, x.to].includes(b)), dice = pkHash(`${no}|${a}|${b}|seen`) % 100;
        return t(`duo.seen.${d ? (dice < 65 ? 'shake' : 'nod') : dice < 45 ? 'nod' : 'apart'}`, { a: this.name(a), b: this.name(b) });
      },
    });
    this.duo.mount(this.root);
    if (this.roomMeet !== (this.v.meet ?? 0)) { this.roomMeet = this.v.meet ?? 0; this.dealPick = null; }
    void this.duo.show(this.roomView(), first);
  }
  private roomView(): DuoView {
    const v = this.v, me = this.me, q = v.mate, ours = <T extends { from: CharId; to: CharId }>(x: T) => x.from === q || x.to === q;
    const say = (p: CharId, key: string, vars: Record<string, number> = {}) => (p === me ? duoHero(key, vars) : duoSay(p, key, vars));
    const lines: (DuoLine & { at: number })[] = [];
    for (const a of v.aims.filter(ours)) {
      lines.push({ at: a.id, id: `q${a.id}`, who: a.from, text: say(a.from, 'aq'), expr: 'think' });
      if (a.fort !== undefined) lines.push({ at: a.id, id: `a${a.id}`, who: a.to, text: a.fort === null ? say(a.to, 'h') : say(a.to, 'as', { k: a.fort + 1 }), expr: a.fort === null ? 'think' : 'normal' });
    }
    for (const d of v.deals.filter(ours)) {
      lines.push({ at: d.id, id: `d${d.id}`, who: d.from, text: say(d.from, 'd', { a: d.give + 1, b: d.want + 1 }), expr: 'normal' });
      if (d.reply !== 'pending') lines.push({ at: d.id, id: `r${d.id}`, who: d.to, text: say(d.to, d.reply === 'yes' ? 'dy' : 'dn'), expr: d.reply === 'yes' ? 'smile' : 'think' });
    }
    lines.sort((a, b) => a.at - b.at);
    const base = { no: v.meet ?? 0, meets: v.meets ?? [], me, mate: q, lines };
    const again = () => { void this.duo?.show(this.roomView()); }, name = q ? this.name(q) : '';
    if (!q) return { ...base, prompt: t('duo.noHear'), opts: this.rushMeet === v.meet ? [] : [{ k: 'skip', label: t('duo.skip'), cls: 'plain', run: () => { this.rushMeet = v.meet ?? 0; this.se('select'); again(); } }] };
    const row = (label: Child, on: number | undefined, pick: (k: number) => void, off: (k: number) => boolean = () => false) => h('div', { class: 'duo-row' }, label ? h('small', null, label) : null, FORT_RULES.map((_, k) => h('button', { type: 'button', 'data-k': `fort_${k}`, class: on === k ? 'on' : '', disabled: off(k), onclick: () => pick(k) }, String(k + 1), h('small', null, t('fort.room.pt', { n: FORT_POINTS[k] })))));
    const aim = v.aims.find((a) => a.to === me && a.fort === undefined), deal = v.deals.find((d) => d.to === me && d.reply === 'pending');
    if (aim) return { ...base, prompt: t('fort.room.asked', { name }), extra: row(null, undefined, (k) => this.send({ t: 'aimSay', id: aim.id, fort: k })), opts: [{ k: 'say_hide', label: t('duo.sayNo'), cls: 'plain', run: () => this.send({ t: 'aimSay', id: aim.id, fort: null }) }] };
    if (deal) return { ...base, prompt: t('fort.room.dealt', { name, a: deal.give + 1, b: deal.want + 1 }), opts: [{ k: 'deal_no', label: t('fort.room.no'), cls: 'plain', run: () => this.send({ t: 'dealAnswer', id: deal.id, yes: false }) }, { k: 'deal_yes', label: t('fort.room.yes'), cls: 'gold', run: () => this.send({ t: 'dealAnswer', id: deal.id, yes: true }) }] };
    if (v.ready[me]) return { ...base, wait: true, prompt: t('duo.doneWait', { name }), opts: [] };
    if (v.aims.some((a) => a.from === me && a.fort === undefined) || v.deals.some((d) => d.from === me && d.reply === 'pending')) return { ...base, wait: true, prompt: t('duo.wait', { name }), opts: [] };
    const P = this.dealPick;
    if (P) {
      const m: FortMove = { t: 'deal', give: P.give ?? 0, want: P.want ?? 0 }, ok = P.give !== undefined && P.want !== undefined && this.valid(m);
      const set = (o: { give?: number; want?: number }) => { this.dealPick = { ...P, ...o }; this.se('select'); again(); };
      return { ...base, prompt: null, extra: [row(t('fort.room.give'), P.give, (k) => set({ give: k }), (k) => k === P.want), row(t('fort.room.want', { name }), P.want, (k) => set({ want: k }), (k) => k === P.give)],
        opts: [{ k: 'back', label: t('duo.back'), cls: 'plain', run: () => { this.dealPick = null; this.se('back'); again(); } }, { k: 'offer', label: t('fort.room.offer'), cls: 'gold', disabled: !ok, run: () => { this.dealPick = null; this.send(m); } }] };
    }
    const opts: DuoOpt[] = [];
    if (this.valid({ t: 'aim' })) opts.push({ k: 'aim', label: t('fort.room.aim'), sub: t('fort.room.aimNote'), run: () => this.send({ t: 'aim' }) });
    if (this.valid({ t: 'deal', give: 0, want: 1 })) opts.push({ k: 'deal', label: t('fort.room.deal'), sub: t('fort.room.dealNote'), run: () => { this.dealPick = {}; this.se('select'); again(); } });
    opts.push({ k: 'done', label: t('duo.done'), cls: opts.length ? 'plain' : 'gold', run: () => this.send({ t: 'ready' }) });
    return { ...base, prompt: t('duo.pick'), opts };
  }
  /** 砦の札の上に出す、会議室で聞いた事・約束した事（第2戦の間、まだ開いていない砦だけ） */
  private vowTags(k: number): HTMLElement | null {
    const v = this.v, me = this.me;
    if (!v.bout || k < Math.max(0, this.shown) || (v.phase !== 'place' && v.phase !== 'talk')) return null;
    const tags = [
      ...v.vows.filter((x) => x.fort === k && x.by === me).slice(0, 1).map(() => h('em', { class: 'mine' }, t('fort.vow.mine'))),
      ...v.vows.filter((x) => x.fort === k && x.to === me).map((x) => h('em', { class: `s-${this.seat(x.by)}` }, face(x.by), t('fort.vow.theirs'))),
      ...v.aims.filter((a) => a.from === me && a.fort === k).map((a) => h('em', { class: `s-${this.seat(a.to)}` }, face(a.to), t('fort.vow.aim'))),
    ];
    return tags.length ? h('span', { class: 'fort-vtags' }, tags) : null;
  }
  /** 1 戦の記録：だれがどの砦に何人置いたか・嘘・移し替え。戦いの間（end）と、第2戦の配置と相談の時（look）に出す */
  private showRecord(b: FortRecord, mode: 'end' | 'look'): void {
    const v = this.v, sums = Object.fromEntries(v.players.map((p) => [p, this.sumOf(b.results, p)])), prio = (p: CharId) => v.priority.indexOf(p);
    const ids = [...v.players].sort((x, y) => sums[y] - sums[x] || prio(x) - prio(y)), n = mode === 'end' ? v.bout : v.bout - 1;
    // 砦ごとに最後に言った数だけを数える（途中で本当の数へ言い直した分は、嘘に数えない）
    const lies = (p: CharId) => b.results.filter((r) => fortCaught(b.claims, p, r.fort, [this.me]).length).length;
    clear(this.record);
    this.record.append(h('div', { class: 'fort-fbox' }, h('h2', null, emblem('fort'), t(mode === 'end' ? 'fort.rec.end' : 'fort.rec.title', { b: this.boutName(n) })),
      h('div', { class: 'fort-rec' },
        h('div', { class: 'fort-rech' }, h('span'), FORT_RULES.map((r, k) => h('i', { class: r }, ruleIc(r), String(k + 1))), h('b', null, t('fort.rec.sum')), h('em', null, t('fort.rec.note'))),
        ids.map((p) => h('div', { class: `s-${this.seat(p)}` }, h('span', null, face(p), h('u', null, this.name(p))), b.results.map((r) => h('i', { class: r.winner === p ? 'win' : r.cancel.includes(p) ? 'cut' : '' }, String(r.n[p]))), h('b', null, t('fort.pts', { n: sums[p] })),
          h('em', null, b.moves.some((m) => m.by === p) ? h('small', null, t('fort.rec.moved')) : null, p !== this.me && lies(p) ? h('small', { class: 'lie' }, t('fort.rec.lied', { n: lies(p) })) : null)))),
      h('p', null, t(mode === 'end' ? 'fort.rec.next' : 'fort.rec.legend')),
      h('div', { class: 'fort-recgo' }, mode === 'end'
        ? this.go(t('fort.toBout', { b: this.boutName(v.bout + 1) }), null, () => { this.se('confirm'); this.hideRecord(); if (this.v.phase === 'open' && this.v.bout === n) this.send({ t: 'ready' }); else this.update(this.v); }, 'gold')
        : this.go(t('fort.rec.close'), null, () => { this.se('back'); this.hideRecord(); }, 'navy'))));
    this.record.style.display = '';
  }
  private hideRecord(): void { this.record.style.display = 'none'; clear(this.record); }

  // ---- 状態が変わるたびに呼ばれる ----
  update(v: FortView): void {
    const first = !this.v;
    this.v = v;
    if (first) this.resume();
    else if (v.bout !== this.bout) this.newBout();
    if (v.phase === 'room') this.room(first);
    else if (this.duo) {
      const d = this.duo, last = (v.meets ?? []).at(-1) ?? []; this.duo = null;
      void d.close(last.filter((p) => !p.includes(this.me))).then(() => { if (this.alive() && this.v.phase === 'place') this.start(); });
    }
    if (this.stage !== v.stage) { this.stage = v.stage; this.pick = null; this.sure = false; this.heardAt = performance.now(); }
    this.newCars();
    this.newTalk();
    if ((v.phase === 'open' || v.phase === 'done') && this.shown < v.opened && !this.playing) void this.reveal();
    if (v.phase === 'done' && this.shown === v.opened && !this.playing) this.showFinal();
    this.paint();
    this.pace();
  }
  /** 途中のセーブから開いた時：もう着いている馬車・開いた砦をそのまま置く */
  private resume(): void {
    const v = this.v;
    this.bout = v.bout;
    this.shown = v.phase === 'open' ? v.opened - 1 : v.opened;
    this.seenSent = v.sent.length; this.seenMoves = v.moves.length;
    for (const s of v.sent) this.board.parked[s.fort] |= 1 << ['leo', 'you', 'ros'].indexOf(this.seat(s.by));
    if (v.opened > 1 || v.phase === 'talk' || v.phase === 'done') this.closedLook();
    for (const c of v.claims) this.seenIds.add(`c${c.id}`);
    for (const a of v.asks) if (a.reply !== 'pending') this.seenIds.add(`a${a.id}`);
    for (const q of v.pleas) if (q.reply !== 'pending') this.seenIds.add(`p${q.id}`);
    void this.board.ready.then(() => this.board.draw());
    if (v.phase === 'place') { void preloadOpen(0); if (!v.sent.length) this.start(); }
  }
  /** 始まり：何をするかを 1 度だけ大きく見せる */
  private start(): void {
    this.se('gong'); this.big(`${this.boutName(this.v.bout)}　${t('fort.start')}`, t(this.v.bout ? 'fort.start.again' : 'fort.start.sub', { n: FORT_MEN }));
    window.setTimeout(() => { if (this.v.phase === 'place') this.big(null); }, 2600);
  }
  private closedLook(): void { for (let k = 0; k < FORT_N; k++) this.board.look[k] = k < Math.max(0, this.shown) ? 'opened' : 'closed'; this.board.draw(); }

  private newCars(): void {
    const v = this.v;
    v.sent.slice(this.seenSent).forEach((s, i) => {
      this.toast(s.by === this.me ? t('fort.sentYou', { fort: fortName(s.fort), n: v.men[s.fort] ?? 0 }) : t('fort.sentBy', { name: this.name(s.by), fort: fortName(s.fort) }), 2200);
      this.se('tbxDeclare', s.by === this.me ? 1 : 0.5);
      void this.board.drive(this.seat(s.by), 'camp', s.fort, i * 420).then(() => { this.se('lsCrate', s.by === this.me ? 0.8 : 0.4); this.paint(); });
    });
    this.seenSent = v.sent.length;
    v.moves.slice(this.seenMoves).forEach((m, i) => {
      this.toast([ic('move'), t('fort.movedBy', { name: this.name(m.by), a: fortName(m.from), b: fortName(m.to) })], 4200); this.hush(18);
      this.se('tbxDeclare');
      void this.board.drive(this.seat(m.by), m.from, m.to, i * 500).then(() => { this.se('lsCrate', 0.8); this.paint(); });
    });
    this.seenMoves = v.moves.length;
  }
  /** 新しい返事・話しかけを、その人の台詞で出す */
  private newTalk(): void {
    const v = this.v, me = this.me;
    if (v.phase !== 'talk') return;
    const once = (id: string) => { if (this.seenIds.has(id)) return false; this.seenIds.add(id); return true; };
    for (const a of v.asks) {
      if (a.from === me && a.reply !== 'pending' && once(`a${a.id}`)) {
        const c = v.claims.filter((x) => x.by === a.to && x.fort === a.fort).at(-1);
        if (a.reply === 'said' && c) { this.seenIds.add(`c${c.id}`); this.speak(a.to, fortSay('ans', a.to, { k: a.fort + 1, n: c.n })); this.se('tbxClaims'); } else { this.speak(a.to, fortSay('hide', a.to)); this.se('tbxAsk'); }
      }
      if (a.to === me && a.reply === 'pending' && once(`q${a.id}`)) { this.speak(a.from, fortSay('ask', a.from, { k: a.fort + 1 }), 9000); this.se('tbxAsk'); }
      if (a.to === me && a.reply !== 'pending') this.seenIds.add(`a${a.id}`);
    }
    for (const c of v.claims) if (c.by === me && once(`c${c.id}`)) this.speak(c.to, fortSay('heard', c.to), 2600);
    for (const c of v.claims) if (c.to === me && once(`c${c.id}`)) { this.speak(c.by, fortSay('tell', c.by, { k: c.fort + 1, n: c.n })); this.se('tbxClaims'); }
    for (const q of v.pleas) {
      if (q.from === me && q.reply !== 'pending' && once(`p${q.id}`)) { this.speak(q.to, fortSay(q.reply === 'yes' ? 'yes' : 'no', q.to)); this.se(q.reply === 'yes' ? 'tbxClaims' : 'tbxAsk'); }
      if (q.to === me && q.reply === 'pending' && once(`r${q.id}`)) { this.speak(q.from, fortSay(q.kind, q.from, { k: q.fort + 1 }), 9000); this.se('tbxAsk'); }
    }
  }

  // ---- NPC の手を 1 つずつ見せる ----
  private pace(): void {
    const s = this.ui.slot.state as FortState, v = this.v;
    if (!v.live || this.ui.finished) return;
    const wait = FORT.pending(s).filter((p) => FORT.held!(s, p)), heroDone = !FORT.pending(s).includes('hero');
    const hash = (key: string) => { let x = 0; for (const c of key) x = (x * 31 + c.charCodeAt(0)) >>> 0; return (x % 1000) / 1000; };
    // 配置：2 人がそれぞれの速さで馬車を出す
    if (v.phase === 'place') {
      for (const p of wait) {
        const key = `${s.stage}|${p}|${s.sent.filter((x) => x.by === p).length}`;
        if (this.due.has(key)) continue;
        this.due.add(key);
        const [a, b] = NPC.placeMs;
        this.later((a + hash(key) * b) * (heroDone ? 0.4 : 1), p, s.stage, () => true);
      }
      return;
    }
    if (!wait.length) return;
    // 会議室：聞かれた事への返事 → 自分の話
    if (v.phase === 'room') {
      const owes = (p: CharId) => !!s.aims?.some((a) => a.to === p && a.fort === undefined) || !!s.deals?.some((d) => d.to === p && d.reply === 'pending');
      const who = wait.find(owes) ?? wait[0], mark = () => { const n = this.ui.slot.state as FortState; return `${n.stage}|${n.nextId}|${Object.keys(n.ready).length}|${(n.aims ?? []).filter((a) => a.fort !== undefined).length}|${(n.deals ?? []).map((d) => d.reply[0]).join('')}`; }, at = mark();
      if (this.due.has(`${at}|${who}`)) return;
      this.due.add(`${at}|${who}`);
      const [a, b] = NPC.room.roomMs;
      this.later(this.rushMeet === v.meet ? 60 : owes(who) ? 1100 : (a + hash(at) * b) * (v.mate ? 1 : 0.6), who, s.stage, () => mark() === at);
      return;
    }
    const all = [...s.asks, ...s.pleas], owes = (p: CharId, from?: CharId) => all.some((a) => a.to === p && a.reply === 'pending' && (!from || a.from === from));
    const who = wait.find((p) => owes(p, 'hero')) ?? wait.find((p) => owes(p)) ?? wait.find((p) => !s.ready[p] && !all.some((a) => a.from === p && a.reply === 'pending'));
    if (!who) return;
    const stamp = () => { const n = this.ui.slot.state as FortState; return `${n.stage}|${n.nextId}|${n.moves.length}|${Object.keys(n.ready).length}|${[...n.asks, ...n.pleas].map((a) => a.reply[0]).join('')}`; };
    const key = `${stamp()}|${who}`;
    if (this.due.has(key)) return;
    this.due.add(key);
    // 相談の始めは、主人公が画面を読む間を取る
    const [a, b] = NPC.talkMs, read = Math.max(0, 2500 - (performance.now() - this.heardAt)), at = stamp();
    this.later(owes(who) ? NPC.answerMs : (a + hash(key) * b) * (heroDone ? 0.4 : 1) + read, who, s.stage, () => stamp() === at);
  }
  /** 間を置いて、NPC の手を 1 つ出す（つまみを動かしている間・小窓が開いている間は待つ） */
  private later(ms: number, who: CharId, stage: string, still: () => boolean): void {
    const go = () => {
      const now = this.ui.slot.state as FortState;
      if (this.ui.finished || now.stage !== stage || !FORT.pending(now).includes(who) || !still()) return;
      const held = this.playing || (now.phase === 'talk' && performance.now() < this.quiet) || (!!this.duo && this.duo.hush() > 0 && this.rushMeet !== now.meet) || (now.phase === 'place' && !!this.duo) || (this.press > 0 ? performance.now() - this.press < 4000 : this.press < 0 && performance.now() + this.press < 220);
      if (clockPaused() || document.hidden || this.drag || held || !this.alive()) { setTimeout(go, 350); return; }
      const m = FORT.ai(FORT.view(now, who), buildCtx(this.ui.state, who, 'fort', rngOf(this.ui.state)));
      this.ui.npc?.(who, FORT.validate(now, who, m) ? m : FORT.defaultMove(now, who));
    };
    setTimeout(go, ms);
  }

  // ---- 盤の上の札と、右上の 2 人 ----
  private paint(): void {
    const v = this.v;
    this.root.className = `fort p-${v.phase}${this.playing ? ' playing' : ''}`;
    // 確定した後は、次の砦へ移る（札・光・操作盤を同じ砦にそろえるため、描く前に決める）
    if (v.phase === 'place') { const left = this.left(); if (left.length && !left.includes(this.sel)) this.sel = left.find((k) => k > this.sel) ?? left[0]; }
    this.paintGlow(); this.paintLabels(); this.paintRivals();
    // 第2戦：第1戦の配置を見返せる
    this.recordBtn.textContent = t('fort.rec.title', { b: this.boutName(v.bout - 1) });
    this.recordBtn.classList.toggle('on', v.bout > 0 && !this.playing && !this.reading && (v.phase === 'place' || v.phase === 'talk'));
    // 開いた砦の結果を見ている間（「相談へ」を押す前）は、時間で相談が始まっていても操作盤を出さない（人数の札と文が重なった。12-25 通し）
    if (this.playing || this.reading || v.phase === 'open' || v.phase === 'room' || v.phase === 'done') { clear(this.panel); this.panel.classList.remove('on'); return; }
    this.panel.classList.add('on');
    clear(this.panel); this.panel.append(...[v.phase === 'place' ? this.placePanel() : this.talkPanel()].flat().filter((x): x is HTMLElement => !!x));
  }
  /** いま押せる砦か（配置：まだ確定していない砦、相談：選んでいる行動に合う砦） */
  private canTap(k: number): boolean {
    const v = this.v, p = this.pick;
    if (this.playing) return false;
    if (v.phase === 'place') return v.men[k] === null;
    if (v.phase !== 'talk' || k < v.opened || !p) return false;
    if (p.verb === 'move') return p.from === undefined ? (v.men[k] ?? 0) > 0 : k !== p.from;
    if (p.verb === 'ask') return !!p.to && this.valid({ t: 'ask', to: p.to, fort: k });
    if (p.verb === 'tell') return !!p.to && this.valid({ t: 'tell', to: p.to, fort: k, n: 0 });
    return !!p.to && !!p.kind;
  }
  private valid(m: FortMove): boolean { return FORT.validate(this.ui.slot.state as FortState, this.me, m); }
  private tap(k: number): void {
    if (!this.canTap(k)) return;
    this.se('select');
    const v = this.v, p = this.pick;
    if (v.phase === 'place') { this.sel = k; this.sure = false; } else if (p) {
      if (p.verb === 'move') { if (p.from === undefined) { p.from = k; } else { p.fort = k; p.n = Math.max(1, Math.min(p.n ?? Math.ceil((v.men[p.from] ?? 1) / 2), v.men[p.from] ?? 1)); } p.sure = false; } else { p.fort = k; if (p.verb === 'tell') p.n = v.men[k] ?? 0; }
    }
    this.paint();
  }
  /** 操作盤の灯り：開いた砦は勝った人の色、now の砦は白く光る */
  private lamps(now = -1): Lamp[] {
    return FORT_RULES.map((_, k) => { const w = k < this.shown ? this.v.results[k] : undefined; return k === now ? 'now' : !w ? 'off' : w.winner ? this.seat(w.winner) : 'none'; });
  }
  /** いま考えている砦：その砦の形に沿って縁を光らせ、まわりを少し暗くする（兵を移す時は、元と先の 2 つが光る） */
  private paintGlow(): void {
    const v = this.v, p = this.pick;
    const ks = this.playing ? [] : v.phase === 'place' ? (v.men[this.sel] === null ? [this.sel] : []) : v.phase === 'talk' && p ? [p.from, p.fort].filter((k): k is number => k !== undefined) : [];
    const key = `${v.phase}|${ks.join()}`;
    if (this.glow.dataset.on === key) return;
    this.glow.dataset.on = key; clear(this.glow);
    if (!ks.length) return;
    const at = FORT_MAP.forts[ks[0]];
    // 動きは CSS に書かない（競技の画面は手が出るたびに付け直され、CSS の動きは最初からやり直しになって光がちらつく）
    if (ks.length === 1) {
      const dim = h('div', { class: 'dim', style: `--x:${(at.cx * 100).toFixed(1)}%;--y:${((at.cy - 0.04) * 100).toFixed(1)}%` });
      this.glow.append(dim); dim.animate?.([{ opacity: 0 }, { opacity: 1 }], 220);
    }
    for (const k of ks) {
      const [x, y, w, hh] = FORT_MAP.glow[k], pc = (a: number, b: number) => `${((a / b) * 100).toFixed(3)}%`;
      const rim = h('i', { 'data-glow': k, style: `left:${pc(x, FW)};top:${pc(y, FH)};width:${pc(w, FW)};height:${pc(hh, FH)};background-position:${k * 20}% ${v.phase === 'place' ? 0 : 100}%` });
      this.glow.append(rim); rim.animate?.([{ opacity: 1 }, { opacity: 0.62 }], { duration: 1100, direction: 'alternate', iterations: Infinity, easing: 'ease-in-out' });
    }
  }
  private paintLabels(): void {
    const v = this.v, p = this.pick, open = Math.max(0, this.shown);
    clear(this.labels);
    this.board.setLamps(this.lamps());
    // 公開された移し替え：どの砦から減り、どの砦で増えたか（人数は分からない）
    const moved = (k: number): [CharId, string][] => (k < open ? [] : v.moves.filter((m) => m.by !== v.me && (m.from === k || m.to === k)).map((m) => [m.by, m.to === k ? '▲' : '▼']));
    FORT_RULES.forEach((rule, k) => {
      const at = FORT_MAP.forts[k], res = k < open ? v.results[k] : undefined, mine = v.men[k], tent = v.phase === 'place' && mine === null ? this.tent[k] : null;
      const on = v.phase === 'place' ? this.sel === k && mine === null : !!p && (p.fort === k || p.from === k), can = this.canTap(k);
      const next = v.phase === 'talk' && k === v.opened;
      const pts = next ? v.pot : FORT_POINTS[k];
      const said = v.claims.filter((c) => c.to === v.me && c.fort === k && k >= open), last = this.others.flatMap((q) => said.filter((c) => c.by === q).slice(-1));
      // 送った人は顔で出す（人数は見せない）。自分は、仮＝点線の「仮 n人」・確定＝顔とチェックの付いた金の札
      const went = v.phase === 'place' ? this.others.filter((q) => v.arrived[q][k]) : [];
      this.labels.append(h('button', {
        type: 'button', class: `fort-lab ${rule}${on ? ' on' : ''}${can ? ' can' : ''}${res ? ' done' : ''}${v.phase === 'place' && mine !== null ? ' sent' : ''}${next ? ' next' : ''}`, 'data-fort': k, disabled: !can,
        style: `left:${at.gate ? (at.x * 100).toFixed(2) : 0}%;top:${(at.gate * 100 + 0.8).toFixed(2)}%`, onclick: () => this.tap(k),
      },
      this.vowTags(k),
      h('span', { class: 'fort-plate' }, h('i', null, k + 1),
        res ? h('span', { class: 'fort-res' }, res.winner ? [face(res.winner), h('b', null, `+${res.points}`)] : h('b', { class: 'none' }, t('fort.noWinnerShort')))
          : h('span', { class: 'fort-res' }, ruleIc(rule), h('b', null, t('fort.pts', { n: pts })))),
      h('span', { class: 'fort-tags' },
        res ? this.line.map((q) => h('em', { class: `s-${this.seat(q)}${res.winner === q ? ' win' : ''}` }, face(q), String(res.n[q])))
          : [mine !== null ? h('em', { class: `s-you${v.phase === 'place' ? ' ok' : ''}` }, face(this.me), t('fort.men', { n: mine })) : tent !== null ? h('em', { class: 'tent' }, t('fort.tent', { n: tent })) : null,
            went.map((q) => h('em', { class: `car s-${this.seat(q)}` }, face(q))),
            moved(k).map(([q, d]) => h('em', { class: `mv s-${this.seat(q)}` }, face(q), d)),
            last.map((c) => h('em', { class: `said s-${this.seat(c.by)}` }, face(c.by), t('fort.saidN', { n: c.n })))])));
    });
  }
  private paintRivals(): void {
    const v = this.v;
    clear(this.riv);
    const score = (p: CharId) => this.base(p) + this.sumOf(v.results.slice(0, Math.max(0, this.shown)), p);
    for (const p of v.phase === 'place' ? [this.me, ...this.others] : this.line) {
      const n = v.arrived[p].filter(Boolean).length;
      const right = v.phase === 'place' ? h('b', null, n, h('small', null, `／${FORT_N}`)) : h('b', null, score(p), h('small', null, t('fort.ptUnit')));
      const sub = v.phase === 'talk' ? h('i', { class: v.canMove[p] ? '' : 'used' }, ic('move'), h('small', null, t(v.canMove[p] ? 'fort.canMove' : 'fort.moveDone'))) : null;
      // 相談の手がかり：開いた砦に出た人数を引いた、残りの兵（全部の人に見えている数だけで分かる）
      const rest = v.phase === 'talk' && p !== this.me ? h('small', { class: 'rest' }, t('fort.left', { n: FORT_MEN - v.results.reduce((a, r) => a + r.n[p], 0) })) : v.phase === 'place' && v.bout ? h('small', { class: 'rest' }, t('fort.pts', { n: this.base(p) })) : null;
      this.riv.append(h('span', { class: `s-${this.seat(p)}${v.phase === 'talk' && v.ready[p] ? ' ready' : ''}` }, face(p), rest, right, sub));
    }
  }

  // ---- 操作盤：配置 ----
  private rest(): number { return FORT_MEN - this.v.men.reduce<number>((a, x) => a + (x ?? 0), 0); }
  private left(): number[] { return this.v.men.flatMap((x, k) => (x === null ? [k] : [])); }
  /** 兵の列とつまみ。max が 0・決まっている時は動かせない */
  private slider(n: number, max: number, set: (n: number) => void, opt: { fixed?: boolean; seat?: Seat; full?: number } = {}): HTMLElement {
    const full = opt.full ?? FORT_MEN, seat = opt.seat ?? 'you';
    const men = h('div', { class: `fort-men${full <= 12 ? ' few' : ''}` }, Array.from({ length: full }, (_, i) => h('img', { src: `${ART}man_${seat}.webp`, alt: '', draggable: false, class: i < n ? '' : i < max ? 'off' : 'no' })));
    const fill = h('i'), knob = h('u'), num = h('b', null, n);
    const track = h('div', { class: 'fort-track' }, h('span', { class: 'fort-cap' }), fill, knob);
    let now = n;
    const show = () => {
      const r = full ? now / full : 0;
      fill.style.width = `${r * 100}%`; knob.style.left = `${r * 100}%`; (track.firstChild as HTMLElement).style.width = `${full ? (max / full) * 100 : 100}%`;
      num.textContent = String(now);
      men.childNodes.forEach((e, i) => { (e as HTMLElement).className = i < now ? '' : i < max ? 'off' : 'no'; });
      minus.disabled = !!opt.fixed || now <= 0; plus.disabled = !!opt.fixed || now >= max;
    };
    const go = (x: number, quiet = false) => { const y = Math.max(0, Math.min(max, x)); if (y !== now) { now = y; if (!quiet) this.se('tick', 0.8); show(); set(now); } };
    const step = (label: string, d: number) => h('button', { type: 'button', class: 'fort-step', onclick: () => { go(now + d); } }, label);
    const minus = step('−', -1), plus = step('＋', 1);
    if (!opt.fixed) {
      const at = (e: PointerEvent) => { const b = track.getBoundingClientRect(); go(Math.round(((e.clientX - b.left) / b.width) * full)); };
      const zone = h('div', { class: 'fort-zone' });
      zone.addEventListener('pointerdown', (e) => { this.drag = true; try { zone.setPointerCapture(e.pointerId); } catch { /* 確認用の合成イベント */ } at(e); e.preventDefault(); });
      zone.addEventListener('pointermove', (e) => { if (this.drag) at(e); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) zone.addEventListener(ev, () => { this.drag = false; });
      track.append(zone);
    }
    show();
    return h('div', { class: `fort-pick${opt.fixed ? ' fixed' : ''}` }, minus, h('div', { class: 'fort-mid' }, men, track), plus, h('div', { class: 'fort-num' }, num, h('small', null, t('fort.menUnit'))));
  }
  private go(label: Child, sub: Child, on: () => void, cls = '', disabled = false): HTMLElement {
    return h('button', { type: 'button', class: `fort-go ${cls}`, disabled, onclick: on }, h('span', null, h('b', null, label), sub ? h('small', null, sub) : null));
  }
  /** その砦を空けると約束した相手 */
  private vowTo(k: number): CharId | undefined { return this.v.vows.find((x) => x.by === this.me && x.fort === k && x.status === 'open')?.to; }
  private placePanel(): Child[] {
    const v = this.v, left = this.left(), rest = this.rest();
    if (!left.length) {
      const wait = this.others.filter((p) => v.arrived[p].includes(false));
      return [h('div', { class: 'fort-wait' }, h('b', null, t('fort.place.done')), h('span', null, t('fort.place.wait', { name: wait.map((p) => this.name(p)).join(t('fort.and')) })))];
    }
    const k = this.sel, last = left.length === 1, held = left.filter((j) => j !== k).reduce((a, j) => a + (this.tent[j] ?? 0), 0);
    const max = last ? rest : Math.max(0, rest - held), n = last ? rest : Math.min(this.tent[k] ?? 0, max);
    if (last) this.tent[k] = rest;
    if (this.sure) return [
      h('div', { class: 'fort-sure' }, h('div', null, ruleIc(FORT_RULES[k]), h('b', null, t('fort.sure.place', { fort: fortName(k), n }))), h('span', null, n > 0 && this.vowTo(k) ? h('strong', null, t('fort.vow.sure', { name: this.name(this.vowTo(k)!) })) : null, t('fort.sure.ask')), h('small', null, t(n === 0 ? 'fort.sure.zero' : 'fort.sure.fixed'))),
      this.go(t('fort.sure.back'), null, () => { this.sure = false; this.se('back'); this.paint(); }, 'navy'),
      this.go(t('fort.sure.ok'), t('fort.sure.car'), () => { this.sure = false; this.tent[k] = null; this.se('confirm'); this.send({ t: 'send', fort: k, n }); }, 'gold'),
    ];
    this.ui.timeoutMove = () => { const j = this.left()[0], r = this.rest(); return j === undefined ? undefined : { t: 'send', fort: j, n: this.left().length === 1 ? r : this.tent[j] ?? (FORT.defaultMove(this.ui.slot.state as FortState, this.me) as { n: number }).n } satisfies FortMove; };
    const hand = h('small', { class: 'fort-hand' });
    const showHand = () => { hand.textContent = t('fort.hand', { n: rest - held - (last ? rest : this.tent[k] ?? 0) }); };
    showHand();
    const pick = this.slider(n, max, (x) => { this.tent[k] = x; showHand(); this.paintLabels(); }, { fixed: last });
    pick.querySelector('.fort-num')!.append(hand);
    return [this.target(k, v.phase === 'place' ? t('fort.to') : ''), pick,
      this.go(t('fort.fix'), t('fort.fixSub'), () => { if (this.tent[k] === null) this.tent[k] = 0; this.sure = true; this.se('select'); this.paint(); }, 'gold')];
  }
  private target(k: number, small: string): HTMLElement {
    return h('div', { class: 'fort-target' }, h('small', null, small), h('b', null, fortName(k)), h('span', { class: FORT_RULES[k] }, ruleIc(FORT_RULES[k]), ruleText(FORT_RULES[k])));
  }

  // ---- 操作盤：相談と移し替え ----
  private talkPanel(): Child[] {
    const v = this.v, me = this.me;
    const back = () => this.go(t('fort.back'), null, () => { this.pick = null; this.se('back'); this.paint(); }, 'navy small');
    const ask = v.asks.find((a) => a.to === me && a.reply === 'pending');
    if (ask) {
      const real = v.men[ask.fort] ?? 0;
      if (this.answerFor !== ask.id) { this.answerFor = ask.id; this.answerN = real; }
      const okText = h('small');
      const show = () => { okText.textContent = t(this.answerN === real ? 'fort.talk.truth' : 'fort.talk.lie'); okText.className = this.answerN === real ? 'truth' : 'lie'; };
      show();
      const ok = h('button', { type: 'button', class: 'fort-go gold', onclick: () => { this.se('confirm'); this.send({ t: 'answer', id: ask.id, n: this.answerN }); } }, h('span', null, h('b', null, t('fort.talk.answer')), okText));
      return [this.asker(ask.from, t('fort.talk.asked', { fort: fortName(ask.fort) }), t('fort.talk.real', { n: real })), this.slider(this.answerN, FORT_MEN, (x) => { this.answerN = x; show(); }),
        this.go(t('fort.talk.hide'), null, () => { this.se('back'); this.send({ t: 'answer', id: ask.id, n: null }); }, 'navy small'), ok];
    }
    const plea = v.pleas.find((q) => q.to === me && q.reply === 'pending');
    if (plea) return [this.asker(plea.from, t(`fort.plea.${plea.kind}`, { fort: fortName(plea.fort) }), t('fort.plea.promise')), h('div', { class: 'fort-gap' }),
      this.go(t('fort.plea.no'), null, () => { this.se('back'); this.send({ t: 'reply', id: plea.id, yes: false }); }, 'navy'), this.go(t('fort.plea.yes'), null, () => { this.se('confirm'); this.send({ t: 'reply', id: plea.id, yes: true }); }, 'gold')];
    if (v.ready[me]) return [h('div', { class: 'fort-wait' }, h('b', null, t('fort.talk.doneTitle')), h('span', null, (() => { const w = this.others.filter((p) => !v.ready[p]); return w.length === 1 ? t('fort.talk.waitOne', { name: this.name(w[0]) }) : t('fort.talk.wait'); })()))];
    const wait = [...v.asks, ...v.pleas].find((a) => a.from === me && a.reply === 'pending');
    if (wait) return [h('div', { class: 'fort-wait' }, h('b', null, t('fort.talk.thinking', { name: this.name(wait.to) })))];
    const p = this.pick;
    if (p?.verb === 'move') return this.movePanel(p, back);
    if (p) return this.sayPanel(p, back);
    const verbs = (['ask', 'tell', 'plea'] as const).map((verb) => h('button', { type: 'button', class: 'fort-verb', disabled: !this.others.some((q) => this.canTo(verb, q)), onclick: () => { this.pick = { verb }; this.se('select'); this.paint(); } }, ic(verb === 'ask' ? 'hidden' : verb === 'tell' ? 'mid' : 'cancel'), h('b', null, t(`fort.verb.${verb}`)), h('small', null, this.others.some((q) => this.canTo(verb, q)) ? t(`fort.verb.${verb}Sub`) : this.whyNot(verb, this.others.find((q) => !this.v.ready[q]) ?? this.others[0]))));
    const move = h('button', { type: 'button', class: 'fort-verb move', disabled: !v.canMove[me], onclick: () => { this.pick = { verb: 'move' }; this.se('select'); this.paint(); } }, ic('move'), h('b', null, t('fort.verb.move')), h('small', null, t(v.canMove[me] ? 'fort.verb.moveSub' : v.moves.some((m) => m.by === me) ? 'fort.verb.moveUsed' : 'fort.verb.moveLate')));
    return [h('div', { class: 'fort-target' }, h('small', null, t('fort.talk.next')), h('b', null, fortName(v.opened)), h('span', { class: FORT_RULES[v.opened] }, ruleIc(FORT_RULES[v.opened]), t('fort.pts', { n: v.pot }))), h('div', { class: 'fort-verbs' }, verbs, move),
      this.sure ? this.go(t('fort.talk.sure'), t('fort.talk.sureSub'), () => { this.sure = false; this.se('confirm'); this.send({ t: 'ready' }); }, 'red') : this.go(t('fort.talk.end'), t('fort.talk.endSub', { fort: fortName(v.opened) }), () => { this.sure = true; this.se('select'); this.paint(); }, 'gold')];
  }
  /** その人に、いま話しかけられない理由（札の小さい字） */
  private whyNot(verb: Verb, q: CharId): string {
    if (this.v.ready[q]) return t('fort.no.ready');
    if (verb === 'plea' && !this.v.canMove[q]) return t('fort.no.moved');
    return t(`fort.no.${verb}`);
  }
  private canTo(verb: Verb, q: CharId): boolean {
    const ks = Array.from({ length: FORT_N - this.v.opened }, (_, i) => this.v.opened + i);
    return ks.some((k) => this.valid(verb === 'ask' ? { t: 'ask', to: q, fort: k } : verb === 'tell' ? { t: 'tell', to: q, fort: k, n: 0 } : { t: 'plea', to: q, kind: 'stay', fort: k }));
  }
  private asker(p: CharId, title: string, small: string): HTMLElement { return h('div', { class: `fort-asker s-${this.seat(p)}` }, face(p), h('div', null, h('b', null, title), h('small', null, small))); }
  /** 聞く・伝える・頼む：相手 → （頼みの中身）→ 砦 → 出す */
  private sayPanel(p: Pick, back: () => HTMLElement): Child[] {
    const people = h('div', { class: 'fort-people' }, this.others.map((q) => h('button', { type: 'button', class: `s-${this.seat(q)}${p.to === q ? ' on' : ''}`, disabled: !this.canTo(p.verb, q), onclick: () => { p.to = q; p.fort = undefined; this.se('select'); this.paint(); } }, face(q), h('b', null, this.name(q), this.canTo(p.verb, q) ? null : h('small', null, this.whyNot(p.verb, q))))));
    if (!p.to) return [back(), h('div', { class: 'fort-q' }, h('b', null, t(`fort.${p.verb}.who`)), h('small', null, t(`fort.${p.verb}.note`))), people];
    if (p.verb === 'plea' && !p.kind) return [back(), people, h('div', { class: 'fort-people wide' }, (['stay', 'leave'] as const).map((kind) => h('button', { type: 'button', onclick: () => { p.kind = kind; this.se('select'); this.paint(); } }, h('b', null, t(`fort.kind.${kind}`)))))];
    if (p.fort === undefined) return [back(), people, h('div', { class: 'fort-q point' }, h('b', null, t(p.verb === 'plea' ? `fort.kind.${p.kind!}Where` : `fort.${p.verb}.where`)), h('small', null, t('fort.tapBoard')))];
    const k = p.fort, to = p.to;
    if (p.verb === 'tell') {
      const real = this.v.men[k] ?? 0, sub = h('small');
      const show = () => { sub.textContent = t(p.n === real ? 'fort.talk.truth' : 'fort.talk.lie'); sub.className = p.n === real ? 'truth' : 'lie'; };
      show();
      return [back(), this.asker(to, t('fort.tell.what', { fort: fortName(k) }), t('fort.talk.real', { n: real })), this.slider(p.n ?? real, FORT_MEN, (x) => { p.n = x; show(); }),
        h('button', { type: 'button', class: 'fort-go gold', onclick: () => { this.se('confirm'); this.pick = null; this.send({ t: 'tell', to, fort: k, n: p.n ?? real }); } }, h('span', null, h('b', null, t('fort.tell.ok')), sub))];
    }
    const m: FortMove = p.verb === 'ask' ? { t: 'ask', to, fort: k } : { t: 'plea', to, kind: p.kind!, fort: k };
    return [back(), this.asker(to, p.verb === 'ask' ? t('fort.ask.what', { fort: fortName(k) }) : t(`fort.kind.${p.kind!}What`, { fort: fortName(k) }), t(`fort.${p.verb}.note`)), h('div', { class: 'fort-gap' }),
      this.go(t(`fort.${p.verb}.ok`), null, () => { this.se('confirm'); this.pick = null; this.send(m); }, 'gold', !this.valid(m))];
  }
  private movePanel(p: Pick, back: () => HTMLElement): Child[] {
    const v = this.v;
    if (p.from === undefined || p.fort === undefined) return [back(), h('div', { class: 'fort-q point' }, ic('move'), h('b', null, t(p.from === undefined ? 'fort.move.from' : 'fort.move.to', { fort: fortName(p.from ?? 0) })), h('small', null, t('fort.move.note')))];
    const max = v.men[p.from] ?? 0, n = Math.max(1, Math.min(p.n ?? 1, max)), a = p.from, b = p.fort;
    if (p.sure) return [
      h('div', { class: 'fort-sure' }, h('div', null, ic('move'), h('b', null, t('fort.move.sure', { a: fortName(a), b: fortName(b), n }))), h('span', null, t('fort.sure.ask')), h('small', null, t('fort.move.once'))),
      this.go(t('fort.sure.back'), null, () => { p.sure = false; this.se('back'); this.paint(); }, 'navy'),
      this.go(t('fort.sure.ok'), t('fort.sure.car'), () => { this.pick = null; this.se('confirm'); this.send({ t: 'move', from: a, to: b, n }); }, 'gold')];
    const broke = v.pleas.find((q) => q.to === v.me && q.reply === 'yes' && q.status === 'open' && (q.kind === 'stay' ? b === q.fort : a !== q.fort));
    const pick = this.slider(n, max, (x) => { p.n = Math.max(1, x); }, { full: max });
    return [back(), h('div', { class: 'fort-target' }, h('small', null, `${fortName(a)}（${t('fort.men', { n: max })}）`), h('b', null, `→ ${fortName(b)}`), broke ? h('span', { class: 'warn' }, t('fort.move.breaks', { name: this.name(broke.from) })) : h('span', { class: FORT_RULES[b] }, ruleIc(FORT_RULES[b]), ruleText(FORT_RULES[b]))), pick,
      this.go(t('fort.fix'), t('fort.fixSub'), () => { p.sure = true; this.se('select'); this.paint(); }, 'gold')];
  }

  // ---- 開ける ----
  /** 1 人の札：名前・（言っていた数）・人数 */
  private plate(p: CharId, k: number): { el: HTMLElement; num: HTMLElement; em: HTMLElement; said?: { n: number; verdict?: string } } {
    const c = this.v.claims.filter((x) => x.to === this.v.me && x.by === p && x.fort === k).at(-1);
    const num = h('b', null, '？'), em = h('em', null, ' ');
    const el = h('div', { class: `fort-cnt s-${this.seat(p)}`, 'data-who': p }, h('span', null, face(p), this.name(p)), h('div', { class: 'fort-cntn' }, num, h('small', null, t('fort.menUnit'))), em,
      c ? h('q', null, t('fort.open.said'), h('b', null, t('fort.men', { n: c.n }))) : null);
    return { el, num, em, said: c ? { n: c.n, verdict: c.verdict } : undefined };
  }
  private async reveal(): Promise<void> {
    this.playing = true; this.boost = false;
    const v = this.v, k = Math.max(0, this.shown), r = v.results[k];
    this.leaveClose(); this.paint();
    try {
      await this.board.ready;
      if (k === 0 && this.board.look[0] === 'park') await this.shutAll();
      else if (this.board.busy) { await this.waitCars(); }
      await this.openFort(k, r);
    } finally { this.playing = false; }
  }
  private async waitCars(): Promise<void> { for (let i = 0; i < 400 && this.board.busy; i++) { if (this.boost) this.board.finishCars(); await this.tween(60); } this.boost = false; }
  /** 全員の配置が終わる：馬車が全部着く → 蓋が閉まる → 馬車が消えて兵だけになる */
  private async shutAll(): Promise<void> {
    await this.waitCars();
    this.big(t('fort.shut.done')); this.se('gong'); await this.tween(1500);
    this.big(null); this.se('arkcUnlockStart');
    let hit = false;
    await this.tween(1900, (x) => { const f = Math.min(10, Math.floor(x * 11)); this.board.setShut(f); if (f >= 9 && !hit) { hit = true; this.se('lsHeavyDoor'); this.shake(5, 420); } });
    this.board.setShut(-1); this.shown = 0; this.closedLook(); this.paintLabels();
    this.big(t('fort.shut.gone'), t('fort.shut.goneSub')); this.se('phase'); await this.tween(2600);
    this.big(null); await this.tween(350);
  }
  /** 画面の真ん中の大きな帯 */
  private big(title: Child | null, sub?: Child, cls = ''): void {
    if (title === null) { this.banner.classList.remove('on'); return; }
    clear(this.banner); this.banner.className = `fort-banner on ${cls}`;
    this.banner.append(h('div', null, h('b', null, title), sub ? h('span', null, sub) : null));
  }
  /** 最後の砦の前：ここを取れば首位で終わる人の名前（誰が取っても変わらなければ、決まっている人） */
  private duel(k: number, points: number): string {
    const v = this.v, base = Object.fromEntries(v.players.map((p) => [p, this.base(p) + this.sumOf(v.results.slice(0, k), p)]));
    const top = (w: CharId | null) => [...v.players].sort((a, b) => base[b] + (b === w ? points : 0) - base[a] - (a === w ? points : 0) || v.priority.indexOf(a) - v.priority.indexOf(b))[0];
    const lead = top(null), can = v.players.filter((p) => top(p) === p);
    return can.length === 1 ? t('fort.open.sure', { name: this.name(lead) }) : can.length === v.players.length ? t('fort.open.duelAll') : t('fort.open.duel', { names: can.map((p) => this.name(p)).join(t('fort.and')) });
  }
  private async openFort(k: number, r: FortResult): Promise<void> {
    const loading = this.close.load(k), last = k === FORT_N - 1, end = last && this.v.bout + 1 >= FORT_BOUTS, at = FORT_MAP.forts[k];
    // 題：どの砦を、どの決まりで、何点で
    this.se(last ? 'akcBell' : 'phase');
    this.big([ruleIc(r.rule), t('fort.open.title', { fort: fortName(k) })], [ruleText(r.rule), '　', t('fort.pts', { n: r.points }), r.carried ? h('i', null, t('fort.open.carried', { n: r.carried })) : null, end ? h('em', { class: 'duel' }, this.duel(k, r.points)) : null], `${r.rule}${last ? ' last' : ''}`);
    // 操作盤の、これから開ける砦の灯りがゆっくり明滅する
    const lamps = this.lamps(k), ms = last ? 3600 : 2100;
    await this.tween(ms, (x) => this.board.setLamps(lamps, x >= 1 ? 1 : 0.6 - 0.4 * Math.cos((x * ms * Math.PI) / 350)));
    this.big(null);
    // 砦へ寄る
    this.se('fhxOpen');
    this.fb.style.transformOrigin = `${at.cx * 100}% ${at.cy * 100}%`;
    this.labels.style.opacity = '0'; this.riv.style.opacity = '0';
    await Promise.all([loading, this.tween(950, (x) => { const e = x * x * (3 - 2 * x); this.fb.style.transform = `scale(${1 + 2.1 * e})`; })]);
    const seats: Seat[] = ['leo', 'you', 'ros'], lanes: Lane[] = this.line.map((p, i) => ({ seat: seats[i], n: r.n[p], up: 0, gray: 0, glow: 0 }));
    this.close.lanes = lanes; this.close.lid(0);
    this.cb.style.display = ''; this.cb.style.opacity = '0';
    clear(this.bar); this.bar.className = `fort-bar on ${r.rule}`; this.bar.append(h('small', null, `${this.boutName(this.v.bout)} `, `${fortName(k)}・${t('fort.pts', { n: r.points })}`), ruleIc(r.rule), h('b', null, ruleText(r.rule)));
    const plates = Object.fromEntries(this.line.map((p) => [p, this.plate(p, k)]));
    clear(this.plates); this.plates.className = 'fort-plates'; this.plates.append(...this.line.map((p) => plates[p].el));
    const faces: Record<string, HTMLElement> = {};
    clear(this.busts); this.busts.className = 'fort-busts';
    this.others.forEach((p, i) => { faces[p] = bust(p, 'normal', i ? 'right' : 'left'); this.busts.append(faces[p]); });
    await this.tween(380, (x) => { this.cb.style.opacity = String(x); });
    this.fb.style.transform = ''; this.plates.classList.add('on'); this.busts.classList.add('on');
    if (this.line.some((p) => plates[p].said)) { this.se('tbxAsk'); await this.tween(1500); } else await this.tween(450);
    // 蓋が上がる
    this.se('arkcUnlockStart'); this.shake(3, 500);
    let creak = false;
    await this.tween(2700, (x) => { this.close.lid(x); if (x > 0.2 && !creak) { creak = true; this.se('lsHeavyDoor', 0.8); this.se('lsCrate', 0.6); } });
    this.se('fhxFlip', 0.7);
    // 1 人ずつ：自分 → 残りの 2 人。言っていた数が違う人は最後
    const lied = (p: CharId) => plates[p].said?.verdict === 'lie';
    const order = [this.me, ...[...this.others].sort((a, b) => Number(lied(a)) - Number(lied(b)) || Number(!!plates[a].said) - Number(!!plates[b].said))];
    for (const p of order) {
      await this.count(p, lanes[this.line.indexOf(p)], plates[p], faces[p], p === order[2] || last, k);
      // 自分のついた嘘が、開いた数で分かった
      const mine = p === this.me ? fortCaught(this.v.claims, this.me, k, this.others).at(-1) : undefined;
      if (mine) { this.se('akcBetray', 0.7); setBust(faces[mine], mine, 'wary'); await this.tell(mine, fortSay('fooled', mine)); }
    }
    await this.tween(650);
    await this.judge(r, lanes, plates, faces, last);
    this.shown = k + 1;
    this.board.look[k] = 'opened'; this.board.draw();
    this.close.drop(); if (k + 1 < FORT_N) void preloadOpen(k + 1);
    this.showRank(r);
    await this.tween(700);
    this.boost = false; this.reading = true;
    clear(this.foot); this.foot.append(this.go(end ? t('fort.toFinal') : last ? t('fort.toBoutEnd', { b: this.boutName(this.v.bout) }) : k + 1 > FORT_CONF.provisional.moveAfter ? t('fort.toNext', { fort: fortName(k + 1) }) : t('fort.toTalk'), null, () => {
      this.se('select'); this.leaveClose();
      if (last && !end) { this.paint(); this.showRecord(this.v, 'end'); return; }
      if (this.v.phase === 'open' && this.v.opened === k + 1) this.send({ t: 'ready' }); else this.update(this.v);
    }, 'gold')); this.foot.classList.add('on');
  }
  /** 1 人の兵がせり上がり、人数を数える。言っていた数と見比べる */
  private async count(p: CharId, l: Lane, pl: ReturnType<FortScreen['plate']>, fc: HTMLElement | undefined, heavy: boolean, l0: number): Promise<void> {
    pl.el.classList.add('now'); this.se('fhxRoll', 0.8);
    await this.tween(heavy ? 1100 : 700, (x) => { l.glow = x; this.close.draw(); });
    const n = l.n, ms = n === 0 ? 700 : Math.min(2300, 260 + n * 150);
    let seen = 0;
    await this.tween(ms, (x) => {
      l.up = n * x; const c = Math.ceil(l.up - 1e-6);
      if (c > seen) { seen = c; pl.num.textContent = String(c); this.se('cgxLand', 0.75); }
      this.close.draw();
    });
    pl.num.textContent = String(n); this.close.draw();
    pl.el.classList.add('open'); this.se(n === 0 ? 'tbxEmpty' : 'fhxFlip');
    pl.num.animate?.([{ transform: 'scale(1.7)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'ease-out' });
    const said = pl.said;
    if (said) {
      await this.tween(520);
      if (said.verdict === 'lie') {
        pl.el.classList.add('lied'); this.se('akcBetray'); this.shake(5, 380);
        pl.em.textContent = t('fort.open.lie');
        if (fc) setBust(fc, p, 'smirk');
        if (p !== 'hero') await this.tell(p, fortSay('lie', p), 900); else await this.tween(2100);
      } else {
        pl.el.classList.add('true'); pl.em.textContent = t(said.verdict === 'moved' ? 'fort.open.moved' : 'fort.open.true'); this.se('tbxClaims', 0.7);
        await this.tween(900);
      }
    } else await this.tween(420);
    // 会議室の約束：この砦を空けると言った人が、守ったか
    const vow = this.v.bout > 0 ? this.v.vows.find((x) => x.by === p && x.fort === l0 && (x.to === this.me || p === this.me)) : undefined;
    if (vow) {
      const kept = n === 0;
      pl.el.classList.remove('true', 'lied'); pl.el.classList.add(kept ? 'true' : 'lied');
      pl.em.textContent = t(kept ? 'fort.vow.plateKept' : 'fort.vow.plateBroken'); this.se(kept ? 'tbxClaims' : 'akcBetray', kept ? 0.7 : 1);
      if (!kept) this.shake(5, 380);
      if (fc && !kept) setBust(fc, p, 'smirk');
      this.big(t(kept ? (p === this.me ? 'fort.vow.keptMe' : 'fort.vow.kept') : p === this.me ? 'fort.vow.brokenMe' : 'fort.vow.broken', { name: this.name(p === this.me ? vow.to : p) }), undefined, `mini${kept ? '' : ' last'}`);
      await this.tween(1700); this.big(null);
    }
    l.glow = 0.25; pl.el.classList.remove('now'); this.close.draw();
  }
  /** 打ち消し → 決まりに合わせて勝者を決める */
  private async judge(r: FortResult, lanes: Lane[], plates: Record<string, ReturnType<FortScreen['plate']>>, faces: Record<string, HTMLElement>, last: boolean): Promise<void> {
    const lane = (p: CharId) => lanes[this.line.indexOf(p)];
    const out = async (ps: CharId[], text: (p: CharId) => string) => {
      for (const p of ps) { plates[p].el.classList.add('lose'); if (!plates[p].el.classList.contains('lied')) plates[p].em.textContent = text(p); }
      await this.tween(520, (x) => { for (const p of ps) { lane(p).gray = x; lane(p).glow = 0; } this.close.draw(); });
    };
    // 2 人とも 0 人の時は「打ち消し」と呼ばず、兵がいないと見せる（勝敗は変わらない）
    const empty = r.cancel.length === 2 && r.n[r.cancel[0]] === 0;
    if (empty) await out(r.cancel, () => t('fort.open.none'));
    else if (r.cancel.length) {
      this.big([ic('cancel'), t('fort.open.cancel')], r.cancel.length === 3 ? t('fort.open.cancel3') : t('fort.open.cancelWho', { a: this.name(r.cancel[0]), b: this.name(r.cancel[1]), n: r.n[r.cancel[0]] }), 'mini');
      this.se('fhxSame'); this.shake(6, 420);
      for (const p of r.cancel) if (faces[p]) setBust(faces[p], p, 'surprise');
      await out(r.cancel, () => t('fort.open.cancelled'));
      const who = r.cancel.find((p) => p !== 'hero'); if (who) await this.tell(who, this.again(who, 'cancel'), 900); else await this.tween(1700);
      this.big(null);
    }
    this.se('fhxRoll'); await this.tween(last ? 1700 : 1000);
    const w = r.winner;
    if (!w) {
      await out(this.line.filter((p) => !r.cancel.includes(p)), () => t('fort.open.zero'));
      this.se('akcSpared'); this.big(t('fort.noWinner'), t(r.lost ? 'fort.open.lost' : 'fort.open.next', { n: r.points, fort: fortName(r.fort + 1) }), 'mini gray');
      await this.tween(2300); this.big(null); return;
    }
    const rest = this.line.filter((p) => p !== w && !r.cancel.includes(p));
    if (rest.length) { await out(rest, (p) => (r.n[p] === 0 ? t('fort.open.none') : t(r.n[p] > r.n[w] ? 'fort.open.many' : 'fort.open.few'))); await this.tween(500); }
    plates[w].el.classList.add('win'); plates[w].em.textContent = t('fort.open.win', { n: r.points }); lane(w).glow = 1; this.close.draw();
    this.se(w === 'hero' ? 'fhxWin' : 'fhxLose'); if (last) this.se('rankTop');
    this.big(t('fort.open.winner', { name: this.name(w) }), t('fort.open.gain', { n: r.points }), `mini win s-${this.seat(w)}`);
    for (const p of this.others) setBust(faces[p], p, p === w ? 'smile' : 'wary');
    const talker = w !== 'hero' ? w : this.others.find((p) => empty || !r.cancel.includes(p));
    const lost = talker && talker !== w ? fortLoseKey(r, talker) : 'lose';
    if (talker) await this.tell(talker, lost === 'lose' ? this.again(talker, talker === w ? 'win' : 'lose') : fortSay(lost, talker), last ? 1800 : 1000);
    else await this.tween(last ? 3000 : 2200);
    this.big(null);
  }
  /** 途中の順位：点が入って、順位が入れ替わる */
  private showRank(r: FortResult): void {
    const v = this.v, after = Object.fromEntries(v.players.map((p) => [p, this.base(p) + this.sumOf(v.results.slice(0, r.fort + 1), p)])), before = { ...after };
    if (r.winner) before[r.winner] -= r.points;
    const prio = (p: CharId) => v.priority.indexOf(p), sort = (s: Record<string, number>) => [...v.players].sort((a, b) => s[b] - s[a] || prio(a) - prio(b));
    const a = sort(before), b = sort(after), rows: Record<string, HTMLElement> = {};
    clear(this.rank); this.rank.append(h('small', null, t('fort.rank.title')));
    for (const p of b) { rows[p] = h('div', { class: `s-${this.seat(p)}` }, h('i', null, String(a.indexOf(p) + 1)), face(p), h('span', null, this.name(p)), h('b', null, String(before[p]))); this.rank.append(rows[p]); if (p === b[0]) this.rank.append(h('em', null, t('fort.rank.line'))); rows[p].style.transform = `translateY(${(a.indexOf(p) - b.indexOf(p)) * 100}%)`; }
    this.rank.className = 'fort-rank on';
    window.setTimeout(() => {
      if (!this.rank.classList.contains('on')) return;
      const moved = a.some((p, i) => b[i] !== p); this.se(moved ? 'rank' : 'coins');
      b.forEach((p, i) => { const el = rows[p]; el.style.transition = 'transform .6s cubic-bezier(.3,1.4,.5,1)'; el.style.transform = ''; el.querySelector('i')!.textContent = String(i + 1); el.querySelector('b')!.textContent = String(after[p]); if (p === r.winner) el.classList.add('gain'); });
    }, 520);
  }
  private leaveClose(): void {
    this.reading = false;
    this.cb.style.display = 'none'; this.labels.style.opacity = ''; this.riv.style.opacity = '';
    for (const el of [this.plates, this.busts, this.bar, this.rank, this.foot]) el.classList.remove('on');
    clear(this.foot); clear(this.plates); clear(this.busts); this.bubble.classList.remove('on');
  }

  // ---- 最終結果 ----
  /** 会議室の答え合わせ：3人の約束と、言った砦。全部が終わってから見られる */
  private secrets(): HTMLElement | null {
    const v = this.v; if (!v.vows.length && !v.aims.some((a) => typeof a.fort === 'number')) return null;
    const list = [
      ...v.vows.map((x) => ({ by: x.by, text: t('fort.secret.vow', { a: this.name(x.by), b: this.name(x.to), fort: fortName(x.fort) }), ok: x.status === 'kept', end: t(x.status === 'kept' ? 'fort.secret.kept' : 'fort.secret.broken') })),
      ...v.aims.filter((a) => typeof a.fort === 'number').map((a) => ({ by: a.to, text: t('fort.secret.aim', { a: this.name(a.to), b: this.name(a.from), fort: fortName(a.fort!) }), ok: a.verdict === 'true', end: t(a.verdict === 'true' ? 'fort.secret.true' : 'fort.secret.lie') })),
    ];
    const box = h('div', { class: 'fort-secret' }, h('div', { class: 'fort-fbox' }, h('h2', null, emblem('fort'), t('fort.secret.title')), h('div', { class: 'rows' }, list.map((x) => h('div', { class: x.ok ? 'ok' : 'ng' }, face(x.by), h('span', null, x.text), h('b', null, x.end)))),
      h('div', { class: 'fort-recgo' }, this.go(t('fort.rec.close'), null, () => { this.se('back'); box.classList.remove('on'); }, 'navy'))));
    this.final.append(box);
    return h('button', { type: 'button', class: 'fort-secbtn', onclick: () => { this.se('select'); this.final.append(box); box.classList.add('on'); } }, t('fort.secret.title'));
  }
  private showFinal(): void {
    if (this.finalDone) return;
    this.finalDone = true; this.leaveClose(); this.playing = true; this.paint();
    const v = this.v, ids = FORT.ranking(this.ui.slot.state as FortState).flat(), done = h('div', { 'data-done-slot': '1', class: 'fort-doneslot' });
    const tie = ids.some((p, i) => i > 0 && v.score[p] === v.score[ids[i - 1]]);
    clear(this.final); this.final.style.display = '';
    const parts = (p: CharId) => [...v.past, v].map((b, i) => `${this.boutName(i)} ${t('fort.pts', { n: this.sumOf(b.results, p) })}`).join('　');
    const rows = ids.map((p, i) => h('div', { class: `fort-frow s-${this.seat(p)}${i ? '' : ' top'}` }, h('i', null, String(i + 1)), face(p), h('span', null, this.name(p), v.past.length ? h('small', null, parts(p)) : null), h('b', null, t('fort.pts', { n: v.score[p] })), h('em', null, t(i ? 'fort.final.abyss' : 'fort.final.go'))));
    this.final.append(h('div', { class: 'fort-fbox' }, h('h2', null, emblem('fort'), t('fort.final')), rows, h('p', null, tie ? t('fort.final.tie') : ' '), this.secrets(), done));
    void (async () => {
      this.boost = false;
      await this.tween(700);
      for (const i of [2, 1]) { this.se('fhxRoll', 0.8); await this.tween(900); rows[i].classList.add('on'); this.se('rank'); await this.tween(700); }
      this.se('fhxRoll'); await this.tween(1500); rows[0].classList.add('on'); this.se('rankTop'); this.shake(5, 420); await this.tween(900);
      done.classList.add('on'); this.playing = false; this.paint();
    })();
  }
}

const screens = new WeakMap<MatchUi, FortScreen>();
export const renderFort = (v: FortView, ui: MatchUi): { main: Child; side?: Child } => {
  let s = screens.get(ui);
  if (!s) { s = new FortScreen(ui); screens.set(ui, s); }
  // 結果へ進むボタンは、描き直しのたびに置き直される
  const done = s.root.querySelector('[data-done-slot]'); if (done) clear(done);
  s.update(v);
  return { main: s.root };
};
