/**
 * オープニング（開会式の前。2026-12-03 本人が台本 v1 を OK）。
 * 主人公の夜（招待状・参加の理由を選ぶ）→ 同じ夜の 3 人（ロザリー・ダニー・エミリー）→ 街に届く封筒 → 到着の朝。
 * そのあと玄関ホールを歩いて会場へ（app/arrival.ts）。台詞と絵の名前は data/opening.json。
 * - 場面は全部飛ばせる（右上の「スキップ」で、残りの場面もまとめて飛ばす）。参加の理由を選ぶ前に飛ばした時は理由なし（自己紹介はいつもの文）。
 * - その周にいない人の場面は飛ばす（3 人は毎回必ず出る枠だが、開発者メニューで顔ぶれを指定した時のため）。
 * - 絵がない時は無地の背景、声がない時は表情に合わせた短い声で流れる（背景・脇役の立ち絵・声は 2026-12-03 に全部届いた）。
 */
import { G, type StoryLine } from '../app/game';
import { Sound } from '../audio/audio';
import { assetUrl, availableAssets } from '../assets/registry';
import { CONFIG, FINAL_DAY } from '../data/config';
import { fillNames, inCast } from '../data/characters';
import { lineText } from '../i18n/data';
import { t } from '../i18n/i18n';
import { choose, fade, h, preloadScene } from './dom';
import data from '../data/opening.json';
import { HERO_JOBS, JOB_QUESTION, jobText, jobsFor } from '../core/heroJob';
import { jobUnlocks } from '../app/entitlement';

/** f：主人公が女性の時の文（職業の場面の、呼ばれ方や語尾が変わる行） */
interface RawLine { s: string; t: string; e?: string; v?: string; f?: string }
interface Motive { id: string; label: string; line: string; e?: string }
/** 職業ごとの「主人公の夜」の 1 歩：背景の上の会話（bg の @room は主人公の部屋、{g} は性別）／招待状の一枚絵／参加の理由の 3 択 */
interface JobStep { bg?: string; lines?: RawLine[]; invitation?: boolean; motive?: boolean }
interface JobScene { invitation?: string; motiveSet?: string; motives?: Record<string, Motive>; steps: JobStep[] }
export interface OpeningData {
  cast: string[];
  hero: { bg: string; pre: RawLine[]; invitation: { cg: string; text: string }; mid: RawLine[]; question: string; motives: Motive[]; post: RawLine[];
    motiveSets?: Record<string, Motive[]>; jobScenes?: Record<string, JobScene> };
  scenes: { id: string; who: string; parts: { bg: string; lines: RawLine[] }[] }[];
  night: { cg: string; text: string };
  morning: { cg: string; lines: RawLine[] };
  voiceGain?: Record<string, number>;
}
export const OPENING = data as unknown as OpeningData;

/** 文に人数・日数・主人公の名前を入れる（英語の訳があれば訳を使う） */
export function fillOpening(ja: string): string {
  const s = G.state;
  const d1 = CONFIG.schedule[0];
  return fillNames(lineText(ja)).replace(/\{name\}/g, s?.hero.name ?? '').replace(/\{players\}/g, String(d1.players)).replace(/\{days\}/g, String(FINAL_DAY));
}

/** 台詞の声（public/assets/audio/voice/opening/<ID>）。届いていなければ無し */
const AUDIO = new Set(availableAssets());
const voiceOf = (id?: string): StoryLine['voice'] => {
  if (!id) return undefined;
  const path = `audio/voice/opening/${id}.mp3`;
  return AUDIO.has(path) ? { url: `${import.meta.env.BASE_URL}assets/${path}`, gain: OPENING.voiceGain?.[id] ?? 1 } : undefined;
};

export const toLines = (raw: RawLine[]): StoryLine[] => raw.map((l) => ({ speaker: l.s, text: fillOpening(G.state?.hero.gender === 'f' && l.f ? l.f : l.t), expr: l.e, voice: voiceOf(l.v) }));

/** 絵（背景・一枚絵）の名前が届いていれば使う */
const bgOf = (name: string): string | undefined => (assetUrl(`backgrounds/${name}`) ? name : undefined);
const cgOf = (name: string): string | null => assetUrl(`backgrounds/${name}`);

