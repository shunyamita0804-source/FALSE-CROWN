import { describe, expect, it } from 'vitest';
import { POOL_IDS } from '../src/data/characters';
import { COUNCIL_BANK, COUNCIL_KEYS } from '../src/matches/ark_council_lines';
import {
  councilCreate,
  councilTick,
  cTopic,
  heroDefend,
  heroCover,
  heroDeal,
  heroVote,
  cCoverCandidates,
  cHeroCoverOptions,
  cName,
  cCoverSkill,
  cHeroSelfClaimOptions,
  cHeroClaimOptions,
  heroClaim,
  type CouncilState,
} from '../src/matches/ark_council';
import { councilScenario, type CScene } from '../src/matches/ark_council_scenario';
import type { CRole } from '../src/matches/ark_council';

const make = (seed: number, scene: CScene, heroRole: CRole = 'citizen') =>
  councilCreate(councilScenario(seed, { heroRole, scene, heroName: 'アレックス', heroGender: 'm' }));
function run(s: CouncilState, hero: (s: CouncilState) => void = () => {}) {
  for (let i = 0; i < 4000 && s.phase !== 'result'; i++) {
    hero(s);
    councilTick(s, 500);
  }
  return s;
}

describe('ARK 会議の台詞', () => {
  it('候補15人＋主人公に全部の鍵がある', () => {
    for (const id of [...POOL_IDS, 'hero']) for (const k of COUNCIL_KEYS) expect(COUNCIL_BANK[id]?.[k]?.length, `${id} ${k}`).toBeGreaterThan(0);
  });
  it('差し込みは決まった物だけ', () => {
    for (const [id, keys] of Object.entries(COUNCIL_BANK).filter(([k]) => !k.startsWith('_note')))
      for (const [k, list] of Object.entries(keys ?? {})) for (const t of list ?? []) expect(t.replace(/\{(t|tc|w|wc|v|vc|d|a|s)\}/g, ''), `${id} ${k}`).not.toMatch(/[{}]/);
  });
});

describe('ARK 会議の進行', () => {
  it('主人公が議題になると弁明の4択を待ち、答えると先へ進む', () => {
    const s = make(11, 'heroAccused');
    councilTick(s, 16000);
    for (let i = 0; i < 20 && !s.prompt; i++) councilTick(s, 500);
    expect(s.prompt?.kind).toBe('defense');
    const ally = cCoverCandidates(s, 'hero')[0];
    expect(heroDefend(s, 'cover', ally)).toBe(true);
    run(s);
    const t = s.topics[0];
    expect(t.lines.some((l) => l.kind === 'askCover')).toBe(true);
    expect(t.lines.some((l) => (l.kind === 'cover' || l.kind === 'refuse') && l.from === ally)).toBe(true);
    expect(s.phase).toBe('result');
  });
  it('NPC から庇いを頼まれ、根拠を選んで庇える', () => {
    const s = make(7, 'coverAsk');
    for (let i = 0; i < 80 && s.prompt?.kind !== 'coverAsk'; i++) councilTick(s, 500);
    expect(s.prompt?.kind).toBe('coverAsk');
    const opt = cHeroCoverOptions(s).at(0)!;
    expect(heroCover(s, true, opt.id)).toBe(true);
    expect(cTopic(s)?.lines.some((l) => l.kind === 'cover' && l.from === 'hero')).toBe(true);
  });
  it('200回まわして止まらない・票数の合計が生存者の数', () => {
    const scenes: CScene[] = ['heroAccused', 'coverAsk', 'free'];
    const roles: CRole[] = ['citizen', 'inspector', 'spreader', 'insider'];
    let exiles = 0,
      splits = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const s = make(seed, scenes[seed % 3], roles[seed % 4]);
      const alive = s.players.filter((x) => s.p[x]?.alive).length;
      run(s, (s) => {
        if (s.phase === 'nemawashi' && s.cards === 3) {
          const p = s.players.find((x) => x !== 'hero' && s.p[x]?.alive)!;
          heroDeal(s, 'promise', p);
        }
        if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
      });
      expect(s.phase).toBe('result');
      const total = Object.values(s.counts ?? {}).reduce((a, b) => a + (b ?? 0), 0);
      expect(total).toBe(alive);
      if (s.exiled) exiles++;
      const top = Math.max(...Object.values(s.counts ?? {}).map((x) => x ?? 0));
      if (top <= alive / 2) splits++;
      for (const t of s.topics) for (const l of t.lines) expect(l.text.length).toBeGreaterThan(0);
    }
    // 票が割れる会議と、決まる会議の両方がある（多数派＝真実にしない）
    expect(exiles).toBeGreaterThan(20);
    expect(splits).toBeGreaterThan(20);
  });
  it('約束を破られた本人だけが票数のずれで気づく', () => {
    let found = false;
    for (let seed = 1; seed <= 300 && !found; seed++) {
      const s = make(seed, 'free');
      run(s, (s) => {
        if (s.phase === 'nemawashi' && s.cards === 3) {
          const p = s.players.filter((x) => x !== 'hero' && s.p[x]?.alive);
          for (const x of p.slice(0, 3)) {
            const v = p.find((y) => y !== x)!;
            heroDeal(s, 'request', x, v);
          }
        }
        if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
      });
      const n = s.notices.find((n) => n.to === 'hero');
      if (n) {
        found = true;
        for (const w of n.who) expect(s.breaks.some((b) => b.who === w && b.to === 'hero') || n.kind === 'betrayedSome').toBe(true);
      }
    }
    expect(found).toBe(true);
  });
  it('台詞の見本（目で確かめる用）', () => {
    const s = make(5, 'heroAccused');
    run(s, (s) => {
      if (s.prompt?.kind === 'defense') heroDefend(s, 'fact');
      if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
    });
    const out = s.topics.flatMap((t) => t.lines.map((l) => `${cName(s, l.from)}「${l.text}」 ✓${l.agree.length} ？${l.doubt.length}`));
    if (process.env.COUNCIL_PRINT) console.log(out.join('\n'), s.counts, s.exiled);
    expect(out.length).toBeGreaterThan(2);
  });
});

