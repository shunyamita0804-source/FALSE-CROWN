/**
 * 新クラウン・インサイト（DAY1）の試合の後（2026-12-03 本人の依頼）。
 * - 密約（答えが分かったら受付室で教え合う）の結果を関係に残す。守った・違う答えを伝えた（裏切り。噂になる）・伝えなかった。
 * - 見返りの支払い：相手が約束を守った時だけ払う義務が生まれる。メダルは「今日の消灯まで」の支払いの約束（貸し借りと同じ仕組み。
 *   主人公は話す →「メダル」から払う。NPC は期限に払うか踏み倒すかを性格と関係で決める。踏み倒しは裏切りとして噂になる）。
 *   救いの鍵は「今日救いの鍵を使えるなら相手に使う」約束（救済の約束と同じ）。
 * - 同じチームの中の出来事（嘘の報告・点の分け方・正解を出した人）も、全員同じ決まりで関係に少し残す。
 * - 生活の中の話題：主人公と話した時に一度だけ触れる（cinRemark）。元チームの NPC どうしは、主人公の近くで短く話す（cinChatter）。
 * 主人公への補正は無い。起きていないことは話題にしない（記録した出来事からだけ作る）。
 */
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { tn } from '../npc/speech';
import { recordBetrayal } from '../npc/negotiation';
import { topicCount, type CinState } from '../matches/cin';
import { applyCinHelp, cinHelpsOf, type CinHelp } from './cin_help';
import { noteCoop, noteMate, payMate } from './aftermath';
import { notify } from './bonds';
import { FRIEND, addFriend, heroLieFound, keptTrust, trustGain } from './friendship';
import { lifeOf } from './life';
import { promiseRescue } from './rescue';
import { adjustRel, shortName, uid } from './state';
import type { Deal, GameState, Relation } from './types';

/** 支払いの約束（貸し借りの仕組みを使う。表示の文だけ変える） */
export const CIN_PAY_NOTE = 'cin:pay';

/** 調整値（仮の値） */
export const CIN_SOCIAL = {
  kept: { trust: 4, like: 2 },
  lied: { trust: -10, hostility: 5, wary: 4 },
  missed: { trust: -4, like: -1 },
  /** 同じチームの人が嘘の報告をした（チームの全員から） */
  falseReport: { trust: -4 },
  /** 自分の取り分を多くした分配案が通った（均等の 1.5 倍以上）／少なめにした */
  greedy: { like: -2, trust: -1 },
  fair: { like: 2 },
  /** 別チームの人から 1 文字もらった（もらった側から教えた側へ）。信頼・好意はお題ごとに core/cin_help.ts が動かす（2026-12-16）ので、ここは借りだけ */
  gift: { debt: 8 },
  /** 試合だけの信用度（50 から）の、試合の後に残る分：差 10 ごとに信頼 1（最大 ±5） */
  bondPer: 10, bondMax: 5,
  /** インサイト全体の貢献（信用度が上がった分の合計）で、試合の後に仲間からの友好度が上がる：8 ごとに 1（最大 6） */
  contribPer: 8, contribMax: 6,
  /** 話題にするのは DAY1 のうちだけ（夜を越したら出さない。2026-12-23 本人「翌日にインサイトの噂が残る」。前は翌日まで） */
  window: 0,
};

export type RemarkKind =
  | 'theyLied' | 'heroLied' | 'heroMissed' | 'theyMissed' | 'heroKept' | 'theyKept'
  | 'mateFalse' | 'mateGreedy' | 'mateFair' | 'mateStar' | 'mateWin' | 'mateLose' | 'mateMid' | 'rivalWin' | 'theyGifted' | 'heroGifted' | 'heroHelped' | 'theyHelped';
