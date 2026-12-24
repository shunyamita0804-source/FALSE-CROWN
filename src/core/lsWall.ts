import type { CharId } from '../data/characters';

/** 寝たふりの間に聞こえる、起きている2人の話の元になる出来事。about＝その出来事に関わった仲間（その人が話し出す） */
export interface WallFact { key: string; good: boolean; about?: CharId; vars?: Record<string, string> }
export interface WallLine { who: CharId; key: string; vars?: Record<string, string> }

/**
 * 寝たふりの夜の2人の話の筋（3行まで）。
 * - ほめる話の後は、とがめる締めの一言にしない（「借りは返す」のすぐ後に「次に妙な真似したら」と言っていた）
 * - 同じ人は同じ一言を2度言わない（分けた夜のたびに同じ3行が流れた）。話す事が残っていなければ空（その夜は聞こえない）
 */
export function wallPlan(facts: WallFact[], a0: CharId, b0: CharId, trust: (id: CharId) => number, said: readonly string[]): WallLine[] {
  const fresh = (l: WallLine) => !said.includes(`${l.who}:${l.key}`);
  const speaker = (f: WallFact) => (f.about === b0 ? b0 : a0);
  const f = [...facts.filter((x) => !x.about || x.about === a0 || x.about === b0), { key: 'none', good: true } as WallFact]
    .find((x) => fresh({ who: speaker(x), key: `f.${x.key}` }));
  if (!f) return [];
  const a = speaker(f);
  const b = a === a0 ? b0 : a0;
  const trB = trust(b);
  const reply = f.key === 'none' ? (trB >= 55 ? 'agree.good' : trB < 38 ? 'doubt' : 'agree.plain')
    : f.good ? (trB >= 45 ? 'agree.good' : 'agree.plain')
      : trB < 45 ? 'neg.agree' : 'neg.defend';
  const avg = (trust(a) + trB) / 2;
  const close = avg >= 55 ? 'close.good' : avg < 38 && !f.good ? 'close.bad' : 'close.plain';
  return [{ who: a, key: `f.${f.key}`, vars: f.vars }, { who: b, key: reply }, { who: a, key: close }].filter(fresh);
}
