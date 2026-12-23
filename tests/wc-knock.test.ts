import { describe, expect, it } from 'vitest';
import { newGame } from '../src/core/state';
import { POOL_IDS } from '../src/data/characters';
import { addFriend, friendOf } from '../src/core/friendship';
import { KNOCK, doorDue, knockLines, knockUi, knockable, resolveDoor, resolveKnock, resolveToilet, secretTarget, toiletLines } from '../src/core/wcKnock';
import { ROMANCE } from '../src/core/washEvents';

const game = () => { const s = newGame({ gender: 'm', name: '試験', seed: 4, cast: POOL_IDS.slice(0, 11) }); s.day = 2; return s; };
const ORE = new Set(['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian']);

describe('異性の前室の続き：扉ごしの声とノック（2026-12-05 本人）', () => {
  it('全員分の台詞がそろっていて、一人称が合っている', () => {
    for (const id of POOL_IDS) {
      const P = KNOCK.people[id];
      expect(P, id).toBeTruthy();
      const all = [P.door_t, P.door_s, ...Object.values(P.re), ...Object.values(P.knock1), ...Object.values(P.knock2)];
      for (const x of all) expect(x, id).toBeTruthy();
      if (ORE.has(id)) for (const x of all) expect(x, `${id} ${x}`).not.toMatch(/私(?!物)/);
      else for (const x of all) expect(x, `${id} ${x}`).not.toMatch(/俺/);
    }
  });
  it('男性の色恋の度合い：リチャードが一番、次がダニー、レオンとアルバートはなし（12-05 本人）', () => {
    expect(ROMANCE.npc_04_mido).toBe(3);
    expect(ROMANCE.npc_07_tachibana).toBe(2);
    expect(ROMANCE.npc_06_kiryu).toBe(2); // 12-16 本人：マイクをもっと女性に行かせる
    for (const id of ['npc_10_kujo', 'npc_08_dojima']) expect(ROMANCE[id]).toBe(1);
    expect(ROMANCE.npc_02_kanzaki).toBe(0);
    expect(ROMANCE.npc_12_kuze).toBe(0);
  });
  it('扉ごしの声の後にだけノックでき、同じ日・同じ部屋・同じ人で 1 回。台詞は距離感の段（他人・顔見知り・打ち解けた）で変わる', () => {
    const s = game();
    const n = 'npc_03_kurose';
    expect(doorDue(s, 'toilet_female', n)).toBe(true);
    expect(knockable(s, 'toilet_female', n)).toBe(false);
    resolveDoor(s, 'toilet_female', n, 'sorry');
    expect(doorDue(s, 'toilet_female', n)).toBe(false);
    expect(knockable(s, 'toilet_female', n)).toBe(true);
    // 友好度 0（他人）は knock0、20 から knock1、50 から knock2（2026-12-06。前は「初めてか 2 回目か」）
    expect(knockLines(s, n)).toBe(KNOCK.people[n].knock0);
    resolveKnock(s, 'toilet_female', n, 'talk');
    expect(knockable(s, 'toilet_female', n)).toBe(false);
    s.day = 3;
    expect(knockLines(s, n)).toBe(KNOCK.people[n].knock0);
    s.friend[n] = 20;
    expect(knockLines(s, n)).toBe(KNOCK.people[n].knock1);
    s.friend[n] = 50;
    expect(knockLines(s, n)).toBe(KNOCK.people[n].knock2);
  });
  it('他人の段の台詞が全員にあり、なれなれしい言い方をしない', () => {
    for (const id of POOL_IDS) {
      const P = KNOCK.people[id];
      for (const k of ['open', 'open_s', 'sorry', 'talk', 'joke'] as const) expect(P.knock0?.[k], `${id} ${k}`).toBeTruthy();
      for (const k of ['sorry', 'talk', 'joke'] as const) expect(P.shower?.knock0?.[k], `${id} shower ${k}`).toBeTruthy();
      const T = P.toilet!;
      for (const k of T.kind === 'worry' ? ['open', 'ask', 'pretend', 'stay'] : ['open', 'askNo', 'allyNo', 'drop']) expect(T.k0?.[k], `${id} toilet ${k}`).toBeTruthy();
      const all = [...Object.values(P.knock0!), ...Object.values(P.shower!.knock0!), ...Object.values(T.k0!)].join('\n');
      expect(all, id).not.toMatch(/\{you\}|うれしい|嬉しい|待って(る|た)|会いたい|♡|えへへ/);
    }
  });
  it('ヘレナは軽口を嫌う、色恋の強い人は話す（軽口で少し上がる、12-23）', () => {
    const s = newGame({ gender: 'm', name: '試験', seed: 4, cast: POOL_IDS.slice(0, 10).concat('npc_19_celine') });
    s.day = 2;
    const h = 'npc_15_helena';
    addFriend(s, 'hero', h, 30);
    const b = friendOf(s, h);
    resolveKnock(s, 'toilet_female', h, 'joke');
    expect(friendOf(s, h)).toBeLessThan(b);
    const r = 'npc_11_kisaragi';
    const b2 = friendOf(s, r);
    resolveKnock(s, 'toilet_female', r, 'joke');
    expect(friendOf(s, r)).toBeGreaterThan(b2);
    expect(friendOf(s, r)).toBeLessThanOrEqual(b2 + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
  });
});

describe('シャワーのノック（2026-12-05 本人「シャワーは少し艶っぽく」）', () => {
  it('シャワー用の返事が全員にあり、ロザリーの軽口は「開けてみなさい」で主人公が自動で出ていく', async () => {
    const { dareOut } = await import('../src/core/wcKnock');
    const s = game();
    for (const id of POOL_IDS) {
      const P = KNOCK.people[id];
      for (const k of ['knock1', 'knock2'] as const) for (const p of ['sorry', 'talk', 'joke'] as const) expect(P.shower?.[k][p], `${id} ${k} ${p}`).toBeTruthy();
    }
    // 他人の段では「開けてみなさい」は言わない（2026-12-06）。顔見知りから
    expect(knockLines(s, 'npc_11_kisaragi', true).joke).not.toMatch(/開けてみなさい/);
    expect(dareOut(s, 'npc_11_kisaragi', true, 'joke')).toBe(false);
    s.friend.npc_11_kisaragi = 20;
    const L = knockLines(s, 'npc_11_kisaragi', true);
    expect(L.joke).toMatch(/開けてみなさい/);
    expect(dareOut(s, 'npc_11_kisaragi', true, 'joke')).toBe(true);
    expect(dareOut(s, 'npc_11_kisaragi', false, 'joke')).toBe(false);
    // トイレの返事はシャワーと別
    expect(knockLines(s, 'npc_11_kisaragi', false).joke).not.toBe(L.joke);
  });
});

describe('トイレのノック：人によって分ける（2026-12-05 本人）', () => {
  const WORRY = ['npc_03_kurose', 'npc_09_asahina', 'npc_02_kanzaki', 'npc_07_tachibana', 'npc_06_kiryu', 'npc_12_kuze', 'npc_17_allen', 'npc_20_marlene', 'npc_24_watt', 'npc_26_monica', 'npc_22_niveal']; // 2 周目はニヴェールだけ心配（一人が苦手）。 ワット（12-17）・モニカ（12-17）は心配、レックスは内密。追加 5 人は 12-09 の案：アレン・マレーネが心配、ユリア・ランス・セリーヌが内密
  it('全員に台詞があり、繊細な人は心配の場面、芯の強い人は内密の話', () => {
    for (const id of POOL_IDS) {
      const T = KNOCK.people[id].toilet!;
      expect(T, id).toBeTruthy();
      expect(T.kind).toBe(WORRY.includes(id) ? 'worry' : 'secret');
      const keys = T.kind === 'worry' ? ['hear', 'open', 'ask', 'pretend', 'stay'] : ['hear', 'open', 'ask', 'askNo', 'ally', 'allyNo', 'drop'];
      for (const k of [T.k1, T.k2]) for (const key of keys) {
        const x = k[key];
        expect(x, `${id} ${key}`).toBeTruthy();
        if (ORE.has(id)) expect(x, `${id} ${x}`).not.toMatch(/私(?!物)/);
        else expect(x, `${id} ${x}`).not.toMatch(/俺/);
      }
      if (T.kind === 'secret') { expect(T.k1.ask).toContain('{t}'); expect(T.k2.ask).toContain('{t}'); }
    }
  });
  it('内密の話：仲が浅いと教えない、仲が深いと警戒している相手を教えて手帳に残る', () => {
    const s = game();
    const n = 'npc_04_mido';
    s.friend = { ...(s.friend ?? {}), [n]: 0 } as typeof s.friend;
    expect(resolveToilet(s, 'toilet_male', n, 'ask').key).toBe('askNo');
    const s2 = game();
    s2.friend = { ...(s2.friend ?? {}), [n]: 30 } as typeof s2.friend;
    const before = Object.keys(s2.infos).length;
    const r = resolveToilet(s2, 'toilet_male', n, 'ask');
    expect(r.key).toBe('ask');
    expect(r.t).toBe(secretTarget(s2, n, false));
    expect(r.t).not.toBe(n);
    const after = Object.keys(s2.infos).length;
    expect(after).toBeGreaterThan(before);
    // 打ち解けた段（50）からは信用している相手。他人の段は k0
    s2.friend[n] = 50;
    expect(toiletLines(s2, n)).toEqual(KNOCK.people[n].toilet!.k2);
    s2.friend[n] = 5;
    expect(toiletLines(s2, n)?.open).toBe(KNOCK.people[n].toilet!.k0!.open);
    expect(resolveToilet(s2, 'toilet_male', n, 'ally').key).toBe('allyNo');
  });
  it('心配の場面：声をかけると少し仲が深まる（12-23）', () => {
    const s = game();
    const n = 'npc_09_asahina';
    const b = friendOf(s, n);
    const r = resolveToilet(s, 'toilet_female', n, 'ask');
    expect(r.key).toBe('ask');
    expect(friendOf(s, n)).toBeGreaterThan(b);
    expect(friendOf(s, n)).toBeLessThanOrEqual(b + 4); // 2026-12-23 本人：出来事でも 1〜2 ずつ動く（1 日 4 まで）
  });

  it('前に何も無いままノックした時（扉の前の行動ボタンから）は「さっき」に触れない（2026-12-06）', () => {
    const s = game();
    for (const id of POOL_IDS) {
      const n = id as Parameters<typeof knockLines>[1];
      for (const sh of [false, true]) for (const x of Object.values(knockLines(s, n, sh, false))) expect(x, `${id} ${x}`).not.toMatch(/さっき/);
      const T = toiletLines(s, n, false);
      if (T) for (const x of Object.values(T)) expect(x, `${id} ${x}`).not.toMatch(/さっき/);
      for (const f of [0, 25, 60]) {
        s.friend[n] = f;
        const T2 = toiletLines(s, n, false);
        if (T2) for (const x of Object.values(T2)) expect(x, `${id} ${f} ${x}`).not.toMatch(/さっき/);
        for (const x of Object.values(knockLines(s, n, false, false))) expect(x, `${id} ${f} ${x}`).not.toMatch(/さっき/);
      }
    }
    for (const k of ['sorry', 'sorryLine', 'w_knock']) expect(knockUi(false)[k]).not.toMatch(/さっき/);
    // 鉢合わせの後（prior）は今まで通り
    expect(knockUi(true).sorry).toBe(KNOCK.ui.sorry);
  });
});
