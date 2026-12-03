/**
 * 新クラウン・インサイトの「会場の時間」（ui/hall.ts の競技ごとの部品。docs/cin.md）。
 *
 * - 準備（180 秒）：全員が実際に受付室へ歩いて、管理人のくじを引く（A/B/C）。NPC もそれぞれの時刻に受付へ歩いて引き、ホールへ戻る。
 *   ホールのコマンドは「話す」「組む」だけ。まだ引いていない時は帯に案内を出す。時間切れの未抽選者は、その場で受付の扱いで引く（エンジンの準備完了）。
 * - 問題間の休憩（90 秒）：ホールで話す・組む。順位はスクリーンで見られる。
 * - 組む：別チームの人と「答えが分かったら受付室で教え合う」約束。見返り（ピース・救いのメダル）は競技の後に払う（払わないこともできる。本人の決定 2026-12-03）。
 *   約束は行動を縛らない（守るかは本人しだい）。
 */
import { G } from '../../app/game';
import { Sound } from '../../audio/audio';
import { rel, rngOf, shortName } from '../../core/state';
import type { MatchSlot } from '../../core/types';
import type { CharId, NpcId } from '../../data/characters';
import { t } from '../../i18n/i18n';
import { CIN, cinTeamOf, dealsOf, type CinState, type TeamId } from '../../matches/cin';
import { isTrueAlly } from '../../core/friendship';
import { HALL } from '../../world/meeting';
import { RECEPTION, SERVICE_TILE } from '../../world/reception';
import { dirTo, moveActor, setPathTo, setRouteTo, speedOf } from '../../world/sim';
import { choose, h, toast } from '../dom';
import type { DeskHooks } from '../desk';
import { nearHero, type HallCommand, type HallHooks, type HallTalkApi } from '../hall';
import type { MatchUi } from '../matchui';

type Plan = 'idle' | 'going' | 'drawing' | 'back' | 'done';

/** チームの色（くじ・帯の印） */
export const TEAM_CLS: Record<TeamId, string> = { A: 'cin-a', B: 'cin-b', C: 'cin-c' };

/** くじの札（画面で描く仮の絵。素材が届いたら差し替え） */
export function lotCard(team: TeamId): HTMLElement {
  return h('div', { class: `cin-lot ${TEAM_CLS[team]}` }, h('small', null, t('cin.lotHead')), h('b', null, team));
}

