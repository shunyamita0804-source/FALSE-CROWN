/**
 * セーブ／ロード。バージョン付き、主セーブ＋直前バックアップ、検証付きのエクスポート／インポート。
 * 保存先はプラットフォーム境界（Storage）として分離し、将来 iOS（Capacitor）で差し替えられるようにする。
 * 周回をまたぐ記録（図鑑・エンド・実績・設定）は別データ（meta）。
 */
import { hashString } from '../core/rng';
import { SAVE_VERSION, adoptCast } from '../core/state';
import { NPC_BY_ID, NPC_IDS, setCast } from '../data/characters';
import type { GameState } from '../core/types';
import { CONFIG, type Difficulty } from '../data/config';
import { relocateStranded } from '../world/sim';
import { sweepSeats } from '../world/seats';
import { backGames } from '../story/backgames';
import { initFriendship } from '../core/friendship';
import { applyOldTies } from '../core/wing';
import { refreshFutureMains } from '../core/lineup';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const memory = new Map<string, string>();
const memoryStorage: StorageLike = {
  getItem: (k) => memory.get(k) ?? null,
  setItem: (k, v) => void memory.set(k, v),
  removeItem: (k) => void memory.delete(k),
};

let storage: StorageLike = memoryStorage;
try {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('fc.probe', '1');
    localStorage.removeItem('fc.probe');
    storage = localStorage;
  }
} catch {
  storage = memoryStorage;
}

export function setStorage(s: StorageLike): void {
  storage = s;
}

const KEY_MAIN = 'fc.save.main';
const KEY_BACKUP = 'fc.save.backup';
const KEY_META = 'fc.meta';

interface Envelope {
  app: 'false-crown';
  version: number;
  savedAt: number;
  sum: number;
  data: string;
}

/**
 * Map・Set は JSON にすると {} になり、読み込んだ後に .has や for...of で止まる（2026-12-07 本人の実機：インサイトの途中から再開できなかった）。
 * 保存には入れない（読み込んだ側は ??= で作り直す）。開発版では、どこに紛れ込んだかを一度だけ知らせる
 */
const warned = new Set<string>();
function saveReplacer(this: unknown, key: string, value: unknown): unknown {
  if (value instanceof Map || value instanceof Set) {
    if (import.meta.env?.DEV && !warned.has(key)) { warned.add(key); console.warn(`[save] ${key} は ${value instanceof Map ? 'Map' : 'Set'} なので保存しない`); }
    return undefined;
  }
  return value;
}

function wrap(state: GameState): string {
  const data = JSON.stringify(state, saveReplacer);
  const env: Envelope = { app: 'false-crown', version: SAVE_VERSION, savedAt: Date.now(), sum: hashString(data), data };
  return JSON.stringify(env);
}

export function validate(raw: string | null): { ok: true; state: GameState; savedAt: number } | { ok: false; error: string } {
  // 点検のために一時的にセーブの顔ぶれにするが、終わったら今の顔ぶれへ戻す。
  // 戻さないと、遊んでいる途中の自動保存（前のセーブの点検）で顔ぶれが前のセーブの人に入れ替わり、
  // 開発者メニューから始めた競技などで「いない人」を引いて止まる（2026-12-01 本人の報告）。読み込んだ側は adoptCast で顔ぶれを合わせる
  const keep = NPC_IDS.slice();
  try {
    return validateRaw(raw);
  } finally {
    if (keep.length) setCast(keep);
  }
}

function validateRaw(raw: string | null): { ok: true; state: GameState; savedAt: number } | { ok: false; error: string } {
  if (!raw) return { ok: false, error: 'データがありません' };
  try {
    const env = JSON.parse(raw) as Envelope;
    if (env.app !== 'false-crown') return { ok: false, error: 'FALSE CROWN のセーブデータではありません' };
    if (typeof env.data !== 'string' || hashString(env.data) !== env.sum) return { ok: false, error: 'データが破損しています' };
    if (env.version > SAVE_VERSION) return { ok: false, error: '新しいバージョンのセーブデータです' };
    // 旧称（アセンブル・テスト）で残った記録の文は、今の名前に読み替える（2026-11-29 本人の指示）
    const raw0 = JSON.parse(env.data.split('アセンブル・テスト').join('アセンブルパズル')) as GameState;
    // 参加者から削除した人（2026-12-06 マルタ・ノーラ）がいる古いセーブは、その人の分を作れないので続けられない
    if (Object.keys(raw0.actors ?? {}).some((id) => id !== 'hero' && !(id in NPC_BY_ID))) return { ok: false, error: '今はいない参加者が出ている古いセーブです。はじめから遊んでください' };
    const state = migrate(raw0, env.version);
    if (!state.actors?.hero || typeof state.day !== 'number' || !state.rng) return { ok: false, error: 'データの形式が不正です' };
    return { ok: true, state, savedAt: env.savedAt };
  } catch {
    return { ok: false, error: 'データを読み込めません' };
  }
}

