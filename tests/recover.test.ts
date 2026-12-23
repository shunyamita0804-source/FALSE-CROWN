import { beforeEach, describe, expect, it } from 'vitest';
import { autoAdvance, PHASE_ORDER } from '../src/core/autoplay';
import { useNewDay1 } from '../src/core/day1proto';
import { waitPlacement } from '../src/core/hallwait';
import { newGather } from '../src/core/gather';
import { bothSecrets, recordEnding, recordSecret, winsOn } from '../src/core/records';
import { repairState } from '../src/core/recover';
import { aliveIds, newGame } from '../src/core/state';
import { gatherAt } from '../src/core/tournament';
import type { GameState } from '../src/core/types';
import { homeOf } from '../src/world/rooms';
import { placeIn } from '../src/world/sim';
import { checkpoints, CP_SLOTS, deleteSave, dropCheckpointsAfter, loadCheckpoint, loadGame, loadMeta, saveCheckpoint, saveGame, saveMeta, setStorage, wipeAllData } from '../src/save/save';
import { freshState } from './helpers';

/** 端末の保存場所の代わり。cap で空き不足を作る */
const mem = new Map<string, string>();
let cap = Infinity;
const size = () => [...mem].reduce((n, [k, v]) => n + k.length + v.length, 0);
setStorage({
  getItem: (k) => mem.get(k) ?? null,
  setItem: (k, v) => { if (size() - (mem.get(k)?.length ?? 0) + v.length > cap) throw new Error('QuotaExceededError'); mem.set(k, v); },
  removeItem: (k) => void mem.delete(k),
});
beforeEach(() => { mem.clear(); cap = Infinity; });

const reload = (s: GameState): GameState => { expect(saveGame(s)).toBe(true); return loadGame()!.state; };

describe('読み込みの点検（core/recover.ts）', () => {
  it('ふつうに進んだ大会の状態には、どの場面でも手を加えない', async () => {
    for (const seed of [11, 12]) {
      const s = useNewDay1(newGame({ gender: seed % 2 ? 'f' : 'm', name: '試験', seed, castMode: 'random' }));
      expect(repairState(s)).toEqual([]);
      for (let i = 0; i < 40 && s.actors.hero.alive; i++) {
        const at = PHASE_ORDER.indexOf(s.phase);
        if (!(await autoAdvance(s, s.phase === 'curfew' ? s.day + 1 : s.day, PHASE_ORDER[(at + 1) % PHASE_ORDER.length]))) break;
        if (s.phase === 'rules' || s.phase === 'main') gatherAt(s, 'main_arena');
        if (s.phase === 'prison' && s.actors.hero.house === 'prison') gatherAt(s, 'prison_arena', aliveIds(s).filter((id) => s.actors[id].house === 'prison'));
        const before = JSON.stringify(s);
        expect(repairState(s), `${s.day} ${s.phase}`).toEqual([]);
        expect(JSON.stringify(s)).toBe(before);
      }
    }
  });

  it('DAY1 の待機の途中で閉じても、全員ゲームホールのまま続く（個室へ飛ばされて出られなくなっていた）', () => {
    const s = freshState(5);
    s.phase = 'morning';
    s.flags.hallWait = s.day;
    s.flags.hallWaitPlaced = true;
    for (const p of waitPlacement(s)) placeIn(s, p.id, 'main_arena', p);
    const back = reload(s);
    for (const id of aliveIds(back)) expect(back.actors[id].pos.room, id).toBe('main_arena');
  });

  it('競技・奈落マッチ・集合で、会場の外にいる主人公を戻す', () => {
    for (const phase of ['rules', 'strategy', 'main'] as const) {
      const s = freshState(6);
      s.phase = phase;
      gatherAt(s, 'main_arena');
      placeIn(s, 'hero', homeOf(s, 'hero'));
      expect(reload(s).actors.hero.pos.room, phase).toBe('main_arena');
    }
    const p = freshState(6);
    p.phase = 'prison';
    const four = ['hero', ...aliveIds(p).filter((id) => id !== 'hero').slice(0, 3)] as const;
    for (const id of four) { p.actors[id].house = 'prison'; placeIn(p, id, 'prison_arena'); }
    placeIn(p, 'hero', 'dining');
    expect(reload(p).actors.hero.pos.room).toBe('prison_arena');
    const g = freshState(6);
    g.phase = 'gather';
    g.gather = newGather(g, 'main', 'main_arena', aliveIds(g));
    placeIn(g, 'hero', 'esc_under');
    const at = reload(g).actors.hero.pos.room;
    expect(at).not.toBe('esc_under');
  });

  it('壊れた数・場面・結果の無い発表を、先へ進める形に直す', () => {
    const s = freshState(7);
    s.phaseLeft = NaN;
    s.simTime = NaN;
    s.phase = 'reward';
    const a = reload(s);
    expect([a.phaseLeft, a.simTime, a.phase]).toEqual([0, 0, 'rules']);
    const b = freshState(7);
    b.phase = 'elimination';
    expect(reload(b).phase).toBe('prison');
    const c = freshState(7);
    (c as { phase: string }).phase = 'なぞ';
    expect(reload(c).phase).toBe('morning');
    const d = freshState(7);
    d.phase = 'night';
    d.actors.hero.alive = false;
    expect(reload(d).flags.endingChoice).toBe('E_BAD');
  });
});

