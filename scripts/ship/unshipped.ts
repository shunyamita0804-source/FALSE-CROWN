/**
 * 公開データ（dist）に入れない素材（2027-01-02 本人「公開データを軽くする」。上限は GitHub Pages の 1GB）。
 * 元のファイルは public/assets/ に残す。ビルドの時に dist から外し、素材の一覧（virtual:asset-list）にも載せない。
 *
 * 外すのは次の 3 つだけ。どれも、今の作りでは鳴らない・出ない物：
 * 1. 小さな出来事の台詞の声：一言集に任せると決めた場面（audio/voiceScope.ts）の、録音済みの台詞。
 *    台詞の文が QUIET の表にしか無い時だけ外す。ほかの表にも同じ文があれば残す（会話の入口と出口の声は範囲に関係なく鳴るため）。
 * 2. どの表からも引かない声：voice_lines.json の expr（読む所が無い）・使わないと印を付けた一言集（off）・表に無い番号。
 * 3. 使っていない絵（unused_art.json）。名前が src のどこにも出てこない物だけ。
 *
 * 毎回データから計算するので、場面をフルボイスの範囲に足せば、その声は次のビルドから自動で公開データに戻る。
 * 【注意】QUIET の表の台詞を、会話の入口・出口（ui/talk.ts の FORCE・ANY）や出来事の後の一言（core/afterline.ts の noteAfter）で
 * 出すように変える時は、その表を QUIET から外すこと。外し忘れると、公開版でだけ一言集の声に替わる。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isFullVoice } from '../../src/audio/voiceScope';
import hitokoto from '../../src/data/hitokoto.json' with { type: 'json' };
import voice from '../../src/data/voice.json' with { type: 'json' };
import voiceLines from '../../src/data/voice_lines.json' with { type: 'json' };
import art from './unused_art.json' with { type: 'json' };

/** 台詞の声を鳴らさない（一言集だけの）場面の表。ui/screens.ts の playStory か、頭の上の吹き出しにだけ出る */
export const QUIET: ReadonlySet<string> = new Set([
  'life', 'life_scenes', 'life_scenes_1216', 'life_late', 'life_after', 'approach_talk', 'night_out', 'night_circle',
  'wc_knock', 'wash_events', 'wing', 'gather_talk', 'ripple', 'talk_events',
].map((n) => `src/data/${n}.json`));
/** 声の表そのもの（台詞の文が鍵や控えとして入っているだけで、画面に出す所ではない） */
const TABLES = new Set(['voice_lines', 'voice_lock', 'voice_cues', 'hitokoto'].map((n) => `src/data/${n}.json`));

interface Clip { file: string }
type Lines = Record<string, { dir: string; lines?: Record<string, Clip>; expr?: Record<string, Clip>; hitokoto?: Record<string, Clip> }>;
const CHARS = (voiceLines as unknown as { characters: Lines }).characters;
const HK = (hitokoto as unknown as { characters: Record<string, Record<string, { off?: boolean }>> }).characters;
const COMMON = (voice as unknown as { characters: Record<string, { dir: string; clips?: Record<string, Clip>; extra?: Record<string, Clip> }> }).characters;

const walk = (dir: string, out: string[] = []): string[] => {
  for (const n of readdirSync(dir)) {
    const p = `${dir}/${n}`;
    if (statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
};

/** 声を鳴らすかもしれない所に出てくる文（QUIET と声の表を除く、データとプログラムの中の全部の文） */
export function spokenTexts(): Set<string> {
  const out = new Set<string>();
  const eat = (o: unknown): void => {
    if (typeof o === 'string') out.add(o);
    else if (o && typeof o === 'object') Object.values(o).forEach(eat);
  };
  for (const p of walk('src')) {
    if (p.endsWith('.json')) { if (!QUIET.has(p) && !TABLES.has(p)) eat(JSON.parse(readFileSync(p, 'utf8'))); }
    else if (p.endsWith('.ts')) for (const x of readFileSync(p, 'utf8').split(/['"`]/)) out.add(x);
  }
  return out;
}

/** 名前の差し込み口を、どんな言葉でもよいとして照らす型（audio/voice.ts の templates と同じ） */
const pattern = (k: string): RegExp => new RegExp(`^${k.split(/\{[^}]*\}/).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*?')}$`);

/** 公開データに入れない声（public/assets/ からの道のり） */
export function unshippedVoice(): Set<string> {
  const spoken = spokenTexts();
  const texts = [...spoken].filter((x) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(x));
  const keep = new Set<string>();
  const all = new Set<string>();
  for (const [id, c] of Object.entries(CHARS)) {
    for (const [text, clip] of Object.entries(c.lines ?? {})) {
      const p = `${c.dir}/${clip.file}`;
      all.add(p);
      const re = text.includes('{') ? pattern(text) : null;
      if (isFullVoice(text) || spoken.has(text) || (re && texts.some((x) => re.test(x)))) keep.add(p);
    }
    for (const [code, clip] of Object.entries(c.hitokoto ?? {})) {
      const p = `audio/voice/${id}/${clip.file}`;
      all.add(p);
      if (HK[id]?.[code] && !HK[id][code].off) keep.add(p);
    }
  }
  for (const c of Object.values(COMMON)) for (const clip of [...Object.values(c.clips ?? {}), ...Object.values(c.extra ?? {})]) keep.add(`${c.dir}/${clip.file}`);
  // 人の声のフォルダにあって、どの表からも引かない物（expr を含む）
  for (const p of walk('public/assets/audio/voice')) if (/\/npc_[^/]+\/(lines|hitokoto|expr)\//.test(p) && p.endsWith('.mp3')) all.add(p.slice('public/assets/'.length));
  return new Set([...all].filter((p) => !keep.has(p)));
}

/** 公開データに入れない素材の全部 */
export const unshipped = (): Set<string> => new Set([...unshippedVoice(), ...art.files]);

/** 公開データの大きさ（バイト。プログラムは含まない） */
export function shippedBytes(skip: ReadonlySet<string> = unshipped()): number {
  return walk('public').reduce((n, p) => n + (skip.has(p.slice('public/assets/'.length)) ? 0 : statSync(p).size), 0);
}

export const artName = (p: string): string => basename(p).replace(/\.\w+$/, '');
export const srcPath = (p: string): string => join('public', 'assets', p);
