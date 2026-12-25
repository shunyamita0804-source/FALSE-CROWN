/**
 * DAY1 試作（docs/day1_proto.md）の進行の部品。描画から独立。
 *
 * 自己紹介 → アセンブルパズル（個人 3 ラウンド）→ 最終順位の発表 → 交流の自由時間 → クラウン・ゲートのルール説明・本戦
 * → 今までの結果・報酬・棟分け。
 *
 * - 試作は開発者メニューから始めた大会だけ（state.flags.proto === 'day1'）。本番の日程・抽選には入れない。
 * - アセンブルパズルの最終順位は state.tiePriority に残し、大会中の同点時の優先順位に使う（いまはクラウン・ゲートだけ。
 *   ほかの競技への適用は、競技ごとの引き分けの決まりとの関係を本人が決めてから。docs/day1_proto.md の「同点処理の洗い出し」）。
 * - テストの成績は「パズルの実績」として全員に公開する。全競技の強さ・信用・交渉力が分かった扱いにはしない。
 */
import { heroAlt } from '../npc/heroAlt';
import { callS, fillPerson, fixCalls } from '../npc/lineCtx';
import { addFriend, friendAsRel, friendOf, FRIEND, isTrueAlly, keptTrust, rankToRespect } from './friendship';
import { isLover } from './lover';
import { sameAlliance } from './bonds';
import { heroHonestNpc } from './rival';
import LINES from '../data/gate_lines.json';
import type { CharId, NpcId } from '../data/characters';
import { NPC_BY_ID } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { lineIf, lineText, rankWord } from '../i18n/data';
import { ASM_ENGINE, type AsmState } from '../matches/asm';
import { CG_DEAL, dealOn, GATES, membersOf, payerOf, renewed, type CgState, type Gate } from '../matches/cg';
import { drawDailyMains } from './lineup';
import { loadMeta, saveMeta } from '../save/save';
import { nextCinPast } from '../matches/cin';
import { Rng } from './rng';
import { newSlot } from './runner';
import { activeDeals, adjustRel, aliveIds, fact, nameOf, publish } from './state';
import type { MatchEngine } from '../matches/types';
import type { GameState, MatchSlot } from './types';
import { noteCoop, noteMate, noteHeroGate } from './aftermath';
import { matchRel, matchTrust } from './wing';

type LineKey = keyof (typeof LINES)['generic'];
const TABLE = LINES as unknown as Record<string, Partial<Record<LineKey, string[]>>>;

export const isProto = (s: GameState | null | undefined) => s?.flags.proto === 'day1';

export const gateName = (g: Gate) => t(`cg.gate.${g}`);

/** 英語の台詞の中の門は「Red Gate」と呼ぶ（日本語の gateName は「赤の門」、英語の画面の札は「Red」だけ） */
const gateWord = (v: string): string => { const g = getLang() === 'ja' ? undefined : GATES.find((x) => gateName(x) === v); return g ? t(`cgx.door.${g}`) : v; };

/** 人物の台詞（無ければ共通）。{gate} などを埋める */
export function gateLine(who: CharId, key: LineKey | string, vars: Record<string, string | number> = {}, pick = 0): string {
  const k = key as LineKey, at = (list: string[] | undefined): string | undefined => list?.[Math.abs(pick) % list.length];
  const own = at(TABLE[who]?.[k]), common = at(TABLE.generic[k]) ?? '';
  const raw = heroAlt((own && lineIf(own)) ?? lineText(common));
  const all: Record<string, string | number> = vars.name ? { ...vars, nameS: getLang() === 'ja' ? callS(who, String(vars.name)) : vars.name } : vars;
  const line = Object.entries(all).reduce((x, [key2, v]) => fillPerson(who, x, key2, key2 === 'rank' ? rankWord(Number(v)) : gateWord(String(v))), raw).replace(/\{\w+\}/g, '');
  return fixCalls(who, line.split('あなたさん').join('あなた'));
}

// ---------------- アセンブルパズル ----------------