describe('場面の控え（save/save.ts）', () => {
  it('場面の始めだけを控え、同じ場面で上書きせず、古い物から手放す', () => {
    const s = freshState(8);
    const seq = ['morning', 'gather', 'rules', 'strategy', 'main'] as const;
    for (const phase of seq) { s.phase = phase; s.actors.hero.pieces = 10; expect(saveCheckpoint(s)).toBe(true); s.actors.hero.pieces = 1; saveCheckpoint(s); }
    const list = checkpoints(s);
    expect(list.map((c) => c.phase)).toEqual(seq.slice(-CP_SLOTS));
    for (const c of list) expect(loadCheckpoint(c)!.actors.hero.pieces).toBe(10);
    dropCheckpointsAfter(list[1]);
    expect(checkpoints(s).map((c) => c.phase)).toEqual(['rules', 'gather'].reverse());
  });

  it('別の大会・データの削除・はじめからで、前の控えを残さない', () => {
    const a = freshState(8); a.phase = 'morning'; saveCheckpoint(a);
    const b = freshState(8); b.phase = 'morning'; saveCheckpoint(b);
    expect(checkpoints(a)).toEqual([]);
    expect(checkpoints(b)).toHaveLength(1);
    deleteSave();
    expect(checkpoints(b)).toEqual([]);
  });

  it('端末の空きが足りない時は、控えを手放して主セーブを書く', () => {
    const s = freshState(9);
    for (const phase of ['morning', 'gather', 'rules', 'strategy'] as const) { s.phase = phase; saveCheckpoint(s); }
    cap = size() + 100;
    s.phase = 'main';
    expect(saveGame(s)).toBe(true);
    expect(loadGame()!.state.phase).toBe('main');
    expect(checkpoints(s).length).toBeLessThan(CP_SLOTS);
    cap = 10;
    mem.clear();
    expect(saveGame(s)).toBe(false);
  });

  it('主セーブが書きかけで壊れても、控えから続けられる', () => {
    const s = freshState(9);
    s.phase = 'morning'; saveGame(s);
    s.phase = 'gather'; saveGame(s);
    mem.set('fc.save.main', mem.get('fc.save.main')!.slice(0, 500));
    const l = loadGame()!;
    expect([l.fromBackup, l.state.phase]).toEqual([true, 'morning']);
    // 壊れた主セーブを、控えへ回さない
    saveGame(l.state);
    expect(JSON.parse(mem.get('fc.save.backup')!).app).toBe('false-crown');
  });
});

describe('周回をまたぐ記録（core/records.ts）', () => {
  it('優勝は難易度ごとに 1 大会 1 回だけ数え、脱落と裏ルートは数えない', () => {
    const m = loadMeta();
    const s = freshState(10);
    s.difficulty = 'hard';
    expect(recordEnding(m, s, 'E_WIN')).toBe(true);
    expect(recordEnding(m, JSON.parse(JSON.stringify(s)) as GameState, 'E_WIN')).toBe(false);
    recordEnding(m, freshState(11), 'E_BAD');
    recordEnding(m, freshState(12), 'E_ESCAPE');
    const next = freshState(13);
    next.difficulty = 'easy';
    recordEnding(m, next, 'E_BOND');
    expect([winsOn(m, 'hard'), winsOn(m, 'easy'), winsOn(m, 'normal'), m.clears]).toEqual([1, 1, 0, 2]);
    expect(m.endings).toEqual(['E_WIN', 'E_BAD', 'E_ESCAPE', 'E_BOND']);
  });

  it('謎は 2 つそろって初めて条件を満たし、記録が壊れても控えから戻り、削除で消える', () => {
    const m = loadMeta();
    expect(recordSecret(m, 'living')).toBe(true);
    expect(recordSecret(m, 'living')).toBe(false);
    expect(bothSecrets(m)).toBe(false);
    saveMeta(m);
    recordSecret(m, 'prison');
    saveMeta(m);
    expect(bothSecrets(loadMeta())).toBe(true);
    mem.set('fc.meta', '{壊れた');
    expect(loadMeta().secrets).toEqual(['living']);
    wipeAllData();
    expect(loadMeta().secrets).toBeUndefined();
  });
});
