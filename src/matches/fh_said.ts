/**
 * フォールス・ハンド：「何を出す？」への答えと、実際に出した札の照らし合わせ（2026-12-23）。
 * 見えるのは、聞いた本人（to）が知っていることだけ。食い違いは「嘘」と決めつけず、言った色と出した色をそのまま並べる
 * （気が変わっただけのこともあるため）。
 */
import type { CharId } from '../data/characters';
import type { FhBout, FhClaim, FhColor, FhRound } from './fh';

export interface SaidCheck {
  round: number;
  who: CharId;
  said: FhColor;
  /** 実際に出した色。そのラウンドに対戦が無かった時は null */
  shown: FhColor | null;
  /** 2 人で出す色を約束した（約束を守ったかは別に出るので、言った色との食い違いには数えない） */
  dealt: boolean;
}

const cardOf = (b: FhBout, p: CharId): FhColor => (b.a === p ? b.ca : b.cb);

/** to が聞いた「○ を出す」の答え合わせ。1 ラウンドに同じ人から何度も聞いた時は、最後の答えだけ */
export function saidChecks(v: { claims: FhClaim[]; log: FhRound[] }, to: CharId, round?: number): SaidCheck[] {
  const out: SaidCheck[] = [];
  for (const r of v.log) {
    if (round !== undefined && r.round !== round) continue;
    const last = new Map<CharId, FhColor | null>();
    for (const c of v.claims) if (c.round === r.round && c.to === to && c.from !== to) last.set(c.from, c.color);
    for (const [who, said] of last) {
      if (!said) continue;
      const b = r.bouts.find((x) => x.a === who || x.b === who);
      const withMe = !!b && (b.a === to || b.b === to);
      out.push({ round: r.round, who, said, shown: b ? cardOf(b, who) : null, dealt: withMe && !!b.deal });
    }
  }
  return out;
}

/** 言った色と違う札を出したか */
export const saidOff = (c: SaidCheck): boolean => !!c.shown && c.shown !== c.said && !c.dealt;

/** who がこの試合で to に言った色のうち、違う札を出した回数と、確かめられた回数 */
export function saidRecord(v: { claims: FhClaim[]; log: FhRound[] }, to: CharId, who: CharId): { off: number; of: number } {
  const list = saidChecks(v, to).filter((c) => c.who === who && c.shown && !c.dealt);
  return { off: list.filter(saidOff).length, of: list.length };
}
