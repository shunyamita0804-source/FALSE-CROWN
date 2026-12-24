/**
 * クラウン・インサイトの「流れ」の全画面（2026-12-23 本人「いま何問目の何ラウンドで、次は何か。答えの開示はどこに居ればよいか。
 * 話している途中に開示される。分け合いのチャットが大画面にならず、どうなりそうか分からないまま結果が出る」）。
 *
 * - 答えの開示（revealShow）：3 チームを 1 つずつ。自分のチームは最後に、1 つずつ溜めて開ける。その後に、言った事との食い違いと仲間の反応
 * - 点の分け合い（splitShow）：いまの案・誰が何点・賛成の数・これまでに出た案・チャットを 1 枚に。持ち時間は、この画面が開いてから数える
 * - 次の案内（roundCard）：第○お題・第○ラウンド
 * - 正解の発表（answerShow）：答えを 1 文字ずつ開け、嘘と食い違い、順位の動きまで
 *
 * どれも開いている間は競技の時計が止まる。長い所は、押すと早送りになる。呼び出しと順番は ui/games/cinhall.ts の flow。
 */
import { Sound } from '../../audio/audio';
import { countdownReset, countdownSe } from '../../audio/countdown';
import { buildCtx } from '../../core/runner';
import { rngOf, shortName } from '../../core/state';
import type { GameState } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { tn } from '../../npc/speech';
import { bondOf, CIN, cinTeamOf, cinView, fallbackAlloc, LANES, othersMarks, roundMarks, roundNotes, STAGES, splitNeed, topicCount, topicTruths, type CinMove, type CinRoundMark, type CinState, type CinTeam, type CinView, type TeamId } from '../../matches/cin';
import { face } from '../art';
import { button, closeLayer, fmtTime, h, openLayer, toast, type Layer } from '../dom';
import type { MatchUi } from '../matchui';
import { splitChat } from './cin';
import { hash, laneCls, laneName, splitHowText } from './cinshow';
import './cinflow.css';

const TEAMS: TeamId[] = ['A', 'B', 'C'];
/** 開発版のみ：画面の自動確認で早送りする */
const devFast = () => import.meta.env.VITE_CHANNEL !== 'product' && !!(window as unknown as { __fcCinFast?: boolean }).__fcCinFast;
/** 「次へ」を押さない時に、自動で先へ進むまで（秒） */
const AUTO_REVEAL = 8, AUTO_SPLIT = 7;

/** 開いている全画面（会場の進行が、出ている間は次を出さないため） */
let openCount = 0;
export const flowOpen = () => openCount > 0;

/** 間の取り方。押すと、残りの間を全部つめる */
class Beat {
  fast = devFast();
  private wake: (() => void)[] = [];
  hurry(): void { this.fast = true; for (const f of this.wake.splice(0)) f(); }
  wait(ms: number): Promise<void> {
    return new Promise((res) => {
      if (this.fast) { window.setTimeout(res, 30); return; }
      let iv = 0;
      const end = () => { window.clearTimeout(iv); res(); };
      iv = window.setTimeout(end, ms);
      this.wake.push(end);
    });
  }
}

interface Screen { root: HTMLElement; frame: HTMLElement; beat: Beat; close: () => Promise<void> }
function openScreen(cls: string): Screen {
  const beat = new Beat();
  const frame = h('div', { class: 'cnf-frame' });
  const root = h('div', { class: `overlay cnf ${cls}` }, frame);
  root.addEventListener('click', () => beat.hurry());
  const layer: Layer = openLayer(root, { modal: true, pausesClock: true, name: 'cinFlow', sticky: true, onCancel: () => beat.hurry() });
  openCount++;
  requestAnimationFrame(() => frame.classList.add('in'));
  let closed = false;
  return { root, frame, beat, close: async () => {
    if (closed) return;
    closed = true;
    root.classList.add('out');
    await new Promise((r) => window.setTimeout(r, devFast() ? 20 : 260));
    openCount = Math.max(0, openCount - 1);
    closeLayer(layer);
  } };
}

/** 「次へ」。sec があれば、押さなくても自動で進む（残りの秒を添える） */
function nextButton(label: string, labelIn: string, sec: number | null): { el: HTMLElement; done: Promise<void> } {
  let end: () => void = () => {};
  const done = new Promise<void>((r) => { end = r; });
  const el = button(t(label), () => { window.clearInterval(iv); Sound.se('confirm'); end(); }, { kind: 'primary', cls: 'cnf-next', autofocus: true });
  el.addEventListener('click', (e) => e.stopPropagation());
  let left = devFast() ? 1 : sec ?? 0;
  let iv = 0;
  const auto = sec !== null || devFast();
  if (auto) {
    const span = el.querySelector('span') ?? el;
    const paint = () => { span.textContent = t(labelIn, { n: left }); };
    if (sec !== null) paint();
    iv = window.setInterval(() => {
      if (document.hidden) return;
      left--;
      if (left <= 0) { window.clearInterval(iv); end(); return; }
      if (sec !== null) paint();
    }, devFast() ? 80 : 1000);
  }
  return { el, done };
}

