/**
 * クラウン・テリトリー v2 の会議（組んだ 2 人が会議室の卓に座ると開く画面。2026-12-15 本人と決めた設計）。
 *
 * - 左に盤を大きく、右に「議題の札 → 2 人の案 → 操作 → 相方の台詞」。操作は台詞のすぐ上に 2〜3 個、× は操作の並びのすぐ右。
 * - 相方が議題を順に出す。取る前：①番号 ②場所 ③守り（石） ④取り合いの読み ⑤決める。
 *   取った後：①読む（置く順に、ほかの人の駒がどこに入りそうかを動かす） ②直す ③決める。
 * - 決める時に「この案でいく／自分の案を出す」。自分の案は相方の案を写した盤を直す形（修正と自作を 1 つに）。
 *   「見比べる」で 2 つの案を並べ、「この案を出す」と相方が性格で乗る・反対・折衷を言う。反対を押し通すと信用が下がる。
 * - ほかの人の石は予想しない（読み合わせはほかの人の駒だけ）。石 1 つで止まる時は赤い印と、相方の「あの人は石を置くかも」の一言。
 * - 決めた場所が置く番にふさがれていたら、合わせなくても破った扱いにしない（ct.ts の blocked）。石は置いても置かなくてもよい。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { adjustRel, rngOf } from '../../core/state';
import type { GameState } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { NPC_BY_ID } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { canOffer, cellsAt, CT_NUMS, CT_ROUNDS, ctGuardStone, ctIdea, ctKeepChance, ctPairSpots, ctReadout, ctTeamPlan, occOf, orientsOf, planVerdict, stockOf, type CtMove, type CtReq, type CtState, type CtStep, type CtTerm, type CtView } from '../../matches/ct';
import { face } from '../art';
import { boardEl, numBadge, pieceEl, type PlanMark } from '../ctboard';
import { button, choose, clear, closeLayer, closeX, h, openLayer, uiScale, uiWidth, type Layer } from '../dom';
import { atFor, colorIn } from './ct';

export interface MeetCtx {
  game: GameState;
  st: () => CtState;
  view: (p?: CharId) => CtView;
  partner: NpcId;
  step: 0 | 1;
  round: number;
  roomName: string;
  live: () => boolean;
  /** 相方が会議室に着いたか */
  arrived: () => boolean;
  nm: (id: CharId) => string;
  /** 相方の台詞（人ごとの台詞。無ければ共通） */
  say: (npc: CharId, key: string, vars?: Record<string, string | number>) => string;
  submit: (m: CtMove) => void;
  npcMove: (p: NpcId, m: CtMove) => boolean;
  /** 主人公の手を、周りの NPC を動かさずに出す（会議で決めた案に、相方の CPU が先に勝手に返事をしないように） */
  heroMove: (m: CtMove) => boolean;
  touched: (p: NpcId) => void;
  onOpen: (close: () => void) => void;
}

type Stage = 'wait' | 'num' | 'spot' | 'guard' | 'clash' | 'read' | 'fix' | 'decide' | 'edit' | 'answer' | 'done';
interface Plan { terms: Record<string, CtTerm>; swap: boolean }
interface Answer { kind: 'yes' | 'oppose' | 'alt'; key: string; alt?: number; loss: number }

const PRE_AGENDA: Stage[] = ['num', 'spot', 'guard', 'clash', 'decide'];
const POST_AGENDA: Stage[] = ['read', 'fix', 'decide'];

