/**
 * クラウン・ゲートの説明（音声付き。2026-11-29 本人の指摘で作り直し）。
 * - 声は本人納品の 1 本を台本の 8 段落に分けたもの（public/assets/audio/voice/gm/cg/01〜08、字幕は data/tutorial_voice.json）。
 *   声が無い・音声 OFF の時も、字幕と図だけで進められる（ui/voicetut.ts）。
 * - 段階：題 → ①門を 1 つ選ぶ → ②赤・青の定員 → ③白 → 相談と約束 → ④締切と一斉公開 → ⑤⑥ラウンドごとの条件・合計と同点 → 練習。
 *   声の 7 段落目が「ラウンドごとに変わる」と「合計と同点」を続けて話すので、⑤と⑥は 1 画面にして、声に合わせて順に光らせる。
 * - 例はその日の人数・第 1 ラウンドの条件（2026-12-11 から。DAY3 の 10 人なら定員も 10 人の値。赤は定員＋1 で全員 0 点、青は定員ちょうど、残りは白）。顔が門へ動き、得点が出る。
 * - 話し合いの段階は、考える・動く時間の行動（行き先を聞く／組む／会議室へ行こう）と、受付室の大画面で門を押すことを見せる（声 05 はそのまま、図だけ 2026-12-11・12-16 に作り直し）。
 * - 図は決まった大きさ（1080×470）の中に、門の札・人数と結果・顔を別々の場所に置く（重ねない）。画面が狭ければ全体を縮める。
 * - 最後は成績に関係しない練習：門を押す → 選び直す → 確定 → 一斉公開。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { gateName } from '../core/day1proto';
import { ALL_IDS } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { CG_CONF, GATES, capFor, capOf, durText, ptsOf, type Gate, type RoundConf } from '../matches/cg';
import { day12, emblem, face } from './art';
import { button, h } from './dom';
import './games/cgreveal.css';
import { matchSub } from './slidekit';
import { focus as vtFocus, type TutCtx, type VoicedGuide } from './voicetut';

/** 説明の段階で目立たせる（指の絵は出さない。指は操作を求める練習だけ） */
const focus = (root: ParentNode, sel: string | null) => vtFocus(root, sel, 'cgv-hl');

const W = 1080;
const COL = 340;
const GAP = 30;
const FACE = 56;
const colX = (i: number) => i * (COL + GAP);
const POOL_Y = 392;

/** 門の札・人数と結果の行・顔の置き場を持つ図。顔は place で門へ動く */
class GateStage {
  readonly el: HTMLElement;
  private faces = new Map<string, HTMLElement>();
  private badges = new Map<string, HTMLElement>();
  private at = new Map<string, Gate | null>();
  private result: Record<Gate, HTMLElement>;
  readonly heads: Record<Gate, HTMLElement>;
  private banner: HTMLElement;

  constructor(private conf: RoundConf, private ids: string[], opts: { onPick?: (g: Gate) => void; poolW?: number } = {}) {
    this.el = h('div', { class: 'cgv-stage', style: `width:${W}px;height:470px` });
    this.heads = {} as Record<Gate, HTMLElement>;
    this.result = {} as Record<Gate, HTMLElement>;
    GATES.forEach((g, i) => {
      const cap = capOf(conf, g);
      const head = h(opts.onPick ? 'button' : 'div', { class: `cgv-head g-${g}`, type: opts.onPick ? 'button' : undefined, 'data-gate': g, style: `left:${colX(i)}px;width:${COL}px` },
        h('b', { class: 'cgv-name' }, t('vt.cg.gateName', { gate: gateName(g) })),
        h('div', { class: 'cgv-nums' },
          h('span', null, h('small', null, t('cg.cap')), h('em', null, cap === Infinity ? t('vt.cg.noCap') : t('cg.capN', { n: cap }))),
          h('span', null, h('small', null, t('vt.cg.each')), h('em', null, String(ptsOf(conf, g))), h('small', null, t('cg.ptsUnit')))));
      if (opts.onPick) head.addEventListener('click', () => opts.onPick!(g));
      this.heads[g] = head;
      this.result[g] = h('div', { class: `cgv-result g-${g}`, style: `left:${colX(i)}px;width:${COL}px` });
      this.el.append(head, this.result[g], h('div', { class: `cgv-zone g-${g}`, style: `left:${colX(i)}px;width:${COL}px` }));
    });
    this.banner = h('div', { class: 'cgv-banner', style: `top:${POOL_Y}px` });
    this.el.append(this.banner);
    for (const id of ids) {
      const badge = h('b', { class: 'cgv-badge' });
      const el = h('div', { class: `cgv-face${id === 'hero' ? ' me' : ''}` }, face(id), badge);
      this.faces.set(id, el);
      this.badges.set(id, badge);
      this.el.append(el);
    }
    this.reset(opts.poolW);
  }

