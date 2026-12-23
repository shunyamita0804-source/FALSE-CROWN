/**
 * 参加者の自己紹介イベント（DAY 1、開会式の後）。
 * 1. 全員が集合場所（data/introductions.json の venue）に集まり、NPC は輪の自分の位置まで歩く
 * 2. 揃ったら順番に自己紹介。話す人の上半身、名前、年齢、職業、字幕を出し、収録済みの声を鳴らす（主人公は文字だけ）
 * 3. 台詞と同時に、台詞の枠の右上へ能力チャート（5 段階の目安、数値は出さない）を出す。自動では進まず、画面のどこかを押すと次へ
 *    （本人の指示 2026-11-30）。有名な人・知っている人の紹介の後には、その場の人の反応（data/fame.json）が 1〜2 件入る
 * 4. 「全員の紹介を飛ばす」で最後まで飛ばせる。終わったら NPC はそれぞれの施設へ歩き出し、自由時間が始まる
 * 開いている間、大会の時計は止まる。人格値や内部の数値は出さない。
 */
import { G } from '../app/game';
import { Sound, type BgmId } from '../audio/audio';
import { lineClip, playHitokoto, voiceClip, type ExtraVoice } from '../audio/voice';
import { hkEmo } from '../npc/hitokotoTier';
import { INTRO, departRoom, introLine, introOrder, introParticipants, markIntroduced, ringCamera, ringSeats, type IntroLine, type Seat } from '../core/introduction';
import { fameTag, introReactionPlan } from '../core/fame';
import { heroFame, heroFameLevel, heroJobDef, jobIntroReactions, jobText } from '../core/heroJob';
import { NPC_BY_ID } from '../data/characters';
import { introRadar } from './abilitychart';
import { rngOf } from '../core/state';
import type { Actor } from '../core/types';
import { fillNames, type CharId, type NpcId } from '../data/characters';
import { lineText } from '../i18n/data';
import { getLang, t } from '../i18n/i18n';
import { canEnter } from '../world/access';
import { ROOMS } from '../world/maps';
import { collisionOf, dirTo, moveActor, placeIn, setPathTo, setRouteTo, speedOf } from '../world/sim';
import { bust, portraitUrl, setBust } from './art';
import { button, clear, closeLayer, h, openLayer, type Layer } from './dom';
import { oneLineParts } from './lineSeq';
import { partsVoice, type PartsVoice } from './voiceParts';

const at = (a: Actor, p: { x: number; y: number }) => !a.step && a.pos.x === p.x && a.pos.y === p.y;
const MARK = '▼';

