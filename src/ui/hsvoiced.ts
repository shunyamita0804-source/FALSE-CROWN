/**
 * クラウン・ハイストの説明（音声付きの説明の仕組み ui/voicetut.ts。クラウン・ゲートの cgvoiced.ts と同じ水準）。
 * - 声は未収録。台本と字幕は data/tutorial_voice.json の matches.hs（声の置き場 audio/voice/gm/hs/）。
 *   収録を置けば、そのまま声に合わせて図が動く（今は字幕の長さから見積もった時間で動く）。
 * - 段階：題 → 陣営 → 模型（区域・金庫・搬出口）→ 侵入の手（移動・開錠・取る・搬出の実演）→ 警備の手（捜索・捕獲の実演）
 *   → 同時に秘密に決める・運んでいるかは同じ区域だけ → 仲間との相談と見返り（1 点・ピース）→ 点と順位 → 練習。
 * - 図は本番と同じ盤面（ui/games/hs.ts の heistBoard）を、説明用に作った盤の状態で描く。顔は大会の参加者。
 * - 人数で数が変わる所（陣営の人数・勝ちの搬出数・点）はエンジンの値から作る。台本は 12 人（DAY1）用で、合わない人数の時は字幕を差し替える。
 * - 最後は成績に関係しない練習：侵入側として、開錠 → 取る → 搬出口まで運ぶ。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { shortName } from '../core/state';
import { zoneName } from '../core/heist_social';
import { ALL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { HS, HS_TURNS, LOOT_TOTAL, rulesFor, sizeOf, viewOf, type HsState, type HsView, type Zone } from '../matches/hs';
import { Rng } from '../core/rng';
import { button, h } from './dom';
import { heistBoard } from './games/hs';
import type { MatchUi } from './matchui';
import { focus as vtFocus, type TutCtx, type VoicedGuide } from './voicetut';

const focus = (root: ParentNode, sel: string | null) => vtFocus(root, sel, 'hsv-hl');

/** 説明に出す人（大会の参加者。足りなければ全員から）。主人公を先頭に */
function cast(ctx: TutCtx): CharId[] {
  const base = (ctx.players?.length ? ctx.players : ALL_IDS) as CharId[];
  const list: CharId[] = base.includes('hero') ? ['hero', ...base.filter((x) => x !== 'hero')] : [...base];
  const n = sizeOf(list.length) ? list.length : 12;
  for (const id of ALL_IDS) if (list.length < n && !list.includes(id)) list.push(id);
  return list.slice(0, n);
}

/** 名前だけを使う、盤面の部品向けの最小の窓口 */
const nameUi = { name: (id: CharId) => (G.state ? shortName(G.state, id) : NPC_BY_ID[id as NpcId]?.name ?? id) } as unknown as MatchUi;

/**
 * 説明用の盤。本物のエンジンの状態を作り、位置・運搬・金庫を台本どおりに置き直して描く。
 * 説明なので、運んでいる盗品は誰のものでも見せる（本番は同じ区域の人だけ）。
 */
class Demo {
  readonly el = h('div', { class: 'hsv-stage' });
  readonly banner = h('div', { class: 'hsv-banner' });
  readonly s: HsState;
  readonly guards: CharId[];
  readonly intr: CharId[];
  private opts: Parameters<typeof heistBoard>[2] = {};

  constructor(readonly ids: CharId[]) {
    this.s = HS.init(ids, Rng.from(7), { priority: ids, heroSide: 'intruder' }) as HsState;
    // 主人公は侵入。警備は名簿の後ろの人から（説明の都合。本番は抽選）
    const g = sizeOf(ids.length)!.guards;
    this.guards = ids.slice(-g);
    this.intr = ids.filter((x) => !this.guards.includes(x));
    this.reset();
  }