/**
 * 職業ごとの「主人公の夜」（data/opening.json の hero.jobScenes、2026-12-05）。背景が 1 枚でも届いていない職業は null（共通の場面で流す）。
 * 背景の @room は主人公の部屋（性別と職業の小物）、{g} は性別（ホストクラブとキャバクラ）
 */
function jobScene(job: string | null, g: 'm' | 'f'): JobScene | null {
  const js = job ? OPENING.hero.jobScenes?.[job] : undefined;
  if (!js) return null;
  const ok = js.steps.every((st) => !st.bg || st.bg === '@room' || !!assetUrl(`backgrounds/${st.bg.replace('{g}', g)}`));
  return ok ? js : null;
}

/** オープニングを流す。選んだ参加の理由（選ぶ前に飛ばした時は null）と、途中で飛ばしたかを返す */
/** 主人公の職業を選ぶ（参加の理由の後。オープニングを飛ばした時は、これだけ単独で出す） */
export async function chooseHeroJob(alone = false): Promise<string> {
  // 2周目の職業・特別な職業は、解放されている時だけ並ぶ（印で分かるように）
  const jobs = jobsFor(jobUnlocks(G.meta));
  return choose(t('opening.jobTitle'), h('div', null, alone ? t('opening.jobSkip') : fillOpening(JOB_QUESTION)), jobs.map((j) => ({ label: jobText(j, 'label', G.state?.hero.gender ?? 'm'), value: j.id as string, kind: 'secondary' as const, hint: j.tier === 2 ? t('opening.jobTier2') : j.tier === 3 ? t('opening.jobTier3') : undefined })), {});
}

