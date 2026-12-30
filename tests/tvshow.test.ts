import { describe, expect, it } from 'vitest';
import { aliveIds, newGame } from '../src/core/state';
import { placeIn } from '../src/world/sim';
import { startDating } from '../src/core/dating';
import {
  applyAired, applyFallout, CAM_KINDS, confCandidates, recordCam, falloutsFor, confQuestions, goukonSeats, highlightsFor, isConfClip, npcConfessions, rankingFor, recordConfession, resolveGoukon, romanceCandidates, tvOf, TV_DATA, hlTexts, loveFrame, palFrame, trustTalkDue,
} from '../src/core/tvshow';
import { flowFor } from '../src/core/tvViewers';
import { rel } from '../src/core/state';
import { NPC_BY_ID, RETIRED_IDS, type CharId, type NpcId } from '../src/data/characters';
import { CONFESS, npcConfessLines } from '../src/core/tvConfess';
import { MARRIED } from '../src/core/lover';
import { romanceOf } from '../src/core/romance';
import type { GameState } from '../src/core/types';

/** リアリティ番組（core/tvshow.ts、2026-12-10）：人気ランキング・告白部屋・合コンの決まり */
const CAST = ['npc_02_kanzaki', 'npc_03_kurose', 'npc_04_mido', 'npc_05_shiraishi', 'npc_06_kiryu', 'npc_09_asahina', 'npc_11_kisaragi', 'npc_16_yulia', 'npc_17_allen', 'npc_18_lance', 'npc_19_celine'];
function day2(seed: number): GameState {
  const s = newGame({ gender: 'm', name: '試験 太郎', seed, cast: CAST });
  s.day = 2;
  for (const id of aliveIds(s)) { s.actors[id].house = 'living'; placeIn(s, id, 'dining'); }
  return s;
}

describe('人気ランキング', () => {
  it('残っている全員（主人公を含む）に票が付き、同じ朝は同じ順位。票は多い順', () => {
    const s = day2(3);
    const a = rankingFor(s);
    const b = rankingFor(s);
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(a.length).toBe(aliveIds(s).length);
    expect(a.some((r) => r.id === 'hero')).toBe(true);
    for (let i = 1; i < a.length; i++) expect(a[i - 1].votes).toBeGreaterThanOrEqual(a[i].votes);
  });
  it('主人公の順位は固定されない（種によって上にも下にもなる）', () => {
    const ranks = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) ranks.add(rankingFor(day2(seed)).find((r) => r.id === 'hero')!.rank);
    expect(Math.min(...ranks)).toBeLessThanOrEqual(3);
    expect(Math.max(...ranks)).toBeGreaterThanOrEqual(8);
  });
});

describe('告白部屋', () => {
  it('問いは 3 つ（信用・警戒・3 つ目）。気になる人は異性で色恋のある人だけ', () => {
    const s = day2(5);
    const q = confQuestions(s);
    expect(q.slice(0, 2)).toEqual(['trust', 'wary']);
    for (const id of romanceCandidates(s)) expect(NPC_BY_ID[id].gender).not.toBe(s.hero.gender);
  });
  it('名指しの「信用」は翌朝の放送で相手の好意を上げ、「警戒」は下げる。効き目は 1 回だけ', () => {
    const s = day2(7);
    const [x, y] = aliveIds(s).filter((id) => id !== 'hero') as NpcId[];
    recordConfession(s, [{ kind: 'trust', who: x }, { kind: 'wary', who: y }]);
    const bx = rel(s, x, 'hero').like, by = rel(s, y, 'hero').like;
    s.day = 3;
    expect(highlightsFor(s).some((h) => h.kind === 'confTrust' && h.a === x)).toBe(true);
    applyAired(s);
    expect(rel(s, x, 'hero').like).toBeGreaterThan(bx);
    expect(rel(s, y, 'hero').like).toBeLessThan(by);
    const ax = rel(s, x, 'hero').like;
    applyAired(s);
    expect(rel(s, x, 'hero').like).toBe(ax);
  });
  it('NPC の本音は夜ごとに 1〜2 人', () => {
    const s = day2(9);
    const c = npcConfessions(s);
    expect(c.length).toBeGreaterThanOrEqual(1);
    expect(c.length).toBeLessThanOrEqual(2);
    expect(npcConfessions(s)).toBe(c);
  });
});

