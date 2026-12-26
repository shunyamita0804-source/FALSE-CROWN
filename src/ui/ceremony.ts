/**
 * 開会式（ゲーム開始時の導入）。中央ホールに 12 人が集まり、進行役が大会の仕組みを 7 段階で説明する。
 * 1 段階に 1 つのことだけを、図と短い言葉で示す。参加者の反応や質問を挟む。開いている間、大会の時計は止まる。
 * 手帳の「ルール」からいつでも見返せる（見返しでは参加者の反応を省く）。初めての時から飛ばせる（飛ばした時は、見返せる場所を一言知らせる。2026-12-25）。
 */
import { assetUrl } from '../assets/registry';
import { Sound } from '../audio/audio';
import { announce, announceClip } from '../audio/announce';
import { voiceClip } from '../audio/voice';
import { HOST, NPC_BY_ID, inCast, type NpcId } from '../data/characters';
import { CONFIG, FINAL_DAY } from '../data/config';
import { t } from '../i18n/i18n';
import { INTRO } from '../core/introduction';
import { ROOMS } from '../world/maps';

const introPlace = () => ROOMS[INTRO.venue.room]?.name ?? '';
import { bgUrl, bust, emblemUrl, icon } from './art';
import { ceremonyHall } from './cerhall';

import { button, clear, closeLayer, h, openLayer, toast, type Child, type Layer } from './dom';
import { oneLineParts } from './lineSeq';
import { partsVoice, type PartsVoice } from './voiceParts';

/** 開会式の全画面：広間に今回の参加者 12 人の後ろ姿を並べる（ui/cerhall.ts）。絵がそろっていなければ一枚絵（2026-11-28 受領）のまま */
const hallScreen = (panel: HTMLElement) => {
  const hall = ceremonyHall();
  const bg = hall?.bg ?? bgUrl('opening_ceremony') ?? bgUrl('opening');
  return h('div', { class: 'overlay solid cer-bg', style: bg ? `background-image:url("${bg}")` : '' }, hall?.people ?? null, panel);
};

/** voice：進行役の声（announcer.json のキー）。参加者の行は、その人の開会式の声（voice.json の extra.ceremony）があれば鳴らす */
/** answer：直前に参加者の問いかけが出る時は、こちらの言い方に替える（問いに答える形で自然につなぐ） */
interface Line { who: 'host' | NpcId; text: string; voice?: string; answer?: { text: string; voice: string } }
interface Stage { title: string; figure: () => Child; lines: Line[] }

const art = (path: string, cls: string): HTMLElement | null => {
  const url = assetUrl(path);
  return url ? h('img', { class: cls, src: url, alt: '', draggable: 'false' }) : null;
};
const big = (n: string, label: string, cls = '') => h('div', { class: `cer-big ${cls}` }, h('b', null, n), h('small', null, label));
const arrow = (s = '→') => h('span', { class: 'cer-arrow' }, s);
const box = (cls: string, ...c: Child[]) => h('div', { class: `cer-box ${cls}` }, ...c);

