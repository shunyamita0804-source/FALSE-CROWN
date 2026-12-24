/**
 * トラップ・ボックス：大事な場面を溜めて見せる幕（2026-12-23 本人「鍵がスッと行き来している。演出を入れたい」「にやっとする顔で受け取るのを見せたい」）。
 * - 鍵の受け渡し：鍵が卓の真ん中で止まる → 渡る人の顔が横長の枠で大きく出る → 受け取った顔 → 周りの一言
 * - 試合の結果：勝った側 → 妨害者を1人ずつ（言っていた事と本当の札）→ 周りの反応
 * 競技の決まり・点・手番には触らない。画面は描き直しで作り直されるので、動きは経過時間を負の遅れ（--e）で渡して続きから見せる。
 */
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { Rng } from '../../core/rng';
import type { CharId } from '../../data/characters';
import PORTRAITS from '../../data/portraits.json';
import { t } from '../../i18n/i18n';
import { TB, tbBeliefs, type TbLine, type TbOpening, type TbResult, type TbRole, type TbState, type TbView } from '../../matches/tb';
import { tbAfterNote, tbKeyExpr, tbKeyFace, tbKeyLong, tbKeyNote, tbOpenlySuspect } from '../../matches/tb_key';
import { face, portraitUrl } from '../art';
import { h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import { tbNoteTo } from '../../matches/tb_key';

type SeName = Parameters<typeof Sound.se>[0];
/** 幕の1区切り。mark は「ここまで早送り」の位置（溜めの間に押した時は、顔が出る所へ飛ぶ） */
interface Beat { ms: number; mark?: number; se: [number, SeName][]; build: () => Child; cls: string }
interface Scene { beats: Beat[]; at: number; start: number; opening?: TbOpening; token: number }
const scenes = new WeakMap<object, Scene>();
const lastNoteBy = new WeakMap<object, CharId>();

/** 鍵の受け渡しの長さ（ms）。ふだんは2秒まで、疑われている人に渡る時と終盤だけ長く */
export const TB_PASS_MS = { reveal: 850, end: 1550, note: 2050, longReveal: 1900, longEnd: 3000, longNote: 3500 };
/** 顔が出てから、周りの一言が出るまで */
const NOTE_AFTER = 380;

const kindImg = (name: string, cls = '') => h('img', { src: `${import.meta.env.BASE_URL}assets/ui/tb/${name}.webp`, class: `tb-art ${cls}`, alt: '', draggable: false });
const roleName = (r: TbRole) => t(`tb.role.${r}`);

type Box = { x: number; y: number; size: number };
function faceBox(ui: MatchUi, who: CharId): Box {
  const id = who === 'hero' ? `hero_${ui.state.hero.gender}` : who;
  return (PORTRAITS.characters as Record<string, { face?: Box }>)[id]?.face ?? { x: 390, y: 410, size: 500 };
}
/** 立ち絵の顔のあたりだけを、枠の高さいっぱいに切り出す（絵の左右の切れ目は枠の側でぼかす） */
function closeUp(ui: MatchUi, who: CharId, expr: string, cls: string): HTMLElement {
  const b = faceBox(ui, who);
  const el = h('div', { class: `tb-cut ${cls}`, role: 'img', 'aria-label': ui.name(who) });
  el.style.backgroundImage = `url("${portraitUrl(who, expr)}")`;
  // 顔の箱（size）が枠の高さの 1.12 倍になる大きさ。--ch は枠の高さ（css）
  el.style.backgroundSize = `calc(var(--ch) * ${((768 / b.size) * 1.12).toFixed(3)}) auto`;
  const k = 1.12 / b.size;
  el.style.backgroundPosition = `calc(50% + var(--ch) * ${((384 - b.x) * k).toFixed(3)}) calc(var(--ch) * ${(0.5 - b.y * k).toFixed(3)})`;
  return el;
}
const preload = (who: CharId, ...exprs: string[]) => exprs.forEach((e) => { new Image().src = portraitUrl(who, e); });

function claimLine(v: TbView, who: CharId): HTMLElement {
  const c = v.claims[who];
  if (!c) return h('div', { class: 'tb-pass-claim' }, h('small', null, t('tb.pass.noclaim')));
  return h('div', { class: 'tb-pass-claim' }, h('small', null, t('tb.pass.claim')),
    h('span', null, kindImg('tb_ic_gem'), h('b', null, `×${c.gems}`)),
    h('span', { class: c.bomb ? 'bomb' : 'nobomb' }, kindImg('tb_ic_bomb'), h('b', null, t(c.bomb ? 'tb.have' : 'tb.none'))));
}
function marks(v: TbView, who: CharId): Child[] {
  const d = v.declared[who], lie = v.evidence.some((e) => e.game === v.game && e.from === who);
  return [d ? h('i', { class: `tb-pass-tag ${d}` }, t(`tb.mark.${d}Long`)) : null, lie ? h('i', { class: 'tb-pass-tag lie' }, t('tb.mark.lieLong')) : null];
}
function noteRow(ui: MatchUi, who: CharId, text: string, cls = ''): HTMLElement {
  return h('div', { class: `tb-pass-note ${cls}` }, face(who), h('div', null, h('b', null, ui.name(who)), h('p', null, text)));
}

/** 席に着いている NPC の、その人から見た卓。周りの一言は公開の情報と自分の役・手札だけから出す */
function seatViews(ui: MatchUi, rng: Rng) {
  const s = ui.slot.state as TbState;
  return s.players.filter((p) => p !== 'hero').map((id) => ({ id, view: TB.view(s, id), ctx: buildCtx(ui.state, id, 'tb', rng) }));
}
const seedOf = (o: TbOpening, n: number) => { let x = 2166136261; for (const c of `${o.game}|${o.round}|${o.opener}|${o.owner}|${o.index}|${n}`) x = Math.imul(x ^ c.charCodeAt(0), 16777619); return x >>> 0; };

/** 鍵の受け渡しの幕を作る。周りの一言は発言として記録にも残す（後で吹き出しと履歴で読める） */
export function tbPassBeat(v: TbView, before: TbView, o: TbOpening, ui: MatchUi, lineText: (l: TbLine) => string): Beat {
  const s = ui.slot.state as TbState;
  const rng = new Rng({ s: seedOf(o, v.openings.length) });
  const to = o.owner;
  // 場面の情報は、開けた直後（次のラウンドへ配り直す前）の卓で見る
  const now: TbView = { ...before, openings: v.openings, evidence: v.evidence, gems: v.gems, holder: to };
  const suspected = tbOpenlySuspect(now, to), long = tbKeyLong(now, to);
  const seats = seatViews(ui, rng).map((x) => ({ ...x, view: { ...x.view, game: before.game, round: before.round, claims: before.claims } }));
  const receiver = seats.find((x) => x.id === to);
  const got = receiver ? tbKeyFace(to, receiver.view.role!, receiver.ctx, suspected ? 1 : 0, rng) : 'blank';
  const calm = tbKeyExpr(to, 'blank'), expr = tbKeyExpr(to, got);
  preload(to, calm, expr);
  const note = tbKeyNote({ opener: o.opener, to, seat: seats, rng, last: lastNoteBy.get(ui.slot) });
  let said: TbLine | null = null;
  if (note) {
    lastNoteBy.set(ui.slot, note.who);
    said = { id: s.lines.length, game: o.game, round: o.round, who: note.who, type: 'key', to: tbNoteTo(note.note, o.opener, to), note: note.note };
    s.lines.push(said);
    v.lines.push({ ...said });
  }
  const M = TB_PASS_MS, mark = long ? M.longReveal : M.reveal;
  const ms = long ? (note ? M.longNote : M.longEnd) : note ? M.note : M.end;
  const se: Beat['se'] = [[0, long ? 'tbxHoldLong' : 'tbxHold'], [mark, 'tbxFace'], [mark + 120, 'tbxKey']];
  if (note) se.push([mark + NOTE_AFTER, 'tbxSpeak']);
  return {
    ms, mark, se, cls: `tb-pass-key${long ? ' long' : ''}`,
    build: () => [
      h('div', { class: 'tb-pass-band' },
        h('div', { class: 'tb-pass-face' }, closeUp(ui, to, calm, 'calm'), closeUp(ui, to, expr, 'got')),
        h('div', { class: 'tb-pass-text' }, h('small', { class: 'tb-pass-lead' }, t('tb.pass.to')), h('h3', null, ui.name(to)), h('div', { class: 'tb-pass-tags' }, ...marks(now, to)), claimLine(now, to),
          said ? noteRow(ui, said.who, lineText(said)) : null)),
      h('div', { class: 'tb-pass-carry', 'data-from': o.opener }, kindImg('tb_key_glow', 'glow'), kindImg('tb_key')),
    ],
  };
}

/** 試合の結果の幕：勝った側 → 妨害者を1人ずつ（名乗り・最後の申告と本当の札）→ 周りの反応 */
export function tbRevealBeats(before: TbView, r: TbResult, ui: MatchUi): Beat[] {
  const s = ui.slot.state as TbState, me = before.me;
  const sabs = before.players.filter((p) => r.roles[p] === 'saboteur');
  const seats = seatViews(ui, new Rng({ s: 1 }));
  const after = tbAfterNote(seats.map((x) => ({ id: x.id, suspicion: tbBeliefs(x.view, x.ctx) })), sabs);
  const won = me ? r.roles[me] === r.winner : true;
  const beats: Beat[] = [{
    ms: 1700, cls: `tb-rv-win ${r.winner}`, se: [[0, won ? 'fhxWin' : 'fhxLose']],
    build: () => h('div', { class: 'tb-pass-band' }, h('div', { class: 'tb-rv-title' }, h('h2', null, t('tb.rv.win', { role: roleName(r.winner) })), h('p', null, t(`tb.result.${r.why}`)))),
  }];
  sabs.forEach((p, i) => {
    const calm = tbKeyExpr(p, 'blank'), end = p === 'hero' ? 'normal' : r.winner === 'saboteur' ? 'smirk' : 'sad';
    preload(p, calm, end);
    const hand = s.hands[p] ?? [], claim = s.claims[p], said = s.declared?.[p];
    const gems = hand.filter((c) => c.kind === 'gem').length, bomb = hand.some((c) => c.kind === 'bomb');
    const facts: Child[] = [h('p', { class: said === 'explorer' ? 'lie' : '' }, said ? t('tb.rv.said', { role: roleName(said) }) : t('tb.rv.none'))];
    if (claim && claim.gems !== gems) facts.push(h('p', { class: 'lie' }, t('tb.rv.gems', { n: claim.gems, m: gems })));
    if (claim && bomb && !claim.bomb) facts.push(h('p', { class: 'lie' }, t('tb.rv.bomb')));
    const mark = i ? 700 : 1250;
    beats.push({
      ms: mark + 1850, mark, cls: 'tb-rv-sab', se: [[0, i ? 'tbxHold' : 'tbxHoldLong'], [mark, 'tbxFace']],
      build: () => h('div', { class: 'tb-pass-band' },
        h('div', { class: 'tb-pass-face veiled' }, closeUp(ui, p, calm, 'calm'), closeUp(ui, p, end, 'got')),
        h('div', { class: 'tb-pass-text' }, h('small', { class: 'tb-pass-lead' }, t(i ? 'tb.rv.next' : 'tb.rv.who')),
          h('div', { class: 'tb-rv-open' }, h('h3', null, ui.name(p), h('i', { class: 'tb-pass-tag saboteur' }, t('tb.rv.sab'))), h('div', { class: 'tb-rv-facts' }, ...facts)))),
    });
  });
  if (after) {
    const line: TbLine = { id: s.lines.length, game: r.game, round: before.round, who: after.who, type: 'key', to: after.to, note: after.kind };
    s.lines.push(line);
    const expr = after.kind === 'knew' ? (r.winner === 'explorer' ? 'smirk' : 'wary') : 'surprise';
    preload(after.who, expr);
    beats.push({
      ms: 2100, cls: 'tb-rv-after', se: [[120, 'tbxSpeak']],
      build: () => h('div', { class: 'tb-pass-band' }, h('div', { class: 'tb-pass-face' }, closeUp(ui, after.who, expr, 'only')),
        h('div', { class: 'tb-pass-text' }, h('small', { class: 'tb-pass-lead' }, ui.name(after.who)), h('p', { class: 'tb-rv-say' }, linePick(line)))),
    });
  }
  return beats;
  function linePick(l: TbLine): string { return revealText(ui, l); }
}
let revealText: (ui: MatchUi, l: TbLine) => string = () => '';
/** 発言の文の作り方（画面の側の tbLineText）を渡す。互いに読み込み合わないため */
export function tbSceneText(fn: typeof revealText): void { revealText = fn; }

const HOLD = new Set(['tb-rv-sab', 'tb-rv-after']);
let tokens = 0;
function runBeat(ui: MatchUi, sc: Scene, from: number): void {
  const token = (sc.token = ++tokens), beat = sc.beats[sc.at];
  const alive = () => scenes.get(ui.slot) === sc && sc.token === token;
  const wait = Math.max(0, sc.start - performance.now());
  for (const [at, name] of beat.se) if (at >= from) setTimeout(() => { if (alive()) Sound.se(name); }, wait + at - from);
  // 妨害者の種明かしと周りの一言は、読み終えて押すまで残す（時間で次へ進めない。2026-12-25）
  if (!HOLD.has(beat.cls)) setTimeout(() => { if (alive()) next(ui, sc); }, wait + beat.ms - from);
  if (wait) setTimeout(() => { if (alive()) ui.rerender(); }, wait + 10);
}
function next(ui: MatchUi, sc: Scene): void {
  if (sc.at + 1 < sc.beats.length) { sc.at++; sc.start = performance.now(); runBeat(ui, sc, 0); } else { sc.token = 0; scenes.delete(ui.slot); }
  ui.rerender();
}
/** 幕を始める（delay＝札をめくる動きが終わるまで）。幕の間は制限時間を進めない */
export function tbStartScene(ui: MatchUi, beats: Beat[], delay: number): void {
  const sc: Scene = { beats, at: 0, start: performance.now() + delay, token: 0 };
  scenes.set(ui.slot, sc);
  runBeat(ui, sc, 0);
  tbHoldClock(ui, () => scenes.get(ui.slot) === sc);
}
/** 見せている間は手番の残り時間を減らさない（見せ場の分だけ考える時間が短くならないように） */
export function tbHoldClock(ui: MatchUi, busy: () => boolean): void {
  const s = ui.slot.state as TbState, stage = s.stage, full = ui.slot.stageLeft;
  const iv = setInterval(() => {
    if (!busy() || ui.finished || (ui.slot.state as TbState).stage !== stage) { clearInterval(iv); return; }
    ui.slot.stageLeft = Math.max(ui.slot.stageLeft, full);
  }, 100);
}
/** 幕が残っているか（札をめくっている間も、この後に幕があれば true） */
export const tbSceneOn = (ui: MatchUi): boolean => scenes.has(ui.slot);

/** 今の幕の絵。押すと、溜めの途中なら顔が出る所へ、出た後なら次へ */
export function tbSceneView(ui: MatchUi): HTMLElement | null {
  const sc = scenes.get(ui.slot);
  const now = performance.now();
  if (!sc || now < sc.start) return null;
  const beat = sc.beats[sc.at], elapsed = now - sc.start;
  const el = h('div', { class: `tb-pass ${beat.cls}`, role: 'status', style: `--e:${-Math.round(elapsed)}ms;--mark:${beat.mark ?? 0}ms` }, beat.build(), h('small', { class: 'tb-pass-skip' }, t('tb.pass.skip')));
  el.addEventListener('click', () => {
    if (scenes.get(ui.slot) !== sc) return;
    const at = performance.now() - sc.start;
    if (beat.mark && at < beat.mark) { sc.start = performance.now() - beat.mark; runBeat(ui, sc, beat.mark); ui.rerender(); } else next(ui, sc);
  });
  return el;
}