export function openCtMeeting(c: MeetCtx): Promise<'done' | 'cancel'> {
  return new Promise((resolve) => {
    const g = c.game;
    const pt = c.partner;
    const pre = c.step === 0;
    const members: CharId[] = ['hero', pt];
    const v0 = c.view();
    const tb = v0.tables[v0.myTable];
    const b = v0.board;
    const col = colorIn(tb);
    const ctxOf = () => buildCtx(g, pt, 'ct', rngOf(g));
    const pron = (m: CharId) => (m === pt ? t('ct2m.me') : t('ct2m.you'));
    const P = NPC_BY_ID[pt]?.personality;
    let layer: Layer;
    let closed = false;
    let iv: ReturnType<typeof setInterval> | undefined;

    // ---------------- 案を作る ----------------
    const fixedOf = (p: Plan) => Object.fromEntries(Object.entries(p.terms).map(([m, tm]) => [m, tm.at]));
    const stonesOf = (p: Plan) => Object.fromEntries(Object.entries(p.terms).map(([m, tm]) => [m, tm.stone]));
    const readOf = (p: Plan): CtStep[] => ctReadout(b, tb, fixedOf(p), stonesOf(p), { hero: c.view().shave });
    const cellsOf = (_m: CharId, tm: CtTerm | undefined) => (tm?.at ? cellsAt(b, tm.num, tm.at) ?? [] : []);

    /** 守りの石：先に置く 1 人が、後に置く相方の場所に入りそうな駒を減らす石 */
    const guardOf = (p: Plan): { by: CharId; cell: number } | null => {
      const [a, z] = members;
      const ta = p.terms[a], tz = p.terms[z];
      if (!ta?.at || !tz?.at) return null;
      if (pre) {
        if (ta.num === tz.num) return null;
        const [e, l] = ta.num < tz.num ? [a, z] : [z, a];
        const stock = stockOf(tb);
        stock[ta.num] -= 1;
        stock[tz.num] -= 1;
        const threats = CT_NUMS.filter((n) => stock[n] > 0 && n > p.terms[e].num && n < p.terms[l].num);
        if (!threats.length) return null;
        const occ = occOf(tb);
        for (const m of members) for (const x of cellsOf(m, p.terms[m])) occ.add(x);
        const cell = ctGuardStone(b, occ, cellsOf(l, p.terms[l]), threats);
        return cell === null ? null : { by: e, cell };
      }
      const idx = (m: CharId) => tb.placeOrder.indexOf(m);
      const [e, l] = idx(a) < idx(z) ? [a, z] : [z, a];
      const between = tb.placeOrder.slice(idx(e) + 1, idx(l)).filter((x) => !members.includes(x));
      if (!between.length) return null;
      const steps = ctReadout(b, tb, fixedOf(p));
      const occ = occOf(tb);
      for (const s of steps) { if (s.cells) for (const x of s.cells) occ.add(x); if (s.who === e) break; }
      const lc = steps.find((s) => s.who === l)?.cells;
      if (!lc) return null;
      const cell = ctGuardStone(b, occ, lc, between.map((x) => tb.picks[x]));
      return cell === null ? null : { by: e, cell };
    };

    /** 相方の案 */
    const partnerPlan = (): Plan => {
      const pv = c.view(pt);
      const terms: Record<string, CtTerm> = {};
      let swap = false;
      if (pre) {
        const req = ctTeamPlan(pv, ctxOf(), 'hero');
        if (req && req.kind === 'propose') { terms[pt] = { num: req.terms[pt].num }; terms.hero = { num: req.terms.hero.num }; swap = !!req.swap; }
        else {
          const n = ctIdea(pv, ctxOf()).num;
          const stock = stockOf(tb);
          stock[n] -= 1;
          terms[pt] = { num: n };
          terms.hero = { num: CT_NUMS.find((x) => stock[x] > 0 && x < n) ?? CT_NUMS.find((x) => stock[x] > 0) ?? n };
        }
        const spots = ctPairSpots(b, { hero: terms.hero.num, [pt]: terms[pt].num }, occOf(tb));
        for (const m of members) if (spots[m]) terms[m].at = spots[m];
      } else {
        for (const m of members) terms[m] = { num: tb.picks[m] };
        // 置く順に、隙間を作らない場所へ（ほかの人も同じように置くと読んだ時の、2 人の場所）
        for (const s of ctReadout(b, tb, {}, {}, { hero: v0.shave })) if (members.includes(s.who) && s.at && s.cut === undefined) terms[s.who].at = s.at;
      }
      const p: Plan = { terms, swap };
      const gd = guardOf(p);
      if (gd) p.terms[gd.by].stone = gd.cell;
      // 取った後：石を入れて読み直すと、決めた場所が先の人に取られる時は、空きそうな所へ置き直す（相方が「取られそう」な案を出さない）
      if (!pre) for (let k = 0; k < 2; k++) {
        const steps = readOf(p);
        const lost = members.filter((m) => steps.find((x) => x.who === m)?.lost);
        if (!lost.length) break;
        for (const m of lost) { const alt = ctReadout(b, tb, { ...fixedOf(p), [m]: undefined }, stonesOf(p)).find((x) => x.who === m); if (alt?.at && alt.cut === undefined) p.terms[m].at = alt.at; else delete p.terms[m].at; }
      }
      return p;
    };

    /** 2 人の見込み（取った後）：置ける駒の点。ふさがれそう・石 1 つで止まる・入る場所が少ないは減らす */
    const scoreOf = (steps: CtStep[]) => members.reduce((a, m) => {
      const s = steps.find((x) => x.who === m);
      if (!s) return a;
      let v = s.cells ? s.num : 0;
      if (s.lost) v -= s.num * 0.3;
      if (s.choke !== null) v -= s.num * 0.4;
      else if (s.count <= 2) v -= s.num * 0.15;
      return a + v;
    }, 0);

    // ---------------- 状態 ----------------
    const existing = (): Plan | null => {
      const o = [...c.st().offers].reverse().find((x) => x.round === c.round && x.kind === 'propose' && (x.step ?? 0) === c.step && x.terms && members.every((m) => [x.from, ...x.to].includes(m)) && x.to.every((y) => x.replies[y] === 'yes'));
      return o ? { terms: structuredClone(o.terms!), swap: !!o.swap } : null;
    };
    const theirs = partnerPlan();
    let mine: Plan | null = null;
    let shown: 'theirs' | 'mine' = 'theirs';
    const prev = existing();
    let agreed: Plan | null = prev;
    let stage: Stage = prev ? 'done' : c.arrived() ? (pre ? 'num' : 'read') : 'wait';
    let readN = 0;
    let answer: Answer | null = null;
    let comparing = false;
    let sel: CharId = 'hero';
    let mode: 'piece' | 'stone' = 'piece';
    let rot = orientsOf(theirs.terms.hero.num)[0].rot;
    let note = '';
    const plan = (): Plan => (stage === 'done' && agreed ? agreed : shown === 'mine' && mine ? mine : theirs);
    const readout = () => readOf(plan());

    // ---------------- 相方の台詞 ----------------
    const heardBy = (q: CharId) => {
      const all = [...c.view().heard, ...c.view(pt).heard].filter((x) => x.round === c.round && x.from === q && typeof x.num === 'number');
      return all.length ? (all[all.length - 1].num as number) : null;
    };
    const lineNow = (): string => {
      const p = plan();
      const a = p.terms[pt], z = p.terms.hero;
      switch (stage) {
        case 'wait': return '';
        case 'num': {
          const owe = c.view(pt).swaps.some((x) => x.round === c.round - 1 && x.debtor === pt && x.creditor === 'hero');
          if (owe) return c.say(pt, 'm_num_owe', { a: a.num, b: z.num });
          if (p.swap) return c.say(pt, 'm_num_swap', { a: a.num, b: z.num });
          return c.say(pt, a.num > z.num ? 'm_num' : 'm_num_give', { a: a.num, b: z.num });
        }
        case 'spot': return c.say(pt, a.at && z.at ? 'm_spot' : 'm_spot_none');
        case 'guard': {
          const by = members.find((m) => p.terms[m].stone !== undefined);
          if (by) return c.say(pt, 'm_guard', { who: pron(by), who2: pron(members.find((m) => m !== by)!) });
          return c.say(pt, a.num === z.num ? 'm_noguard' : 'm_noguard_none');
        }
        case 'clash': {
          const mineNums = [a.num, z.num];
          for (const q of tb.order) {
            if (members.includes(q)) continue;
            const n = heardBy(q);
            if (n === null || !mineNums.includes(n)) continue;
            const first = tb.order.indexOf(q) < Math.min(...members.map((m) => tb.order.indexOf(m)));
            return c.say(pt, first ? 'm_clash' : 'm_clash_after', { name: c.nm(q), n });
          }
          return c.say(pt, 'm_clash_none');
        }
        case 'read': {
          const steps = readout();
          if (readN === 0) return c.say(pt, 'm_read_start');
          const s = steps[readN - 1];
          if (!s) return c.say(pt, 'm_read_end');
          if (!members.includes(s.who)) return c.say(pt, s.cells ? 'm_r_other' : 'm_r_other_none', { name: c.nm(s.who), n: s.num });
          const who = pron(s.who);
          if (!s.cells) return c.say(pt, 'm_r_team_none', { who, n: s.num });
          let txt = c.say(pt, s.lost ? 'm_r_team_lost' : 'm_r_team', { who, n: s.num, k: s.count > 20 ? t('ct2m.many') : s.count });
          if (s.choke !== null) {
            txt += c.say(pt, 'm_r_choke');
            const before = steps.slice(0, readN - 1).filter((x) => !members.includes(x.who)).map((x) => x.who);
            const sly = before.filter((x) => x !== 'hero').sort((x, y) => (NPC_BY_ID[y as NpcId]?.personality.scheming ?? 0) - (NPC_BY_ID[x as NpcId]?.personality.scheming ?? 0))[0];
            if (sly && (NPC_BY_ID[sly as NpcId]?.personality.scheming ?? 0) >= 50) txt += c.say(pt, 'm_habit', { name: c.nm(sly) });
          }
          return txt;
        }
        case 'fix': return fixLine;
        case 'decide': return c.say(pt, 'm_decide');
        case 'edit': return c.say(pt, 'm_edit');
        case 'answer': {
          if (!answer) return '';
          return c.say(pt, answer.key, { n: answer.alt ?? 0 });
        }
        case 'done': return note || c.say(pt, pre ? 'm_done' : 'm_done_post');
      }
    };

    /** 取った後の「直す」：相方が読み合わせを見て、場所・守りの石・削る権利を提案する */
    let fixLine = '';
    const runFix = () => {
      const steps = readOf(theirs);
      const parts: string[] = [];
      for (const m of members) {
        const s = steps.find((x) => x.who === m);
        if (s?.lost) {
          // 決めた場所が先の人に取られそう：空きそうな所へ
          const alt = ctReadout(b, tb, { ...fixedOf(theirs), [m]: undefined }, stonesOf(theirs)).find((x) => x.who === m);
          if (alt?.at && alt.cut === undefined) { theirs.terms[m].at = alt.at; parts.push(c.say(pt, 'm_fix_move', { who: pron(m) })); }
        }
      }
      const gd = guardOf(theirs);
      for (const m of members) delete theirs.terms[m].stone;
      if (gd) { theirs.terms[gd.by].stone = gd.cell; parts.push(c.say(pt, 'm_fix_stone', { who: pron(gd.by), who2: pron(members.find((x) => x !== gd.by)!) })); }
      const after = readOf(theirs);
      const hs = after.find((x) => x.who === 'hero');
      if (hs && !hs.cells && c.view().canShave) parts.push(c.say(pt, 'm_fix_shave', { n: hs.num }));
      const ps = after.find((x) => x.who === pt);
      if (ps && !ps.cells) parts.push(c.say(pt, 'm_fix_self'));
      if (!parts.length) parts.push(c.say(pt, 'm_fix_ok'));
      fixLine = parts.join('');
    };

    // ---------------- 決める ----------------
    const finalize = (p: Plan, from: 'partner' | 'hero', pushed = false, loss = 0): boolean => {
      if (!c.live()) return false;
      const terms = structuredClone(p.terms);
      const swap = pre && p.swap && c.round < CT_ROUNDS - 1;
      if (from === 'partner') {
        const req: CtReq = { kind: 'propose', to: ['hero'], terms, board: true, ...(swap ? { swap: true } : {}) };
        if (!canOffer(c.st(), pt, req)) return false;
        // 出した後に周りの NPC が動いて申し出が増えることがあるので、末尾ではなく「この 2 人の新しい申し出」を探す
        const before = c.st().offers.length;
        if (!c.npcMove(pt, { t: 'offer', ...req })) return false;
        const o = c.st().offers.slice(before).find((x) => x.from === pt && x.kind === 'propose' && x.to.includes('hero'));
        if (!o) return false;
        if (!o.delivered) c.npcMove(pt, { t: 'deliver', offer: o.id });
        c.submit({ t: 'reply', offer: o.id, yes: true });
        if (o.replies.hero !== 'yes') return false;
      } else {
        const req: CtReq = { kind: 'propose', to: [pt], terms, board: true, ...(swap ? { swap: true } : {}) };
        if (!canOffer(c.st(), 'hero', req)) return false;
        const before = c.st().offers.length;
        if (!c.heroMove({ t: 'offer', ...req })) return false;
        const o = c.st().offers.slice(before).find((x) => x.from === 'hero' && x.kind === 'propose' && x.to.includes(pt));
        if (!o) return false;
        const ctx = ctxOf();
        const keep = pushed ? ctx.rng.chance(ctKeepChance(ctx, ['hero'], loss)) : true;
        if (!c.npcMove(pt, { t: 'reply', offer: o.id, yes: true, tone: 'plan_yes', keep })) return false;
        // 反対を押し通した：相方の信用と気持ちが少し下がる
        if (pushed) adjustRel(g, pt, 'hero', { trust: -4, like: -3 });
      }
      c.touched(pt);
      agreed = structuredClone(p);
      stage = 'done';
      return true;
    };

    const ask = () => {
      if (!mine) return;
      const pv = planVerdict(c.view(pt), ctxOf(), 'hero', mine.terms, pre && mine.swap);
      if (pv.verdict === 'alt' && pv.alt !== undefined) answer = { kind: 'alt', key: 'm_ans_alt', alt: pv.alt, loss: pv.loss };
      else if (pv.verdict === 'no') answer = { kind: 'oppose', key: pv.reason === 'distrust' || pv.reason === 'hostile' ? 'm_ans_distrust' : pv.reason === 'taken' ? 'm_ans_taken' : 'm_ans_loss', loss: pv.loss };
      else if (!pre) {
        // 取った後：読み合わせで見比べて、相方の案より悪ければ反対（言いなりな人は不安でも合わせる）
        const sm = scoreOf(readOf(mine)), sth = scoreOf(readOf(theirs));
        if (sm < sth - 0.5) answer = (P?.followership ?? 50) >= 65 ? { kind: 'yes', key: 'm_ans_yes_doubt', loss: 0 } : { kind: 'oppose', key: 'm_ans_risky', loss: sth - sm };
        else answer = { kind: 'yes', key: 'm_ans_yes', loss: 0 };
      } else answer = { kind: 'yes', key: 'm_ans_yes', loss: pv.loss };
      stage = 'answer';
      Sound.se(answer.kind === 'yes' ? 'confirm' : 'chip');
      if (answer.kind === 'yes') { if (!finalize(mine, 'hero')) { close('cancel'); return; } note = c.say(pt, answer.key); }
      draw();
    };

    // ---------------- 自分の案の編集 ----------------
    const occFor = (who: CharId) => {
      const o = occOf(tb);
      const p = mine!;
      for (const m of members) {
        if (m !== who) for (const x of cellsOf(m, p.terms[m])) o.add(x);
        const st = p.terms[m].stone;
        if (st !== undefined) o.add(st);
      }
      return o;
    };
    const onCell = (i: number) => {
      if (stage !== 'edit' || !mine) return;
      const tm = mine.terms[sel];
      if (mode === 'stone') {
        if (members.some((m) => cellsOf(m, mine!.terms[m]).includes(i)) || occOf(tb).has(i)) { Sound.se('error'); return; }
        for (const m of members) if (m !== sel && mine.terms[m].stone === i) delete mine.terms[m].stone;
        if (tm.stone === i) delete tm.stone; else tm.stone = i;
      } else {
        const occ = occFor(sel);
        const at = atFor(v0, tm.num, i, rot, occ);
        if (!at || !cellsAt(b, tm.num, at, occ)) { Sound.se('error'); return; }
        tm.at = at;
        rot = at.rot;
        // 石が新しい場所に重なったら外す
        for (const m of members) { const st = mine.terms[m].stone; if (st !== undefined && cellsAt(b, tm.num, at)?.includes(st)) delete mine.terms[m].stone; }
      }
      comparing = false;
      Sound.se('chip');
      draw();
    };
    const changeNum = async () => {
      if (!mine || !pre) return;
      const stock = stockOf(tb);
      const other = mine.terms[members.find((m) => m !== sel)!].num;
      const pick = await choose<number | null>(t('ct2m.numTitle', { name: c.nm(sel) }), t('ct2m.numNote'), [
        ...CT_NUMS.filter((n) => stock[n] > 0 && (n !== other || stock[n] > 1)).map((n) => ({ label: t('ct.numLabel', { n }), value: n as number | null, kind: n === mine!.terms[sel].num ? ('primary' as const) : undefined })),
        { label: t('common.cancel'), value: null },
      ], { pauses: false, cancel: null, closeX: true });
      if (pick === null || !mine || closed) return;
      mine.terms[sel] = { num: pick };
      rot = orientsOf(pick)[0].rot;
      if (mine.terms.hero.num === mine.terms[pt].num) mine.swap = false;
      comparing = false;
      draw();
    };

    // ---------------- 画面 ----------------
    const body = h('div', { class: 'ctm-right' });
    const left = h('div', { class: 'ctm-left' });
    // 画面は論理座標（--ui-scale で縮む）。盤は左に、高さいっぱい・幅の 55% まで
    // 盤の大きさ：安全域（iPhone の切り欠き）を除いた幅と高さに収める
    const safe = (v: string) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)) || 0;
    const cellPx = () => Math.max(36, Math.floor(Math.min((window.innerHeight / uiScale() - 44 - safe('--safe-top') - safe('--safe-bottom')) / b.h, ((uiWidth() - safe('--safe-left') - safe('--safe-right')) * 0.55) / b.w, 96)));

    const marks = (): { plans: PlanMark[]; chokes: number[] } => {
      const plans: PlanMark[] = [];
      const chokes: number[] = [];
      const p = plan();
      if (stage === 'wait' || stage === 'num') return { plans, chokes };
      if (!pre && (stage === 'read' || stage === 'fix' || stage === 'decide' || stage === 'edit' || stage === 'answer' || stage === 'done')) {
        const steps = readOf(p);
        const n = stage === 'read' ? readN : steps.length;
        steps.slice(0, n).forEach((s, i) => {
          const focus = stage === 'read' && i === n - 1;
          if (!s.cells) return;
          if (members.includes(s.who)) {
            plans.push({ cells: s.cells, color: col(s.who), who: s.who, num: s.num, focus, ...(s.stone !== null ? { stone: s.stone } : {}) });
            if (s.choke !== null) chokes.push(s.choke);
          } else plans.push({ cells: s.cells, color: col(s.who), who: s.who, num: s.num, guess: true, focus });
        });
        if (stage === 'edit') for (const m of members) if (!plans.some((x) => x.who === m)) plans.push({ cells: cellsOf(m, p.terms[m]), color: col(m), who: m, num: p.terms[m].num, ...(p.terms[m].stone !== undefined ? { stone: p.terms[m].stone } : {}) });
        return { plans, chokes };
      }
      for (const m of members) {
        const tm = p.terms[m];
        const showStone = stage !== 'spot';
        plans.push({ cells: cellsOf(m, tm), color: col(m), who: m, num: tm.num, focus: stage === 'spot' || (stage === 'edit' && sel === m), ...(showStone && tm.stone !== undefined ? { stone: tm.stone } : {}) });
      }
      return { plans, chokes };
    };

    const agendaEl = () => {
      const list = pre ? PRE_AGENDA : POST_AGENDA;
      const cur = stage === 'edit' || stage === 'answer' || stage === 'done' ? 'decide' : stage;
      const ci = list.indexOf(cur as Stage);
      return h('div', { class: 'ctm-agenda' }, list.map((x, i) => h('span', { class: `ctm-chip${i < ci || stage === 'done' ? ' done' : ''}${i === ci && stage !== 'done' ? ' now' : ''}` }, h('b', null, String(i + 1)), t(`ct2m.ag.${x}`))));
    };

    const rowsEl = () => {
      const p = plan();
      const steps = !pre && stage !== 'wait' ? readOf(p) : [];
      const editing = stage === 'edit';
      return h('div', { class: 'ctm-rows' },
        h('div', { class: 'ctm-which small' }, stage === 'done' ? t('ct2m.agreed') : shown === 'mine' ? t('ct2m.mine') : t('ct2m.theirs', { name: c.nm(pt) })),
        members.map((m) => {
          const tm = p.terms[m];
          const s = steps.find((x) => x.who === m);
          const info: string[] = [];
          if (stage !== 'num' && stage !== 'wait') info.push(tm.at ? t('ct2m.spotSet') : t('ct2m.spotNone'));
          if (tm.stone !== undefined && stage !== 'num' && stage !== 'spot') info.push(t('ct2m.stoneSet'));
          if (s && (stage !== 'read' || readN > steps.indexOf(s))) info.push(!s.cells ? t('ct2m.noFit') : s.choke !== null ? t('ct2m.choke', { k: s.count }) : t('ct2m.fits', { k: s.count > 20 ? '20+' : s.count }));
          const order = pre ? null : tb.placeOrder.indexOf(m) + 1;
          return h('div', { class: `ctm-row${editing && sel === m ? ' sel' : ''}${editing ? ' tap' : ''}`, onclick: editing ? () => { Sound.se('select'); sel = m; rot = tm.at?.rot ?? orientsOf(tm.num)[0].rot; draw(); } : undefined },
            face(m), h('span', { class: `ct-dot c-${col(m)}` }), h('b', { class: 'nm' }, c.nm(m)),
            stage === 'wait' ? null : numBadge(tm.num, 'sm'),
            order ? h('small', { class: 'dim' }, t('ct2m.order', { k: order })) : null,
            h('small', { class: `ctm-info${s && !s.cells ? ' bad' : s?.choke !== null && s ? ' warn' : ''}` }, info.join('・')),
            editing && pre && sel === m ? button(t('ct2m.cmd.num'), () => void changeNum(), { small: true }) : null);
        }),
        // 見比べる間は、交代の約束は比べる欄に出すので、ここでは出さない（右の欄に収める）
        pre && p.swap && stage !== 'num' && stage !== 'wait' && !comparing ? h('div', { class: 'ctm-swap small' }, t('ct2.swapOn')) : null,
        editing && !comparing && pre && mine && c.round < CT_ROUNDS - 1 && mine.terms.hero.num !== mine.terms[pt].num
          ? h('label', { class: `ct-pb-swap small${mine.swap ? ' on' : ''}` }, h('input', { type: 'checkbox', checked: mine.swap, onchange: (e: Event) => { mine!.swap = (e.target as HTMLInputElement).checked; comparing = false; Sound.se('chip'); draw(); } }),
            h('span', null, t('ct2.swapLabel', { name: c.nm(mine.terms.hero.num > mine.terms[pt].num ? 'hero' : pt) }))) : null);
    };

    /** 取った後：置く順の札（読み合わせの進み） */
    const orderEl = () => {
      if (pre || stage === 'wait') return null;
      const steps = readout();
      return h('div', { class: 'ctm-order' }, steps.map((s, i) => {
        const shownNow = stage !== 'read' || i < readN;
        return h('div', { class: `ctm-oc${stage === 'read' && i === readN - 1 ? ' now' : ''}${members.includes(s.who) ? ' team' : ''}${shownNow && !s.cells ? ' ng' : ''}` },
          h('span', { class: 'k' }, String(tb.placeOrder.indexOf(s.who) + 1)), face(s.who), numBadge(s.num, 'sm'));
      }));
    };

    const compareEl = () => {
      if (!comparing || !mine) return null;
      const col2 = (p: Plan, label: string) => {
        if (pre) {
          const sum = p.terms.hero.num + p.terms[pt].num;
          return h('div', { class: 'ctm-cmp-col' }, h('b', null, label), h('div', null, t('ct2m.cmpSum', { n: sum })), h('div', { class: 'dim' }, t('ct2m.cmpNums', { a: p.terms.hero.num, b: p.terms[pt].num })), p.swap ? h('div', { class: 'gold' }, t('ct2.swapOn')) : null);
        }
        const steps = readOf(p);
        const pts = members.reduce((a, m) => a + (steps.find((x) => x.who === m)?.cells ? p.terms[m].num : 0), 0);
        const risky = members.filter((m) => { const s = steps.find((x) => x.who === m); return !!s && (s.choke !== null || s.lost); }).length;
        const miss = members.filter((m) => !steps.find((x) => x.who === m)?.cells).length;
        return h('div', { class: 'ctm-cmp-col' }, h('b', null, label), h('div', null, t('ct2m.cmpPts', { n: pts })), h('div', { class: risky ? 'warn' : 'dim' }, t('ct2m.cmpRisk', { n: risky })), miss ? h('div', { class: 'bad' }, t('ct2m.cmpMiss', { n: miss })) : null);
      };
      return h('div', { class: 'ctm-cmp small' }, col2(theirs, t('ct2m.theirsShort', { name: c.nm(pt) })), col2(mine, t('ct2m.mineShort')));
    };

    const cmds = (): HTMLButtonElement[] => {
      const B = (label: string, run: () => void, kind?: 'primary' | 'ghost') => button(label, () => { if (closed) return; run(); }, { small: true, ...(kind ? { kind } : {}) });
      const next = (to: Stage) => () => { stage = to; Sound.se('chip'); draw(); };
      switch (stage) {
        case 'wait': return [];
        case 'num': return [B(t('ct2m.cmd.next'), next('spot'), 'primary')];
        case 'spot': return [B(t('ct2m.cmd.next'), next('guard'), 'primary')];
        case 'guard': return [B(t('ct2m.cmd.next'), next('clash'), 'primary')];
        case 'clash': return [B(t('ct2m.cmd.next'), next('decide'), 'primary')];
        case 'read': {
          const n = readout().length;
          if (readN >= n) return [B(t('ct2m.cmd.next'), () => { runFix(); stage = 'fix'; Sound.se('chip'); draw(); }, 'primary')];
          return [B(t('ct2m.cmd.readNext'), () => { readN++; Sound.se('chip'); draw(); }, 'primary'), B(t('ct2m.cmd.readAll'), () => { readN = n; Sound.se('chip'); draw(); })];
        }
        case 'fix': return [B(t('ct2m.cmd.next'), next('decide'), 'primary')];
        case 'decide': return [
          B(t('ct2m.cmd.ok'), () => { if (!finalize(theirs, 'partner')) { close('cancel'); return; } Sound.se('confirm'); note = ''; draw(); }, 'primary'),
          B(t('ct2m.cmd.own'), () => { mine = structuredClone(theirs); shown = 'mine'; sel = 'hero'; mode = 'piece'; rot = mine.terms.hero.at?.rot ?? orientsOf(mine.terms.hero.num)[0].rot; stage = 'edit'; comparing = false; Sound.se('chip'); draw(); }),
        ];
        case 'edit': return [
          B(t('ct2m.cmd.submit'), ask, 'primary'),
          B(comparing ? t('ct2m.cmd.compareOff') : t('ct2m.cmd.compare'), () => { comparing = !comparing; Sound.se('chip'); draw(); }),
          B(t('ct2m.cmd.back'), () => { shown = 'theirs'; mine = null; stage = 'decide'; comparing = false; Sound.se('chip'); draw(); }, 'ghost'),
        ];
        case 'answer': {
          if (!answer || answer.kind === 'yes') return [];
          const out = [];
          if (answer.kind === 'alt' && answer.alt !== undefined) out.push(B(t('ct2m.cmd.alt', { n: answer.alt }), () => { const me = mine!; me.terms[pt] = { ...me.terms[pt], num: answer!.alt! }; delete me.terms[pt].at; const sp = ctPairSpots(b, { hero: me.terms.hero.num, [pt]: me.terms[pt].num }, occOf(tb)); for (const m of members) { if (sp[m]) me.terms[m].at = sp[m]; delete me.terms[m].stone; } if (!finalize(me, 'hero')) { close('cancel'); return; } note = c.say(pt, 'm_ans_yes'); Sound.se('confirm'); draw(); }, 'primary'));
          out.push(B(t('ct2m.cmd.adopt'), () => { if (!finalize(theirs, 'partner')) { close('cancel'); return; } shown = 'theirs'; note = c.say(pt, 'm_ans_back'); Sound.se('confirm'); draw(); }, answer.kind === 'oppose' ? 'primary' : undefined));
          out.push(B(t('ct2m.cmd.push'), () => { if (!finalize(mine!, 'hero', true, answer!.loss)) { close('cancel'); return; } note = c.say(pt, 'm_ans_push'); Sound.se('chip'); draw(); }));
          return out;
        }
        case 'done': return c.live() ? [B(t('ct2m.cmd.redo'), () => { agreed = null; shown = 'theirs'; mine = null; note = ''; stage = 'decide'; Sound.se('chip'); draw(); }, 'ghost')] : [];
      }
    };

    const editTools = () => {
      if (stage !== 'edit' || !mine) return null;
      const tm = mine.terms[sel];
      const os = orientsOf(tm.num);
      return h('div', { class: 'ctm-tools' },
        h('small', { class: 'gold' }, t('ct.board.editing', { name: c.nm(sel) })),
        pieceEl(tm.num, os.find((o) => o.rot === rot)?.cells ?? os[0].cells, 9, col(sel)),
        button(t('ct.rotate'), () => { rot = os[(os.findIndex((o) => o.rot === rot) + 1) % os.length].rot; if (tm.at) { const occ = occFor(sel); const cells = cellsOf(sel, tm); const anchor = cells[0]; if (anchor !== undefined) { const at = atFor(v0, tm.num, anchor, rot, occ); if (at && cellsAt(b, tm.num, at, occ)) { tm.at = at; rot = at.rot; } } } Sound.se('chip'); draw(); }, { small: true, disabled: os.length < 2 }),
        button(mode === 'stone' ? t('ct2m.cmd.piece') : t('ct2m.cmd.stone'), () => { mode = mode === 'stone' ? 'piece' : 'stone'; Sound.se('chip'); draw(); }, { small: true, cls: mode === 'stone' ? 'on' : '' }),
        tm.stone !== undefined ? button(t('ct2m.cmd.noStone'), () => { delete tm.stone; comparing = false; draw(); }, { small: true, kind: 'ghost' }) : null);
    };

    const draw = () => {
      if (closed) return;
      clear(left);
      const mk = marks();
      left.append(boardEl({ board: b, placed: tb.placed, colorOf: col, plans: mk.plans, chokes: mk.chokes, cell: cellPx(), onCell: stage === 'edit' ? onCell : undefined }));
      clear(body);
      const say = stage === 'wait' ? t('ct2m.waiting', { name: c.nm(pt) }) : lineNow();
      const x = closeX(t('strat.closeMenu'), () => close(stage === 'done' ? 'done' : 'cancel'), 'ctm-x');
      body.append(
        h('div', { class: 'ctm-head' }, h('b', null, t('ct2m.title', { room: c.roomName, name: c.nm(pt) })), h('small', { class: 'dim' }, t(pre ? 'ct2.step0' : 'ct2.step1'))),
        agendaEl(),
        h('div', { class: 'ctm-mid' }, rowsEl(), orderEl(), compareEl(), comparing ? null : editTools(),
          stage === 'edit' ? h('div', { class: 'dim small' }, t(pre ? 'ct2m.editHow' : 'ct2m.editHowPost')) : null),
        h('div', { class: 'ctm-cmdrow' }, h('div', { class: 'ctm-cmds' }, cmds()), x),
        h('div', { class: 'ctm-say' }, stage === 'wait' ? null : face(pt), h('div', { class: 'ctm-line' }, say)));
    };

    const close = (r: 'done' | 'cancel') => {
      if (closed) return;
      closed = true;
      if (iv) clearInterval(iv);
      closeLayer(layer);
      G.heroBusy = false;
      resolve(r);
    };
    draw();
    // 会場の案内（「会議室へ」など）が盤の上に残らないように消す
    document.getElementById('toasts')?.replaceChildren();
    layer = openLayer(h('div', { class: 'overlay ctm-overlay' }, h('div', { class: 'ctm' }, left, body)), { pausesClock: false, name: 'hallRoom', onCancel: () => close(stage === 'done' ? 'done' : 'cancel') });
    G.heroBusy = true;
    c.onOpen(() => close(stage === 'done' ? 'done' : 'cancel'));
    iv = setInterval(() => {
      if (closed) return;
      if (!c.live()) { close(stage === 'done' ? 'done' : 'cancel'); return; }
      if (stage === 'wait' && c.arrived()) { stage = pre ? 'num' : 'read'; Sound.se('chip'); draw(); }
    }, 500);
  });
}

