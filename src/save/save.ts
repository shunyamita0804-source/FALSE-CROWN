/**
 * セーブ／ロード。バージョン付き、主セーブ＋直前バックアップ、検証付きのエクスポート／インポート。
 * 保存先はプラットフォーム境界（Storage）として分離し、将来 iOS（Capacitor）で差し替えられるようにする。
 * 周回をまたぐ記録（図鑑・エンド・実績・設定）は別データ（meta）。
 */
import { hashString } from '../core/rng';
import { SAVE_VERSION, adoptCast } from '../core/state';
import { NPC_BY_ID, NPC_IDS, setCast } from '../data/characters';
import type { GameState, Phase } from '../core/types';
import { CONFIG, type Difficulty } from '../data/config';
import { relocateStranded } from '../world/sim';
import { sweepSeats } from '../world/seats';
import { backGames } from '../story/backgames';
import { initFriendship } from '../core/friendship';
import { applyOldTies } from '../core/wing';
import { refreshFutureMains } from '../core/lineup';
import { repairState } from '../core/recover';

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

/** iOS のアプリの保存先。本体を読み込む前に native/entry.ts が置く（ブラウザでは無い） */
const nativeStorage = (globalThis as { __fcStorage?: StorageLike }).__fcStorage;

let storage: StorageLike = nativeStorage ?? memoryStorage;
try {
  if (!nativeStorage && typeof localStorage !== 'undefined') {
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
/** 周回の記録の控え（書きかけで落ちた・壊れた時に、解放した参加者や結末を失わない） */
const KEY_META_BACKUP = 'fc.meta.backup';
/** 場面ごとの控え（区切りの控え）。枠は使い回し、どの枠に何があるかは KEY_CP_INDEX */
const KEY_CP = (slot: number): string => `fc.save.cp${slot}`;
const KEY_CP_INDEX = 'fc.save.cps';
/** 「つづきから」が最後まで立ち上がったかの印（app/recover.ts） */
const KEY_BOOT = 'fc.save.boot';
/** 控えの枠の数。いまの場面と、その前の 3 つ */
export const CP_SLOTS = 4;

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
  // 先へ進めない食い違いを直す（core/recover.ts）
  if (state.actors?.hero) {
    const fixed = repairState(state);
    if (fixed.length && import.meta.env?.DEV) console.warn('[save] 読み込みで直した所', fixed);
  }
  state.version = SAVE_VERSION;
  return state;
}

/** 自分が最後に書いた主セーブ。同じ物なら、控えへ回す前の点検（重い）を省ける */
let lastWritten: string | null = null;

/** 入れ物が壊れていないか（中身を今の形へ直すことまではしない） */
function intact(raw: string): boolean {
  if (raw === lastWritten) return true;
  try {
    const env = JSON.parse(raw) as Envelope;
    return env.app === 'false-crown' && typeof env.data === 'string' && hashString(env.data) === env.sum;
  } catch {
    return false;
  }
}

/** 端末の空きが足りない時は、古い場面の控えから手放して書き直す。主セーブを優先する */
function putRoomy(key: string, value: string, keepSlot = -1): void {
  for (;;) {
    try {
      storage.setItem(key, value);
      return;
    } catch (e) {
      const list = readIndex();
      const old = list.find((c) => c.slot !== keepSlot);
      if (!old) throw e;
      storage.removeItem(KEY_CP(old.slot));
      writeIndex(list.filter((c) => c !== old));
    }
  }
}

/** 保存。直前の主セーブをバックアップへ回す */
export function saveGame(state: GameState): boolean {
  try {
    const prev = storage.getItem(KEY_MAIN);
    const next = wrap(state);
    // バックアップが書けなくても（空き不足）、主セーブは書く
    if (prev && intact(prev)) { try { putRoomy(KEY_BACKUP, prev); } catch { storage.removeItem(KEY_BACKUP); } }
    putRoomy(KEY_MAIN, next);
    lastWritten = next;
    return true;
  } catch {
    return false;
  }
}

// ---------------- 場面の控え（2026-12-22 本人「アプリ落として立ち上げたら確実に復帰できるように」） ----------------

/** 控えの見出し。run は大会の印（別の大会の控えを混ぜない。開発者メニューは同じ seed で何度も始めるので seed は使わない） */
export interface Checkpoint { slot: number; run: string; day: number; phase: Phase; at: number }

/** この大会の印。無ければ付ける（場面の控え・優勝の数え方が使う） */
export function runOf(state: GameState): string {
  if (typeof state.flags.runId !== 'string') state.flags.runId = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  return state.flags.runId;
}

function readIndex(): Checkpoint[] {
  try {
    const list = JSON.parse(storage.getItem(KEY_CP_INDEX) ?? '[]') as Checkpoint[];
    return Array.isArray(list) ? list.filter((c) => c && Number.isInteger(c.slot) && c.slot >= 0 && c.slot < CP_SLOTS) : [];
  } catch {
    return [];
  }
}
function writeIndex(list: Checkpoint[]): void {
  try { storage.setItem(KEY_CP_INDEX, JSON.stringify(list)); } catch { /* 見出しが書けない時は控えが無いのと同じ */ }
}

/** この大会の場面の控え（古い順） */
export const checkpoints = (state: GameState): Checkpoint[] => readIndex().filter((c) => c.run === state.flags.runId);

/** 場面の始めの状態を控える。同じ場面の控えがもうあれば上書きしない（途中の状態で塗りつぶさない） */
export function saveCheckpoint(state: GameState): boolean {
  // 別の大会の控えは捨てる
  const run = runOf(state);
  const all = readIndex();
  for (const c of all) if (c.run !== run) storage.removeItem(KEY_CP(c.slot));
  const list = all.filter((c) => c.run === run);
  if (list.some((c) => c.day === state.day && c.phase === state.phase)) { if (list.length !== all.length) writeIndex(list); return true; }
  const used = new Set(list.map((c) => c.slot));
  let slot = 0;
  while (used.has(slot)) slot++;
  if (slot >= CP_SLOTS) slot = list.shift()!.slot;
  try {
    // 書く間に落ちても、見出しと中身が食い違わないよう、先に見出しから外す
    writeIndex(list);
    storage.setItem(KEY_CP(slot), wrap(state));
    writeIndex([...list, { slot, run, day: state.day, phase: state.phase, at: Date.now() }]);
    return true;
  } catch {
    storage.removeItem(KEY_CP(slot));
    return false;
  }
}

/** 控えを読む。壊れていれば null */
export function loadCheckpoint(c: Checkpoint): GameState | null {
  const v = validate(storage.getItem(KEY_CP(c.slot)));
  return v.ok && v.state.flags.runId === c.run && v.state.day === c.day && v.state.phase === c.phase ? v.state : null;
}

/** この控えより後の控えを捨てる（戻った後、古い続きの控えを残さない） */
export function dropCheckpointsAfter(c: Checkpoint): void {
  const list = readIndex();
  const i = list.findIndex((x) => x.slot === c.slot);
  if (i < 0) return;
  for (const x of list.slice(i + 1)) storage.removeItem(KEY_CP(x.slot));
  writeIndex(list.slice(0, i + 1));
}

/** 場面の控えを主セーブに据える（続きからで、その場面の始めになる）。edit で戻した印を付ける。戻せなければ false */
export function restoreCheckpoint(c: Checkpoint, edit: (s: GameState) => void): boolean {
  const state = loadCheckpoint(c);
  if (!state) return false;
  edit(state);
  try {
    putRoomy(KEY_MAIN, wrap(state), c.slot);
  } catch {
    return false;
  }
  // 直前の控え（戻る前の続き）が残ると、主セーブが壊れた時に戻る前へ飛ぶ
  storage.removeItem(KEY_BACKUP);
  dropCheckpointsAfter(c);
  return true;
}

function clearCheckpoints(): void {
  for (let i = 0; i < CP_SLOTS; i++) storage.removeItem(KEY_CP(i));
  storage.removeItem(KEY_CP_INDEX);
  storage.removeItem(KEY_BOOT);
}

/** 立ち上げの印：同じ場面を続けて何回開いて、操作できる所まで行けていないか */
export interface BootMark { key: string; n: number; /** その間に一度でも操作できる所まで行けた */ played?: boolean }
export function readBoot(): BootMark | null {
  try { return JSON.parse(storage.getItem(KEY_BOOT) ?? 'null') as BootMark | null; } catch { return null; }
}
export function writeBoot(b: BootMark | null): void {
  try { if (b) storage.setItem(KEY_BOOT, JSON.stringify(b)); else storage.removeItem(KEY_BOOT); } catch { /* 印が書けなくても遊べる */ }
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
  clearCheckpoints();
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
  storage.removeItem(KEY_META_BACKUP);
  clearCheckpoints();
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

/** 謎の 2 系統（story/backgames.ts の棟と同じ名前） */
export type SecretId = 'living' | 'prison';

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
  /** 優勝した回数（難易度ごと）。2 周目の参加者の解放に使う（core/records.ts） */
  wins?: Partial<Record<Difficulty, number>>;
  /** 優勝をもう数えた大会の印（新しい 5 つ。同じ大会を 2 度数えない） */
  wonRuns?: string[];
  /** 解いた謎（生活棟・奈落棟。別々の大会で解いてもよい。トゥルーエンドの条件。core/records.ts） */
  secrets?: SecretId[];
  /** 結末ごとの見た記録（トゥルーエンドの「引き受ける」「断る」、恋人・真同盟の相手など、endings の id より細かい物。自由な文字の印） */
  endingMarks?: string[];
  /** 初回ロックから解放した参加者（core/castUnlock.ts、2026-12-16。脱落しても残り、次の「はじめから」から抽選に入る。すべてのデータを削除で消える） */
  castUnlocked?: string[];
  /** 解放したばかりで、次の抽選に必ず入れる 2 周目の人（app/castUnlock.ts takeCastDue） */
  castDue?: string[];
  settings: { bgm: number; se: number; voice: number; textScale: number; timeScale: number; difficulty: Difficulty; lang?: 'ja' | 'en'; /** 画質（無い時は高精細）。saver は館内の描画の倍率を 2 までにする */ quality?: 'high' | 'saver' };
}

const defaultMeta = (): Meta => ({
  endings: [],
  clears: 0,
  matchesPlayed: [],
  achievements: [],
  settings: { bgm: 0.6, se: 0.8, voice: 0.8, textScale: 1, timeScale: 1, difficulty: 'normal' },
});

function parseMeta(raw: string | null): Meta | null {
  if (!raw) return null;
  try {
    const m = JSON.parse(raw) as Meta;
    if (!m || typeof m !== 'object') return null;
    const d = defaultMeta();
    const settings = { ...d.settings, ...m.settings };
    if (!(settings.difficulty in CONFIG.difficulty)) settings.difficulty = 'hard';
    return { ...d, ...m, settings };
  } catch {
    return null;
  }
}

/** 周回の記録。壊れていれば控えから読む */
export function loadMeta(): Meta {
  try {
    return parseMeta(storage.getItem(KEY_META)) ?? parseMeta(storage.getItem(KEY_META_BACKUP)) ?? defaultMeta();
  } catch {
    return defaultMeta();
  }
}

export function saveMeta(m: Meta): void {
  const raw = JSON.stringify(m);
  try {
    const prev = storage.getItem(KEY_META);
    if (prev && prev !== raw && parseMeta(prev)) storage.setItem(KEY_META_BACKUP, prev);
  } catch { /* 控えが書けなくても、本体は書く */ }
  try {
    putRoomy(KEY_META, raw);
  } catch {
    // 保存できない環境でもゲームは続行する
  }
}
