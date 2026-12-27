/**
 * 夜の大きめのイベント 3 つの流れ（決まりは core/nightEvents.ts、台詞は data/night_events.json）。
 * 時刻の窓に入り、主人公がその部屋にいると、数秒で言い出し役が誘う（アロー・ナイトと同じ起き方）。
 */
import { G } from './game';
import { fillLine, toStory } from './life';
import { choose, toast } from '../ui/dom';
import { shortName } from '../core/state';
import {
  NIGHT_DATA, bluffClaims, bluffJudge, declineNight, fillNight, hostLines, nightDue, nightPlan, petitionSigners, radioSpeakers, radioWord,
  resolveBluff, resolvePetition, resolveRadio, takeBig, type NightKind, type NightPlan, type RadioWord,
} from '../core/nightEvents';
import { SPEECH_STYLE } from '../npc/speech';
import type { NpcId } from '../data/characters';
import { assemble, castReady, release } from './stage';
import { withCg } from './sceneCg';

type L = { s: string; t: string; e?: string };
const DELAY = 2500;
let busy = false;
let armed: { key: string; at: number } | null = null;
const styleOf = (id: NpcId): string => SPEECH_STYLE[id] ?? 'casual';
const story = (lines: L[]) => G.ui.playStory(toStory(lines));
/** 始まる直前（誘いを待っている数秒）と最中。NPC から主人公へ話しかけるのを止める */
export const nightEventHolding = (): boolean => busy || armed !== null;

export function nightEventTick(): void {
  const s = G.state;
  if (!s || busy || G.heroBusy) return;
  const dev = typeof s.flags.devNight === 'string' ? (s.flags.devNight as NightKind) : null;
  const p = dev ? nightPlan(s, dev) : nightDue(s);
  if (!p || s.actors.hero.pos.room !== p.room) { armed = null; return; }
  if (!armed || armed.key !== p.key) { armed = { key: p.key, at: s.simTime }; return; }
  if (s.simTime - armed.at < DELAY) return;
  // 言い出し役と集まる人が、その部屋にいるか見えない所から呼べるまで待つ（別の部屋にいるのに誘ってこない。2026-12-18）
  if (!castReady(s, [p.host, ...p.people], p.room, s.simTime - armed.at - DELAY)) return;
  armed = null;
  delete s.flags.devNight;
  void play(p);
}

async function play(p: NightPlan): Promise<void> {
  const s = G.state!;
  busy = true;
  G.heroBusy = true;
  let cast: NpcId[] = [];
  try {
    cast = await assemble(s, [p.host, ...p.people], p.room);
    if (p.kind === 'bluff') await bluff(p);
    else if (p.kind === 'petition') await petition(p);
    else await radio(p);
    G.save();
  } finally {
    release(s, cast);
    busy = false;
    G.heroBusy = false;
  }
}

/** 誘い（断ったら別の夜にまた誘われる）。参加なら true */
async function invite(p: NightPlan, title: string, lines: L[]): Promise<boolean> {
  const s = G.state!;
  await story(lines);
  const join = await choose(title, fillLine('みんなが集まってきた。'), [
    { label: '参加する', value: true, kind: 'primary' },
    { label: '今日はやめておく', value: false, kind: 'secondary', hint: '別の夜に、また誘われることがある' },
  ], {});
  if (!join) { declineNight(s, p); await story([{ s: 'narrator', t: fillNight(s, '（{h}は、少し残念そうに肩をすくめた）', p) }]); return false; }
  takeBig(s, p.kind);
  return true;
}

async function bluff(p: NightPlan): Promise<void> {
  const s = G.state!;
  const B = NIGHT_DATA.bluff;
  const H = hostLines('bluff', p.host);
  const ok = await invite(p, 'ナイト・ブラフ', [{ s: p.host, t: fillNight(s, H.invite ?? '', p), e: 'smirk' }]);
  if (!ok) return;
  await withCg(`bluff_${p.wing}`, async () => {
    await story([{ s: 'narrator', t: B.props[p.wing] }, { s: p.host, t: fillNight(s, H.rules ?? '', p) }, { s: 'narrator', t: `（卓に着いたのは、${p.people.map((n) => shortName(s, n)).join('・')}）` }]);
    const claims = bluffClaims(s, p);
    const calls: boolean[] = [];
    for (const c of claims) {
      await story([{ s: c.by, t: c.text, e: c.lie ? 'smirk' : 'normal' }]);
      const doubt = await choose<boolean>(shortName(s, c.by), fillLine(fillNight(s, B.claimQ, p, c.by)), [
        { label: B.callTrust, value: false, kind: 'secondary' },
        { label: B.callDoubt, value: true, kind: 'secondary' },
      ], { cancel: false });
      calls.push(doubt);
      const right = doubt === c.lie;
      await story([{ s: 'narrator', t: `${right ? B.resultRight : B.resultWrong}（${c.lie ? '嘘' : '本当'}だった）` }]);
    }
    const heroBluff = await choose<boolean>(B.heroQ, fillLine('自分が申告する番だ。'), [
      { label: B.heroTrue, value: false, kind: 'secondary' },
      { label: B.heroBluff, value: true, kind: 'secondary' },
    ], { cancel: false });
    const judge = bluffJudge(s, p, heroBluff);
    const after = heroBluff ? (judge.doubted ? B.caught : B.fooled) : (judge.doubted ? B.doubtedTrue : B.believed);
    await story([{ s: 'hero', t: heroBluff ? B.heroBluffLine : B.heroTrueLine }, { s: 'narrator', t: fillNight(s, after, p, judge.doubter) }]);
    const r = resolveBluff(s, p, calls, claims, heroBluff, judge);
    const end = r.loser === 'hero' ? B.loseHero : r.winner === 'hero' ? B.winHero : B.midHero;
    await story([{ s: 'narrator', t: fillNight(s, end, p, r.loser === 'hero' ? undefined : r.loser) }, { s: p.host, t: fillNight(s, H.end ?? '', p), e: 'smile' }]);
    if (r.tells.length) toast(`${r.tells.map((n) => shortName(s, n)).join('・')}の嘘の癖を、手帳に記録した`, 'info', 3200);
  });
}

