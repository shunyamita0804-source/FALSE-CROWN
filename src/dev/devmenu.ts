/**
 * 開発者用テストメニュー（開発版のみ。製品版ビルドには含めない：main.ts が VITE_CHANNEL で読み込みを分ける）。
 * - 競技を単体で試す（本編の状態とは独立）
 * - 任意の日程・フェーズから開始（そこまでを自動対戦で進める）
 * - 奈落マッチ・脱落の検証（開発用の配置変更であることを明示）
 * ここでの操作は検証専用で、通常のプレイには影響しない。
 */
import { lifeOf } from '../core/life';
import { chanceOf } from '../core/chanceEvents';
import { leakHosts, leakPossible } from '../core/leakNight';
import { draftOpts } from '../matches/pairdraft';
import { TALK_PROTO } from './talkproto';
import { strategyEnabled } from '../core/strategy';
import { introParticipants, markIntroduced } from '../core/introduction';
import { HERO_JOBS, jobText } from '../core/heroJob';
import { homeOf, isPrivateRoom } from '../world/rooms';
import { freezeSave, G } from '../app/game';
import { autoAdvance } from '../core/autoplay';
import { engineOf, newSlot, resolveTies, runToEnd } from '../core/runner';
import { addInfo, learn, newGame, rel, shortName, transfer } from '../core/state';
import { assemblySlot, cinPast, finishAssembly, rememberCinTopics, useNewDay1 } from '../core/day1proto';
import { allianceOf, joinAlliance, leaveAlliance, makeRequest, sameAlliance } from '../core/bonds';
import { BG_DEFS, CLUE_KEYS, openLock, recOf, syncClues, type BgWing } from '../story/backgames';
import { CLUES, activeClue } from '../story/clues';
import type { GameState, Phase } from '../core/types';
import { devLocks, setDevLocks, type ProductId } from '../app/entitlement';
import { PLAY_LIMIT_LAST_DAY, devDayLimitOff, setDevDayLimitOff } from '../config/playLimit';
import { zukanAllKeys } from '../core/zukan';
import { zukanScreen } from '../ui/zukan';
import { devOpenCinChatFull } from '../ui/games/cin';
import { nightLines } from '../core/life';
import { markPrison, nightMood } from '../core/aftermath';
import { markCircle } from '../core/nightCircle';
import { resolveWing, wingPending } from '../core/wingEvents';
import { addFriend, friendOf } from '../core/friendship';
import { loverPerson, loverStore } from '../core/lover';
import { BOAST } from '../core/mediate';
import { DEFAULT_HERO_NAMES, NPC_BY_ID, NPC_IDS, POOL_IDS, SECOND_IDS, isSecondCast, type CharId, type NpcId } from '../data/characters';
import { ARROW, arrowSetup } from '../core/arrowNight';
import { ORGANIZERS, birthdayOf, chooseRole, devBirthdayToday, saveBirthday } from '../core/birthday';
import { GATHER, makePlan, type GatherWhy } from '../core/gathering';
import { NIGHT, NIGHT_DATA, nightPlan, nightRoom, takeBig, type NightKind } from '../core/nightEvents';
import { talkOf, todaysTalk } from '../core/talkEvents';
import { tourKey } from '../core/tour';
import { tvOf } from '../core/tvshow';
import { EXTRA_SCENES, sceneMembers, scenesOf } from '../core/lifeScenes';
import { DRAMA_SCENES, dramaOf } from '../core/drama';
import { devCast as dramaCast, devDrama } from '../app/drama';
import { CALL_LIST, devCall } from '../app/callon';
import { devChance } from '../app/chance';
import { devPlea } from '../app/mediate';
import { callOf } from '../core/callon';
import { medOf } from '../core/mediatePact';
import { chanceDef, type ChanceId } from '../core/chanceEvents';
import { CLOCK } from '../core/clock';
import { CONFIG, scheduleFor } from '../data/config';
import { t } from '../i18n/i18n';
import { clockMinutes, morningLeft, phaseDuration } from '../core/clock';
import { CATALOG, isImplemented, MATCHES } from '../matches/registry';
import { deleteSave, hasSave, loadGame, saveMeta } from '../save/save';
import { NIGHT_PATTERNS, setHeroGender } from '../ui/art';
import { moveToHouses, startMorning } from '../core/tournament';
import { ROOMS, ROOM_IDS, isPendingLock, isRetired } from '../world/maps';
import { placeHome, placeIn } from '../world/sim';
import { alertDialog, button, choose, clear, closeLayer, confirmDialog, h, openLayer, panel, toast, type Layer } from '../ui/dom';
import { playMatch } from '../ui/matchui';
import { ENDING_KIND_NAMES, ENDING_MATES, mateName, previewEnding, TRUE_FROM_NAMES, TRUE_GATE_NAMES, trueNightCase } from './endingPreview';
import type { EndingKind } from '../core/ending';
import { castPickScreen, newGameScreen, shopScreen } from '../ui/register';
import { rankingScreen, rulesScreen } from '../ui/screens';
import { castLockedNow } from '../app/castUnlock';
import { FIRST_LOCKED_IDS, lockedCast, lockedSecond } from '../core/castUnlock';

/**
 * 開発者メニューの顔ぶれ。ふだんは本番の「はじめから」と同じく候補から 11 人を毎回抽選（2026-12-01 本人「NPCは11人ランダムにしてね」）。
 * localStorage の fc_dev_cast に内部ID をカンマ区切りで入れるとその顔ぶれ、default なら決まった顔ぶれ。
 * 自動確認（Playwright）では結果を比べられるよう、指定がなければ決まった顔ぶれ
 */
/** 確認の入口が顔ぶれ・主人公の性別を決める時だけ（出来事に出る人を必ず入れる。2026-12-16） */
let castForce: string[] | null = null;
let genderForce: 'm' | 'f' | null = null;
/** 2026-12-16 の色恋と共同生活の出来事：開発メニューで選んでいる番号 */
let pairPick = 0;
let dramaPick = 0;
let callPick = 0;
let medPick = 0;
/** 結末の確認で選んでいる相方と、途中で脱落した形で見るか */
const endPick = { mate: 0, out: false };
const endMate = () => ENDING_MATES[((endPick.mate % ENDING_MATES.length) + ENDING_MATES.length) % ENDING_MATES.length];
function devCast(): { cast?: string[]; castMode?: 'random' | 'default' } {
  if (castForce) return { cast: castForce };
  const v = (() => { try { return localStorage.getItem('fc_dev_cast'); } catch { return null; } })();
  if (!v) return { castMode: navigator.webdriver ? 'default' : 'random' };
  if (v === 'random' || v === 'default') return { castMode: v };
  return { cast: v.split(',').map((x) => x.trim()).filter(Boolean) };
}

/** 試遊の主人公の性別（開発者メニューの切り替え。端末に覚える） */
const devGender = (): 'm' | 'f' => { try { return localStorage.getItem('fc.devGender') === 'f' ? 'f' : 'm'; } catch { return 'm'; } };
/** 試遊の主人公の職業（見た目と台詞が変わる。押すたびに次の職業。端末に覚える。2026-12-04） */
/** 未設定（null）の時は職業を決めずに始める（オープニングで選ぶ） */
const devJob = (): string | null => { try { const j = localStorage.getItem('fc.devJob'); return j && HERO_JOBS.some((x) => x.id === j) ? j : null; } catch { return null; } };
const nextDevJob = (): void => {
  const ids: (string | null)[] = [null, ...HERO_JOBS.map((x) => x.id)];
  const next = ids[(ids.indexOf(devJob()) + 1) % ids.length];
  try { if (next) localStorage.setItem('fc.devJob', next); else localStorage.removeItem('fc.devJob'); } catch { /* 保存できない端末 */ }
};
function fresh(): GameState {
  const g = genderForce ?? devGender();
  const s = newGame({ gender: g, name: DEFAULT_HERO_NAMES[g], difficulty: G.meta.settings.difficulty, locked: castLockedNow(), ...devCast() });
  const job = devJob();
  if (job) s.flags.heroJob = job;
  setHeroGender(g);
  // 途中から始める検証では、DAY 1 の自己紹介は済んだことにする（自己紹介は専用のボタンから）
  // 全員を「紹介を聞いた」扱いにして、最初に話しかけた時に自己紹介を始めないようにする
  markIntroduced(s, introParticipants(s));
  // オープニングも済んだことにする（「オープニングから」のボタンだけが流す）
  s.flags.openingDone = true;
  return s;
}

/** 自己紹介を最初から見る検証用：済んだ印を外す */
function unIntroduce(s: GameState): GameState {
  for (const k of Object.keys(s.flags)) if (k === 'introDone' || /^(heroMet|introHeard|voice_intro)_/.test(k)) delete s.flags[k];
  return s;
}

/** 競技を単体で遊ぶ。独立した状態で行い、本編のセーブには触れない */
async function testMatch(id: string): Promise<void> {
  const eng = MATCHES[id];
  const s = fresh();
  G.state = s;
  const n = Math.min(eng.maxPlayers, id.startsWith('p') ? 4 : 12);
  const players: CharId[] = id === 'h02' ? ['hero', 'dealer' as CharId] : id === 'h06' ? ['hero', 'mask' as CharId] : ['hero', ...NPC_IDS.slice(0, n - 1)];
  await rulesScreen(id, { prison: eng.kind === 'prison' });
  const slot = newSlot(s, id, players, eng.kind === 'prison' ? 'prison' : 'main', eng.kind === 'prison' ? draftOpts(undefined, players) : undefined);
  slot.practice = true;
  await playMatch(slot);
  if (eng.kind === 'hidden') { G.state = null; return; }
  const notes: string[] = [];
  const ranking = await resolveTies(s, engineOf(id).ranking(slot.state), (tb) => playMatch(tb), (e) => notes.push(e.lottery ? '抽選順位を使用' : `決定戦：${e.result.join(' > ')}`));
  await rankingScreen({ title: `${id.toUpperCase()} ${eng.name}（テスト）`, ranking, scores: engineOf(id).scores(slot.state), cut: eng.kind === 'prison' ? 1 : 4, cutLabel: eng.kind === 'prison' ? t('rank.eliminated') : t('rank.toPrison'), notes, prison: eng.kind === 'prison' });
  G.state = null;
}

/**
 * 【試遊】の奈落マッチ（2026-12-01 本人「奈落マッチの1日目を２つ、2日目を２つ」）。
 * DAY1・DAY2 の奈落棟は 4 人なので、4 人で遊べる候補から v11 の並びの順に 2 本ずつ（本番はこの候補を含む全体から抽選）
 */
// フラッグ・フラッシュの奈落版 Q02 も DAY2 に（本人 2026-12-01「奈落マッチにフラッシュフラッグも入れて」）
// DAY3 の奈落棟も 4 人。4 人で遊べる候補のうち、DAY1・DAY2 で使っていない奈落版 2 本（2026-12-02、Claude の選択。本番は全体から抽選）
// 2026-12-11 本人「奈落マッチは絞る」：DAY1・DAY2 は本番でもナンバー・リレーとツイン・リンクだけ（lineup.json の prison.focus）。DAY3 以降は今まで通り全体から抽選
const PLAY_PRISON: Record<1 | 2 | 3, string[]> = { 1: ['q05', 'q03'], 2: ['q03', 'q05'], 3: ['p01', 'p02', 'p03'] };