export interface FlowCtx { s: GameState; st: () => CinState; ui: MatchUi }
const nm = (c: FlowCtx, id: CharId) => (id === 'hero' ? t('cin.me') : shortName(c.s, id));

/** 1 人の一言（丸い顔と吹き出し） */
function sayEl(c: FlowCtx, who: NpcId, text: string): HTMLElement {
  return h('div', { class: 'cnf-say' }, face(who, 'cnf-say-face'), h('div', { class: 'cnf-say-b' }, h('small', null, shortName(c.s, who)), h('span', null, text)));
}

// ---------------- 答えの開示 ----------------

/** 見出し（いま何問目の何ラウンドか） */
const roundHead = (q: number, stage: number) => t(stage >= STAGES ? 'cin.rv.headLast' : 'cin.rv.head', { n: q + 1, st: stage });

/**
 * ラウンドの開示。only：自分のチームだけ（締切の前に答えを出し終え、会議室で先に見る時）。
 * seen：自分のチームの結果は先に見た（溜めずに開け、反応も繰り返さない）。
 * 自分のチームは最後。○×の前に間を置く。ほかのチームは○×と点だけ（言葉は、お題の終わりの正解の発表まで出さない）
 */
export async function revealShow(c: FlowCtx, o: { stage: number; only?: boolean; toSplit?: boolean; seen?: boolean }): Promise<void> {
  const S = c.st();
  const mine = S.team.hero as TeamId;
  const order = o.only ? [mine] : [...TEAMS.filter((x) => x !== mine), mine];
  const lanes = cinView(S, 'spectator').lanes;
  const scr = openScreen(`cnf-rv${o.only ? ' solo' : ''}${o.stage >= STAGES ? ' last' : ''}`);
  const { frame, beat } = scr;
  type Row = { el: HTMLElement; mark: HTMLElement; word: HTMLElement; sub: HTMLElement; m: CinRoundMark };
  const cards = new Map<TeamId, { el: HTMLElement; rows: Row[]; sum: HTMLElement; got: number }>();
  for (const x of o.only ? [mine] : TEAMS) {
    const ms = roundMarks(S, x, o.stage);
    const rows = ms.map((m) => {
      const mark = h('i', { class: 'cnf-m' });
      const word = h('span', { class: 'cnf-word' }, '？');
      const sub = h('small', null, '');
      return { m, mark, word, sub, el: h('div', { class: `cnf-lane ${laneCls(m.lane)}` }, h('b', null, laneName(m.lane, lanes[m.lane]?.len ?? 0)), h('div', { class: 'cnf-lane-b' }, word, sub), mark) };
    });
    const sum = h('div', { class: 'cnf-sum' });
    const members = S.teams.find((y) => y.id === x)?.members ?? [];
    cards.set(x, { rows, sum, got: ms.reduce((a, m) => a + (m.k === 'ok' ? m.pts : 0), 0), el: h('div', { class: `cnf-team${x === mine ? ' mine' : ''}` },
      h('div', { class: 'cnf-team-h' }, h('b', null, t('cin.teamTag', { team: x })), x === mine ? h('small', null, t('cin.rv.mine')) : null, h('div', { class: 'cnf-faces' }, members.map((id) => face(id, 'cnf-face')))),
      ...rows.map((r) => r.el), sum) });
  }
  const notes = h('div', { class: 'cnf-notes' });
  const foot = h('div', { class: 'cnf-foot' }, h('span', { class: 'cnf-tap' }, t('cin.flow.tap')));
  frame.append(h('div', { class: 'cnf-head' }, h('small', null, roundHead(S.qi, o.stage)), h('b', null, o.only ? t('cin.rv.titleMine', { team: mine }) : t('cin.rv.title'))),
    h('div', { class: 'cnf-teams' }, [...cards.values()].map((x) => x.el)), notes, foot);
  Sound.se(o.stage >= STAGES ? 'arkcRound' : 'fhxOpen');
  await beat.wait(1300);
  for (const x of order) {
    const card = cards.get(x)!;
    const own = x === mine;
    const slow = own && !o.seen;
    card.el.classList.add('on');
    Sound.se(slow ? 'cgxRoll' : 'cardSlide');
    await beat.wait(slow ? 900 : 420);
    for (const r of card.rows) {
      const { m } = r;
      const plays = m.k === 'ok' || m.k === 'retry' || m.k === 'ng';
      // 自分のチームは、出した言葉を先に見せてから、間を置いて○×
      if (slow && plays) { r.word.textContent = m.text ?? ''; r.el.classList.add('hold'); Sound.se('tick'); await beat.wait(950); r.el.classList.remove('hold'); }
      else if (plays) { Sound.se('tick'); await beat.wait(own ? 160 : 320); }
      const k = !own && !othersMarks() && plays ? 'skip' : m.k;
      r.el.classList.add('open', k);
      r.mark.textContent = k === 'ok' || k === 'prev' ? '○' : k === 'retry' || k === 'ng' ? '×' : '';
      r.word.textContent = own ? m.text ?? t(m.k === 'none' ? 'cin.rv.none' : 'cin.rv.skip') : k === 'ok' || k === 'prev' ? t('cin.rv.hidden') : k === 'retry' || k === 'ng' ? t('cin.rv.hiddenNg') : t(m.k === 'none' ? 'cin.rv.none' : 'cin.rv.skip');
      r.sub.textContent = k === 'ok' ? t('cin.rv.ok', { n: m.pts }) : k === 'prev' ? t('cin.rv.prev') : k === 'retry' ? t('cin.rv.retry') : k === 'ng' ? t('cin.rv.ng') : '';
      if (plays && !beat.fast) Sound.se(k === 'ok' ? (slow ? 'fhxWin' : 'rank') : slow ? 'fhxLose' : 'drop');
      await beat.wait(plays ? (slow ? 750 : 380) : 160);
    }
    card.sum.textContent = card.got ? t('cin.rv.sum', { n: card.got }) : t('cin.rv.sum0');
    card.sum.classList.add('on', card.got ? 'plus' : 'zero');
    if (card.got) Sound.se('chips');
    await beat.wait(own ? 700 : 450);
    if (!own) card.el.classList.remove('on');
  }
  // 言った事との食い違い・手柄
  for (const n of o.seen ? [] : roundNotes(S, mine, o.stage)) {
    const me = n.who === 'hero';
    const text = n.k === 'gaveOk' || n.k === 'gaveNg' ? t(`cin.rv.n${n.k === 'gaveOk' ? 'GaveOk' : 'GaveNg'}`, { name: nm(c, n.who), text: n.text, team: n.team ?? '' })
      : t(`cin.rv.n${n.k === 'doubt' ? 'Doubt' : n.k === 'sure' ? 'Sure' : 'Star'}${me ? 'Me' : ''}`, { name: nm(c, n.who), text: n.text });
    notes.append(h('div', { class: `cnf-note ${n.k}` }, face(n.who, 'cnf-note-face'), h('span', null, text)));
    Sound.se('cardSlide');
    await beat.wait(1500);
  }
  // 仲間の反応（出した答えの数で言い分ける。出していない答えを「外れた」と言わない）
  const my = roundMarks(S, mine, o.stage);
  const ok = my.filter((m) => m.k === 'ok').length, sent = my.filter((m) => m.k === 'ok' || m.k === 'retry' || m.k === 'ng').length;
  const allPrev = my.every((m) => m.k === 'prev');
  const mates = (S.teams.find((x) => x.id === mine)?.members ?? []).filter((x): x is NpcId => x !== 'hero' && !!c.s.actors[x]?.alive).sort((a, b) => hash(`${a}~${S.qi}:${o.stage}`) - hash(`${b}~${S.qi}:${o.stage}`));
  if (!allPrev && !o.seen) {
    const kind = ok >= 2 ? 'good' : ok === 1 ? 'mid' : sent ? 'miss' : 'none';
    // もう探す答えが無いのに「残りも」、次のお題が無いのに「次は」「この調子で」と言わない
    const over = o.stage >= STAGES || S.teams.find((x) => x.id === mine)?.status !== 'solving';
    const lineOf = (i: number) => over && S.qi + 1 >= topicCount(S) && ((kind === 'good' && i === 0) || (kind !== 'good' && kind !== 'miss' && i === 1)) ? `cin.rv.fin.${kind}` : over && kind === 'mid' && i === 1 ? 'cin.rv.midOver' : `cin.rv.${kind}.${i}`;
    // 3 つとも当てたチームは「ほかのもあと少しだった」と言わない（1 人だけ話す）
    const swept = !!S.teams.find((x) => x.id === mine)?.lanes.every((l) => l.status === 'solved');
    for (const [i, who] of mates.slice(0, swept && kind === 'mid' ? 1 : 2).entries()) { notes.append(sayEl(c, who, tn(lineOf(i), who))); await beat.wait(900); }
  }
  const go = nextButton(o.toSplit ? 'cin.flow.toSplit' : 'cin.flow.next', o.toSplit ? 'cin.flow.toSplitIn' : 'cin.flow.nextIn', AUTO_REVEAL);
  foot.replaceChildren(go.el);
  await go.done;
  await scr.close();
}