const PRIO: Record<RemarkKind, number> = {
  theyLied: 10, heroLied: 9, heroMissed: 8, theyMissed: 7, mateFalse: 7, mateGreedy: 6, heroKept: 6, theyKept: 5,
  mateStar: 5, mateFair: 4, mateWin: 3, mateLose: 3, mateMid: 1, rivalWin: 2, theyGifted: 8, heroGifted: 8, heroHelped: 8, theyHelped: 8,
};
/** 試合の後、自分から主人公の所へ来て話す出来事（小さなイベント。2026-12-03 本人「密約は成功しても失敗しても小さいイベントに」） */
const STRONG_CIN: RemarkKind[] = ['theyLied', 'heroLied', 'theyKept', 'heroKept', 'theyGifted', 'heroGifted', 'heroMissed', 'theyMissed', 'heroHelped', 'theyHelped'];
/** 助け合った出来事に触れる一言（それ自体がお礼・労いになっている） */
const OWN_TALK: RemarkKind[] = ['heroHelped', 'heroKept', 'heroGifted', 'theyHelped', 'theyKept', 'theyGifted'];
/** 嘘・遅れ・欲張り：一緒に残っても、お礼にはならない */
const MATE_BAD: RemarkKind[] = ['theyLied', 'heroLied', 'heroMissed', 'theyMissed', 'mateFalse', 'mateGreedy'];
const MOOD: Record<RemarkKind, string> = {
  theyLied: 'think', heroLied: 'wary', heroMissed: 'wary', theyMissed: 'think', heroKept: 'smile', theyKept: 'smile',
  mateFalse: 'wary', mateGreedy: 'wary', mateFair: 'smile', mateStar: 'smile', mateWin: 'smile', mateLose: 'think', mateMid: 'normal', rivalWin: 'smile', theyGifted: 'smile', heroGifted: 'smile', heroHelped: 'smile', theyHelped: 'smile',
};

type ChatKind = 'thanks' | 'falseRep' | 'greedy' | 'win' | 'lose' | 'dealLied' | 'gift';
/** 元チームなどの 2 人の短いやり取り（a が先に話す） */
/** own：点を多めに取った人が、その答えを自分で出したか（「答えを出したのは私」と言えるのはその時だけ） */
export interface CinChat { day: number; a: NpcId; b: NpcId; kind: ChatKind; about: CharId; said?: boolean; where?: Where; thing?: Thing; own?: boolean }

/** 渡した場所と物（「受付で教えてくれた答え」「呼び出しの時に教えてくれたヒント」の言い分け。2026-12-22 本人：受付に行っていないのに「受付で」と言われた） */
type Where = 'desk' | 'call' | 'hall' | 'any';
type Thing = 'answer' | 'hint';
const placeVars = (where?: string, thing?: string) => ({ where: t(`cin.at.${where || 'any'}`), what: t(`cin.thing.${thing || 'answer'}`) });

const isNpc = (game: GameState, id: CharId): id is NpcId => id !== 'hero' && !!game.actors[id];

function chats(game: GameState): CinChat[] {
  const l = lifeOf(game) as ReturnType<typeof lifeOf> & { cinChat?: CinChat[] };
  return (l.cinChat ??= []);
}