describe('合コンの夜', () => {
  it('席は 8 人まで・男女が交互。両思いだけがカップル成立。1 大会 1 回', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = day2(seed);
      const seats = goukonSeats(s);
      expect(seats.length).toBeLessThanOrEqual(8);
      const g = (id: CharId) => (id === 'hero' ? s.hero.gender : NPC_BY_ID[id as NpcId].gender);
      for (let i = 1; i < Math.min(seats.length, 6); i++) if (seats.filter((x) => g(x) === 'm').length >= 3 && seats.filter((x) => g(x) === 'f').length >= 3) expect(g(seats[i])).not.toBe(g(seats[i - 1]));
      const r = resolveGoukon(s, seats, null);
      for (const [a, b] of r.pairs) { expect(r.picks[a]).toBe(b); expect(r.picks[b]).toBe(a); }
      expect(tvOf(s).goukon).toBe(r);
    }
  });
  it('台詞の表情・話し手の鍵がそろっている', () => {
    expect(Object.keys(TV_DATA.highlights)).toEqual(expect.arrayContaining(['confTrust', 'goukon', 'elim', 'quiet']));
    expect(TV_DATA.goukon.seatTalk._default_m.length).toBeGreaterThan(0);
  });
});

describe('告白部屋（12-10：必ず選ぶ・奈落棟・翌朝の言い分）', () => {
  it('3 つの問いはどれも人を選ぶ（優勝できる？はもう出ない）。異性の候補がいなければライバル', () => {
    for (let seed = 1; seed <= 20; seed++) expect(confQuestions(day2(seed))).not.toContain('win');
    const s = day2(2);
    for (const id of aliveIds(s)) if (id !== 'hero' && NPC_BY_ID[id as NpcId].gender === 'f') s.actors[id].alive = false;
    expect(confQuestions(s)[2]).toBe('rival');
  });
  it('奈落棟にいる時は、同じ棟の人だけを選べる。既婚の人は「気になる人」に出ない', () => {
    const s = day2(4);
    const ids = aliveIds(s).filter((x) => x !== 'hero');
    s.actors.hero.house = 'prison';
    for (const id of ids.slice(0, 3)) s.actors[id].house = 'prison';
    expect(new Set(confCandidates(s))).toEqual(new Set(ids.slice(0, 3)));
    s.actors.hero.house = 'living';
    for (const id of romanceCandidates(s)) expect(['npc_07_tachibana', 'npc_20_marlene', 'npc_12_kuze']).not.toContain(id);
  });
  it('翌朝：警戒と言われた人・気になると言われた人が話しかけてくる。恋人がいれば先に妬く', () => {
    const s = day2(6);
    const wary = 'npc_02_kanzaki' as NpcId, love = 'npc_19_celine' as NpcId;
    recordConfession(s, [{ kind: 'trust', who: 'npc_03_kurose' }, { kind: 'wary', who: wary }, { kind: 'love', who: love }]);
    s.day = 3;
    let f = falloutsFor(s);
    expect(f.map((x) => x.kind)).toEqual(['wary', 'love']);
    // 主人公がセリーヌと付き合っているのに、告白部屋で「気になる人」にロザリーを挙げた
    startDating(s, 'hero', 'npc_19_celine');
    recordConfession(s, [{ kind: 'trust', who: 'npc_03_kurose' }, { kind: 'wary', who: wary }, { kind: 'love', who: 'npc_11_kisaragi' }]);
    s.day = 4;
    f = falloutsFor(s);
    expect(f[0]).toMatchObject({ kind: 'jealous', who: 'npc_19_celine', b: 'npc_11_kisaragi' });
  });
  it('言い分で気持ちが動く：気になると言われた人に「あれは嘘」は好意が下がり、「本当」は上がる', () => {
    const s = day2(8);
    const x = 'npc_19_celine' as NpcId;
    const b0 = rel(s, x, 'hero').like;
    applyFallout(s, { kind: 'love', who: x }, 'lie');
    expect(rel(s, x, 'hero').like).toBeLessThan(b0);
    const b1 = rel(s, x, 'hero').like;
    applyFallout(s, { kind: 'love', who: x }, 'true');
    expect(rel(s, x, 'hero').like).toBeGreaterThan(b1);
  });
  it('翌朝の台詞は、恋人になれる人・名指しされうる人の分がそろっている', () => {
    const F = TV_DATA.confession.fallout;
    for (const id of ['npc_03_kurose', 'npc_11_kisaragi', 'npc_05_shiraishi', 'npc_16_yulia', 'npc_19_celine', 'npc_04_mido', 'npc_10_kujo', 'npc_06_kiryu', 'npc_17_allen', 'npc_18_lance']) {
      for (const k of ['ask', 'true', 'lie', 'forced'] as const) { expect(F.jealous[id][k][0]).toBeTruthy(); expect(F.love[id][k][0]).toBeTruthy(); }
    }
    expect(Object.keys(F.wary).length).toBe(22); // 2026-12-17 ワット・レックス・モニカ、2026-12-23 2 周目の 4 人を足した
  });
});

