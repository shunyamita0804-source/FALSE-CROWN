/**
 * 遊戯室の卓（サブゲームの入口）。遊ぶゲームと相手を選び、対局し、終わったら結果と報酬を出す。
 * 相手は、いま同じ部屋にいる参加者だけ。報酬は、ゲームごとに 1 日 1 回（仕様 v11/04）。対局そのものは、自由時間のあいだ何度でも遊べる。
 * 勝った時の報酬（メダル）は、主人公が勝っても NPC が勝っても同じ。
 */
import { G } from '../app/game';
import { Sound } from '../audio/audio';
import { engineOf, newSlot } from '../core/runner';
import { addInfo, adjustRel, aliveIds, knows, learn, log, rel, shortName, transfer } from '../core/state';
import type { CharId, NpcId } from '../data/characters';
import { t } from '../i18n/i18n';
import { saveMeta } from '../save/save';
import { CLUES, activeClue } from '../story/clues';
import { ROOMS, ROOM_IDS } from '../world/maps';
import { assetUrl } from '../assets/registry';
import { face } from './art';
import { alertDialog, append, button, clear, closablePanel, closeLayer, h, openLayer, type Layer } from './dom';
import { playMatch } from './matchui';
import { tutorialScreen } from './tutorial';
import { addRespect } from '../core/friendship';
import { practiceScreen } from './practice';
import { unlockCastBy } from '../app/castUnlock';

export const SUB_IDS = ['s01', 's02', 's03', 's04', 's05', 's06'] as const;
/** 1 局で進む時間（分） */
export const SUB_MINUTES = 20;
/** 途中でやめた時に進む時間（分） */
export const QUIT_MINUTES = 10;
/**
 * 勝った時にメダルが出るゲーム。2026-12-15 本人「遊戯室は獲得無し」で空にした（前は S02・S03・S05 で 1 日最大 3 枚。
 * メダルは競技の順位でだけ入る。打ち解ける・話を聞ける・手掛かりのごほうびは残す）
 */
const PIECE_GAMES = new Set<string>();

const rewardKey = (id: string, day: number) => `sub:${id}:${day}`;

/** まだ見つけていない手掛かりの場所を 1 つ（ミニジグソーの報酬） */
function nextHint(): string | null {
  const s = G.state!;
  for (const c of CLUES) {
    if (activeClue(s.flags, c.event)?.id !== c.id || knows(s, 'hero', c.id) || (c.fromDay && s.day < c.fromDay)) continue;
    const room = ROOM_IDS.find((r) => ROOMS[r].inspects?.some((i) => i.event === c.event));
    if (!room || s.flags[`hint:${c.id}`]) continue;
    s.flags[`hint:${c.id}`] = true;
    return t(c.nightOnly ? 'subhub.hintNight' : 'subhub.hint', { room: ROOMS[room].name });
  }
  return null;
}

