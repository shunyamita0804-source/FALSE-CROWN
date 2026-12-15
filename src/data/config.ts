/**
 * 調整用の数値テーブル（すべて暫定値。docs/decisions.md に由来を記録）。
 * ゲームロジックはここを参照し、値の変更だけで調整できるようにする。
 */
export const CONFIG = {
  /** 各フェーズの実時間（ミリ秒） */
  phaseTime: {
    morning: 5 * 60_000,
    strategy: 3 * 60_000,
    living: 7 * 60_000,
    prison: 5 * 60_000,
    night: 3 * 60_000,
  },
  /** 時間の倍率（デバッグ・試遊用設定で変更可） */
  economy: {
    initialPieces: 3,
    /**
     * クラウン・マッチの順位報酬（生活棟に残った人だけ。奈落棟へ行く人は 0）。
     * 2026-12-15 本人「メダルに重きを置きたい、使うか迷うくらいの量に」→ 1 位 4・2 位 3・3 位 2・生活棟のほかは 1
     * （前は 5・3・3・2・2・2・1・1。1 周の発行は約 134 → 約 101 枚。設計：メダルの使い道と配分の全体設計、docs/medals.md）
     */
    m01Rewards: [4, 3, 2, 1, 1, 1, 1, 1],
    /** DAY02 以降、生活棟の上位から順に適用（DAY1 と同じ） */
    laterRewards: [4, 3, 2, 1, 1, 1, 1, 1],
    /** 奈落マッチの 1 位（脱落の心配がない勝ち抜け）に出るメダル（2026-12-15。奈落から立て直す道。3 だと生活棟 2 位と並ぶので 2） */
    prisonWinReward: 2,
    /** 競技の窓口（受付）で 1 試合に使えるメダルの上限（2026-12-15。お金持ちが勝ちを買えないように。core/desk.ts） */
    deskCapPerMatch: 3,
    infoPrice: [1, 3] as const,
    practicePrice: 1,
    specialKeyPrice: [3, 5] as const,
  },
  /** 日程表：開始人数と奈落人数（DAY11 は決勝） */
  schedule: [
    { day: 1, players: 12, prison: 4, main: 'm01', prisonGame: 'p01' },
    { day: 2, players: 11, prison: 4, main: 'm02', prisonGame: 'p02' },
    { day: 3, players: 10, prison: 4, main: 'm03', prisonGame: 'p03' },
    { day: 4, players: 9, prison: 3, main: 'm04', prisonGame: 'p04' },
    { day: 5, players: 8, prison: 3, main: 'm05', prisonGame: 'p05' },
    { day: 6, players: 7, prison: 3, main: 'm06', prisonGame: 'p06' },
    { day: 7, players: 6, prison: 3, main: 'm07', prisonGame: 'p07' },
    { day: 8, players: 5, prison: 2, main: 'm08', prisonGame: 'p08' },
    { day: 9, players: 4, prison: 2, main: 'm09', prisonGame: 'p09' },
    { day: 10, players: 3, prison: 2, main: 'm10', prisonGame: 'p10' },
    { day: 11, players: 2, prison: 0, main: 'm11', prisonGame: null },
  ] as const,
  npc: {
    /** NPC の思考間隔（シミュレーション時間ミリ秒） */
    thinkInterval: 1500,
    /** 歩行速度（タイル/秒）。2.1 → 2.5（2026-12-05 本人「NPC の動きが少し遅すぎる」。主人公 4.0 の約 6 割で、
     * 歩いて追いつける速さは残す。インサイトの会場は cinhall の 0.8 倍で 2.0） */
    walkSpeed: 2.5,
    heroWalkSpeed: 4.0,
    /** 会話の最短間隔（同じ相手）。2026-11-30 に 80 → 120 秒、主人公へは 90 → 150 秒（動きと話しかけを減らす） */
    talkCooldown: 120_000,
    /** プレイヤーに話しかける最短間隔 */
    approachHeroCooldown: 150_000,
    /** 主人公が近づいた時に立ち止まって待つ時間と、次に待つまでの間隔（ミリ秒） */
    waitForHero: 7000,
    waitForHeroCooldown: 12_000,
  },
  /** 難易度ごとの NPC 思考の深さ・誤差（隠し情報は解禁しない）。競技そのものの難しさは変えない。3 段（2026-12-03 本人） */
  difficulty: {
    easy: { depth: 0, noise: 1.6, memoryLoss: 0.25 },
    normal: { depth: 1, noise: 1.0, memoryLoss: 0.12 },
    hard: { depth: 2, noise: 0.6, memoryLoss: 0.05 },
  },
};

export type Difficulty = keyof typeof CONFIG.difficulty;
export type MatchId = string;

/** 決勝の日（日程の最後の日）。日程の長さが変わっても、ここから数える */
export const FINAL_DAY: number = CONFIG.schedule[CONFIG.schedule.length - 1].day;

export function scheduleFor(day: number) {
  return CONFIG.schedule.find((s) => s.day === day) ?? CONFIG.schedule[CONFIG.schedule.length - 1];
}
