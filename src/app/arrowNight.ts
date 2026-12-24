/**
 * アロー・ナイト（仮）の起き方（core/arrowNight.ts の条件がそろい、主人公がリビング／共同牢にいる夜）と、誘い → 専用画面 → 結果。
 */
import { G } from './game';
import { fillLine, toStory } from './life';
import { Sound } from '../audio/audio';
import { choose, toast } from '../ui/dom';
import { arrowScreen } from '../ui/arrownight';
import { ARROW_DATA, EMILY, arrowRoom, hostLine, arrowSetup, arrowTime, arrowTryKey, declineArrow, resolveArrow, styleLine, type ArrowSetup } from '../core/arrowNight';
import { NPC_BY_ID, type NpcId } from '../data/characters';
import { Rng } from '../core/rng';
import { assemble, castReady, release } from './stage';

/** 部屋に入ってから誘われるまで（ms、ゲーム内の時間） */
const DELAY = 2500;
let busy = false;
let armed: { key: string; at: number } | null = null;
/** 始まる直前と最中。NPC から主人公へ話しかけるのを止める */
export const arrowHolding = (): boolean => busy || armed !== null;

export function arrowTick(): void {
  const s = G.state;
  if (!s || busy || G.heroBusy) return;
  if (!arrowTime(s) && !s.flags.devArrow) { armed = null; return; }
  const st = arrowSetup(s);
  if (!st || s.actors.hero.pos.room !== arrowRoom(st.wing)) { armed = null; return; }
  if (!armed || armed.key !== st.key) { armed = { key: st.key, at: s.simTime }; return; }
  if (s.simTime - armed.at < DELAY) return;
  // 進行役と席に着く人が、その部屋にいるか見えない所から呼べるまで待つ（別の部屋にいるのに誘ってこない。2026-12-18）
  if (!castReady(s, castOf(st), arrowRoom(st.wing), s.simTime - armed.at - DELAY)) return;
  armed = null;
  void play(st);
}

const castOf = (st: ArrowSetup) => [st.leader, ...st.top, ...st.bottom, st.standing];

type L = { s: string; t: string; e?: string };

async function play(st: ArrowSetup): Promise<void> {
  const s = G.state!;
  busy = true;
  G.heroBusy = true;
  let cast: NpcId[] = [];
  try {
    // 来ていない人は、短い暗転の間に部屋へ（目の前に急に湧かない）
    cast = await assemble(s, castOf(st), arrowRoom(st.wing));
    delete s.flags.devArrow;
    Sound.se('notice', { volume: 0.5 });
    const leader = st.leader;
    const lines: L[] = st.mode === 'board'
      ? [{ s: leader, t: hostLine(leader, 'invite').t, e: leader === EMILY ? 'arrow_present' : 'smile' },
        { s: 'narrator', t: leader === EMILY ? '（{short:npc_09_asahina}が、平たいケースを食卓に置いた。中には小さなボタンの箱がずらりと並んでいる）' : `（{short:${leader}}が、{short:npc_09_asahina}の平たいケースを食卓に置いた。中には小さなボタンの箱がずらりと並んでいる）` },
        { s: leader, t: hostLine(leader, 'explain').t, e: leader === EMILY ? 'arrow_explain' : undefined }]
      : [{ s: 'narrator', t: '（夕食のあと、共同牢の卓に、お題を書いた紙きれが何枚か並べられた）' }, { s: leader, t: ARROW_DATA.hand[leader]?.t ?? '番組ごっこ、やろうよ！' }, { s: leader, t: 'お題ごとに、男子と女子が交代で、向かいの誰か一人をせーので指さすだけ。' }];
    await G.ui.playStory(toStory(lines));
    const join = await choose(st.mode === 'board' ? 'アロー・ナイト' : 'アロー・ナイト（手作り版）', fillLine('みんなが席に着こうとしている。'), [
      { label: '参加する', value: true, kind: 'primary' },
      { label: '今日はやめておく', value: false, kind: 'secondary', hint: '別の夜に、また誘われることがある' },
    ], {});
    if (!join) {
      declineArrow(s);
      await G.ui.playStory(toStory([{ s: leader, t: st.mode === 'board' ? 'そっかー……じゃあ、また今度ね！' : 'ちぇー。じゃ、また今度ね。' }]), { plainHk: true });
      G.save();
      return;
    }
    s.flags[arrowTryKey(st)] = Number(s.flags[arrowTryKey(st)] ?? 0) + 1;
    G.save();
    s.flags[`big:${s.day}`] = 'arrow';
    // 席に着く：端に立つ人と、ひとことずつ（2 人まで）
    const pre: L[] = [];
    if (st.standing) {
      const sl = st.standing === leader && st.mode === 'board' ? hostLine(leader, 'hostSelf') : ARROW_DATA.standby[st.standing as NpcId];
      pre.push({ s: st.standing, t: sl?.t ?? '私は端で見ているよ。' });
    }
    const joiners = [...st.top, ...st.bottom].filter((id): id is NpcId => id !== 'hero' && id !== leader && !!styleLine(id, 'join'));
    // 席の順の先頭ではなく、その夜ごとに男女 1 人ずつ
    const order = Rng.derive(s.seed, `arrowJoin:${st.key}`).shuffle(joiners);
    for (const id of (['f', 'm'] as const).map((g) => order.find((n) => NPC_BY_ID[n].gender === g)).filter((n): n is NpcId => !!n)) pre.push({ s: id, t: styleLine(id, 'join', st.mode === 'hand')!.t });
    if (pre.length) await G.ui.playStory(toStory(pre), { plainHk: true });
    const rounds = await arrowScreen(s, st);
    resolveArrow(s, st, rounds);
    const heroMutual = rounds.some((rd) => rd.mutual.some(([a, b]) => a === 'hero' || b === 'hero'));
    toast(heroMutual ? '両思いがあった。手帳に記録した。' : '誰が誰を選んだかを、手帳に記録した。', 'info', 3200);
    G.save();
  } finally {
    release(s, cast);
    busy = false;
    G.heroBusy = false;
  }
}