/** テストの試合（無ければ作る）。参加は生きている全員 */
export function assemblySlot(s: GameState): MatchSlot {
  if (!s.assembly || s.assembly.slot.day !== s.day) s.assembly = { slot: newSlot(s, 'asm', aliveIds(s), 'main'), done: false };
  return s.assembly.slot;
}

/** テストを終えた：最終順位を同点時の優先順位として保存し、成績を公開する（何度呼んでも 1 回だけ） */
export function finishAssembly(s: GameState): CharId[] {
  const a = s.assembly;
  if (!a) return s.tiePriority ?? [];
  if (a.done && s.tiePriority) return s.tiePriority;
  const st = a.slot.state as AsmState;
  const order = ASM_ENGINE.ranking(st).flat();
  s.tiePriority = order;
  a.done = true;
  // パズルの順位で、全員の尊敬が変わる（2026-12-06 本人：1 位 15、2 位から 10・9・8…。友好度は動かさない）
  rankToRespect(s, order, 'asm');
  const rows = ASM_ENGINE.view(st, 'spectator').rows;
  publish(s, {
    kind: 'result',
    text: t('tr.asmRanking', { list: order.map((id, i) => `${i + 1}.${nameOf(s, id)}`).join(' ') }),
    truth: true,
    about: order,
    value: 0,
    tags: ['result', 'assembly'],
  });
  s.board.push({ day: s.day, text: t('tr.asmBoard', { day: s.day, name: nameOf(s, order[0]) }) });
  fact(s, 'assembly_result', order, 'アセンブルパズルの最終順位', { order, totals: Object.fromEntries(rows.map((r) => [r.id, r.total])) });
  return order;
}

/** テストの順位（1 から）。テスト前・試作の外は null */
export function testRank(s: GameState, id: CharId): number | null {
  const i = s.tiePriority?.indexOf(id) ?? -1;
  return i >= 0 ? i + 1 : null;
}

/**
 * アセンブルパズルの優先順位を、その競技の同点に使うか（本人の決定 2026-11-29）。
 * 通常のクラウン・マッチ（主得点 → 既存の副得点 → 優先順位）とクラウン・ゲート（合計点 → 優先順位）だけ。
 * 奈落マッチ（脱落は競技内の決着）・決勝（旧 M11 と fin。再戦）・裏ゲーム（H02 の返金など）・生活の遊び（引き分けが正式な結果）には使わない。
 * テストをしていない大会（旧セーブ）は優先順位が無いので、今までの同点処理のまま。
 */
export function usesTiePriority(s: GameState, matchId: string, kind: MatchSlot['kind']): boolean {
  return kind === 'main' && matchId !== 'm11' && matchId !== 'fin' && !!s.tiePriority?.length;
}

/**
 * 競技の順位（同点のまとまり）を、優先順位で分ける。分けたまとまりは splits に（上から順に）返す。
 * 優先順位に載っていない人がいるまとまりは分けない（今までの決定戦へ）。
 */
export function splitByPriority(s: GameState, matchId: string, kind: MatchSlot['kind'], groups: CharId[][]): { groups: CharId[][]; splits: CharId[][] } {
  if (!usesTiePriority(s, matchId, kind)) return { groups, splits: [] };
  const pr = s.tiePriority!;
  const out: CharId[][] = [];
  const splits: CharId[][] = [];
  for (const g of groups) {
    if (g.length < 2 || !g.every((p) => pr.includes(p))) { out.push(g); continue; }
    const order = [...g].sort((a, b) => pr.indexOf(a) - pr.indexOf(b));
    splits.push(order);
    for (const p of order) out.push([p]);
  }
  return { groups: out, splits };
}

/**
 * 競技の中で優先順位を使う競技の、優先順位で決まった所（結果の画面の注記）。
 * 得点だけでは分からない（サバイバルは同じステージでもゲージの合計や不足で決まる）ので、優先順位を逆にして並びが入れ替わる所を拾う。
 */
