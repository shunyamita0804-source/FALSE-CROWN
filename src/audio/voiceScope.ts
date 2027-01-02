/**
 * フルボイスで鳴らす台詞の範囲（2026-12-11 本人「小イベントはボイス入ってるが、一言の言い回しで対応したい。
 * 差が激しくなるからフルボイス、一言の対応ははっきり分けよう」）。
 *
 * フルボイス＝その人と向き合う大きな場面：自己紹介と周りの反応・個室の夜・恋人の場面・アロー・ナイト・物語の出来事・
 * 誕生日・夜の大きな出来事（はったり・ラジオ・嘆願）・特別な会話イベント（spec_*）・エンディングとトゥルーエンド・朝の番組の進行（2027-01-02 本人）。
 * それ以外（雑談・会話イベント・NPC どうし・困りごと・水回り・夜に館内で会う・贈り物・朝の団結・番組など）は、
 * 録音済みでも台詞の声は鳴らさず、一言集（data/hitokoto.json）の短い声を頭に鳴らすだけ。
 * 会話の入口と出口（あいさつ・呼びかけ・別れ際）は talk.ts が any で引くので、この範囲に関係なく録音どおり鳴る。
 * 音にも画面にも依存しない（テストから使う）。
 */
import introductions from '../data/introductions.json';
import jobReactions from '../data/job_reactions.json';
import fame from '../data/fame.json';
import life from '../data/life.json';
import lover from '../data/lover.json';
import arrowNight from '../data/arrow_night.json';
import storyEvents from '../data/story_events.json';
import birthday from '../data/birthday.json';
import nightEvents from '../data/night_events.json';
import talkEvents from '../data/talk_events.json';
import endingMates from '../data/ending_mates.json';
import endingTrue from '../data/ending_true.json';
import tvshow from '../data/tvshow.json';

type J = unknown;
const FULL = new Set<string>();
const collect = (o: J): void => {
  if (typeof o === 'string') FULL.add(o);
  else if (Array.isArray(o)) for (const v of o) collect(v);
  else if (o && typeof o === 'object') for (const v of Object.values(o as Record<string, J>)) collect(v);
};

collect(introductions);
collect(arrowNight);
collect(storyEvents);
collect(birthday);
collect(nightEvents);
collect(lover);
collect(endingMates);
collect(endingTrue);
// 朝の番組のスタジオの4人（録ってあるのは名前の入らない進行の台詞だけ。館の人の告白部屋・合コンの台詞は前と同じく一言集）
collect((tvshow as unknown as { show: J }).show);
const F = fame as unknown as Record<string, J>;
for (const k of ['reactions', 'generic', 'scenes']) collect(F[k]);
// 主人公の職業への反応も、自己紹介の周りの反応と同じ場面
collect((jobReactions as unknown as { intro: J }).intro);
for (const p of Object.values((life as unknown as { people: Record<string, { night?: J }> }).people)) collect(p.night);
for (const [id, ev] of Object.entries((talkEvents as unknown as { events: Record<string, J> }).events)) if (id.startsWith('spec_')) collect(ev);

/** その文（差し込み前の元の文）がフルボイスの場面の台詞か */
export const isFullVoice = (src: string): boolean => FULL.has(src);