// ---------------- 次の案内 ----------------

/** 「次は 第○お題・第○ラウンド」。約 3 秒で消える（押すとすぐ） */
export async function roundCard(c: FlowCtx): Promise<void> {
  const S = c.st();
  const last = S.stage >= STAGES;
  const topicNo = Math.min(S.qi + 1, topicCount(S));
  const lastTopic = topicNo >= topicCount(S);
  const tm = cinTeamOf(S, 'hero');
  const v = cinView(S, 'hero');
  const open = tm?.status === 'solving' ? v.lanes.filter((l) => l.status === 'solving') : [];
  const sub = S.stage === 1 ? (v.topic ? t('cin.nx.theme', { name: v.topic }) : '') : tm?.status !== 'solving' ? t('cin.nx.done') : t('cin.nx.hint');
  const scr = openScreen(`cnf-nx${last ? ' last' : ''}`);
  scr.frame.append(
    h('small', { class: 'cnf-nx-cap' }, S.stage === 1 && lastTopic ? t('cin.nx.lastTopic') : t('cin.nx.next')),
    h('div', { class: 'cnf-nx-topic' }, t('cin.nx.topic', { n: topicNo }), h('small', null, t('cin.nx.of', { max: topicCount(S) }))),
    h('div', { class: 'cnf-nx-round' }, t(last ? 'cin.nx.last' : 'cin.nx.round', { st: S.stage })),
    h('div', { class: 'cnf-nx-dots' }, Array.from({ length: STAGES }, (_, i) => h('i', { class: i + 1 < S.stage ? 'past' : i + 1 === S.stage ? 'now' : '' }))),
    h('div', { class: 'cnf-nx-sub' }, h('b', null, sub),
      open.length && open.length < LANES ? h('span', null, t('cin.nx.left', { list: open.map((l) => laneName(l.lane)).join(t('eng.listSep')) })) : null,
      last && open.length ? h('span', { class: 'warn' }, t('cin.nx.lastNote')) : null),
    h('div', { class: 'cnf-nx-foot' }, h('span', null, t('cin.nx.time', { t: fmtTime(c.ui.engine.stage(S).time ?? 0) })), h('span', null, t('cin.nx.where'))));
  Sound.se(last ? 'akcBell' : 'arkcRound');
  await scr.beat.wait(last ? 4200 : 3400);
  await scr.close();
}

