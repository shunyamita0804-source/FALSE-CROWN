/**
 * クラウン・クエスト（DAY2 のメインマッチ）のスライド式の説明（2026-12-03 本人「アセンブル・ゲートのように」）。
 * 台詞は共有フォルダ day2_quest_1203/voice/ の 6 本を、1 枚 1 本に組み直した物（locales の sl.quest.*.v）。
 * 変わりうる数字（制限時間・待ち時間・重さの幅）は声で言わず、図に出す。声が届くまでは字幕だけで進む。
 * 段階：題 → 3 つの部屋で鍵 → A 出来事の順番 → B 色ごとの決まり → C 天秤 → 協力も嘘も自由 → 時間切れとギブアップ → 練習（金庫）。
 * 数値は data/quest.json が正。
 */
import { Sound } from '../audio/audio';
import { ALL_IDS } from '../data/characters';
import { t } from '../i18n/i18n';
import { QC } from '../matches/quest';
import type { AClue } from '../matches/quest_gen';
import { face } from './art';
import { button, h } from './dom';
import { B_HEX, clueView, colorChip, eventIcon, keyBadge, orderView, ruleChip, weightChip } from './games/questart';
import './games/quest.css';
import { arrow, big, card, col, row, slIcon, titleCard } from './slidekit';
import { focus, type TutCtx, type VoicedGuide } from './voicetut';

const AP = QC.approved;
const PV = QC.provisional;
const hl = (root: ParentNode, sel: string | null) => focus(root, sel, 'cgv-hl');
const KEYS = ['A', 'B', 'C'] as const;

/** A の例：手がかり 3 つと、それに合う並び（手紙のすぐ次が電話、荷物は鍵より前、駅は 8 番目） */
const A_CLUES: AClue[] = [{ k: 'next', a: 0, b: 1 }, { k: 'before', a: 2, b: 5 }, { k: 'pos', a: 6, p: 7 }];
const A_ORDER = [4, 0, 1, 2, 3, 5, 7, 6];
/** B の例：入口の数字 3 → 赤 5（5＞3 ○）→ 赤 7（○）→ 赤 4（4＜7 ×）で入口へ戻る */
const B_START = 3;
const B_PATH = [5, 7, 4];
/** 練習：鍵は 1 番目、手紙のすぐ次が電話 → 鍵・手紙・電話 */
const P_EVENTS = [0, 1, 5];
const P_CLUES: AClue[] = [{ k: 'pos', a: 5, p: 0 }, { k: 'next', a: 0, b: 1 }];
const P_ANSWER = [5, 0, 1];