  /** 全員を下の列へ戻し、結果を消す */
  reset(poolW = W): void {
    for (const id of this.ids) this.at.set(id, null);
    for (const g of GATES) { this.result[g].textContent = ''; this.result[g].className = `cgv-result g-${g}`; this.heads[g].classList.remove('over'); }
    this.banner.textContent = '';
    this.banner.classList.remove('on');
    for (const b of this.badges.values()) { b.textContent = ''; b.className = 'cgv-badge'; }
    this.layout(poolW);
  }

  place(id: string, g: Gate | null): void { this.at.set(id, g); this.layout(); }
  placeMany(list: string[], g: Gate): void { for (const id of list) this.at.set(id, g); this.layout(); }
  count(g: Gate): number { return [...this.at.values()].filter((x) => x === g).length; }

  /** 門の人数と結果（定員超過は全員 0 点）を出し、顔に得点を付ける */
  settle(g: Gate): void {
    const n = this.count(g);
    const cap = capOf(this.conf, g);
    const over = n > cap;
    const pts = over ? 0 : ptsOf(this.conf, g);
    this.result[g].textContent = cap === Infinity
      ? t('vt.cg.resNoCap', { n, pts })
      : over ? t('vt.cg.resOver', { n, cap }) : t('vt.cg.resOk', { n, cap, pts });
    this.result[g].classList.add('on');
    this.result[g].classList.toggle('over', over);
    this.heads[g].classList.toggle('over', over);
    for (const [id, at] of this.at) if (at === g) { const b = this.badges.get(id)!; b.textContent = over ? '0' : `+${pts}`; b.className = `cgv-badge on${over ? ' zero' : ''}`; }
  }

  /** 下の列に顔が並び、結果の行が空いている時は、札を結果の行へ上げて顔に重ねない（12-21 例の札が顔を隠していた） */
  say(text: string): void {
    this.banner.textContent = text;
    this.banner.classList.toggle('on', !!text);
    const poolBusy = [...this.at.values()].some((x) => x === null);
    const resultFree = GATES.every((g) => !this.result[g].classList.contains('on'));
    this.banner.style.top = `${poolBusy && resultFree ? 154 : POOL_Y}px`;
  }

  private poolW = W;
  private layout(poolW = this.poolW): void {
    this.poolW = poolW;
    const pool = this.ids.filter((id) => this.at.get(id) === null);
    const step = Math.min(84, poolW / Math.max(1, pool.length));
    const x0 = (poolW - step * pool.length) / 2;
    pool.forEach((id, i) => this.move(id, x0 + i * step + (step - FACE) / 2, POOL_Y));
    GATES.forEach((g, gi) => {
      const list = this.ids.filter((id) => this.at.get(id) === g);
      list.forEach((id, i) => {
        const row = Math.floor(i / 5), col = i % 5;
        const inRow = Math.min(5, list.length - row * 5);
        const left = colX(gi) + (COL - inRow * 64) / 2 + col * 64 + 4;
        this.move(id, left, 222 + row * 72);
      });
    });
  }

  private move(id: string, x: number, y: number): void {
    const el = this.faces.get(id)!;
    el.style.transform = `translate(${x}px, ${y}px)`;
  }
}

/** 例の人数（その日の参加者。DAY3 は 10 人。足りなければ全員から 12 人まで） */
function twelve(ctx: TutCtx): string[] {
  const base = (ctx.players?.length ? ctx.players : ALL_IDS) as string[];
  const list = base.includes('hero') ? ['hero', ...base.filter((x) => x !== 'hero')] : [...base];
  if (ctx.players?.length) return list;
  for (const id of ALL_IDS) if (list.length < 12 && !list.includes(id)) list.push(id);
  return list.slice(0, 12);
}

