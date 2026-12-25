/**
 * 競技の中の約束・嘘を、試合の後の関係と生活イベントへ残す（2026-12-04 点検：DAY2 クラウン・クエストと
 * 7 人の日のクラウン・テリトリーは、試合の中で守った・破った・嘘がばれたが、試合が終わると何も残っていなかった）。
 * クラウン・ゲート（core/day1proto.ts applyGateSocial）・インサイト（core/cin_social.ts）と同じ考え方：
 * - 守り合った・破ったは noteCoop へ（結果発表の後の反応・NPC どうしの応じ方は core/aftermath.ts）
 * - 関係（信頼・警戒・敵意）を動かす。主人公との約束は友好度も
 * どちらも試合が終わってから 1 回だけ（settle は 1 手ごとにも呼ばれる）。
 */
import type { CharId } from '../data/characters';
import { t } from '../i18n/i18n';
import { noteCoop, noteMate, type MateHow } from './aftermath';
import { addFriend, FRIEND, heroLieFound, keptTrust } from './friendship';
import { adjustRel } from './state';
import { wpSameAnswer } from '../matches/wp';
import { parkDist } from '../matches/park_ai';
import type { GameState } from './types';
import type { ArkState } from '../matches/ark';
import { isArk2, type Ark2State } from '../matches/ark_deduction';
import { arkcLogs, isArkChase, type ArkcState } from '../matches/ark_chase';
import type { QuestState } from '../matches/quest';
import { dealOutcome, membersOf, swapEarned, swapKept, type CtState } from '../matches/ct';

/** 調整値（ゲートの約束と同じ大きさ。仮の値） */
export const MATCH_SOCIAL = {
  kept: { trust: 3, like: 1 },
  broke: { trust: -7, wary: 5, hostility: 2 },
  /** 嘘がばれた（約束とは別。話を信じた相手から） */
  caught: { trust: -6, wary: 5 },
  /** 手分けの約束で、相手だけが答えを伝えてこなかった */
  oneSided: { trust: -3 },
};

/** a が b にした事が主人公と NPC の間の事なら、帰ってからの一言のもとに残す（主人公がした→how、相手がした→mate） */
function mateOf(g: GameState, a: CharId, b: CharId, how: Exclude<MateHow, 'mate'>, match: string): void {
  if (a === 'hero') noteMate(g, b, how, match);
  else if (b === 'hero') noteMate(g, a, 'mate', match);
}

const alive = (g: GameState, id: CharId) => !!g.actors[id]?.alive;

function pact(g: GameState, key: string, match: string, a: CharId, b: CharId, ka: boolean, kb: boolean): void {
  if (!alive(g, a) || !alive(g, b)) return;
  if (ka && kb) {
    noteCoop(g, { key, match, a, b, kind: 'kept', paid: 0 });
    adjustRel(g, a, b, MATCH_SOCIAL.kept); adjustRel(g, b, a, MATCH_SOCIAL.kept);
    if (a === 'hero' || b === 'hero') keptTrust(g, a, b, match || key);
  } else if (ka !== kb) {
    const breaker = ka ? b : a;
    const victim = ka ? a : b;
    noteCoop(g, { key, match, a, b, kind: 'broke', breaker, paid: 0 });
    adjustRel(g, victim, breaker, MATCH_SOCIAL.broke);
    if (a === 'hero' || b === 'hero') addFriend(g, a, b, FRIEND.gain.betrayal, `${key}:broke`);
  }
}