export function questVoiced(ctx: TutCtx = {}): VoicedGuide {
  const someone = ((ctx.players ?? ALL_IDS) as string[]).find((x) => x !== 'hero') ?? ALL_IDS[1];
  const room = (k: string, f: string, label: string, ...c: (HTMLElement | null)[]) => card(`sl-room r-${k}`, f, keyBadge(k, false), h('b', null, label), ...c);
  return {
    get name() { return t('eng.quest.name'); },
    bg: 'quest',
    plainHead: true,
    steps: [
      {
        id: 'title', title: t('sl.quest.title.t'), text: t('sl.quest.title.v'),
        build: () => ({ el: titleCard(t('eng.quest.name'), 'CROWN QUEST', h('span', { class: 'sl-sub' }, slIcon('doors', 'key_old'), t('sl.quest.title.door')), 'quest') }),
      },
      {
        // 広場から 3 室へ。鍵が 1 本ずつ金色になり、3 本そろうと順位
        id: 'keys', title: t('sl.quest.keys.t'), text: t('sl.quest.keys.v'),
        build: () => {
          const rooms = [room('A', 'ra', t('sl.quest.roomA')), room('B', 'rb', t('sl.quest.roomB')), room('C', 'rc', t('sl.quest.roomC'))];
          const got = h('div', { class: 'q-keys sl-gotkeys' }, KEYS.map((k) => keyBadge(k, false)));
          const el = col('',
            row('', card('gold', 'plaza', slIcon('doors', 'map'), h('b', null, t('sl.quest.plaza')), h('small', null, t('sl.quest.keys.order'))), arrow(), ...rooms),
            row('', got, arrow(), big('1', t('sl.quest.keys.rank'), 'gold', 'rank')));
          const take = (i: number) => { got.children[i]?.classList.add('got'); rooms[i].querySelector('.q-key')?.classList.add('got'); Sound.se('chip'); };
          return { el, cues: [{ at: 0.02, run: () => hl(el, '.sl-room') }, { at: 0.35, run: () => { take(0); hl(el, '.sl-gotkeys'); } }, { at: 0.45, run: () => take(1) }, { at: 0.55, run: () => take(2) }, { at: 0.62, run: () => hl(el, '[data-f="rank"]') }, { at: 0.85, run: () => hl(el, '[data-f="plaza"]') }] };
        },
      },
      {
        // A：家具を調べて手がかり → 金庫に 8 枚を並べる。外れると待つ
        id: 'a', title: t('sl.quest.a.t'), text: t('sl.quest.a.v'),
        build: () => {
          const el = col('',
            row('',
              card('', 'search', slIcon('safe', 'search'), h('b', null, t('sl.quest.a.search')), h('div', { class: 'col sl-clues' }, A_CLUES.map((c) => clueView(c)))),
              arrow(),
              card('gold', 'safe', slIcon('safe', 'lock'), h('b', null, t('sl.quest.a.safe')), orderView(A_ORDER, 'sl-order'))),
            row('sl-notes', big(String(AP.a.events), t('sl.quest.a.events'), '', 'n'), big(t('sl.sec', { n: AP.a.retrySec }), t('sl.quest.a.wait'), 'out', 'wait')));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="search"]') }, { at: 0.45, run: () => hl(el, '[data-f="safe"]') }, { at: 0.8, run: () => hl(el, '[data-f="wait"]') }] };
        },
      },
      {
        // B：色ごとに「直前のマスの数字との関係」。外れた一歩で入口へ。自分の指定マスを通って出口へ
        id: 'b', title: t('sl.quest.b.t'), text: t('sl.quest.b.v'),
        build: () => {
          const me = face('hero', 'sl-face sm');
          const cells = [h('div', { class: 'sl-tile start' }, h('small', null, t('quest.b.inShort')), h('b', null, String(B_START))),
            ...B_PATH.map((n) => h('div', { class: 'sl-tile', style: `--c:${B_HEX[0]}` }, colorChip(0, n, 'in-cell')))];
          const strip = h('div', { class: 'sl-floor', 'data-f': 'floor' }, cells);
          cells[0].append(me);
          const step = (i: number) => {
            cells[i].append(me);
            if (i === 0) return;
            const ok = B_PATH[i - 1] > (i === 1 ? B_START : B_PATH[i - 2]);
            cells[i].classList.add(ok ? 'ok' : 'ng');
            Sound.se(ok ? 'chip' : 'error');
            if (!ok) setTimeout(() => { if (strip.isConnected) { cells[0].append(me); cells[0].classList.add('back'); } }, 800);
          };
          const legend = card('', 'rule', h('b', null, t('sl.quest.b.rule')),
            h('div', { class: 'sl-legend' }, h('span', null, colorChip(0), ruleChip('inc')), ...[1, 2, 3].map((c) => h('span', null, colorChip(c), h('i', { class: 'sl-q' }, '？')))),
            h('small', null, t('sl.quest.b.unknown')));
          const el = col('',
            row('', legend, strip),
            row('sl-notes', card('ng', 'back', h('b', null, t('sl.quest.b.back'))), card('gold', 'must', slIcon('floor', 'map'), h('b', null, t('sl.quest.b.must', { n: AP.b.required })))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="rule"]') }, { at: 0.25, run: () => { hl(el, '[data-f="floor"]'); step(1); } }, { at: 0.33, run: () => step(2) }, { at: 0.42, run: () => step(3) }, { at: 0.55, run: () => hl(el, '[data-f="back"]') }, { at: 0.75, run: () => hl(el, '[data-f="must"]') }] };
        },
      },
      {
        // C：天秤は傾きだけ。未知の A〜H と基準のおもり。自分の指定重量になる組を答える
        id: 'c', title: t('sl.quest.c.t'), text: t('sl.quest.c.v'),
        build: () => {
          const pan = (...ws: string[]) => h('div', { class: 'sl-pan' }, ws.map((w) => weightChip(w)));
          const scale = h('div', { class: 'sl-scale', 'data-f': 'scale' },
            h('div', { class: 'sl-beam' }, pan('A'), pan('r5', 'r1')), h('i', { class: 'sl-post' }), h('small', null, t('sl.quest.c.tilt')));
          const refs = [...new Set(PV.c.refs)];
          const el = col('',
            row('',
              col('',
                card('', 'unknown', h('div', { class: 'sl-ws' }, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((x) => weightChip(x))), h('small', null, t('sl.quest.c.unknown', { a: PV.c.weightMin, b: PV.c.weightMax }))),
                card('gold', 'refs', h('div', { class: 'sl-ws' }, PV.c.refs.map((g) => weightChip(`r${g}`))), h('small', null, `${t('sl.quest.c.refs')}（${refs.join('・')} g）`))),
              scale),
            row('', big('24 g', t('sl.quest.c.target'), 'gold', 'target'), arrow(),
              card('ok', 'answer', h('div', { class: 'sl-ws' }, ['B', 'E', 'G'].map((x) => weightChip(x))), h('small', null, t('sl.quest.c.answer')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="unknown"]') }, { at: 0.2, run: () => { hl(el, '[data-f="scale"]'); scale.classList.add('tilt'); } }, { at: 0.55, run: () => hl(el, '[data-f="target"]') }, { at: 0.78, run: () => hl(el, '[data-f="answer"]') }] };
        },
      },
      {
        // 会話・聞く・教える・協力。聞いた話はログへ（本当とは限らない）。1 人でも解ける。約束は縛らない
        id: 'talk', title: t('sl.quest.talk.t'), text: t('sl.quest.talk.v'),
        build: () => {
          const heard = h('div', { class: 'q-log src-heard sl-log' }, h('span', { class: 'q-room r-A' }, 'A'), h('span', { class: 'q-from' }, face(someone, 'q-from-face'), h('i', null, '?')), clueView(A_CLUES[0]));
          const el = col('',
            row('', ...(['chat', 'ask', 'teach', 'coop'] as const).map((k) => card('', `cmd-${k}`, h('b', null, t(`quest.cmd.${k}`))))),
            row('', card('', 'log', slIcon('terminal', 'notebook'), h('b', null, t('sl.quest.talk.log')), heard), card('sl-truth', 'lie', slIcon('truth_lie', 'rumor'), h('b', null, t('sl.quest.talk.promise')))),
            card('', 'solo', h('small', null, t('sl.quest.talk.solo'))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f^="cmd-"]') }, { at: 0.3, run: () => hl(el, '[data-f="log"]') }, { at: 0.65, run: () => hl(el, '[data-f="lie"]') }] };
        },
      },
      {
        // 時間切れは鍵の数 → 最後の鍵の時刻。ギブアップは最下位。同じならアセンブルパズルの順位
        id: 'rank', title: t('sl.quest.rank.t'), text: t('sl.quest.rank.v'),
        build: () => {
          const rule = (n: number, f: string, cls = '', ic: HTMLElement | null = null) => card(`sl-rule ${cls}`, f, h('i', { class: 'sl-num' }, String(n)), ic, h('b', null, t(`sl.quest.rank.r${n}`)));
          const el = row('',
            big(t('sl.quest.rank.min', { n: Math.round(AP.durationSec / 60) }), t('sl.quest.rank.limit'), 'gold', 'limit'),
            arrow(),
            col('sl-rules', rule(1, 'r1'), rule(2, 'r2'), rule(3, 'r3', 'ng', slIcon('give_up')), rule(4, 'r4')));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="limit"], [data-f="r1"]') }, { at: 0.2, run: () => hl(el, '[data-f="r2"]') }, { at: 0.6, run: () => hl(el, '[data-f="r3"]') }, { at: 0.9, run: () => hl(el, '[data-f="r4"]') }] };
        },
      },
      {
        // 練習：手がかり 2 つから 3 枚の順番を決めて、金庫を開ける（成績に関係しない）
        id: 'practice', title: t('sl.quest.practice.t'), text: t('sl.quest.practice.v'),
        build: () => {
          let done: () => void = () => undefined;
          const task = new Promise<void>((res) => { done = res; });
          let seq: number[] = [];
          let solved = false;
          const msg = h('div', { class: 'sl-msg' });
          const slots = h('div', { class: 'sl-slots' });
          const pool = h('div', { class: 'sl-evpool' });
          const open = button(t('sl.quest.practice.open'), () => submit(), { kind: 'primary', disabled: true, cls: 'sl-open' });
          const clear = button(t('sl.quest.practice.clear'), () => { seq = []; draw(); }, { small: true, cls: 'sl-clear' });
          const key = keyBadge('A', false);
          const draw = () => {
            slots.replaceChildren(...P_EVENTS.map((_, i) => h('div', { class: `sl-slot${seq[i] !== undefined ? ' on' : ''}` }, h('small', null, String(i + 1)), seq[i] !== undefined ? eventIcon(seq[i]) : null)));
            pool.replaceChildren(...P_EVENTS.map((e) => {
              const b = h('button', { class: 'sl-ev', type: 'button', disabled: solved || seq.includes(e), 'data-ev': String(e) }, eventIcon(e));
              b.addEventListener('click', () => { if (seq.length < P_EVENTS.length && !seq.includes(e)) { seq.push(e); Sound.se('chip'); draw(); } });
              return b;
            }));
            open.disabled = solved || seq.length < P_EVENTS.length;
            if (!solved) hl(fig, seq.length < P_EVENTS.length ? '.sl-ev:not(:disabled)' : '.sl-open');
          };
          const submit = () => {
            if (solved || seq.length < P_EVENTS.length) return;
            if (seq.every((e, i) => e === P_ANSWER[i])) {
              solved = true;
              Sound.se('confirm');
              key.classList.add('got');
              msg.className = 'sl-msg ok';
              msg.textContent = t('sl.quest.practice.ok');
              draw();
              hl(fig, null);
              setTimeout(done, 900);
            } else {
              Sound.se('error');
              msg.className = 'sl-msg ng';
              msg.textContent = t('sl.quest.practice.ng');
              seq = [];
              draw();
            }
          };
          const fig = col('sl-practice',
            row('', card('', 'clues', h('div', { class: 'col sl-clues' }, P_CLUES.map((c) => clueView(c)))), arrow(), card('gold', 'safe', slots, row('', open, clear)), key),
            pool, msg);
          draw();
          return { el: fig, task, final: true, prompt: t('sl.quest.practice.do') };
        },
      },
    ],
  };
}