export function innerSplits(engine: Pick<MatchEngine<any, any, any>, 'ranking'>, state: { priority?: CharId[] }): CharId[][] {
  if (!state.priority?.length) return [];
  const order = engine.ranking(state).flat();
  const back = engine.ranking({ ...state, priority: [...state.priority].reverse() }).flat();
  const out: CharId[][] = [];
  for (let i = 0; i < order.length;) {
    let j = i + 1;
    while (j < order.length && back.indexOf(order[j]) < back.indexOf(order[j - 1])) j++;
    if (j - i > 1) out.push(order.slice(i, j));
    i = j;
  }
  return out;
}

/**
 * 新しい DAY1 にする（本人の指示 2026-11-29「ぜんぶ新しいのにして」）：自己紹介の後にアセンブルパズル、DAY1 のメインはクラウン・ゲート。
 * 「はじめから」の大会だけ。旧セーブ（この印が無い大会）は今までの DAY1（M01）と今までの同点処理のまま。
 */
export function useNewDay1(s: GameState, opts: { main?: string } = {}): GameState {
  s.flags.proto = 'day1';
  if (s.lineup) {
    // 日ごとのメイン（data/lineup.json の daily。本人の決定 2026-12-03：1 日 1 本。DAY1・DAY2 は準備中、DAY3＝ゲート、
    // 7 人の日＝テリトリー。core/lineup.ts の drawDailyMains）
    drawDailyMains(s);
    // 開発者メニューで DAY1 のメインを決めて始める時だけ、抽選の結果を上書きする
    if (opts.main) s.lineup.main[0] = opts.main;
  }
  return s;
}

/** 準備中の日の棟分けの順：所持メダルの多い順、同じならアセンブルパズルの順位（無い人は後ろ、その中は競技側で抽選） */
export function holdOrder(s: GameState): CharId[] {
  const prio = s.tiePriority ?? [];
  const at = (p: CharId) => { const i = prio.indexOf(p); return i < 0 ? 999 : i; };
  // 同じメダル・順位なしの人どうしは、大会の種で決める抽選の順（並びの先頭の人が有利にならないように）
  return Rng.derive(s.seed, `hold:${s.day}`).shuffle(aliveIds(s)).sort((a, b) => s.actors[b].pieces - s.actors[a].pieces || at(a) - at(b));
}

/** 優先順位を競技の中で使う競技（同点を競技の順位の中で分ける）。結果の画面の注記は innerSplits で拾う */
export const PRIO_INSIDE = ['cg', 'hs', 'ob', 'ct', 'cin', 'quest', 'ark', 'fh', 'cc', 'cq', 'ls', 'tb', 'cbank', 'comp', 'wp', 'park', 'pk', 'fort'];

/** その日のクラウン・マッチの始めに渡す設定（クラウン・ゲートには同点時の優先順位を渡す） */
/**
 * ARK の会議の関係（50 が普通）に、主人公との友好度（0〜100、0〜19 は他人）を合わせる。
 * そのまま入れると DAY2 の主人公は全員から「普通より遠い人」になり、最初の議題に毎回上がる（12-11 の確認で見つけた）。
 * 他人（0）＝50（普通）、打ち解けた（50）＝75、親しい（80）＝90。仲の良さは庇ってもらいやすさにだけ効き、他人でも疑いは増えない。
 */
/**
 * クラウン・パーク（docs/park.md）：競技の中の打ち解け具合（0〜100。話してくれる量と、嘘の少なさに効く）。
 * 主人公とは大会の友好度を NPC どうしの目盛りに直した値（恋人・真同盟・同盟は高い）、NPC どうしは今の関係から。honest は、主人公に嘘をつかない人（真同盟・恋人・アレン・ユリア）
 */