/** 対局のあとの報酬。戻り値は、画面に出す行 */
function settle(id: string, opp: NpcId | null, heroRank: 'win' | 'lose' | 'draw', quit = false): string[] {
  const s = G.state!;
  const lines: string[] = [];
  const key = rewardKey(id, s.day);
  if (s.flags[key]) return [t('subhub.noMore')];
  s.flags[key] = true;
  // 途中でやめた：負け扱い（メダルの遊びは相手の勝ち）。打ち解けるごほうびは無い
  if (quit && opp) lines.push(t('subhub.quitOpp', { name: shortName(s, opp) }));
  if (opp && !quit) {
    // いっしょに遊ぶと、少し打ち解ける
    const bonus = heroRank === 'win' && (id === 's01' || id === 's04') ? 2 : 0;
    adjustRel(s, opp, 'hero', { like: 2, trust: 2 + bonus });
    adjustRel(s, 'hero', opp, { like: 2, trust: 2 });
    lines.push(t('subhub.rwTrust', { name: shortName(s, opp) }));
  }
  if (PIECE_GAMES.has(id) && heroRank !== 'draw') {
    const winner: CharId = heroRank === 'win' ? 'hero' : opp!;
    if (transfer(s, 'host', winner, 1, `サブゲーム ${id.toUpperCase()} の勝利`)) {
      lines.push(heroRank === 'win' ? t('subhub.rwPiece') : t('subhub.rwPieceOpp', { name: shortName(s, opp!) }));
      if (heroRank === 'win') Sound.se('coins');
    }
  }
  if (id === 's01' && heroRank === 'win' && opp) {
    // 数字当てに勝つと、相手が知っている話を 1 つ聞ける
    const info = Object.keys(s.actors[opp].knows).map((k) => s.infos[k]).find((i) => i && i.truth && !knows(s, 'hero', i.id) && i.kind !== 'profile');
    if (info) { learn(s, 'hero', info.id, opp, 0.9); lines.push(t('subhub.rwInfo', { name: shortName(s, opp), text: info.text })); }
  }
  if (id === 's06' && (heroRank === 'win' || (opp === null && heroRank !== 'lose'))) {
    const hint = nextHint();
    if (hint) {
      const info = addInfo(s, { kind: 'rumor', text: hint, truth: true, about: [], source: 'world', value: 1, tags: ['hint'] });
      learn(s, 'hero', info.id, 'self', 1);
      lines.push(t('subhub.rwHint', { text: hint }));
    }
  }
  return lines;
}

async function playOne(id: string, opp: NpcId | null): Promise<void> {
  const s = G.state!;
  const eng = engineOf(id);
  if (!G.meta.matchesPlayed.includes(id)) {
    await tutorialScreen(id);
    G.meta.matchesPlayed.push(id);
    saveMeta(G.meta);
  }
  // 先手と後手は、日ごとに入れ替える
  const players: CharId[] = opp === null ? ['hero'] : s.day % 2 === 1 ? ['hero', opp] : [opp, 'hero'];
  const slot = newSlot(s, id, players, 'sub');
  s.match = slot;
  await playMatch(slot);
  s.match = null;
  const rank = eng.ranking(slot.state);
  const scores = eng.scores(slot.state);
  const heroRank: 'win' | 'lose' | 'draw' = slot.quit ? 'lose' : opp === null ? ((scores.hero ?? 0) > 0 ? 'win' : 'lose') : rank.length === 1 ? 'draw' : rank[0].includes('hero') ? 'win' : 'lose';
  const lines = settle(id, opp, heroRank, slot.quit);
  s.phaseLeft = Math.max(5000, s.phaseLeft - (slot.quit ? QUIT_MINUTES : SUB_MINUTES) * 1000);
  // 遊戯室の卓で最後まで遊んだ：初回ロックの参加者の解放（マイク、core/castUnlock.ts、2026-12-18）
  if (!slot.quit) unlockCastBy('gameRoom');
  log(s, t('subhub.log', { game: eng.name, opp: opp ? shortName(s, opp) : t('subhub.solo'), res: t(`subhub.res.${opp === null ? (heroRank === 'win' ? 'clear' : 'fail') : heroRank}`) }));
  await alertDialog(t('subhub.resultTitle', { game: eng.name }), h('div', { class: 'col', style: 'gap:6px' },
    h('b', { class: 'gold' }, t(`subhub.res.${opp === null ? (heroRank === 'win' ? 'clear' : 'fail') : heroRank}`)), ...lines.map((l) => h('div', null, l))), t('common.next'));
}