/** 試合の結果を関係と生活の話題へ（何度呼んでも 1 回だけ） */
export function applyCinSocial(game: GameState, s: CinState): void {
  // settle は 1 手ごとにも呼ばれる（core/runner.ts）。試合が終わってから 1 回だけ
  if (s.socialDone || s.phase !== 'done') return;
  s.socialDone = true;
  const alive = (id: CharId) => !!game.actors[id];
  const helps: CinHelp[] = [];
  for (let qi = 0; qi < Math.max(1, topicCount(s)); qi++) helps.push(...cinHelpsOf(s, qi));
  /** from が to に渡した物のうち、その種類の最後の物（どこで・何を渡したか） */
  const given = (from: CharId, to: CharId, kinds: CinHelp['kind'][]) => [...helps].reverse().find((x) => x.from === from && x.to === to && kinds.includes(x.kind));
  const remarks = new Map<NpcId, { k: RemarkKind; h?: CinHelp }>();
  const remark = (npc: CharId, k: RemarkKind, h?: CinHelp) => {
    if (!isNpc(game, npc)) return;
    const cur = remarks.get(npc);
    if (!cur || PRIO[k] > PRIO[cur.k]) remarks.set(npc, { k, h });
  };
  const chat = (a: CharId, b: CharId, kind: ChatKind, about: CharId, h?: CinHelp, own?: boolean) => {
    if (!isNpc(game, a) || !isNpc(game, b)) return;
    chats(game).push({ day: game.day, a, b, kind, about, ...(h ? { where: h.at ?? 'any', thing: h.thing } : {}), ...(own !== undefined ? { own } : {}) });
  };

  // ---- 密約 ----
  const outs = s.dealOut ?? [];
  const pairKey = (from: CharId, to: CharId) => `${from}>${to}`;
  const agg = new Map<string, { from: CharId; to: CharId; kept: number; lied: number; missed: number }>();
  for (const o of outs) {
    const k = pairKey(o.from, o.to);
    const x = agg.get(k) ?? { from: o.from, to: o.to, kept: 0, lied: 0, missed: 0 };
    x[o.kind]++;
    agg.set(k, x);
  }
  for (const x of agg.values()) {
    if (!alive(x.from) || !alive(x.to)) continue;
    const { from, to } = x;
    if (x.lied) {
      adjustRel(game, to, from, CIN_SOCIAL.lied);
      // 違う答えを伝えた：裏切りとして記録（噂になる。友好度は recordBetrayal の中で下がる）
      recordBetrayal(game, from, to, [to], t('cin.soc.liedFact', { a: shortName(game, from), b: shortName(game, to) }), 1, 'lie');
      noteCoop(game, { key: `cin:${game.day}:${from}:${to}`, match: t('eng.cin.name'), a: from, b: to, kind: 'broke', breaker: from, paid: 0 });
      const h = given(from, to, ['lie']);
      if (to === 'hero') remark(from, 'theyLied', h);
      else if (from === 'hero') remark(to, 'heroLied', h);
      else chat(to, from, 'dealLied', from, h);
    } else if (x.missed && !x.kept) {
      adjustRel(game, to, from, CIN_SOCIAL.missed);
      if (to === 'hero') remark(from, 'theyMissed');
      else if (from === 'hero') remark(to, 'heroMissed');
    } else if (x.kept) {
      adjustRel(game, to, from, CIN_SOCIAL.kept);
      addFriend(game, from, to, FRIEND.gain.kept, `cin:kept:${game.day}:${from}:${to}`);
      noteCoop(game, { key: `cin:${game.day}:${from}:${to}`, match: t('eng.cin.name'), a: from, b: to, kind: 'kept', paid: 0 });
      const h = given(from, to, ['answer', 'thinkHit']);
      if (to === 'hero') remark(from, 'theyKept', h);
      else if (from === 'hero') remark(to, 'heroKept', h);
    }
  }

  // ---- 呼び出して教えた（答え・自分の案・1 文字・ヒント。2026-12-16 本人。core/cin_help.ts）----
  // 信頼・好意はお題の答え合わせごとに会場が反映済み。最後のお題の分（と会場を通らなかった分）をここで。話題は答えの助けと嘘
  applyCinHelp(game, s);
  for (const x of helps) {
    if (!alive(x.from) || !alive(x.to) || x.kind === 'letter') continue;
    if (x.from === 'hero') {
      if (x.kind === 'lie') remark(x.to, 'heroLied', x);
      else if (x.kind === 'answer' || x.kind === 'thinkHit') remark(x.to, 'heroHelped');
    } else if (x.to === 'hero' && (x.kind === 'answer' || x.kind === 'thinkHit')) remark(x.from, 'theyHelped');
  }

  // ---- 1 文字のおすそ分け（別チームの人を助けた。借りとして残る） ----
  for (const g of s.gifts ?? []) {
    if (!alive(g.from) || !alive(g.to)) continue;
    adjustRel(game, g.to, g.from, CIN_SOCIAL.gift);
    // 別チームに本当の 1 文字を教えた：信用度が高いまま終えたのと同じ扱い（2026-12-06 本人「他チームで答え教えたりして信用度がかなり高いと」）
    keptTrust(game, g.to, g.from, 'cin');
    if (g.to === 'hero') remark(g.from, 'theyGifted');
    else if (g.from === 'hero') remark(g.to, 'heroGifted');
    else chat(g.to, g.from, 'gift', g.from);
  }

  // ---- 見返りの支払い（相手が正しく伝えた時だけ） ----
  for (const d of s.deals) {
    if (!d.pay) continue;
    const payer = d.pay.by;
    const payee = payer === d.a ? d.b : d.a;
    if (!alive(payer) || !alive(payee)) continue;
    const got = agg.get(pairKey(payee, payer));
    if (!got || !got.kept || got.lied) continue;
    if (d.pay.pieces && d.pay.pieces > 0) {
      const due: Deal = {
        id: uid(game, 'deal'), day: game.day, from: payer, to: payee, kind: 'loan', payNow: 0, payOnSuccess: d.pay.pieces,
        untilDay: game.day, status: 'active', witnesses: [], createdAt: game.simTime, note: CIN_PAY_NOTE,
      };
      game.deals.push(due);
      if (payer === 'hero' || payee === 'hero') {
        const other = payer === 'hero' ? payee : payer;
        notify(game, {
          kind: 'loan', title: t('cin.soc.payTitle'),
          text: t(payer === 'hero' ? 'cin.soc.payOwe' : 'cin.soc.payOwed', { name: shortName(game, other), n: d.pay.pieces }),
          from: 'self', people: ['hero', other],
        });
      }
    }
    if (d.pay.medal) {
      promiseRescue(game, payer, payee);
      if (payer === 'hero' || payee === 'hero') {
        const other = payer === 'hero' ? payee : payer;
        notify(game, { kind: 'loan', title: t('cin.soc.payTitle'), text: t(payer === 'hero' ? 'cin.soc.medalOwe' : 'cin.soc.medalOwed', { name: shortName(game, other) }), from: 'self', people: ['hero', other] });
      }
    }
  }

  // ---- 組んだ相手との、この試合だけの信用度：試合の後は少しだけ残す（2026-12-04 本人：試合中の信用度と、試合後の友好度は 2 層） ----
  for (const [k, b] of Object.entries(s.bond ?? {})) {
    const [x, y] = k.split('|') as CharId[];
    if (!alive(x) || !alive(y)) continue;
    const d = Math.max(-CIN_SOCIAL.bondMax, Math.min(CIN_SOCIAL.bondMax, Math.round((b - 50) / CIN_SOCIAL.bondPer)));
    // 信用度がかなり高いまま終えた主人公との組：友好度が少し上がる（80 以上 +3、95 以上 +5。2026-12-06 本人）
    if (x === 'hero' || y === 'hero') { const g = trustGain(b); if (g) addFriend(game, x, y, g, `trust:cin:d${game.day}`); }
    if (!d) continue;
    adjustRel(game, x, y, { trust: d });
    adjustRel(game, y, x, { trust: d });
  }
  // ---- インサイト全体の貢献：同じチームの仲間からの友好度（正解を出した・支持した・本当のヒント） ----
  for (const tm of s.teams) {
    const gain = new Map<CharId, number>();
    for (const e of s.creditLog) if (e.delta > 0 && tm.members.includes(e.who)) gain.set(e.who, (gain.get(e.who) ?? 0) + e.delta);
    for (const [c, g] of gain) {
      if (!alive(c)) continue;
      const n = Math.min(CIN_SOCIAL.contribMax, Math.floor(g / CIN_SOCIAL.contribPer));
      if (n <= 0) continue;
      for (const m of tm.members) if (m !== c && alive(m)) { addFriend(game, m, c, n, `cin:contrib:${game.day}:${m}:${c}`); adjustRel(game, m, c, { like: Math.ceil(n / 2) }); }
    }
  }

  // ---- 同じチームの中 ----
  const totals = s.teams.map((tm) => ({ id: tm.id, sum: tm.gained.reduce((a, b) => a + b, 0) }));
  const best = Math.max(...totals.map((x) => x.sum));
  const worst = Math.min(...totals.map((x) => x.sum));
  const sumOf = (id: string) => totals.find((x) => x.id === id)?.sum ?? 0;
  for (const tm of s.teams) {
    const mates = tm.members.filter(alive);
    // 嘘の報告（正解発表で分かった）
    const liars = [...new Set(s.reports.filter((r) => r.team === tm.id && r.truth === false && !r.duped).map((r) => r.who))].filter(alive);
    for (const l of liars) {
      for (const m of mates) if (m !== l) adjustRel(game, m, l, CIN_SOCIAL.falseReport);
      if (l === 'hero') for (const m of mates) heroLieFound(game, m);
      if (l === 'hero') for (const m of mates) remark(m, 'mateFalse');
      else { const w = mates.find((m) => m !== l && m !== 'hero'); if (w) chat(w, l, 'falseRep', l); }
    }
    // 分配：自分の案が通った人の取り分
    for (const sp of s.splits.filter((x) => x.team === tm.id && x.how !== 'fallback' && x.by)) {
      const by = sp.by!;
      const vals = Object.values(sp.alloc);
      const fair = vals.reduce((a, b) => a + b, 0) / Math.max(1, vals.length);
      const mine = sp.alloc[by] ?? 0;
      if (mine >= fair * 1.5 && mine - fair >= 2) {
        for (const m of mates) if (m !== by) adjustRel(game, m, by, CIN_SOCIAL.greedy);
        if (by === 'hero') for (const m of mates) remark(m, 'mateGreedy');
        // 「一番多く取った」と言えるのは、本当にその人が一番多い時だけ
        else if (Object.entries(sp.alloc).every(([m, n]) => m === by || n < mine)) {
          const w = mates.find((m) => m !== by && m !== 'hero');
          if (w) chat(w, by, 'greedy', by, undefined, s.creditLog.some((e) => e.q === sp.q && e.who === by && e.kind === 'acceptedCorrect'));
        }
      } else if (mine < fair) {
        for (const m of mates) if (m !== by) adjustRel(game, m, by, CIN_SOCIAL.fair);
        if (by === 'hero') for (const m of mates) remark(m, 'mateFair');
      }
    }
    // 採用された正解を出した人
    const stars = new Map<CharId, number>();
    for (const e of s.creditLog) if (e.kind === 'acceptedCorrect' && tm.members.includes(e.who)) stars.set(e.who, (stars.get(e.who) ?? 0) + 1);
    const top = [...stars.entries()].sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 2) {
      if (top[0] === 'hero') for (const m of mates) remark(m, 'mateStar');
      else { const w = mates.find((m) => m !== top[0] && m !== 'hero'); if (w) chat(w, top[0], 'thanks', top[0]); }
    }
    // チームの成績
    const sum = sumOf(tm.id);
    // 「一番だった」は単独の首位だけ（同点の首位がいれば、同じチームだった事だけを話す）
    const res: RemarkKind = sum === best && best > worst && totals.filter((x) => x.sum === best).length === 1 ? 'mateWin' : sum === worst && best > worst ? 'mateLose' : 'mateMid';
    if (mates.includes('hero')) for (const m of mates) remark(m, res);
    else if (res !== 'mateMid') {
      const two = mates.filter((m) => m !== 'hero');
      if (two.length >= 2) chat(two[0], two[1], res === 'mateWin' ? 'win' : 'lose', two[0]);
    }
  }
  // 別のチームの人：「私たちの勝ち」と言えるのは、単独で一番だったチームだけ（主人公のチームより上でも、3 つの中の 2 番手は言わない）
  const heroTeam = s.team.hero;
  if (heroTeam) {
    for (const tm of s.teams) {
      if (tm.id === heroTeam || totals.some((x) => x.id !== tm.id && x.sum >= sumOf(tm.id))) continue;
      for (const m of tm.members) remark(m, 'rivalWin');
    }
  }

  // 主人公と同じチームだった人・教え合った人：2 人とも生活棟に残れたら、帰ってその話になる（core/aftermath.ts）。
  // 嘘・遅れ・欲張りの話が残った人とは作らない
  const heroStar = s.creditLog.some((e) => e.kind === 'acceptedCorrect' && e.who === 'hero');
  for (const [npc, { k }] of remarks) {
    if (MATE_BAD.includes(k)) continue;
    const helped = k === 'heroHelped' || k === 'heroKept' || k === 'heroGifted';
    const mate = !!heroTeam && s.team[npc] === heroTeam;
    if (!mate && !helped && k !== 'theyHelped' && k !== 'theyKept' && k !== 'theyGifted') continue;
    noteMate(game, npc, mate && heroStar ? 'call' : helped ? 'thanks' : 'mate', t('eng.cin.name'));
  }

  for (const [npc, { k, h }] of remarks) game.flags[`cinRemark:${npc}`] = `${game.day}|${k}|${h?.at ?? ''}|${h?.thing ?? ''}`;
}

