/**
 * 奈落マッチの組み決めの画面（matches/pairdraft.ts。2026-12-11 本人了承）。
 * ツイン・リンク（Q03）・ナンバー・リレー（Q05）の画面の頭で呼ぶ。組み決めの段階なら根回しと指名、
 * 決まった直後なら発表（指名の矢印・両思いの組・「組む」と言ったのに別の人を指名した人）を出す。
 * NPC の返事は人ごとの文（data/pair_draft.json）。声なし。
 */
import { heroAlt } from '../../npc/heroAlt';
import './pairdraft.css';
import DATA from '../../data/pair_draft.json';
import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { activeDeals, rngOf } from '../../core/state';
import { callName } from '../../core/goukonTalk';
import { hashString } from '../../core/rng';
import { fillNames, type CharId } from '../../data/characters';
import { canPair, DRAFT, draftReply, draftTell, type DraftAnswer, type DraftMove, type DraftView } from '../../matches/pairdraft';
import { face } from '../art';
import { button, h, type Child } from '../dom';
import type { MatchUi } from '../matchui';
import type { GameState } from '../../core/types';

type Lines = Record<'yes' | 'maybe' | 'no' | 'tell' | 'hide' | 'offer', string[]>;
const PEOPLE = (DATA as unknown as { people: Record<string, Partial<Lines>> }).people;
interface Said { who: CharId; text: string; kind: DraftAnswer | 'tell' | 'hide' }
interface Local { draftN?: number; draftSaid?: Said[]; draftHeard?: CharId[] }
/** 発表を見終えた組み決め（試合の状態ごと） */
const seen = new WeakMap<object, Set<number>>();

/** 組み決めの返事の文（人ごと。自由時間の「奈落マッチで組もう」の約束の返事にも使う） */
export const pairLine = (state: GameState, day: number, who: CharId, key: keyof Lines, w?: CharId): string => {
  const list = PEOPLE[who]?.[key]?.length ? PEOPLE[who]![key]! : PEOPLE._default[key]!;
  const text = heroAlt(list[hashString(`${state.seed}:${day}:draft:${who}:${key}`) % list.length]);
  return fillNames(w ? text.replace(/\{w\}/g, callName(state, who, w)) : text);
};
const line = (ui: MatchUi, who: CharId, key: keyof Lines, w?: CharId): string => pairLine(ui.state, ui.slot.day, who, key, w);

type V = { phase: string; players: CharId[]; self: CharId | 'spectator'; draft?: DraftView; totals?: Record<string, number> };

/** 組み決めの段階・発表なら、その画面（それ以外は null） */
export function draftScreen(v: V, ui: MatchUi): { main: Child; side: Child } | null {
  const d = v.draft;
  if (!d || v.self === 'spectator') return null;
  const me = v.self;
  if (v.phase === 'team') return d.picked ? waitScreen(ui) : lobby(v, d, ui, me);
  // 発表：決まった直後に 1 回
  const last = d.last;
  const done = seen.get(ui.slot.state as object) ?? new Set<number>();
  const n = (d.n ?? 0);
  if (last && !done.has(n) && Object.keys(last.picks).length) return reveal(v, d, ui, me, n, done);
  return null;
}

function waitScreen(_ui: MatchUi) {
  return { main: h('div', { class: 'pd-wrap' }, h('div', { class: 'm01-big' }, '指名しました'), h('div', { class: 'small dim' }, 'ほかの人の指名を待っています…')), side: null };
}