describe('ARK 会議：疑いの晴れ方（2026-12-11 調整）', () => {
  // 主人公（市民）が「すぐ近くで見た」と議題にされ、最初の候補に庇ってもらう。初日からの関係で追放の率に差が出ること
  const exileRate = (rel: [number, number], n = 80) => {
    let ex = 0;
    for (let seed = 1; seed <= n; seed++) {
      const setup = councilScenario(seed, { heroRole: 'citizen', scene: 'heroAccused', heroName: 'A', heroGender: 'm', maxTopics: 3 });
      for (const id of setup.players) if (id !== 'hero') (setup.rel[id] ??= {}).hero = { f: rel[0], c: rel[1] };
      const s = councilCreate(setup);
      run(s, (s) => {
        if (s.prompt?.kind === 'defense') heroDefend(s, 'cover', cCoverCandidates(s, 'hero')[0]);
        if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
      });
      if (s.exiled === 'hero') ex++;
    }
    return ex / n;
  };
  it('嫌われていると庇ってもらってもほぼ追放、好かれていると晴れることが多い（ただし0にはならない）', () => {
    const low = exileRate([35, 40]);
    const high = exileRate([75, 70]);
    expect(low).toBeGreaterThan(0.6);
    expect(high).toBeLessThan(0.4);
    expect(high).toBeGreaterThan(0.03);
    expect(low - high).toBeGreaterThan(0.35);
  });
  it('検査官の騙りは会議に1回まで', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const s = run(councilCreate(councilScenario(seed, { heroRole: 'citizen', scene: 'free', heroName: 'A', heroGender: 'm', maxTopics: 3 })));
      const fakes = s.topics.flatMap((t) => t.lines).filter((l) => l.grounds === 'scan' && l.fact?.fake && l.kind === 'claim');
      expect(fakes.length).toBeLessThanOrEqual(1);
    }
  });
});

