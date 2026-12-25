/**
 * 会話の番の記録。表情ごとの短い汎用の声（data/voice_lines.json の expr、「はい、そうですね！」など）は
 * 相手の言ったことへの返事なので、返事の時だけ鳴らすために使う（2026-12-03 本人の実機の指摘：
 * 話しかけた NPC の「……開会式は、まだですか。」に「はい、そうですね！」が鳴って合わない）。
 * 台詞の窓（ui/screens.ts の playStory）と選択肢（ui/dom.ts の choose＝主人公の番）が書き込む。ほかに依存しない。
 */
let last = { who: '', at: -1e9 };
/** 最後に話した「人」（地の文は数えない） */
let lastPerson = { who: '', at: -1e9 };

/** 返事とみなす、前の番からの間（ミリ秒）。台詞を読む間・選択肢を選ぶ間を超えたら、新しく話し始めた扱い */
const REPLY_WINDOW = 6000;

export function noteTurn(who: string, now = performance.now()): void {
  last = { who, at: now };
  if (who && who !== 'narrator') lastPerson = { who, at: now };
}

/** 主人公が選択肢を選んだ時刻。選んだ後に続く場面は、地の文をゆっくり読んでも「話し始め」にしない（2026-12-24） */
let lastPick = -1e9;
const PICK_WINDOW = 10000;
export function notePick(now = performance.now()): void {
  lastPick = now;
  noteTurn('hero', now);
}
/** 主人公から声をかけた。すぐ始まる反応や出来事の場面は、相手の「話し始め」（あのさ・なあなあ）にしない（2026-12-25 本人の指摘） */
export function noteAsked(now = performance.now()): void { lastPick = now; }
/** いま始まる場面が、主人公が選んだ事の続きか（場面の最初に一度だけ調べる） */
export const answersPick = (now = performance.now()): boolean => now - lastPick < PICK_WINDOW;

/** その人のいまの台詞が、別の人の直前の言葉・行動への返事か */
export function isReply(who: string, now = performance.now()): boolean {
  return !!last.who && last.who !== who && now - last.at < REPLY_WINDOW;
}

/** いまの台詞が、ほかの「人」の直前の言葉・選択への返事か（地の文の後は返事に数えない。相づちの声を付けてよいか） */
export const answersPerson = (who: string, now = performance.now()): boolean => !!lastPerson.who && lastPerson.who !== who && now - lastPerson.at < REPLY_WINDOW;

/** 自分から話し始めた台詞か（直前に、本人も含めて誰も話していない。切り出しの声「あのさ」などを付けてよいか） */
const OPEN_GAP = 20000;
export const opensTalk = (now = performance.now()): boolean => now - lastPerson.at > OPEN_GAP;

/**
 * 汎用の声を頭に鳴らしてよい台詞か。
 * - 返事でない（話しかけられて自分から言い出す、一言目）時は鳴らさない。
 * - 「（会釈した。）」のような動作の書き方の台詞には鳴らさない。
 * - 「ふつう」の声は相づち（はい、そうですね／うむ、そうだね など）なので、問いかけの台詞には鳴らさない。
 */
export function reactionFits(text: string, expr: string | undefined, reply: boolean): boolean {
  if (!reply) return false;
  const tx = text.trim();
  if (/^[（(]/.test(tx)) return false;
  if ((expr ?? 'normal') === 'normal' && /([？?]|か[。…]*)$/.test(tx)) return false;
  return true;
}