function migrate(state: GameState, from: number): GameState {
  // 参加者は毎回の抽選で変わる。そのセーブの顔ぶれにしてから点検する（古いセーブは actors にいる人）
  if (state.actors?.hero) adoptCast(state);
  // 将来の形式変更はここで吸収する
  state.lineHist ??= {};
  // 難易度は 3 段（2026-12-03 本人）。以前の「達人」は「むずかしい」に
  if (!(state.difficulty in CONFIG.difficulty)) state.difficulty = 'hard';
  state.relEvents ??= [];
  // 前の版は競技の枠にその場かぎりの覚え（Map・Set）を持たせていて、保存で {} に壊れていた。捨てて作り直させる（core/slotMem.ts）
  for (const slot of [state.match, state.assembly?.slot]) {
    if (!slot) continue;
    const x = slot as unknown as Record<string, unknown>;
    delete x._cinPm;
    delete x._cinGathered;
  }
  // 以前の房の部屋（cell_p01〜）にいた人は、共同牢の中の自分の房へ移す。席の表も点検する
  if (state.actors?.hero) {
    // 席の表を先に点検する（部屋の家具が差し替わって無くなった席に座ったままの人を立たせてから、立つ所を直す）
    sweepSeats(state);
    relocateStranded(state);
    sweepSeats(state);
    // 裏ゲーム 2 系統の記録（手掛かり・解放・報酬）。版 3 より前のセーブは、今までの旗から作る（旧の報酬を 2 度もらわない）
    backGames(state, from < 3);
    // 友好度（v0.51）：無ければ今までの好意・信頼などから作る（全員同じ値にしない。過去の行動を消さない）
    applyOldTies(state);
    initFriendship(state);
  }
  // まだ始まっていない日のクラウン・マッチを今の日程に合わせる（DAY4 ラスト・サバイバル・DAY5 フォールス・ハンド、2026-12-13 本人）
  if (state.actors?.hero) refreshFutureMains(state);
  state.version = SAVE_VERSION;
  return state;
}

/** 保存。直前の主セーブをバックアップへ回す */
export function saveGame(state: GameState): boolean {
  try {
    const prev = storage.getItem(KEY_MAIN);
    const next = wrap(state);
    if (prev && validate(prev).ok) storage.setItem(KEY_BACKUP, prev);
    storage.setItem(KEY_MAIN, next);
    return true;
  } catch {
    return false;
  }
}

/** 読み込み。主セーブが壊れていればバックアップを使う */
export function loadGame(): { state: GameState; fromBackup: boolean; savedAt: number } | null {
  const main = validate(storage.getItem(KEY_MAIN));
  if (main.ok) return { state: main.state, fromBackup: false, savedAt: main.savedAt };
  const backup = validate(storage.getItem(KEY_BACKUP));
  if (backup.ok) return { state: backup.state, fromBackup: true, savedAt: backup.savedAt };
  return null;
}

export function hasSave(): boolean {
  return loadGame() !== null;
}

export function deleteSave(): void {
  storage.removeItem(KEY_MAIN);
  storage.removeItem(KEY_BACKUP);
}

/**
 * 開発者メニューの切り替え（主人公の性別・職業・製品版の鍵・日の上限・顔ぶれ・確認用の人物）。開発版だけの物で、データの削除では消さない
 */
const KEEP_ON_WIPE = new Set(['fc.devDayLimitOff', 'fc.devGender', 'fc.devJob', 'fc.devLocks', 'fc.devPickCast', 'fc_dev_cast', 'fc.review']);
/** このゲームが端末に置く物の名前（fc.save.* fc.meta、説明の音声を見た印 false-crown/*。ほかのサイトの物は触らない） */
const isGameKey = (k: string): boolean => /^(fc[._]|false-crown\/)/.test(k) && !KEEP_ON_WIPE.has(k);