function parkOpts(s: GameState): Record<string, unknown> {
  const ids = aliveIds(s);
  const closeness = (a: CharId, b: CharId): number => {
    const npc = a === 'hero' ? b : b === 'hero' ? a : null;
    let v: number;
    if (npc) v = isTrueAlly(s, npc) || isLover(s, npc) ? 95 : friendAsRel(friendOf(s, npc)) - matchRel(s, npc, 'hero').hostility * 0.35;
    else { const r = matchRel(s, a, b); v = 40 + r.like * 0.4 + (r.trust - 50) * 0.3 - r.hostility * 0.35; }
    return Math.round(Math.max(0, Math.min(100, sameAlliance(s, a, b) ? Math.max(75, v) : v)));
  };
  return {
    priority: [...(s.tiePriority ?? [])],
    bank: Object.fromEntries(ids.map((id) => [id, s.actors[id].pieces])),
    rel: Object.fromEntries(ids.map((a) => [a, Object.fromEntries(ids.filter((b) => b !== a).map((b) => [b, closeness(a, b)]))])),
    honest: Object.fromEntries(ids.filter((id) => id !== 'hero' && (isTrueAlly(s, id) || isLover(s, id) || heroHonestNpc(id))).map((id) => [id, ['hero']])),
  };
}
const arkHeroFriend = (v: number) => 50 + Math.max(0, Math.min(100, v)) * 0.5;
/**
 * クラウン・バンク：同点の優先順位・メダル（受付で払える分）・いまの仲（-1〜1）・主人公に嘘をつかない人（真同盟）。
 * 友好度は 0〜19 が他人なので、0 をふつう（0）として、親しいほど庇われやすい・言葉が通りやすい。
 */
function cbankOpts(s: GameState): Record<string, unknown> {
  const ids = aliveIds(s), each = <T>(f: (id: CharId) => T) => Object.fromEntries(ids.map((id) => [id, f(id)]));
  const like = each((a) => Object.fromEntries(ids.filter((b) => b !== a).map((b) => [b, b === 'hero' ? friendOf(s, a) / 100 : a === 'hero' ? friendOf(s, b) / 100 : Math.max(-1, Math.min(1, (s.actors[a].rel[b]?.like ?? 0) / 100))])));
  return { priority: [...(s.tiePriority ?? [])], bank: each((id) => s.actors[id].pieces), like, honest: [...(s.trueAllies ?? [])] };
}
export function mainOpts(s: GameState, matchId: string): Record<string, unknown> | undefined {
  // クラウン・ハイスト：同点・取り合いの優先順位と、開発者メニューで選んだ主人公の陣営（検証用。ふだんは乱数）
  // クラウン・アウトブレイク（DAY2 試作）：同点の優先順位と、開発者メニューで選んだ主人公の開始役職（検証用。ふだんは乱数）
  if (matchId === 'ob') return { priority: [...(s.tiePriority ?? [])], heroRole: s.flags.obHeroRole };
  if (matchId === 'hs') return { priority: [...(s.tiePriority ?? [])], heroSide: s.flags.hsHeroSide, trueAllies: (s.trueAllies ?? []).map((n) => ['hero', n]) };
  // クラウン・テリトリー：同点の優先順位
  // クラウン・インサイト：同点の優先順位と、前の遊びまでに出たお題（同じお題を後回しにする。save の Meta.cinPast、2026-12-14）
  if (matchId === 'cin') return { priority: [...(s.tiePriority ?? [])], past: cinPast() };
  if (matchId === 'tb' || matchId === 'wp' || matchId === 'pk') return { priority: [...(s.tiePriority ?? [])], bank: Object.fromEntries(aliveIds(s).map(id => [id, s.actors[id].pieces])) };
  if (matchId === 'park') return parkOpts(s);
  if (matchId === 'cbank') return cbankOpts(s);
  // クラウン・カンパニー：同点の優先順位・受付で払えるメダル・館での仲
  if (matchId === 'comp') return { ...cbankOpts(s), level: s.difficulty };
  if (matchId === 'ct' || matchId === 'fh' || matchId === 'cc' || matchId === 'cq' || matchId === 'ls' || matchId === 'fort') return { priority: [...(s.tiePriority ?? [])] };
  // 決勝：開発者メニューで 1 競技だけ試す時の印（ふだんは無い）
  if (matchId === 'fin') return s.flags.finOnly ? { only: s.flags.finOnly } : undefined;
  // クラウン・クエスト：同点の優先順位、競技の中の信頼の初期値（いまの関係）、前の周回の問題（同じ問題を避ける。save の Meta.questPast）
  if (matchId === 'quest' || matchId === 'ark') {
    const ids = aliveIds(s);
    // 信頼は棟の気持ち（奈落棟の団結・生活棟への対抗心）を含めた値（core/wing.ts matchTrust。2026-12-04）
    const trust = Object.fromEntries(ids.map((a) => [a, Object.fromEntries(ids.filter((b) => b !== a).map((b) => [b, Math.round(s.actors[a].rel[b] ? matchTrust(s, a, b) : 50)]))]));
    if (matchId === 'ark') {
      // Friendship and existing alliances affect voluntary tablet disclosure only in ARK.
      for (const id of ids.filter((id) => id !== 'hero')) {
        const friendship = friendOf(s, id);
        if (friendship >= 70) { trust[id].hero = Math.max(72, friendship, trust[id].hero); trust.hero[id] = Math.max(72, friendship, trust.hero[id]); }
      }
      for (const alliance of s.alliances ?? []) {
        if (alliance.endedDay !== undefined) continue;
        for (const a of alliance.members) for (const b of alliance.members) if (a !== b && trust[a]?.[b] !== undefined) trust[a][b] = Math.max(72, trust[a][b]);
      }
    }
    // ARK の会議（2026-12-11 本番接続）：庇い・約束の受けやすさに友好度を使う。主人公とは大会の友好度、NPC どうしは仲（like）から
    const friend = matchId === 'ark' ? Object.fromEntries(ids.map((a) => [a, Object.fromEntries(ids.filter((b) => b !== a).map((b) => [b, Math.round(a === 'hero' ? arkHeroFriend(friendOf(s, b)) : b === 'hero' ? arkHeroFriend(friendOf(s, a)) : Math.max(0, Math.min(100, 50 + (s.actors[a].rel[b]?.like ?? 0) / 2)))]))])) : undefined;
    return { priority: [...(s.tiePriority ?? [])], trust, past: questPast(), ...(matchId === 'ark' ? { balances: Object.fromEntries(ids.map(id => [id, s.actors[id].pieces])), friend, heroName: s.hero.name, heroGender: s.hero.gender, level: s.difficulty, chase: s.flags.arkChase !== false } : {}) };
  }
  // クラウン・マッチが準備中の日：所持メダルの多い順、同じならアセンブルパズルの順位（matches/hold.ts）
  if (matchId === 'hold') return { order: holdOrder(s) };
  return matchId === 'cg' && s.tiePriority?.length ? { priority: [...s.tiePriority] } : undefined;
}