describe('朝の番組の名場面（12-10：競技・裏切り・館のカメラ）', () => {
  const withHistory = (s: GameState) => {
    s.history.push({ day: 1, main: 'cin', mainRanking: ['npc_03_kurose', 'npc_04_mido', 'hero', 'npc_02_kanzaki'], mainScores: {}, prisonGame: 'p01', prisonRanking: ['npc_06_kiryu', 'npc_05_shiraishi'], prisonScores: {}, eliminated: [], rewards: {} });
    return s;
  };
  it('競技の名場面：メインマッチの一番かやらかしのどちらか 1 つ。脱落が無い日は奈落マッチの一番も', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const hl = highlightsFor(withHistory(day2(seed)));
      const main = hl.filter((x) => x.kind === 'mainTop' || x.kind === 'mainFlop');
      expect(main.length).toBe(1);
      expect(main[0].game).toBe('cin');
      kinds.add(main[0].kind);
      if (main[0].kind === 'mainTop') expect(main[0].a).toBe('npc_03_kurose');
      else expect(main[0].a).toBe('npc_02_kanzaki');
      expect(hl.some((x) => x.kind === 'prisonTop' && x.a === 'npc_06_kiryu')).toBe(true);
    }
    expect(kinds.size).toBe(2);
  });
  it('館のカメラ：抜け出しで見つかった夜は翌朝に流れ、主人公の話題が上がる。台詞はどの場面にもある', () => {
    const s = withHistory(day2(4));
    s.day = 1;
    recordCam(s, { kind: 'caught', a: 'hero', b: 'npc_11_kisaragi', cam: '03' });
    recordCam(s, { kind: 'caught', a: 'hero', b: 'npc_11_kisaragi', cam: '03' });
    expect(tvOf(s).cam![1].length).toBe(1);
    s.day = 2;
    const hl = highlightsFor(s);
    const c = hl.find((x) => CAM_KINDS.has(x.kind))!;
    expect(c).toMatchObject({ kind: 'camCaughtDuo', a: 'hero', b: 'npc_11_kisaragi', cam: '03' });
    const h0 = tvOf(s).heat.hero ?? 0;
    applyAired(s);
    expect(tvOf(s).heat.hero ?? 0).toBeGreaterThan(h0);
    for (const k of ['mainTop', 'mainFlop', 'prisonTop', 'betray', 'camCaught', 'camCaughtDuo', 'camShadow', 'camVisit', 'camVisitNpc', 'camNightNpc', 'goukonHands'] as const) {
      const d = TV_DATA.highlights[k];
      expect(d, k).toBeTruthy();
      expect(d.lines.length, k).toBeGreaterThanOrEqual(2);
      expect(d.comments.length, k).toBeGreaterThanOrEqual(4);
    }
  });
  it('名場面は多くて 4 つ＋告白部屋（主人公と NPC）。裏切りが流れると、見ていた人の裏切った人への信用が下がる', () => {
    const s = withHistory(day2(5));
    s.facts.push({ t: 0, day: 1, phase: 'main', type: 'betrayal', actors: ['npc_04_mido', 'npc_05_shiraishi'], text: '' });
    s.facts.push({ t: 0, day: 1, phase: 'curfew', type: 'invite', actors: ['npc_17_allen', 'npc_16_yulia'], text: 'アレンがユリアの個室を訪ねた（入室）' });
    (tvOf(s).cam ??= {})[1] = [{ kind: 'visit', a: 'hero', b: 'npc_19_celine' }];
    tvOf(s).conf[1] = [{ kind: 'trust', who: 'npc_03_kurose' }, { kind: 'wary', who: 'npc_02_kanzaki' }, { kind: 'rival', who: 'npc_06_kiryu' }];
    const hl = highlightsFor(s);
    expect(hl.filter((x) => x.kind.startsWith('conf')).length).toBe(3);
    // NPC の告白は数に入れない（告白部屋のコーナーとして全部流す。2026-12-23 本人）
    // 館のカメラに映った NPC も別の枠（主人公も映った朝は 1 つ。2026-12-30 本人「他の NPC の夜徘徊してたやつとかも」）
    expect(hl.filter((x) => !isConfClip(x) && x.kind !== 'camNightNpc').length).toBeLessThanOrEqual(4);
    expect(hl.some((x) => x.kind === 'camNightNpc' && x.a === 'npc_17_allen' && x.b === 'npc_16_yulia')).toBe(true);
    expect(hl.some((x) => x.kind === 'camVisit' && x.a === 'npc_19_celine')).toBe(true);
    expect(hl.some((x) => x.kind === 'betray' && x.a === 'npc_04_mido')).toBe(true);
    const before = rel(s, 'npc_09_asahina', 'npc_04_mido').trust;
    applyAired(s);
    expect(rel(s, 'npc_09_asahina', 'npc_04_mido').trust).toBeLessThan(before);
  });
  it('夜に異性の部屋を訪ねたのが流れると、その人と付き合っている人が妬く', () => {
    const s = withHistory(day2(6));
    startDating(s, 'npc_19_celine', 'npc_18_lance');
    (tvOf(s).cam ??= {})[1] = [{ kind: 'visit', a: 'hero', b: 'npc_19_celine' }];
    const before = rel(s, 'npc_18_lance', 'hero').like;
    applyAired(s);
    expect(rel(s, 'npc_18_lance', 'hero').like).toBeLessThan(before);
  });
});