function lobby(v: V, d: DraftView, ui: MatchUi, me: CharId) {
  const L = ui.local as Local;
  // 組替えの組み決めでは、話せる回数も返事も新しく
  if (L.draftN !== d.n || !L.draftSaid || !L.draftHeard) { L.draftN = d.n; L.draftSaid = []; L.draftHeard = []; }
  const used = L.draftSaid.length;
  const left = Math.max(0, DRAFT.acts - used);
  const others = v.players.filter((p) => p !== me);
  // 組替えの時は、この試合でいま何点かを出す（誰と組むかの材料。朝からの順位はもう古い）
  const rank = (p: CharId) => { if (d.n && v.totals) return `いま ${v.totals[p] ?? 0}点`; const r = ui.state.today.mainRanking ?? []; const i = r.indexOf(p); return i >= 0 ? `今日 ${i + 1}位` : ''; };
  const pledged = (p: CharId) => activeDeals(ui.state, me, p).some((x) => x.kind === 'pledge');
  const ctxOf = (p: CharId) => buildCtx(ui.state, p, ui.slot.id, rngOf(ui.state));
  const full = { hint: d.hint, asked: d.asked, ban: d.ban };
  const ask = (p: CharId) => {
    if (left <= 0) return;
    const ans = draftReply(v.players, full, ctxOf(p), me);
    L.draftSaid!.push({ who: p, text: line(ui, p, ans), kind: ans });
    Sound.se(ans === 'no' ? 'back' : 'confirm');
    ui.submit({ t: 'draftAsk', to: p, ans } satisfies DraftMove);
  };
  const hear = (p: CharId) => {
    if (left <= 0) return;
    const w = draftTell(v.players, full, ctxOf(p), me);
    L.draftHeard!.push(p);
    L.draftSaid!.push({ who: p, text: w ? line(ui, p, 'tell', w) : line(ui, p, 'hide'), kind: w ? 'tell' : 'hide' });
    Sound.se('select');
    ui.rerender();
  };
  const pick = (p: CharId) => { Sound.se('confirm'); ui.submit({ t: 'draftPick', who: p } satisfies DraftMove); };
  // 時間切れ：最後に「組む」と答えた人、いなければ今日の順位がいちばん上の人
  ui.timeoutMove = () => {
    const yes = [...(L.draftSaid ?? [])].reverse().find((x) => x.kind === 'yes');
    return { t: 'draftPick', who: yes?.who ?? [...others].filter((p) => canPair(d, me, p)).sort((a, b) => (d.hint[b] ?? 0) - (d.hint[a] ?? 0))[0] } satisfies DraftMove;
  };
  const askedTo = new Set(d.asked.filter((x) => x.from === me).map((x) => x.to));
  const card = (p: CharId) => {
    const said = [...L.draftSaid!].reverse().find((x) => x.who === p);
    if (!canPair(d, me, p)) {
      return h('div', { class: 'pd-card off' },
        face(p, 'pd-face'),
        h('div', { class: 'pd-name' }, ui.name(p)),
        h('div', { class: 'pd-meta small dim' }, rank(p)),
        h('div', { class: 'pd-said small dim' }, '前半の相方とは組めない'));
    }
    return h('div', { class: `pd-card${said ? ` said-${said.kind}` : ''}` },
      face(p, 'pd-face'),
      h('div', { class: 'pd-name' }, ui.name(p)),
      h('div', { class: 'pd-meta small dim' }, rank(p), pledged(p) ? h('span', { class: 'pd-pledge' }, '組む約束') : null),
      h('div', { class: 'pd-said small' }, said ? `「${said.text}」` : ''),
      h('div', { class: 'pd-btns' },
        button('組もうと頼む', () => ask(p), { small: true, disabled: left <= 0 || askedTo.has(p), why: askedTo.has(p) ? 'この人には、もう頼みました' : '話せる回数を使い切りました' }),
        button('誰と組みたい？', () => hear(p), { small: true, disabled: left <= 0 || L.draftHeard!.includes(p), why: L.draftHeard!.includes(p) ? 'この人には、もう聞きました' : '話せる回数を使い切りました' }),
        button('指名する', () => pick(p), { small: true, kind: 'primary' })));
  };
  const main = h('div', { class: 'pd-wrap' },
    h('div', { class: 'pd-head' },
      h('div', { class: 'm01-big' }, d.n ? '組替えの組み決め' : '組み決め'),
      h('div', { class: 'small' }, `2 人 1 組の相方を決めます。話せるのはあと ${left} 回。最後に全員が同時に 1 人を指名し、両思いの組から決まります。`)),
    h('div', { class: 'pd-cards' }, ...others.map(card)));
  return { main, side: null };
}

function reveal(v: V, d: DraftView, ui: MatchUi, me: CharId, n: number, done: Set<number>) {
  ui.reading = true; // 結果を読んでいる間に、次の出題の時間を減らさない
  const last = d.last!;
  const mutual = (a: CharId, b: CharId | null) => !!b && last.mutual.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
  // 「組む」と答えたのに別の人を指名した人（主人公に関わる分だけ。発表で分かる）
  const broke = d.asked.filter((x) => x.from === me && x.ans === 'yes' && last.picks[x.to] !== me).map((x) => x.to);
  const go = () => {
    done.add(n);
    seen.set(ui.slot.state as object, done);
    Sound.se('select');
    ui.rerender();
  };
  if (!done.has(-1 - n)) { done.add(-1 - n); seen.set(ui.slot.state as object, done); Sound.se(last.pairs.some(([a, b]) => (a === me || b === me) && mutual(a, b)) ? 'rankTop' : broke.length ? 'akcBetray' : 'result'); }
  const row = (p: CharId) => {
    const to = last.picks[p];
    return h('div', { class: `pd-row${mutual(p, to) ? ' mutual' : ''}${p === me ? ' mine' : ''}` },
      face(p, 'pd-face sm'), h('span', null, ui.name(p)), h('span', { class: 'pd-arrow' }, mutual(p, to) ? '↔' : '→'), to ? face(to, 'pd-face sm') : null, h('span', null, to ? ui.name(to) : ''));
  };
  const pairs = last.pairs.map(([a, b]) => h('div', { class: `pd-pair${a === me || b === me ? ' mine' : ''}` }, face(a, 'pd-face sm'), face(b, 'pd-face sm'), h('span', null, `${ui.name(a)}・${ui.name(b)}`)));
  const main = h('div', { class: 'pd-wrap' },
    h('div', { class: 'm01-big' }, d.n ? '組替えの組み決めの結果' : '組み決めの結果'),
    h('div', { class: 'pd-reveal' },
      h('div', { class: 'pd-col' }, h('div', { class: 'small dim' }, '指名'), ...v.players.map(row)),
      h('div', { class: 'pd-col' }, h('div', { class: 'small dim' }, '決まった組'), ...pairs)),
    ...broke.map((p) => h('div', { class: 'pd-broke small' }, `${ui.name(p)}は「組む」と言ったのに、別の人を指名した。`)),
    button('試合へ', go, { kind: 'primary', autofocus: true }));
  return { main, side: null };
}
