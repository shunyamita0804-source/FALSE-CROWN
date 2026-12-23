import { afterEach, describe, expect, it } from 'vitest';
import jaTb from '../src/locales/ja/tb.json';
import ja from '../src/locales/ja/ui.json';
import jaChat from '../src/locales/ja/chat.json';
import jaCheer from '../src/locales/ja/cheer.json';
import jaLs from '../src/locales/ja/ls.json';
import jaFh from '../src/locales/ja/fh.json';
import jaCinCall from '../src/locales/ja/cin_call.json';
import jaFin from '../src/locales/ja/fin.json';
import jaArkc from '../src/locales/ja/arkc.json';
import jaWp from '../src/locales/ja/wp.json';
import jaPair from '../src/locales/ja/pair.json';
import jaLies from '../src/locales/ja/lies.json';
import jaPark from '../src/locales/ja/park.json';
import { PERSONA_POOLS, familyOf, personaLine, setLineCtx } from '../src/npc/lineCtx';
import { tn } from '../src/npc/speech';
import { POOL_IDS } from '../src/data/characters';

// インサイトの呼び出し（2026-12-19）の元は cin_call.json。個別チャットの台詞（pm_lines.json）の元は chat.json、速報の応援（cheer_lines.json）の元は cheer.json、ラスト・サバイバル（ls_lines.json）の元は ls.json、フォールス・ハンドの元は fh.json
const dict = { ...jaTb, ...(jaPark as Record<string, string>), ...(ja as Record<string, string>), ...(jaChat as Record<string, string>), ...(jaCheer as Record<string, string>), ...(jaLs as Record<string, string>), ...(jaFh as Record<string, string>), ...(jaCinCall as Record<string, string>), ...(jaWp as Record<string, string>), ...(jaArkc as Record<string, string>), ...(jaLies as Record<string, string>), ...(jaPair as Record<string, string>), ...(jaFin as Record<string, string>) };
const varsOf = (s: string) => new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]));
const isWrapped = (s: string) => s.startsWith('「') && s.endsWith('」');
/** ui.json にまだ無い族（仕組み側で足す物）の差し込める値 */
const PENDING: [string, string[]][] = [
  ['cin.knock.seen', ['name', 'team']], ['cin.recap.next', ['n']],
  ['cin.recap.good', ['name']], ['cin.recap.fast', ['name']], ['cin.recap.blame', ['name']], ['cin.recap.sus', ['name']],
  ['cin.where.ask', []], ['cin.where.re', []], ['cin.knock', []], ['cin.recap', []], ['cin.pitch', []],
];
// 族 → 元のキー（族そのもの・族.番号）。人ごとの行が数千あるので先に引けるようにしておく
const BASE = new Map<string, string[]>();
for (const k of Object.keys(dict)) {
  if (k.includes('@')) continue;
  for (const f of new Set([k, k.replace(/\.\d+$/, '')])) { const a = BASE.get(f); if (a) a.push(k); else BASE.set(f, [k]); }
}
const baseKeys = (fam: string) => BASE.get(fam) ?? [];

afterEach(() => setLineCtx(null));