/** クラウン・クエスト：手分けの約束（答えを伝え合う）と、ばれた嘘 */
export function applyQuestSocial(g: GameState, s: QuestState & { socialDone?: boolean }): void {
  if (s.socialDone || s.phase !== 'done') return;
  s.socialDone = true;
  const match = t('eng.quest.name');
  const told = (from: CharId, to: CharId) => s.claims.some((c) => c.from === from && c.to === to && !c.lie);
  const lied = (from: CharId, to: CharId) => s.claims.some((c) => c.from === from && c.to === to && c.lie);
  for (const p of s.pacts) {
    const key = `quest:${g.day}:${p.a}:${p.b}`;
    // 約束の相手に嘘をついた → 破った。両方が伝えた → 守り合った。片方だけ → 伝えなかった方への信頼が少し下がる
    const ka = told(p.a, p.b) && !lied(p.a, p.b);
    const kb = told(p.b, p.a) && !lied(p.b, p.a);
    if (lied(p.a, p.b) || lied(p.b, p.a)) pact(g, key, match, p.a, p.b, !lied(p.a, p.b), !lied(p.b, p.a));
    else if (ka && kb) pact(g, key, match, p.a, p.b, true, true);
    else if (ka !== kb && alive(g, p.a) && alive(g, p.b)) adjustRel(g, ka ? p.a : p.b, ka ? p.b : p.a, MATCH_SOCIAL.oneSided);
  }
  // 約束の外の嘘でも、ばれた相手からは信用を失う（1 組 1 回）
  const seen = new Set<string>();
  for (const c of s.claims) {
    if (!c.lie || !c.caught) continue;
    const k = `${c.to}>${c.from}`;
    if (seen.has(k) || !alive(g, c.to) || !alive(g, c.from)) continue;
    seen.add(k);
    adjustRel(g, c.to, c.from, MATCH_SOCIAL.caught);
    if (c.from === 'hero') heroLieFound(g, c.to);
  }
}

/** クラウン・テリトリー：成立した作戦（番号・場所・石）を守ったか */
export function applyCtSocial(g: GameState, s: CtState & { socialDone?: boolean }): void {
  if (s.socialDone || s.phase !== 'done') return;
  s.socialDone = true;
  const match = t('eng.ct.name');
  for (const o of s.offers) {
    if (o.kind !== 'propose' || !o.to.every((x) => o.replies[x] === 'yes')) continue;
    const members = membersOf(o);
    const out = dealOutcome(s, { round: o.round, kind: o.kind, terms: o.terms, members });
    if (!out) continue;
    for (const a of members) for (const b of members) {
      if (a >= b || out[a] === undefined || out[b] === undefined) continue;
      pact(g, `ct:${g.day}:${o.id}:${a}:${b}`, match, a, b, out[a], out[b]);
      if (o.from === 'hero' && out[a] && out[b] && (a === 'hero' || b === 'hero')) noteMate(g, a === 'hero' ? b : a, 'call', match);
    }
  }
  // 交代の約束（v2）：譲った側は約束したラウンドで果たし済み。次のラウンドで役を替わったかどうかで守った・破ったを残す
  for (const sw of s.swaps ?? []) {
    if (!swapEarned(s, sw)) continue;
    const kept = swapKept(s, sw);
    if (kept === null) continue;
    pact(g, `ctswap:${g.day}:${sw.offer}`, match, sw.creditor, sw.debtor, true, kept);
  }
}

