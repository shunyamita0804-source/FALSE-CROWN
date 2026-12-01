/**
 * セーブの往復点検（夜の監査、2026-12-01）。普段のテストでは動かさない：SAVE_AUDIT=1 を付けて回す。
 * 大会を 1 フェーズずつ進め、そのたびに「保存→読み込み」した写しと元の状態を、次のフェーズまで進めて比べる。
 * 食い違えば、保存で落ちる値（Map・undefined・NaN など）か、読み込み時の手当て（migrate）が進行を変えている。
 */
import { describe, expect, it } from 'vitest';
import { autoAdvance, PHASE_ORDER } from '../src/core/autoplay';
import { useNewDay1 } from '../src/core/day1proto';
import { newGame } from '../src/core/state';
import type { GameState } from '../src/core/types';
import { loadGame, saveGame, setStorage } from '../src/save/save';
import { engineOf, newSlot, stepNpcs } from '../src/core/runner';
import { Rng } from '../src/core/rng';
import { ALL_IDS, type CharId } from '../src/data/characters';
import { MATCHES } from '../src/matches/registry';
const MATCH_IDS = Object.keys(MATCHES);

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });

const diff = (a: unknown, b: unknown, path = '', out: string[] = []): string[] => {
  if (out.length > 12) return out;
  if (a === b) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') { out.push(`${path}: ${JSON.stringify(a)?.slice(0, 60)} ≠ ${JSON.stringify(b)?.slice(0, 60)}`); return out; }
  const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
  for (const k of keys) if (!(path === '' && (k === 'backGames' || k === 'rooms'))) diff((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], `${path}.${k}`, out);
  return out;
};

describe.runIf(process.env.SAVE_AUDIT === '1')('セーブの往復', () => {
  it('どのフェーズで保存して読み込んでも、その後の進行が変わらない', async () => {
    const N = Number(process.env.SAVE_N ?? 12);
    const bad: string[] = []; let checks = 0; let lost = 0;
    for (let i = 0; i < N; i++) {
      const s = useNewDay1(newGame({ gender: i % 2 ? 'f' : 'm', name: '試験 太郎', seed: 91000 + i, castMode: 'random' }));
      s.phase = 'morning';
      for (let step = 0; step < 20; step++) {
        if (!s.actors.hero.alive || s.day > 2) break;
        // 保存で消える値（JSON にできない値）
        const json = JSON.stringify(s);
        const back = JSON.parse(json) as GameState;
        const d0 = diff(JSON.parse(JSON.stringify(s, (_k, v) => (v === undefined ? '__undef__' : typeof v === 'number' && !Number.isFinite(v) ? `__num_${v}__` : v))), back);
        if (d0.some((x) => !x.includes('__undef__'))) { lost++; bad.push(`seed ${i} day${s.day} ${s.phase} 保存で落ちる値: ${d0.slice(0, 4).join(' | ')}`); }
        expect(saveGame(s)).toBe(true);
        const loaded = loadGame();
        expect(loaded && !loaded.fromBackup).toBeTruthy();
        const copy = loaded!.state;
        const at = `seed ${i} day${s.day} ${s.phase}`;
        // 読み込んだ直後の食い違い（migrate が変えた所）
        const d1 = diff(JSON.parse(json), JSON.parse(JSON.stringify(copy)));
        if (d1.length) bad.push(`${at} 読み込みで変わる: ${d1.slice(0, 4).join(' | ')}`);
        // 次のフェーズまで両方を進める
        const idx = PHASE_ORDER.indexOf(s.phase);
        const next = PHASE_ORDER[(idx + 1) % PHASE_ORDER.length];
        const nextDay = s.phase === 'curfew' ? s.day + 1 : s.day;
        await autoAdvance(s, nextDay, next, { free: true });
        await autoAdvance(copy, nextDay, next, { free: true });
        checks++;
        const d2 = diff(JSON.parse(JSON.stringify(s)), JSON.parse(JSON.stringify(copy)));
        if (d2.length) bad.push(`${at} → ${next} 進行が食い違う: ${d2.slice(0, 5).join(' | ')}`);
      }
    }
    console.log(`セーブ往復：${checks} 回、食い違い ${bad.length} 件（保存で落ちる値 ${lost}）`);
    const kinds: Record<string, number> = {};
    for (const b of bad) for (const part of b.replace(/^seed \d+ day\d+ /, '').split(' | ')) { const k = part.replace(/npc_\d+_\w+|hero/g, '*').replace(/: .*/, '').replace(/\.\d+(\.|$)/g, '.#$1'); kinds[k] = (kinds[k] ?? 0) + 1; }
    for (const [k, n] of Object.entries(kinds).sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`  ${n}  ${k}`);
    for (const b of bad.filter((x) => !/hallGate/.test(x)).slice(0, 12)) console.log('  ' + b);
  }, 600_000);

  it('競技の途中で保存して読み込んでも、結果が変わらない', () => {
    const ids = (process.env.SAVE_MATCHES?.split(',') ?? MATCH_IDS) as string[];
    const rows: string[] = [];
    for (const id of ids) {
      let checks = 0, bad = 0, fail = 0; let first = '';
      for (let i = 0; i < 6; i++) {
        const state = newGame({ gender: 'm', name: '試験 太郎', seed: 4000 + i, castMode: 'random' });
        const players = Rng.derive(state.seed, 'audit').shuffle([...ALL_IDS]).slice(0, id.startsWith('p') || id.startsWith('q') ? 4 : 12) as CharId[];
        let slot; try { slot = newSlot(state, id, players, 'free'); } catch (e) { fail++; first ||= String(e).slice(0, 80); continue; }
        try {
        state.match = slot;
        const engine = engineOf(id);
        // 全体の手数を数える
        const probe = JSON.parse(JSON.stringify(state)) as GameState;
        let total = 0; while (!engine.done(probe.match!.state) && total < 100000 && stepNpcs(probe, probe.match!, { includeHero: true })) total++;
        const final = JSON.stringify([engine.ranking(probe.match!.state), engine.scores(probe.match!.state)]);
        for (const frac of [0.1, 0.35, 0.6, 0.85]) {
          const a = JSON.parse(JSON.stringify(state)) as GameState;
          const cut = Math.floor(total * frac);
          for (let k = 0; k < cut; k++) stepNpcs(a, a.match!, { includeHero: true });
          saveGame(a);
          const b = loadGame()!.state;
          let g = 0; while (!engine.done(b.match!.state) && g++ < 100000 && stepNpcs(b, b.match!, { includeHero: true }));
          checks++;
          const got = engine.done(b.match!.state) ? JSON.stringify([engine.ranking(b.match!.state), engine.scores(b.match!.state)]) : '終わらない';
          if (got !== final) { bad++; first ||= `seed ${i} ${Math.round(frac * 100)}%: ${got.slice(0, 70)} ≠ ${final.slice(0, 70)}`; }
        }
        } catch (e) { bad++; first ||= `seed ${i} 読み込み後に落ちる: ${String(e).slice(0, 90)}`; }
      }
      rows.push(`${id.padEnd(6)} 往復 ${checks} 食い違い ${bad}${fail ? ` 開始できず ${fail}` : ''}${first ? `  例 ${first}` : ''}`);
    }
    console.log('競技の途中保存：\n  ' + rows.join('\n  '));
  }, 600_000);
});