describe('朝の番組（12-11：同性の二人・信用の話・困りごとの部屋）', () => {
  it('同性の二人の夜の映像は「付き合ってる？」などを出さない。異性・付き合っている二人はこれまで通り', () => {
    const s = day2(11);
    const male = CAST.find((id) => NPC_BY_ID[id as NpcId].gender === 'm') as NpcId;
    const female = CAST.find((id) => NPC_BY_ID[id as NpcId].gender === 'f') as NpcId;
    const love = /付き合|尊い|デート|脈あり|ドキドキ|進展/;
    const same = hlTexts(s, { kind: 'camCaughtDuo', a: 'hero', b: male });
    expect(palFrame(s, { kind: 'camCaughtDuo', a: 'hero', b: male })).toBe(true);
    expect([...same.comments, ...same.lines.map((l) => l.t)].some((t) => love.test(t))).toBe(false);
    expect(flowFor(s, { kind: 'camVisit', a: male }).some((t) => love.test(t))).toBe(false);
    expect(loveFrame(s, 'hero', female)).toBe(true);
    expect(hlTexts(s, { kind: 'camCaughtDuo', a: 'hero', b: female }).comments).toContain('付き合ってる？');
    // 同性どうしでも、付き合っている二人なら色恋の目で見てよい（今は付き合いは異性だけなので、印だけ確かめる）
    for (const k of ['camCaughtDuo', 'camVisit', 'camVisitNpc', 'camNightNpc'] as const) expect(TV_DATA.highlights[k].pal?.lines?.length ?? 3).toBeGreaterThan(0);
  });
  it('「信用している」と言った相手は、放送の日に話しかけると 1 回だけ放送のことを切り出す。台詞は 15 人分', () => {
    const s = day2(12);
    const coco = 'npc_03_kurose' as NpcId;
    recordConfession(s, [{ kind: 'trust', who: coco }, { kind: 'wary', who: 'npc_02_kanzaki' }, { kind: 'love', who: 'npc_19_celine' }]);
    s.day = 3;
    expect(trustTalkDue(s, coco)).toBe(false); // まだ放送前
    tvOf(s).shown.push(3);
    expect(trustTalkDue(s, coco)).toBe(true);
    expect(trustTalkDue(s, 'npc_02_kanzaki')).toBe(false);
    expect(falloutsFor(s).some((f) => f.who === coco)).toBe(false); // 向こうからは来ない
    const b0 = rel(s, coco, 'hero').like;
    applyFallout(s, { kind: 'trust', who: coco }, 'true');
    expect(rel(s, coco, 'hero').like).toBeGreaterThan(b0);
    expect(trustTalkDue(s, coco)).toBe(false);
    const F = TV_DATA.confession.fallout;
    expect(Object.keys(F.trust).sort()).toEqual(Object.keys(F.wary).sort());
    for (const id of Object.keys(F.trust)) for (const k of ['ask', 'true', 'lie', 'forced'] as const) expect(F.trust[id][k][0]).toBeTruthy();
  });
});