/** 遊戯室の卓を調べた時の画面 */
export function subGamesScreen(): Promise<void> {
  const s = G.state!;
  return new Promise((resolve) => {
    let layer: Layer;
    let game: string | null = null;
    const body = h('div', { class: 'col subhub', style: 'gap:10px' });
    const close = () => { closeLayer(layer); resolve(); };
    const render = () => {
      clear(body);
      const here = aliveIds(s).filter((x): x is NpcId => x !== 'hero' && s.actors[x].pos.room === s.actors.hero.pos.room);
      if (!game) {
        append(body, [h('div', { class: 'small dim' }, t('subhub.lead', { n: SUB_MINUTES })),
          // 練習卓：メインから移した競技や、大会で見た競技を CPU と練習する（記録に残らない）
          h('div', { class: 'row' }, button(t('practice.open'), () => { closeLayer(layer); void practiceScreen().then(resolve); }, { small: true, cls: 'practice-open' })),
          // 相手がいない時の案内は、一覧の下に隠れないよう先に出す
          here.length ? null : h('div', { class: 'note-box' }, t('subhub.nobody')),
          h('div', { class: 'subhub-grid' }, SUB_IDS.map((id) => {
            const eng = engineOf(id);
            const got = !!s.flags[rewardKey(id, s.day)];
            const shot = assetUrl(`ui/sub_preview/${id}`);
            const b = h('button', { class: 'subhub-game', type: 'button', 'data-game': id }, shot ? h('img', { class: 'subhub-shot', src: shot, alt: '', draggable: false }) : null, h('b', null, eng.name), h('span', { class: 'subhub-sum' }, eng.summary), h('span', { class: `tag${got ? ' got' : ''}` }, t(got ? 'subhub.got' : 'subhub.notYet')));
            b.addEventListener('click', () => { Sound.se('select'); game = id; render(); });
            return b;
          }))]);
        return;
      }
      const eng = engineOf(game);
      const id = game;
      const start = (opp: NpcId | null) => {
        closeLayer(layer);
        void playOne(id, opp).then(resolve);
      };
      const shot = assetUrl(`ui/sub_preview/${game}`);
      append(body, [h('div', { class: 'subhub-pick' }, shot ? h('img', { class: 'subhub-shot', src: shot, alt: '', draggable: false }) : null, h('div', { class: 'col', style: 'gap:6px' }, h('b', { class: 'gold' }, eng.name), h('div', { class: 'subhub-sum' }, eng.summary))),
        h('div', null, t('subhub.pickOpp')),
        h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' },
          here.map((x) => { const b = h('button', { class: 'subhub-opp', type: 'button', 'data-opp': x }, face(x), h('span', null, shortName(s, x))); b.addEventListener('click', () => { Sound.se('confirm'); start(x); }); return b; }),
          eng.minPlayers === 1 ? (() => { const b = h('button', { class: 'subhub-opp solo', type: 'button', 'data-opp': 'solo' }, h('span', null, t('subhub.soloPlay'))); b.addEventListener('click', () => { Sound.se('confirm'); start(null); }); return b; })() : null),
        !here.length && eng.minPlayers > 1 ? h('div', { class: 'note-box' }, t('subhub.nobody')) : null,
        h('div', { class: 'row' }, button(t('subhub.back'), () => { game = null; render(); }, { small: true }))]);
    };
    render();
    layer = openLayer(closablePanel(t('subhub.title'), body, close, { wide: true }), { pausesClock: true, onCancel: close, name: 'subhub' });
  });
}

/**
 * 奈落棟の食卓の「嘘つきダイス」（S07、2026-12-01）。共同牢にいる参加者を 1〜3 人誘って遊ぶ。
 * 仲の悪い相手（敵意が強い、好意が大きくマイナス）は断る。報酬はメダルではなく、1 日 1 回だけ少し打ち解ける（勝ち負けで差を付けない）。
 */
