/**
 * ARK 会議：疑いの晴れ方の自動対戦（2026-12-11、docs/ark_council.md の「疑いの晴れ方」）。普段の npm test では回さない。
 * 実行：BAL=1 npx vitest run tests/ark_council_balance.test.ts  （MT=3 で議題3つ、N で回数、OUT で書き出し先）
 * 場面は「主人公（市民）が亡くなった人のすぐ近くを見られて議題になる」。弁明の選び方 × 初日からの関係で、追放の率を出す。
 */
import { it } from 'vitest';
import { councilCreate, councilTick, heroDefend, heroVote, heroDeal, cCoverCandidates, cDeflectCandidates, cPublicSusp, cAlive, cRel, type CouncilState, type CDefense } from '../src/matches/ark_council';
import { councilScenario } from '../src/matches/ark_council_scenario';
import type { CharId } from '../src/data/characters';

type Strat = { name: string; def: CDefense; nema: boolean };
function sim(seed: number, st: Strat, rel: [number, number] | null) {
  const setup = councilScenario(seed, { heroRole: 'citizen', scene: 'heroAccused', heroName: 'A', heroGender: 'm', maxTopics: Number(process.env.MT ?? 1) });
  if (rel && rel[0] < 0) { for (const id of setup.players.filter((x) => x !== 'hero' && !setup.dead.includes(x)).slice(0, 5)) (setup.rel[id] ??= {}).hero = { f: 76, c: 68 }; }
  else if (rel) for (const id of setup.players) if (id !== 'hero') (setup.rel[id] ??= {}).hero = { f: rel[0], c: rel[1] };
  const s = councilCreate(setup);
  let target: CharId | undefined;
  for (let i = 0; i < 4000 && s.phase !== 'result'; i++) {
    if (s.prompt?.kind === 'defense') {
      const o = st.def === 'cover' ? cCoverCandidates(s, 'hero')[0] : st.def === 'deflect' ? cDeflectCandidates(s, 'hero')[0]?.id : undefined;
      heroDefend(s, st.def, o);
    }
    if (s.prompt?.kind === 'deal') {
      // 持ちかけは断る（札の効果を素で見る）
      s.prompt = undefined;
    }
    if (s.phase === 'nemawashi' && st.nema && s.cards === 3) {
      target = cAlive(s).filter((x) => x !== 'hero').sort((a, b) => cPublicSusp(s, b) - cPublicSusp(s, a))[0];
      const friends = cAlive(s).filter((x) => x !== 'hero' && x !== target).sort((a, b) => cRel(s, b, 'hero').f - cRel(s, a, 'hero').f).slice(0, 3);
      for (const f of friends) heroDeal(s, 'request', f, target);
    }
    if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, st.nema && target ? target : 'skip');
    councilTick(s, 500);
  }
  const t = s.topics[0];
  return { start: t.before, after: t.after!, exiled: s.exiled === 'hero', none: !s.exiled, votes: s.counts?.hero ?? 0, accepted: s.deals.filter((d) => d.from === 'hero' && d.accepted).length };
}
it.skipIf(!process.env.BAL)('疑いの晴れ方（弁明 × 関係）', () => {
  const out: string[] = [];
  const rels: [string, [number, number] | null][] = [['低 f35c40', [35, 40]], ['乱数(既定)', null], ['仲良し5人', [-1, 0]], ['全員 f75c70', [75, 70]]];
  const strats: Strat[] = [
    { name: 'ごまかす', def: 'dodge', nema: false },
    { name: '指す', def: 'deflect', nema: false },
    { name: '庇って', def: 'cover', nema: false },
    { name: '庇って+根回し', def: 'cover', nema: true },
  ];
  const N = Number(process.env.N ?? 400);
  for (const st of strats) {
    for (const [name, rel] of rels) {
      let d = 0, ex = 0, votes = 0, none = 0, acc = 0;
      for (let seed = 1; seed <= N; seed++) {
        const r = sim(seed, st, rel);
        d += r.after - r.start; ex += +r.exiled; votes += r.votes; none += +r.none; acc += r.accepted;
      }
      out.push(`${st.name.padEnd(10)} ${name.padEnd(10)} 議題で疑い ${(d / N >= 0 ? '+' : '') + (d / N).toFixed(1)}  追放 ${((ex / N) * 100).toFixed(0).padStart(3)}%  追放なし ${((none / N) * 100).toFixed(0).padStart(3)}%  平均票 ${(votes / N).toFixed(1)}${st.nema ? `  お願い成立 ${(acc / N).toFixed(1)}/3` : ''}`);
    }
  }
  require('fs').writeFileSync(process.env.OUT ?? '/tmp/ark_council_balance.txt', out.join('\n'));
});