/**
 * a から見た b の「テストの成績」の魅力（交流の自由時間だけ。-0.6〜0.6）。
 * 成績はパズルの実績なので重みは小さい。ついて行きたい人・野心のある人は上位を好み、自立した人は気にしない。
 * 支配欲の強い人は、自分より上の人を仲間にしたがらない（脅威として見る）。順位の近い人どうしも組みやすい。
 * すでに多くの人から声がかかっている人は、魅力が下がる（全員が上位者へ殺到しないように）。
 */
export function testAppeal(s: GameState, a: CharId, b: CharId): number {
  if (s.day !== 1 || !s.tiePriority?.length) return 0;
  const ra = testRank(s, a);
  const rb = testRank(s, b);
  if (!ra || !rb) return 0;
  const n = s.tiePriority.length;
  const q = 1 - (rb - 1) / Math.max(1, n - 1);
  const P = a === 'hero' ? null : NPC_BY_ID[a as NpcId]?.personality;
  const w = P ? 0.4 + (P.followership - 50) / 100 + (P.ambition - 50) / 200 - Math.max(0, P.independence - 60) / 120 : 0.4;
  let v = (q - 0.5) * w * 1.2;
  if (P && P.dominance >= 70 && rb < ra) v -= 0.25;
  if (Math.abs(ra - rb) <= 2) v += 0.1;
  v -= popularity(s, b) * 0.22;
  return Math.max(-0.6, Math.min(0.6, v));
}

/** b に向いている声の多さ（緩い約束の数と、いま b へ話しに向かっている人の数） */
export function popularity(s: GameState, b: CharId): number {
  const pledges = activeDeals(s, b).filter((d) => d.kind === 'pledge' || d.kind === 'alliance').length;
  const coming = aliveIds(s).filter((x) => x !== b && s.actors[x].goal?.kind === 'talk' && s.actors[x].goal?.target === b).length;
  return pledges + coming * 0.7;
}

