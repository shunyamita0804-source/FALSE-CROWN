/**
 * クラウン・テリトリー（7 人の日のクラウン・マッチ）のスライド式の説明（2026-12-03 本人「アセンブル・ゲートのように」）。
 * 台詞は locales の sl.ct.*.v。声が届くまでは字幕だけで進む。
 * 段階：題 → 置けた番号が得点 → 大きい番号ほど大きい → くじの順に取る → 小さい番号から置く → 妨害の石 → 1 ラウンドの流れ
 *       → 組む・会議室・交代の約束 → 取った後の相談 → ラウンドごとに盤が変わる → 練習（駒を置く）。
 * 2026-12-15 v2（DAY6・7 人 1 卓）：「流れ」「組む」「取った後の相談」は声がまだ無い（字幕だけ。本人「ボイスは最後に取る」）。
 * 録った段（title・goal・pieces・pick・place・stone・rounds・practice）の台詞（*.v）は v2 でもそのまま通じるので変えない。
 * 旧「取る前の相談」（talk）は「流れ」と「組む」に分けて外した（録った声 07_talk.mp3 は使わない）。
 * 盤と駒は本番の部品（ui/ctboard.ts）と数値（data/ct.json）をそのまま使う。
 */
import { Sound } from '../audio/audio';
import { ALL_IDS, type CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { CT_CONF, CT_NUMS, CT_ROUNDS, CT_SHAVE_COST, boardOf, cellsAt, copiesOf, orientsOf, placements, shapeOf, type CtAt, type CtBoard, type CtPlaced } from '../matches/ct';
import { face, icon } from './art';
import { boardEl, ctUrl, ghostOf, numBadge, pieceEl, SEAT_COLORS } from './ctboard';
import { button, h, type Child } from './dom';
import { arrow, big, card, col, row, slIcon, titleCard } from './slidekit';
import { focus, type TutCtx, type VoicedGuide } from './voicetut';

const hl = (root: ParentNode, sel: string | null) => focus(root, sel, 'cgv-hl');

/** 例の卓の人（主人公が先頭。6 人） */
function seats(ctx: TutCtx): CharId[] {
  const base = (ctx.players?.length ? ctx.players : ALL_IDS) as CharId[];
  const list = base.includes('hero' as CharId) ? ['hero' as CharId, ...base.filter((x) => x !== 'hero')] : [...base];
  for (const id of ALL_IDS) if (list.length < SEAT_COLORS.length && !list.includes(id)) list.push(id);
  return list.slice(0, SEAT_COLORS.length);
}

/** 盤に、番号の順に置ける最初の場所へ駒を置いていく（説明の例。置けない番号は null） */
function layout(b: CtBoard, picks: { who: CharId; num: number; pref?: number }[]): CtPlaced[] {
  const occ = new Set<number>();
  const out: CtPlaced[] = [];
  for (const p of [...picks].sort((a, c) => a.num - c.num)) {
    const all = placements(b, p.num, occ);
    const at = all.length ? all[Math.min(p.pref ?? 0, all.length - 1)] : null;
    const cells = at ? cellsAt(b, p.num, at, occ) : null;
    cells?.forEach((c) => occ.add(c));
    out.push({ who: p.who, num: p.num, cells, at, stone: null, gain: cells ? p.num : 0 });
  }
  return out;
}

/**
 * 「8 番は置けない」例：置く場所の選び方を決まった順に試し、8 番だけが入らない並びを探す（見つからなければ最初の並び）。
 * 置き方そのものは本番の決まり（番号の小さい順・置けるなら必ず置く）どおり
 */
function missExample(b: CtBoard, picks: { who: CharId; num: number; pref?: number }[]): CtPlaced[] {
  let x = 7;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let i = 0; i < 400; i++) {
    const tryPicks = picks.map((p) => ({ ...p, pref: Math.floor(rnd() * 60) }));
    const out = layout(b, tryPicks);
    if (out.every((p) => (p.num === 8 ? !p.cells : !!p.cells))) return out;
  }
  return layout(b, picks);
}

/** 練習の盤（5×3。左上と右下は穴）と駒（4 番） */
const P_BOARD: CtBoard = { w: 5, h: 3, holes: Array.from({ length: 15 }, (_, i) => i === 0 || i === 14 || i === 7) };
const P_NUM = 4;