/**
 * データの削除（2026-12-14 本人「本番環境でもデータ削除は行えるように」）。タイトルの歯車の設定のいちばん下から。
 * 消す物：セーブ（主・バックアップ）、周回の記録（図鑑・結末・クリア回数・遊んだ競技・開会式とオープニングを見た印・クエストの過去問・参加者のカスタマイズの顔ぶれ）、
 * 説明の音声を見た印。残す物：設定（音量・文字の大きさ・画質・言語・難易度）、購入した物（端末ではなく App Store の記録。今は決済が未実装で何も保存していない）。
 * 消した後は呼んだ側が読み込み直す（覚えている G.meta や遊んでいる途中の状態を残さないため）
 */
export function wipeAllData(): void {
  const settings = loadMeta().settings;
  storage.removeItem(KEY_MAIN);
  storage.removeItem(KEY_BACKUP);
  storage.removeItem(KEY_META);
  // 端末の保存場所に残る、ほかの印も消す（ブラウザの localStorage。iOS のアプリで差し替えた保存先は上の 3 つ）
  try {
    if (typeof localStorage !== 'undefined') {
      const keys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && isGameKey(k)) keys.push(k); }
      for (const k of keys) localStorage.removeItem(k);
    }
  } catch { /* 保存できない端末 */ }
  if (storage === memoryStorage) for (const k of [...memory.keys()]) if (isGameKey(k)) memory.delete(k);
  saveMeta({ ...defaultMeta(), settings });
}

export function exportSave(): string | null {
  const raw = storage.getItem(KEY_MAIN);
  if (!raw || !validate(raw).ok) return null;
  return btoa(unescape(encodeURIComponent(raw)));
}

export function importSave(text: string): { ok: boolean; error?: string } {
  let raw: string;
  try {
    raw = decodeURIComponent(escape(atob(text.trim())));
  } catch {
    return { ok: false, error: '文字列を解読できません' };
  }
  const v = validate(raw);
  if (!v.ok) return { ok: false, error: v.error };
  const prev = storage.getItem(KEY_MAIN);
  if (prev) storage.setItem(KEY_BACKUP, prev);
  storage.setItem(KEY_MAIN, raw);
  return { ok: true };
}

// ---------------- 周回をまたぐ記録・設定 ----------------

export interface Meta {
  endings: string[];
  clears: number;
  matchesPlayed: string[];
  achievements: string[];
  /** 開会式を最後まで見たことがある（2 周目以降は飛ばせる） */
  ceremonySeen?: boolean;
  /** オープニング（ui/opening.ts）を一度見た端末か。見た後は、はじめからの時に見るか飛ばすかを選べる */
  openingSeen?: boolean;
  /** 前の周回までに出たクラウン・クエストの問題の印（matches/quest_gen の questSig。新しい 10 件。次の周回で同じ問題を避ける） */
  questPast?: string[];
  /** 前の遊びまでに出たクラウン・インサイトのお題の id（古い順。次の遊びではまだ出ていないお題から選ぶ。matches/cin.ts の pickTopics、2026-12-14） */
  cinPast?: string[];
  /** 図鑑で見た出来事の印（core/zukan.ts。周回をまたいで貯まる、2026-12-06） */
  zukan?: string[];
  /** 参加者のカスタマイズで選んだ 11 人（無ければ毎回の抽選。完成パックか参加者のカスタマイズを持っている時だけ使う、2026-12-06） */
  customCast?: string[];
  /** 初回ロックから解放した参加者（core/castUnlock.ts、2026-12-16。脱落しても残り、次の「はじめから」から抽選に入る。すべてのデータを削除で消える） */
  castUnlocked?: string[];
  settings: { bgm: number; se: number; voice: number; textScale: number; timeScale: number; difficulty: Difficulty; lang?: 'ja' | 'en'; /** 画質（無い時は高精細）。saver は館内の描画の倍率を 2 までにする */ quality?: 'high' | 'saver' };
}

const defaultMeta = (): Meta => ({
  endings: [],
  clears: 0,
  matchesPlayed: [],
  achievements: [],
  settings: { bgm: 0.6, se: 0.8, voice: 0.8, textScale: 1, timeScale: 1, difficulty: 'normal' },
});

export function loadMeta(): Meta {
  try {
    const raw = storage.getItem(KEY_META);
    if (!raw) return defaultMeta();
    const m = JSON.parse(raw) as Meta;
    const d = defaultMeta();
    const settings = { ...d.settings, ...m.settings };
    if (!(settings.difficulty in CONFIG.difficulty)) settings.difficulty = 'hard';
    return { ...d, ...m, settings };
  } catch {
    return defaultMeta();
  }
}

export function saveMeta(m: Meta): void {
  try {
    storage.setItem(KEY_META, JSON.stringify(m));
  } catch {
    // 保存できない環境でもゲームは続行する
  }
}
