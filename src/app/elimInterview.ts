/**
 * 脱落者インタビューの場面（2026-12-11 本人）。中身は core/elimInterview.ts、台詞は data/elim_interview.json。
 * - NPC：奈落マッチの結果と脱落の発表の後、館を出る前の本人に番組のスタッフが話を聞く。アップ絵を出したまま、
 *   スタッフの問い（声だけ・絵なし）→ 本人の答え。声は無し（字幕。頭に一言集の短い声が鳴るだけ）。
 *   最後の答えは翌朝の番組の「昨夜、館を去った」で流す（tv.elimWord）。
 * - 主人公：この大会の振り返り（日ごとの順位）→ 最後のひと言を選ぶ → 友好度の高い人の見送り（いなければ誰も来ない）。
 * 場所は奈落棟の告白部屋（専用の絵が無ければ生活棟の告白部屋の絵）。
 */
import { G, type StoryLine } from './game';
import { fillLine } from './life';
import { choose } from '../ui/dom';
import { bgUrl } from '../ui/art';
import { MATCHES } from '../matches/registry';
import { mainOf, prisonOf } from '../core/lineup';
import { HERO_WORDS, heroLastWord, heroRecap, heroSendOff, heroWordLabel, npcInterview, plainMatchName, type HeroLastWord, type InterviewLine } from '../core/elimInterview';
import { tvOf } from '../core/tvshow';
import { t } from '../i18n/i18n';
import type { CharId } from '../data/characters';

const bg = () => (bgUrl('abyss_confession_room') ? 'abyss_confession_room' : 'confession_room');
const nameOfMatch = (id: string | null | undefined): string | undefined => (id ? MATCHES[id]?.name : undefined);
const toStory = (lines: InterviewLine[]): StoryLine[] => lines.map((l) => ({ speaker: l.speaker, text: fillLine(l.text), expr: l.expr }));

export async function npcInterviewScene(out: CharId): Promise<void> {
  const s = G.state!;
  const lines = npcInterview(s, out, { main: nameOfMatch(mainOf(s, s.day)), prison: nameOfMatch(prisonOf(s, s.day)) });
  // 翌朝の番組で流す最後のひと言（応援か、締めの言葉）
  const last = [...lines].reverse().find((l) => l.speaker === out);
  if (last) {
    const tv = tvOf(s);
    tv.elimWord ??= {};
    tv.elimWord[s.day] = { who: out, text: fillLine(last.text) };
  }
  await G.ui.playStory(toStory(lines), { bg: bg(), keepBust: out, plainHk: true });
  G.save();
}

export async function heroInterviewScene(): Promise<void> {
  const s = G.state!;
  const names = (id: string) => {
    if (id === 'main') return plainMatchName(nameOfMatch(mainOf(s, s.day)) ?? '');
    if (id === 'prison') return plainMatchName(nameOfMatch(prisonOf(s, s.day)) ?? '');
    return nameOfMatch(id) ?? id;
  };
  await G.ui.playStory(toStory(heroRecap(s, names)), { bg: bg(), keepBust: 'hero' });
  // 選ぶ間も部屋の絵を後ろに出しておく（真っ黒にしない）
  const u = bgUrl(bg());
  const off = u ? G.ui.showCg(u) : () => {};
  const w = await choose<HeroLastWord>(t('elimIv.askTitle'), t('elimIv.askText'), HERO_WORDS.map((x, i) => ({ label: heroWordLabel(x), value: x, kind: i === 0 ? 'primary' as const : undefined })), { cancel: 'fun' });
  off();
  await G.ui.playStory(toStory(heroLastWord(w)), { bg: bg(), keepBust: 'hero' });
  // 見送り：残る人の絵に替わる（誰も来なければ地の文だけ）
  await G.ui.playStory(toStory(heroSendOff(s)), { bg: bg() });
}