export function cinHall(slot: MatchSlot, ui: MatchUi): HallHooks {
  const s = G.state!;
  const st = () => slot.state as CinState;
  const eng = ui.engine;
  const phase = () => st().phase;
  const prep = () => phase() === 'prep';
  const npcs = slot.players.filter((p): p is NpcId => p !== 'hero' && !!s.actors[p]?.alive);
  const hashOf = (id: string) => { let x = 11 + st().qi; for (const c of id) x = (x * 31 + c.charCodeAt(0)) >>> 0; return x; };
  const plan = new Map<NpcId, Plan>();
  const at = new Map<NpcId, number>();
  /** くじを引きに行く時刻（ミリ秒、準備の始まりから）。早い人・遅い人がばらける */
  const drawAt = (id: NpcId) => 1200 + (hashOf(id) % 17) * 1200;
  const nm = (id: CharId) => shortName(s, id);
  const team = (id: CharId) => st().team[id] as TeamId | undefined;
  const deskSpot = (id: NpcId) => ({ x: SERVICE_TILE.x + ((hashOf(id) % 3) - 1), y: SERVICE_TILE.y });
  /** 主人公に持ちかける約束（別チームで、主人公を信頼している人。一度だけ） */
  const asked = new Set<NpcId>();
  const wantsDeal = (id: NpcId) => !asked.has(id) && !!team('hero') && !!team(id) && team(id) !== team('hero') && !dealsOf(st(), id).includes('hero') && (isTrueAlly(s, id) || rel(s, id, 'hero').trust >= CIN.npc.dealTrust + 8);

  // ---------- NPC の動き ----------
  const move = (dt: number) => {
    const el = ui.elapsed();
    for (const id of npcs) {
      const a = s.actors[id];
      let p = plan.get(id) ?? (team(id) ? 'done' : 'idle');
      if (prep()) {
        if (p === 'idle' && el >= drawAt(id) && !team(id)) {
          p = 'going';
          setRouteTo(s, a, RECEPTION, deskSpot(id));
        }
        if (p === 'going') {
          if (a.pos.room === RECEPTION && !a.path.length && !a.step) {
            const g = deskSpot(id);
            if (Math.abs(a.pos.x - g.x) + Math.abs(a.pos.y - g.y) > 1 && setPathTo(s, a, g.x, g.y)) { /* 受付台の前へ */ }
            else { p = 'drawing'; at.set(id, s.simTime); a.pos.dir = 'up'; }
          } else if (a.pos.room !== RECEPTION && !a.route.length && !a.step) setRouteTo(s, a, RECEPTION, deskSpot(id));
        }
        if (p === 'drawing' && s.simTime - (at.get(id) ?? 0) > 1200) {
          if (eng.validate(slot.state, id, { t: 'draw' })) eng.submit(slot.state, id, { t: 'draw' });
          p = 'back';
          const spot = { x: 8 + (hashOf(id) % 20), y: 7 + (hashOf(id) % 5) };
          setRouteTo(s, a, HALL, spot);
        }
        if (p === 'back' && a.pos.room === HALL && !a.route.length && !a.path.length && !a.step) p = 'done';
      }
      plan.set(id, p);
      // 主人公に話がある人は近づいてくる
      if ((p === 'done' || !prep()) && wantsDeal(id) && s.actors.hero.pos.room === a.pos.room && (a.busyUntil ?? 0) <= s.simTime) {
        const hero = s.actors.hero.pos;
        if (!a.path.length && !a.step && Math.abs(a.pos.x - hero.x) + Math.abs(a.pos.y - hero.y) > 1) setPathTo(s, a, hero.x + (a.pos.x <= hero.x ? -1 : 1), hero.y);
        if (!a.step && !a.path.length) a.pos.dir = dirTo(a.pos.x, a.pos.y, hero.x, hero.y);
      }
      moveActor(s, a, dt, speedOf(id));
      // くじを引いてホールへ戻った人は、しばらく話してから準備完了（全員そろえば締切の前に次へ）
      if (p === 'done' && ui.release && el > (prep() ? 45_000 : 30_000) + (hashOf(id) % 10) * 800 && (eng.waiting?.(slot.state) ?? []).includes(id)) ui.release(id);
    }
  };
  const approach = (exclude: NpcId[] = []): NpcId | null => {
    for (const id of npcs) if (!exclude.includes(id) && wantsDeal(id) && nearHero(id, 2)) return id;
    return null;
  };

  // ---------- 会話 ----------
  const chatLine = (npc: NpcId): string => {
    const me = team('hero');
    const them = team(npc);
    if (!them) return t('cin.talk.notDrawn');
    if (!me) return t('cin.talk.theyDrew', { team: them });
    if (me === them) return t(rel(s, npc, 'hero').trust >= 55 ? 'cin.talk.sameGood' : 'cin.talk.sameSolo');
    return t(rel(s, npc, 'hero').trust >= 50 ? 'cin.talk.otherFriendly' : 'cin.talk.otherCold');
  };
  /** 組む：別チームの人と約束（見返りは競技の後） */
  const offerDeal = async (npc: NpcId, api: HallTalkApi, fromNpc: boolean) => {
    if (!team('hero') || !team(npc)) { api.say(t('cin.deal.afterDraw')); return; }
    if (team('hero') === team(npc)) { api.say(t('cin.deal.sameTeam')); return; }
    const pay = await choose<string | null>(t('cin.deal.title', { name: nm(npc) }), h('div', null, h('div', null, t('cin.deal.what')), h('div', { class: 'dim small' }, t('cin.deal.note'))), [
      { label: t('cin.deal.payNone'), value: 'none', kind: 'primary' },
      { label: t('cin.deal.payPieces', { n: 2 }), value: 'p2' },
      { label: t('cin.deal.payMedal'), value: 'medal' },
      { label: fromNpc ? t('cin.deal.decline') : t('common.cancel'), value: null },
    ], { pauses: false, cancel: null });
    if (!pay) { if (fromNpc) api.say(t('cin.deal.declined')); return; }
    const r = rel(s, npc, 'hero');
    const score = (isTrueAlly(s, npc) ? 100 : r.trust + r.like / 4) + (pay === 'p2' ? 12 : pay === 'medal' ? 16 : 0) + (fromNpc ? 30 : 0) + (rngOf(s).next() - 0.5) * 16;
    if (score < 55) { api.say(t('cin.deal.no')); return; }
    if (eng.validate(slot.state, 'hero', { t: 'deal', to: npc })) {
      ui.submit({ t: 'deal', to: npc, pay: pay === 'p2' ? { by: 'hero', pieces: 2 } : pay === 'medal' ? { by: 'hero', medal: true } : undefined });
      Sound.se('confirm');
      api.say(t('cin.deal.yes'));
    }
  };
  const talk = (npc: NpcId): HallCommand[] => [
    { label: t('cin.cmd.chat'), head: 'ask', run: (api) => api.say(chatLine(npc)) },
    {
      label: dealsOf(st(), 'hero').includes(npc) ? t('cin.cmd.dealDone') : t('cin.cmd.deal'), head: 'deal',
      disabled: dealsOf(st(), 'hero').includes(npc),
      hint: !team('hero') ? t('cin.deal.afterDraw') : team(npc) === team('hero') ? t('cin.deal.sameTeam') : t('cin.deal.hint'),
      run: (api) => offerDeal(npc, api, false),
    },
  ];
  const opening = async (npc: NpcId, api: HallTalkApi) => {
    if (!wantsDeal(npc)) return;
    asked.add(npc);
    api.say(t('cin.deal.npcAsk'));
    await offerDeal(npc, api, true);
  };

  // ---------- 受付（くじ） ----------
  const desk: DeskHooks = {
    items: () => {
      if (!prep()) return [{ id: 'none', label: t('cin.desk.notNow'), detail: '', cost: 0, free: true, disabled: t('cin.desk.notNow') }];
      const drawn = team('hero');
      return [{ id: 'draw', label: t('cin.desk.draw'), detail: t('cin.desk.drawDetail'), cost: 0, free: true, disabled: drawn ? t('cin.desk.drawn', { team: drawn }) : undefined }];
    },
    buy: (id) => {
      if (id !== 'draw' || !eng.validate(slot.state, 'hero', { t: 'draw' })) return null;
      ui.submit({ t: 'draw' });
      const tm = team('hero')!;
      const mates = (cinTeamOf(st(), 'hero')?.members ?? []).filter((m) => m !== 'hero');
      return h('div', { class: 'col', style: 'gap:8px;align-items:center' }, lotCard(tm), h('div', { class: 'small' }, mates.length ? t('cin.desk.mates', { names: mates.map(nm).join(t('eng.listSep')) }) : t('cin.desk.firstOfTeam', { team: tm })));
    },
  };

  const counts = () => (['A', 'B', 'C'] as TeamId[]).map((x) => `${x} ${st().teams.find((y) => y.id === x)?.members.length ?? 0}`).join('　');
  return {
    title: () => eng.stage(slot.state).label,
    screenLabel: t('cin.screen'),
    readyText: t(prep() ? 'cin.readyTextPrep' : 'cin.readyTextBreak'),
    quietStart: 6000,
    quietGap: 7000,
    urge: (left) => (prep() && !team('hero') && left < 60_000 ? t('cin.urgeDraw') : null),
    notes: (queued = []) => {
      const lines: string[] = [];
      if (prep()) lines.push(team('hero') ? t('cin.note.myTeam', { team: team('hero')!, counts: counts() }) : t('cin.note.goDraw'));
      else lines.push(t('cin.note.break'));
      const ds = dealsOf(st(), 'hero');
      if (ds.length) lines.push(t('cin.note.deals', { names: ds.map(nm).join(t('eng.listSep')) }));
      for (const id of npcs) if (wantsDeal(id) && !queued.includes(id) && nearHero(id, 6)) { lines.push(t('cin.note.coming', { name: nm(id) })); break; }
      return lines.slice(0, 3);
    },
    move,
    approach,
    wants: (npc) => wantsDeal(npc),
    talk,
    opening,
    desk,
    readyGuard: async () => {
      if (!prep() || team('hero')) return 'ok';
      toast(t('cin.note.goDraw'), 'bad', 2600);
      return 'cancel';
    },
    ready: () => ui.submit({ t: 'ready' }),
    isReady: () => !!st().ready.hero,
    unready: () => ui.submit({ t: 'unready' }),
    waitingFor: () => slot.players.filter((p) => p !== 'hero' && !st().ready[p]).length,
  };
}