export function diceTableScreen(): Promise<void> {
  const s = G.state!;
  const ID = 's07';
  return new Promise((resolve) => {
    let layer: Layer;
    const picked = new Set<NpcId>();
    const body = h('div', { class: 'col subhub', style: 'gap:10px' });
    const close = () => { closeLayer(layer); resolve(); };
    const declines = (x: NpcId) => { const r = rel(s, x, 'hero'); return r.hostility > 50 || r.like < -20; };
    const render = () => {
      clear(body);
      const here = aliveIds(s).filter((x): x is NpcId => x !== 'hero' && s.actors[x].pos.room === s.actors.hero.pos.room);
      append(body, [h('div', null, t('cells.dice.lead', { n: SUB_MINUTES })),
        here.length ? h('div', { class: 'small dim' }, t('cells.dice.pick')) : h('div', { class: 'note-box' }, t('cells.dice.nobody')),
        h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, here.map((x) => {
          const b = h('button', { class: `subhub-opp${picked.has(x) ? ' sel' : ''}`, type: 'button', 'data-opp': x, 'aria-pressed': picked.has(x) ? 'true' : 'false' }, face(x), h('span', null, shortName(s, x)));
          b.addEventListener('click', () => {
            if (picked.has(x)) picked.delete(x);
            else if (declines(x)) { Sound.se('back'); void alertDialog(t('cells.dice.title'), t('cells.dice.decline', { name: shortName(s, x) })); return; }
            else if (picked.size < 3) picked.add(x);
            Sound.se('select');
            render();
          });
          return b;
        })),
        h('div', { class: 'row' }, button(t('cells.dice.start'), () => {
          if (!picked.size) return;
          Sound.se('confirm');
          closeLayer(layer);
          void playDice([...picked]).then(resolve);
        }, { kind: 'primary', disabled: !picked.size, why: t(here.length ? 'cells.dice.pick' : 'cells.dice.nobody'), cls: 'dice-start' }))]);
    };
    const playDice = async (opps: NpcId[]): Promise<void> => {
      const eng = engineOf(ID);
      if (!G.meta.matchesPlayed.includes(ID)) {
        await tutorialScreen(ID);
        G.meta.matchesPlayed.push(ID);
        saveMeta(G.meta);
      }
      // 最初に宣言する人は、日ごとに回す（主人公が毎回先にならない）
      const ring: CharId[] = ['hero', ...opps];
      const k = s.day % ring.length;
      const players = [...ring.slice(k), ...ring.slice(0, k)];
      const slot = newSlot(s, ID, players, 'sub');
      s.match = slot;
      await playMatch(slot);
      s.match = null;
      const rank = eng.ranking(slot.state);
      const heroRank: 'win' | 'lose' = !slot.quit && rank[0].includes('hero') ? 'win' : 'lose';
      const lines: string[] = [];
      const key = rewardKey(ID, s.day);
      if (s.flags[key]) lines.push(t('cells.dice.noMore'));
      else if (slot.quit) {
        // 途中でやめた：その日のごほうび（打ち解ける）は無し。誘った相手は少し物足りない
        s.flags[key] = true;
        lines.push(t('cells.dice.quit', { names: opps.map((o) => shortName(s, o)).join(t('eng.listSep')) }));
      } else {
        s.flags[key] = true;
        for (const o of opps) { adjustRel(s, o, 'hero', { like: 2, trust: 1 }); adjustRel(s, 'hero', o, { like: 2, trust: 1 }); }
        lines.push(t('cells.dice.rw', { names: opps.map((o) => shortName(s, o)).join(t('eng.listSep')) }));
      }
      s.phaseLeft = Math.max(5000, s.phaseLeft - (slot.quit ? QUIT_MINUTES : SUB_MINUTES) * 1000);
      log(s, t('subhub.log', { game: eng.name, opp: opps.map((o) => shortName(s, o)).join(t('eng.listSep')), res: t(`subhub.res.${heroRank}`) }));
      await alertDialog(t('subhub.resultTitle', { game: eng.name }), h('div', { class: 'col', style: 'gap:6px' },
        h('b', { class: 'gold' }, t(`subhub.res.${heroRank}`)), ...lines.map((l) => h('div', null, l))), t('common.next'));
    };
    render();
    layer = openLayer(closablePanel(t('cells.dice.title'), body, close), { pausesClock: true, onCancel: close, name: 'dicetable' });
  });
}

