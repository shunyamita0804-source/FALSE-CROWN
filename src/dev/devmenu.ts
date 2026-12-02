/**
 * 開発者用テストメニュー（開発版のみ。製品版ビルドには含めない：main.ts が VITE_CHANNEL で読み込みを分ける）。
 * - 競技を単体で試す（本編の状態とは独立）
 * - 任意の日程・フェーズから開始（そこまでを自動対戦で進める）
 * - 監獄マッチ・脱落の検証（開発用の配置変更であることを明示）
 * ここでの操作は検証専用で、通常のプレイには影響しない。
 */
import { TALK_PROTO } from './talkproto';
import { strategyEnabled } from '../core/strategy';
import { introParticipants, markIntroduced } from '../core/introduction';
import { isPrivateRoom } from '../world/rooms';
import { G } from '../app/game';
import { autoAdvance } from '../core/autoplay';
import { engineOf, newSlot, resolveTies, runToEnd } from '../core/runner';
import { addInfo, learn, newGame, rel, shortName, transfer } from '../core/state';
import { assemblySlot, finishAssembly, useNewDay1 } from '../core/day1proto';
import { joinAlliance, leaveAlliance, makeRequest, sameAlliance } from '../core/bonds';
import { BG_DEFS, CLUE_KEYS, openLock, recOf, syncClues, type BgWing } from '../story/backgames';
import { CLUES } from '../story/clues';
import type { GameState, Phase } from '../core/types';
import { DEFAULT_HERO_NAMES, NPC_IDS, type CharId } from '../data/characters';
import { CONFIG, scheduleFor } from '../data/config';
import { t } from '../i18n/i18n';
import { morningLeft, phaseDuration } from '../core/clock';
import { CATALOG, isImplemented, MATCHES } from '../matches/registry';
import { saveMeta } from '../save/save';
import { setHeroGender } from '../ui/art';
import { ENDING_RULE, startMorning } from '../core/tournament';
import { ROOMS, ROOM_IDS, isPendingLock, isRetired } from '../world/maps';
import { placeHome, placeIn } from '../world/sim';
import { alertDialog, button, choose, clear, closeLayer, h, openLayer, panel, toast, type Layer } from '../ui/dom';
import { playMatch } from '../ui/matchui';
import { rankingScreen, rulesScreen } from '../ui/screens';

/**
 * 開発者メニューの顔ぶれ。ふだんは本番の「はじめから」と同じく候補から 11 人を毎回抽選（2026-12-01 本人「NPCは11人ランダムにしてね」）。
 * localStorage の fc_dev_cast に内部ID をカンマ区切りで入れるとその顔ぶれ、default なら決まった顔ぶれ。
 * 自動確認（Playwright）では結果を比べられるよう、指定がなければ決まった顔ぶれ
 */
function devCast(): { cast?: string[]; castMode?: 'random' | 'default' } {
  const v = (() => { try { return localStorage.getItem('fc_dev_cast'); } catch { return null; } })();
  if (!v) return { castMode: navigator.webdriver ? 'default' : 'random' };
  if (v === 'random' || v === 'default') return { castMode: v };
  return { cast: v.split(',').map((x) => x.trim()).filter(Boolean) };
}

function fresh(): GameState {
  const s = newGame({ gender: 'm', name: DEFAULT_HERO_NAMES.m, difficulty: G.meta.settings.difficulty, ...devCast() });
  setHeroGender('m');
  // 途中から始める検証では、DAY 1 の自己紹介は済んだことにする（自己紹介は専用のボタンから）
  // 全員を「紹介を聞いた」扱いにして、最初に話しかけた時に自己紹介を始めないようにする
  markIntroduced(s, introParticipants(s));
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
  const slot = newSlot(s, id, players, eng.kind === 'prison' ? 'prison' : 'main');
  slot.practice = true;
  await playMatch(slot);
  if (eng.kind === 'hidden') { G.state = null; return; }
  const notes: string[] = [];
  const ranking = await resolveTies(s, engineOf(id).ranking(slot.state), (tb) => playMatch(tb), (e) => notes.push(e.lottery ? '抽選順位を使用' : `決定戦：${e.result.join(' > ')}`));
  await rankingScreen({ title: `${id.toUpperCase()} ${eng.name}（テスト）`, ranking, scores: engineOf(id).scores(slot.state), cut: eng.kind === 'prison' ? 1 : 4, cutLabel: eng.kind === 'prison' ? t('rank.eliminated') : t('rank.toPrison'), notes, prison: eng.kind === 'prison' });
  G.state = null;
}