/** 自己紹介イベントを最初から最後まで進める。フィールドは表示済みで、全員が集合場所の部屋にいる前提 */
export function introductionEvent(opts: { stay?: boolean } = {}): Promise<void> {
  const s = G.state!;
  // stay：新しい DAY1。自己紹介の後もホールに残り、そのままアセンブルパズルの案内へ（施設へは歩き出さない）
  const stay = !!opts.stay;
  const room = INTRO.venue.room in ROOMS ? INTRO.venue.room : s.actors.hero.pos.room;
  const ids = introParticipants(s);
  for (const id of ids) if (s.actors[id].pos.room !== room) placeIn(s, id, room);
  const seats = ringSeats(ids, collisionOf(s, room));
  const seatOf = new Map<CharId, Seat>(seats.map((x) => [x.id, x]));
  const [cx, cy] = INTRO.venue.center;
  const hero = s.actors.hero;
  const heroSeat = seatOf.get('hero');
  if (heroSeat) {
    // 主人公の席に誰かが立っていたら、その人を近くへずらしてから主人公を置く
    for (const id of ids) if (id !== 'hero' && at(s.actors[id], heroSeat)) placeIn(s, id, room, { x: heroSeat.x, y: heroSeat.y - 2 });
    hero.pos = { room, x: heroSeat.x, y: heroSeat.y, dir: dirTo(heroSeat.x, heroSeat.y, cx, cy) };
    hero.step = undefined;
    hero.path = [];
    hero.route = [];
    hero.intent = undefined;
    hero.intentV = undefined;
  }
  const npcs = ids.filter((id) => id !== 'hero');
  for (const id of npcs) {
    const a = s.actors[id];
    a.goal = undefined;
    a.route = [];
    a.bubble = undefined;
    const st = seatOf.get(id)!;
    setPathTo(s, a, st.x, st.y);
  }
  G.camFocus = ringCamera(seats);
  // 名札は名乗った人から出す（app/arrival.ts の arrivalName）
  G.introKnown = new Set<string>();
  Sound.bgm(INTRO.bgm as BgmId, 1500);

  return new Promise((resolve) => {
    let layer: Layer;
    let mode: 'gather' | 'talk' | 'depart' = 'gather';
    let elapsed = 0;
    let retry = 0;
    let settle = -1;
    let idx = -1;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let departAt = 0;
    const order = introOrder(seats, s.seed);
    // 声が置かれている人は、その声の台詞を字幕にする
    const lines: IntroLine[] = order.map((id) => introLine(s, id, (who) => voiceClip(who, 'introduction')));
    // 登場の演出に使う絵は先に読み込んでおく（替わる瞬間に絵が欠けないように）
    for (const l of lines) { const rv = l.id === 'hero' ? undefined : INTRO.entries[l.id]?.reveal; if (rv) { const img = new Image(); img.src = portraitUrl(l.id, rv.from); } }
    // 1 人の紹介のあとに、知っている人・有名人への反応を挟む（その周にいる人だけ）
    // 反応した人に本人が返すこともある（返しは by が本人、about が反応した人）。同じ人ばかり反応しないよう、全員分をまとめて決める
    type Beat = { kind: 'self'; line: IntroLine; n: number } | { kind: 'react'; by: CharId; about: CharId; text: string; expr?: string; voice?: string; src?: string };
    const beats: Beat[] = [];
    const plan = introReactionPlan(lines.map((l) => l.id), ids, s.seed, s.hero.name, heroFame(s), s.hero.gender);
    // 主人公の職業への反応（data/job_reactions.json）。ふつうの初対面の反応の代わりに出す。脱獄犯（伏せている）はヴィクターの一言を足すだけ
    const jobReact = jobIntroReactions(s, ids);
    lines.forEach((line, n) => {
      beats.push({ kind: 'self', line, n });
      if (line.id === 'hero') for (const r of jobReact.list) beats.push({ kind: 'react', by: r.by as CharId, about: 'hero', text: fillNames(lineText(r.text)).replace(/\{player\}/g, s.hero.name), expr: r.e, src: r.text });
      if (line.id === 'hero' && jobReact.replace) return;
      for (const r of plan.get(line.id) ?? []) {
        // 決まった掛け合いは、言う相手（to）の方を向き、録ってある声があれば鳴らす
        beats.push({ kind: 'react', by: r.by, about: r.to ?? line.id, text: r.text, expr: r.expr, voice: r.voice, src: r.src });
        if (r.reply) beats.push({ kind: 'react', by: line.id, about: r.by, text: r.reply.text, expr: r.reply.expr, src: r.reply.src });
      }
    });
    const departing: { id: NpcId; at: number; dest: string | null; started: boolean }[] = [];

    // 上段：話す人の紹介（胸から上の絵 → 名前 → 年齢・職業を左から横並び）と、進み具合・飛ばす
    // 下段：独立した横長の枠に、自己紹介の台詞だけ（冒頭から全文）
    const head = h('div', { class: 'intro-head' });
    const profile = h('div', { class: 'intro-profile' });
    const card = h('div', { class: 'intro-card', 'data-focus': '', tabIndex: 0 });
    const skipBtn = button(t('intro.skipAll'), () => finishTalks(), { kind: 'ghost', small: true });
    const top = h('div', { class: 'intro-top' }, head, skipBtn);
    // 本人の配置図（2026-11-28）：会話の枠の上、中央の人物の列の手前に人物紹介、その下に台詞の枠
    // 名札（名前｜年齢 職業を 1 行）は、台詞の枠の上の縁の左寄りに半分かぶせる。ゲーム内の会話と同じ形（本人の指示、2026-11-28）
    const tab = h('div', { class: 'intro-tab' });
    const bottom = h('div', { class: 'intro-bottom' }, profile, card);
    // 画面のどこを押しても次へ（ボタンを押した時は除く）
    const root = h('div', { class: 'overlay clear intro', onclick: (e: Event) => { if (!(e.target as HTMLElement).closest('button')) next(); } }, top, bottom);

    // 胸から上の絵は名札の真上に立たせる（名札の名前の中央と絵の中央をそろえる。年齢・職業の分は数えないので、自己紹介と反応で絵の位置が変わらない。本人の指摘 2026-12-01：絵が名札より左にずれていた）
    const alignBust = () => {
      if (!profile.classList.contains('on') || !tab.classList.contains('on')) { profile.style.marginLeft = ''; return; }
      profile.style.marginLeft = '';
      const pr = profile.getBoundingClientRect(), tr = (tab.querySelector('.intro-name') ?? tab).getBoundingClientRect();
      if (!pr.width || !tr.width) return;
      const k = profile.offsetWidth / pr.width || 1; // 画面全体の縮小を戻す
      const base = parseFloat(getComputedStyle(profile).marginLeft) || 0;
      profile.style.marginLeft = `${base + ((tr.left + tr.width / 2) - (pr.left + pr.width / 2)) * k}px`;
    };
    const onResize = () => alignBust();
    window.addEventListener('resize', onResize);

    const clearTimer = () => { if (timer) { clearTimeout(timer); timer = null; } };
    const faceAll = (who: CharId | null) => {
      for (const id of ids) {
        const a = s.actors[id];
        if (a.step) continue;
        if (who && id !== who) a.pos.dir = dirTo(a.pos.x, a.pos.y, s.actors[who].pos.x, s.actors[who].pos.y);
        else a.pos.dir = dirTo(a.pos.x, a.pos.y, cx, cy);
      }
    };
    const drawHead = (text: string) => { clear(head); head.append(h('b', null, t('intro.title')), h('span', null, text)); };

    const showGather = () => {
      drawHead(t('intro.gathering'));
      clear(profile);
      profile.className = 'intro-profile';
      clear(tab);
      tab.className = 'intro-tab';
      clear(card);
      card.className = 'intro-card wait';
      card.append(h('p', { class: 'intro-text narration' }, t('intro.gatherText', { place: ROOMS[room].name })));
    };

    // 1 行に収まらない台詞は文で分けて、押すたびに次の文へ（2026-12-19 本人「2行出てるの嫌です」）。声も押した文の所から鳴らし直す（2026-12-22 本人。ui/voiceParts.ts）
    let parts: string[] = [];
    let pi = 0;
    let partEl: HTMLElement | null = null;
    let pv: PartsVoice | null = null;
    /** 登場の演出（サングラスを外すなど）を待っている間に押された時、待たずに済ませる */
    let revealNow: (() => void) | null = null;
    const showPart = (k: number) => { pi = k; if (partEl) partEl.textContent = parts[k]; };
    const sayVoice = (v: { url: string; gain: number }) => { pv = partsVoice(v, { parts: () => parts, index: () => pi, show: showPart }); return pv; };
    const hushVoice = () => { revealNow = null; pv?.end(); pv = null; Sound.stopVoice(); };
    const splitParts = () => {
      partEl = card.querySelector<HTMLElement>('.intro-text');
      parts = [];
      pi = 0;
      requestAnimationFrame(() => {
        if (!partEl?.isConnected) return;
        const full = partEl.textContent ?? '';
        parts = oneLineParts(full, partEl);
        if (parts.length > 1) partEl.textContent = parts[0];
      });
    };
    const speak = () => {
      clearTimer();
      hushVoice();
      for (const id of ids) s.actors[id].bubble = undefined;
      const beat = beats[idx];
      clear(profile);
      clear(card);
      clear(tab);
      tab.className = 'intro-tab on';
      card.className = 'intro-card talk';
      if (beat.kind === 'react') {
        // 周りの反応：反応した人の絵と名前、ひと言（録ってあれば台詞ごとの声）。話題の人の方を向く
        const a = s.actors[beat.by];
        a.bubble = { text: '！', until: s.simTime + 3_600_000 };
        a.pos.dir = dirTo(a.pos.x, a.pos.y, s.actors[beat.about].pos.x, s.actors[beat.about].pos.y);
        profile.className = 'intro-profile on react';
        profile.append(bust(beat.by, beat.expr ?? 'normal', 'intro-bust'));
        tab.append(h('div', { class: 'intro-name' }, h('b', null, beat.by === 'hero' ? s.hero.name : NPC_BY_ID[beat.by as NpcId].name)));
        card.classList.add('react');
        const vc = beat.voice ? voiceClip(beat.by, beat.voice as ExtraVoice) : beat.by !== 'hero' ? lineClip(beat.by, beat.src ?? beat.text) : null;
        if (vc) sayVoice(vc).start();
        // 台詞の声をまだ録っていない反応（2026-12-18 本人の通し：モニカの「えへへ、ありがとっ！……」が無音）は、
        // 台詞の場面（playStory）と同じく、表情に合う中身の無い一言（えへへ・あぁ!? など）だけを頭に鳴らす。「…………。」のような声の無い文は鳴らさない
        const tag = !vc && beat.by !== 'hero' && beat.by in NPC_BY_ID && getLang() === 'ja' && /[^…。、！？!?〜ー・\s]/.test(beat.text)
          && !!playHitokoto(beat.by, hkEmo(beat.expr), s.hero.gender, undefined, { duck: true, tagOnly: true });
        card.append(tab, h('div', { class: 'intro-body' }, h('p', { class: 'intro-text react' }, beat.text)), h('div', { class: 'intro-next' }, vc || tag ? '♪' : '', ' ▼'));
        alignBust(); requestAnimationFrame(alignBust);
        splitParts();
        return;
      }
      const l = beat.line;
      const a = s.actors[l.id];
      G.introKnown?.add(l.id);
      a.bubble = { text: MARK, until: s.simTime + 3_600_000 };
      faceAll(l.id);
      drawHead(t('intro.count', { i: beat.n + 1, n: lines.length }));
      const meta = l.age != null ? `${t('intro.age', { n: l.age })}　${l.job ?? ''}` : l.job ? `${t('intro.player')}　${l.job}` : t('intro.player');
      profile.className = `intro-profile on${l.id === 'hero' ? ' hero' : ''}`;
      // 胸から上の絵は枠を付けず、透過のまま台詞の枠の上に立たせる
      // 登場の演出（introductions.json の reveal）：はじめは別の絵（サングラスなど）で出て、少し置いてからパッと外す。声は外したあと
      const reveal = l.id === 'hero' ? undefined : INTRO.entries[l.id]?.reveal;
      const b = bust(l.id, reveal ? reveal.from : 'normal', 'intro-bust');
      profile.append(b);
      // 名前と年齢・職業は 1 行の名札にまとめ、台詞の枠の上の縁にかぶせる。
      // 有名かどうかの印は出さない（周りの反応で感じ取らせる。本人の指摘 2026-11-30）。肩書きの一行だけ台詞の上に
      // 主人公は、有名な職業（2周目・特別な職業）の時だけ肩書きを出す
      const hj = l.id === 'hero' && heroFameLevel(s) >= 1 && !heroJobDef(s)?.secret ? heroJobDef(s) : undefined;
      const fame = hj ? { tag: jobText(hj, 'label', s.hero.gender) } : fameTag(l.id);
      tab.append(h('div', { class: 'intro-name' }, h('b', null, l.name)), h('span', { class: 'intro-meta' }, meta));
      card.append(
        tab,
        // 能力チャートは台詞と同時に、台詞の枠の右上へ（主人公は出さない。腕前はプレイヤー本人）
        ...(l.id === 'hero' ? [] : [introRadar(l.id as NpcId)]),
        h('div', { class: 'intro-body' }, ...(fame ? [h('div', { class: 'intro-fame-tag' }, fame.tag)] : []), h('p', { class: 'intro-text' }, l.text)),
        h('div', { class: 'intro-next' }, l.voice ? '♪' : '', ' ▼'));
      // 自動では次へ進まない。声は最後まで鳴らし、押されたら止めて次へ
      alignBust(); requestAnimationFrame(alignBust);
      splitParts();
      const voice = l.voice ? sayVoice(l.voice) : null;
      if (reveal) {
        const show = () => {
          clearTimer();
          revealNow = null;
          setBust(b, l.id, 'normal');
          b.classList.remove('intro-reveal');
          void b.offsetWidth;
          b.classList.add('intro-reveal');
          Sound.se('click');
        };
        revealNow = show;
        timer = setTimeout(() => { show(); voice?.start(); }, reveal.ms);
      } else voice?.start();
    };

    const next = () => {
      if (mode === 'gather') return;
      if (mode === 'depart') { end(); return; }
      Sound.se('click');
      if (partEl?.isConnected && pi < parts.length - 1) {
        // 押して次の文へ：前の文の声を止めて、その文の声から（声が無い時は、頭に鳴らした一言を止めるだけ）
        showPart(pi + 1);
        revealNow?.();
        if (pv) pv.jump(); else Sound.stopVoice();
        return;
      }
      if (idx >= beats.length - 1) { finishTalks(); return; }
      idx++;
      speak();
    };

    const startTalks = () => {
      mode = 'talk';
      idx = 0;
      speak();
    };

    /** 紹介を終える（飛ばした時も同じ）。解散して施設へ向かう */
    const finishTalks = () => {
      if (mode === 'depart') { end(); return; }
      G.introKnown = null;
      clearTimer();
      hushVoice();
      // 集合の途中で飛ばした時は、まだ歩いている人をその場の席へ置く
      for (const id of npcs) {
        const a = s.actors[id];
        const st = seatOf.get(id)!;
        if (!at(a, st)) { placeIn(s, id, room, st); a.path = []; }
        a.bubble = undefined;
      }
      faceAll(null);
      markIntroduced(s, ids);
      mode = 'depart';
      departAt = 0;
      const rng = rngOf(s);
      // 順番に、少しずつ間を空けて歩き出す
      const leave = npcs.slice().sort(() => rng.next() - 0.5);
      if (!stay) leave.forEach((id, i) => departing.push({ id: id as NpcId, at: i * INTRO.timing.departStaggerMs, dest: departRoom(id as NpcId, room, (r) => r in ROOMS && canEnter(s, id, r)), started: false }));
      skipBtn.style.visibility = 'hidden';
      drawHead(t('intro.done'));
      clear(profile);
      profile.className = 'intro-profile';
      clear(tab);
      tab.className = 'intro-tab';
      clear(card);
      card.className = 'intro-card wait';
      card.append(h('p', { class: 'intro-text narration' }, t(stay ? 'intro.doneTextStay' : 'intro.doneText')), h('div', { class: 'intro-foot' }, button(t(stay ? 'common.next' : 'cer.go'), () => end(), { kind: 'primary', autofocus: true })));
      G.save();
    };

    let ended = false;
    const end = () => {
      if (ended) return;
      ended = true;
      G.introKnown = null;
      window.removeEventListener('resize', onResize);
      clearTimer();
      hushVoice();
      // まだ歩き出していない人にも行き先を渡す（あとは自由時間の行動に任せる）
      for (const d of departing) if (!d.started) startDepart(d);
      G.cutscene = null;
      G.camFocus = null;
      closeLayer(layer);
      G.save();
      resolve();
    };

    const startDepart = (d: (typeof departing)[number]) => {
      d.started = true;
      const a = s.actors[d.id];
      if (!d.dest) return;
      const spots = ROOMS[d.dest].spots;
      a.goal = { kind: 'wander', room: d.dest, spot: spots.length ? spots[Math.floor(rngOf(s).next() * spots.length)] : undefined, until: s.simTime + 120_000 };
      setRouteTo(s, a, d.dest, a.goal.spot);
    };

    // フィールドの 1 コマごと（時計は進めない）
    G.cutscene = (dt: number) => {
      elapsed += dt;
      if (mode === 'gather') {
        let all = true;
        retry += dt;
        for (const id of npcs) {
          const a = s.actors[id];
          const st = seatOf.get(id)!;
          moveActor(s, a, dt, speedOf(id));
          if (at(a, st)) { a.path = []; a.pos.dir = dirTo(a.pos.x, a.pos.y, cx, cy); continue; }
          all = false;
          // 道を塞がれて止まった人は、少し待って探し直す
          if (!a.step && !a.path.length && retry > 600) setPathTo(s, a, st.x, st.y);
        }
        if (retry > 600) retry = 0;
        if (!all && elapsed > INTRO.timing.gatherTimeoutMs) {
          for (const id of npcs) { const a = s.actors[id]; const st = seatOf.get(id)!; if (!at(a, st)) { placeIn(s, id, room, st); a.path = []; } }
          all = true;
        }
        if (all) {
          if (settle < 0) { settle = 0; faceAll(null); }
          settle += dt;
          if (settle >= INTRO.timing.settleMs) startTalks();
        }
      } else if (mode === 'depart') {
        departAt += dt;
        for (const d of departing) if (!d.started && departAt >= d.at) startDepart(d);
        for (const id of npcs) {
          const a = s.actors[id];
          moveActor(s, a, dt, speedOf(id));
        }
        if (!stay && departAt >= INTRO.timing.departShowMs + departing.length * INTRO.timing.departStaggerMs) end();
      }
    };

    showGather();
    layer = openLayer(root, {
      pausesClock: true,
      name: 'introduction',
      onCancel: () => next(),
      onKey: (k) => (k === 'a' ? (next(), true) : false),
    });
  });
}
