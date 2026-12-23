/** 食事の出来事の画面（決まりは core/mealScene.ts、台詞は data/meal_scenes.json） */
import { G, type StoryLine } from './game';
import { fillLine } from './life';
import { choose } from '../ui/dom';
import { t } from '../i18n/i18n';
import { shortName } from '../core/state';
import type { NpcId } from '../data/characters';
import { mealBeat, settleMeal, soloMeal, type MealBeat, type MealLine } from '../core/mealScene';

/** 台詞の {you} は主人公の名前（「{you}さん」のように、さんは台詞の側に書く） */
const callYou = (text: string) => text.replaceAll('{you}', '{player}');

/** 表情の無い行は地の文 */
const story = (npc: NpcId, name: string, ls: readonly MealLine[]): StoryLine[] =>
  ls.map(([text, expr]) => (expr ? { speaker: npc, text: fillLine(callYou(text)), expr } : { speaker: 'narrator', text: fillLine(text.replaceAll('{name}', name)) }));

/** 一緒に食べた人との短い出来事を 1 つ */
export async function mealScene(at: NpcId[]): Promise<void> {
  const s = G.state;
  if (!s) return;
  const beat = mealBeat(s, at);
  if (!beat) return;
  const name = shortName(s, beat.npc);
  const chime: StoryLine[] = beat.chime ? [{ speaker: beat.chime.npc, text: fillLine(callYou(beat.chime.line[0])), expr: beat.chime.line[1] }] : [];
  if (!beat.scene) {
    await G.ui.playStory([...smallLines(beat, name), ...chime]);
    settleMeal(s, beat, null);
    G.save();
    return;
  }
  const sc = beat.scene;
  await G.ui.playStory(story(beat.npc, name, sc.pre));
  const pick = await choose(t('after.mealTitle'), t('after.mealQ'), sc.options.map((o, i) => ({ label: fillLine(o.label.replaceAll('{name}', name)), value: i, kind: 'secondary' as const })), {});
  if (G.state !== s) return;
  await G.ui.playStory([...story(beat.npc, name, sc.options[pick].react), ...chime]);
  settleMeal(s, beat, pick);
  G.save();
}

function smallLines(beat: MealBeat, name: string): StoryLine[] {
  const sm = beat.small;
  const narr: StoryLine = { speaker: 'narrator', text: t(`mealev.${sm?.kind ?? 'plain'}`, { name }) };
  return sm?.line ? [narr, ...story(beat.npc, name, [sm.line])] : [narr];
}

/** ひとりの食事：短い地の文（無ければふつうの文） */
export async function soloMealScene(): Promise<void> {
  const s = G.state;
  const text = s && soloMeal(s);
  if (text) await G.ui.playStory([{ speaker: 'narrator', text: fillLine(text) }]);
}