// ---------------- 点の分け合い ----------------

/**
 * 点の分け合いの全画面。主人公のチームの NPC の返事は、ここで 1 人ずつ間を空けて出す（出たらすぐ画面に入る）。
 * 持ち時間（splitSeconds）は、この画面が開いてから数える。決まったら、誰が何点かと決まり方を見せて終わる
 */
export async function splitShow(c: FlowCtx): Promise<void> {
  const tm0 = cinTeamOf(c.st(), 'hero');
  if (!tm0 || tm0.status !== 'split' || !tm0.split) return;
  const E = c.ui.engine;
  const slot = c.ui.slot;
  const members = [...tm0.members].sort((a, b) => (a === 'hero' ? -1 : b === 'hero' ? 1 : 0));
  const need = splitNeed(members.length);
  const total = CIN.approved.splitSeconds * 1000;
  let left = total;
  let alloc: Record<string, number> | null = null;
  let editing = false;
  const scr = openScreen('cnf-sp');
  const tm = () => cinTeamOf(c.st(), 'hero')!;
  const sp = () => tm().split!;
  const view = () => E.view(slot.state, 'hero') as CinView;
  const canOffer = () => (sp().offers.hero ?? 0) < CIN.provisional.maxOffersPerSplit;
  const fb = () => fallbackAlloc(tm(), c.st());

  const timer = h('b', { class: 'cnf-sp-time' });
  const gauge = h('i');
  const nowBox = h('div', { class: 'cnf-sp-now' });
  const logBox = h('div', { class: 'cnf-sp-log' });
  const chat = h('div', { class: 'cnf-sp-chat' });
  const ctl = h('div', { class: 'cnf-sp-ctl' });
  scr.frame.append(
    h('div', { class: 'cnf-sp-head' }, h('div', { class: 'cnf-sp-title' }, h('b', null, t('cin.sp.head', { team: tm0.id })), h('strong', null, t('cin.sp.pool', { n: tm0.split.pool }))),
      h('div', { class: 'cnf-sp-rule' }, h('span', null, t('cin.sp.rule', { need })), h('small', null, t('cin.sp.fb', { fb: members.map((m) => `${nm(c, m)} ${fb()[m]}`).join('・') }))),
      h('div', { class: 'cnf-sp-clock' }, timer, h('div', { class: 'cnf-sp-gauge' }, gauge))),
    h('div', { class: 'cnf-sp-body' }, h('div', { class: 'cnf-sp-l' }, nowBox, logBox), h('div', { class: 'cnf-sp-r' }, chat, ctl)));

  const paintTime = () => {
    timer.textContent = String(Math.max(0, Math.ceil(left / 1000)));
    timer.classList.toggle('low', left <= 10_000);
    gauge.style.width = `${Math.max(0, Math.min(1, left / total)) * 100}%`;
  };
  const pips = (yes: number) => h('span', { class: 'cnf-pips' }, members.map((_, i) => h('i', { class: i < yes ? 'on' : '' })));
  const paint = () => {
    const x = sp();
    const o = x.offer;
    const making = editing || !o;
    if (making) {
      alloc ??= { ...fb() };
      const a = alloc;
      const rest = x.pool - members.reduce((n, m) => n + (a[m] ?? 0), 0);
      const set = (f: () => void) => { f(); Sound.se('chip'); paint(); };
      const step = (label: string, on: boolean, f: () => void) => button(label, () => set(f), { kind: 'ghost', small: true, cls: 'cnf-step', disabled: !on });
      const equal = () => fallbackAlloc({ members: tm().members, split: x, adopted: [], cands: [] } as unknown as CinTeam, { priority: c.st().priority, players: c.st().players });
      const greedy = () => { const y = { ...equal() }; let take = Math.min(4, x.pool); for (const m of members.filter((z) => z !== 'hero')) while (take > 0 && y[m] > 0) { y[m]--; y.hero++; take--; break; } return y; };
      nowBox.replaceChildren(
        h('div', { class: 'cnf-sp-cap' }, h('b', null, t('cin.sp.make')), h('span', { class: rest ? 'ng' : 'dim' }, t('cin.sp.left', { n: rest })),
          h('span', { class: 'cnf-presets' }, ...([['cin.split.pEqual', equal], ['cin.split.pAnswer', () => ({ ...fb() })], ['cin.split.pMe', greedy]] as const).map(([k, f]) => button(t(k), () => set(() => { alloc = f(); }), { kind: 'ghost', small: true })))),
        h('div', { class: 'cnf-cols' }, members.map((m) => h('div', { class: `cnf-col${m === 'hero' ? ' me' : ''}` }, face(m, 'cnf-col-face'), h('small', null, nm(c, m)), h('b', { class: 'cnf-col-n' }, String(a[m] ?? 0)),
          h('div', { class: 'cnf-steps' }, step('−', (a[m] ?? 0) > 0, () => { a[m]--; }), step('＋', rest > 0, () => { a[m] = (a[m] ?? 0) + 1; }))))));
    } else {
      const yes = members.filter((m) => x.resp[m] === 'yes').length;
      const base = fb();
      nowBox.replaceChildren(
        h('div', { class: 'cnf-sp-cap' }, face(o.by, 'cnf-cap-face'), h('b', null, o.by === 'hero' ? t('cin.sp.nowMe') : t('cin.sp.now', { name: nm(c, o.by) })), pips(yes), h('span', { class: yes >= need ? 'ok' : 'dim' }, t('cin.sp.yesN', { n: yes, max: members.length }))),
        h('div', { class: 'cnf-cols' }, members.map((m) => {
          const d = (o.alloc[m] ?? 0) - (base[m] ?? 0);
          const r = x.resp[m];
          return h('div', { class: `cnf-col${m === 'hero' ? ' me' : ''} ${r ?? 'wait'}` }, face(m, 'cnf-col-face'), h('small', null, nm(c, m)), h('b', { class: 'cnf-col-n' }, String(o.alloc[m] ?? 0)),
            h('span', { class: `cnf-col-d ${d > 0 ? 'up' : d < 0 ? 'down' : ''}` }, d ? `${d > 0 ? '+' : ''}${d}` : '±0'),
            h('span', { class: `cnf-col-r ${r === 'yes' ? 'ok' : r === 'no' ? 'ng' : ''}` }, r === 'yes' ? (o.by === m ? t('cin.split.proposer') : t('cin.yes')) : r === 'no' ? t('cin.no') : t('cin.split.thinking')));
        })));
    }
    // これまでに出た案：誰が何点・賛成の数。いま話し合っている案が一番上
    const hist = (x.hist ?? []).filter((y) => y.id !== o?.id).sort((a, b) => b.id - a.id);
    const rows = [...(o ? [{ id: o.id, by: o.by, alloc: o.alloc, yes: members.filter((m) => x.resp[m] === 'yes'), cur: true }] : []), ...hist.map((y) => ({ ...y, cur: false }))];
    logBox.replaceChildren(h('div', { class: 'cnf-log-h' }, h('span', null, t('cin.sp.log')), ...members.map((m) => h('span', null, nm(c, m))), h('span', null, t('cin.yes'))),
      ...(rows.length ? rows.map((y) => h('div', { class: `cnf-log-r${y.cur ? ' cur' : ''}${y.yes.length >= need ? ' reach' : ''}` }, h('span', { class: 'who' }, face(y.by, 'cnf-log-face'), nm(c, y.by)), ...members.map((m) => h('b', { class: m === 'hero' ? 'me' : '' }, String(y.alloc[m] ?? 0))),
        h('span', { class: 'yes' }, pips(y.yes.length), y.yes.length >= need ? h('small', null, t('cin.sp.reach')) : null))) : [h('div', { class: 'cnf-log-none' }, t('cin.sp.none'))]));
    const lines = splitChat(view(), c.ui);
    chat.replaceChildren(...lines);
    chat.scrollTop = chat.scrollHeight;
    // 操作
    const send = (mv: CinMove) => { Sound.se('confirm'); editing = false; c.ui.submit(mv); nextAt = Math.min(nextAt, 1200); after(); };
    const bs: HTMLElement[] = [];
    if (x.final) { /* 決まった */ } else if (x.resp.hero) bs.push(h('div', { class: 'cnf-sp-wait' }, t('cin.sp.others')));
    else if (making) {
      bs.push(button(t('cin.split.send'), () => {
        const a = alloc ?? {};
        if (x.pool !== members.reduce((n, m) => n + (a[m] ?? 0), 0)) { toast(t('cin.mustSum'), 'bad'); Sound.se('error'); return; }
        send(x.offer ? { t: 'reject', counter: { ...a } } : { t: 'offer', alloc: { ...a } });
      }, { kind: 'primary' }));
      if (o) bs.push(button(t('common.cancel'), () => { editing = false; Sound.se('back'); paint(); }, { kind: 'ghost' }));
    } else {
      const waitMe = E.pending(slot.state).filter((p) => tm().members.includes(p)).every((p) => p === 'hero');
      if (waitMe) bs.push(h('div', { class: 'cnf-sp-wait you' }, t('cin.sp.you')));
      bs.push(button(t('cin.split.agree'), () => send({ t: 'agree' }), { kind: 'primary' }));
      if (canOffer()) {
        const from = members.filter((m) => m !== 'hero' && (o!.alloc[m] ?? 0) > 0).sort((p, r) => (o!.alloc[r] ?? 0) - (o!.alloc[p] ?? 0))[0];
        bs.push(button(t('cin.split.more'), () => { const a = { ...o!.alloc }; a[from]--; a.hero = (a.hero ?? 0) + 1; send({ t: 'reject', counter: a }); }, { disabled: !from }));
        bs.push(button(t('cin.split.mine'), () => { editing = true; alloc = { ...o!.alloc }; Sound.se('select'); paint(); }));
      }
      bs.push(button(t('cin.split.reject'), () => send({ t: 'reject' }), { kind: 'ghost' }));
    }
    ctl.replaceChildren(...bs);
  };

  let nextAt = 3800;
  let finish: () => void = () => {};
  const settled = new Promise<void>((r) => { finish = r; });
  let wasDone = false;
  const after = () => { if (sp().final && !wasDone) { wasDone = true; window.clearInterval(iv); countdownReset('cinSplit'); finish(); } paint(); };
  const pend = () => E.pending(slot.state).filter((p) => tm().members.includes(p));
  const npcAct = (p: CharId): boolean => {
    let mv = E.ai(E.view(slot.state, p), buildCtx(c.s, p, slot.id, rngOf(c.s))) as CinMove;
    if (!E.validate(slot.state, p, mv)) mv = E.defaultMove(slot.state, p) as CinMove;
    if (!c.ui.npc?.(p, mv)) return false;
    Sound.se(mv.t === 'agree' ? 'chip' : mv.t === 'reject' ? 'drop' : 'cardSlide');
    return true;
  };
  /** 時間切れ：まだの人は、NPC はその場の考えで、主人公は決まりの返事（反対・案が無ければ決まりの分け方の案） */
  const timeUp = () => {
    Sound.se('gong');
    // ラウンドの途中（answer）は、主人公を「手番待ち」に数えない（matches/cin.ts の pendingOf）ので、先に主人公の分を決める。
    // 前はここで何も出さずに終わり、決まらないまま画面が閉じていた（2026-12-24 通しの点検）
    if (!sp().final && !sp().resp.hero) c.ui.submit(E.defaultMove(slot.state, 'hero'));
    for (let i = 0; i < 40 && !sp().final; i++) {
      const p = pend()[0];
      if (!p) break;
      if (p === 'hero') c.ui.submit(E.defaultMove(slot.state, 'hero')); else if (!npcAct(p)) break;
    }
    editing = false;
  };
  const iv = window.setInterval(() => {
    if (document.hidden || !scr.root.isConnected || wasDone) return;
    const dt = devFast() ? 2000 : 200;
    left -= dt;
    countdownSe('cinSplit', left);
    paintTime();
    if (left <= 0) { timeUp(); after(); if (!wasDone) { wasDone = true; window.clearInterval(iv); finish(); } return; }
    nextAt -= dt;
    if (nextAt > 0) return;
    const p = pend().find((x) => x !== 'hero');
    if (!p) return;
    nextAt = 1900 + (hash(`${p}:${sp().nextId}:${c.st().log.length}`) % 4) * 350;
    if (npcAct(p)) after();
  }, 200);
  Sound.se('phase');
  paintTime();
  paint();
  await settled;

  // 決まった：誰が何点か・決まり方・仲間の一言
  const x = sp();
  const fin = x.final;
  if (fin) {
    const how = x.how ?? 'fallback';
    const rec = [...c.st().splits].reverse().find((y) => y.team === tm0.id);
    // 分け合いの間に押した分は数えない（結果は、押した時だけ早送り）
    scr.beat.fast = devFast();
    await scr.beat.wait(500);
    const top = Math.max(...members.map((m) => fin[m] ?? 0));
    const cols = members.map((m) => h('div', { class: `cnf-res-c${m === 'hero' ? ' me' : ''}${(fin[m] ?? 0) === top ? ' top' : ''}` }, face(m, 'cnf-res-face'), h('small', null, nm(c, m)), h('b', null, '0')));
    const foot = h('div', { class: 'cnf-foot' });
    const say = h('div', { class: 'cnf-notes' });
    const card = h('div', { class: 'cnf-res' }, h('div', { class: 'cnf-head' }, h('small', null, splitHowText(how, rec?.by ? nm(c, rec.by) : '', x.yes ?? 0, !!x.late)), h('b', null, t('cin.sp.doneHead'))), h('div', { class: 'cnf-res-cs' }, cols), say, foot);
    scr.frame.append(card);
    Sound.se('cgxRoll');
    const most = Math.max(1, top);
    for (let k = 1; k <= most; k++) {
      cols.forEach((el, i) => { el.querySelector('b')!.textContent = String(Math.min(k, fin[members[i]] ?? 0)); });
      if (k <= 12) Sound.se('chip');
      await scr.beat.wait(90);
    }
    cols.forEach((el, i) => { el.querySelector('b')!.textContent = `+${fin[members[i]] ?? 0}`; el.classList.add('done'); });
    Sound.se((fin.hero ?? 0) >= top ? 'fhxWin' : 'cgxLand');
    await scr.beat.wait(700);
    const fair = x.pool / members.length;
    const mate = members.filter((m): m is NpcId => m !== 'hero').sort((a, b) => Math.abs((fin[b] ?? 0) - fair) - Math.abs((fin[a] ?? 0) - fair) || hash(a) - hash(b))[0];
    if (mate) say.append(sayEl(c, mate, tn(`cin.sp.${(fin[mate] ?? 0) >= fair + 1.5 ? 'more' : (fin[mate] ?? 0) <= fair - 1.5 ? 'less' : 'fair'}.0`, mate)));
    const go = nextButton('cin.flow.next', 'cin.flow.nextIn', AUTO_SPLIT);
    foot.append(go.el);
    await go.done;
  }
  await scr.close();
}