export async function openingScreen(): Promise<{ motive: string | null; job: string | null; skipped: boolean }> {
  let skipped = false;
  const onSkip = () => { skipped = true; };
  const story = async (lines: StoryLine[], bg?: string) => { if (!skipped && lines.length) await G.ui.playStory(lines, { bg: bg ? bgOf(bg) : undefined, onSkip }); };
  const still = async (cg: string, lines: StoryLine[]) => {
    if (skipped) return;
    const url = cgOf(cg);
    const hide = url ? G.ui.showCg(url) : null;
    try { await G.ui.playStory(lines, { cg: !!url, onSkip }); } finally { hide?.(); }
  };
  const H = OPENING.hero;
  let motive: string | null = null;
  // 職業は参加者登録で選んである（2026-12-04 本人）。登録を通らない始め方（開発者メニュー・古いセーブ）だけ、ここで選ぶ
  const chosen = typeof G.state?.flags.heroJob === 'string' ? (G.state.flags.heroJob as string) : null;
  let job: string | null = chosen;
  // 主人公の部屋と招待状の寄りは性別で分かれる（2026-12-04 納品）。職業を選んだ後は机に職業の小物が載った部屋になる。
  // 2周目の職業は元の職業の小物。絵が無い組み合わせ（特別な職業）は、性別の部屋 → 共通の部屋の順に戻る。
  // 小物の部屋は design_1204/採用_オープニングの部屋_1204 から重ねた物（背景 → 壁 → 机 → 椅子。壁の小物と重ならないよう、背景の元のフックは消してある）
  const g = G.state?.hero.gender ?? 'm';
  const has = (n: string) => !!assetUrl(`backgrounds/${n}`);
  const room = (): string => {
    const d = job ? HERO_JOBS.find((x) => x.id === job) : null;
    const base = d ? d.base ?? d.id : null;
    // 絵を借りている職業（オタク・廃人）は、借りる先の職業の小物の部屋も候補にする
    const a = d?.art ? HERO_JOBS.find((x) => x.id === d.art) : null;
    const artBase = a ? a.base ?? a.id : null;
    return [base ? `${H.bg}_${g}_${base}` : '', artBase ? `${H.bg}_${g}_${artBase}` : '', `${H.bg}_${g}`].find((n) => n && has(n)) ?? H.bg;
  };
  const invitation = has(`${H.invitation.cg}_${g}`) ? `${H.invitation.cg}_${g}` : H.invitation.cg;
  // 職業ごとの「主人公の夜」（2026-12-05）。職業を先に決める必要があるので、まだ決まっていない始め方（開発者メニュー）だけ、ここで先に選ぶ
  // 選んだらすぐ状態にも入れる（主人公の立ち絵が職業の絵になる）
  if (!job && H.jobScenes) { job = await chooseHeroJob(true); if (G.state) G.state.flags.heroJob = job; }
  const js = jobScene(job, g);
  const bgName = (b: string) => (b === '@room' ? room() : b.replace('{g}', g));
  const jsInvitation = js?.invitation && has(js.invitation) ? js.invitation : invitation;
  Sound.bgm('night', 1200);
  // オープニングの絵（主人公の場面・招待状・3 人の場面・封筒・到着の朝）を、始まる前にまとめて読む。場面の途中で読み込みを待たないように
  const bgUrl = (n: string) => assetUrl(`backgrounds/${n}`);
  const heroBgs = js ? [...new Set(js.steps.filter((st) => st.bg).map((st) => bgName(st.bg!)))] : [room()];
  await preloadScene([...heroBgs.map(bgUrl), bgUrl(js ? jsInvitation : invitation), ...OPENING.scenes.filter((sc) => inCast(sc.who)).flatMap((sc) => sc.parts.map((pt) => bgUrl(pt.bg))), bgUrl(OPENING.night.cg), bgUrl(OPENING.morning.cg)]);
  await fade(false, 400);
  // 参加の理由の 3 択（職業で差し替えた選択肢）。選んだ一言をその場の背景で言う
  const askMotive = async (list: Motive[], bg: string) => {
    if (skipped) return;
    // 選ぶ間もその場の背景を出したまま（2026-12-05 本人。前は黒い画面だった）。一言を言い終えるまで後ろに残す
    const url = cgOf(bg);
    const hide = url ? G.ui.showCg(url) : null;
    try {
      const pick = await choose(t('opening.whyTitle'), h('div', null, fillOpening(H.question)), list.map((m) => ({ label: fillOpening(m.label), value: m.id, kind: 'secondary' as const })), {});
      motive = pick;
      const m = list.find((x) => x.id === pick)!;
      await story([{ speaker: 'hero', text: fillOpening(m.line), expr: m.e }], bg);
    } finally { hide?.(); }
  };
  if (js) {
    // 1. 主人公の夜（職業ごと）：仕事や学校の場面 → 招待状 → 参加の理由 → 最後の一言。どれも主人公の目から見た景色
    let last = room();
    const motives = (js.motiveSet ? H.motiveSets?.[js.motiveSet] : undefined) ?? H.motives;
    const list = motives.map((m) => js.motives?.[m.id] ?? m);
    for (const st of js.steps) {
      if (skipped) break;
      if (st.bg) { last = bgName(st.bg); await story(toLines(st.lines ?? []), last); }
      else if (st.invitation) { Sound.se('cardSlide'); await still(jsInvitation, [{ speaker: 'narrator', text: fillOpening(H.invitation.text) }]); }
      else if (st.motive) await askMotive(list, last);
    }
    await story(toLines(H.post), last);
  } else {
    // 1. 主人公の夜（職業の場面の絵が無い時の、共通の場面）
    await story(toLines(H.pre), room());
    if (!skipped) {
      Sound.se('cardSlide');
      await still(invitation, [{ speaker: 'narrator', text: fillOpening(H.invitation.text) }]);
    }
    await story(toLines(H.mid), room());
    await askMotive(H.motives, room());
    // 主人公の職業の一言（会話イベントの台詞が職業で変わる）。登録で選んでいなければ、ここで選ぶ
    if (!skipped) {
      job ??= await chooseHeroJob();
      const j = HERO_JOBS.find((x) => x.id === job)!;
      await story([{ speaker: 'hero', text: fillOpening(jobText(j, 'line', G.state?.hero.gender ?? 'm')), expr: j.e }, ...toLines(H.post)], room());
    }
  }
  // 2. 同じ夜の 3 人（その周にいる人だけ）
  for (const sc of OPENING.scenes) {
    if (skipped) break;
    if (!inCast(sc.who)) continue;
    await fade(true, 260, '');
    await fade(false, 260);
    for (const part of sc.parts) await story(toLines(part.lines), part.bg);
  }
  // 3. 街に届く封筒 → 到着の朝
  if (!skipped) {
    await fade(true, 260, '');
    await fade(false, 260);
    await still(OPENING.night.cg, [{ speaker: 'narrator', text: fillOpening(OPENING.night.text) }]);
  }
  if (!skipped) {
    Sound.bgm('morning', 1200);
    await fade(true, 400, '');
    await fade(false, 400);
    await still(OPENING.morning.cg, toLines(OPENING.morning.lines));
  }
  return { motive, job, skipped };
}