/**
 * 【試遊】の監獄マッチ（2026-12-01 本人「監獄マッチの1日目を２つ、2日目を２つ」）。
 * DAY1・DAY2 の監獄棟は 4 人なので、4 人で遊べる候補から v11 の並びの順に 2 本ずつ（本番はこの候補を含む全体から抽選）
 */
// フラッグ・フラッシュの監獄版 Q02 も DAY2 に（本人 2026-12-01「監獄マッチにフラッシュフラッグも入れて」）
const PLAY_PRISON: Record<1 | 2, string[]> = { 1: ['p01', 'p02'], 2: ['p03', 'p04', 'q02'] };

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
      // 試作の競技を、その日のメインマッチに差し替えて試す（その大会の割り当てだけを変える）
      const fresh2 = () => { const x = proto ? useNewDay1(fresh()) : fresh(); if (mainOverride && x.lineup) x.lineup.main[day - 1] = mainOverride; return x; };
      let s = fresh2();
      s.phase = 'morning';
      let ok = await autoAdvance(s, day, phase, { free: day < 8 });
      // 終盤の日は、主人公が自動対戦で残っている大会が出るまで作り直す（補正なし。残れた大会を選ぶだけ）
      for (let i = 0; !ok && day >= 8 && i < 80; i++) {
        s = fresh2();
        s.phase = 'morning';
        ok = await autoAdvance(s, day, phase, { free: false });
      }
      if (!ok) {
        await alertDialog('開始できません', s.actors.hero.alive ? `DAY${day} は未実装の競技を含むため、そこまで進められません。` : '自動対戦の途中で主人公が脱落しました（補正なしのため起こり得ます）。もう一度試してください。');
        return;
      }
      if (heroHouse && s.actors.hero.house && s.actors.hero.house !== heroHouse) {
        // 検証専用：主人公と、反対の棟の最も順位が近い参加者の配置を入れ替える
        const ranking = s.today.mainRanking ?? [];
        const others = ranking.filter((p) => p !== 'hero' && s.actors[p].house === heroHouse);
        const swap = heroHouse === 'prison' ? others[0] : others[others.length - 1];
        if (swap) {
          s.actors[swap].house = s.actors.hero.house;
          s.actors.hero.house = heroHouse;
          s.flags.devSwap = true;
          // 入れ替えた 2 人を、それぞれの棟の場所へ置き直す（棟分けの直後と同じ：監獄棟は自分の房、生活棟は食堂）
          if (['house', 'gatherPrison', 'watch'].includes(s.phase)) for (const id of ['hero', swap] as CharId[]) {
            if (s.actors[id].house === 'prison') placeHome(s, id); else placeIn(s, id, 'dining');
          }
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
     * クラウン・ハイスト（DAY2 メインマッチ候補の試作。docs/heist_proto.md）。その大会の DAY2 のメインだけを差し替える（本番の日程・抽選は変えない）。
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
     * クラウン・アウトブレイク（DAY2 メインマッチ候補の試作・簡略版。docs/outbreak_proto.md）。その大会の DAY2 のメインだけを差し替える（本番の日程・抽選は変えない）。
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
     * 試遊用：その日の監獄マッチを指定の競技にして、主人公を監獄棟に入れて監獄マッチから始める（2026-12-01 本人「実際に遊んでみます」）。
     * 監獄マッチはふだん人数に合う候補から抽選。ここではその大会の割り当てだけを差し替える（本番の日程・抽選は変えない）
     */
    const prisonAt = async (day: number, id: string) => {
      const base = fresh;
      // DAY2 のメインは試遊中のアウトブレイクにそろえる
      const mk = () => { const x = useNewDay1(base(), { main: 'cg' }); if (x.lineup) { x.lineup.prison[day - 1] = id; if (day === 2) x.lineup.main[1] = 'ob'; } return x; };
      let s = mk();
      s.phase = 'morning';
      let ok = await autoAdvance(s, day, 'prison', { free: true });
      for (let i = 0; !ok && i < 20; i++) { s = mk(); s.phase = 'morning'; ok = await autoAdvance(s, day, 'prison', { free: true }); }
      if (!ok) { await alertDialog('開始できません', `DAY${day} の監獄マッチまで進められませんでした。もう一度試してください。`); return; }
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
     * クラウン・コントラバンド（DAY2 メインマッチ②の候補・試作。docs/contraband_proto.md）を練習卓で（会場なし・記録なし）。
     * 本番の日程・抽選には入れていない。主人公の役職は検証用に指定できる（ふだんは乱数）。同点は共通の決定戦
     */
    const contrabandPractice = async (role: 'inv' | 'mole' | 'courier' | null) => {
      const s = fresh();
      G.state = s;
      const players: CharId[] = ['hero', ...NPC_IDS.slice(0, 10)];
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
    /** 決勝の結末の検証。DAY11 の順位発表から始め、順位と約束の記録を検証用に置き換える */
    const finalCase = async (kind: 'win' | 'lone' | 'bond' | 'lose' | 'true' | 'loseReady') => {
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
      s.flags.betrayals_hero = kind === 'lone' ? ENDING_RULE.loneBetrayals : 0;
      for (const id of NPC_IDS) rel(s, id, 'hero').trust = kind === 'bond' ? 80 : 40;
      if (kind === 'bond') for (let i = 0; i < ENDING_RULE.bondDeals; i++) s.deals.push({ id: `dev_${i}`, day: 1, from: 'hero', to: NPC_IDS[i], kind: 'plan', payNow: 0, payOnSuccess: 0, untilDay: 10, status: 'fulfilled', witnesses: [], createdAt: 0 });
      s.flags.devSwap = true;
      done(s);
    };
    /** 救いのメダルの検証。DAY1 の順位発表から始め、順位と関係を検証用に並べ替える（報酬は自動対戦の順位のまま） */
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
        const c = CLUES.find((x) => x.id === id)!;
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
    const tag = (kind: '正式' | '仮' | '保留') => h('span', { class: `tag dev-${kind === '正式' ? 'ok' : kind === '仮' ? 'temp' : 'hold'}` }, kind);
    const row = (...items: (HTMLElement | null)[]) => h('div', { class: 'row', style: 'gap:6px;flex-wrap:wrap;align-items:center' }, ...items);
    const b = (label: string, fn: () => void) => button(label, fn, { small: true });
    /** 区分（折りたたみ）。自動の確認（Playwright）では全部開く */
    const section = (key: string, title: string, note: string, open: boolean, ...children: (HTMLElement | null)[]) => {
      const stored = localStorage.getItem(`fc_dev_${key}`);
      const isOpen = navigator.webdriver || (stored === null ? open : stored === '1');
      const d = h('details', { class: 'dev-sec' }, h('summary', null, h('b', { class: 'gold' }, title), ' ', h('span', { class: 'dim small' }, note)), h('div', { class: 'col', style: 'gap:8px;padding:8px 0 4px 8px' }, ...children)) as HTMLDetailsElement;
      d.open = isOpen;
      d.addEventListener('toggle', () => localStorage.setItem(`fc_dev_${key}`, d.open ? '1' : '0'));
      return d;
    };
    const dayRow = (d: number, proto: boolean) => row(
      b(`DAY${d} 朝`, () => void startAt(d, 'morning', undefined, undefined, proto)),
      b(`DAY${d} メインマッチ`, () => void startAt(d, 'main', undefined, undefined, proto)),
      ...(strategyEnabled(scheduleFor(d).main) && !(proto && d === 1) ? [b(`DAY${d} ルール説明と作戦時間（試作）`, () => void startAt(d, 'rules', undefined, undefined, proto))] : []),
      ...(d === 11 ? [] : [
        b(`DAY${d} 生活棟の自由時間`, () => void startAt(d, 'house', 'living', undefined, proto)),
        b(`DAY${d} 監獄棟の自由時間`, () => void startAt(d, 'house', 'prison', undefined, proto)),
        b(`DAY${d} 監獄マッチ（主人公参加）`, () => void startAt(d, 'prison', 'prison', undefined, proto)),
        b(`DAY${d} 夜`, () => void startAt(d, 'night', undefined, undefined, proto)),
        b(`DAY${d} 消灯`, () => void startAt(d, 'curfew', undefined, undefined, proto)),
      ]));
    const render = () => {
      clear(body);
      const groups: [string, string][] = [['main', 'メインマッチ'], ['prison', '監獄マッチ'], ['hidden', '裏ゲーム'], ['sub', 'サブゲーム']];
      body.append(
        h('div', { class: 'note-box' }, '開発版だけの検証用メニューです。製品版には含まれません。どの開始地点も新しい大会を作り直すので、前の試遊の同盟・得点・同行は残りません。印：', tag('正式'), ' 本人の承認済み ', tag('仮'), ' 検証用（数値や構成が未確定） ', tag('保留'), ' 旧競技・過去の試作'),
        section('play', '【試遊】いま遊べる競技', 'どれも新しい大会で、その競技のルール説明から始まります（前の日は自動対戦で済ませます）', true,
          row(tag('正式'), h('small', { class: 'dim' }, 'DAY1 メインマッチ'), b('クラウン・ゲート', () => void protoAt('rules')), b('クラウン・テリトリー', () => void protoAt('rules', 'ct')), b('クラウン・ハイスト（日程から外し中）', () => void protoAt('rules', 'hs'))),
          row(tag('正式'), h('small', { class: 'dim' }, 'DAY2 メインマッチ'), b('クラウン・アウトブレイク（簡略版）', () => void outbreakAt(null))),
          row(tag('仮'), h('small', { class: 'dim' }, 'DAY1 監獄マッチ（主人公は監獄棟）'), ...PLAY_PRISON[1].map((id) => b(`${id.toUpperCase()} ${engineOf(id).name}`, () => void prisonAt(1, id)))),
          row(tag('仮'), h('small', { class: 'dim' }, 'DAY2 監獄マッチ（主人公は監獄棟）'), ...PLAY_PRISON[2].map((id) => b(`${id.toUpperCase()} ${engineOf(id).name}`, () => void prisonAt(2, id)))),
          row(tag('正式'), h('small', { class: 'dim' }, '生活パート（メインマッチの後の自由時間から）'),
            b('DAY1 生活棟', () => void startAt(1, 'house', 'living', undefined, true)), b('DAY1 監獄棟', () => void startAt(1, 'house', 'prison', undefined, true)),
            b('DAY2 生活棟', () => void startAt(2, 'house', 'living', 'ob', true)), b('DAY2 監獄棟', () => void startAt(2, 'house', 'prison', 'ob', true))),
        ),
        section('day1', '【DAY1確認】', '開会式 → 自己紹介 → アセンブルパズル → 自由時間 → メインマッチ（クラウン・ゲートかクラウン・テリトリーを抽選。ハイストは日程から外した）→ 棟分け → 監獄マッチ', true,
          row(tag('正式'), b('開会式から（本編の始まり。メインは抽選）', () => { const x = unIntroduce(useNewDay1(fresh())); done(x); }), b('DAY1 自己紹介から（メインはゲート）', () => done(protoState('intro'))), b('DAY1 自己紹介から（メインはテリトリー）', () => done(protoState('intro', 'ct')))),
          row(tag('仮'), h('small', { class: 'dim' }, 'クラウン・テリトリー（数値は CPU 対戦で調整。docs/ct.md）'), b('DAY1 クラウン・テリトリーのルール説明から', () => void protoAt('rules', 'ct')), b('クラウン・テリトリーを練習卓で（会場なし・記録なし）', () => void testMatch('ct'))),
          row(tag('正式'), h('small', { class: 'dim' }, '数値は仮'), b('DAY1 アセンブルパズルから', () => done(protoState('test'))), b('DAY1 クラウン・ゲートのルール説明から（パズルは CPU で済ませる）', () => void protoAt('rules')), b('試作：作戦ボードとひとりごと（ゲート）', () => { TALK_PROTO.on = true; void protoAt('rules'); }), b('クラウン・ゲートを練習卓で（会場なし・記録なし）', () => void testMatch('cg'))),
          row(tag('仮'), h('small', { class: 'dim' }, 'クラウン・ハイスト（本編の抽選から一時的に外し中。12 人・警備 4 対侵入 8。数値は CPU 対戦で調整）'), b('DAY1 クラウン・ハイストのルール説明から（陣営は乱数）', () => void protoAt('rules', 'hs')), b('ハイスト：警備で', () => void protoAt('rules', 'hs', 'guard')), b('ハイスト：侵入で', () => void protoAt('rules', 'hs', 'intruder')),
            b('練習卓：警備（会場なし・記録なし）', () => void heistPractice('guard')), b('練習卓：侵入（会場なし・記録なし）', () => void heistPractice('intruder'))),
          row(tag('正式'), h('small', { class: 'dim' }, '棟分けと救いのメダル（順位発表から。順位は検証用に並べ替え）'), b('主人公が 1 位（選んで使う）', () => void medalCase('heroFirst')), b('NPC が主人公を救おうとする', () => void medalCase('heroRescued')), b('主人公が入れ替えで監獄棟へ', () => void medalCase('heroSwapped')), b('NPC 同士の救済', () => void medalCase('npcOnly'))),
          row(tag('仮'), h('small', { class: 'dim' }, '棟分けの後（監獄マッチの競技は仮）')),
          dayRow(1, true),
        ),
        section('day2', '【DAY2確認】', 'DAY1 を自動対戦で済ませてから。DAY2 の競技構成は未確定のため仮', true,
          row(tag('保留'), h('small', { class: 'dim' }, 'クラウン・ハイストの 11 人版（3 対 8。DAY1 へ移した。その大会の DAY2 だけ差し替え、ルール説明から）'),
            b('警備で', () => void heistAt('guard')), b('侵入で', () => void heistAt('intruder')), b('陣営は乱数', () => void heistAt(null))),
          row(tag('正式'), h('small', { class: 'dim' }, 'クラウン・アウトブレイク（DAY2 のメイン・簡略版・11 人個人戦。ルール説明から）'),
            b('役職は乱数', () => void outbreakAt(null)), b('通常で', () => void outbreakAt('normal')), b('感染者で', () => void outbreakAt('carrier')), b('治療者で', () => void outbreakAt('healer')),
            b('練習卓（会場なし・記録なし）', () => void testMatch('ob'))),
          row(tag('仮'), h('small', { class: 'dim' }, 'クラウン・コントラバンド（DAY2 メインマッチ②の候補・試作。11 人個人戦・捜査員 8／内通者 1／運び屋 2。練習卓だけ・本番の日程には未接続）'),
            b('役職は乱数', () => void contrabandPractice(null)), b('捜査員で', () => void contrabandPractice('inv')), b('内通者で', () => void contrabandPractice('mole')), b('運び屋で', () => void contrabandPractice('courier'))),
          row(tag('仮')),
          dayRow(2, true),
        ),
        section('world', '【建物・会話確認】', 'マップ移動・着席・関係・約束・情報更新', true,
          row(tag('正式'), h('small', { class: 'dim' }, '会話'), b('2人で話す：生活棟廊下（信頼のある相手が隣に）', () => talkCase('living_hallway', { x: 6, y: 5 })), b('2人で話す：監獄棟 共同牢', () => talkCase('prison_cells', { x: 5, y: 15 })), b('同盟・借り（今日が期限）・依頼・噂がある DAY2 朝', () => void bondsCase())),
          h('div', { class: 'dim small' }, '任意の施設から開始（DAY1 朝、検証用に全ての鍵を解錠）'),
          ...(['3F', '2F', '1F', 'B1', 'B2'] as const).map((f) => row(h('b', { class: 'gold', style: 'width:36px' }, f),
            ...ROOM_IDS.filter((id) => ROOMS[id].floor === f && !isRetired(id) && (!isPrivateRoom(id) || id === 'bedroom_hero' || id === 'cell_p01')).map((id) => b(ROOMS[id].name, () => startIn(id))))),
          row(h('small', { class: 'dim' }, '裏ゲーム（生活棟：賢者の金庫、監獄棟：影の対戦者）'),
            b('DAY1 朝・遊戯室（手掛かり無し）', () => hiddenCase(1, 'game_room', () => {})),
            b('DAY2 朝・リビング（生活棟の手掛かり 3 つ）', () => hiddenCase(2, 'dining', (x) => giveBgClues(x, 'living'))),
            b('DAY2 朝・リビング（解放済み）', () => hiddenCase(2, 'dining', (x) => { giveBgClues(x, 'living'); recOf(x, 'living').unlockedDay = 2; })),
            b('DAY3 朝・共同牢（監獄棟の手掛かり 3 つ）', () => hiddenCase(3, 'prison_cells', (x) => giveBgClues(x, 'prison'))),
            b('DAY3 朝・第零牢（壁を開けた）', () => hiddenCase(3, 'cell_zero', (x) => { giveBgClues(x, 'prison'); recOf(x, 'prison').unlockedDay = 3; openLock(x, 'prison'); })),
            b('DAY4 朝・第零牢（報酬受領済み、腕試し）', () => hiddenCase(4, 'cell_zero', (x) => { giveBgClues(x, 'prison'); const r = recOf(x, 'prison'); r.unlockedDay = 3; openLock(x, 'prison'); r.rewardDay = 3; x.claimed.push('bg:prison:reward'); }))),
          row(h('small', { class: 'dim' }, '自由時間の進み方'), ...[1, 4, 20].map((v) => button(`${v}倍`, () => {
            G.meta.settings.timeScale = v;
            saveMeta(G.meta);
            render();
          }, { small: true, cls: G.meta.settings.timeScale === v ? 'selected' : '' }))),
          h('div', { class: 'dim small' }, '棟を指定した開始では、自動対戦の結果と異なる場合に限り、検証用に主人公の配置を入れ替えます。'),
        ),
        section('hold', '【保留中の競技】', '旧競技・過去の試作・DAY3 以降（通常は閉じておく）', false,
          h('h4', { class: 'gold' }, `競技を単体で試す（実装済み ${CATALOG.filter((c) => isImplemented(c.id)).length} / ${CATALOG.length}）`),
          ...groups.map(([g, label]) => h('div', null, h('div', { class: 'dim small' }, label), row(...CATALOG.filter((c) => c.group === g).map((c) =>
            button(`${c.id.toUpperCase()} ${c.name}`, () => void testMatch(c.id), { small: true, disabled: !isImplemented(c.id), title: isImplemented(c.id) ? '' : '未実装' }))))),
          row(b('共通決定戦（同点決着）', async () => {
            const x = fresh();
            G.state = x;
            const slot = newSlot(x, 'tiebreak', ['hero', NPC_IDS[0], NPC_IDS[1]], 'tiebreak');
            await playMatch(slot);
            G.state = null;
          })),
          row(tag('保留'), h('small', { class: 'dim' }, '市場予測（その日のメインを差し替え）'), ...[[1, 12], [3, 10], [5, 8], [7, 6], [9, 4], [10, 3]].map(([d, n]) => b(`DAY${d}（${n} 人）で市場予測`, () => void startAt(d, 'rules', undefined, 'mk')))),
          row(tag('保留'), h('small', { class: 'dim' }, '旧 DAY1（M01）の大会：既存セーブの確認用'), b('旧 DAY1 の朝から', () => void startAt(1, 'morning'))),
          h('div', { class: 'dim small' }, 'DAY3 以降（旧日程。そこまでは自動対戦）'),
          ...[3, 4, 5, 6, 7, 8, 9, 10, 11].filter((d) => isImplemented(scheduleFor(d).main) && (!scheduleFor(d).prisonGame || isImplemented(scheduleFor(d).prisonGame!))).map((d) => dayRow(d, true)),
          row(tag('保留'), h('small', { class: 'dim' }, '決勝の結末'), b('主人公が優勝（王者）', () => void finalCase('win')), b('主人公が優勝（孤独な王）', () => void finalCase('lone')), b('主人公が優勝（信頼の証）', () => void finalCase('bond')), b('主人公が決勝で敗北（敗者）', () => void finalCase('lose'))),
          row(tag('保留'), h('small', { class: 'dim' }, '旧裏ルート（通常の構成から外した地下探索・真相ルート）'),
            b('DAY3 夜・展望室（ピース 6）', () => legacyCase(3, 'observatory', (x) => { x.actors.hero.pieces = 6; }, 'night')),
            b('DAY5 朝・旧書庫（H04、H05）', () => legacyCase(5, 'old_archive', (x) => { x.flags.h04_open = true; })),
            b('DAY8 朝・共用廊下（閲覧の許可あり）', () => legacyCase(8, 'common_hall', (x) => { x.flags.v04_maintenance_notice = true; x.flags.svc_permit = true; })),
            b('DAY9 朝・最深部（H08 の条件あり）', () => legacyCase(9, 'core', (x) => { for (const k of ['KEY_SERVICE', 'DOC_CROWN', 'CORE01']) x.actors.hero.items[k] = 1; x.flags.ISOLATION_CONFIRMED = true; x.flags.h07_cleared = true; x.flags.svc_permit = true; })),
            b('DAY10 朝・隔離区域（H08 済み）', () => legacyCase(10, 'isolation', (x) => { for (const k of ['KEY_SERVICE', 'DOC_CROWN', 'CORE01', 'RELEASE_AUTH']) x.actors.hero.items[k] = 1; x.flags.ISOLATION_CONFIRMED = true; x.flags.h07_cleared = true; x.flags.h08_cleared = true; x.flags.h08_stage = 5; x.flags.svc_permit = true; })),
            b('主人公が優勝（偽りの王冠）', () => void finalCase('true')),
            b('決勝で敗北（解放の準備あり）', () => void finalCase('loseReady'))),
          row(b('DAY1 を CPU だけで 20 回実行（画面なし）', async () => {
            const out: Record<string, number> = {};
            let heroOut = 0;
            for (let i = 0; i < 20; i++) {
              const x = useNewDay1(fresh());
              x.phase = 'morning';
              await autoAdvance(x, 2, 'morning');
              const e = Object.values(x.actors).find((a) => !a.alive);
              if (e) out[e.id] = (out[e.id] ?? 0) + 1;
              if (!x.actors.hero.alive) heroOut++;
            }
            await alertDialog('結果', h('div', { class: 'small' }, `脱落者の内訳：${Object.entries(out).map(([k, v]) => `${k}×${v}`).join('、')}`, h('br'), `主人公（CPU 操作）の脱落：${heroOut} / 20`));
          })),
        ),
      );
    };
    render();
    layer = openLayer(h('div', { class: 'overlay solid' }, panel('開発者メニュー', body, { wide: true, footer: button(t('common.back'), () => done(null), { kind: 'ghost' }) })), { onCancel: () => done(null), name: 'dev' });
    void choose; void toast; void runToEnd; void CONFIG;
  });
}