/** 交流の自由時間の、テストの成績に触れる NPC の一言（主人公との会話） */
export function testTalk(s: GameState, npc: NpcId): string[] {
  const rh = testRank(s, 'hero');
  const rn = testRank(s, npc);
  if (!rh || !rn) return [gateLine(npc, 'test_none')];
  const n = s.tiePriority!.length;
  const k = s.day + rh + rn;
  const out = [gateLine(npc, rh <= Math.ceil(n / 3) ? 'test_high' : 'test_low', { rank: rh }, k)];
  out.push(gateLine(npc, rn <= Math.ceil(n / 2) ? 'test_mine_high' : 'test_mine_low', { rank: rn }, k));
  out.push(gateLine(npc, 'test_caveat', {}, k));
  return out;
}

// ---------------- クラウン・ゲートの出来事を関係へ ----------------

/**
 * 公開されたラウンドの出来事を関係へ反映する（何度呼んでも、同じ出来事は 1 回だけ）。
 * - 約束を守った：相手を少し信じる（同じ相手とは、この競技で 1 回だけ上がる）
 * - 約束を破った（承諾したのに別の門）：破られた側の信頼が下がり、警戒が上がる（起きた分だけ）
 * - 聞かれて言った門と違う門へ行った：聞いた側の信頼が少し下がる
 * 主人公も NPC も同じ決まり。
 */
/** ゲートでの約束の結果を、相手が覚える（後の会話で一度だけ触れる）。破った記録は守った記録で上書きしない（重い方を残す） */
function markGate(state: GameState, npc: NpcId, k: string): void {
  const weight = (x: string) => ({ paidBroke: 4, broke: 3, paidTheyBroke: 2, theyBroke: 1, kept: 0 } as Record<string, number>)[x] ?? -1;
  if (weight(k) >= weight(String(state.flags[`gatePromise:${npc}`] ?? ''))) state.flags[`gatePromise:${npc}`] = k;
}