/** その日の順位だけを言う一言（中身が誰でも同じになる） */
const RESULT_TALK: RemarkKind[] = ['mateWin', 'mateLose', 'mateMid', 'rivalWin'];

/** 主人公と話した時の、インサイトの話題（一度だけ。その日のうちだけ）。出したら済みにする */
export function takeCinRemark(game: GameState, npc: NpcId): { text: string; mood: string; kind: RemarkKind; replies: CinReply[] } | null {
  const v = game.flags[`cinRemark:${npc}`];
  if (typeof v !== 'string' || game.flags[`cinRemarkDone:${npc}`]) return null;
  const [day, k, where, thing] = v.split('|');
  if (Number(day) < game.day - CIN_SOCIAL.window) return null;
  game.flags[`cinRemarkDone:${npc}`] = true;
  const kind = k as RemarkKind;
  // チームの成績だけの話は、最初に話した1人だけ（アレンとダニーが続けて「インサイトは散々だったな」。12-25 通し）
  if (RESULT_TALK.includes(kind)) {
    const said = `cinSaid:${day}:${kind}`;
    if (game.flags[said]) return null;
    game.flags[said] = true;
  }
  // 助け合った話をこの一言でした人は、一緒に残れた分の友好度もここで
  if (OWN_TALK.includes(kind)) payMate(game, npc);
  return { text: tn(`cin.rm.${k}`, npc, { name: shortName(game, 'hero'), ...placeVars(where, thing) }), mood: MOOD[kind] ?? 'normal', kind, replies: REPLIES[kind] ?? [] };
}