describe('ARK 会議：庇いの受け方と効き方（2026-12-11 本人と相談）', () => {
  it('感染者に頼むと、断るか生ぬるく庇う（本気で庇うのは自分が疑われている時だけ）', () => {
    let weak = 0, asked = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const s = make(seed, 'heroAccused');
      const spreader = s.players.find((x) => s.p[x]?.alive && s.p[x]!.role === 'spreader' && x !== 'hero');
      if (!spreader) continue;
      run(s, (s) => {
        if (s.prompt?.kind === 'defense') heroDefend(s, 'cover', spreader);
        if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
      });
      asked++;
      if (s.topics[0].lines.some((l) => l.kind === 'cover' && l.from === spreader && l.style === 'weak')) weak++;
    }
    expect(asked).toBeGreaterThan(50);
    expect(weak).toBeGreaterThan(0);
  });
  it('根拠のない庇いの言い方は庇った人の得意な能力の色になる', () => {
    for (let seed = 1; seed <= 120; seed++) {
      const s = make(seed, 'heroAccused');
      run(s, (s) => {
        if (s.prompt?.kind === 'defense') heroDefend(s, 'cover', cCoverCandidates(s, 'hero')[0]);
        if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
      });
      for (const l of s.topics.flatMap((t) => t.lines).filter((l) => l.kind === 'cover' && l.from !== 'hero' && l.grounds === 'none' && l.style !== 'weak'))
        expect(l.style).toBe(cCoverSkill(l.from as never).style);
    }
  });
});

describe('ARK 会議：検査官の名乗りと対抗（2026-12-11 本人と相談）', () => {
  it('追い詰められた感染者の「検査官を名乗る」は、本物に対抗されるとほぼ追放、対抗されなければ逃げ切りやすい', () => {
    let n = 0, ctr = 0, exC = 0, nC = 0, exN = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const s = make(seed, 'heroAccused', 'spreader');
      run(s, (s) => {
        if (s.prompt?.kind === 'defense') heroDefend(s, 'claimInsp', cHeroSelfClaimOptions(s)[0].id);
        if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
      });
      n++;
      expect(s.topics[0].lines.some((l) => l.selfClaim && l.from === 'hero')).toBe(true);
      if (s.topics[0].lines.some((l) => l.kind === 'counter' && l.target === 'hero')) {
        ctr++;
        if (s.exiled === 'hero') exC++;
      } else {
        nC++;
        if (s.exiled === 'hero') exN++;
      }
    }
    expect(ctr / n).toBeGreaterThan(0.6);
    expect(exC / ctr).toBeGreaterThan(0.7);
    if (nC >= 10) expect(exN / nC).toBeLessThan(exC / ctr);
  });
  it('主人公が本物の検査官なら、騙りに「検査官は私」で対抗できる', () => {
    let done = 0;
    for (let seed = 1; seed <= 400 && done < 3; seed++) {
      const s = councilCreate(councilScenario(seed, { heroRole: 'inspector', scene: 'free', heroName: 'A', heroGender: 'm', maxTopics: 3 }));
      run(s, (s) => {
        const o = cHeroClaimOptions(s).find((x) => x.id.startsWith('counter:'));
        if (o) {
          expect(o.lie).toBe(false);
          expect(heroClaim(s, o.id)).toBe(true);
          const l = s.topics.flatMap((t) => t.lines).at(-1)!;
          expect(l.kind).toBe('counter');
          expect(l.from).toBe('hero');
          done++;
        }
        if (s.phase === 'vote' && !s.ballots.hero) heroVote(s, 'skip');
      });
    }
    expect(done).toBeGreaterThan(0);
  });
  it('NPC の感染者・内通者も追い詰められると名乗り、相方は同意で乗る', () => {
    let found = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const s = run(councilCreate(councilScenario(seed, { heroRole: 'citizen', scene: 'free', heroName: 'A', heroGender: 'm', maxTopics: 3 })));
      for (const t of s.topics) {
        const l = t.lines.find((l) => l.selfClaim);
        if (!l) continue;
        found++;
        expect(l.from).toBe(t.target);
        expect(['spreader', 'insider']).toContain(s.p[l.from as never]!.role);
        for (const m of s.p[l.from as never]!.mates) if (m !== 'hero' && s.p[m]?.alive) expect(l.agree).toContain(m);
      }
    }
    expect(found).toBeGreaterThan(5);
  });
});