/** ARK records only accepted invitations and the participants' observed destinations. */
export function applyArkSocial(g: GameState, s: ArkState | Ark2State | ArkcState): void {
  // PANDEMIC ARK 新（追いかけっこ版、2026-12-12）：一緒にロックを解いた 2 人と、ワクチンで守った・守られた 2 人だけ、協力として残す
  if (isArkChase(s)) {
    if (s.socialDone || s.phase !== 'done') return;
    s.socialDone = true;
    const seen = new Set<string>();
    for (const e of arkcLogs(s)) {
      if ((e.kind !== 'unlock' && e.kind !== 'save') || !e.target || e.by === e.target) continue;
      const key = `arkc:${g.day}:${[e.by, e.target].sort().join(':')}`;
      // ワクチンで守った方が助けた側。ロックは 2 人で解いた
      if (e.kind === 'save') mateOf(g, e.by, e.target, 'thanks', 'ロックダウン・アーク');
      else if (e.by === 'hero' || e.target === 'hero') noteMate(g, e.by === 'hero' ? e.target : e.by, 'mate', 'ロックダウン・アーク');
      if (seen.has(key)) continue;
      seen.add(key);
      pact(g, key, 'ロックダウン・アーク', e.by, e.target, true, true);
    }
    return;
  }
  if (isArk2(s)) {
    if (s.socialDone || s.phase !== 'done') return;
    s.socialDone = true;
    // Only a jointly witnessed, accepted plan counts as kept. Absence is not proof of betrayal.
    for (const p of s.promises) if (p.accepted && p.seen) pact(g, `ark2:${g.day}:${p.round}:${p.from}:${p.target}`, 'ロックダウン・アーク', p.from, p.target, true, true);
    return;
  }
  if (s.socialDone || s.phase !== 'done') return;
  s.socialDone = true;
  const seen = new Set<string>();
  for (const promise of s.promises) {
    const key = `ark:${g.day}:${promise.round}:${promise.from}:${promise.target}`;
    if (seen.has(key) || !alive(g, promise.from) || !alive(g, promise.target)) continue;
    seen.add(key);
    if (promise.kept) pact(g, key, t('ark.name'), promise.from, promise.target, true, true);
    else if (promise.broke) pact(g, key, t('ark.name'), promise.from, promise.target,
      promise.broke !== promise.from, promise.broke !== promise.target);
  }
}

/** DAY4 distribution is an actual agreed outcome, not a fabricated promise. */
export function applyCcSocial(g: GameState, s: import('../matches/cc').CcState): void {
  const key = `ccSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  for (const history of s.history) for (const [team, shares] of history.shares.entries()) {
    const members = s.teams[team].ids, fair = history.points[team] / 3;
    for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
      if (a === b || shares[b] <= fair + 1 || shares[a] >= fair - 1) continue;
      adjustRel(g, members[a], members[b], { trust: -2, wary: 1 });
    }
  }
}

/** 公開の返答と開封が食い違った事実だけを関係へ残す。隠された札は証拠にしない。 */
export function applyTbSocial(g: GameState, s: import('../matches/tb').TbState): void {
  const key = `tbSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  for (const e of s.evidence) if (g.actors[e.from] && g.actors[e.to]) adjustRel(g, e.to, e.from, { trust: -2, wary: 1 });
  // 最後のゲームを主人公と同じ側で勝った人。決め手の札を主人公が開けたなら、その判断の話になる
  const last = s.results.at(-1);
  if (!last || last.roles.hero !== last.winner) return;
  const cut = s.openings.filter((o) => o.game === last.game).at(-1);
  const decided = cut?.opener === 'hero' && (last.why === 'gems' ? cut.kind === 'gem' : last.why === 'bomb' && cut.kind === 'bomb');
  for (const p of s.players) if (p !== 'hero' && last.roles[p] === last.winner) noteMate(g, p, decided ? 'call' : 'mate', t('eng.tb.name'));
}

/**
 * ラスト・サバイバル（docs/ls.md）：最後まで主人公と同じチームで残った人。水や食料を分けた・見逃した・耳打ちの約束を守った相手とは、その話になる。
 * 主人公が破った・嘘をついた相手とは作らない（競技の中の気持ちの動きは競技の側にある）
 */