/**
 * 密約・1 文字の話題には、主人公が 2 つの返事から選ぶ（小さな出来事。2026-12-03 本人「密約は成功しても失敗しても小さいイベントに」）。
 * 返事で相手（NPC）から主人公への気持ちが少し動く。どちらも正解・不正解ではない
 */
export interface CinReply { id: string; d: Partial<Pick<Relation, 'like' | 'trust' | 'wary' | 'hostility' | 'debt'>>; mood: string }
const REPLIES: Partial<Record<RemarkKind, CinReply[]>> = {
  theyLied: [{ id: 'blame', d: { wary: 5, like: -2 }, mood: 'wary' }, { id: 'forgive', d: { like: 3, debt: 6, hostility: -3 }, mood: 'think' }],
  heroLied: [{ id: 'sorry', d: { hostility: -4, trust: 2 }, mood: 'think' }, { id: 'game', d: { wary: 3, hostility: 2 }, mood: 'wary' }],
  heroMissed: [{ id: 'sorry', d: { hostility: -3, trust: 1 }, mood: 'normal' }, { id: 'late', d: { trust: -1 }, mood: 'wary' }],
  theyMissed: [{ id: 'fine', d: { like: 3, debt: 4 }, mood: 'smile' }, { id: 'next', d: { debt: 6 }, mood: 'normal' }],
  theyKept: [{ id: 'thanks', d: { like: 3 }, mood: 'smile' }, { id: 'again', d: { trust: 2 }, mood: 'smile' }],
  heroKept: [{ id: 'promise', d: { trust: 2 }, mood: 'smile' }, { id: 'yourTurn', d: { debt: 4 }, mood: 'normal' }],
  theyGifted: [{ id: 'thanks', d: { like: 2, trust: 1 }, mood: 'smile' }, { id: 'cold', d: { like: -3 }, mood: 'wary' }],
  heroGifted: [{ id: 'mutual', d: { like: 3 }, mood: 'smile' }, { id: 'owe', d: { debt: 5 }, mood: 'normal' }],
  heroHelped: [{ id: 'mutual', d: { like: 3 }, mood: 'smile' }, { id: 'owe', d: { debt: 5 }, mood: 'normal' }],
  theyHelped: [{ id: 'thanks', d: { like: 2, trust: 1 }, mood: 'smile' }, { id: 'next', d: { trust: 2 }, mood: 'normal' }],
};

