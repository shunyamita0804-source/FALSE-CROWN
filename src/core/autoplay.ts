/**
 * 画面なしで大会を進める（自動対戦テスト、バランス検証、開発者用の「任意の日程から開始」に使う）。
 * プレイヤーも NPC と同じ AI（平均的な能力値）で動かす。勝敗の補正や結果の固定は行わない。
 */
import { draftOpts } from '../matches/pairdraft';
import { HALL_WAIT_MIN, WAIT_ROOM, waitPlacement } from './hallwait';
import { autoRescue } from './rescue';
import { isImplemented } from '../matches/registry';
import { fastForward } from '../npc/brain';
import { settlePlans } from '../npc/negotiation';
import { morningLeft, phaseDuration } from './clock';
import type { CharId } from '../data/characters';
import { engineOf, newSlot, resolveTies, runToEnd } from './runner';
import { aliveIds } from './state';
import { applyMainResult, applyPrisonResult, endDay, gatherAt, isFinalDay, mainMatchId, moveToHouses, prisonMatchId, startMorning } from './tournament';
import type { GameState, Phase } from './types';
import { placeHome, placeIn } from '../world/sim';
import { settleBroadcast } from './broadcast';
import { noteMatchFacts } from './matchFacts';
import { recordMainAftermath, recordPrisonAftermath } from './aftermath';
import { assemblySlot, finishAssembly, isProto, mainOpts, splitByPriority } from './day1proto';

export interface AutoOpts {
  /** 自由時間の NPC 行動を再現する（false なら省略して高速化） */
  free?: boolean;
  /**
   * 開発者メニューの検証専用：主人公が奈落マッチの最下位になったら、1 つ上の人と順位を入れ替えて残す（flags.devSwap を付ける）。
   * 終盤の日は主人公が残る大会がなかなか出ず、入口を押してから長く待つため。本編・自動対戦の測定では使わない
   */
  keepHero?: boolean;
  /** 検証専用：主人公のほかに残す人（恋人のいる終盤と結末を通す用。scripts/play-life.cjs） */
  keep?: CharId[];
}

async function rank(s: GameState, id: string, players: CharId[], kind: 'main' | 'prison'): Promise<{ ranking: CharId[]; scores: Partial<Record<CharId, number>> }> {
  const slot = newSlot(s, id, players, kind, kind === 'main' ? mainOpts(s, id) : draftOpts(s.today.mainRanking, players));
  runToEnd(s, slot);
  const engine = engineOf(id);
  const ranking = await resolveTies(s, splitByPriority(s, id, slot.kind, engine.ranking(slot.state)).groups, async (tb) => runToEnd(s, tb));
  settlePlans(s, id, (plan, actor, obs) => engine.checkPlan?.(slot.state, plan, actor, obs) ?? 'unknown');
  noteMatchFacts(s, slot);
  return { ranking, scores: engine.scores(slot.state) };
}

const ORDER: Phase[] = ['morning', 'rules', 'main', 'reward', 'house', 'prison', 'elimination', 'night', 'curfew'];

/**
 * 現在のフェーズから、指定のフェーズ（の開始時点）まで自動で進める。
 * 戻り値：到達できたか（プレイヤーが脱落した、未実装の競技に達した場合は false）。
 */
export async function autoAdvance(s: GameState, untilDay: number, untilPhase: Phase, opts: AutoOpts = {}): Promise<boolean> {
  const free = (ms: number) => {
    if (opts.free) fastForward(s, ms);
  };
  for (let guard = 0; guard < 400; guard++) {
    if (!s.actors.hero.alive) return false;
    if (s.day === untilDay && s.phase === untilPhase) return true;
    if (s.day > untilDay) return false;
    switch (s.phase) {
      case 'prologue':
        s.phase = 'morning';
        break;
      case 'morning':
        if (!isImplemented(mainMatchId(s, s.day))) return false;
        startMorning(s);
        // DAY1 試作：自己紹介の後のアセンブルパズル（CPU だけで進め、最終順位を同点時の優先順位にする）
        // パズルの後はゲームホールで 30 分待ってクラウン・マッチ（core/hallwait.ts）。旧セーブは朝の自由時間のまま
        if (s.day === 1 && isProto(s) && !s.assembly?.done) {
          runToEnd(s, assemblySlot(s));
          finishAssembly(s);
          s.flags.hallWait = s.day;
          for (const p of waitPlacement(s)) placeIn(s, p.id, WAIT_ROOM, { x: p.x, y: p.y });
          free(HALL_WAIT_MIN * 1000);
          delete s.flags.hallWait;
        }
        else free(morningLeft());
        s.phase = 'rules';
        break;
      case 'rules':
        gatherAt(s, 'main_arena');
        s.phase = 'main';
        break;
      case 'strategy':
        s.phase = 'main';
        break;
      case 'main': {
        const r = await rank(s, mainMatchId(s, s.day), aliveIds(s), 'main');
        applyMainResult(s, r.ranking, r.scores);
        s.phase = 'reward';
        break;
      }
      case 'reward':
        // 決勝の日は順位発表で大会が終わる
        if (isFinalDay(s.day)) return false;
        autoRescue(s);
        moveToHouses(s);
        recordMainAftermath(s);
        s.phase = 'house';
        break;
      case 'house':
        free(phaseDuration('house'));
        s.phase = 'prison';
        break;
      case 'prison': {
        const id = prisonMatchId(s, s.day);
        const prisoners = aliveIds(s).filter((p) => s.actors[p].house === 'prison');
        if (id && prisoners.length >= 2) {
          if (!isImplemented(id)) return false;
          const r = await rank(s, id, prisoners, 'prison');
          const last = r.ranking[r.ranking.length - 1];
          if ((opts.keepHero && last === 'hero') || opts.keep?.includes(last)) {
            // 入れ替える相手は、残す人でない一番下の人。残す人どうしなら、主人公を残す
            const up = [...r.ranking].reverse().find((x) => x !== last && x !== 'hero' && !opts.keep?.includes(x)) ?? (last === 'hero' ? r.ranking[r.ranking.length - 2] : undefined);
            if (up) {
              const i = r.ranking.indexOf(up);
              [r.ranking[i], r.ranking[r.ranking.length - 1]] = [last, up];
              [r.scores[last], r.scores[up]] = [r.scores[up], r.scores[last]];
              s.flags.devSwap = true;
            }
          }
          recordPrisonAftermath(s, applyPrisonResult(s, r.ranking, r.scores));
        }
        s.phase = 'elimination';
        break;
      }
      case 'watch':
        // 生活棟側の速報の途中から：記録しておいた結果を確定する
        free(phaseDuration('watch'));
        settleBroadcast(s);
        s.phase = 'elimination';
        break;
      case 'elimination':
        s.phase = 'night';
        break;
      case 'night':
        // 夜も棟は分かれたまま（2026-12-01 本人の決定。翌日のクラウン・マッチで棟が決め直される）
        free(phaseDuration('night'));
        s.phase = 'curfew';
        break;
      case 'curfew':
        for (const id of aliveIds(s)) placeHome(s, id);
        endDay(s);
        s.phase = 'morning';
        break;
      default:
        return false;
    }
    s.phaseLeft = 0;
    delete s.flags.phaseKey;
  }
  return false;
}

export const PHASE_ORDER = ORDER;