export function applyLsSocial(g: GameState, s: import('../matches/ls').LsState): void {
  const key = `lsSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  const match = t('eng.ls.name');
  const team = s.teams.find((x) => x.ids.includes('hero'));
  if (!team || !s.p.hero?.alive) return;
  for (const p of team.ids) {
    if (p === 'hero' || !s.p[p]?.alive) continue;
    const by = (from: CharId, kinds: string[]) => s.debts.some((d) => d.from === from && d.to === (from === 'hero' ? p : 'hero') && kinds.includes(d.kind));
    if (by('hero', ['pactBroken', 'lie', 'withheld']) || by(p, ['pactBroken', 'lie'])) continue;
    noteMate(g, p, by('hero', ['gave', 'cover', 'pactKept']) ? 'thanks' : 'mate', match);
  }
}

/** フォールス・ハンド（docs/fh.md）：「お互い○を出そう」を、主人公と相手の 2 人とも守った対戦がある（別の対戦で破っていない）時だけ */
export function applyFhSocial(g: GameState, s: import('../matches/fh').FhState): void {
  const key = `fhSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  const kept = new Map<CharId, boolean>();
  for (const r of s.log) for (const b of r.bouts) {
    if (!b.deal || (b.a !== 'hero' && b.b !== 'hero')) continue;
    const npc = b.a === 'hero' ? b.b : b.a;
    kept.set(npc, (kept.get(npc) ?? true) && b.ca === b.deal && b.cb === b.deal);
  }
  for (const [npc, ok] of kept) if (ok) noteMate(g, npc, 'thanks', t('eng.fh.name'));
}

/**
 * ワード・ファントム（docs/wp.md）：相談で伝えた言葉が、公開された本人の答えと食い違っていた（嘘がばれた）時だけ、聞いた人の信頼が下がる。
 * 出題者の言葉は数えない（出題者は外させるために誘導してよい）。本当の本命を教えて、聞いた人が当てた時は少しありがたく思う
 */
export function applyWpSocial(g: GameState, s: import('../matches/wp').WpState): void {
  const key = `wpSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  for (const tl of s.tells) {
    if (tl.kind === 'issuer' || !g.actors[tl.from] || !g.actors[tl.to]) continue;
    const r = s.rounds[tl.no];
    const own = r?.answers[tl.from]?.texts ?? [];
    if (!own.length) continue;
    const same = own.some((x) => wpSameAnswer(x, tl.word));
    if (!same) {
      adjustRel(g, tl.to, tl.from, { trust: -2, wary: 1 });
      if (tl.from === 'hero') heroLieFound(g, tl.to);
    } else if (r?.correct?.includes(tl.to)) {
      adjustRel(g, tl.to, tl.from, { like: 1, trust: 1 });
      mateOf(g, tl.from, tl.to, 'thanks', t('eng.wp.name'));
    }
  }
}

/**
 * クラウン・パーク（docs/park.md）：試合の後、答え合わせで分かった嘘と、役に立った話だけを関係へ残す（1日に1回）。
 * 信じて置いて損をした嘘は重い。言った本人も信じていた話は、嘘に数えない。同じ相手の分は、まとめて頭打ちにする
 */
export function applyParkSocial(g: GameState, s: import('../matches/park').ParkState): void {
  const key = `parkSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  const sum = new Map<string, { hurt: number; lies: number; help: number }>();
  for (const a of s.said) {
    if (!a.it || a.g || a.kind === 'no' || a.kind === 'unk' || !g.actors[a.by] || !g.actors[a.to]) continue;
    const k = `${a.to}>${a.by}`, v = sum.get(k) ?? { hurt: 0, lies: 0, help: 0 }, lie = s.truth.lies[a.id];
    const used = s.seats[a.to]?.results[a.it], near = !!used && used.r > a.r && a.kind === 'num' && parkDist(used.c, a.c!) <= 1;
    if (lie && lie !== 'second') { if (near) v.hurt++; else v.lies++; }
    else if (!lie && near && parkDist(used!.c, s.truth.best[a.it]) <= 1) v.help++;
    sum.set(k, v);
  }
  for (const [k, v] of sum) {
    const [to, by] = k.split('>') as [CharId, CharId];
    if (v.hurt || v.lies > 1) adjustRel(g, to, by, { trust: -Math.min(5, v.hurt * 3 + (v.lies > 1 ? 1 : 0)), wary: 1 });
    if (v.help) adjustRel(g, to, by, { like: Math.min(3, v.help), trust: Math.min(3, v.help) });
    if (v.hurt && by === 'hero') heroLieFound(g, to);
    // 役に立つ話だけをした相手（嘘が 1 つでも混ざれば、お礼にはならない）
    const back = sum.get(`${by}>${to}`);
    if (v.help && !v.hurt && !v.lies && !back?.hurt && !back?.lies) mateOf(g, by, to, 'thanks', t('eng.park.name'));
  }
}

