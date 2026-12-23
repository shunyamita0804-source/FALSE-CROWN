/**
 * 文ごとに分けて出す台詞と、1 本の声を合わせる（2026-12-22 本人「タップすると次のセリフにいくが、ボイスはそのまま喋る。違和感」）。
 * - 押して次の文へ進めたら、前の文の声を止めて、その文の声の頭から鳴らす。
 * - 押さずに待てば声は続けて鳴り、声が次の文に入った所で字幕も次の文に替わる。
 * 台詞の場面（playStory）・自己紹介・開会式で使う。文の切れ目の秒は audio/voiceCue.ts
 */
import { Sound } from '../audio/audio';
import { speakingLine, stopVoice } from '../audio/voice';
import { partTimes, sentenceTimes } from '../audio/voiceCue';
import { splitSentences } from './lineSeq';

export interface PartsBox {
  /** いま分けてある文（画面に付いて幅を測るまでは 1 つ） */
  parts: () => string[];
  /** 出している文の番号 */
  index: () => number;
  /** 声が次の文に入った時に、字幕をその文へ替える */
  show: (i: number) => void;
}
export interface PartsVoice {
  /** 頭から鳴らす */
  start: () => void;
  /** 押して次の文へ進めた後に呼ぶ：いま出している文の声から鳴らし直す */
  jump: () => void;
  /** 字幕を声に合わせるのをやめる（声は止めない。止めるのは呼ぶ側の Sound.stopVoice） */
  end: () => void;
}

export function partsVoice(v: { url: string; gain?: number }, box: PartsBox, cb: { onStart?: (sec: number) => void; onEnd?: () => void } = {}): PartsVoice {
  let timer = 0;
  let sec: number | undefined;
  let dead = false;
  const halt = () => { window.clearInterval(timer); timer = 0; };
  const times = () => partTimes(v.url, box.parts(), splitSentences, sec);
  const follow = () => {
    const at = Sound.voicePos(v.url);
    if (at === null) return;
    const ts = times();
    let i = box.index();
    while (i + 1 < ts.length && at >= ts[i + 1]) i++;
    if (i !== box.index()) box.show(i);
  };
  const play = (from: number) => {
    halt();
    Sound.voice(v.url, v.gain ?? 1, {
      duck: true,
      from,
      onStart: (left) => { if (dead) return; sec = left + from; halt(); timer = window.setInterval(follow, 60); cb.onStart?.(left); },
      onEnd: () => { halt(); if (!dead) cb.onEnd?.(); },
    });
  };
  return {
    start: () => play(0),
    jump: () => play(times()[box.index()] ?? 0),
    end: () => { dead = true; halt(); },
  };
}

/** 会話の箱（ui/talk.ts）で次に出す文が、いまの全文の声の何秒目から始まるか。その声に入っていない文・声の無い文は null */
function cueInLine(text: string): number | null {
  const l = speakingLine();
  if (!l) return null;
  const all = splitSentences(l.src);
  const one = splitSentences(text)[0];
  // 名前などの差し込み口（{…}）は、どんな文字とも合うことにする
  const like = (src: string) => new RegExp(`^${src.replace(/\{[^}]*\}/g, '\u0000').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\u0000/g, '.*')}$`);
  const i = all.findIndex((x, k) => k > 0 && like(x).test(one));
  return i < 0 ? null : sentenceTimes(l.url, all)[i];
}
/** 会話で押して次の文へ進めた時：前の文の声を止め、続きの声があればその文の頭から鳴らす */
export function jumpVoiceTo(text: string): void {
  const l = speakingLine();
  const from = cueInLine(text);
  if (l && from !== null) Sound.voice(l.url, l.gain, { from });
  else stopVoice();
}
/** 押さずに待っている間に、声が次の文に入ったか */
export function voiceReached(text: string): boolean {
  const l = speakingLine();
  const pos = l && Sound.voicePos(l.url);
  const from = pos === null || pos === undefined ? null : cueInLine(text);
  return from !== null && pos! >= from;
}