describe('人ごとの台詞（npc_lines.json）', () => {
  const npcs = Object.keys(PERSONA_POOLS).filter((k) => !k.startsWith('_'));
  it('候補の全員ぶんある', () => {
    for (const id of POOL_IDS) expect(npcs, id).toContain(id);
  });
  it('差し込む値は元の台詞にある物だけ。「」の有無も元に合わせる', () => {
    for (const id of npcs) for (const [k, lines] of Object.entries(PERSONA_POOLS[id])) {
      const fam = k.split('#')[0];
      const ks = baseKeys(fam);
      let allowed: Set<string>;
      let quoted = false;
      if (ks.length) { allowed = new Set(ks.flatMap((x) => [...varsOf(dict[x])])); quoted = isWrapped(dict[ks[0]]); }
      else {
        const hit = PENDING.filter(([p]) => fam === p || fam.startsWith(`${p}.`)).sort((a, b) => b[0].length - a[0].length)[0];
        expect(hit, `${id} ${k}`).toBeTruthy();
        allowed = new Set(hit[1]);
      }
      expect(Array.isArray(lines) && lines.length > 0, `${id} ${k}`).toBe(true);
      // {nameS} は {name} から作るので、どちらかが元にあればもう片方も使える（呼び捨ての人は {name}）
      for (const s of lines) {
        for (const v of varsOf(s)) expect(v === 'you' || allowed.has(v) || (v === 'nameS' && allowed.has('name')) || (v === 'name' && allowed.has('nameS')), `${id} ${k}: {${v}} ${s}`).toBe(true);
        expect(isWrapped(s), `${id} ${k}: ${s}`).toBe(quoted);
      }
    }
  });
  it('アルバートは「わし・じゃ・おる・のう」を使わない。一人称は私', () => {
    const all = Object.values(PERSONA_POOLS.npc_12_kuze).flat().join('\n');
    expect(all).not.toMatch(/わし|じゃ。|おる|のう/);
    expect(all).not.toMatch(/俺|僕/);
  });
  it('一人称が人に合っている（俺：マイク・ダニー・ヴィクター・フェリックス・セバスチャン、ワット＝僕、それ以外は俺・僕を使わない）', () => {
    for (const id of npcs) {
      const all = Object.values(PERSONA_POOLS[id]).flat().join('\n');
      if (['npc_06_kiryu', 'npc_07_tachibana', 'npc_08_dojima', 'npc_10_kujo', 'npc_17_allen', 'npc_18_lance', 'npc_25_rex', 'npc_23_sebastian'].includes(id)) expect(all, id).not.toMatch(/僕/);
      else if (id === 'npc_24_watt') expect(all, id).not.toMatch(/俺|私/); // ワット（2026-12-17）は僕
      else expect(all, id).not.toMatch(/俺|僕/);
    }
  });
  it('tn は人ごとの台詞を使い、人によって言い方が違う', () => {
    const a = tn('cin.fl.prop.5', 'npc_04_mido', { text: 'りんご', name: 'ココ', n: 3 });
    const b = tn('cin.fl.prop.5', 'npc_09_asahina', { text: 'りんご', name: 'ココ', n: 3 });
    expect(PERSONA_POOLS.npc_04_mido['cin.fl.prop']).toContain(a.replace('りんご', '{text}').replace('ココ', '{name}').replace('3', '{n}'));
    expect(a).not.toBe(b);
    expect(a).not.toMatch(/\{/);
    // 他チームへの一言が全員同じではない
    const lines = new Set(POOL_IDS.map((id) => tn('cin.talk.otherCold', id)));
    expect(lines.size).toBeGreaterThanOrEqual(POOL_IDS.length - 1);
  });
  it('同じ場面なら同じ台詞、場面の塩が変われば別の台詞も出る', () => {
    const v = { n: 4, hint: '果物' };
    expect(tn('cin.fl.start.1', 'npc_06_kiryu', v)).toBe(tn('cin.fl.start.1', 'npc_06_kiryu', v));
    const seen = new Set<string>();
    for (let q = 0; q < 12; q++) { setLineCtx(() => ({ tags: [], salt: `q${q}` })); seen.add(tn('cin.where.re.look', 'npc_03_kurose')); }
    expect(seen.size).toBeGreaterThan(0);
    const starts = new Set<string>();
    for (let q = 0; q < 12; q++) { setLineCtx(() => ({ tags: [], salt: `q${q}` })); starts.add(tn('cin.fl.start.0', 'npc_06_kiryu', v)); }
    expect(starts.size).toBeGreaterThan(2);
  });
  it('札（場面の状況）の束を優先する', () => {
    setLineCtx(() => ({ tags: ['qLast'] }));
    let hits = 0;
    for (let i = 0; i < 30; i++) {
      const s = personaLine(`cin.fl.start.${i % 6}`, 'npc_02_kanzaki', { n: i, hint: 'x' });
      if (PERSONA_POOLS.npc_02_kanzaki['cin.fl.start#qLast'].some((x) => x.replace('{n}', String(i)).replace('{hint}', 'x') === s)) hits++;
    }
    expect(hits).toBeGreaterThan(12);
  });
  it('{nameS}：相手が主人公（あなた）ならさんを付けない', () => {
    setLineCtx(null);
    const pool = PERSONA_POOLS.npc_03_kurose['cin.fl.rep'];
    const k = pool.findIndex((x) => x.includes('{nameS}'));
    expect(k).toBeGreaterThanOrEqual(0);
    for (let i = 0; i < 40; i++) {
      const s = personaLine('cin.fl.rep.3', 'npc_03_kurose', { text: `t${i}`, name: 'あなた' }, 'あなた') ?? '';
      expect(s).not.toContain('あなたさん');
      const s2 = personaLine('cin.fl.rep.3', 'npc_03_kurose', { text: `t${i}`, name: 'ココ' }, 'あなた') ?? '';
      expect(s2).not.toMatch(/ココ(?!さん)/);
    }
  });
  it('族は末尾の番号を外した物', () => {
    expect(familyOf('cin.fl.prop.5')).toBe('cin.fl.prop');
    expect(familyOf('cin.where.re.look')).toBe('cin.where.re.look');
  });
});