async function petition(p: NightPlan): Promise<void> {
  const s = G.state!;
  const P = NIGHT_DATA.petition;
  const H = hostLines('petition', p.host);
  const ok = await invite(p, '直談判', (H.open ?? []).map((t, i) => ({ s: p.host, t: fillNight(s, t, p), e: i === 0 ? 'anger' : 'think' })));
  if (!ok) return;
  await withCg('petition', async () => {
    await story([{ s: p.host, t: fillNight(s, H.ask ?? '', p) }]);
    const signers = petitionSigners(s, p);
    const heroSigned = await choose<boolean>(P.signQ, fillLine(`${shortName(s, p.host)}が、要求の紙を回している。`), [
      { label: P.sign, value: true, kind: 'primary' },
      { label: P.noSign, value: false, kind: 'secondary' },
    ], { cancel: false });
    const voices: L[] = p.people.filter((n) => n !== p.host).slice(0, 3).map((n) => ({ s: n, t: (() => { const m = signers.includes(n) ? P.signYes : P.signNo; return m[n] ?? m[styleOf(n)] ?? m.casual; })() }));
    await story([...voices, { s: 'narrator', t: P.screen }]);
    const enough = (signers.length + (heroSigned ? 1 : 0)) * 2 >= p.people.length + 1;
    if (!enough) {
      await story([{ s: 'host_observer', t: P.obsFew }, { s: 'narrator', t: P.after.few }]);
      resolvePetition(s, p, heroSigned, signers, null);
      return;
    }
    await story([{ s: 'host_observer', t: P.obsAsk }]);
    const take = await choose<'hero' | 'host' | 'none'>(P.takeQ, fillLine('皆が顔を見合わせている。'), [
      { label: P.takeHero, value: 'hero', kind: 'primary' },
      { label: fillNight(s, P.takeHost, p), value: 'host', kind: 'secondary' },
      { label: P.takeNone, value: 'none', kind: 'secondary' },
    ], { cancel: 'none' });
    const t = take === 'none' ? null : take;
    if (t === 'hero') await story([{ s: 'hero', t: P.heroTakes }, { s: 'host_observer', t: P.obsOk }]);
    else if (t === 'host') await story([{ s: p.host, t: P.hostTakes[p.host] ?? P.hostTakes[styleOf(p.host)] ?? P.hostTakes.casual }, { s: 'host_observer', t: P.obsOk }]);
    else await story([{ s: 'host_observer', t: P.obsNone }]);
    const end = resolvePetition(s, p, heroSigned, signers, t);
    await story([{ s: 'narrator', t: P.after[end] }]);
  });
}

async function radio(p: NightPlan): Promise<void> {
  const s = G.state!;
  const R = NIGHT_DATA.radio;
  const H = hostLines('radio', p.host);
  const ok = await invite(p, '深夜ラジオ', (H.open ?? []).map((t) => ({ s: p.host, t: fillNight(s, t, p), e: 'normal' })));
  if (!ok) return;
  await withCg(`radio_${p.wing}`, async () => {
    const words: L[] = radioSpeakers(s, p).map((n, i) => ({ s: n, t: radioWord(s, p, n, i), e: 'sad' }));
    await story([...words, { s: p.host, t: fillNight(s, H.ask ?? '', p) }]);
    const word = await choose<RadioWord>(R.heroQ, fillLine(fillNight(s, '{x}がいなくなった夜。', p)), R.heroChoices.map((c, i) => ({ label: fillNight(s, c.label, p), value: c.id, kind: i === 0 ? 'primary' as const : 'secondary' as const })), { cancel: 'silent' });
    await story([{ s: 'hero', t: fillNight(s, R.heroLine[word], p) }, { s: 'narrator', t: R.react[word] }, { s: p.host, t: fillNight(s, H.end ?? '', p) }]);
    resolveRadio(s, p, word);
  });
}
