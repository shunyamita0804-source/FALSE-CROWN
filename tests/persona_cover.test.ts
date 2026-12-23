/**
 * 人ごとの台詞の抜けを止める（2026-12-18 本人「口調の型ではなく人それぞれに」「これから足すキャラも同じ」）。
 * 参加者の一覧（POOL_IDS。2周目のキャラも characters.ts に足せばここに入る）の全員について、
 * 口調の型しか無い台詞が残っていないかを数える。落ちたら `python3 scripts/persona/sheet.py <id>` で抜けた行だけ書き出し、
 * 書いて `--merge` で src/data/persona/<id>.json に足す（すでにある行は出ないので二度書かない）。
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { POOL_IDS } from '../src/data/characters';
import { PERSONA } from '../src/npc/persona';
import { PERSONA_POOLS } from '../src/npc/lineCtx';
import lifeAfter from '../src/data/life_after.json';
import talkEvents from '../src/data/talk_events.json';
import jobReact from '../src/data/job_reactions.json';
import opening from '../src/data/opening.json';
import lifeScenes from '../src/data/life_scenes.json';

// 恋人になれない人（色恋 0・既婚）。三角関係の会話イベントは起きないので書かない（scripts/persona/sheet.py の NO_DATE と同じ）
const NO_DATE = new Set(['npc_02_kanzaki', 'npc_09_asahina', 'npc_15_helena', 'npc_20_marlene', 'npc_07_tachibana', 'npc_02_julius', 'npc_21_noir', 'npc_22_niveal', 'npc_23_sebastian']);

type Ev = { tone?: Record<string, unknown>; lines?: Record<string, Record<string, unknown>> };
const has = (npc: string, ns: 'after' | 'talk' | 'job' | 'trouble', key: string) => PERSONA[npc]?.[ns]?.[key] !== undefined;

function missing(npc: string): string[] {
  const out: string[] = [];
  for (const k of Object.keys((lifeAfter as { lines: Record<string, unknown> }).lines)) if (!has(npc, 'after', k)) out.push(`after:${k}`);
  const te = talkEvents as unknown as { events: Record<string, Ev>; errand: Record<string, unknown> };
  for (const [id, ev] of Object.entries(te.events)) {
    if (id.startsWith('spec_clash') && NO_DATE.has(npc)) continue;
    for (const k of Object.keys(ev.tone ?? {})) if (ev.lines?.[npc]?.[k] === undefined && !has(npc, 'talk', `${id}.${k}`)) out.push(`talk:${id}.${k}`);
  }
  for (const [k, v] of Object.entries(te.errand)) if (Array.isArray(v) && !has(npc, 'talk', `errand.${k}`)) out.push(`talk:errand.${k}`);
  const jr = jobReact as unknown as { first: Record<string, unknown>; firstOwn: Record<string, { by: string; g?: string }[]>; visit: Record<string, unknown>; visitOwn: Record<string, Record<string, string>> };
  const jobs = (opening as unknown as { hero: { jobs: { id: string; hidden?: boolean }[] } }).hero.jobs;
  const live = (j: string) => jobs.some((x) => x.id === j && !x.hidden);
  for (const j of Object.keys(jr.first)) {
    if (!live(j) || (jr.firstOwn[j] ?? []).some((o) => o.by === npc && !o.g)) continue;
    if (!has(npc, 'job', `first.${j}`)) out.push(`job:first.${j}`);
  }
  if (!has(npc, 'job', 'firstShort')) out.push('job:firstShort');
  for (const j of Object.keys(jr.visit)) if (live(j) && !jr.visitOwn?.[j]?.[npc] && !has(npc, 'job', `visit.${j}`)) out.push(`job:visit.${j}`);
  for (const owner of Object.keys((lifeScenes as unknown as { troubles: Record<string, unknown> }).troubles)) {
    if (owner !== npc && (POOL_IDS as readonly string[]).includes(owner) && !has(npc, 'trouble', owner)) out.push(`trouble:${owner}`);
  }
  return out;
}

// 口調の型（`鍵@型`）の文言の族。族＝鍵の末尾の .数字 を外した物（lineCtx.ts familyOf と同じ）
// 族 → その族の鍵（番号に意味がある族は、族.0 族.1 … の束が全部あればよい）
const STYLE_FAMILIES: Map<string, Set<string>> = (() => {
  const dir = join(__dirname, '../src/locales/ja');
  const fams = new Map<string, Set<string>>();
  for (const f of readdirSync(dir)) {
    if (!f.endsWith('.json') || f.endsWith('_lines.json')) continue;
    const d = JSON.parse(readFileSync(join(dir, f), 'utf8')) as Record<string, unknown>;
    for (const k of Object.keys(d)) {
      if (!k.includes('@')) continue;
      const key = k.split('@')[0];
      const fam = key.replace(/\.\d+$/, '');
      if (!fams.has(fam)) fams.set(fam, new Set());
      fams.get(fam)!.add(key);
    }
  }
  return fams;
})();
const covered = (npc: string, fam: string) => {
  const p = PERSONA_POOLS[npc];
  return !!p && (!!p[fam] || [...STYLE_FAMILIES.get(fam)!].every((k) => !!p[k]));
};
// 今は遊べない競技（heist は lineup.json で休止中。scripts/persona/sheet.py の DEAD と同じ）
// インサイトの個別チャット（端末）まわりも、2026-12-16 本人の決定で切っている間は書かない（data/cin.json options.privateChat=false）
const DEAD = ['heist.', 'cin.pm.', 'cin.who.'];
// 決まった人しか言わない族（core/cin_debate.ts のエミリー、core/cin_pm.ts PROUD の受付まで来させる誘い）
const PROUD = ['npc_10_kujo', 'npc_11_kisaragi', 'npc_19_celine'];
const ONLY: [string, string[]][] = [['cin.deb.end.sillyEmily', ['npc_09_asahina']], ['cin.pm.n.prove', PROUD], ['cin.pm.face.prove', PROUD]];
// これから人ごとに書く族（書き終えたら消す。2026-12-18 の順番：インサイト → ラスト・サバイバル → フォールス・ハンド）
const PENDING: string[] = [];

describe('人ごとの台詞の抜け', () => {
  for (const npc of POOL_IDS) {
    it(npc, () => {
      const m = missing(npc);
      expect(m, `抜け ${m.length} 行（scripts/persona/sheet.py ${npc}）: ${m.slice(0, 8).join(', ')}`).toEqual([]);
    });
  }
  it('口調の型しか無い文言の族が残っていない（書きかけの競技を除く）', () => {
    const skip = (f: string, npc: string) =>
      DEAD.some((p) => f.startsWith(p)) || PENDING.some((p) => f.startsWith(p)) || ONLY.some(([p, who]) => f.startsWith(p) && !who.includes(npc));
    const out: string[] = [];
    for (const npc of POOL_IDS) {
      const m = [...STYLE_FAMILIES.keys()].filter((f) => !skip(f, npc) && !covered(npc, f));
      if (m.length) out.push(`${npc} ${m.length}（python3 scripts/persona/sheet.py --lines ${npc}）: ${m.slice(0, 5).join(', ')}`);
    }
    expect(out).toEqual([]);
  });
  it('ファイルの人は全員、参加者の一覧にいる（名前の打ち間違い）', () => {
    for (const npc of Object.keys(PERSONA)) expect(POOL_IDS as readonly string[]).toContain(npc);
  });
  it('一人称と呼び方の取り違えがない', () => {
    const wrongI: Record<string, RegExp> = { npc_19_celine: /あたし/, npc_24_watt: /俺|(?<!わ)私(?!た)/, npc_25_rex: /僕|(?<!わ)私(?!た)/ };
    for (const [npc, re] of Object.entries(wrongI)) {
      for (const sec of Object.values(PERSONA[npc] ?? {})) for (const [k, v] of Object.entries(sec ?? {})) {
        for (const t of Array.isArray(v) ? v : [v]) expect(re.test(t), `${npc} ${k}: ${t}`).toBe(false);
      }
    }
  });
});
