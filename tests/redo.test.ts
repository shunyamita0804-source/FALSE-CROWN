import { beforeEach, describe, expect, it } from 'vitest';
import { newSlot, runToEnd } from '../src/core/runner';
import { redoCount, redoKey, redoTarget, sameSpan } from '../src/core/redo';
import { aliveIds } from '../src/core/state';
import type { GameState, Phase } from '../src/core/types';
import { checkpoints, loadGame, restoreCheckpoint, saveCheckpoint, saveGame, setStorage } from '../src/save/save';
import enRecover from '../src/locales/en/recover.json';
import jaRecover from '../src/locales/ja/recover.json';
import { freshState } from './helpers';

const mem = new Map<string, string>();
setStorage({ getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) });
beforeEach(() => mem.clear());

/** 場面の始めを控えながら進める */
const walk = (s: GameState, ...phases: Phase[]) => { for (const p of phases) { s.phase = p; saveCheckpoint(s); } };
const target = (s: GameState, trouble = false) => redoTarget(s, checkpoints(s), trouble)?.phase ?? null;

describe('この場面の始めから（core/redo.ts）', () => {
  it('今の場面の始めへ戻り、結果が決まった所より前へは戻れない', () => {
    const s = freshState(3);
    walk(s, 'morning', 'gather', 'rules', 'main');
    // 競技の途中からは、試合を作る前のルール説明へ（同じ問題・同じ役でやり直させない）
    expect(target(s)).toBe('rules');
    s.phase = 'reward';
    expect(target(s)).toBeNull();
    walk(s, 'reward', 'house');
    expect(target(s)).toBe('house');
    s.phase = 'elimination';
    expect(target(s)).toBeNull();
    s.phase = 'ending';
    expect(target(s, true)).toBeNull();
  });

  it('競技の決着がついたら、結果発表の前でも戻れない', () => {
    const s = freshState(3);
    s.phase = 'main';
    s.match = newSlot(s, 'm03', aliveIds(s), 'main');
    saveCheckpoint(s);
    expect(target(s)).toBe('main');
    runToEnd(s, s.match);
    expect(target(s)).toBeNull();
    // 止まったと分かっている時だけは戻れる
    expect(target(s, true)).toBe('main');
  });

  it('1 つの場面で 1 回だけ。止まった時は、直らなければ前の場面へさかのぼる', () => {
    const s = freshState(3);
    s.actors.hero.pieces = 10;
    walk(s, 'reward', 'house');
    s.actors.hero.pieces = 3;
    saveGame(s);
    const c = redoTarget(s, checkpoints(s))!;
    expect(restoreCheckpoint(c, (x) => { x.flags[redoKey(c)] = redoCount(s, c) + 1; })).toBe(true);
    const back = loadGame()!;
    expect([back.fromBackup, back.state.phase, back.state.actors.hero.pieces]).toEqual([false, 'house', 10]);
    expect(back.state.rng).toEqual(s.rng);
    expect(target(back.state)).toBeNull();
    expect(target(back.state, true)).toBe('reward');
  });

  it('結果の出た所をまたぐかどうか（開けていたのに何度も閉じただけの時は、またがせない。app/recover.ts）', () => {
    const s = freshState(3); s.phase = 'house';
    expect(sameSpan(s, { day: s.day, phase: 'reward' })).toBe(true);
    expect(sameSpan(s, { day: s.day, phase: 'rules' })).toBe(false);
    expect(sameSpan(s, { day: s.day - 1, phase: 'house' })).toBe(false);
  });

  it('文は日本語と英語がそろっている', () => expect(Object.keys(enRecover)).toEqual(Object.keys(jaRecover)));
});