// ---------------- 正解の発表 ----------------

const ranksOf = (ids: CharId[], pts: (id: CharId) => number) => new Map(ids.map((id) => [id, 1 + ids.filter((x) => pts(x) > pts(id)).length]));

/** お題の終わり：3 つの答えを 1 文字ずつ開ける → 言った事と本当の事 → 順位の動き。戻り値：先へ進む（true）／画面に残って見直す（false） */
export async function answerShow(c: FlowCtx): Promise<boolean> {
  const S = c.st();
  const mine = S.team.hero as TeamId | undefined;
  if (!mine) return false;
  const qi = S.qi;
  const last = qi + 1 >= topicCount(S);
  const scr = openScreen(`cnf-an${last ? ' last' : ''}`);
  const { frame, beat } = scr;
  const head = h('div', { class: 'cnf-head' }, h('small', null, cinView(S, 'hero').topic ? t('cin.nx.theme', { name: cinView(S, 'hero').topic! }) : ''), h('b', null, t(last ? 'cin.an.headLast' : 'cin.an.head', { n: qi + 1 })));
  const body = h('div', { class: 'cnf-an-body' });
  const foot = h('div', { class: 'cnf-foot' }, h('span', { class: 'cnf-tap' }, t('cin.flow.tap')));
  frame.append(head, body, foot);
  Sound.se(last ? 'akcBell' : 'fhxOpen');
  await beat.wait(1200);
  // 1) 3 つの答え
  for (let l = 0; l < LANES; l++) {
    const word = [...(cinView(S, 'hero', l).answer ?? '')];
    const tiles = word.map(() => h('span', { class: 'cnf-tile' }));
    const won = TEAMS.filter((x) => S.teams.find((y) => y.id === x)?.lanes[l]?.status === 'solved');
    const marks = h('div', { class: 'cnf-an-marks' }, TEAMS.map((x) => {
      const L = S.teams.find((y) => y.id === x)?.lanes[l];
      return h('span', { class: `cnf-an-mk ${L?.status === 'solved' ? 'ok' : 'ng'}${x === mine ? ' mine' : ''}` }, h('b', null, x), h('i', null, L?.status === 'solved' ? '○' : '×'), h('small', null, L?.status === 'solved' ? t('cin.rv.ok', { n: L.pts }) : ''));
    }));
    const note = h('div', { class: 'cnf-an-note' });
    const row = h('div', { class: `cnf-an-row ${laneCls(l)}` }, h('b', { class: 'cnf-an-l' }, laneName(l)), h('div', { class: 'cnf-an-w' }, h('div', { class: 'cnf-tiles' }, tiles), note), marks);
    body.append(row);
    await beat.wait(500);
    for (const [i, ch] of word.entries()) {
      // 最後の 1 文字の前だけ、間を置く
      if (i === word.length - 1) { if (!beat.fast) Sound.se('fhxRoll'); await beat.wait(800); }
      tiles[i].textContent = ch;
      tiles[i].classList.add('on');
      if (!beat.fast) Sound.se(i === word.length - 1 ? 'fhxFlip' : 'tick');
      await beat.wait(170);
    }
    row.classList.add('open');
    const L = S.teams.find((x) => x.id === mine)!;
    const ad = L.adopted.find((a) => a.lane === l && a.ok);
    const by = ad ? L.cands.find((x) => x.id === ad.cid)?.by : undefined;
    note.textContent = by ? t(by === 'hero' ? 'cin.an.byMe' : 'cin.an.by', { text: ad!.text ?? '', name: nm(c, by) }) : !won.length ? t('cin.an.nobody') : won.length === 1 ? t('cin.an.only', { team: won[0] }) : '';
    if (!beat.fast) Sound.se(L.lanes[l]?.status === 'solved' ? 'fhxWin' : 'drop');
    marks.classList.add('on');
    await beat.wait(1300);
  }
  const step = async () => { const go = nextButton('cin.flow.next', 'cin.flow.nextIn', null); foot.replaceChildren(go.el); await go.done; beat.fast = devFast(); foot.replaceChildren(h('span', { class: 'cnf-tap' }, t('cin.flow.tap'))); };
  await step();

  // 2) 言った事と、本当の事（自分のチームの報告・自分が教わった物）と、組んだ相手との信用の動き
  const truths = topicTruths(S);
  const bonds = (S.bondLog ?? []).filter((x) => x.q === qi && (x.by === 'hero' || x.other === 'hero') && x.why !== 'met' && x.why !== 'letter');
  if (truths.length || bonds.length) {
    body.replaceChildren();
    body.className = 'cnf-an-body truths';
    head.querySelector('b')!.textContent = t('cin.an.x');
    Sound.se('phase');
    await beat.wait(500);
    for (const x of truths) {
      const good = x.k === 'tipOk';
      const el = h('div', { class: `cnf-truth ${good ? 'ok' : 'ng'}` }, face(x.who, 'cnf-truth-face'), h('span', null, t(`cin.an.${x.k}`, { name: nm(c, x.who), text: x.text })), h('i', null, good ? '○' : '×'));
      body.append(el);
      Sound.se('cardSlide');
      await beat.wait(650);
      el.classList.add('open');
      if (!beat.fast) Sound.se(good ? 'rank' : 'fhxLose');
      await beat.wait(850);
    }
    const liar = truths.find((x) => x.k === 'liar' || x.k === 'liarMe');
    if (liar) {
      const mates = (S.teams.find((x) => x.id === mine)?.members ?? []).filter((x): x is NpcId => x !== 'hero' && x !== liar.who && !!c.s.actors[x]?.alive);
      const angry = mates[hash(`angry:${qi}`) % Math.max(1, mates.length)];
      const says = h('div', { class: 'cnf-notes' });
      body.append(says);
      if (angry) { says.append(sayEl(c, angry, tn('cin.an.angry.0', angry))); await beat.wait(1100); }
      if (liar.who !== 'hero') { says.append(sayEl(c, liar.who as NpcId, tn('cin.an.caught.0', liar.who))); await beat.wait(900); }
    }
    if (bonds.length) {
      const list = bonds.slice(0, 4).map((e) => {
        const o = (e.by === 'hero' ? e.other : e.by) as CharId;
        return h('div', { class: `cnf-bond ${e.d > 0 ? 'up' : 'down'}` }, face(o, 'cnf-note-face'), h('span', null, t('cin.bond.toast', { name: nm(c, o), d: e.d > 0 ? `▲${e.d}` : `▼${-e.d}`, why: t(`cin.bond.why.${e.why}${e.by === 'hero' ? 'Me' : ''}`), v: bondOf(S, 'hero', o) })));
      });
      body.append(h('div', { class: 'cnf-bonds' }, list));
      Sound.se('notice');
      await beat.wait(700);
    }
    await step();
  }

  // 3) 順位の動き（このお題で入った点を足す前と後）
  const gain = (id: CharId) => S.splits.filter((x) => x.q === qi).reduce((n, x) => n + (x.alloc[id] ?? 0), 0);
  const now = (id: CharId) => S.pts[id] ?? 0;
  const before = ranksOf(S.players, (id) => now(id) - gain(id)), aft = ranksOf(S.players, now);
  const ids = [...S.players].sort((a, b) => now(b) - now(a) || (a === 'hero' ? -1 : b === 'hero' ? 1 : 0));
  body.replaceChildren();
  body.className = 'cnf-an-body ranks';
  head.querySelector('b')!.textContent = t(last ? 'cin.an.rankLast' : 'cin.an.rank');
  const rows = ids.map((id) => {
    const d = qi > 0 ? before.get(id)! - aft.get(id)! : 0;
    const tm = S.team[id] as TeamId;
    return h('div', { class: `cnf-rk${id === 'hero' ? ' me' : ''}${tm === mine ? ' mate' : ''}${aft.get(id) === 1 ? ' first' : ''}` },
      h('b', { class: 'n' }, String(aft.get(id))), face(id, 'cnf-rk-face'), h('span', { class: 'nm' }, nm(c, id)), h('small', { class: 'tm' }, tm ?? ''),
      h('span', { class: 'g' }, gain(id) ? `+${gain(id)}` : ''), h('b', { class: 'p' }, String(now(id))),
      h('span', { class: `d ${d > 0 ? 'up' : d < 0 ? 'down' : ''}` }, qi > 0 ? t(d > 0 ? 'cin.an.up' : d < 0 ? 'cin.an.down' : 'cin.an.same', { n: Math.abs(d) }) : ''));
  });
  body.append(h('div', { class: 'cnf-rks' }, rows));
  // 下の順位から 1 人ずつ。上位 3 人は間を置く
  for (let i = rows.length - 1; i >= 0; i--) {
    if (i < 3) await beat.wait(420);
    rows[i].classList.add('on');
    if (!beat.fast || i === 0) Sound.se(i === 0 ? 'rankTop' : i < 3 ? 'rank' : 'cardSlide');
    await beat.wait(i < 3 ? 420 : 130);
  }
  const go = nextButton(last ? 'cin.an.toEnd' : 'cin.an.toBreak', 'cin.flow.nextIn', null);
  let stay: () => void = () => {};
  const review = new Promise<boolean>((r) => { stay = () => r(false); });
  const back = button(t('cin.an.review'), () => { Sound.se('select'); stay(); }, { kind: 'ghost', cls: 'cnf-review' });
  back.addEventListener('click', (e) => e.stopPropagation());
  foot.replaceChildren(back, go.el);
  const on = await Promise.race([go.done.then(() => true), review]);
  await scr.close();
  return on;
}