  /** 始めの配置 */
  reset(): void {
    const s = this.s;
    const size = sizeOf(this.ids.length)!;
    for (const p of this.ids) { s.side[p] = this.guards.includes(p) ? 'guard' : 'intruder'; s.carry[p] = null; s.detained[p] = 0; s.escort[p] = 0; s.protect[p] = false; }
    this.guards.forEach((p, i) => { s.pos[p] = size.guardStart[i] as Zone; });
    let i = 0;
    for (const [z, n] of Object.entries(size.intruderStart)) for (let k = 0; k < n; k++, i++) { s.pos[this.intr[i]] = z as Zone; s.origin[this.intr[i]] = z as Zone; }
    for (const v of Object.values(s.vault)) { v.work = 0; v.open = false; }
    for (const l of s.loot) { l.at = 'vault'; l.by = undefined; }
    this.say('');
    this.draw();
  }

  view(): HsView {
    const v = viewOf(this.s, 'hero');
    v.carry = { ...this.s.carry };
    return v;
  }

  draw(opts: Parameters<typeof heistBoard>[2] = this.opts): void {
    this.opts = opts;
    const board = heistBoard(this.view(), nameUi, opts);
    this.el.replaceChildren(board, this.banner);
  }

  move(p: CharId, z: Zone): void { this.s.pos[p] = z; }
  work(z: 'VW' | 'VC' | 'VE'): void { const v = this.s.vault[z]; v.work = Math.min(2, v.work + 1); if (v.work >= 2) v.open = true; }
  take(p: CharId, z: 'VW' | 'VC' | 'VE'): void { const l = this.s.loot.find((x) => x.home === z && x.at === 'vault'); if (l) { l.at = 'carried'; l.by = p; this.s.carry[p] = l.id; } }
  deliver(p: CharId): void { const l = this.s.loot.find((x) => x.id === this.s.carry[p]); if (l) { l.at = 'out'; l.by = undefined; } this.s.carry[p] = null; }
  /** 捕まえる：盗品は元の金庫へ、捕まった人は搬出口で 1 手休む。警備も 1 手、護送で動けない */
  capture(g: CharId, p: CharId): void {
    const l = this.s.loot.find((x) => x.id === this.s.carry[p]);
    if (l) { l.at = 'vault'; l.by = undefined; }
    this.s.carry[p] = null;
    this.s.pos[p] = this.s.origin[p];
    this.s.detained[p] = 1;
    this.s.escort[g] = 1;
  }
  say(text: string): void { this.banner.textContent = text; this.banner.classList.toggle('on', !!text); }
  /** 盤の中の人の駒（顔の名前で探す） */
  tok(p: CharId): string { return `.hs-tok[title="${(p === 'hero' ? t('hs.me') : (nameUi.name(p) as string)).replace(/"/g, '')}"]`; }
}

const fact = (k: string, big: string, small: string) => h('div', { class: 'tg-fact hsv-fact', 'data-f': k }, h('b', null, big), h('small', null, small));