/** その日の人数での第 1 ラウンドの条件（定員は matches/cg.ts の capFor で人数に合わせる。DAY1 の 12 人の表のままにしない） */
function roundOne(n: number): RoundConf {
  const r = CG_CONF.rounds[0] as RoundConf;
  return { red: { ...r.red, cap: capFor(r.red.cap, n) }, blue: { ...r.blue, cap: capFor(r.blue.cap, n) }, white: r.white };
}

/** 第 1 ラウンドの例の割り振り：赤は定員＋1（全員 0 点）、青は定員ちょうど（主人公は青）、残りは白 */
function example(ids: string[], c: RoundConf): Record<Gate, string[]> {
  const others = ids.filter((x) => x !== 'hero');
  const hero = ids.includes('hero') ? ['hero'] : [];
  const nRed = Math.min(c.red.cap + 1, Math.max(0, ids.length - 2));
  const nBlue = Math.max(1, Math.min(c.blue.cap, ids.length - nRed - 1));
  const blue = [...hero, ...others.slice(0, nBlue - hero.length)];
  const rest = others.slice(nBlue - hero.length);
  return { red: rest.slice(0, nRed), blue, white: rest.slice(nRed) };
}

export function cgVoiced(ctx: TutCtx = {}): VoicedGuide {
  const ids = twelve(ctx);
  const c0 = roundOne(ids.length);
  const ex = example(ids, c0);
  const summary = () => t('vt.cg.summary', { r: ex.red.length, b: ex.blue.length, bp: ptsOf(c0, 'blue'), w: ex.white.length, wp: ptsOf(c0, 'white') });
  const stage = () => new GateStage(c0, ids);
  return {
    get name() { return t('eng.cg.name'); },
    bg: 'cg',
    steps: [
      {
        id: 'title', title: t('vt.cg.title'),
        build: () => ({ el: h('div', { class: 'vt-titlecard sl-title' }, emblem('cg', 'sl-title-emblem'), h('small', null, `DAY ${G.state?.day ?? 1}  CROWN MATCH`), h('b', null, t('eng.cg.name')), getLang() === 'ja' ? h('span', null, 'CROWN GATE') : null, h('span', { class: 'sl-sub' }, matchSub('cg'))) }),
      },
      {
        // ① 門を 1 つ選び、得点を競う
        id: 'choose', title: t('vt.cg.tChoose'),
        build: () => {
          const st = stage();
          return { el: st.el, cues: [{ at: 0, run: () => { st.reset(); st.say(t('vt.cg.twelve', { n: ids.length })); focus(st.el, '.cgv-head'); } }] };
        },
      },
      {
        // ② 赤・青は定員以内なら得点、超えるとその門の全員が 0 点（青 5 人 → 各 2 点、赤 4 人 → 全員 0 点）
        id: 'capacity', title: t('vt.cg.tCap'),
        build: () => {
          const st = stage();
          return {
            el: st.el,
            cues: [
              { at: 0, run: () => { st.reset(); focus(st.el, '.cgv-head.g-red, .cgv-head.g-blue'); } },
              { at: 0.22, run: () => { st.placeMany(ex.blue, 'blue'); focus(st.el, '.cgv-head.g-blue'); } },
              { at: 0.4, run: () => st.settle('blue') },
              { at: 0.62, run: () => { st.placeMany(ex.red, 'red'); focus(st.el, '.cgv-head.g-red'); } },
              { at: 0.8, run: () => { st.settle('red'); Sound.se('error'); } },
            ],
          };
        },
      },
      {
        // ③ 白は定員なし。少ない点を確実に（白 3 人 → 各 1 点）。最後に 12 人の結果をまとめる
        id: 'white', title: t('vt.cg.tWhite'),
        build: () => {
          const st = stage();
          return {
            el: st.el,
            cues: [
              { at: 0, run: () => { st.reset(); st.placeMany(ex.red, 'red'); st.placeMany(ex.blue, 'blue'); st.settle('red'); st.settle('blue'); focus(st.el, '.cgv-head.g-white'); } },
              { at: 0.08, run: () => st.placeMany(ex.white, 'white') },
              { at: 0.42, run: () => st.settle('white') },
              { at: 0.75, run: () => { st.say(summary()); focus(st.el, '.cgv-banner'); } },
            ],
          };
        },
      },
      {
        // 開始までの話し合い（声 05 は 2026-11-29 本人の録り直し）：協力も駆け引きも自由。約束は守られるとは限らない。最後は自分で選ぶ
        id: 'talk', title: t('vt.cg.tTalk'),
        build: () => {
          // 「組む」の札は 'coop'（'team' は共通の事実札の印 .tg-fact[data-f="team"]::before が左上に重なって出た。2026-12-21）
          // 考える・動く時間にできる 3 つ（2026-12-11 本人の形）：行き先を聞く／組む／組んだ相手と会議。下に「約束は守られるとは限らない・最後は自分」
          const act = (k: string, ic: string, big: string, small: string) => h('div', { class: 'tg-fact cgv-fact cgv-act', 'data-f': k }, day12(ic, 'cgv-act-ic'), h('b', null, big), h('small', null, small));
          const el = h('div', { class: 'col cgv-talkfig' },
            h('div', { class: 'cgv-time', 'data-f': 'talk' }, h('b', null, t('vt.cg.startIn', { t: durText(CG_CONF.consultSec) })), h('small', null, t('vt.cg.fTalk'))),
            h('div', { class: 'tg-facts vt-facts cgv-facts' },
              act('ask', 'cmd_gate_ask', t('vt.cg.aAsk'), t('vt.cg.aAskNote')),
              act('coop', 'cmd_gate_coop', t('vt.cg.aTeam'), t('vt.cg.aTeamNote')),
              act('meet', 'cmd_gate_request', t('vt.cg.aMeet'), t('vt.cg.aMeetNote')),
              // 門は受付室の大画面で押す（2026-12-16 本人：最初の端末の受け取りは無くした）
              act('pick', 'gate_ball_red_normal', t('vt.cg.aPick'), t('vt.cg.aPickNote'))),
            h('div', { class: 'cgv-warn', 'data-f': 'promise' }, h('b', null, t('vt.cg.fPromise')), h('span', null, t('vt.cg.fSelf'))));
          return { el, cues: [{ at: 0.02, run: () => focus(el, '[data-f="talk"]') }, { at: 0.18, run: () => focus(el, '[data-f="ask"], [data-f="coop"], [data-f="meet"]') }, { at: 0.42, run: () => focus(el, '[data-f="pick"]') }, { at: 0.55, run: () => focus(el, '[data-f="promise"]') }] };
        },
      },
      {
        // ④ 締切まで変えられる → 締切 → 全員の選択を一斉公開
        id: 'reveal', title: t('vt.cg.tReveal'),
        build: () => {
          const st = new GateStage(c0, ids);
          const flow = h('div', { class: 'cgv-flow' },
            h('div', { class: 'cgv-step', 'data-f': 'change' }, h('b', null, t('vt.cg.fChange')), h('small', null, t('vt.cg.fChangeNote'))),
            h('span', { class: 'tg-arrow' }, '→'),
            h('div', { class: 'cgv-step', 'data-f': 'close' }, h('b', null, t('vt.cg.fClose')), h('small', null, t('vt.cg.fCloseNote'))),
            h('span', { class: 'tg-arrow' }, '→'),
            h('div', { class: 'cgv-step', 'data-f': 'open' }, h('b', null, t('vt.cg.fOpen')), h('small', null, t('vt.cg.fOpenNote'))));
          st.el.classList.add('short');
          const el = h('div', { class: 'col cgv-revealfig' }, flow, st.el);
          return {
            el,
            cues: [
              { at: 0, run: () => { st.reset(); focus(el, '[data-f="change"]'); } },
              { at: 0.43, run: () => focus(el, '[data-f="close"]') },
              { at: 0.62, run: () => { focus(el, '[data-f="open"]'); for (const g of GATES) st.placeMany(ex[g], g); } },
              { at: 0.85, run: () => { for (const g of GATES) st.settle(g); } },
            ],
          };
        },
      },
      {
        // ⑤ ラウンドごとに定員と得点が変わる ⑥ 5 ラウンドの合計で順位、同点はアセンブルの優先順位
        id: 'rounds', title: t('vt.cg.tRounds'),
        build: () => {
          // 表はその日の人数に合わせた定員（matches/cg.ts の capFor。DAY3 の 10 人など）
          const n = G.state ? Object.values(G.state.actors).filter((a) => a.alive).length : 12;
          const rows = (CG_CONF.rounds as RoundConf[]).map((r) => ({ red: { ...r.red, cap: capFor(r.red.cap, n) }, blue: { ...r.blue, cap: capFor(r.blue.cap, n) }, white: r.white }));
          const table = h('table', { class: 'cgv-table', 'data-f': 'table' },
            h('tr', null, h('th', null, ''), rows.map((_, i) => h('th', null, t('vt.cg.roundN', { n: i + 1 })))),
            GATES.map((g) => h('tr', { class: `g-${g}` }, h('th', null, t('vt.cg.gateName', { gate: gateName(g) })),
              rows.map((r) => h('td', null, capOf(r, g) === Infinity ? t('vt.cg.cellNoCap', { p: ptsOf(r, g) }) : t('vt.cg.cell', { c: capOf(r, g), p: ptsOf(r, g) }))))));
          const prio = G.state?.tiePriority;
          const mine = prio ? prio.indexOf('hero') + 1 : 0;
          const tie = h('div', { class: 'tg-facts vt-facts cgv-facts', 'data-f': 'tie' },
            h('div', { class: 'tg-fact' }, h('b', null, `${rows.length}`), h('small', null, t('vt.cg.fTotal'))),
            h('div', { class: 'tg-fact' }, h('b', null, '＝'), h('small', null, mine > 0 ? t('vt.cg.fTieMine', { n: mine }) : t('vt.cg.fTie'))));
          const el = h('div', { class: 'col cgv-roundsfig' }, table, tie);
          return { el, cues: [{ at: 0.02, run: () => focus(el, '[data-f="table"]') }, { at: 0.38, run: () => focus(el, '[data-f="tie"]') }] };
        },
      },
      {
        // 練習：門を押す → 選び直す → 確定 → 一斉公開（成績に関係しない）
        id: 'practice', title: t('vt.cg.tPractice'),
        build: () => {
          let done: () => void = () => undefined;
          const task = new Promise<void>((res) => { done = res; });
          let pick: Gate | null = null;
          let first: Gate | null = null;
          let changed = false;
          let locked = false;
          const npcs = ids.filter((x) => x !== 'hero');
          // ほかの人の選択（練習用に決めておく）：赤と青は定員より 1 人少なく、残りは白。どの門を選んでも定員は超えない
          const nr = Math.max(0, c0.red.cap - 1), nb = Math.max(0, c0.blue.cap - 1);
          const plan: Record<Gate, string[]> = { red: npcs.slice(0, nr), blue: npcs.slice(nr, nr + nb), white: npcs.slice(nr + nb) };
          const st = new GateStage(c0, ids, { onPick: (g) => choose(g), poolW: 840 });
          const confirm = button(t('vt.cg.confirm'), () => lock(), { kind: 'primary', disabled: true, cls: 'cgv-confirm' });
          st.el.append(confirm);
          st.el.classList.add('practice');
          const promptEl = () => st.el.closest('.vt')?.querySelector('.vt-prompt') ?? null;
          const say = (k: string) => promptEl()?.replaceChildren(t(k));
          const choose = (g: Gate) => {
            if (locked) return;
            Sound.se('chip');
            if (first && g !== first) changed = true;
            first ??= g;
            pick = g;
            st.place('hero', g);
            for (const x of GATES) st.heads[x].classList.toggle('picked', x === g);
            if (changed) { confirm.disabled = false; say('vt.cg.doConfirm'); vtFocus(st.el, '.cgv-confirm'); }
            else { say('vt.cg.doChange'); vtFocus(st.el, `.cgv-head:not(.g-${g})`); }
          };
          const lock = () => {
            if (locked || !pick || !changed) return;
            locked = true;
            confirm.disabled = true;
            confirm.style.visibility = 'hidden';
            Sound.se('confirm');
            st.say(t('vt.cg.closed'));
            vtFocus(st.el, null);
            setTimeout(() => {
              for (const g of GATES) st.placeMany(plan[g], g);
              setTimeout(() => {
                for (const g of GATES) st.settle(g);
                const c = capOf(c0, pick!);
                const n = st.count(pick!);
                st.say(t(n > c ? 'vt.cg.youZero' : 'vt.cg.youGot', { gate: gateName(pick!), pts: n > c ? 0 : ptsOf(c0, pick!) }));
                Sound.se('result');
                setTimeout(done, 1600);
              }, 900);
            }, 600);
          };
          return {
            el: st.el, task, final: true, prompt: t('vt.cg.doPick'),
            cues: [{ at: 0, run: () => { if (!pick) vtFocus(st.el, '.cgv-head'); } }],
          };
        },
      },
    ],
  };
}