/** 主人公の返事を反映して、NPC の返しの台詞を返す */
export function answerCinRemark(game: GameState, npc: NpcId, kind: RemarkKind, r: CinReply): string {
  adjustRel(game, npc, 'hero', r.d);
  return tn(`cin.rp.${kind}.${r.id}.re`, npc, { name: shortName(game, 'hero') });
}

/**
 * 元チームの 2 人のやり取り：2 人とも主人公と同じ部屋にいて近い時に、吹き出しで 2 言（a → b）。
 * 1 回に 1 組。その日のうちだけ
 */
export function dueCinChat(game: GameState, near: (npc: NpcId) => boolean): { a: NpcId; b: NpcId; lineA: string; lineB: string } | null {
  const list = chats(game);
  const room = game.actors.hero.pos.room;
  for (const c of list) {
    if (c.said || c.day < game.day - CIN_SOCIAL.window) continue;
    const A = game.actors[c.a];
    const B = game.actors[c.b];
    if (!A?.alive || !B?.alive || A.pos.room !== room || B.pos.room !== room || !near(c.a) || !near(c.b)) continue;
    c.said = true;
    const name = shortName(game, c.about);
    const other = shortName(game, c.a === c.about ? c.b : c.a);
    return { a: c.a, b: c.b, lineA: tn(`cin.ch.${c.kind}.a`, c.a, { name, other, ...placeVars(c.where, c.thing) }), lineB: tn(c.kind === 'greedy' && c.own === false ? 'cin.ch.greedy.b2' : `cin.ch.${c.kind}.b`, c.b, { name: shortName(game, c.a), other }) };
  }
  return null;
}