export function hsVoiced(ctx: TutCtx = {}): VoicedGuide {
  const ids = cast(ctx);
  const n = ids.length;
  const size = sizeOf(n)!;
  const R = rulesFor(n);
  // 台本（声）は 12 人用。ほかの人数では、字幕を人数に合わせた文へ差し替える
  const facts = { players: n };
  const alt = (id: string) => () => ({ text: t(`vt.hs.alt.${id}`, { guards: size.guards, intruders: n - size.guards, n, win: R.win, turns: HS_TURNS, total: LOOT_TOTAL }) });
  return {
    get name() { return t('eng.hs.name'); },
    steps: [
      {
        id: 'title', title: t('vt.hs.title'),
        build: () => ({ el: h('div', { class: 'vt-titlecard' }, h('small', null, `DAY ${G.state?.day ?? 1}  MAIN MATCH`), h('b', null, t('eng.hs.name')), getLang() === 'ja' ? h('span', null, 'CROWN HEIST') : null) }),
      },
      {
        // 陣営：警備と侵入（所属は公開、抽選）
        id: 'sides', title: t('vt.hs.tSides'), facts, alt: alt('sides'),
        build: () => {
          const d = new Demo(ids);
          return {
            el: d.el,
            cues: [
              { at: 0.05, run: () => { d.say(t('vt.hs.sayGuards', { n: size.guards })); focus(d.el, '.hs-tok.guard'); } },
              { at: 0.45, run: () => { d.say(t('vt.hs.sayIntruders', { n: n - size.guards })); focus(d.el, '.hs-tok.intruder'); } },
              { at: 0.85, run: () => { d.say(t('vt.hs.sayPublic')); focus(d.el, null); } },
            ],
          };
        },
      },
      {
        // 模型：金庫 3 つに盗品 3 個ずつ、搬出口 2 つ、線でつながった隣へ 1 手に 1 つ
        id: 'board', title: t('vt.hs.tBoard'),
        build: () => {
          const d = new Demo(ids);
          return {
            el: d.el,
            cues: [
              { at: 0.05, run: () => { d.say(t('vt.hs.sayVaults')); focus(d.el, '.hs-zone.vault'); } },
              { at: 0.4, run: () => { d.say(t('vt.hs.sayExits')); focus(d.el, '.hs-zone.exit'); } },
              { at: 0.7, run: () => { d.say(t('vt.hs.sayLines')); focus(d.el, '.hs-lines'); } },
            ],
          };
        },
      },
      {
        // 侵入の手：移動 → 開錠（2 回で開く）→ 取る → 運ぶ → 搬出
        id: 'intruder', title: t('vt.hs.tIntruder'), facts, alt: alt('intruder'),
        build: () => {
          const d = new Demo(ids);
          const me = 'hero' as CharId;
          const mate = d.intr.find((x) => x !== me && d.s.pos[x] === d.s.pos[me])!;
          // 警備は西金庫と西通路から外しておく（説明の都合）
          const reGuard = () => { d.guards.forEach((g, i) => { d.s.pos[g] = (['C', 'VC', 'VE', 'E'] as Zone[])[i % 4]; }); };
          const step = (k: number, fn: () => void, say?: string, sel?: string) => ({ at: k, run: () => { fn(); d.draw(); if (say !== undefined) d.say(say); focus(d.el, sel ?? null); } });
          return {
            el: d.el,
            cues: [
              step(0, () => { d.reset(); reGuard(); }, t('vt.hs.sayGoVault'), '.hs-zone[data-zone="VW"]'),
              step(0.1, () => { d.move(me, 'W'); d.move(mate, 'W'); }),
              step(0.2, () => { d.move(me, 'VW'); d.move(mate, 'VW'); }),
              step(0.3, () => d.work('VW'), t('vt.hs.sayWork1'), '.hs-zone[data-zone="VW"] .hs-lock'),
              step(0.42, () => d.work('VW'), t('vt.hs.sayWork2'), '.hs-zone[data-zone="VW"]'),
              step(0.54, () => { d.take(me, 'VW'); Sound.se('chip'); }, t('vt.hs.sayTake'), d.tok(me)),
              step(0.68, () => d.move(me, 'W'), t('vt.hs.sayCarry')),
              step(0.8, () => { d.move(me, 'XW'); d.deliver(me); Sound.se('confirm'); }, t('vt.hs.sayDeliver', { win: R.win }), '.hs-zone[data-zone="XW"]'),
            ],
          };
        },
      },
      {
        // 警備の手：今いる区域で、捕まえたい人を選んで捜索。動いた後も同じ区域にいれば捕まえる
        id: 'guard', title: t('vt.hs.tGuard'),
        build: () => {
          const d = new Demo(ids);
          const g = d.guards[0];
          const a = d.intr[1];
          const setup = () => {
            d.reset();
            d.s.pos[g] = 'W';
            d.s.pos[a] = 'VW';
            d.work('VW'); d.work('VW');
            d.take(a, 'VW');
          };
          const step = (k: number, fn: () => void, say?: string, sel?: string) => ({ at: k, run: () => { fn(); d.draw(); if (say !== undefined) d.say(say); focus(d.el, sel ?? null); } });
          return {
            el: d.el,
            cues: [
              step(0, setup, t('vt.hs.sayGuardAt'), `.hs-zone[data-zone="W"]`),
              step(0.22, () => undefined, t('vt.hs.saySearch', { name: nameUi.name(a) as string }), d.tok(a)),
              step(0.45, () => d.move(a, 'W'), t('vt.hs.sayCome'), '.hs-zone[data-zone="W"]'),
              step(0.6, () => { d.capture(g, a); Sound.se('error'); }, t('vt.hs.sayCaught'), `.hs-zone[data-zone="VW"], .hs-zone[data-zone="XW"]`),
              step(0.85, () => undefined, t('vt.hs.sayRepeat')),
            ],
          };
        },
      },
      {
        // 同時に秘密に決める。運んでいるかは同じ区域の人にしか見えない
        id: 'secret', title: t('vt.hs.tSecret'),
        build: () => {
          const el = h('div', { class: 'col hsv-flowfig' },
            h('div', { class: 'cgv-flow' },
              h('div', { class: 'cgv-step', 'data-f': 'talk' }, h('b', null, t('vt.hs.fTalk')), h('small', null, t('vt.hs.fTalkNote'))),
              h('span', { class: 'tg-arrow' }, '→'),
              h('div', { class: 'cgv-step', 'data-f': 'pick' }, h('b', null, t('vt.hs.fPick')), h('small', null, t('vt.hs.fPickNote'))),
              h('span', { class: 'tg-arrow' }, '→'),
              h('div', { class: 'cgv-step', 'data-f': 'open' }, h('b', null, t('vt.hs.fOpen')), h('small', null, t('vt.hs.fOpenNote')))),
            h('div', { class: 'tg-facts vt-facts hsv-facts' },
              fact('see', '◆', t('vt.hs.fSee')),
              fact('hide', '？', t('vt.hs.fHide')),
              fact('left', String(LOOT_TOTAL), t('vt.hs.fLeft'))));
          return {
            el,
            cues: [
              { at: 0.02, run: () => focus(el, '[data-f="pick"]') },
              { at: 0.3, run: () => focus(el, '[data-f="open"]') },
              { at: 0.55, run: () => focus(el, '[data-f="see"], [data-f="hide"]') },
              { at: 0.85, run: () => focus(el, '[data-f="left"]') },
            ],
          };
        },
      },
      {
        // 仲間との相談：場所・役・見返り（1 点を分ける／ピースを先に渡す）。約束は守られるとは限らない
        id: 'talk', title: t('vt.hs.tTalk'),
        build: () => {
          const el = h('div', { class: 'tg-facts vt-facts hsv-facts wide' },
            fact('where', t('vt.hs.fWhereBig'), t('vt.hs.fWhere')),
            fact('role', t('vt.hs.fRoleBig'), t('vt.hs.fRole')),
            fact('share', '+1', t('vt.hs.fShare')),
            fact('pay', t('vt.hs.fPayBig'), t('vt.hs.fPay')),
            fact('promise', '？', t('vt.hs.fPromise')));
          return {
            el,
            cues: [
              { at: 0.02, run: () => focus(el, '[data-f="where"], [data-f="role"]') },
              { at: 0.4, run: () => focus(el, '[data-f="share"]') },
              { at: 0.58, run: () => focus(el, '[data-f="pay"]') },
              { at: 0.8, run: () => focus(el, '[data-f="promise"]') },
            ],
          };
        },
      },
      {
        // 点：チームの点＋個人の点。合計で順位、同点はアセンブルパズルの優先順位
        id: 'score', title: t('vt.hs.tScore'), facts, alt: alt('score'),
        build: () => {
          const P = R.pts;
          const prio = G.state?.tiePriority;
          const mine = prio ? prio.indexOf('hero') + 1 : 0;
          const el = h('div', { class: 'col hsv-scorefig' },
            h('div', { class: 'tg-facts vt-facts hsv-facts', 'data-f': 'team' },
              fact('ti', `+${P.intruderTeamPerDelivered}`, t('vt.hs.fTeamIntr')),
              fact('tg', `+${P.guardTeamPerUndelivered}`, t('vt.hs.fTeamGuard'))),
            h('div', { class: 'tg-facts vt-facts hsv-facts', 'data-f': 'own' },
              fact('un', `+${P.unlock}`, t('vt.hs.fUnlock')),
              fact('de', `+${P.deliver}`, t('vt.hs.fDeliver')),
              fact('ca', `+${P.capture}`, t('vt.hs.fCapture')),
              fact('re', `+${P.recover}`, t('vt.hs.fRecover'))),
            h('div', { class: 'tg-facts vt-facts hsv-facts', 'data-f': 'tie' },
              fact('sum', 'Σ', t('vt.hs.fSum')),
              fact('eq', '＝', mine > 0 ? t('vt.cg.fTieMine', { n: mine }) : t('vt.cg.fTie'))));
          return {
            el,
            cues: [
              { at: 0.02, run: () => focus(el, '[data-f="team"]') },
              { at: 0.25, run: () => focus(el, '[data-f="own"]') },
              { at: 0.6, run: () => focus(el, '[data-f="sum"]') },
              { at: 0.82, run: () => focus(el, '[data-f="eq"]') },
            ],
          };
        },
      },
      {
        // 練習：侵入側として、開錠 → 取る → 搬出口へ運ぶ（成績に関係しない）
        id: 'practice', title: t('vt.hs.tPractice'),
        build: () => {
          let done: () => void = () => undefined;
          const task = new Promise<void>((res) => { done = res; });
          const d = new Demo(ids);
          const me = 'hero' as CharId;
          d.guards.forEach((g, i) => { d.s.pos[g] = (['C', 'VC', 'VE', 'E'] as Zone[])[i % 4]; });
          d.move(me, 'VW');
          d.work('VW');
          let stage: 'work' | 'take' | 'move' | 'done' = 'work';
          const promptEl = () => d.el.closest('.vt')?.querySelector('.vt-prompt') ?? null;
          const say = (k: string, vars: Record<string, string> = {}) => promptEl()?.replaceChildren(t(k, vars));
          const workBtn = button(t('hs.act.work'), () => act('work'), { kind: 'primary', cls: 'hsv-btn work' });
          const takeBtn = button(t('hs.act.take'), () => act('take'), { kind: 'primary', cls: 'hsv-btn take', disabled: true });
          const bar = h('div', { class: 'row hsv-bar' }, workBtn, takeBtn);
          const wrap = h('div', { class: 'col hsv-practice' }, d.el, bar);
          const redraw = () => {
            const here = d.s.pos[me];
            const next = here === 'VW' ? 'W' : here === 'W' ? 'XW' : null;
            d.draw(stage === 'move' && next ? { targets: [next as Zone], onZone: (z) => act('move', z) } : {});
            vtFocus(wrap, stage === 'work' ? '.hsv-btn.work' : stage === 'take' ? '.hsv-btn.take' : stage === 'move' ? '.hs-zone.target' : null);
          };
          const act = (k: 'work' | 'take' | 'move', z?: Zone) => {
            if (k === 'work' && stage === 'work') {
              d.work('VW');
              Sound.se('confirm');
              stage = 'take';
              workBtn.disabled = true;
              takeBtn.disabled = false;
              d.say(t('vt.hs.prOpened'));
              say('vt.hs.doTake');
            } else if (k === 'take' && stage === 'take') {
              d.take(me, 'VW');
              Sound.se('chip');
              stage = 'move';
              takeBtn.disabled = true;
              d.say(t('vt.hs.prTook'));
              say('vt.hs.doMove', { zone: zoneName('W') });
            } else if (k === 'move' && stage === 'move' && z) {
              d.move(me, z);
              Sound.se('chip');
              if (z === 'XW') {
                d.deliver(me);
                stage = 'done';
                Sound.se('result');
                d.say(t('vt.hs.prDone'));
                redraw();
                setTimeout(done, 1600);
                return;
              }
              say('vt.hs.doMove', { zone: zoneName('XW') });
            } else return;
            redraw();
          };
          d.say(t('vt.hs.prStart'));
          redraw();
          return { el: wrap, task, final: true, prompt: t('vt.hs.doWork') };
        },
      },
    ],
  };
}