/** 開発メニュー。戻り値：本編を開始する状態（null ならタイトルへ戻る） */
export function devMenu(): Promise<GameState | null> {
  return new Promise((resolve) => {
    let layer: Layer;
    const body = h('div', { class: 'col', style: 'gap:12px' });
    const done = (s: GameState | null) => {
      closeLayer(layer);
      resolve(s);
    };
    const startAt = async (day: number, phase: Phase, heroHouse?: 'prison' | 'living', mainOverride?: string, proto = false) => {
      // 試作の競技を、その日のクラウン・マッチに差し替えて試す（その大会の割り当てだけを変える）
      const fresh2 = () => { const x = proto ? useNewDay1(fresh()) : fresh(); if (mainOverride && x.lineup) x.lineup.main[day - 1] = mainOverride; return x; };
      let s = fresh2();
      s.phase = 'morning';
      // DAY9 からは残れる大会がまれなので、主人公を残す検証専用の進め方で 1 回で作る（core/autoplay.ts の keepHero）
      const keepHero = day >= 9;
      let ok = await autoAdvance(s, day, phase, { free: day < 8, keepHero });
      // 終盤の日は、主人公が自動対戦で残っている大会が出るまで作り直す（補正なし。残れた大会を選ぶだけ）
      for (let i = 0; !ok && day >= 8 && i < 80; i++) {
        s = fresh2();
        s.phase = 'morning';
        ok = await autoAdvance(s, day, phase, { free: false, keepHero });
      }
      if (!ok) {
        await alertDialog('開始できません', s.actors.hero.alive ? `DAY${day} は未実装の競技を含むため、そこまで進められません。` : '自動対戦の途中で主人公が脱落しました（補正なしのため起こり得ます）。もう一度試してください。');
        return;
      }
      if (heroHouse && s.actors.hero.house && s.actors.hero.house !== heroHouse) {
        // 検証専用：主人公と、反対の棟の最も順位が近い参加者の配置を入れ替える
        // 朝から始める時は今日の順位がまだ無い：前の日の順位で選ぶ
        const ranking = s.today.mainRanking?.length ? s.today.mainRanking : (s.history.find((x) => x.day === s.day - 1)?.mainRanking ?? []);
        const others = ranking.filter((p) => p !== 'hero' && s.actors[p]?.alive && s.actors[p].house === heroHouse);
        const swap = heroHouse === 'prison' ? others[0] : others[others.length - 1];
        if (swap) {
          s.actors[swap].house = s.actors.hero.house;
          s.actors.hero.house = heroHouse;
          s.flags.devSwap = true;
          // 入れ替えた 2 人を、それぞれの棟の場所へ置き直す（棟分けの直後と同じ：奈落棟は自分の房、生活棟は食堂）
          if (['house', 'gatherPrison', 'watch'].includes(s.phase)) for (const id of ['hero', swap] as CharId[]) {
            if (s.actors[id].house === 'prison') placeHome(s, id); else placeIn(s, id, 'dining');
          }
          // 朝・夜は、それぞれの棟の自分の部屋（房・個室）から
          else if (['morning', 'night', 'curfew'].includes(s.phase)) for (const id of ['hero', swap] as CharId[]) placeHome(s, id);
        }
      }
      done(s);
    };
    /** DAY1 試作の大会（DAY1 のメインをクラウン・ゲートに差し替え、自己紹介の後にアセンブルパズル）。本番の日程・抽選は変えない */
    const protoState = (from: 'intro' | 'test', main: 'cg' | 'hs' | 'ct' = 'cg'): GameState => {
      const s = useNewDay1(fresh(), { main });
      s.phase = 'morning';
      if (from === 'intro') unIntroduce(s);
      return s;
    };
    const protoAt = async (phase: Phase, main: 'cg' | 'hs' | 'ct' = 'cg', side: 'guard' | 'intruder' | null = null) => {
      const s = protoState('test', main);
      if (side) s.flags.hsHeroSide = side;
      if (!(await autoAdvance(s, 1, phase, { free: true }))) { await alertDialog('開始できません', 'DAY1 の試作を進められませんでした。'); return; }
      done(s);
    };
    /**
     * クラウン・ハイスト（DAY2 クラウン・マッチ候補の試作。docs/heist_proto.md）。その大会の DAY2 のメインだけを差し替える（本番の日程・抽選は変えない）。
     * DAY1 は自動対戦で済ませ、DAY2 のルール説明から始める。主人公の陣営は検証用に指定できる（ふだんは乱数）
     */
    const heistAt = async (side: 'guard' | 'intruder' | null) => {
      const s = useNewDay1(fresh(), { main: 'cg' });
      if (s.lineup) s.lineup.main[1] = 'hs';
      if (side) s.flags.hsHeroSide = side;
      s.phase = 'morning';
      if (!(await autoAdvance(s, 2, 'rules', { free: true }))) { await alertDialog('開始できません', 'DAY2 まで進められませんでした。もう一度試してください。'); return; }
      done(s);
    };
    /**
     * クラウン・アウトブレイク（DAY2 クラウン・マッチ候補の試作・簡略版。docs/outbreak_proto.md）。その大会の DAY2 のメインだけを差し替える（本番の日程・抽選は変えない）。
     * DAY1 は自動対戦で済ませ、DAY2 のルール説明から始める。主人公の開始役職は検証用に指定できる（ふだんは乱数）
     */
    const outbreakAt = async (role: 'normal' | 'carrier' | 'healer' | null) => {
      const s = useNewDay1(fresh());
      if (s.lineup) s.lineup.main[1] = 'ob';
      if (role) s.flags.obHeroRole = role;
      s.phase = 'morning';
      if (!(await autoAdvance(s, 2, 'rules', { free: true }))) { await alertDialog('開始できません', 'DAY2 まで進められませんでした。もう一度試してください。'); return; }
      done(s);
    };
    /**
     * 試遊用：その日の奈落マッチを指定の競技にして、主人公を奈落棟に入れて奈落マッチから始める（2026-12-01 本人「実際に遊んでみます」）。
     * 奈落マッチはふだん人数に合う候補から抽選。ここではその大会の割り当てだけを差し替える（本番の日程・抽選は変えない）
     */
    const prisonAt = async (day: number, id: string) => {
      const base = fresh;
      // メインはその大会の抽選のまま（日程の候補 2 本のどちらか）
      const mk = () => { const x = useNewDay1(base()); if (x.lineup) x.lineup.prison[day - 1] = id; return x; };
      let s = mk();
      s.phase = 'morning';
      let ok = await autoAdvance(s, day, 'prison', { free: true });
      for (let i = 0; !ok && i < 20; i++) { s = mk(); s.phase = 'morning'; ok = await autoAdvance(s, day, 'prison', { free: true }); }
      if (!ok) { await alertDialog('開始できません', `DAY${day} の奈落マッチまで進められませんでした。もう一度試してください。`); return; }
      if (s.actors.hero.house !== 'prison') {
        const ranking = s.today.mainRanking ?? [];
        const swap = ranking.filter((p) => p !== 'hero' && s.actors[p].house === 'prison')[0];
        if (swap) { s.actors[swap].house = s.actors.hero.house; s.actors.hero.house = 'prison'; s.flags.devSwap = true; }
      }
      done(s);
    };
    /** クラウン・ハイストを練習卓で（会場なし・記録なし。優先順位は仮に乱数） */
    const heistPractice = async (side: 'guard' | 'intruder') => {
      const s = fresh();
      G.state = s;
      const players: CharId[] = ['hero', ...NPC_IDS.slice(0, 11)];
      await rulesScreen('hs', { prison: false });
      const slot = newSlot(s, 'hs', players, 'main', { heroSide: side });
      slot.practice = true;
      await playMatch(slot);
      G.state = null;
    };
    /**
     * クラウン・コントラバンド（DAY2 クラウン・マッチ②の候補・試作。docs/contraband_proto.md）を練習卓で（会場なし・記録なし）。
     * 本番の日程・抽選には入れていない。主人公の役職は検証用に指定できる（ふだんは乱数）。同点は共通の決定戦
     */
    const contrabandPractice = async (role: 'inv' | 'mole' | 'courier' | null) => {
      const s = fresh();
      G.state = s;
      const players: CharId[] = ['hero', ...NPC_IDS.slice(0, 11)];
      await rulesScreen('crown_contraband', { prison: false });
      const slot = newSlot(s, 'crown_contraband', players, 'main', role ? { heroRole: role } : undefined);
      slot.practice = true;
      await playMatch(slot);
      const notes: string[] = [];
      const eng = engineOf('crown_contraband');
      const ranking = await resolveTies(s, eng.ranking(slot.state), (tb) => playMatch(tb), (e) => notes.push(e.lottery ? '抽選順位を使用' : `決定戦：${e.result.join(' > ')}`));
      await rankingScreen({ title: `${eng.name}（練習卓）`, ranking, scores: eng.scores(slot.state), cut: 4, cutLabel: t('rank.toPrison'), notes, prison: false });
      G.state = null;
    };
    /** 新クラウン・インサイト（DAY1。docs/cin.md）を練習卓で（会場なし・記録なし。優先順位は仮に乱数） */
    const cinPractice = async () => {
      const s = fresh();
      G.state = s;
      const players: CharId[] = ['hero', ...NPC_IDS.slice(0, 11)];
      await rulesScreen('cin', { prison: false });
      const slot = newSlot(s, 'cin', players, 'main', { priority: players, past: cinPast() });
      rememberCinTopics((slot.state as { topics?: string[] }).topics ?? []);
      slot.practice = true;
      await playMatch(slot);
      const eng = engineOf('cin');
      await rankingScreen({ title: `${eng.name}（練習卓）`, ranking: eng.ranking(slot.state).flat(), scores: eng.scores(slot.state), cut: 4, cutLabel: t('rank.toPrison'), notes: [], prison: false });
      G.state = null;
    };
    /** 決勝の結末の検証。DAY11 の順位発表から始め、順位と約束の記録を検証用に置き換える */
    const finalCase = async (kind: 'win' | 'lose' | 'true' | 'loseReady') => {
      let s = fresh();
      for (let i = 0; i < 80; i++) {
        s = fresh();
        s.phase = 'morning';
        if (await autoAdvance(s, 11, 'reward', { free: false })) break;
      }
      if (s.day !== 11 || s.phase !== 'reward') { await alertDialog('開始できません', '主人公が決勝まで残る大会を作れませんでした。もう一度試してください。'); return; }
      const other = (s.today.mainRanking ?? []).find((p) => p !== 'hero')!;
      s.today.mainRanking = kind === 'lose' || kind === 'loseReady' ? [other, 'hero'] : ['hero', other];
      if (kind === 'true' || kind === 'loseReady') { s.flags.hiddenLayout = 'legacy'; s.flags.h08_cleared = true; s.flags.RESCUE_READY = true; s.actors.hero.items.RELEASE_AUTH = 1; }
      s.deals = s.deals.filter((d) => d.from !== 'hero' && d.to !== 'hero');
      s.flags.devSwap = true;
      done(s);
    };
    /** 救いの鍵の検証。DAY1 の順位発表から始め、順位と関係を検証用に並べ替える（報酬は自動対戦の順位のまま） */
    const medalCase = async (kind: 'heroFirst' | 'heroRescued' | 'heroSwapped' | 'npcOnly') => {
      const s = useNewDay1(fresh());
      s.phase = 'morning';
      if (!(await autoAdvance(s, 1, 'reward', { free: true }))) return;
      const nPrison = scheduleFor(1).prison;
      const rest = (s.today.mainRanking ?? []).filter((p) => p !== 'hero');
      const nLiving = rest.length + 1 - nPrison;
      const at = kind === 'heroFirst' ? 0 : kind === 'heroRescued' ? rest.length : kind === 'heroSwapped' ? nLiving - 1 : 3;
      const ranking: CharId[] = [...rest.slice(0, at), 'hero', ...rest.slice(at)];
      s.today.mainRanking = ranking;
      ranking.forEach((p, i) => { s.actors[p].house = i < nLiving ? 'living' : 'prison'; });
      const holder = ranking[0];
      const like = (to: CharId) => { const r = rel(s, holder, to); r.like = 90; r.trust = 80; r.debt = 40; };
      if (kind === 'heroRescued') like('hero');
      if (kind === 'heroSwapped' || kind === 'npcOnly') like(ranking[ranking.length - 1]);
      s.flags.devSwap = true;
      done(s);
    };
    /**
     * 逆転の鍵と救いの鍵の確認（2026-12-23）。順位発表の直前から：主人公の順位・1 位が救う相手を検証用に決める（前の日は自動対戦）。
     * use：主人公が最下位で鍵を持つ／both：同じ日に 1 位が別の人を救う（2 人入れ替わる）／waste：1 位が主人公を救おうとする（救いの鍵が消える）
     * ／drop：主人公は生活棟の最下位で、救いの鍵で落とされる
     */
    const reversalCase = async (kind: 'use' | 'both' | 'waste' | 'drop', day = 3) => {
      for (let i = 0; i < 20; i++) {
        const s = useNewDay1(fresh());
        s.phase = 'morning';
        if (!(await autoAdvance(s, day, 'reward', { free: true }))) continue;
        const rest = (s.today.mainRanking ?? []).filter((p) => p !== 'hero');
        const nLiving = rest.length + 1 - scheduleFor(day).prison;
        const at = kind === 'drop' ? nLiving - 1 : rest.length;
        const ranking: CharId[] = [...rest.slice(0, at), 'hero', ...rest.slice(at)];
        s.today.mainRanking = ranking;
        delete s.today.rescueDay;
        s.medals = (s.medals ?? []).filter((m) => m.day !== day);
        ranking.forEach((p, n) => { s.actors[p].house = n < nLiving ? 'living' : 'prison'; });
        for (const p of ranking) Object.assign(rel(s, ranking[0], p), { like: 0, trust: 0, debt: 0 });
        const fav = kind === 'waste' ? 'hero' : kind === 'use' ? null : ranking.filter((p) => p !== 'hero').at(-1)!;
        if (fav) Object.assign(rel(s, ranking[0], fav), { like: 95, trust: 95, debt: 40, hostility: 0 });
        s.today.rescuePromises = [];
        s.reversal = { status: 'held', day: Math.max(1, day - 1), wing: 'living' };
        s.flags.devSwap = true;
        done(s);
        return;
      }
    };
    /** 任意の施設から開始（DAY1 朝）。検証用に全ての鍵を開けた状態にする */
    const startIn = (roomId: string) => {
      const s = fresh();
      s.phase = 'morning';
      s.flags.phaseKey = '1:morning';
      s.seen.push('S00', 'S01A');
      startMorning(s);
      s.phaseLeft = morningLeft();
      for (const id of ROOM_IDS) for (const d of ROOMS[id].doors) if (d.lock && !isPendingLock(d.lock)) s.flags[d.lock] = true;
      s.flags.devUnlockAll = true;
      placeIn(s, 'hero', roomId);
      done(s);
    };
    /** 裏ルートの検証：指定の日の朝、指定の部屋から始める（日付と持ち物は検証用に作る。そこまでの競技は行わない） */
    const hiddenCase = (day: number, roomId: string, setup: (s: GameState) => void, phase: Phase = 'morning') => {
      const s = fresh();
      s.day = day;
      s.phase = phase;
      s.flags.phaseKey = `${day}:${phase}`;
      s.seen.push('S00', 'S01A', `S${String(day).padStart(2, '0')}A`);
      startMorning(s);
      s.phase = phase;
      s.phaseLeft = phaseDuration(phase);
      for (const a of Object.values(s.actors)) a.house = null;
      // 終盤の日は、脱落した参加者がいる状態にする（人数は日程のとおりではない。検証用）
      if (day >= 8) NPC_IDS.slice(-4).forEach((id) => { s.actors[id].alive = false; });
      setup(s);
      s.flags.devSwap = true;
      placeIn(s, 'hero', roomId);
      done(s);
    };
    /** 旧裏ルートで遊ぶ検証 */
    const legacyCase = (day: number, roomId: string, setup: (s: GameState) => void, phase: Phase = 'morning') => hiddenCase(day, roomId, (s) => { s.flags.hiddenLayout = 'legacy'; setup(s); }, phase);
    /** 裏ゲームの手掛かりを 3 つとも、自分で確かめた形で持たせる */
    const giveBgClues = (s: GameState, wing: BgWing) => {
      for (const k of CLUE_KEYS) {
        const id = BG_DEFS[wing].clues[k];
        const c = activeClue(s.flags, CLUES.find((x) => x.id === id)!.event)!;
        if (!s.infos[id]) addInfo(s, { id, kind: 'clue', text: c.text, truth: true, about: [], source: 'world', value: c.value, tags: c.tags });
        learn(s, 'hero', id, 'self', 1);
      }
      syncClues(s);
    };
    /** 会話の確認：信頼のある相手（レオン）を主人公の隣に置く。ほかの人は食堂へ */
    const talkCase = (roomId: string, spot: { x: number; y: number }) => {
      const s = fresh();
      useNewDay1(s);
      s.phase = 'morning';
      s.flags.phaseKey = '1:morning';
      s.seen.push('S00', 'S01A');
      startMorning(s);
      // アセンブルパズルは CPU で済ませ、交流の自由時間から始める
      runToEnd(s, assemblySlot(s));
      finishAssembly(s);
      s.phaseLeft = morningLeft();
      placeIn(s, 'hero', roomId, spot);
      const K = 'npc_02_kanzaki' as CharId;
      placeIn(s, K, roomId, { x: spot.x + 1, y: spot.y });
      Object.assign(rel(s, K, 'hero'), { trust: 85, like: 60, wary: 5, hostility: 0 });
      s.flags.devSwap = true;
      done(s);
    };
    /** 関係・約束・情報の確認：DAY2 の朝に、同盟・借り（今日が期限）・頼んだ計略・噂・お知らせがある状態 */
    const bondsCase = async () => {
      const s = fresh();
      useNewDay1(s);
      s.phase = 'morning';
      if (!(await autoAdvance(s, 2, 'morning', { free: true }))) { await alertDialog('開始できません', '主人公が DAY1 で脱落しました（補正なしのため起こり得ます）。もう一度試してください。'); return; }
      const alive = NPC_IDS.filter((id) => s.actors[id].alive);
      const [A, B, C] = alive;
      Object.assign(rel(s, A, 'hero'), { trust: 85, like: 60, wary: 5, hostility: 0 });
      if (!sameAlliance(s, 'hero', A)) { leaveAlliance(s, A, 'leave'); joinAlliance(s, 'hero', A); }
      s.actors[B].pieces = Math.max(s.actors[B].pieces, 4);
      transfer(s, B, 'hero', 2, '検証用の借り');
      s.deals.push({ id: `dev_loan_${s.counter++}`, day: 1, from: 'hero', to: B, kind: 'loan', payNow: -2, payOnSuccess: 2, untilDay: 2, status: 'active', witnesses: [], createdAt: s.simTime });
      makeRequest(s, 'hero', A, 'intro', C, 0);
      const info = addInfo(s, { kind: 'rumor', text: `${shortName(s, B)}と${shortName(s, C)}が夜に話し込んでいたらしい。`, truth: false, about: [B, C], source: A, value: 1, tags: ['sighting'] });
      learn(s, 'hero', info.id, A, 0.5);
      s.flags.devSwap = true;
      placeIn(s, A, s.actors.hero.pos.room);
      done(s);
    };
    /**
     * DAY3 クラウン・マッチの試作（クラウン・インサイト／クラウン・シグナル。docs/day3_proto.md）を練習卓で（会場なし・記録なし）。
     * 本番の日程・抽選には入れていない。同点は共通の決定戦
     */
    const day3Practice = async (id: 'crown_insight' | 'crown_signal') => {
      const s = fresh();
      G.state = s;
      const players: CharId[] = ['hero', ...NPC_IDS.slice(0, 10)];
      await rulesScreen(id, { prison: false });
      const slot = newSlot(s, id, players, 'main');
      slot.practice = true;
      await playMatch(slot);
      const notes: string[] = [];
      const eng = engineOf(id);
      const ranking = await resolveTies(s, eng.ranking(slot.state), (tb) => playMatch(tb), (e) => notes.push(e.lottery ? '抽選順位を使用' : `決定戦：${e.result.join(' > ')}`));
      await rankingScreen({ title: `${eng.name}（練習卓）`, ranking, scores: eng.scores(slot.state), cut: 4, cutLabel: t('rank.toPrison'), notes, prison: false });
      G.state = null;
    };
    /**
     * その日のメインを指定の競技にして、その競技のルール説明から始める（前の日は自動対戦）。本番の日程（data/lineup.json の daily）の候補の 1 本を選ぶだけ。
     * 2026-12-02 夕の日の並び：DAY1＝アウトブレイク／コントラバンド、DAY2＝インサイト／シグナル、DAY3＝ゲート／テリトリー
     */
    const mainAt = async (day: number, id: string, flags: Record<string, unknown> = {}) => {
      for (let i = 0; i < 20; i++) {
        const s = useNewDay1(fresh());
        if (s.lineup) s.lineup.main[day - 1] = id;
        Object.assign(s.flags, flags);
        s.phase = 'morning';
        if (await autoAdvance(s, day, 'rules', { free: true, keepHero: day >= 9 })) { done(s); return; }
      }
      await alertDialog('開始できません', `DAY${day} まで進められませんでした（主人公が自動対戦で脱落しました）。もう一度試してください。`);
    };
    /**
     * DAY1 のクラウン・マッチの後（14:30、棟分けの直後）から。全員がゲームホールにいて、各自の棟へ歩き出すところ。
     * 初めて自分の棟に入った時の館内の案内（app/wingTour.ts）を試す。主人公の棟は検証用に指定する（反対の棟の人と入れ替える）
     */
    const houseAt = async (wing: 'living' | 'prison') => {
      for (let i = 0; i < 20; i++) {
        const s = useNewDay1(fresh());
        s.phase = 'morning';
        if (!(await autoAdvance(s, 1, 'house', { free: true }))) continue;
        if (s.actors.hero.house !== wing) {
          const swap = (s.today.mainRanking ?? []).find((p) => p !== 'hero' && s.actors[p].house === wing);
          if (!swap) continue;
          s.actors[swap].house = s.actors.hero.house;
          s.actors.hero.house = wing;
          s.flags.devSwap = true;
        }
        moveToHouses(s, true);
        done(s);
        return;
      }
      await alertDialog('開始できません', 'DAY1 の棟分けまで進められませんでした。もう一度試してください。');
    };
    /**
     * アロー・ナイト（仮、docs/arrow_night.md）の確認：DAY2 の夜 20:30 過ぎに、棟の顔ぶれを指定の男女比にして、主人公をリビング／共同牢に置く。
     * 数秒で誘われる。棟の割り当ては検証用に作り直す（本番の順位とは関係ない）
     */
    const arrowCase = async (kind: 'living44' | 'living53' | 'livingNoEmily' | 'prisonHand') => {
      for (let i = 0; i < 12; i++) {
        const s = useNewDay1(fresh());
        s.phase = 'morning';
        if (!(await autoAdvance(s, 2, 'night'))) continue;
        const EM = 'npc_09_asahina' as NpcId;
        const DN = 'npc_07_tachibana' as NpcId;
        // DAY1 で脱落した人も戻す（顔ぶれによっては女性が 2 人しか残らず、条件の男女比にならない夜があった）
        for (const id of NPC_IDS) if (s.actors[id]) s.actors[id].alive = true;
        const npcs = NPC_IDS.filter((id) => s.actors[id].alive);
        const men = npcs.filter((id) => NPC_BY_ID[id].gender === 'm');
        const women = npcs.filter((id) => NPC_BY_ID[id].gender === 'f');
        const pickW = (n: number, withEmily: boolean) => [...(withEmily ? [EM] : []), ...women.filter((x) => x !== EM)].slice(0, n);
        const wing: 'living' | 'prison' = kind === 'prisonHand' ? 'prison' : 'living';
        // 人数は条件（男女とも 2 人以上・差 2 人以内）に収まるよう、女性の数に合わせて男性を減らす
        let members: NpcId[];
        if (kind === 'living44') { const w = pickW(4, true); members = [...men.slice(0, Math.max(1, w.length - 1)), ...w]; }
        else if (kind === 'living53') { const w = pickW(3, true); members = [...men.slice(0, Math.min(4, w.length + 1)), ...w]; }
        else if (kind === 'livingNoEmily') { const w = ['npc_03_kurose' as NpcId, ...women.filter((x) => x !== EM && x !== 'npc_03_kurose')].filter((x) => npcs.includes(x)).slice(0, 3); members = [...men.slice(0, w.length), ...w]; }
        else members = [DN, ...pickW(2, false)];
        for (const id of npcs) s.actors[id].house = members.includes(id) ? wing : wing === 'living' ? 'prison' : 'living';
        s.actors.hero.house = wing;
        const room = wing === 'living' ? 'dining' : 'prison_cells';
        for (const id of members) placeIn(s, id, room);
        placeIn(s, 'hero', room);
        delete s.flags['arrow:living']; delete s.flags['arrow:prison'];
        // 今日の会話イベントは済んだことにする。それが誕生日会だった時は、1 夜に 1 つの決まりで始まらないので作り直す（arrowSetup が見る）
        const talk = todaysTalk(s);
        if (talk) talk.done = true;
        // 念のため、条件がそろっていない顔ぶれなら作り直す
        if (!arrowSetup(s)) continue;
        s.phase = 'night';
        s.flags.phaseKey = `${s.day}:night`;
        s.phaseLeft = (CLOCK.curfew - ARROW.from - 5) * 1000;
        s.flags.devSwap = true;
        done(s);
        return;
      }
      await alertDialog('開始できません', 'DAY2 の夜まで進められませんでした。もう一度試してください。');
    };
    /**
     * サプライズの誕生日会（core/birthday.ts）の確認：DAY2 の生活棟に 6 人。ask＝午後、言い出し役がすぐ持ちかける。
     * party＝夜 20:30 過ぎ、持ちかけ済み（声をかける係）でリビングにいて、数秒で会が始まる
     */
    const birthdayCase = async (kind: 'ask' | 'party' | 'noOrg') => {
      for (let i = 0; i < 12; i++) {
        const s = useNewDay1(fresh());
        s.phase = 'morning';
        if (!(await autoAdvance(s, 2, kind === 'party' ? 'night' : 'house', { free: true }))) continue;
        for (const id of NPC_IDS) if (s.actors[id]) s.actors[id].alive = true;
        const npcs = NPC_IDS.filter((id) => s.actors[id].alive);
        const orgs = ORGANIZERS as readonly NpcId[];
        const pool = kind === 'noOrg' ? npcs.filter((x) => !orgs.includes(x)) : npcs;
        const members = pool.slice(0, 6);
        for (const id of npcs) s.actors[id].house = members.includes(id) ? 'living' : 'prison';
        s.actors.hero.house = 'living';
        for (const id of members) placeIn(s, id, 'dining');
        placeIn(s, 'hero', 'dining');
        delete s.flags['arrow:living'];
        s.flags[tourKey('living')] = true;
        const T = talkOf(s);
        T.plan = undefined;
        devBirthdayToday(s);
        if (kind === 'party') {
          s.phase = 'house';
          const p = todaysTalk(s);
          if (p?.id !== 'birthday') continue;
          p.done = true;
          const b = birthdayOf(s);
          chooseRole(s, 'invite', members.find((x) => x !== b.who && x !== b.org));
          s.phase = 'night';
          s.flags.phaseKey = `${s.day}:night`;
          s.phaseLeft = (CLOCK.curfew - ARROW.from - 5) * 1000;
        } else s.flags.devBirthday = true;
        s.flags.devSwap = true;
        done(s);
        return;
      }
      await alertDialog('開始できません', 'DAY2 まで進められませんでした。もう一度試してください。');
    };
    /**
     * 夜の大きめのイベント（core/nightEvents.ts）の確認：DAY2 の夜、その時刻の窓の始めに、主人公をその部屋に置く。
     * noHost＝順番の言い出し役が誰もいない棟（代わりの人が言い出す）
     */
    const nightCase = async (kind: NightKind, noHost = false) => {
      for (let i = 0; i < 12; i++) {
        const s = useNewDay1(fresh());
        s.phase = 'morning';
        if (!(await autoAdvance(s, 2, 'night', { free: true }))) continue;
        for (const id of NPC_IDS) if (s.actors[id]) s.actors[id].alive = true;
        const npcs = NPC_IDS.filter((id) => s.actors[id].alive);
        const hosts = NIGHT_DATA[kind].hosts as readonly NpcId[];
        const pool = noHost ? npcs.filter((x) => !hosts.includes(x)) : npcs;
        const wing: 'living' | 'prison' = kind === 'petition' ? 'prison' : 'living';
        const members = pool.slice(0, kind === 'petition' ? 3 : 5);
        for (const id of npcs) s.actors[id].house = members.includes(id) ? wing : wing === 'living' ? 'prison' : 'living';
        s.actors.hero.house = wing;
        if (kind === 'radio') { const x = npcs.find((id) => !members.includes(id))!; s.actors[x].alive = false; s.actors[x].eliminatedDay = s.day; }
        const room = nightRoom(kind, wing);
        for (const id of members) placeIn(s, id, room);
        placeIn(s, 'hero', room);
        s.flags[tourKey(wing)] = true;
        saveBirthday(s, { day: 9 });
        // 確認の邪魔にならないよう、その日の会話イベントは済んだことにする（NPC が近づいてこない）
        talkOf(s).plan = { day: s.day, id: '', npc: members[0], done: true };
        s.flags[`arrow:${wing}`] = true; // アロー・ナイトは済んだことにする（1 夜に 1 つなので、こちらが先に来ないように）
        for (const k of Object.keys(s.flags)) if (k.startsWith('big:') || k.startsWith('night')) delete s.flags[k];
        s.phase = 'night';
        s.flags.phaseKey = `${s.day}:night`;
        s.phaseLeft = (CLOCK.curfew - NIGHT[kind].from - 2) * 1000;
        if (!nightPlan(s, kind)) continue;
        s.flags.devNight = kind;
        s.flags.devSwap = true;
        done(s);
        return;
      }
      await alertDialog('開始できません', 'DAY2 の夜まで進められませんでした。もう一度試してください。');
    };
    /**
     * NPC が開く集会（core/gathering.ts）の確認：DAY4 の夜、始まる直前に主人公をリビングに置く。
     * onHero＝主人公が対象。why＝きっかけ。その夜に伝えに来る人は、みんなと少し親しくしてあるので名前まで教える
     */
    const gatherCase = async (why: GatherWhy, onHero: boolean) => {
      for (let i = 0; i < 12; i++) {
        const s = useNewDay1(fresh());
        s.phase = 'morning';
        if (!(await autoAdvance(s, 4, 'night', { free: true, keepHero: true }))) continue;
        const npcs = NPC_IDS.filter((id) => s.actors[id]?.alive), members = npcs.slice(0, 5);
        for (const id of npcs) { s.actors[id].house = members.includes(id) ? 'living' : 'prison'; if (!members.includes(id)) placeHome(s, id); }
        s.actors.hero.house = 'living';
        for (const id of members) placeIn(s, id, 'dining');
        placeIn(s, 'hero', 'dining');
        const c = members[0], target = onHero ? 'hero' as const : members[1], v = members[2], nm = (x: typeof target) => shortName(s, x);
        for (const id of members) addFriend(s, 'hero', id, 25);
        const fact = why === 'siege' ? t('gth.fact.top', { a: nm(target), n: 2 }) : why === 'swap' ? t('gth.fact.swap', { a: nm(target), b: nm(v), c: nm(members[3]) }) : why === 'steal' ? t('gth.fact.steal', { a: nm(target), n: 3 }) : t('gth.fact.broke', { a: nm(target), b: nm(v) });
        for (const k of Object.keys(s.flags)) if (k.startsWith('big:') || k.startsWith('gather:')) delete s.flags[k];
        s.gathering = { held: [], plan: makePlan(s, { kind: why === 'siege' ? 's' : 'g', why, c, t: target, v, fact, motive: 1 }) };
        s.flags[`big:${s.day}`] = 'gathering';
        s.flags[tourKey('living')] = true;
        talkOf(s).plan = { day: s.day, id: '', npc: members[0], done: true };
        s.phase = 'night';
        s.flags.phaseKey = `${s.day}:night`;
        s.phaseLeft = (CLOCK.curfew - GATHER.from - 2) * 1000;
        s.flags.devSwap = true;
        done(s);
        return;
      }
      await alertDialog('開始できません', 'DAY4 の夜まで進められませんでした。もう一度試してください。');
    };
    /**
     * 12-06 の新しい内容の確認用（2026-12-06 本人「開発メニューからも」）。DAY1 は自動対戦で済ませ、DAY2 の指定の時間に、主人公を指定の棟に置く。
     * 主人公の棟は検証用に反対の棟の人と入れ替える。初めての館内の案内は済んだことにする
     */
    const wingDay2 = async (phase: Phase, wing: 'living' | 'prison'): Promise<GameState | null> => {
      for (let i = 0; i < 12; i++) {
        const s = useNewDay1(fresh());
        s.phase = 'morning';
        if (!(await autoAdvance(s, 2, phase, { free: true }))) continue;
        if (s.actors.hero.house !== wing) {
          const swap = NPC_IDS.find((id) => s.actors[id]?.alive && s.actors[id].house === wing);
          if (!swap) continue;
          s.actors[swap].house = s.actors.hero.house;
          s.actors.hero.house = wing;
          if (s.actors[swap].house === 'prison') placeHome(s, swap); else placeIn(s, swap, 'dining');
        }
        s.flags[tourKey(wing)] = true;
        // その時間の始めの処理（全員の置き直し・時計の巻き戻し）を済んだことにして、ここで置いた位置と時刻のまま始める
        s.flags.phaseKey = `${s.day}:${phase}`;
        // 夜は 20:00 から（始めの処理を飛ばすので、残り時間をここで決める）
        if (phase === 'night') s.phaseLeft = (CLOCK.curfew - 20 * 60) * 1000;
        s.flags.devSwap = true;
        return s;
      }
      await alertDialog('開始できません', 'DAY2 まで進められませんでした。もう一度試してください。');
      return null;
    };
    /**
     * リアリティ番組（app/tvshow.ts、2026-12-10）：show＝DAY2 の朝 8:19（昨夜の告白と NPC の本音の見本入り）、
     * conf＝DAY2 の夜 21:05 にすぐ呼ばれる、goukon＝DAY2 の 19:29 にすぐ始まる（セリーヌかランスを生活棟に入れる）
     */
    const tvCase = async (kind: 'show' | 'showPrison' | 'conf' | 'confPrison' | 'goukon') => {
      const wing = kind === 'showPrison' || kind === 'confPrison' ? 'prison' : 'living';
      const keyIn = (x: GameState) => (['npc_19_celine', 'npc_18_lance'] as NpcId[]).some((id) => x.actors[id]?.alive);
      let s: GameState | null = null;
      // 合コンはセリーヌかランスが抽選に入った大会で（入らなければ引き直す）
      for (let i = 0; i < 8; i++) { s = await wingDay2(kind.startsWith('show') ? 'morning' : 'night', wing); if (!s || kind !== 'goukon' || keyIn(s)) break; }
      if (!s) return;
      const tv = tvOf(s);
      const others = NPC_IDS.filter((id) => s.actors[id]?.alive);
      if (kind.startsWith('show')) {
        // 翌朝の言い分（警戒と言われた人が話しかけてくる）も見られるように、同じ棟の人を警戒に入れる
        const mate = others.find((id) => s.actors[id].house === s.actors.hero.house && id !== others[0]);
        tv.conf[s.day - 1] = [{ kind: 'trust', who: others[0] }, ...(mate ? [{ kind: 'wary' as const, who: mate }] : [])];
        // NPC の告白は、本番と同じ決め方（core/tvshow.ts の npcConfessions）
        delete tv.confNpc[s.day - 1];
        // 館のカメラの映像（抜け出しで見つかった夜）と、裏切りの名場面も見られるように（12-10）
        if (kind === 'show') (tv.cam ??= {})[s.day - 1] = [{ kind: 'caught', a: 'hero', b: mate, cam: '03', place: 'fridge' }];
        s.facts.push({ t: s.simTime, day: s.day - 1, phase: 'main', type: 'betrayal', actors: [others[3], others[4]], text: '' });
        s.phaseLeft = (CLOCK.main - (8 * 60 + 19)) * 1000;
        s.flags.devShow = true;
      } else if (kind === 'conf' || kind === 'confPrison') {
        s.phaseLeft = (CLOCK.curfew - (21 * 60 + 5)) * 1000;
        s.flags['arrow:living'] = true;
        s.flags.devConf = true;
      } else {
        const key = (['npc_19_celine', 'npc_18_lance'] as NpcId[]).find((id) => s.actors[id]?.alive);
        if (!key) { await alertDialog('開始できません', `${NPC_BY_ID.npc_19_celine.name}も${NPC_BY_ID.npc_18_lance.name}もいない大会でした。もう一度試してください。`); return; }
        s.actors[key].house = 'living';
        for (const id of others) if (s.actors[id].house === 'living') placeIn(s, id, 'dining');
        placeIn(s, 'hero', 'dining');
        s.phaseLeft = (CLOCK.curfew - (19 * 60 + 29)) * 1000;
        s.flags.devGoukon = true;
      }
      done(s);
    };
    /**
     * 2026-12-16 の色恋と共同生活の出来事（data/life_scenes_1216.json）。DAY2 の午後（夜だけの出来事は夜）、生活棟。
     * 出る人と話の的（needs）を顔ぶれに入れて生活棟に置き、その出来事をその日の出来事にして、主人公を同じ部屋に立たせる（数秒で始まる）
     */
    const pairCase = async (id: string) => {
      const sc = EXTRA_SCENES.pairs.find((x) => x.id === id);
      if (!sc) return;
      const m = sceneMembers(sc);
      const need = [...m, ...(sc.needs ?? [])];
      castForce = [...need, ...POOL_IDS.filter((n) => !need.includes(n))].slice(0, 11);
      genderForce = sc.hero ?? null;
      let s: GameState | null = null;
      // 昼の出来事も夜に始める（開発メニューから昼の始めに置くと場面が始まらなかった。昼の出来事は夜も起きる）
      try { s = await wingDay2('night', 'living'); } finally { castForce = null; genderForce = null; }
      if (!s) return;
      if (sc.hero) { s.hero.gender = sc.hero; setHeroGender(sc.hero); }
      for (const n of need) { s.actors[n as NpcId].alive = true; s.actors[n as NpcId].house = 'living'; }
      // 夜の大きな出来事・その日の困りごとが先に始まらないように
      s.flags['arrow:living'] = true;
      s.flags[`outNight:${s.day}`] = true;
      const room = sc.rooms[0];
      const c = scenesOf(s);
      c.trouble = { day: s.day, npc: m[0], room, done: true, told: true };
      c.staged = { day: s.day, key: `${id}:dev`, id, a: m[0], b: m[1], ...(m.length > 2 ? { members: m } : {}), wing: 'living', room, told: true };
      for (const n of m) placeIn(s, n, room);
      placeIn(s, 'hero', room);
      done(s);
    };
    /** 2026-12-28 の誘いに来る出来事（data/callon.json。app/callon.ts devCall）：DAY2 で、その人が別の所から主人公を誘いに来る */
    const callCase = async (npc: NpcId, id: string, wing: 'living' | 'prison', time?: string, hero?: 'm' | 'f') => {
      castForce = [npc, ...POOL_IDS.filter((n) => n !== npc)].slice(0, 11);
      genderForce = hero ?? null;
      let s: GameState | null = null;
      // DAY1 の自動対戦でその人が脱落したら、もう一度作り直す
      try { for (let i = 0; i < 6 && !s?.actors[npc]?.alive; i++) s = await wingDay2(time === 'am' ? 'morning' : 'night', wing); } finally { castForce = null; genderForce = null; }
      if (!s) return;
      if (hero) { s.hero.gender = hero; setHeroGender(hero); }
      if (s.actors[npc].house !== wing) {
        const swap = NPC_IDS.find((n) => n !== npc && s.actors[n]?.alive && s.actors[n].house === wing)!;
        s.actors[swap].house = s.actors[npc].house;
        s.actors[npc].house = wing;
      }
      s.phaseLeft = ((time === 'am' ? CLOCK.prep - CLOCK.free : CLOCK.curfew - (id === 'meal' ? CLOCK.dinner + 5 : CLOCK.nightwear + 5))) * 1000;
      s.flags[`arrow:${wing}`] = s.flags[`outNight:${s.day}`] = true;
      // 同じ時間のほかの出来事は済んだ事にして、誘いだけを見る
      takeBig(s, 'dev');
      const c = scenesOf(s), other = NPC_IDS.find((n) => n !== npc && s.actors[n]?.alive)!;
      c.trouble = { day: s.day, npc: other, room: 'dining', done: true, told: true };
      c.staged = { day: s.day, key: 'dev', id: 'dev', a: other, b: other, wing, room: 'dining', done: true, told: true };
      dramaOf(s).slotDay = s.day;
      if (!tvOf(s).confCalled.includes(s.day)) tvOf(s).confSkipped.push(s.day);
      for (const k of ['lounge', 'cards', 'prison'] as const) markCircle(s, k);
      for (const k of ['bars', 'curfew', 'pact', 'practice', 'ration']) markPrison(s, k);
      const w = wingPending(s);
      if (w) resolveWing(s, w, null);
      const room = wing === 'prison' ? 'prison_cells' : 'living_hallway';
      placeIn(s, 'hero', room, wing === 'prison' ? { x: 16, y: 11 } : { x: 10, y: 7 });
      placeIn(s, npc, wing === 'prison' ? room : 'dining', wing === 'prison' ? { x: 30, y: 14 } : undefined);
      devCall(s, npc, id);
      done(s);
    };
    /** 2026-12-28 の仲介（app/mediate.ts）：同盟の仲間 med が近くにいて、who に誘いを断られた後（ask）・話がついた後（open）・主人公が who の誘いを断った後（plea） */
    const medCase = async (med: NpcId, who: NpcId, mode: 'ask' | 'open' | 'plea', wing: 'living' | 'prison', lover = false) => {
      castForce = [med, who, ...POOL_IDS.filter((n) => n !== med && n !== who)].slice(0, 11);
      genderForce = lover ? (NPC_BY_ID[med].gender === 'm' ? 'f' : 'm') : null;
      let s: GameState | null = null;
      try { for (let i = 0; i < 30 && !(s?.actors[med]?.alive && s.actors[who]?.alive); i++) s = await wingDay2('night', wing); } finally { castForce = null; genderForce = null; }
      if (!s) return;
      for (const n of [med, who]) if (s.actors[n].house !== wing) {
        const swap = NPC_IDS.find((x) => x !== med && x !== who && s!.actors[x]?.alive && s!.actors[x].house === wing);
        if (swap) s.actors[swap].house = s.actors[n].house;
        s.actors[n].house = wing;
      }
      s.phaseLeft = (CLOCK.curfew - CLOCK.nightwear - 5) * 1000;
      s.flags[`arrow:${wing}`] = s.flags[`outNight:${s.day}`] = true;
      takeBig(s, 'dev');
      const c = scenesOf(s), other = NPC_IDS.find((n) => n !== med && n !== who && s!.actors[n]?.alive)!;
      c.trouble = { day: s.day, npc: other, room: 'dining', done: true, told: true };
      c.staged = { day: s.day, key: 'dev', id: 'dev', a: other, b: other, wing, room: 'dining', done: true, told: true };
      dramaOf(s).slotDay = s.day;
      if (!tvOf(s).confCalled.includes(s.day)) tvOf(s).confSkipped.push(s.day);
      for (const k of ['lounge', 'cards', 'prison'] as const) markCircle(s, k);
      for (const k of ['bars', 'curfew', 'pact', 'practice', 'ration']) markPrison(s, k);
      const w = wingPending(s);
      if (w) resolveWing(s, w, null);
      callOf(s).next = s.simTime + 9e8;
      // 自動対戦の間に 3 人が組んでいる事があるので、ほどいてから始める
      for (const n of ['hero', med, who] as const) if (allianceOf(s, n)) leaveAlliance(s, n, 'leave');
      if (lover) { addFriend(s, 'hero', med, 100); Object.assign(loverStore(s), { id: med, day: s.day }); } else if (!sameAlliance(s, 'hero', med)) joinAlliance(s, 'hero', med);
      Object.assign(rel(s, who, med), { trust: 62, like: 45, hostility: 0, wary: 10 });
      Object.assign(rel(s, med, who), { trust: 55, like: 40, hostility: 0, wary: 10 });
      const prison = wing === 'prison', room = prison ? 'prison_cells' : 'living_hallway';
      placeIn(s, 'hero', room, prison ? { x: 16, y: 11 } : { x: 10, y: 7 });
      placeIn(s, med, room, prison ? { x: 19, y: 11 } : { x: 13, y: 7 });
      placeIn(s, who, prison ? room : 'dining', prison ? { x: 30, y: 14 } : undefined);
      const m = medOf(s);
      m.asked = 0; m.cur = undefined;
      if (mode === 'ask') m.refused = [{ who, day: s.day, kind: 'ally' }];
      else if (mode === 'open') { m.open = [{ who, med, kind: 'ally', day: s.day, score: 0.4, boast: BOAST.includes(med) }]; placeIn(s, who, room, prison ? { x: 14, y: 11 } : { x: 8, y: 7 }); }
      else devPlea(s, med, who);
      done(s);
    };
    /** 2026-12-28 の確率で起きる出来事（core/chanceEvents.ts）：DAY2〜4 のその時間帯で、すぐ起きる */
    const chanceCase = async (id: ChanceId) => {
      const d = chanceDef(id), wing = d.wing === 'prison' ? 'prison' : 'living';
      castForce = [...POOL_IDS].sort(() => Math.random() - 0.5).slice(0, 11);
      let s: GameState | null = null;
      try { s = await wingDay2(d.phase, wing); } finally { castForce = null; }
      if (!s) return;
      s.phaseLeft = 0;
      s.phaseLeft = (clockMinutes(s) - d.at[0] - 2) * 1000; // 残り 0 の時刻＝その時間帯の終わり
      s.flags[`arrow:${wing}`] = s.flags[`outNight:${s.day}`] = true;
      takeBig(s, 'dev');
      const c = scenesOf(s), other = NPC_IDS.find((n) => s.actors[n]?.alive)!;
      c.trouble = { day: s.day, npc: other, room: 'dining', done: true, told: true };
      c.staged = { day: s.day, key: 'dev', id: 'dev', a: other, b: other, wing, room: 'dining', done: true, told: true };
      dramaOf(s).slotDay = s.day;
      if (!tvOf(s).confCalled.includes(s.day)) tvOf(s).confSkipped.push(s.day);
      for (const k of ['lounge', 'cards', 'prison'] as const) markCircle(s, k);
      for (const k of ['bars', 'curfew', 'pact', 'practice', 'ration']) markPrison(s, k);
      const w = wingPending(s);
      if (w) resolveWing(s, w, null);
      const alive = NPC_IDS.filter((n) => s.actors[n]?.alive && s.actors[n].house === wing);
      // 奈落棟は人が少ないので、足りなければ 1 人移す
      if (alive.length < d.min) { const n = NPC_IDS.find((x) => s.actors[x]?.alive && s.actors[x].house !== wing)!; s.actors[n].house = wing; placeIn(s, n, wing === 'prison' ? 'prison_cells' : 'dining'); }
      placeIn(s, 'hero', wing === 'prison' ? 'prison_cells' : 'living_hallway', wing === 'prison' ? { x: 16, y: 11 } : { x: 10, y: 7 });
      callOf(s).n = 99;
      devChance(s, id);
      done(s);
    };
    /** 2026-12-23 の揉め事と良い出来事（data/drama_1223.json。app/drama.ts devDrama）：DAY2 の夜、その場面をすぐ始める */
    const dramaCase = async (id: string, wing: 'living' | 'prison', pick = 0) => {
      const { sc, need } = dramaCast(id, pick);
      castForce = [...need, ...POOL_IDS.filter((n) => !need.includes(n))].slice(0, 11);
      genderForce = sc.when?.hero ?? null;
      let s: GameState | null = null;
      try { s = await wingDay2('night', wing); } finally { castForce = null; genderForce = null; }
      if (!s) return;
      if (sc.when?.hero) { s.hero.gender = sc.when.hero; setHeroGender(sc.when.hero); }
      if (sc.time === 'wear') s.phaseLeft = (CLOCK.curfew - (CLOCK.nightwear + 30)) * 1000;
      s.flags[`arrow:${wing}`] = true;
      s.flags[`outNight:${s.day}`] = true;
      const c = scenesOf(s);
      c.trouble = { day: s.day, npc: need[0], room: 'dining', done: true, told: true };
      c.staged = { day: s.day, key: 'dev', id: 'dev', a: need[0], b: need[0], wing, room: 'dining', done: true, told: true };
      devDrama(s, id, pick);
      done(s);
    };
    /** 夜の部屋着（v0.152.0 の歩く小さい絵）：DAY2 の夜、生活棟のリビングと食堂に全員を集める。half＝21:05、浴びた人の半分だけ部屋着／all＝21:40、全員部屋着 */
    const nightWearCase = async (kind: 'half' | 'all') => {
      const s = await wingDay2('night', 'living');
      if (!s) return;
      const members = NPC_IDS.filter((id) => s.actors[id]?.alive && s.actors[id].house === 'living');
      members.forEach((id, i) => { if (kind === 'all' || i % 2 === 0) s.flags[`bathed:${s.day}:${id}`] = 1; placeIn(s, id, 'dining'); });
      placeIn(s, 'hero', 'dining');
      // アロー・ナイトなどが先に始まって服が見えにくくならないように（その夜の大きな出来事は済んだことにする）
      s.flags['arrow:living'] = true;
      s.phaseLeft = (CLOCK.curfew - (kind === 'all' ? 21 * 60 + 40 : 21 * 60 + 5)) * 1000;
      done(s);
    };
    /** 奈落棟の共同牢（v0.152.0 の実機指摘の直し：壁・ベッド・名札・卓の遊びの「やめる」・水回りで話しかけない）。DAY2 の夜の始め、自分の房の前から（棟の時間はすぐ奈落マッチの集合になるので夜にする） */
    const prisonCellsCase = async () => {
      const s = await wingDay2('night', 'prison');
      if (!s) return;
      moveToHouses(s);
      done(s);
    };
    /**
     * 異性の個室のノック（v0.152.0）：主人公は男性にして、同じ棟の女性 1 人が女性用トイレの個室にこもるところから。
     * 主人公は前室に立つ。女性用の部屋に入り（「それでも入る」）、使用中の個室の扉の前に立つと行動ボタンが「ノック」になる
     */
    const toiletRoomOf = (wing: 'living' | 'prison') => (wing === 'prison' ? 'prison_toilet_female' : 'toilet_female');
    const knockCase = async (wing: 'living' | 'prison') => {
      const s = await wingDay2('night', wing);
      if (!s) return;
      moveToHouses(s);
      s.hero.gender = 'm';
      setHeroGender('m');
      const v = NPC_IDS.find((id) => s.actors[id]?.alive && s.actors[id].house === wing && NPC_BY_ID[id].gender === 'f')
        ?? NPC_IDS.find((id) => s.actors[id]?.alive && NPC_BY_ID[id].gender === 'f' && s.actors[id].house !== 'prison');
      if (!v) { await alertDialog('開始できません', '女性の参加者が残っていない大会でした。もう一度試してください。'); return; }
      s.actors[v].house = wing;
      // 敗退者をめぐる当夜の出来事は済んだことにする（夜の始めに流れて、ノックの前に時間が進まないように）
      s.flags[`outNight:${s.day}`] = true;
      // NPC どうしの小さな場面に相手が呼ばれて、トイレから連れ出されないように（その日の場面は済んだことにする）
      scenesOf(s).staged = { day: s.day, done: true, key: 'dev', id: 'dev', a: v, b: v, wing, room: toiletRoomOf(wing) };
      // その日のシャワー・トイレの出来事は済んだことにする（ノックとは別の出来事が先に起きないように）
      s.flags[`wash:toilet:${s.day}`] = true; s.flags[`wash:shower:${s.day}`] = true;
      const toilet = toiletRoomOf(wing);
      placeIn(s, v, toilet);
      const a = s.actors[v];
      a.path = []; a.route = []; a.step = undefined; a.busyUntil = 0;
      a.goal = { kind: 'goto', room: toilet, note: 'toilet', until: s.simTime + 60_000 };
      placeIn(s, 'hero', wing === 'prison' ? 'prison_toilet' : 'toilet_vestibule');
      done(s);
    };
    /**
     * 夜の部屋着の直し（v0.156.0、PR #321）：クロエ（npc_05_shiraishi）の B と ダニー（npc_07_tachibana）の A。
     * 服は日と人で決まり（ui/art.ts の nightPatternOf）、DAY2 の夜はちょうどクロエ＝B・ダニー＝A。2 人とも生活棟に入れ、21:40 の食堂に全員部屋着で集める
     */
    const nightFixCase = async () => {
      const pair = ['npc_05_shiraishi', 'npc_07_tachibana'] as NpcId[];
      for (let i = 0; i < 8; i++) {
        const s = await wingDay2('night', 'living');
        if (!s) return;
        if (!pair.every((id) => s.actors[id]?.alive)) continue;
        for (const id of pair) s.actors[id].house = 'living';
        const members = NPC_IDS.filter((id) => s.actors[id]?.alive && s.actors[id].house === 'living');
        for (const id of members) { s.flags[`bathed:${s.day}:${id}`] = 1; placeIn(s, id, 'dining'); }
        placeIn(s, 'hero', 'dining');
        s.flags['arrow:living'] = true;
        s.phaseLeft = (CLOCK.curfew - (21 * 60 + 40)) * 1000;
        done(s);
        return;
      }
      await alertDialog('開始できません', `${pair.map((id) => NPC_BY_ID[id].short).join('と')}が DAY2 の夜まで残る大会が作れませんでした。もう一度試してください。`);
    };
    /**
     * 奈落棟の水回りの扉と名札（v0.156.0、PR #322）。DAY2 の夜の始め。
     * cells＝共同牢のシャワー室の扉の前（下の壁ぎわが歩けるようになった所・扉のまわりの継ぎ当て・名札）／shower・toilet＝前室の中（前室の扉・個室の引き戸）
     */
    const prisonWashCase = async (where: 'cells' | 'shower' | 'toilet') => {
      const s = await wingDay2('night', 'prison');
      if (!s) return;
      moveToHouses(s);
      // その日のシャワー・トイレの出来事と NPC どうしの小さな場面は済んだことにする（扉や名札を落ち着いて見られるように）
      s.flags[`wash:toilet:${s.day}`] = true; s.flags[`wash:shower:${s.day}`] = true;
      s.flags[`outNight:${s.day}`] = true;
      if (where === 'cells') placeIn(s, 'hero', 'prison_cells', { x: 32, y: 14 });
      else placeIn(s, 'hero', where === 'shower' ? 'prison_shower' : 'prison_toilet');
      done(s);
    };
    /** 主人公選び（v0.156.0、PR #319）：製品版の鍵を「見る」にして、参加者登録の画面を開く。選んだら本編と同じくオープニングから */
    const registerCase = async () => {
      setDevLocks(true);
      render();
      const opt = await newGameScreen();
      if (!opt) return;
      const s = useNewDay1(newGame({ gender: opt.gender, name: opt.name, difficulty: opt.difficulty, castMode: 'random', locked: castLockedNow() }));
      s.flags.heroJob = opt.job;
      done(s);
    };
    /**
     * ダニーの個室の夜（v0.157.0、PR #324：一枚絵のパジャマを紺のストライプに）。DAY2 の消灯後、生活棟の廊下のダニーの扉の前から。
     * 右下の「ノック」 → 最後の夜の話（一枚絵）。それより前の夜の話は済んだことにし、友好度は最後の話に足りるだけ上げる
     */
    const dannyNightCase = async () => {
      const dn = 'npc_07_tachibana' as NpcId;
      for (let i = 0; i < 8; i++) {
        const s = await wingDay2('night', 'living');
        if (!s) return;
        if (!s.actors[dn]?.alive) continue;
        s.actors[dn].house = 'living';
        // 親しかった人が脱落した夜は「一人でいたい」と断られることがある。その大会は作り直す
        if (nightMood(s, dn)?.kind === 'grief') continue;
        const stories = nightLines(dn).stories;
        const last = stories[stories.length - 1];
        for (const x of stories.slice(0, -1)) if (!s.seen.includes(x.id)) s.seen.push(x.id);
        s.friend = { ...(s.friend ?? {}), [dn]: Math.max(last.min + 5, friendOf(s, dn)) };
        // 消灯の始めの処理（全員を部屋へ・お知らせ・抜け出しの誘い）は済んだことにして、ここで置いた位置から
        s.phase = 'curfew';
        s.flags.phaseKey = `${s.day}:curfew`;
        if (!s.seen.includes(`curfew@${s.day}`)) s.seen.push(`curfew@${s.day}`);
        s.phaseLeft = phaseDuration('curfew');
        s.flags[`outNight:${s.day}`] = true;
        s.flags['arrow:living'] = true;
        scenesOf(s).staged = { day: s.day, done: true, key: 'dev', id: 'dev', a: dn, b: dn, wing: 'living', room: homeOf(s, dn) };
        for (const id of NPC_IDS) {
          const a = s.actors[id];
          if (!a?.alive) continue;
          a.goal = undefined; a.path = []; a.route = []; a.step = undefined;
          placeHome(s, id);
        }
        const room = homeOf(s, dn);
        const door = ROOMS.living_hallway?.doors.find((d) => d.to === room);
        if (!door) { await alertDialog('開始できません', `${NPC_BY_ID[dn].short}の部屋の扉が廊下に見つかりませんでした。`); return; }
        // 扉の手前の床に、扉の方を向いて立たせる（右下の行動ボタンが「ノック」になる）
        placeIn(s, 'hero', 'living_hallway', door.tiles[0]);
        s.actors.hero.pos.dir = door.dir;
        done(s);
        toast(`右下の「ノック」で${NPC_BY_ID[dn].short}の部屋の扉を叩けます`, 'info', 5000);
        return;
      }
      await alertDialog('開始できません', `${NPC_BY_ID.npc_07_tachibana.short}が DAY2 の夜まで残る大会が作れませんでした。もう一度試してください。`);
    };
    /** 水漏れの夜（app/leakNight.ts）：消灯の始まりから。close＝同性の全員と打ち解けている／他人のまま（断られやすい） */
    const leakCase = async (close: boolean) => {
      const s = await wingDay2('night', 'living');
      if (!s) return;
      s.phase = 'curfew';
      s.phaseLeft = phaseDuration('curfew');
      s.flags[`outNight:${s.day}`] = true;
      delete lifeOf(s).leak;
      chanceOf(s).today = { day: s.day, id: 'leak' };
      for (const n of leakHosts(s)) s.friend = { ...(s.friend ?? {}), [n]: close ? 55 : 0 };
      if (!leakPossible(s)) { await alertDialog('開始できません', '生活棟に同性の参加者がいない大会でした。もう一度試してください。'); return; }
      done(s);
    };
    /** 参加者のカスタマイズ（v0.157.0、PR #326）：製品版の鍵を外して参加者登録を開く（2 画面目に「おまかせ／自分で選ぶ」）。選んだ顔ぶれでオープニングから */
    const castCase = async () => {
      const prev = devLocks();
      setDevLocks(false);
      const opt = await newGameScreen();
      setDevLocks(prev);
      render();
      if (!opt) return;
      const s = useNewDay1(newGame({ gender: opt.gender, name: opt.name, difficulty: opt.difficulty, castMode: 'random', locked: castLockedNow(), cast: opt.cast }));
      s.flags.heroJob = opt.job;
      done(s);
    };
    /**
     * はじめから（2026-12-09 本人：タイトルを「現在メンテナンス中」にした間の試遊の入口。メニューのいちばん下）。
     * タイトルの「はじめから」と同じ流れ：参加者登録（鍵は今の設定のまま）→ 顔ぶれは抽選（自分で選んだ時はその顔ぶれ）→ オープニングから
     */
    const newGameCase = async () => {
      if (hasSave() && !(await confirmDialog(t('title.newConfirmTitle'), t('title.newConfirm'), { ok: t('title.new'), cancel: t('common.cancel'), danger: true }))) return;
      const opt = await newGameScreen();
      if (!opt) return;
      deleteSave();
      const s = useNewDay1(newGame({ gender: opt.gender, name: opt.name, difficulty: opt.difficulty, castMode: 'random', locked: castLockedNow(), cast: opt.cast }));
      s.flags.heroJob = opt.job;
      done(s);
    };
    /**
     * メンバーを選んで はじめから（2026-12-10 本人「初めからの下に初期のメンバーを自由に選んで初めからできるシステム」）。
     * 先に 11 人を選び（前回選んだ顔ぶれを端末に覚えて最初から並べる）、そのあとは「はじめから」と同じ流れ。
     * 登録画面の「参加者」の選択より、ここで選んだ顔ぶれを優先する
     */
    const pickCastNewGameCase = async () => {
      const saved = (() => { try { return localStorage.getItem('fc.devPickCast')?.split(',').filter((id) => POOL_IDS.includes(id as NpcId)) ?? null; } catch { return null; } })();
      const cast = await castPickScreen(saved?.length ? saved : undefined);
      if (!cast) return;
      try { localStorage.setItem('fc.devPickCast', cast.join(',')); } catch { /* 保存できない端末 */ }
      if (hasSave() && !(await confirmDialog(t('title.newConfirmTitle'), t('title.newConfirm'), { ok: t('title.new'), cancel: t('common.cancel'), danger: true }))) return;
      const opt = await newGameScreen({ hideCast: true });
      if (!opt) return;
      deleteSave();
      const s = useNewDay1(newGame({ gender: opt.gender, name: opt.name, difficulty: opt.difficulty, castMode: 'random', locked: castLockedNow(), cast }));
      s.flags.heroJob = opt.job;
      done(s);
    };
    /** 図鑑を全部見た扱いで開く（印は保存しない。閉じたら元の印に戻す） */
    const zukanAllCase = async (open?: NpcId) => {
      const prev = G.meta.zukan;
      G.meta.zukan = [...zukanAllKeys(), ...POOL_IDS.flatMap((n) => NIGHT_PATTERNS.map((p) => `wear:${n}:${p}`))];
      try { await zukanScreen(open); } finally { G.meta.zukan = prev; }
    };
    /**
     * ゲームホールの待機（v0.158.1、PR #329：会話の画面の上に雑談の話題を重ねるとアップ絵が左右に 2 枚出た）。
     * DAY1 のアセンブルパズルは CPU で済ませ、順位の発表の後の暗転から（全員ホールの輪、11:30）。近くの人に話しかけ「話をする」→「雑談」
     */
    const hallWaitCase = () => {
      const s = useNewDay1(fresh());
      s.phase = 'morning';
      s.flags.phaseKey = '1:morning';
      s.seen.push('S00', 'S01A');
      startMorning(s);
      runToEnd(s, assemblySlot(s));
      finishAssembly(s);
      s.flags.hallWait = s.day;
      done(s);
    };
    /** DAY1 アセンブルパズルから（自己紹介の後。パズル → 順位の発表 → ゲームホールの待機） */
    const asmCase = () => { const x = useNewDay1(fresh()); x.flags.openingDone = true; x.phase = 'morning'; done(x); };
    /** ショップを製品版の鍵ありで開く（鍵を「見ない」にしていると全部持っている扱いになるため） */
    const shopCase = async (focus?: ProductId) => {
      const prev = devLocks();
      setDevLocks(true);
      try { await shopScreen(focus); } finally { setDevLocks(prev); render(); }
    };
    // 2026-12-02 本人「DAY1・2・3 のクラウン・マッチと奈落マッチが試遊できればいい」でメニューから外した検証用。必要になったら render に戻す
    void [asmCase, shopCase, castCase, castPickScreen, dannyNightCase, nightFixCase, prisonWashCase, registerCase, nightWearCase, prisonCellsCase, knockCase, startAt, heistPractice, heistAt, protoAt, outbreakAt, contrabandPractice, day3Practice, finalCase, medalCase, startIn, legacyCase, giveBgClues, talkCase, bondsCase, testMatch, unIntroduce, protoState, isPrivateRoom, isRetired, ROOM_IDS, CATALOG, isImplemented, saveMeta, TALK_PROTO, strategyEnabled, recOf, openLock, runToEnd, choose, toast];
    const tag = (kind: '正式' | '仮') => h('span', { class: `tag dev-${kind === '正式' ? 'ok' : 'temp'}` }, kind);
    const row = (...items: (HTMLElement | null)[]) => h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;align-items:center' }, ...items);
    const b = (label: string, fn: () => void) => button(label, fn, { small: true });
    const sec = (title: string, note: string, ...children: (HTMLElement | null)[]) =>
      h('details', { class: 'dev-sec', open: true }, h('summary', null, h('b', { class: 'gold' }, title), ' ', h('span', { class: 'dim small' }, note)), h('div', { class: 'col', style: 'gap:8px;padding:8px 0 4px 8px' }, ...children));
    const prisonRow = (d: 1 | 2 | 3) => row(tag('仮'), h('small', { class: 'dim' }, `DAY${d} 奈落マッチ`), ...PLAY_PRISON[d].map((id) => b(`${id.toUpperCase()} ${engineOf(id).name}`, () => void prisonAt(d, id))));
    /**
     * つづきから（2026-12-11）：タイトルが「メンテナンス中」の間は、人の端末のタイトルに「つづきから」が出ない。
     * 試遊は開発者メニューから始めるので、途中で閉じた・新しい版で読み直した時は、ここから同じセーブを開く
     */
    const saved = (() => { try { return loadGame(); } catch { return null; } })();
    const continueCase = async () => {
      const l = loadGame();
      if (!l) { await alertDialog(t('title.loadFailTitle'), t('title.loadFail')); render(); return; }
      if (l.fromBackup) await alertDialog(t('title.backupTitle'), t('title.backup'));
      done(l.state);
    };
    const continueSec = () => {
      if (!saved) return null;
      const st = saved.state;
      const when = new Date(saved.savedAt);
      const at = `${when.getMonth() + 1}/${when.getDate()} ${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;
      const where = st.phase === 'ending' ? '結末' : `DAY${st.day}・${t(`phase.${st.phase}`)}`;
      // セーブだけ消す（2026-12-14 本人「何回も最初から・一部だけ試遊をよくやるので、どこかにデータ削除を」）。
      // 試遊のたびに使うので確認は軽く、2 回押し（1 回目で「もう一度押すと消えます」に変わり、3 秒で戻る）。
      // 図鑑・設定などは残す（全部消すのはタイトルの歯車の「データを削除」）。消したら読み込み直して、この開発者メニューへ戻る
      let armed = 0;
      const wipe = button('セーブだけ消す', () => {
        if (!armed) {
          wipe.textContent = 'もう一度押すと消えます';
          armed = window.setTimeout(() => { armed = 0; wipe.textContent = 'セーブだけ消す'; }, 3000);
          return;
        }
        window.clearTimeout(armed);
        freezeSave();
        deleteSave();
        try { sessionStorage.setItem('fc_dev_reopen', '1'); } catch { /* 戻れなくてもタイトルから入れる */ }
        location.reload();
      }, { small: true, kind: 'danger', cls: 'dev-wipe-save' });
      return sec('【つづきから】', '途中で閉じた大会の続き（タイトルがメンテナンス中の間はここから）',
        row(tag('正式'), button(`つづきから（${st.hero.name}・${where}）`, () => void continueCase(), { kind: 'primary', cls: 'dev-continue' }), wipe, h('small', { class: 'dim' }, `保存 ${at}。下のボタンはどれも新しい大会を作り直し、このセーブを上書きします。つづきからで落ちる時は「セーブだけ消す」`)));
    };
    const render = () => {
      clear(body);
      body.append(
        ...(saved ? [continueSec()!] : []),
        h('div', { class: 'note-box' }, '開発版だけの試遊メニューです（製品版には含まれません）。どのボタンも新しい大会を作り直し、その競技のルール説明から始まります（前の日は自動対戦で済ませます）。奈落マッチは主人公を奈落棟に入れて始めます。印：', tag('正式'), ' 採用済み ', tag('仮'), ' 試作（数値や構成が未確定）'),
        // 12-07 未明の公開分（v0.159.3：PR #336 話しかけ・雑談の台詞を時刻と場面に・PR #337 図鑑の札「能力値」「イベント」・PR #338 インサイトの全画面のチャットで落ちる件）をすぐ確かめる入口。
        // v0.159.0 の入口（部屋着の印：DAY2 21:40 の食堂）は void の列に残した
        sec('【v0.159.3 の確認】', 'インサイトの全画面のチャット・ホール待機の雑談の台詞・図鑑の札（能力値・イベント）',
          row(h('small', { class: 'dim' }, 'インサイトの全画面のチャット'),
            b('練習卓で（相談に入ると全画面のチャットが開く。しばらく開いたまま、×で戻る）', () => { devOpenCinChatFull(); void cinPractice(); }),
            b('本番の会場から（受付のくじ → 相談に入ると全画面）', () => { devOpenCinChatFull(); void mainAt(1, 'cin'); })),
          row(h('small', { class: 'dim' }, 'ホール待機の雑談'), b('DAY1 ゲームホールの待機から（11:30。近くの人に話しかけ「話をする」→「雑談」。朝ごはん・館の暮らし・前日の話が出ない）', () => hallWaitCase())),
          row(h('small', { class: 'dim' }, '図鑑の人物画面'),
            b(`${NPC_BY_ID.npc_11_kisaragi.short}（今の印のまま。能力値から開く・見ていないイベントは種類も ？）`, () => void zukanScreen('npc_11_kisaragi')),
            b(`${NPC_BY_ID.npc_03_kurose.short}（全部見た扱い）`, () => void zukanAllCase('npc_03_kurose')),
            b('図鑑の一覧から（全部見た扱い）', () => void zukanAllCase()))),
        sec('【DAY1】', '12 人。クラウン・マッチは新クラウン・インサイト（試作）',
          row(tag('仮'), h('small', { class: 'dim' }, 'クラウン・マッチ'), b('新クラウン・インサイト（受付のくじから）', () => void mainAt(1, 'cin')), b('練習卓で（会場なし）', () => void cinPractice())),
          row(tag('正式'), h('small', { class: 'dim' }, '本編の流れ'), b('オープニングから', () => { const x = unIntroduce(useNewDay1(fresh())); delete x.flags.openingDone; delete x.flags.heroMotive; done(x); }), b('開会式から', () => { const x = unIntroduce(useNewDay1(fresh())); x.flags.openingDone = true; done(x); }),
            // 自己紹介の後から：アセンブルパズル → ゲームホールで 30 分の待機 → 新クラウン・インサイト（2026-12-03）
            b('DAY1 アセンブルパズルから', () => { const x = useNewDay1(fresh()); x.flags.openingDone = true; x.phase = 'morning'; done(x); }),
            // 主人公の性別（オープニングの部屋・招待状、職業の呼び名などが変わる。2026-12-04）
            b(`主人公：${devGender() === 'f' ? '女性' : '男性'}`, () => { try { localStorage.setItem('fc.devGender', devGender() === 'f' ? 'm' : 'f'); } catch { /* 保存できない端末 */ } render(); }),
            b(`職業：${(() => { const d = HERO_JOBS.find((x) => x.id === devJob()); return d ? jobText(d, 'short', devGender()) : '未設定'; })()}`, () => { nextDevJob(); render(); }),
            // 製品版の鍵の見え方（参加者登録の職業・ショップ）を開発版で確かめる（2026-12-04）
            b(`製品版の鍵：${devLocks() ? '見る' : '見ない'}`, () => { setDevLocks(!devLocks()); render(); }),
            // 初回ロックの 7 人（core/castUnlock.ts、2026-12-16、12-18 にマイク・フェリックスを足した）。解放の記録を一度に入れる／消す（図鑑・抽選の見え方の確認用）
            b(`初回ロックの${FIRST_LOCKED_IDS.length}人：${lockedCast(G.meta.castUnlocked).length ? `ロック中 ${lockedCast(G.meta.castUnlocked).length}人` : '全員解放'}`, () => {
              const second = (G.meta.castUnlocked ?? []).filter((id) => isSecondCast(id));
              G.meta.castUnlocked = lockedCast(G.meta.castUnlocked).length ? [...FIRST_LOCKED_IDS, ...second] : second;
              saveMeta(G.meta); render();
            }),
            // 2 周目の 4 人（2026-12-23）。解放すると、次の「はじめから」に必ず出る。戻すと優勝の記録も消して、解放の流れを確かめ直せる
            b(`2周目の4人：${lockedSecond(G.meta.castUnlocked).length ? `ロック中 ${lockedSecond(G.meta.castUnlocked).length}人` : '全員解放'}`, () => {
              const first = (G.meta.castUnlocked ?? []).filter((id) => !isSecondCast(id));
              const open = lockedSecond(G.meta.castUnlocked).length > 0;
              G.meta.castUnlocked = open ? [...first, ...SECOND_IDS] : first;
              G.meta.castDue = open ? [...SECOND_IDS] : [];
              if (!open) G.meta.wins = {};
              saveMeta(G.meta); render();
            }),
            // 遊べる日の上限（config/playLimit.ts、2026-12-10 本人。12-11 に DAY3 まで）。本編の流れのまま先の日へ進めて確かめる時だけ外す
            ...(PLAY_LIMIT_LAST_DAY === null ? [] : [b(`DAY${PLAY_LIMIT_LAST_DAY + 1}以降の制限：${devDayLimitOff() ? '外す' : 'かける'}`, () => { setDevDayLimitOff(!devDayLimitOff()); render(); })])),
          // 初めて棟に入った時の館内の案内（2026-12-03）。クラウン・マッチは自動対戦で済ませ、14:30 のゲームホールから歩き出す
          row(tag('正式'), h('small', { class: 'dim' }, 'クラウン・マッチの後'), b('生活棟へ（初めての案内）', () => void houseAt('living')), b('奈落棟へ（初めての案内）', () => void houseAt('prison'))),
          prisonRow(1),
          // 確認の台本（scripts/check-*.cjs）が使う入口。DAY1 の朝、生活棟の廊下から（2026-12-03 戻した）
          row(h('small', { class: 'dim' }, '館内から（確認用）'), b('生活棟 廊下', () => startIn('living_hallway')))),
        sec('【DAY2】', '11 人（DAY1 は自動対戦）。探索・感染・議論・匿名投票の新版',
          row(h('span',{class:'pill'},'試遊'), h('small', { class: 'dim' }, 'クラウン・マッチ'), b('ロックダウン・アーク新（本編・会議なしの追いかけっこ／受付から）', () => void mainAt(2, 'ark')), b('ロックダウン・アーク 旧（会議あり・古いセーブ用／受付から）', () => void mainAt(2, 'ark', { arkChase: false })), b('ARK 内装ラフ7室を見る', () => void import('../ui/games/arkartgallery').then(m => m.openArkArtGallery())), b('ARK 新しい会議の試作（1議題）', () => void import('../ui/games/arkcouncilpreview').then(m => m.openArkCouncilPreview()))),
          prisonRow(2)),
        sec('【DAY3】', '10 人（DAY1・2 は自動対戦）',
          row(tag('正式'), h('small', { class: 'dim' }, 'クラウン・マッチ'), b('クラウン・ゲート', () => void mainAt(3, 'cg'))),
          // 遊べる日の上限の確認（scripts/check-play-limit.cjs）：DAY3 の夜、生活棟から。消灯の後に眠ると「現在はここまでです」
          row(h('small', { class: 'dim' }, '確認用'), b('DAY3 の夜（生活棟）', () => void startAt(3, 'night', 'living', undefined, true))),
          // 通しの確認（2026-12-21）：DAY3 の朝の番組 → 合流 → ゲートを本編の流れのまま（前の日は自動対戦）
          row(h('small', { class: 'dim' }, '本編の流れ'), b('DAY3 の朝から（生活棟）', () => void startAt(3, 'morning', 'living', undefined, true)), b('DAY3 の朝から（奈落棟）', () => void startAt(3, 'morning', 'prison', undefined, true))),
          prisonRow(3)),
        sec('【生活イベント】', 'アロー・ナイト（仮）・誕生日会・番組・12-16 の出来事。DAY2、数秒で始まる',
          row(tag('仮'), b('生活棟 4：4（ボード版）', () => void arrowCase('living44')), b('生活棟 5：3（1 人が見物）', () => void arrowCase('living53')), b('生活棟 ボードの持ち主なし（代わりの人が司会）', () => void arrowCase('livingNoEmily')), b('奈落棟 2：2（手作り版）', () => void arrowCase('prisonHand'))),
          row(tag('仮'), h('small', { class: 'dim' }, '誕生日会'), b('持ちかけから（DAY2 午後）', () => void birthdayCase('ask')), b('言い出し役 4 人がいない棟', () => void birthdayCase('noOrg')), b('夜の会から', () => void birthdayCase('party'))),
          row(tag('仮'), h('small', { class: 'dim' }, '番組'), b('朝の番組（生活棟）', () => void tvCase('show')), b('朝の番組（奈落棟）', () => void tvCase('showPrison')), b('告白部屋（夜）', () => void tvCase('conf')), b('告白部屋（奈落棟）', () => void tvCase('confPrison')), b('合コンの夜（夕食）', () => void tvCase('goukon'))),
          // 2026-12-16 の色恋と共同生活の出来事。◀ ▶ で選んで「始める」
          (() => {
            const list = EXTRA_SCENES.pairs;
            const sc = list[((pairPick % list.length) + list.length) % list.length];
            const who = sceneMembers(sc).map((n) => NPC_BY_ID[n].short).join('・');
            return row(tag('仮'), h('small', { class: 'dim' }, `出来事 ${((pairPick % list.length) + list.length) % list.length + 1}/${list.length}`),
              b('◀', () => { pairPick--; render(); }),
              b(`${sc.title ?? sc.id}（${who}${sc.hero ? `・主人公${sc.hero === 'm' ? '男' : '女'}` : ''}${sc.night ? '・夜' : ''}）を始める`, () => void pairCase(sc.id)),
              b('▶', () => { pairPick++; render(); }));
          })(),
          // 2026-12-23 の揉め事と良い出来事。◀ ▶ で選び、棟を選んで始める
          (() => {
            const n = DRAMA_SCENES.length, i = ((dramaPick % n) + n) % n, sc = DRAMA_SCENES[i];
            const go = (w: 'living' | 'prison') => b(`${sc.id} ${sc.title}${sc.when?.hero ? `（主人公${sc.when.hero === 'm' ? '男' : '女'}）` : ''}${w === 'prison' ? '・奈落棟' : ''}を始める`, () => void dramaCase(sc.id, w));
            return row(tag('仮'), h('small', { class: 'dim' }, `揉め事と良い出来事 ${i + 1}/${n}`), b('◀', () => { dramaPick--; render(); }),
              ...(sc.kind === 'visit' || sc.rooms.L ? [go('living')] : []), ...(sc.rooms.P ? [go('prison')] : []), b('▶', () => { dramaPick++; render(); }));
          })(),
          // 2026-12-28 の誘いに来る出来事。◀ ▶ で人と場面を選ぶ
          (() => {
            const n = CALL_LIST.length, i = ((callPick % n) + n) % n, c = CALL_LIST[i];
            const go = (id: string, label: string, wing = c.wing, time = c.time) => b(label, () => void callCase(c.npc, id, wing, time, id === c.id ? c.hero : undefined));
            return row(tag('仮'), h('small', { class: 'dim' }, `誘いに来る ${i + 1}/${n}`), b('◀', () => { callPick--; render(); }),
              go(c.id, `${NPC_BY_ID[c.npc].short} ${c.id}${c.wing === 'prison' ? '・奈落棟' : ''}`), go('meal', '食事', c.wing, 'night'), go(c.wing === 'prison' ? 'game:s07' : 'game:s02', '遊び', c.wing, 'night'), b('▶', () => { callPick++; render(); }));
          })(),
          // 2026-12-28 の仲介。◀ ▶ で仲介役を選ぶ（相手は次の人）
          (() => {
            const n = POOL_IDS.length, i = ((medPick % n) + n) % n, med = POOL_IDS[i], who = POOL_IDS[(i + 1) % n];
            const go = (mode: 'ask' | 'open' | 'plea', label: string, wing: 'living' | 'prison' = 'living', lover = false) => b(label, () => void medCase(med, who, mode, wing, lover));
            return row(tag('仮'), h('small', { class: 'dim' }, `仲介 ${NPC_BY_ID[med].short}が${NPC_BY_ID[who].short}へ`), b('◀', () => { medPick--; render(); }),
              go('ask', '断られた後'), go('ask', '断られた後・奈落棟', 'prison'), go('open', '話がついた後'), go('plea', '頼みに来る'), go('plea', '頼みに来る・奈落棟', 'prison'), ...(loverPerson(med) ? [go('ask', '恋人に頼む', 'living', true)] : []), b('▶', () => { medPick++; render(); }));
          })(),
          row(tag('仮'), h('small', { class: 'dim' }, '確率で起きる'), ...([['lost', '落とし物'], ['letter', '手紙'], ['lots', 'くじ'], ['bell', '非常ベル'], ['dark', '停電'], ['hat', '看守の帽子'], ['search', '抜き打ち点検'], ['cold', '冷える夜']] as [ChanceId, string][]).map(([id, label]) => b(label, () => void chanceCase(id)))),
          row(tag('仮'), h('small', { class: 'dim' }, '夜'), b('水漏れの夜', () => void leakCase(true)), b('水漏れの夜・他人のまま', () => void leakCase(false)), b('ナイト・ブラフ', () => void nightCase('bluff')), b('直談判（奈落棟）', () => void nightCase('petition')), b('深夜ラジオ', () => void nightCase('radio')), b('ナイト・ブラフ・代わりの人', () => void nightCase('bluff', true)), b('直談判・代わりの人', () => void nightCase('petition', true)), b('深夜ラジオ・代わりの人', () => void nightCase('radio', true)))),
          row(tag('仮'), h('small', { class: 'dim' }, '集会'), b('糾弾集会・自分が対象', () => void gatherCase('swap', true)), b('包囲網・自分が対象', () => void gatherCase('siege', true)), b('糾弾集会・NPCが対象', () => void gatherCase('broke', false)), b('包囲網・NPCが対象', () => void gatherCase('siege', false))),
        // DAY4 ラスト・サバイバルは 2026-12-13、DAY5 クラウン・カンパニーは 2026-12-24 の本人の指示で本編入り（docs/ls.md・docs/comp.md）
        sec('【DAY4】', '9人・3チーム（DAY1〜3は自動対戦）', row(tag('正式'), b('ラスト・サバイバル', () => void mainAt(4, 'ls')), h('small', { class: 'dim' }, '旧'), b('四択の回廊（仮）', () => void mainAt(4, 'cq'))),
          row(h('small', { class: 'dim' }, '本編の流れ'), b('DAY4 の朝から（生活棟）', () => void startAt(4, 'morning', 'living', undefined, true)), b('DAY4 の朝から（奈落棟）', () => void startAt(4, 'morning', 'prison', undefined, true)), b('DAY4 の夜（生活棟）', () => void startAt(4, 'night', 'living', undefined, true)))),
        sec('【DAY5】', '8 人（DAY1〜4 は自動対戦）',
          row(tag('正式'), h('small', { class: 'dim' }, 'クラウン・マッチ'), b('クラウン・カンパニー（説明 → 受付 → 12か月）', () => void mainAt(5, 'comp'))),
          row(h('small', { class: 'dim' }, '確認用'), b('DAY5 の夜（生活棟）', () => void startAt(5, 'night', 'living', undefined, true)))),
        // DAY6 クラウン・バンク（docs/cbank.md）。2026-12-23 本人の指示でテリトリーと入れ替え（テリトリーは「旧」から遊べる）
        sec('【DAY6】', '7 人（DAY1〜5 は自動対戦）',
          row(tag('正式'), h('small', { class: 'dim' }, 'クラウン・マッチ'), b('クラウン・バンク（7 人・説明から全2ラウンド）', () => void mainAt(6, 'cbank'))),
          row(h('small', { class: 'dim' }, '確認用'), b('DAY6 の夜（生活棟）', () => void startAt(6, 'night', 'living', undefined, true)), b('DAY6 の夜（奈落棟）', () => void startAt(6, 'night', 'prison', undefined, true)))),
        sec('【DAY7】', '6 人・トラップ・ボックスの検収用',
          row(tag('正式'), b('トラップ・ボックス（説明 → 着席 → 全6試合）', () => void mainAt(7, 'tb'))),
          row(h('small', { class: 'dim' }, '確認用'), b('DAY7 の夜（生活棟）', () => void startAt(7, 'night', 'living', undefined, true)), b('DAY7 の夜（奈落棟）', () => void startAt(7, 'night', 'prison', undefined, true)))),
        // クラウン・パーク（DAY8・5 人、docs/park.md）。2026-12-23 本人の指示でワード・ファントムと入れ替え
        sec('【DAY8】', '5 人（DAY1〜7 は自動対戦）',
          row(tag('正式'), b('クラウン・パーク（説明 → 演台 → 全12ラウンド）', () => void mainAt(8, 'park'))),
          row(h('small', { class: 'dim' }, '確認用'), b('DAY8 の朝（生活棟）', () => void startAt(8, 'morning', 'living', undefined, true)), b('DAY8 の夜（生活棟）', () => void startAt(8, 'night', 'living', undefined, true)), b('DAY8 の夜（奈落棟）', () => void startAt(8, 'night', 'prison', undefined, true)))),
        // DAY9〜決勝の入口（2026-12-23、docs/late_days.md）。日程には入れてあるが、遊べる日の上限は DAY8 のまま
        sec('【DAY9】', '4 人（DAY1〜8 は自動対戦。主人公は必ず残す）。本編では DAY8 の夜で止まる',
          row(tag('仮'), b('クラウン・ホールデム（ポーカー・全16回）', () => void mainAt(9, 'pk'))),
          row(h('small', { class: 'dim' }, '確認用'), b('DAY9 の朝（生活棟）', () => void startAt(9, 'morning', 'living', undefined, true)), b('DAY9 の夜（生活棟）', () => void startAt(9, 'night', 'living', undefined, true)), b('DAY9 の夜（奈落棟）', () => void startAt(9, 'night', 'prison', undefined, true)), b('DAY9 の午後（生活棟）', () => void startAt(9, 'house', 'living', undefined, true)), b('DAY9 の午後（奈落棟）', () => void startAt(9, 'house', 'prison', undefined, true)))),
        sec('【DAY10】', '3 人（DAY1〜9 は自動対戦。主人公は必ず残す）',
          row(tag('仮'), b('クラウン・フォート（砦）', () => void mainAt(10, 'fort'))),
          row(h('small', { class: 'dim' }, '確認用'), b('DAY10 の朝（生活棟）', () => void startAt(10, 'morning', 'living', undefined, true)), b('DAY10 の夜（生活棟）', () => void startAt(10, 'night', 'living', undefined, true)), b('DAY10 の夜（奈落棟）', () => void startAt(10, 'night', 'prison', undefined, true)), b('DAY10 の午後（生活棟）', () => void startAt(10, 'house', 'living', undefined, true)), b('DAY10 の午後（奈落棟）', () => void startAt(10, 'house', 'prison', undefined, true)))),
        sec('【DAY11】', '決勝・2 人（DAY1〜10 は自動対戦。主人公は必ず残す）',
          row(tag('仮'), b('決勝（全体）', () => void mainAt(11, 'fin'))),
          row(h('small', { class: 'dim' }, '1 競技だけ'), b('ヒット＆ブロー', () => void mainAt(11, 'fin', { finOnly: 'hb' })), b('モンスターの盤上戦', () => void mainAt(11, 'fin', { finOnly: 'mon' })), b('直感の早解き勝負', () => void mainAt(11, 'fin', { finOnly: 'rush' }))),
          row(h('small', { class: 'dim' }, '確認用'), b('DAY11 の朝（決勝の日）', () => void startAt(11, 'morning', undefined, undefined, true)))),
        // 本編から外した競技。コードと素材は残し、ここからだけ遊べる（2026-12-23 本人）
        sec('【古い競技】', '本編から外した競技（今の大会には出ない）',
          row(h('span', { class: 'pill' }, '旧'), h('small', { class: 'dim' }, 'DAY5・8 人'), b('フォールス・ハンド（8 人・説明から）', () => void mainAt(5, 'fh'))),
          row(h('span', { class: 'pill' }, '旧'), h('small', { class: 'dim' }, 'DAY6・7 人'), b('クラウン・テリトリー（7 人・1 卓）', () => void mainAt(6, 'ct'))),
          row(h('span', { class: 'pill' }, '旧'), h('small', { class: 'dim' }, 'DAY8・5 人'), b('ワード・ファントム（説明 → 演台 → 全10問）', () => void mainAt(8, 'wp')))),
        // 結末（ui/ending.ts、2026-12-23）。職業と性別は【DAY1】の切り替えを使う
        sec('【結末】', '優勝・負けの後の場面を題字まで。記録は残さない',
          row(tag('仮'), b('◀', () => { endPick.mate--; render(); }), b(`相方：${mateName(endMate())}`, () => { endPick.mate++; render(); }), b('▶', () => { endPick.mate++; render(); }), b(endPick.out ? 'DAY5 で脱落' : '決勝まで残った', () => { endPick.out = !endPick.out; render(); })),
          row(...(Object.keys(ENDING_KIND_NAMES) as EndingKind[]).map((k) => b(`結末：${ENDING_KIND_NAMES[k]}`, () => void previewEnding((cast) => { castForce = cast; try { return fresh(); } finally { castForce = null; } }, k, endMate(), { eliminated: endPick.out }))))),
        sec('【優勝の夜】', '謎を両方解いて優勝した後（トゥルー・アナザー）。上の「相方」を使う。セーブは上書きされる',
          ...(['mate', 'friend', 'rival'] as const).map((gate) => row(tag('仮'), h('small', { class: 'dim' }, `門で待つ人：${TRUE_GATE_NAMES[gate]}`),
            ...(['award', 'walk', 'choice'] as const).map((from) => b(`優勝の夜：${TRUE_FROM_NAMES[from]}（${TRUE_GATE_NAMES[gate]}）`, () => done(trueNightCase((cast) => { castForce = cast; try { return fresh(); } finally { castForce = null; } }, from, gate, endMate()))))))),
        // 逆転の鍵・救いの鍵・2 つの謎（2026-12-23、docs/reversal_key.md）
        sec('【鍵と謎】', '逆転の鍵・救いの鍵（その日だけ）・毎大会変わる謎。DAY3 の結果発表から（前の日は自動対戦）',
          row(tag('正式'), h('small', { class: 'dim' }, '結果発表'), b('鍵：使うと残れる', () => void reversalCase('use')), b('鍵：2 人入れ替わる', () => void reversalCase('both')), b('鍵：救いの鍵が消える', () => void reversalCase('waste')), b('鍵：救いの鍵で落とされた後に使う', () => void reversalCase('drop')), b('DAY9 の 2 位以下（最後の日）', () => void reversalCase('use', 9))),
          row(tag('正式'), h('small', { class: 'dim' }, '謎'), b('DAY1 朝・遊戯室（手掛かり無し）', () => hiddenCase(1, 'game_room', () => {})), b('DAY2 朝・リビング（生活棟の手掛かり 3 つ）', () => hiddenCase(2, 'dining', (s) => giveBgClues(s, 'living'))), b('DAY3 朝・共同牢（奈落棟の手掛かり 3 つ）', () => hiddenCase(3, 'prison_cells', (s) => giveBgClues(s, 'prison'))))),
        // 2026-12-09 本人：タイトルはメンテナンス中。試遊はここから（本編と同じ流れ）
        sec('【はじめから】', '本編と同じ流れ（参加者登録 → オープニング）。参加者は 15 人の候補から 11 人を抽選',
          row(tag('正式'), button(t('title.new'), () => void newGameCase(), { kind: 'primary', cls: 'dev-new-game' })),
          row(tag('正式'), button('メンバーを選んで はじめから', () => void pickCastNewGameCase(), { kind: 'primary', cls: 'dev-new-game-cast' }), h('small', { class: 'dim' }, '最初の 11 人を自分で選ぶ（前回の顔ぶれを覚える）'))),
      );
    };
    render();
    layer = openLayer(h('div', { class: 'overlay solid' }, panel('開発者メニュー', body, { wide: true, footer: button(t('common.back'), () => done(null), { kind: 'ghost' }) })), { onCancel: () => done(null), name: 'dev' });
    void choose; void toast; void runToEnd; void CONFIG;
  });
}