function stages(): Stage[] {
  // 人数と日数は日程から数える（顔ぶれや日程が変わっても合う）
  const days = CONFIG.schedule.filter((d) => d.day <= FINAL_DAY);
  const d1 = CONFIG.schedule[0];
  const fin = days[days.length - 1];
  return [
    {
      title: t('cer.t1'),
      figure: () => h('div', { class: 'cer-row' }, big(String(d1.players), t('cer.people')), arrow(), h('img', { class: 'cer-emblem', src: emblemUrl(), alt: '' }), arrow('＝'), big(t('cer.prizeN'), t('cer.prize'), 'gold')),
      lines: [
        { who: 'host', text: t('cer.h1', { n: d1.players }), voice: 'cer_h1' },
        { who: 'npc_09_asahina', text: t('cer.r1a') },
        { who: 'npc_04_mido', text: t('cer.r1b') },
        { who: 'npc_23_sebastian', text: t('cer.r1c') },
      ],
    },
    {
      title: t('cer.t2'),
      figure: () => h('div', { class: 'cer-days' }, days.map((d) => h('div', { class: `cer-day${d.day === FINAL_DAY ? ' final' : ''}` }, h('small', null, `DAY ${d.day}`), h('b', null, String(d.players)), h('i', null, d.day === FINAL_DAY ? t('cer.final') : '−1')))),
      lines: [
        { who: 'host', text: t('cer.h2', { days: FINAL_DAY, final: fin.players }), voice: 'cer_h2' },
        { who: 'npc_06_kiryu', text: t('cer.r2a') },
        // 12-16 本人：追加の5人もオブザーバーの説明に反応する（声は後で録る。今は字幕だけ）
        { who: 'npc_16_yulia', text: t('cer.r2b') },
      ],
    },
    {
      title: t('cer.t3'),
      figure: () => h('div', { class: 'cer-row' },
        box('', h('small', null, '12:00'), h('b', null, t('cer.main')), h('span', null, t('cer.everyone'))), arrow(),
        h('div', { class: 'cer-split' }, box('living', h('b', null, t('house.living')), h('span', null, t('cer.upper'))), box('prison', h('b', null, t('house.prison')), h('span', null, t('cer.lower')))), arrow(),
        box('prison', h('small', null, '18:00'), h('b', null, t('cer.prisonMatch')), h('span', null, t('cer.prisonOnly'))), arrow(),
        box('out', icon('eliminated'), h('b', null, t('cer.out1')))),
      lines: [
        { who: 'host', text: t('cer.h3'), voice: 'cer_h3' },
        { who: 'npc_08_dojima', text: t('cer.r3a') },
        { who: 'host', text: t('cer.h3b'), voice: 'cer_h3b' },
        { who: 'npc_17_allen', text: t('cer.r3b') },
        // 12-17 レックス・モニカ（追加の参加者）の反応。声は 12-17 の台本で録る
        { who: 'npc_25_rex', text: t('cer.r3c') },
      ],
    },
    {
      title: t('cer.t4'),
      figure: () => h('div', { class: 'cer-col' },
        h('div', { class: 'cer-row' }, big(String(d1.players), t('cer.day1')), arrow(), big(String(d1.players - d1.prison), t('house.living'), 'living'), h('span', { class: 'cer-plus' }, '＋'), big(String(d1.prison), t('house.prison'), 'prison'), arrow(), big('1', t('cer.outLabel'), 'out')),
        h('div', { class: 'cer-note' }, t('cer.n4'))),
      lines: [
        { who: 'host', text: t('cer.h4', { living: d1.players - d1.prison, prison: d1.prison }), voice: 'cer_h4' },
        { who: 'npc_03_kurose', text: t('cer.r4a') },
        { who: 'host', text: t('cer.h4b'), voice: 'cer_h4b' },
        // レオンの合いの手（2026-12-01 本人の録音。ユリウスと入れ替えた時に台本から抜けていた）
        { who: 'npc_02_kanzaki', text: t('cer.r4b') },
        { who: 'npc_21_noir', text: t('cer.r4c') },
        { who: 'npc_22_niveal', text: t('cer.r4d') },
      ],
    },
    {
      title: t('cer.t5'),
      figure: () => h('div', { class: 'cer-col' },
        h('div', { class: 'cer-row' }, h('div', { class: 'cer-piece' }, icon('piece_gold'), h('b', null, '× 3')), arrow(),
          box('ok', h('b', null, t('cer.use1'))), box('ok', h('b', null, t('cer.use2'))), box('ok', h('b', null, t('cer.use3')))),
        h('div', { class: 'cer-row' }, box('ng', h('b', null, `✕ ${t('cer.ban1')}`)), box('ng', h('b', null, `✕ ${t('cer.ban2')}`)), box('ng', h('b', null, `✕ ${t('cer.ban3')}`)))),
      lines: [
        { who: 'host', text: t('cer.h5'), voice: 'cer_h5' },
        { who: 'npc_10_kujo', text: t('cer.r5a') },
        { who: 'host', text: t('cer.h5b'), voice: 'cer_h5b', answer: { text: t('cer.h5reply'), voice: 'cer_h5b_reply' } },
        { who: 'npc_19_celine', text: t('cer.r5b') },
      ],
    },
    {
      title: t('cer.t6'),
      figure: () => h('div', { class: 'cer-row' }, art('ui/v11/common/rescue_medal', 'cer-medal'), h('div', { class: 'cer-col' },
        h('div', { class: 'cer-row' }, box('', icon('trophy'), h('b', null, t('cer.first'))), arrow(), box('prison', h('b', null, t('cer.save1'))), arrow('⇄'), box('living', h('b', null, t('cer.swap1')))),
        h('div', { class: 'cer-note' }, t('cer.n6')))),
      lines: [
        { who: 'host', text: t('cer.h6'), voice: 'cer_h6' },
        { who: 'npc_05_shiraishi', text: t('cer.r6a') },
        { who: 'npc_12_kuze', text: t('cer.r6b') },
        { who: 'npc_20_marlene', text: t('cer.r6c') },
        { who: 'npc_02_julius', text: t('cer.r6d') },
      ],
    },
    {
      title: t('cer.t7'),
      figure: () => h('div', { class: 'cer-col' },
        h('div', { class: 'cer-time' }, ([['07:00', 'cer.tm1'], ['08:00', 'cer.tm8'], ['12:00', 'cer.tm2'], ['14:00', 'cer.tm3'], ['18:00', 'cer.tm4'], ['19:30', 'cer.tm5'], ['20:30', 'cer.tm6'], ['24:00', 'cer.tm7']] as const).map(([tm, k]) => h('div', { class: `cer-tm${k === 'cer.tm2' || k === 'cer.tm4' ? ' hl' : ''}` }, h('b', null, tm), h('span', null, t(k)), k === 'cer.tm8' ? h('small', { class: 'cer-tm-note' }, t('cer.tm8n')) : null))),
        h('div', { class: 'cer-row' }, box('', icon('key_gold'), h('span', null, t('cer.life1'))), box('', icon('alliance'), h('span', null, t('cer.life2'))), box('', icon('lock'), h('span', null, t('cer.life3'))))),
      lines: [
        { who: 'host', text: t('cer.h7'), voice: 'cer_h7' },
        { who: 'npc_07_tachibana', text: t('cer.r7a') },
        { who: 'npc_11_kisaragi', text: t('cer.r7b') },
        { who: 'host', text: t('cer.h7b'), voice: 'cer_h7b' },
        // 12-17 ワット（追加の参加者）も説明に反応する。声は 12-17 の台本で録る
        { who: 'npc_24_watt', text: t('cer.r7d') },
        { who: 'npc_26_monica', text: t('cer.r7e') },
        { who: 'npc_18_lance', text: t('cer.r7c') },
      ],
    },
  ];
}