export function ctVoiced(ctx: TutCtx = {}): VoicedGuide {
  const who = seats(ctx);
  const colorOf = (id: CharId) => SEAT_COLORS[Math.max(0, who.indexOf(id)) % SEAT_COLORS.length];
  // 例の盤：v2 の飛び出た形の候補の 1 つ目（ラウンドごとの盤は大会ごとのくじ）
  const b0 = boardOf(0, [0]);
  // 例の 1 ラウンド：6 人が取った番号（くじの順）。8 番は最後に置くので入らない例
  const picks = [{ who: who[0], num: 5, pref: 9 }, { who: who[1], num: 8 }, { who: who[2], num: 3, pref: 2 }, { who: who[3], num: 7, pref: 20 }, { who: who[4], num: 2, pref: 30 }, { who: who[5], num: 6, pref: 14 }];
  const placed = missExample(b0, picks);
  const board = (shown: CtPlaced[], cell = 46, stone?: number) => boardEl({ board: b0, placed: shown.map((p) => ({ ...p, stone: p.stone ?? null })), colorOf, stone, cell });
  return {
    get name() { return t('eng.ct.name'); },
    bg: 'ct',
    plainHead: true,
    steps: [
      {
        id: 'title', title: t('sl.ct.title.t'), text: t('sl.ct.title.v'),
        build: () => ({ el: titleCard(t('eng.ct.name'), 'CROWN TERRITORY', undefined, 'ct') }),
      },
      {
        // 盤に駒を置く。置けた番号がそのまま点
        id: 'goal', title: t('sl.ct.goal.t'), text: t('sl.ct.goal.v'),
        build: () => {
          const ok = placed.filter((p) => p.cells).slice(0, 3);
          const holder = h('div', { class: 'sl-boardbox', 'data-f': 'board' }, board([]));
          const gains = h('div', { class: 'col sl-gains' });
          const show = (n: number) => {
            holder.replaceChildren(board(ok.slice(0, n)));
            const p = ok[n - 1];
            if (p) gains.append(h('div', { class: 'sl-gain' }, numBadge(p.num), h('b', null, `+${p.num}`), h('small', null, t('sl.pts', { n: p.num }))));
            Sound.se('chip');
          };
          const el = col('', row('', holder, gains), card('', 'tables', slIcon('lottery', 'participant_list'), h('small', null, t('sl.ct.goal.tables'))));
          return { el, cues: [{ at: 0.05, run: () => hl(el, '[data-f="board"]') }, { at: 0.5, run: () => show(1) }, { at: 0.62, run: () => show(2) }, { at: 0.74, run: () => { show(3); hl(el, '.sl-gains'); } }] };
        },
      },
      {
        // 1〜8 番。大きいほどマスが多く、形もいびつ。回せるが裏返せない
        id: 'pieces', title: t('sl.ct.pieces.t'), text: t('sl.ct.pieces.v'),
        build: () => {
          const shelf = row('sl-shelf', ...CT_NUMS.map((n) => h('div', { class: `sl-pc${n >= 6 ? ' big' : ''}`, 'data-f': `n${n}` }, numBadge(n), pieceEl(n, shapeOf(n), 28, colorOf(who[0])), h('small', null, `×${copiesOf(n)}`))));
          const groups: { a: number; b: number; c: number }[] = [];
          for (const n of CT_NUMS) { const c = copiesOf(n); const g = groups[groups.length - 1]; if (g && g.c === c && g.b === n - 1) g.b = n; else groups.push({ a: n, b: n, c }); }
          const l = shapeOf(4);
          const rot = orientsOf(4)[1]?.cells ?? l;
          const flip = l.map(([x, y]) => [Math.max(...l.map((c) => c[0])) - x, y] as [number, number]);
          const el = col('',
            shelf,
            h('div', { class: 'cer-note sl-cap' }, groups.map((g) => t('sl.ct.pieces.copies', g)).join('　')),
            row('',
              card('ok', 'rotate', slIcon('rotate'), h('b', null, t('sl.ct.pieces.rotate')), row('', pieceEl(4, l, 18), arrow('⟳'), pieceEl(4, rot, 18))),
              card('ng', 'flip', slIcon('no_flip'), h('b', null, t('sl.ct.pieces.flip')), row('', pieceEl(4, l, 18), arrow('⇄'), pieceEl(4, flip, 18, 'coral', true)))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="n1"], [data-f="n2"]') }, { at: 0.25, run: () => hl(el, '.sl-pc.big') }, { at: 0.6, run: () => hl(el, '[data-f="rotate"]') }, { at: 0.8, run: () => hl(el, '[data-f="flip"]') }] };
        },
      },
      {
        // くじで取る順番 → その順に 1 人 1 枚 → 取った駒は全員に見える
        id: 'pick', title: t('sl.ct.pick.t'), text: t('sl.ct.pick.v'),
        build: () => {
          const chip = (u: string | null) => (u ? `border-image:url("${u}") 40 fill / 20px stretch` : '');
          const order = row('sl-order', ...picks.map((p, i) => h('div', { class: 'sl-ordchip', style: chip(ctUrl('order_chip')), 'data-i': String(i) }, h('b', null, String(i + 1)), face(p.who, 'sl-face sm'), h('span', { class: 'sl-took' }))));
          const take = (i: number) => {
            const c = order.querySelector(`[data-i="${i}"]`);
            c?.classList.add('done');
            c?.querySelector('.sl-took')?.replaceChildren(numBadge(picks[i].num, 'sm'));
            Sound.se('chip');
          };
          const el = col('',
            card('gold', 'lot', slIcon('lottery', 'participant_list'), h('b', null, t('sl.ct.pick.order'))),
            order,
            card('', 'open', slIcon('piece', 'search'), h('b', null, t('sl.ct.pick.open'))));
          return {
            el,
            cues: [{ at: 0.02, run: () => hl(el, '[data-f="lot"]') }, ...picks.map((_, i) => ({ at: 0.32 + i * 0.07, run: () => { take(i); if (i === 0) hl(el, '.sl-order'); } })), { at: 0.82, run: () => hl(el, '[data-f="open"]') }],
          };
        },
      },
      {
        // 番号の小さい順に置く。置けるなら必ず置く。置けなければ 0 点（大きい番号は最後なので場所が残らないことがある）
        id: 'place', title: t('sl.ct.place.t'), text: t('sl.ct.place.v'),
        build: () => {
          const sorted = [...placed];
          const queue = row('sl-queue', ...sorted.flatMap((p, i) => [i ? h('span', { class: 'sl-lt' }, '<') : null, h('div', { class: `sl-q${p.cells ? '' : ' miss'}`, 'data-i': String(i) }, numBadge(p.num), face(p.who, 'sl-face xs'))]));
          const holder = h('div', { class: 'sl-boardbox' }, board([], 38));
          const put = (n: number) => {
            holder.replaceChildren(board(sorted.slice(0, n).filter((p) => p.cells), 38));
            const q = queue.querySelector(`[data-i="${n - 1}"]`);
            q?.classList.add(sorted[n - 1]?.cells ? 'ok' : 'ng');
            Sound.se(sorted[n - 1]?.cells ? 'chip' : 'error');
          };
          const fail = ctUrl('fail_mark');
          const el = col('',
            card('gold', 'order', h('b', null, t('sl.ct.place.order')), queue),
            row('', holder, col('', card('', 'must', h('b', null, t('sl.ct.place.must'))), card('ng', 'miss', fail ? h('img', { class: 'sl-ic', src: fail, alt: '' }) : null, h('b', null, t('sl.ct.place.miss'))))));
          return {
            el,
            cues: [{ at: 0.02, run: () => hl(el, '[data-f="order"]') }, ...sorted.map((_, i) => ({ at: 0.18 + i * 0.08, run: () => put(i + 1) })), { at: 0.68, run: () => hl(el, '[data-f="must"]') }, { at: 0.85, run: () => hl(el, '[data-f="miss"]') }],
          };
        },
      },
      {
        // 妨害の石：駒と一緒に 1 個（任意）。空きマス 1 つをふさぐ
        id: 'stone', title: t('sl.ct.stone.t'), text: t('sl.ct.stone.v'),
        build: () => {
          const some = placed.filter((p) => p.cells).slice(0, 3);
          const occ = new Set(some.flatMap((p) => p.cells ?? []));
          const free = Array.from({ length: b0.w * b0.h }, (_, i) => i).filter((i) => !b0.holes[i] && !occ.has(i));
          const stoneAt = free[Math.floor(free.length / 2)];
          const holder = h('div', { class: 'sl-boardbox', 'data-f': 'board' }, board(some));
          const el = row('', holder, col('', card('gold', 'one', slIcon('stone'), h('b', null, t('sl.ct.stone.one'))), card('', 'block', h('b', null, t('sl.ct.stone.block')))));
          return { el, cues: [{ at: 0.05, run: () => hl(el, '[data-f="one"]') }, { at: 0.3, run: () => { holder.replaceChildren(board(some, 46, stoneAt)); Sound.se('chip'); } }, { at: 0.6, run: () => hl(el, '[data-f="block"]') }] };
        },
      },
      {
        // 1 ラウンドの流れ（v2）：くじ → 取る前の相談 → 取る → 取った後の相談 → 置く。相談は 2 回
        id: 'flow', title: t('sl.ct.flow.t'), text: t('sl.ct.flow.v'),
        build: () => {
          const m = (sec: number) => t('sl.ct.flow.min', { n: Math.round(sec / 60) });
          const steps: [string, Child, string | null][] = [
            ['lot', slIcon('lottery', 'participant_list'), null],
            ['pre', slIcon('private_chat', 'rumor'), m(CT_CONF.preSec)],
            ['pick', slIcon('piece', 'search'), null],
            ['post', slIcon('private_chat', 'rumor'), m(CT_CONF.postSec)],
            ['place', slIcon('stone', 'piece'), null],
          ];
          const el = col('',
            row('sl-flow', ...steps.flatMap(([k, ic, time], i) => [i ? arrow() : null, card(k === 'pre' || k === 'post' ? 'gold' : '', k, ic, h('b', null, t(`sl.ct.flow.${k}`)), time ? h('small', null, time) : null)])),
            card('', 'twice', h('b', null, t('sl.ct.flow.twice'))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="lot"]') }, { at: 0.2, run: () => hl(el, '[data-f="pre"]') }, { at: 0.38, run: () => hl(el, '[data-f="pick"]') }, { at: 0.52, run: () => hl(el, '[data-f="post"]') }, { at: 0.68, run: () => hl(el, '[data-f="place"]') }, { at: 0.82, run: () => hl(el, '[data-f="twice"]') }] };
        },
      },
      {
        // 組む：1 ラウンドに 1 人だけ（組まなくてもいい）。組んだ 2 人は会議室の大きな盤で作戦。大きい番号を譲る代わりに次のラウンドは役を交代
        id: 'team', title: t('sl.ct.team.t'), text: t('sl.ct.team.v'),
        build: () => {
          const pair = row('sl-pair', face(who[0], 'sl-face'), h('span', { class: 'cer-plus' }, '＋'), face(who[1], 'sl-face'));
          const deal = row('', numBadge(1), face(who[0], 'sl-face xs'), arrow('⇄'), numBadge(8), face(who[1], 'sl-face xs'));
          const el = col('',
            row('', card('gold', 'one', pair, h('b', null, t('sl.ct.team.one'))), card('', 'room', slIcon('piece', 'blueprint'), h('b', null, t('sl.ct.team.room')))),
            card('', 'swap', deal, h('b', null, t('sl.ct.team.swap'))),
            card('ng', 'free', icon('contract', 'sl-ic'), h('b', null, t('sl.ct.team.free'))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="one"]') }, { at: 0.3, run: () => hl(el, '[data-f="room"]') }, { at: 0.55, run: () => hl(el, '[data-f="swap"]') }, { at: 0.82, run: () => hl(el, '[data-f="free"]') }] };
        },
      },
      {
        // 取った後の相談：取った駒は全員に見える。誰がどこに置きそうかを読み、組んだ相手と置き場所・石を決める
        id: 'after', title: t('sl.ct.after.t'), text: t('sl.ct.after.v'),
        build: () => {
          const sims = placed.filter((p) => p.cells).slice(0, 3);
          const holder = h('div', { class: 'sl-boardbox', 'data-f': 'board' }, board([], 38));
          const el = row('',
            big(t('sl.ct.flow.min', { n: Math.round(CT_CONF.postSec / 60) }), t('sl.ct.after.time'), 'gold', 'time'), arrow(),
            holder,
            col('sl-rules',
              card('', 'open', slIcon('piece', 'search'), h('b', null, t('sl.ct.after.open'))),
              card('', 'read', slIcon('truth_lie', 'rumor'), h('b', null, t('sl.ct.after.read'))),
              card('gold', 'shave', slIcon('piece'), h('b', null, t('sl.ct.after.shave', { n: CT_SHAVE_COST }))),
              card('', 'blocked', icon('contract', 'sl-ic'), h('b', null, t('sl.ct.after.blocked')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '[data-f="time"]') }, { at: 0.22, run: () => { holder.replaceChildren(boardEl({ board: b0, placed: [], colorOf, plans: sims.map((p) => ({ cells: p.cells!, num: p.num, who: p.who, color: colorOf(p.who), guess: true })), cell: 38 })); hl(el, '[data-f="open"]'); } }, { at: 0.45, run: () => hl(el, '[data-f="read"]') }, { at: 0.72, run: () => hl(el, '[data-f="shave"]') }, { at: 0.9, run: () => hl(el, '[data-f="blocked"]') }] };
        },
      },
      {
        // ラウンドごとに盤の形が変わる。合計点で順位、同点はアセンブルパズルの優先順位
        id: 'rounds', title: t('sl.ct.rounds.t'), text: t('sl.ct.rounds.v'),
        build: () => {
          const boards = Array.from({ length: CT_ROUNDS }, (_, i) => h('div', { class: 'col sl-rb', 'data-f': `r${i}` }, h('small', null, t('sl.ct.rounds.n', { n: i + 1 })), boardEl({ board: boardOf(i, [i]), placed: [], colorOf, cell: 20 })));
          const el = col('',
            row('', ...boards.flatMap((b, i) => (i ? [h('span', { class: 'cer-plus' }, '＋'), b] : [b]))),
            row('', card('gold', 'total', h('b', null, t('sl.ct.rounds.total', { n: CT_ROUNDS }))), card('', 'tie', h('small', null, t('sl.ct.rounds.tie')))));
          return { el, cues: [{ at: 0.02, run: () => hl(el, '.sl-rb') }, { at: 0.5, run: () => hl(el, '[data-f="total"]') }, { at: 0.8, run: () => hl(el, '[data-f="tie"]') }] };
        },
      },
      {
        // 練習：マスを押す → 回す → 置く（成績に関係しない）
        id: 'practice', title: t('sl.ct.practice.t'), text: t('sl.ct.practice.v'),
        build: () => {
          let done: () => void = () => undefined;
          const task = new Promise<void>((res) => { done = res; });
          const occ = new Set<number>();
          let rot = orientsOf(P_NUM)[0].rot;
          let tap: number | null = null;
          let at: CtAt | null = null;
          let placedOk = false;
          const holder = h('div', { class: 'sl-boardbox' });
          const msg = h('div', { class: 'sl-msg' });
          const mine = h('div', { class: 'ct-mypiece sl-mypiece' });
          const rotBtn = button(t('sl.ct.practice.rotate'), () => turn(), { small: true, cls: 'sl-rot' });
          const goBtn = button(t('sl.ct.practice.place'), () => place(), { kind: 'primary', disabled: true, cls: 'sl-place' });
          const say = (k: string) => fig.closest('.vt')?.querySelector('.vt-prompt')?.replaceChildren(t(k));
          const draw = () => {
            const ghost = ghostOf(P_BOARD, P_NUM, at, occ);
            const shown: CtPlaced[] = placedOk && at ? [{ who: 'hero' as CharId, num: P_NUM, cells: cellsAt(P_BOARD, P_NUM, at), at, stone: null, gain: P_NUM }] : [];
            holder.replaceChildren(boardEl({ board: P_BOARD, placed: shown, colorOf: () => 'gold', ghost: placedOk ? null : ghost, cell: 64, onCell: placedOk ? undefined : (i) => onCell(i) }));
            mine.replaceChildren(numBadge(P_NUM), pieceEl(P_NUM, orientsOf(P_NUM).find((o) => o.rot === rot)?.cells ?? shapeOf(P_NUM), 22, 'gold'));
            goBtn.disabled = placedOk || !ghost?.ok;
            rotBtn.disabled = placedOk;
            if (placedOk) hl(fig, null);
            else if (tap === null) hl(fig, '.ct-cell.tap');
            else if (ghost?.ok) { hl(fig, '.sl-place'); say('sl.ct.practice.go'); }
            else { hl(fig, '.sl-rot'); say('sl.ct.practice.turn'); }
          };
          const onCell = (i: number) => {
            tap = i;
            // 押したマスを今の向きで覆う置き方（向きは「回す」で変える。ほかの向きへは勝手に変えない）
            const o = orientsOf(P_NUM).find((x) => x.rot === rot)!;
            const cands = o.cells.map(([cx, cy]) => ({ rot, x: (i % P_BOARD.w) - cx, y: Math.floor(i / P_BOARD.w) - cy }));
            at = cands.find((a) => cellsAt(P_BOARD, P_NUM, a, occ)) ?? cands.find((a) => cellsAt(P_BOARD, P_NUM, a)) ?? cands[0];
            Sound.se('chip');
            draw();
          };
          const turn = () => {
            const os = orientsOf(P_NUM);
            rot = os[(os.findIndex((o) => o.rot === rot) + 1) % os.length].rot;
            if (tap !== null) onCell(tap);
            else { Sound.se('chip'); draw(); }
          };
          const place = () => {
            if (placedOk || !at || !ghostOf(P_BOARD, P_NUM, at, occ)?.ok) return;
            placedOk = true;
            Sound.se('confirm');
            msg.className = 'sl-msg ok';
            msg.textContent = t('sl.ct.practice.ok', { n: P_NUM });
            draw();
            setTimeout(done, 900);
          };
          const fig = row('sl-practice', holder, col('', mine, row('', rotBtn, goBtn), msg));
          draw();
          return { el: fig, task, final: true, prompt: t('sl.ct.practice.tap') };
        },
      },
    ],
  };
}

