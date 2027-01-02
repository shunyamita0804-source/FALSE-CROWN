/**
 * オブザーバーの放送・朝の一言・会場への案内・脱落の発表の声（2027-01-02 録音）。data/host_voice.json の lines（日本語の文 → 音源）で引く。
 * 競技の説明は data/tutorial_voice.json、大会の進行（開会式・集合など）は data/announcer.json で、ここには入れない。
 * 新しい放送を録ったら scripts/voice/install_observer.py が表に足す。台詞の場面（ui/screens.ts の playStory）は、表にあれば自動で鳴る。
 */
import { availableAssets } from '../assets/registry';
import table from '../data/host_voice.json';
import { Sound } from './audio';
import { voiceSource } from './voice';

interface Clip { file: string; gain: number }
const T = table as unknown as { dir: string; lines: Record<string, Clip> };
const files = new Set(availableAssets());
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** 名前やラウンドの番号が差し込まれる文（「ラウンド{n}は、ここで終わりです。」）は型で照らす。長い文から順に見る */
const TPL: [RegExp, Clip][] = Object.entries(T.lines).filter(([k]) => k.includes('{'))
  .sort(([a], [b]) => b.length - a.length).map(([k, c]) => [new RegExp(`^${k.split(/\{[^}]*\}/).map(esc).join('.*?')}$`), c]);

/** 画面に出す文の声。録っていなければ null */
export function hostClip(shown: string): { url: string; gain: number } | null {
  const src = voiceSource(shown);
  // 「本日の脱落者は、〇〇です。」は名前ごとに録ってあるので、差し込み後の文を先に引く
  const c = T.lines[shown] ?? (src ? T.lines[src] ?? TPL.find(([re]) => re.test(src))?.[1] : undefined);
  const path = c ? `${T.dir}/${c.file}` : '';
  return c && files.has(path) ? { url: `${import.meta.env.BASE_URL}assets/${path}`, gain: c.gain } : null;
}

/** 台詞の場面の外（お知らせの帯・競技の画面）で、その文の声を鳴らす。録っていなければ何もしない */
export function sayHost(shown: string): void {
  const c = hostClip(shown);
  if (c) Sound.voice(c.url, c.gain, { duck: true });
}