/**
 * 奈落棟の運動の一角の「腕立て勝負」（S08、2026-12-01）。共同牢にいる 1 人を誘う（仲の悪い相手は断る）。
 * 1 日 1 回：相手と少し打ち解ける。主人公が勝った時だけ、相手の尊敬が少し上がる（NPC が勝った時は、主人公側の数値は無いので何もしない）。
 */
export function pushupScreen(): Promise<void> {
  const s = G.state!;
  const ID = 's08';
  return new Promise((resolve) => {
    let layer: Layer;
    const body = h('div', { class: 'col subhub', style: 'gap:10px' });
    const close = () => { closeLayer(layer); resolve(); };
    const declines = (x: NpcId) => { const r = rel(s, x, 'hero'); return r.hostility > 50 || r.like < -20; };
    const play = async (opp: NpcId): Promise<void> => {
      const eng = engineOf(ID);
      if (!G.meta.matchesPlayed.includes(ID)) {
        await tutorialScreen(ID);
        G.meta.matchesPlayed.push(ID);
        saveMeta(G.meta);
      }
      const slot = newSlot(s, ID, ['hero', opp], 'sub');
      s.match = slot;
      await playMatch(slot);
      s.match = null;
      const rank = eng.ranking(slot.state);
      const heroRank: 'win' | 'lose' | 'draw' = slot.quit ? 'lose' : rank.length === 1 ? 'draw' : rank[0].includes('hero') ? 'win' : 'lose';
      const lines: string[] = [];
      const key = rewardKey(ID, s.day);
      if (s.flags[key]) lines.push(t('cells.dice.noMore'));
      else if (slot.quit) {
        s.flags[key] = true;
        lines.push(t('cells.dice.quit', { names: shortName(s, opp) }));
      } else {
        s.flags[key] = true;
        adjustRel(s, opp, 'hero', { like: 2, trust: 1 });
        adjustRel(s, 'hero', opp, { like: 2, trust: 1 });
        lines.push(t('cells.pu.rw', { name: shortName(s, opp) }));
        if (heroRank === 'win') { addRespect(s, opp, 3, 'pushup'); lines.push(t('cells.pu.rwWin', { name: shortName(s, opp) })); }
      }
      s.phaseLeft = Math.max(5000, s.phaseLeft - (slot.quit ? QUIT_MINUTES : SUB_MINUTES) * 1000);
      log(s, t('subhub.log', { game: eng.name, opp: shortName(s, opp), res: t(`subhub.res.${heroRank}`) }));
      await alertDialog(t('subhub.resultTitle', { game: eng.name }), h('div', { class: 'col', style: 'gap:6px' },
        h('b', { class: 'gold' }, t(`subhub.res.${heroRank}`)), ...lines.map((l) => h('div', null, l))), t('common.next'));
    };
    const here = aliveIds(s).filter((x): x is NpcId => x !== 'hero' && s.actors[x].pos.room === s.actors.hero.pos.room);
    append(body, [h('div', null, t('cells.pu.lead', { n: SUB_MINUTES })),
      here.length ? h('div', { class: 'small dim' }, t('cells.pu.pick')) : h('div', { class: 'note-box' }, t('cells.dice.nobody')),
      h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' }, here.map((x) => {
        const b = h('button', { class: 'subhub-opp', type: 'button', 'data-opp': x }, face(x), h('span', null, shortName(s, x)));
        b.addEventListener('click', () => {
          if (declines(x)) { Sound.se('back'); void alertDialog(t('cells.pu.title'), t('cells.dice.decline', { name: shortName(s, x) })); return; }
          Sound.se('confirm');
          closeLayer(layer);
          void play(x).then(resolve);
        });
        return b;
      }))]);
    layer = openLayer(closablePanel(t('cells.pu.title'), body, close), { pausesClock: true, onCancel: close, name: 'pushup' });
  });
}