export function applyGateSocial(state: GameState, s: CgState & { socialDone?: number; bonded?: string[]; brokeDone?: number[] }): void {
  const from = s.socialDone ?? 0;
  const bonded = (s.bonded ??= []);
  const alive = (id: CharId) => !!state.actors[id];
  for (let r = from; r < s.history.length; r++) {
    const picks = s.history[r].picks;
    // 主人公が選んだ門（奈落棟の練習で相手に見える「癖」は、実際の選び方から作る。core/aftermath.ts）
    if (picks.hero) noteHeroGate(state, picks.hero);
    for (const o of s.offers.filter((x) => x.round === r)) {
      if (o.kind === 'propose') {
        if (o.moved) continue; // 会議で決め直した約束は、後の決まりだけを数える
        const agreed = membersOf(o).filter((m) => m === o.from || o.replies[m] === 'yes');
        if (agreed.length < 2) continue;
        // 競技の後の生活につなげる記録（2 人ずつ。守り合った・どちらかが破った。core/aftermath.ts）
        for (const a of agreed) for (const b of agreed) {
          if (a >= b || !alive(a) || !alive(b)) continue;
          const ka = picks[a] === o.terms![a], kb = picks[b] === o.terms![b];
          if (ka && kb) {
            noteCoop(state, { key: `${o.id}:${a}:${b}`, match: '', a, b, kind: 'kept', paid: 0 });
            // 主人公が持ちかけた作戦が、2 人とも守って通った（帰ってからの「あの判断」の話。core/aftermath.ts）
            if (o.from === 'hero' && (a === 'hero' || b === 'hero')) noteMate(state, a === 'hero' ? b : a, 'call');
          }
          else if (ka !== kb) noteCoop(state, { key: `${o.id}:${a}:${b}`, match: '', a, b, kind: 'broke', breaker: ka ? b : a, paid: 0 });
        }
        for (const a of agreed) for (const b of agreed) {
          if (a === b || !alive(a) || !alive(b)) continue;
          // 主人公との約束：相手が覚えていて、後の会話で触れる（数値ではなく台詞で伝える。言うのは 1 回だけ）
          if (a === 'hero') {
            const heroKept = picks.hero === o.terms!.hero, theyKept = picks[b] === o.terms![b];
            const k = !heroKept ? 'broke' : theyKept ? 'kept' : 'theyBroke';
            markGate(state, b as NpcId, k);
            // 友好度：2 人とも守れば上がり、どちらかが破れば下がる（約束ごとに 1 回）
            if (k === 'kept') keptTrust(state, 'hero', b, 'gate'); else addFriend(state, 'hero', b, FRIEND.gain.betrayal, `gate:${o.id}:${r}`);
            delete state.flags[`gateRemark:${b}`];
          }
          if (picks[b] === o.terms![b]) {
            const key = `kept|${a}|${b}`;
            if (!bonded.includes(key)) { bonded.push(key); adjustRel(state, a, b, { trust: 3, like: 1 }); }
          } else adjustRel(state, a, b, { trust: -7, wary: 5, hostility: 2 });
        }
      }
      if (o.kind === 'request' && dealOn(o)) {
        // 門の依頼：門に入る人（doer）が依頼の門を選んだか。有料の依頼を破るのは、無料の約束より重い。払ったメダルは返さない
        const payer = payerOf(o);
        const doer = o.doer!;
        if (!alive(payer) || !alive(doer)) continue;
        const kept = picks[doer] === o.gate;
        const paid = (o.pieces ?? 0) > 0;
        noteCoop(state, { key: `${o.id}:req`, match: '', a: payer, b: doer, kind: kept ? 'kept' : 'broke', breaker: kept ? undefined : doer, paid: o.pieces ?? 0 });
        const D = CG_DEAL;
        if (payer === 'hero' || doer === 'hero') {
          const npc = (payer === 'hero' ? doer : payer) as NpcId;
          const k = kept ? 'kept' : doer === 'hero' ? (paid ? 'paidBroke' : 'broke') : paid ? 'paidTheyBroke' : 'theyBroke';
          markGate(state, npc, k);
          if (kept) keptTrust(state, 'hero', npc, 'gate'); else addFriend(state, 'hero', npc, paid ? D.friendPaidBroke : FRIEND.gain.betrayal, `gate:${o.id}:${r}`);
          delete state.flags[`gateRemark:${npc}`];
        }
        if (kept) {
          const key = `kept|${payer}|${doer}`;
          if (!bonded.includes(key)) { bonded.push(key); adjustRel(state, payer, doer, { trust: paid ? 4 : 3, like: 1 }); }
        } else if (!(s.brokeDone ??= []).includes(o.id)) {
          s.brokeDone.push(o.id);
          adjustRel(state, payer, doer, paid ? D.relPaidBroke : { trust: -7, wary: 5, hostility: 2 });
        }
      }
      if (o.kind === 'ask' && o.answer && o.answer !== 'secret' && GATES.includes(o.answer) && !renewed(s.offers, o)) {
        const q = o.to[0];
        if (alive(o.from) && alive(q) && picks[q] !== o.answer) adjustRel(state, o.from, q, { trust: -3, wary: 2 });
      }
    }
  }
  s.socialDone = s.history.length;
}

export { assemblySlot as startAssembly };

/** 前の遊びまでに出たクラウン・インサイトのお題（古い順） */
export function cinPast(): string[] {
  try { return [...(loadMeta().cinPast ?? [])]; } catch { return []; }
}

/** 試合に出したクラウン・インサイトのお題を覚えておく（始めた時点で。途中でやめて始め直しても同じお題にならない） */
export function rememberCinTopics(topics: readonly string[]): void {
  if (!topics.length) return;
  try {
    const m = loadMeta();
    m.cinPast = nextCinPast(m.cinPast ?? [], topics);
    saveMeta(m);
  } catch { /* 保存できない環境では覚えない */ }
}

/** 前の周回までに出たクラウン・クエストの問題の印（同じ問題を避ける。新しい 10 件） */
export function questPast(): string[] {
  try { return [...(loadMeta().questPast ?? [])]; } catch { return []; }
}
