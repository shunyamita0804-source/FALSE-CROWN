/**
 * クラウン・アウトブレイクの説明（音声付きの説明の仕組み ui/voicetut.ts。ゲート・ハイストと同じ水準）。
 * - 声は未収録。台本と字幕は data/tutorial_voice.json の matches.ob（声の置き場 audio/voice/gm/ob/）。
 *   収録を置けば、そのまま声に合わせて図が動く（今は字幕の長さから見積もった時間で動く）。
 * - 声では変わりうる数（ラウンド数・秒・点・上限）を言わず、図に出す（docs/voice_production.md の決まり）。
 * - 段階：題 → 町（4 施設・倉庫・診療所）→ 端末と開始役職 → 1 ラウンドの流れ → 回収の点 → 感染と仮の点
 *   → 治療と支援 → 管理人の窓口 → 順位 → 練習（一人きりの施設で回収する）。
 * - 図は本番と同じ町の地図（ui/games/ob.ts の townMap）と札。顔は大会の参加者。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { shortName } from '../core/state';
import { ALL_IDS, NPC_BY_ID, type CharId, type NpcId } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { AREAS, OB_CONF, OB_ROUNDS, type Area, type Dest } from '../matches/ob';
import { face } from './art';
import { h } from './dom';
import { destIcon, destName, roleBadge, statusBadge, townMap } from './games/ob';
import { focus as vtFocus, type TutCtx, type VoicedGuide } from './voicetut';

const PTS = OB_CONF.pts;
const focus = (root: ParentNode, sel: string | null) => vtFocus(root, sel, 'hsv-hl');
const nm = (id: CharId) => (id === 'hero' ? t('ob.me') : G.state ? shortName(G.state, id) : NPC_BY_ID[id as NpcId]?.name ?? id);

/** 説明に出す人（大会の参加者。足りなければ全員から）。主人公を先頭に */
function cast(ctx: TutCtx): CharId[] {
  const base = (ctx.players?.length ? ctx.players : ALL_IDS) as CharId[];
  const list: CharId[] = base.includes('hero') ? ['hero', ...base.filter((x) => x !== 'hero')] : [...base];
  for (const id of ALL_IDS) if (list.length < 11 && !list.includes(id)) list.push(id);
  return list.slice(0, Math.max(6, Math.min(12, list.length)));
}

const fact = (k: string, big: string | HTMLElement, small: string) => h('div', { class: 'tg-fact hsv-fact', 'data-f': k }, typeof big === 'string' ? h('b', null, big) : big, h('small', null, small));
const chip = (p: CharId, extra?: HTMLElement | null) => h('div', { class: `cg-chip ob-chip${p === 'hero' ? ' me' : ''}` }, face(p), h('span', { class: 'nm' }, nm(p)), extra ?? null);

/** 地図の上に顔を置く図（説明用。本番の公開と同じ並び） */
function mapWith(place: Partial<Record<Dest, CharId[]>>, opts: { mine?: Dest | null; counts?: boolean } = {}): HTMLElement {
  const m = townMap({ mine: opts.mine ?? null, counts: opts.counts ? Object.fromEntries(AREAS.map((a) => [a, place[a]?.length ?? 0])) as Record<Area, number> : undefined });
  for (const [d, ids] of Object.entries(place) as [Dest, CharId[]][]) for (const p of ids) m.slots[d]?.append(chip(p));
  return h('div', { class: 'obv-stage' }, m.el);
}