/** 開会式を再生する。review は手帳からの見返し（進行役の説明だけ）。skippable なら飛ばせる */
export function ceremonyScreen(opts: { review?: boolean; skippable?: boolean } = {}): Promise<void> {
  // 参加者は毎回の抽選で変わる。今回いない人の反応は省く（いる時だけ言う人の行もある）
  const all = stages().map((s) => ({ ...s, lines: s.lines.filter((l) => l.who === 'host' || inCast(l.who)) }))
    .map((s) => (opts.review ? { ...s, lines: s.lines.filter((l) => l.who === 'host').slice(0, 1) } : s));
  // 参加者の問いかけの直後に来る進行役の行は、答える形の言い方に替える
  for (const s of all) s.lines = s.lines.map((l, i) => (l.answer && i > 0 && s.lines[i - 1].who !== 'host' ? { ...l, ...l.answer } : l));
  return new Promise((resolve) => {
    let layer: Layer;
    let si = 0;
    let li = 0;
    const head = h('div', { class: 'tut-head' });
    const fig = h('div', { class: 'tut-fig cer-fig' });
    const say = h('div', { class: 'cer-say' });
    // 台詞の箱を押しても次の行へ（オープニングまでの台詞は箱を押して進むので、ここだけ「次へ」しか効かないと止まったように見えた。2026-12-21 通しの確認）
    say.addEventListener('click', () => next());
    const foot = h('div', { class: 'tut-foot' });
    // 進行の声：始めに歓迎、終わりに開幕の宣言（見返しの時は鳴らさない）
    // 説明が終わったら、開会式の曲をゆっくり消す（このあと自己紹介の曲に切り替わる）
    const done = () => { voiceTurn++; pv?.end(); Sound.stopVoice(); closeLayer(layer); if (!opts.review) { void announce('tournament_open'); Sound.bgm(null, 3200); } resolve(); };
    // 声：始めの歓迎（opening）が終わってから 1 行目の声。行を進めたら前の声を止める
    let opened: Promise<unknown> | null = null;
    let voiceTurn = 0;
    let pv: PartsVoice | null = null;
    const speak = (l: Line) => {
      const turn = ++voiceTurn;
      pv?.end();
      pv = null;
      // 始めの歓迎の声の途中なら止めずに、言い終わってから 1 行目を鳴らす
      if (!opened) Sound.stopVoice();
      if (opts.review) return;
      const clip = l.who === 'host' ? (l.voice ? announceClip(l.voice) : null) : voiceClip(l.who, 'ceremony');
      if (!clip) return;
      const v = pv = partsVoice(clip, { parts: () => parts, index: () => pi, show: showPart });
      const go = () => { if (turn === voiceTurn) v.start(); };
      if (opened) { const p = opened; opened = null; void p.then(go); } else go();
    };
    // 1 行に収まらない台詞は文で分けて、箱を押すたびに次の文へ。声も押した文の所から鳴らし直し、押さずに待てば声に合わせて文が替わる（2026-12-22 本人。ui/voiceParts.ts）
    let parts: string[] = [];
    let pi = 0;
    let partEl: HTMLElement | null = null;
    const showPart = (k: number) => { pi = k; if (partEl) partEl.textContent = parts[k]; };
    const next = () => {
      // voiceTurn を進めて、歓迎の声の後に 1 行目を鳴らす約束を取り消してから、その文の声を鳴らす
      if (partEl && pi < parts.length - 1) { showPart(pi + 1); Sound.se('page'); voiceTurn++; if (pv) pv.jump(); return; }
      const st = all[si];
      if (li < st.lines.length - 1) { li++; Sound.se('page'); drawLine(); return; }
      if (si < all.length - 1) { si++; li = 0; Sound.se('page'); draw(); return; }
      done();
    };
    const back = () => { if (si > 0) { si--; li = 0; draw(); } };
    const drawLine = () => {
      const l = all[si].lines[li];
      const isHost = l.who === 'host';
      speak(l);
      clear(say);
      say.className = `cer-say${isHost ? ' host' : ''}`;
      say.append(
        bust(isHost ? 'host_observer' : l.who, 'normal', 'cer-bust'),
        h('div', { class: 'cer-bubble' }, h('b', null, isHost ? HOST.name : NPC_BY_ID[l.who as NpcId].name), partEl = h('p', null, l.text)));
      parts = [l.text];
      pi = 0;
      // 画面に付いてから幅を測って分ける
      requestAnimationFrame(() => {
        if (!partEl?.isConnected || partEl.textContent !== l.text) return;
        parts = oneLineParts(l.text, partEl);
        partEl.textContent = parts[0];
      });
      clear(foot);
      const last = si === all.length - 1 && li === all[si].lines.length - 1;
      foot.append(
        opts.skippable || opts.review ? button(t(opts.review ? 'common.close' : 'cer.skip'), () => { done(); if (!opts.review) toast(t('cer.skipped')); }, { kind: 'ghost', small: true }) : h('span', null),
        h('span', { class: 'spacer' }),
        si > 0 ? button(t('common.back'), back, { small: true }) : h('span', null),
        button(t(last ? (opts.review ? 'common.close' : 'cer.end') : 'common.next'), next, { kind: 'primary', autofocus: true }));
    };
    const draw = () => {
      clear(head);
      head.append(h('span', { class: 'tut-id' }, t('cer.title')), h('b', { class: 'tut-title' }, all[si].title),
        h('span', { class: 'tut-dots' }, all.map((_, i) => h('i', { class: i === si ? 'on' : i < si ? 'past' : '' }))));
      clear(fig);
      const f = all[si].figure();
      fig.append(...(Array.isArray(f) ? (f as Node[]) : [f as Node]));
      drawLine();
    };
    if (!opts.review) opened = announce('opening');
    draw();
    layer = openLayer(hallScreen(h('div', { class: 'tut cer' }, head, fig, say, foot)), { pausesClock: true, name: 'ceremony' });
  });
}