/**
 * クラウン・バンク（docs/cbank.md）：答え合わせで、嘘の話で疑いを向けたと分かった時だけ、疑われた人の信頼が下がる。
 * 盗んだこと・見る側に入れたことは競技の中の手なので、関係には残さない
 */
export function applyCbankSocial(g: GameState, s: import('../matches/cbank').CbankState): void {
  const key = `cbankSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  const seen = new Set<string>();
  for (const c of s.claims) {
    const pair = `${c.by}:${c.about}`;
    if (!c.false || (c.k !== 'accuse' && c.k !== 'missing') || seen.has(pair) || !g.actors[c.by] || !g.actors[c.about]) continue;
    seen.add(pair);
    adjustRel(g, c.about, c.by, { trust: -2, wary: 1 });
    if (c.by === 'hero') heroLieFound(g, c.about);
  }
  // 疑われている時に「大丈夫」とかばった人（その人を疑う話もした相手とは作らない）
  for (const c of s.claims) {
    const hurt = (a: CharId, b: CharId) => s.claims.some((x) => x.by === a && x.about === b && (x.k === 'accuse' || x.k === 'missing'));
    if (c.k === 'calm' && g.actors[c.about] && !hurt(c.by, c.about) && !hurt(c.about, c.by)) mateOf(g, c.by, c.about, 'thanks', t('eng.cbank.name'));
  }
}

/**
 * クラウン・ホールデム（docs/pk.md）：口約束を守った・破ったを、試合の後の関係へ残す。
 * 守った・破ったが決まった約束だけ（相手が張らなかった等で試されなかった約束は数えない）。破られた話を聞いた人の信頼も少し下がる
 */
export function applyPkSocial(g: GameState, s: import('../matches/pk').PkState): void {
  const key = `pkSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  for (const q of s.promises) {
    if (!g.actors[q.by] || !g.actors[q.to]) continue;
    if (q.status === 'kept') {
      adjustRel(g, q.to, q.by, MATCH_SOCIAL.kept);
      // 同じ 2 人の間で、破った約束が 1 つも無い時だけ
      if (!s.promises.some((x) => x.status === 'broken' && ((x.by === q.by && x.to === q.to) || (x.by === q.to && x.to === q.by)))) mateOf(g, q.by, q.to, 'thanks', t('eng.pk.name'));
    }
    else if (q.status === 'broken') {
      adjustRel(g, q.to, q.by, MATCH_SOCIAL.broke);
      for (const p of q.heard) if (g.actors[p]) adjustRel(g, p, q.by, { trust: -2, wary: 1 });
    }
  }
}

/**
 * クラウン・カンパニー（docs/comp.md）：1年の会社で、仲が大きく動いた相手だけ、館の関係にも少し残す。
 * 会社の中の好意（0〜1）が高い人は感謝、とても低い人は警戒。主人公に向いた気持ちだけを見る
 */
export function applyCompSocial(g: GameState, s: import('../matches/comp').CompState): void {
  const key = `compSocial:${g.day}`;
  if (s.phase !== 'done' || g.flags[key]) return;
  g.flags[key] = true;
  const P = s.g?.people ?? [], me = P.find((p) => p.me);
  if (!me) return;
  for (const p of P) {
    if (p.me || !g.actors[p.who]) continue;
    const v = p.rel[me.i] ?? 0.5;
    if (v >= 0.78) { adjustRel(g, p.who, 'hero', { trust: 2 }); mateOf(g, 'hero', p.who, 'thanks', t('eng.comp.name')); }
    else if (v <= 0.18) adjustRel(g, p.who, 'hero', { trust: -2, wary: 1 });
  }
}
