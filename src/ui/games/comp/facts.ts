import * as RL from '../../../matches/comp_rule';
import type { CompEvKind, CompG, CompPerson } from '../../../matches/comp_rule';

/** 言葉と、中で起きている事をそろえる決まり。画面を使わないので tests/truth_comp.test.ts からそのまま呼べる */

/** 知らせを出しておく時間。短い時間が指定されていても、読み終わるまでは残す（1秒に満たない場面転換はそのまま） */
export const readMs = (html: string, ms: number): number =>
  ms < 1000 ? ms : Math.max(ms, 900 + [...html.replace(/<[^>]*>/g, '').replace(/\s/g, '')].length * 85);

/** 弱みを突きつけられた時の一言。「返します」と言うのは、隠したお金がある時だけ */
export const caughtKey = (t: CompEvKind, bag: number): string => (t === 'steal' && bag > 0 ? '8ac' : '9gd');

/** 社長へのゴマの返事。「さっきも聞いた」は、すぐ前の人と同じ話をした時だけ */
export const wooKey = (w: { r: number; dup: number }, n: number): string => (w.dup === 1 && w.r < 2 ? '9ag' : w.r === 1 ? '9m0' : `9${w.r ? 'g' : 'b'}${n}`);

/** 評価が変わった人の一言。A を喜ぶのは、本当に A になった時だけ */
export const upKey = (gr: string | null | undefined): string => (gr === 'A' ? 'gA' : '9tk');
/** 成果の話に納得した人の一言。「Cですか」は、C の時だけ */
export const agreeKey = (gr: string | null | undefined): string => (gr === 'C' ? 'gC' : '9m0');
/** 給料の後に文句を言う人。約束の話をするのは、主人公が約束を破った時だけ */
export function payGripe(L: CompPerson[], g: CompG): { x: CompPerson; k: string } | null {
  const b = L.find((x) => x.broke8);
  if (b) return { x: b, k: RL.pres(g).me ? 'pb' : '9wb' };
  const c = L.find((x) => x.i && g.gr?.[x.i] === 'C' && x.fair8! < 0);
  return c ? { x: c, k: '9wb' } : null;
}
/** 「このままだと奈落棟」と打ち明けるのは、いま落ちる順位の人だけ */
export const sinking = (g: CompG, x: CompPerson, fall: number): boolean => g.people.slice().sort((a, b) => a.gold - b.gold).indexOf(x) < fall;

/** しらを切って通る見込みの、言い表し方 */
export const denyKey = (p: number): string => (p >= 0.6 ? 'comp.saw.p2' : p >= 0.38 ? 'comp.saw.p1' : 'comp.saw.p0');

/** 信任決議で社長に突きつける物。本当に起きている事だけを、重い順に3つまで */
export function charges(g: CompG): { k: string; ic: string; v: Record<string, number> }[] {
  const pr = RL.pres(g), r = g.rec.at(-1), L: { k: string; ic: string; v: Record<string, number> }[] = [];
  if (g.weak > 0) L.push({ k: 'weak', ic: 'p_bag', v: { n: g.weak } });
  if (r?.minus) L.push({ k: 'minus', ic: 'p_env', v: {} });
  if (g.inv < 0) L.push({ k: 'inv', ic: 'coin', v: { n: -g.inv } });
  if (pr.vr && !pr.vr.ok) L.push({ k: 'vow', ic: 'sl_final', v: { n: pr.vr.n, a: pr.vr.a } });
  if (g.S < 50) L.push({ k: 'faith', ic: 'sl_give_up', v: { n: Math.round(g.S) } });
  return L.slice(0, 3);
}

export interface CompRumour { k: string; w: CompPerson; ev: CompEvKind | null }
/** x が主人公に話すうわさ。k は台詞の鍵、ev は本当の話で弱みになる物。仲がいいほど本当の事を話す（嘘もある） */
export function rumour(g: CompG, x: CompPerson, sure = false): CompRumour {
  const me = g.people[0]!, pr = RL.pres(g), sn = RL.sen(g), O = RL.on(g).filter((z) => z !== me), boss = me === pr;
  const tr = g.traitor != null ? g.people[g.traitor] : null, q: CompRumour[] = [];
  const rich = O.filter((z) => z !== x && z.bag > 0 && z.bag / Math.max(1, RL.honey(g, z)) > 0.3 && (RL.seenOf(g).some((s) => s.by === x.i && s.who === z.i) || RL.rand() < 0.35));
  if (rich.length) {
    q.push({ k: 'ru0', w: RL.pick(rich), ev: 'steal' });
    if (rich.includes(pr) && x.t < 52) q.push({ k: 'ru0', w: pr, ev: 'steal' });
  }
  // 裏切り者がそのまま専務に上がった月は、「専務と相談」の話にしない。主人公が専務の時は、専務の部屋や専務の様子の話を、本人に聞かせない
  if (tr && tr !== x && x !== sn && tr !== sn && tr.role && tr.act === 'plot' && sn && !sn.me) q.push({ k: 'ru1', w: tr, ev: 'bribe' });
  if (g.ally && x !== pr && x !== sn && !boss) q.push({ k: 'ru2', w: pr, ev: 'pact' });
  if (g.W > 45 && !g.ally && sn && !sn.me && x !== sn) q.push({ k: 'ru3', w: sn, ev: null });
  if (q.length && (sure || RL.rand() < 0.25 + x.rel[0]! * 0.75 + x.honest * 0.15)) return RL.pick(q);
  const C = O.filter((z) => z !== x && z !== pr), w = RL.pick(C.length ? C : O), room = sn && !sn.me && w !== sn && x !== sn;
  return { k: room ? RL.pick(['ru0', 'ru1']) : 'ru0', w, ev: null };
}