export function obVoiced(ctx: TutCtx = {}): VoicedGuide {
  const ids = cast(ctx);
  const [me, a, b, c, d, e] = ids;
  return {
    get name() { return t('eng.ob.name'); },
    steps: [
      {
        id: 'title', title: t('vt.ob.title'),
        build: () => ({ el: h('div', { class: 'vt-titlecard' }, h('small', null, `DAY ${G.state?.lineup?.main?.[(G.state?.day ?? 2) - 1] === 'ob' ? G.state!.day : 2}  CROWN MATCH`), h('b', null, t('eng.ob.name')), getLang() === 'ja' ? h('span', null, 'CROWN OUTBREAK') : null) }),
      },
      {
        // 町：4 施設・安全な倉庫・診療所
        id: 'town', title: t('vt.ob.tTown'),
        build: () => {
          const el = mapWith({});
          return {
            el,
            cues: [
              { at: 0.05, run: () => focus(el, AREAS.map((x) => `.ob-spot.p-${x}, .ob-place.p-${x}`).join(', ')) },
              { at: 0.55, run: () => focus(el, '.p-safe') },
              { at: 0.8, run: () => focus(el, '.p-clinic') },
            ],
          };
        },
      },
      {
        // 端末と開始役職（本人にしか見えない）
        id: 'roles', title: t('vt.ob.tRoles'),
        build: () => {
          const el = h('div', { class: 'tg-facts vt-facts hsv-facts wide' },
            fact('dev', '📱', t('vt.ob.fDevice')),
            fact('normal', roleBadge('normal')!, t('vt.ob.fNormal')),
            fact('carrier', roleBadge('carrier')!, t('vt.ob.fCarrier', { n: OB_CONF.roles.carrier })),
            fact('healer', roleBadge('healer')!, t('vt.ob.fHealer', { n: OB_CONF.roles.healer })),
            fact('secret', '？', t('vt.ob.fSecret')));
          return {
            el,
            cues: [
              { at: 0.02, run: () => focus(el, '[data-f="dev"]') },
              { at: 0.3, run: () => focus(el, '[data-f="normal"]') },
              { at: 0.45, run: () => focus(el, '[data-f="carrier"], [data-f="healer"]') },
              { at: 0.8, run: () => focus(el, '[data-f="secret"]') },
            ],
          };
        },
      },
      {
        // 1 ラウンドの流れ：相談 → 秘密に登録 → 一斉公開
        id: 'flow', title: t('vt.ob.tFlow'),
        build: () => {
          const el = h('div', { class: 'col hsv-flowfig' },
            h('div', { class: 'cgv-flow' },
              h('div', { class: 'cgv-step', 'data-f': 'talk' }, h('b', null, t('vt.ob.fTalk')), h('small', null, t('vt.ob.fTalkNote', { sec: OB_CONF.consultSec }))),
              h('span', { class: 'tg-arrow' }, '→'),
              h('div', { class: 'cgv-step', 'data-f': 'reg' }, h('b', null, t('vt.ob.fReg')), h('small', null, t('vt.ob.fRegNote'))),
              h('span', { class: 'tg-arrow' }, '→'),
              h('div', { class: 'cgv-step', 'data-f': 'open' }, h('b', null, t('vt.ob.fOpen')), h('small', null, t('vt.ob.fOpenNote')))),
            h('div', { class: 'tg-facts vt-facts hsv-facts' }, fact('rounds', String(OB_ROUNDS), t('vt.ob.fRounds'))));
          return {
            el,
            cues: [
              { at: 0.02, run: () => focus(el, '[data-f="talk"]') },
              { at: 0.35, run: () => focus(el, '[data-f="reg"]') },
              { at: 0.7, run: () => focus(el, '[data-f="open"]') },
              { at: 0.9, run: () => focus(el, '[data-f="rounds"]') },
            ],
          };
        },
      },
      {
        // 回収の点：一人きりなら多い、一緒なら少し減る、倉庫は安全で少なめ
        id: 'collect', title: t('vt.ob.tCollect'),
        build: () => {
          const el = h('div', { class: 'col obv-col' },
            mapWith({ park: [me], cinema: [a, b], safe: [c] }, { counts: true }),
            h('div', { class: 'tg-facts vt-facts hsv-facts' },
              fact('solo', `+${PTS.solo}`, t('vt.ob.fSolo')),
              fact('shared', `+${PTS.shared}`, t('vt.ob.fShared')),
              fact('safe', `+${PTS.safe}`, t('vt.ob.fSafe'))));
          return {
            el,
            cues: [
              { at: 0.05, run: () => focus(el, '.p-park, [data-f="solo"]') },
              { at: 0.4, run: () => focus(el, '.p-cinema, [data-f="shared"]') },
              { at: 0.72, run: () => focus(el, '.p-safe, [data-f="safe"]') },
            ],
          };
        },
      },
      {
        // 感染：開始時の感染者と同じ施設で回収するとうつることがある（町全体で上限）。感染中の点は仮、終わりに半分
        id: 'infect', title: t('vt.ob.tInfect'),
        build: () => {
          const el = h('div', { class: 'col obv-col' },
            mapWith({ market: [d, me], station: [e] }),
            h('div', { class: 'tg-facts vt-facts hsv-facts' },
              fact('cap', String(OB_CONF.infect.perRound), t('vt.ob.fCap')),
              fact('tell', statusBadge('infected')!, t('vt.ob.fTell')),
              fact('pend', t('vt.ob.fPendBig'), t('vt.ob.fPend')),
              fact('half', '½', t('vt.ob.fHalf'))));
          return {
            el,
            cues: [
              { at: 0.03, run: () => focus(el, '.p-market') },
              { at: 0.3, run: () => focus(el, '[data-f="cap"]') },
              { at: 0.5, run: () => focus(el, '[data-f="tell"], [data-f="pend"]') },
              { at: 0.8, run: () => focus(el, '[data-f="half"]') },
            ],
          };
        },
      },
      {
        // 治療（互いを選んだ時だけ）と支援
        id: 'help', title: t('vt.ob.tHelp'),
        build: () => {
          const el = h('div', { class: 'tg-facts vt-facts hsv-facts wide' },
            fact('treat', destIcon('clinic', 'ob-ic big'), t('vt.ob.fTreat')),
            fact('both', '⇄', t('vt.ob.fBoth', { n: PTS.treat })),
            fact('support', destIcon('support', 'ob-ic big'), t('vt.ob.fSupport', { cap: PTS.supportRoundCap })));
          return {
            el,
            cues: [
              { at: 0.02, run: () => focus(el, '[data-f="treat"]') },
              { at: 0.35, run: () => focus(el, '[data-f="both"]') },
              { at: 0.7, run: () => focus(el, '[data-f="support"]') },
            ],
          };
        },
      },
      {
        // 管理人の窓口：感染警報・防護具（メダル）。参加者どうしのメダルのやり取りは無い
        id: 'desk', title: t('vt.ob.tDesk'),
        build: () => {
          const el = h('div', { class: 'tg-facts vt-facts hsv-facts wide' },
            fact('alarm', t('vt.ob.fAlarmBig', { n: OB_CONF.desk.alarm }), t('vt.ob.fAlarm')),
            fact('guard', t('vt.ob.fGuardBig', { n: OB_CONF.desk.guard }), t('vt.ob.fGuard')),
            fact('nopiece', '✕', t('vt.ob.fNoPiece')));
          return {
            el,
            cues: [
              { at: 0.05, run: () => focus(el, '[data-f="alarm"]') },
              { at: 0.4, run: () => focus(el, '[data-f="guard"]') },
              { at: 0.78, run: () => focus(el, '[data-f="nopiece"]') },
            ],
          };
        },
      },
      {
        // 順位：最後の得点。開始時の感染者に補償。同点はアセンブルパズルの優先順位
        id: 'score', title: t('vt.ob.tScore'),
        build: () => {
          const prio = G.state?.tiePriority;
          const mine = prio ? prio.indexOf('hero') + 1 : 0;
          const el = h('div', { class: 'tg-facts vt-facts hsv-facts wide' },
            fact('sum', 'Σ', t('vt.ob.fSum')),
            fact('bonus', `+${PTS.carrierBonus}`, t('vt.ob.fBonus')),
            fact('eq', '＝', mine > 0 ? t('vt.cg.fTieMine', { n: mine }) : t('vt.cg.fTie')));
          return {
            el,
            cues: [
              { at: 0.02, run: () => focus(el, '[data-f="sum"]') },
              { at: 0.4, run: () => focus(el, '[data-f="bonus"]') },
              { at: 0.75, run: () => focus(el, '[data-f="eq"]') },
            ],
          };
        },
      },
      {
        // 練習：誰もいない施設を選んで回収する（成績に関係しない）
        id: 'practice', title: t('vt.ob.tPractice'),
        build: () => {
          let done: () => void = () => undefined;
          const task = new Promise<void>((res) => { done = res; });
          const others: Partial<Record<Dest, CharId[]>> = { park: [a, b], market: [c], station: [d] };
          const wrap = h('div', { class: 'col obv-col obv-practice' });
          const banner = h('div', { class: 'hsv-banner' });
          let finished = false;
          const promptEl = () => wrap.closest('.vt')?.querySelector('.vt-prompt') ?? null;
          const draw = (pick: Area | null) => {
            const place: Partial<Record<Dest, CharId[]>> = {};
            for (const [k, v] of Object.entries(others)) place[k as Dest] = [...(v ?? [])];
            if (pick) (place[pick] ??= []).push(me);
            const stage = mapWith(place, { mine: pick, counts: !!pick });
            if (!pick) for (const x of AREAS) {
              const spot = stage.querySelector<HTMLElement>(`.ob-spot.p-${x}, .ob-place.p-${x}`);
              if (!spot) continue;
              spot.classList.add('obv-pick');
              spot.addEventListener('click', () => choose(x));
            }
            wrap.replaceChildren(stage, banner);
            if (!pick) focus(wrap, '.obv-pick');
          };
          const choose = (x: Area) => {
            if (finished) return;
            finished = true;
            Sound.se('confirm');
            const alone = !(others[x]?.length);
            draw(x);
            banner.textContent = alone ? t('vt.ob.prAlone', { place: destName(x), n: PTS.solo }) : t('vt.ob.prShared', { place: destName(x), n: PTS.shared });
            banner.classList.add('on');
            promptEl()?.replaceChildren(alone ? t('vt.ob.prDone') : t('vt.ob.prDoneShared'));
            Sound.se('result');
            setTimeout(done, 1800);
          };
          draw(null);
          return { el: wrap, task, final: true, prompt: t('vt.ob.doPick') };
        },
      },
    ],
  };
}