/**
 * 開会式の後：2 画面で進む（2026-12-02 本人の指示）。
 * 1 画面目「支給品の受け取り」：クラウンメダル×3 と個室の鍵を一つずつ大きく出し、受け取りの音を鳴らす。
 * 2 画面目：今から自己紹介を行うことを伝え、ゲームホールへ。
 */
export function handoutScreen(): Promise<void> {
  return new Promise((resolve) => {
    let layer: Layer;
    const timers: number[] = [];
    const later = (ms: number, f: () => void) => timers.push(window.setTimeout(f, ms));
    const done = () => { timers.forEach(clearTimeout); closeLayer(layer); resolve(); };
    const panel = h('div', { class: 'rs ho' });
    const item = (art: Child, name: string, sub: string) => h('div', { class: 'ho-item' }, art, h('b', null, name), h('span', null, sub), h('i', { class: 'ho-got' }, t('cer.got')));
    const toIntro = () => {
      timers.forEach(clearTimeout);
      clear(panel);
      Sound.se('page');
      panel.append(
        h('div', { class: 'rs-title pop' }, t('cer.next')),
        h('div', { class: 'rs-text' }, t('cer.nextText', { place: introPlace() })),
        h('div', { class: 'rs-foot' }, button(t('cer.toIntro', { place: introPlace() }), done, { kind: 'primary', autofocus: true })));
    };
    const piece = item(h('div', { class: 'cer-piece' }, icon('piece_gold'), h('b', null, '× 3')), t('cer.give1'), t('cer.give1s'));
    const key = item(icon('key_gold'), t('cer.give2t'), t('cer.give2'));
    const row = h('div', { class: 'ho-items' });
    const foot = h('div', { class: 'rs-foot' });
    panel.append(h('div', { class: 'rs-title' }, t('cer.giveTitle')), row, foot);
    later(350, () => { row.append(piece); Sound.se('coins'); });
    later(1250, () => { row.append(key); Sound.se('latch'); });
    later(1900, () => foot.append(button(t('common.next'), toIntro, { kind: 'primary', autofocus: true })));
    layer = openLayer(hallScreen(panel), { pausesClock: true, name: 'handout' });
  });
}