describe('NPC の告白部屋を番組に出す（2026-12-23 本人）', () => {
  const npcClips = (s: GameState) => highlightsFor(s).filter((h) => h.kind.startsWith('npcConf'));
  it('ほかの名場面が多い朝でも、NPC の告白は全員分流れる。主人公の告白とは続けて並ぶ', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = day2(seed);
      const ids = aliveIds(s).filter((x) => x !== 'hero') as NpcId[];
      const clips = npcConfessions(s);
      recordConfession(s, [{ kind: 'trust', who: ids[0] }, { kind: 'wary', who: ids[1] }]);
      recordCam(s, { kind: 'caught', a: 'hero', b: ids[2], cam: '03' });
      s.facts.push({ t: 0, day: 2, phase: 'main', type: 'betrayal', actors: [ids[3], ids[4]], text: '' });
      startDating(s, ids[5], ids[6]);
      s.day = 3;
      const hls = highlightsFor(s);
      expect(npcClips(s).map((h) => [h.a, h.b])).toEqual(clips.map((c) => [c.by, c.who]));
      const at = hls.map((h, i) => (isConfClip(h) ? i : -1)).filter((i) => i >= 0);
      expect(at[at.length - 1] - at[0]).toBe(at.length - 1);
    }
  });
  it('夜のうちに撮れていなくても（早く寝た・場面が続いた）、翌朝の番組には出る。脱落した人の分は流さない', () => {
    const s = day2(4);
    s.day = 3;
    expect(tvOf(s).confNpc[2]).toBeUndefined();
    const c = npcClips(s);
    expect(c.length).toBeGreaterThanOrEqual(1);
    s.actors[c[0].a!].alive = false;
    expect(npcClips(s).some((h) => h.a === c[0].a)).toBe(false);
  });
  it('まだ呼ばれていない人から順に回る。奈落棟の人は同じ棟の人だけを挙げる', () => {
    const s = day2(6);
    const ids = aliveIds(s).filter((x) => x !== 'hero') as NpcId[];
    for (const id of ids.slice(0, 4)) s.actors[id].house = 'prison';
    const by: NpcId[] = [];
    for (let d = 2; d <= 6; d++) for (const c of npcConfessions(s, d)) {
      by.push(c.by);
      if (c.wing === 'prison') expect(s.actors[c.who].house).toBe('prison');
    }
    expect(new Set(by).size).toBe(by.length);
  });
  it('気になる人は、色恋のある未婚どうしの異性だけ', () => {
    let n = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = day2(seed);
      for (const a of aliveIds(s)) for (const b of aliveIds(s)) if (a !== b && a !== 'hero') rel(s, a, b).like = 80;
      for (let d = 2; d <= 5; d++) for (const c of npcConfessions(s, d)) {
        if (c.kind !== 'love') continue;
        n++;
        const g = (x: CharId) => (x === 'hero' ? s.hero.gender : NPC_BY_ID[x as NpcId].gender);
        expect(g(c.by)).not.toBe(g(c.who));
        for (const x of [c.by, c.who]) expect(['npc_07_tachibana', 'npc_20_marlene', 'npc_02_kanzaki', 'npc_09_asahina', 'npc_15_helena']).not.toContain(x);
      }
    }
    expect(n).toBeGreaterThan(20);
  });
  it('本人の言葉が、抽選に入る全員にある（気になる人は、色恋のある未婚の人だけ）', () => {
    for (const id of Object.keys(NPC_BY_ID) as NpcId[]) {
      if ((RETIRED_IDS as readonly string[]).includes(id)) continue;
      const p = CONFESS.people[id];
      expect(p?.trust, id).toContain('{b}');
      expect(p?.wary, id).toContain('{b}');
      expect(!!p?.love, id).toBe(romanceOf(id) > 0 && !MARRIED.has(id));
    }
    const s = day2(1);
    const [l] = npcConfessLines(s, { kind: 'npcConfWary', a: 'npc_18_lance', b: 'npc_03_kurose' });
    expect(l.t).toContain('{short:npc_03_kurose}ちゃん');
  });
  it('断った夜は「来なかった」と流れる（断る時の説明どおり）', () => {
    const s = day2(3);
    tvOf(s).confSkipped.push(2);
    s.day = 3;
    expect(highlightsFor(s).some((h) => h.kind === 'confSkip')).toBe(true);
  });
});