const pendingRemark = (game: GameState, npc: NpcId): RemarkKind | null => {
  const v = game.flags[`cinRemark:${npc}`];
  if (typeof v !== 'string' || game.flags[`cinRemarkDone:${npc}`]) return null;
  const [day, k] = v.split('|');
  return Number(day) >= game.day - CIN_SOCIAL.window ? (k as RemarkKind) : null;
};
/** 助け合った出来事に触れる一言（返事つき）がまだ控えているか */
export const cinOwnTalk = (game: GameState, npc: NpcId): boolean => { const k = pendingRemark(game, npc); return !!k && OWN_TALK.includes(k); };
/** 「一緒に残れた」話をした後は、同じチームだった事だけの一言を重ねない */
export function doneMateRemark(game: GameState, npc: NpcId): void {
  const k = pendingRemark(game, npc);
  if (k && (k === 'mateStar' || k === 'mateFair' || k === 'mateWin' || k === 'mateLose' || k === 'mateMid')) game.flags[`cinRemarkDone:${npc}`] = true;
}

/** 試合の後、その人が自分から主人公の所へ来て話したい出来事があるか（密約の結果・1 文字のおすそ分け） */
export function cinWantsApproach(game: GameState, npc: NpcId): boolean {
  const v = game.flags[`cinRemark:${npc}`];
  if (typeof v !== 'string' || game.flags[`cinRemarkDone:${npc}`]) return false;
  const [day, k] = v.split('|');
  return Number(day) >= game.day - CIN_SOCIAL.window && STRONG_CIN.includes(k as RemarkKind);
}
