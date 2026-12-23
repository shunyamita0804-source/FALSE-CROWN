/**
 * PANDEMIC ARK 新しい会議の画面（試作、docs/ark_council.md）。
 * 常に出す操作は「主張する」「反応する」「根回しする」の3つまで。細かい選択は一段下（下から出る札）。
 * 画面は今の議題だけ。終わった議題は1行に畳む。
 */
import { h, button } from '../dom';
import { face } from '../art';
import {
  C_RULES,
  C_SLOT_WORD,
  cAlive,
  cCoverCandidates,
  cDeflectCandidates,
  cHeroBindings,
  cRel,
  cHeroClaimOptions,
  cHeroCoverOptions,
  cHeroFact,
  cHeroSelfClaimOptions,
  cName,
  cPhaseLeft,
  cPublicSusp,
  cSituation,
  cTopic,
  cVirus,
  heroClaim,
  heroCover,
  heroDeal,
  heroDealReply,
  heroDefend,
  heroReact,
  heroRedPick,
  heroVote,
  type CDealKind,
  type CLine,
  type CouncilState,
} from '../../matches/ark_council';
import type { CharId } from '../../data/characters';
import { Sound } from '../../audio/audio';
import { countdownReset, countdownSe } from '../../audio/countdown';
import './arkcouncil.css';

/** 会議の画面部品（design_1211 の ARK 会議 UI。public/assets/ui/ark/council/akc_*.png） */
const ART = (name: string) => `${import.meta.env.BASE_URL}assets/ui/ark/council/akc_${name}.png`;
const art = (name: string, cls = '') => h('img', { class: `akc-art ${cls}`, src: ART(name), alt: '', draggable: false });
/** 発言ごとの「もう見せた」印。描き直しのたびに全部の発言がふわっと出直さないように、新しい発言だけ動かす */
const seenLine = new WeakMap<CouncilState, number>();
/** 投票の判を押した瞬間・約束が守られた瞬間の演出を、1 回だけ出すための印 */
const fx = new WeakMap<CouncilState, { stampAt?: number; stampOn?: string; keptAt?: number; betrayShown?: boolean }>();
const fxOf = (s: CouncilState) => {
  let f = fx.get(s);
  if (!f) fx.set(s, (f = {}));
  return f;
};

export interface CouncilUi {
  /** 一段下の札：どの操作の、どこまで選んだか */
  sheet?: 'claim' | 'react' | 'nema' | 'deflect' | 'cover' | 'coverGround' | 'selfClaim';
  nemaKind?: CDealKind;
  nemaTo?: CharId;
  react?: number;
  vote?: CharId | 'skip';
  /** 試作の確認用：裏で起きたことを見せる */
  debug?: boolean;
  /** 本番の ARK（試作の確認用のボタンを出さない） */
  prod?: boolean;
  /** 本番：結果の画面の下に出す一言（次の探索まで など） */
  footer?: string;
}

const GROUNDS_LABEL: Record<string, string> = { record: '施設の記録', scan: '検査', near: 'すぐ近くで目撃', saw: '目撃', none: '根拠なし', passage: '秘密通路を目撃' };
const ROLE_NAME: Record<string, string> = { citizen: '市民', inspector: '検査官', spreader: '感染者', insider: '内通者' };
const fmt = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;

function meter(s: CouncilState, id: CharId) {
  const n = Math.max(-40, Math.min(60, cPublicSusp(s, id)));
  const pct = ((n + 40) / 100) * 100;
  return h('div', { class: 'akc-meter', title: '場の疑い' }, h('span', { class: 'akc-meter-lo' }, '晴れ'), h('i', null, h('b', { style: `--x:${pct}%` })), h('span', { class: 'akc-meter-hi' }, '濃い'));
}

/**
 * 役職を名乗った人（2026-12-11 本人「誰が何に名乗り出たかをアイコンのところに」）。
 * 会議で名乗れる役職は検査官だけ：検査（scan）を根拠に話した人＝「検査官は私」と言った人。
 * 2人以上いれば対抗（どちらかが嘘）なので、印を赤くする。
 */
function claimants(s: CouncilState): Map<CharId, { role: 'inspector'; contested: boolean }> {
  const ids = new Set<CharId>();
  for (const t of s.topics) for (const l of t.lines) if (l.from !== 'system' && l.grounds === 'scan' && (l.kind === 'raise' || l.kind === 'claim' || l.kind === 'cover' || l.kind === 'counter')) ids.add(l.from);
  const out = new Map<CharId, { role: 'inspector'; contested: boolean }>();
  for (const id of ids) out.set(id, { role: 'inspector', contested: ids.size > 1 });
  return out;
}
/** 顔アイコンに重ねる名乗りの印（虫めがね＝検査官） */
const claimBadge = (c?: { contested: boolean }) => (c ? h('span', { class: `akc-claim-badge${c.contested ? ' contested' : ''}`, title: c.contested ? '検査官を名乗った（対抗あり）' : '検査官を名乗った' }, art('ground_scan')) : null);
/** 顔アイコン＋名乗りの印 */
const faceC = (id: CharId | string, size: string, cl: Map<CharId, { contested: boolean }>) => {
  const c = cl.get(id as CharId);
  return c ? h('span', { class: `akc-face-wrap${size ? ' ' + size : ''}` }, face(id, size), claimBadge(c)) : face(id, size);
};

function people(s: CouncilState): HTMLElement {
  const topic = cTopic(s);
  const cl = claimants(s);
  const binds = cHeroBindings(s);
  return h(
    'aside',
    { class: 'akc-people' },
    s.players.map((id) =>
      h(
        'div',
        {
          class: `akc-person${s.p[id]?.alive ? '' : ' dead'}${topic?.target === id ? ' topic' : ''}${s.p.hero?.mates.includes(id) ? ' mate' : ''}`,
        },
        faceC(id, 'sm', cl),
        h('small', null, id === 'hero' ? 'あなた' : cName(s, id)),
        cl.has(id) ? h('em', { class: `akc-claim-name${cl.get(id)!.contested ? ' contested' : ''}` }, '検査官') : null,
        id !== 'hero' && binds.some((b) => b.from === id || b.to === id) ? art(binds.some((b) => (b.from === id || b.to === id) && b.kind === 'alliance') ? 'pin_alliance' : 'pin_promise', 'akc-pin') : null,
      ),
    ),
  );
}

const GROUND_ART: Record<string, string> = { record: 'ground_record', scan: 'ground_scan', near: 'ground_saw', saw: 'ground_saw', none: 'ground_none', passage: 'ground_saw' };
function lineView(s: CouncilState, l: CLine, ui: CouncilUi, rerender: () => void, fresh: boolean, cl: Map<CharId, { contested: boolean }>): HTMLElement {
  const mine = l.from === 'hero';
  const reactable = !mine && l.from !== 'system' && l.dir !== 0 && !s.heroReact[l.id] && s.phase === 'agenda';
  const me = s.heroReact[l.id];
  const el = h(
    'div',
    {
      class: `akc-line k-${l.kind}${mine ? ' mine' : ''}${l.contradicted ? ' contradicted' : ''}${ui.react === l.id ? ' selected' : ''}${fresh ? ' fresh' : ''}${reactable ? ' reactable' : ''}`,
      onclick: () => {
        if (!reactable) return;
        Sound.se('select');
        ui.react = l.id;
        ui.sheet = 'react';
        rerender();
      },
    },
    faceC(l.from as string, 'sm', cl),
    h(
      'div',
      { class: 'akc-bubble' },
      h(
        'div',
        { class: 'akc-line-head' },
        h('b', null, mine ? 'あなた' : cName(s, l.from)),
        cl.has(l.from as CharId) && !l.selfClaim && l.kind !== 'counter' ? h('span', { class: `akc-tag claimed${cl.get(l.from as CharId)!.contested ? ' contested' : ''}` }, '検査官（名乗り）') : null,
        l.kind === 'cover' ? h('span', { class: 'akc-tag cover' }, '庇う') : null,
        l.kind === 'askCover' ? h('span', { class: 'akc-tag ask' }, `${cName(s, l.other)}に頼む`) : null,
        l.kind === 'refuse' ? h('span', { class: 'akc-tag refuse' }, '断る') : null,
        l.kind === 'counter' ? h('span', { class: 'akc-tag counter' }, `検査官として${l.target === 'hero' ? 'あなた' : cName(s, l.target)}に対抗`) : null,
        l.selfClaim ? h('span', { class: 'akc-tag counter' }, '検査官を名乗る') : null,
        l.dir !== 0 || l.kind === 'cover' ? h('span', { class: `akc-ground g-${l.grounds}` }, art(GROUND_ART[l.grounds]), GROUNDS_LABEL[l.grounds]) : null,
        l.contradicted ? h('span', { class: 'akc-tag bad' }, '記録と食い違い') : null,
      ),
      h('p', null, l.text),
      l.dir !== 0
        ? h(
            'div',
            { class: 'akc-react' },
            h('span', { class: `agree${me === 'agree' ? ' me' : ''}` }, art(me === 'agree' ? 'react_agree_on' : 'react_agree'), `同意 ${l.agree.length}`),
            h('span', { class: `doubt${me === 'doubt' ? ' me' : ''}` }, art(me === 'doubt' ? 'react_doubt_on' : 'react_doubt'), `疑問 ${l.doubt.length}`),
          )
        : null,
    ),
  );
  return el;
}

function closedChips(s: CouncilState): HTMLElement | null {
  const done = s.topics.filter((t) => t.step === 'done');
  if (!done.length) return null;
  return h(
    'div',
    { class: 'akc-closed' },
    done.map((t, i) =>
      h('span', { class: `akc-chip v-${t.verdict}` }, face(t.target, 'xs'), h('span', null, `議題${i + 1} ${t.target === 'hero' ? 'あなた' : cName(s, t.target)}：${t.verdict === 'up' ? '疑いが強まった' : t.verdict === 'down' ? '疑いが晴れてきた' : '決め手なし'}`)),
    ),
  );
}

// ---------- 下から出る札（一段下の選択） ----------
function sheet(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement | null {
  const close = () => {
    ui.sheet = undefined;
    ui.react = undefined;
    ui.nemaKind = undefined;
    ui.nemaTo = undefined;
    rerender();
  };
  const wrap = (title: string, sub: string | null, body: HTMLElement[], cls = '') => h('div', { class: `akc-sheet ${cls}` }, h('header', null, h('b', null, title), sub ? h('small', null, sub) : null, button('やめる', close, { small: true, kind: 'ghost', cls: 'akc-cancel' })), h('div', { class: 'akc-sheet-body' }, body));
  /** 弁明・根拠などの選ぶ札（左にアイコン、大きな題、小さな説明）。lie は嘘を含む選び方（紅の縁） */
  const choice = (ic: string | null, title: string, sub: string, on: () => void, o: { lie?: boolean; primary?: boolean } = {}) =>
    button(h('span', { class: 'akc-choice-in' }, ic ? art(ic, 'akc-choice-ic') : null, h('span', null, h('b', null, title), h('small', null, sub))), on, { cls: `akc-choice${o.lie ? ' lie' : ''}` });
  const timer = (until: number, total: number) => h('i', { class: 'akc-timer', 'data-until': String(until), 'data-total': String(total), style: `--p:${Math.max(0, Math.min(1, (until - s.t) / total))}` }, art('auto_timer'));
  const topic = cTopic(s);

  // 主人公への問いかけ（弁明・庇いの頼み・持ちかけ）が最優先
  if (s.prompt?.kind === 'defense' && topic) {
    const f = cHeroFact(s)!;
    if (ui.sheet === 'deflect')
      return wrap(
        'ほかの人を指す',
        '自分で見た人なら強い。根拠なしで指すと、あなたの信用が下がる',
        cDeflectCandidates(s, 'hero').map((c) => button(h('span', { class: 'akc-pick' }, face(c.id, 'sm'), cName(s, c.id), h('small', null, c.seen ? `${C_SLOT_WORD[topic.slot]}・${topic.area}で見た` : '根拠なし')), () => (heroDefend(s, 'deflect', c.id), close()))),
      );
    if (ui.sheet === 'cover')
      return wrap(
        '誰に庇ってもらう？',
        '受けるかは相手しだい。根拠のない庇いは、その人の信用も下げる',
        cCoverCandidates(s, 'hero').map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'sm'), cName(s, id), s.p.hero!.mates.includes(id) ? h('small', { class: 'red' }, '相方') : h('small', null, `友好度 ${Math.round(cRel(s, id, 'hero').f)}`)), () => (heroDefend(s, 'cover', id), close()))),
      );
    if (ui.sheet === 'selfClaim')
      return wrap(
        '検査官を名乗る：誰を陽性と言う？',
        '最後の切り札。本物の検査官が生きていれば対抗され、信用の低い方が強く疑われる',
        cHeroSelfClaimOptions(s).map((o) => choice('ground_scan', `${cName(s, o.id)}は陽性だった`, o.lie ? '嘘' : '検査の結果', () => (heroDefend(s, 'claimInsp', o.id), close()), { lie: o.lie })),
      );
    const left = Math.max(0, s.prompt.until - s.t);
    return h(
      'div',
      { class: 'akc-sheet akc-ask' },
      h('header', null, h('b', null, 'あなたが議題になった。どう答える？'), timer(s.prompt.until, C_RULES.heroWait), h('small', { 'data-prompt-left': '' }, `${fmt(left)} で「ごまかす」`)),
      h(
        'div',
        { class: 'akc-choices' },
        choice('choice_ic_fact', '事実を話す', f.same ? `${C_SLOT_WORD[topic.slot]}は${f.area}にいた（認める）` : `${C_SLOT_WORD[topic.slot]}は${f.area}にいた${f.record ? '（記録あり）' : ''}`, () => heroDefend(s, 'fact') && rerender()),
        choice('choice_ic_evade', 'ごまかす', 'はっきり言わない。崩されにくいが疑いは残る', () => heroDefend(s, 'dodge') && rerender()),
        choice('choice_ic_point', 'ほかの人を指す', '疑いをそらす', () => ((ui.sheet = 'deflect'), rerender())),
        choice('choice_ic_shield', '庇ってもらう', '仲のいい人に頼む', () => ((ui.sheet = 'cover'), rerender())),
        cHeroSelfClaimOptions(s).length ? choice('ground_scan', '検査官を名乗る', '最後の切り札。偽物なら対抗されて終わる', () => ((ui.sheet = 'selfClaim'), rerender())) : null,
      ),
    );
  }
  if (s.prompt?.kind === 'coverAsk') {
    const asker = s.prompt.asker;
    if (ui.sheet === 'coverGround')
      return wrap(
        `${cName(s, asker)}を何で庇う？`,
        '根拠が強いほど効く。根拠なしなら、あなたの信用も下がる。作り話は記録とぶつかると2人とも疑われる',
        cHeroCoverOptions(s).map((o) => choice(GROUND_ART[o.grounds], o.label, o.fake ? '嘘' : GROUNDS_LABEL[o.grounds], () => (heroCover(s, true, o.id), close()), { lie: o.fake })),
      );
    return h(
      'div',
      { class: 'akc-sheet akc-ask' },
      h('header', null, face(asker, 'sm'), h('b', null, `${cName(s, asker)}が、あなたに庇ってほしいと頼んでいる`), timer(s.prompt.until, C_RULES.heroWait), h('small', { 'data-prompt-left': '' }, `${fmt(Math.max(0, s.prompt.until - s.t))} で断ったことになる`)),
      h('div', { class: 'akc-choices two' }, choice('choice_ic_shield', '庇う', '何を根拠に庇うかを選ぶ', () => ((ui.sheet = 'coverGround'), rerender())), choice(null, '断る', '頼んだ人との仲は少し下がる', () => heroCover(s, false) && rerender())),
    );
  }
  if (s.prompt?.kind === 'deal') {
    const d = s.deals.find((x) => x.id === (s.prompt as { deal: number }).deal)!;
    return h(
      'div',
      { class: 'akc-sheet akc-ask' },
      h('header', null, face(d.from, 'sm'), art(d.kind === 'alliance' ? 'pin_alliance' : 'pin_promise', 'akc-head-ic'), h('b', null, `${cName(s, d.from)}から${d.kind === 'alliance' ? '同盟' : 'お願い'}`), h('small', null, '札は減らない')),
      h('p', { class: 'akc-quote' }, `「${d.text}」`),
      h('div', { class: 'akc-choices two' }, choice(null, '受ける', `${cName(s, d.vote)}に入れる約束になる`, () => heroDealReply(s, d.id, true) && rerender()), choice(null, '断る', '相手との仲は少し下がる', () => heroDealReply(s, d.id, false) && rerender())),
    );
  }
  if (ui.sheet === 'claim' && topic) {
    return wrap(
      topic.target === 'hero' ? '検査官の話に対抗する' : `${cName(s, topic.target)}について主張する`,
      '嘘もつける。ただし記録や誰かの目撃とぶつかると、あなたが疑われる',
      cHeroClaimOptions(s).map((o) => choice(/検査/.test(o.label) ? 'ground_scan' : 'ground_saw', o.label, o.lie ? '嘘' : '本当', () => (heroClaim(s, o.id), close()), { lie: o.lie })),
    );
  }
  if (ui.sheet === 'react' && topic) {
    const l = topic.lines.find((x) => x.id === ui.react) ?? [...topic.lines].reverse().find((x) => x.from !== 'hero' && x.dir !== 0 && !s.heroReact[x.id]);
    if (!l) return wrap('反応する', '反応できる発言がない', []);
    ui.react = l.id;
    return wrap(`${cName(s, l.from)}の発言に`, `「${l.text.slice(0, 34)}${l.text.length > 34 ? '…' : ''}」`, [h('div', { class: 'akc-choices two' }, [
      choice('react_agree_on', '同意', 'この発言を信じる', () => (heroReact(s, l.id, 'agree'), close())),
      choice('react_doubt_on', '疑問', 'この発言はあやしい', () => (heroReact(s, l.id, 'doubt'), close())),
    ])]);
  }
  if (ui.sheet === 'nema' && s.phase === 'nemawashi') {
    if (!ui.nemaKind)
      return wrap(
        '根回し　どの札を使う？',
        `持ち札 ${s.cards} 枚`,
        [
          h(
            'div',
            { class: 'akc-kinds' },
            ([
              ['promise', '約束する', '相手の入れたい人に、自分も入れる。信用が上がる'],
              ['request', 'お願いする', '「〇〇に入れて」と頼む'],
              ['alliance', '同盟を組む', '票をそろえ、次の会議でかばい合う。受ける条件は厳しめ'],
            ] as [CDealKind, string, string][]).map(([k, t, sub]) => button(h('span', { class: 'akc-kind' }, art(`card_${k}`, 'akc-kind-card'), h('b', null, t), h('small', null, sub)), () => ((ui.nemaKind = k), rerender()), { cls: 'akc-kind-btn' })),
          ),
        ],
        'kinds',
      );
    const used = new Set(s.deals.filter((d) => d.from === 'hero').map((d) => d.to));
    const others = cAlive(s).filter((x) => x !== 'hero');
    if (!ui.nemaTo)
      return wrap(
        { promise: '誰と約束する？', request: '誰にお願いする？', alliance: '誰と組む？' }[ui.nemaKind],
        null,
        others.map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'sm'), cName(s, id)), () => {
          if (ui.nemaKind === 'promise') {
            heroDeal(s, 'promise', id);
            close();
          } else {
            ui.nemaTo = id;
            rerender();
          }
        }, { disabled: used.has(id) })),
        'grid',
      );
    return wrap(
      `${cName(s, ui.nemaTo)}に、誰へ入れてもらう？`,
      null,
      others.filter((x) => x !== ui.nemaTo).concat(s.p.hero!.alive ? [] : []).map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'sm'), cName(s, id)), () => (heroDeal(s, ui.nemaKind!, ui.nemaTo!, id), close()))),
      'grid',
    );
  }
  return null;
}

// ---------- 段ごとの中央 ----------
function situation(s: CouncilState): HTMLElement {
  const lines = cSituation(s);
  return h('div', { class: 'akc-situation' }, h('b', null, `ROUND ${s.round}　会議を始めます`), h('ol', null, lines.map((t) => h('li', null, t))), h('small', null, '疑いの集まる人から、1人ずつ議題にします'));
}
function agenda(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement {
  const topic = s.topics.at(-1);
  if (!topic) return h('div', { class: 'akc-empty' }, '議題を決めています…');
  const cl = claimants(s);
  const seen = seenLine.get(s) ?? 0;
  seenLine.set(s, Math.max(seen, ...topic.lines.map((l) => l.id)));
  const feed = h(
    'div',
    { class: 'akc-feed' },
    topic.lines.map((l) => lineView(s, l, ui, rerender, l.id > seen, cl)),
    topic.step === 'done' ? h('div', { class: `akc-verdict v-${topic.verdict}` }, `${topic.target === 'hero' ? 'あなた' : cName(s, topic.target)}への疑い：${topic.verdict === 'up' ? '強まった' : topic.verdict === 'down' ? '晴れてきた' : '決め手なし'}`) : null,
  );
  queueMicrotask(() => (feed.scrollTop = feed.scrollHeight));
  return h(
    'div',
    { class: 'akc-agenda' },
    h(
      'section',
      { class: 'akc-topic' },
      closedChips(s),
      h('header', null, h('span', { class: 'akc-ring' }, face(topic.target, ''), art('topic_face_ring'), claimBadge(cl.get(topic.target))), h('div', null, h('small', null, `議題 ${s.topics.length} / ${s.maxTopics}　${C_SLOT_WORD[topic.slot]}・${topic.area}`), h('b', null, topic.target === 'hero' ? 'あなた' : cName(s, topic.target))), meter(s, topic.target)),
      feed,
    ),
  );
}
function nemawashi(s: CouncilState): HTMLElement {
  const mine = s.deals.filter((d) => d.from === 'hero' || (d.to === 'hero' && d.accepted !== null)).sort((a, b) => b.id - a.id);
  return h(
    'div',
    { class: 'akc-nema' },
    // 1 段目：終わった議題と持ち札を横 1 列に（2026-12-11 本人「チャットの欄が下に行っている」→ 上から詰める）
    h('div', { class: 'akc-nema-top' }, closedChips(s), h('div', { class: 'akc-cards' }, [0, 1, 2].map((i) => h('i', { class: i < s.cards ? 'on' : '' }, i < s.cards ? art('card_glow', 'glow') : null, art('card_back'))), h('span', null, `持ち札 ${s.cards}`))),
    s.red
      ? h(
          'div',
          { class: 'akc-red' },
          h('header', null, art('mate_ic', 'akc-head-ic'), face(s.red.mate, 'xs'), h('b', null, '相方通信'), h('small', null, 'あなたと相方だけ'), h('p', null, `「${s.red.line}」`)),
          h('div', { class: 'akc-red-picks' }, s.red.options.map((id) => button(h('span', { class: 'akc-pick' }, face(id, 'xs'), cName(s, id)), () => heroRedPick(s, id), { kind: s.red!.pick === id ? 'primary' : 'secondary', small: true }))),
        )
      : null,
    h(
      'ul',
      { class: 'akc-deals' },
      mine.length
        ? mine.map((d) =>
            h(
              'li',
              { class: d.accepted ? 'ok' : 'ng' },
              face(d.from === 'hero' ? d.to : d.from, 'sm'),
              h('div', null, h('small', null, d.from === 'hero' ? { promise: 'あなたが約束', request: 'あなたがお願い', alliance: 'あなたが同盟を提案' }[d.kind] : `${cName(s, d.from)}からの${d.kind === 'alliance' ? '同盟' : 'お願い'}`), h('p', null, d.from === 'hero' ? `「${d.reply}」` : `「${d.text}」→ ${d.accepted ? '受けた' : '断った'}`), h('em', null, d.accepted ? `${cName(s, d.vote)}に入れる約束` : '成立せず')),
              d.accepted ? art(d.kind === 'alliance' ? 'pin_alliance' : 'pin_promise', 'akc-deal-pin') : null,
            ),
          )
        : h('li', { class: 'akc-hint' }, '右の「根回しする」から、約束・お願い・同盟を持ちかけられます'),
    ),
  );
}
function vote(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement {
  const binds = cHeroBindings(s);
  const f = fxOf(s);
  const pick = (v: CharId | 'skip') => {
    if (s.ballots.hero !== v) {
      f.stampAt = performance.now();
      f.stampOn = v;
      Sound.se('akcBallot');
      // 約束の通りに入れたら、約束の帯に小さなきらめき
      if (binds.some((b) => b.vote === v)) f.keptAt = f.stampAt;
    }
    ui.vote = v;
    heroVote(s, v);
    rerender();
  };
  const cur = s.ballots.hero;
  const fresh = (at?: number) => at !== undefined && performance.now() - at < 700;
  const card = (id: CharId | 'skip', dead = false) => {
    const sel = cur === id;
    return button(
      h('span', { class: 'akc-vote-pick' }, id === 'skip' ? art('abstain_ic', 'akc-abstain') : face(id, ''), h('b', null, id === 'skip' ? '棄権' : cName(s, id)), id !== 'skip' && binds.some((b) => b.vote === id) ? art(binds.find((b) => b.vote === id)!.kind === 'alliance' ? 'pin_alliance' : 'pin_promise', 'akc-vote-pin') : null, sel && f.stampOn === id && fresh(f.stampAt) ? art('vote_stamp', 'akc-stamp') : null),
      () => pick(id),
      { cls: `akc-ballot-card${sel ? ' sel' : ''}${dead ? ' gone' : ''}`, disabled: dead },
    );
  };
  return h(
    'div',
    { class: 'akc-vote' },
    closedChips(s),
    h('div', { class: 'akc-vote-head' }, h('b', null, '投票先を選ぶ'), art('anon_seal', 'akc-seal'), cur ? h('span', { class: 'akc-vote-now' }, cur === 'skip' ? '棄権する' : `${cName(s, cur)}に投票中`) : null, h('small', null, '匿名。票数だけ公開。締め切りまで変えられます')),
    binds.length
      ? h(
          'div',
          { class: 'akc-binds' },
          binds.map((bind) => {
            const who = bind.from === 'hero' ? bind.to : bind.from;
            const broken = !!cur && cur !== bind.vote;
            const kept = !!cur && !broken;
            return h('div', { class: `akc-bind${broken ? ' broken' : kept ? ' kept' : ''}` }, face(who, 'xs'), h('span', null, `${cName(s, who)}と約束：${cName(s, bind.vote)}に入れる`), broken ? h('b', null, '破る') : kept ? h('b', null, '守る') : null, kept && fresh(f.keptAt) ? art('kept_spark', 'akc-spark') : null);
          }),
        )
      : null,
    h('div', { class: 'akc-ballot' }, s.players.filter((x) => x !== 'hero').map((id) => card(id, !s.p[id]?.alive)), card('skip')),
  );
}
function result(s: CouncilState, ui: CouncilUi, rerender: () => void): HTMLElement {
  const counts = Object.entries(s.counts ?? {}).sort((a, b) => b[1]! - a[1]!);
  const max = Math.max(1, ...counts.map((c) => c[1] ?? 0));
  const mine = s.notices.filter((n) => n.to === 'hero');
  const f = fxOf(s);
  // 約束を破られたと気づいた時だけ、約束の札が裂ける3コマと四辺の赤いにじみを1回出す
  const betray = mine.length && !f.betrayShown;
  if (betray) f.betrayShown = true;
  return h(
    'div',
    { class: 'akc-result' },
    h('div', { class: `akc-exile${s.exiled ? '' : ' none'}` }, s.exiled ? face(s.exiled, '') : null, h('b', null, s.exiled ? `${s.exiled === 'hero' ? 'あなた' : cName(s, s.exiled)}が追放された` : '同票または棄権多数。追放なし')),
    h('div', { class: 'akc-bars' }, counts.map(([id, n]) => h('div', { class: `akc-bar${id === s.exiled ? ' out' : ''}` }, id === 'skip' ? art('abstain_ic', 'akc-skip') : face(id, 'xs'), h('span', null, id === 'skip' ? '棄権' : cName(s, id as CharId)), h('i', null, h('b', { style: `width:${((n ?? 0) / max) * 100}%` })), h('em', null, `${n}票`)))),
    mine.length
      ? h(
          'div',
          { class: `akc-notice${betray ? ' play' : ''}` },
          h('span', { class: 'akc-tear' }, art('betray_card_0', 'f0'), art('betray_card_1', 'f1'), art('betray_card_2', 'f2')),
          h('div', null, mine.map((n) => h('p', null, n.kind === 'betrayed' ? `${n.who.map((w) => cName(s, w)).join('・')}は、${cName(s, n.vote)}に入れる約束を守らなかった（票が${n.missing}つ足りない）` : `${cName(s, n.vote)}に入れると約束した ${n.who.map((w) => cName(s, w)).join('・')} のうち、誰かが破った`))),
        )
      : null,
    betray ? art('betray_vignette', 'akc-vignette') : null,
    ui.prod ? (ui.footer ? h('p', { class: 'akc-footer' }, ui.footer) : null) : button(ui.debug ? '裏で起きたことを隠す' : '裏で起きたこと（試作の確認用）', () => ((ui.debug = !ui.debug), rerender()), { small: true, kind: 'ghost' }),
    ui.debug && !ui.prod
      ? h(
          'div',
          { class: 'akc-debug' },
          h('p', null, '役職：' + s.players.map((id) => `${id === 'hero' ? 'あなた' : cName(s, id)}=${ROLE_NAME[s.p[id]!.role]}`).join('　')),
          h('p', null, '約束破り：' + (s.breaks.length ? s.breaks.map((b) => `${b.who === 'hero' ? 'あなた' : cName(s, b.who)}→${b.to === 'hero' ? 'あなた' : cName(s, b.to)}（${cName(s, b.vote)}の約束、${b.voted === 'skip' ? '棄権' : cName(s, b.voted)}に投票${b.noticed ? '・気づかれた' : '・気づかれず'}）`).join('　') : 'なし')),
          h('p', null, '投票：' + Object.entries(s.ballots).map(([a, b]) => `${a === 'hero' ? 'あなた' : cName(s, a as CharId)}→${b === 'skip' ? '棄権' : cName(s, b as CharId)}`).join('　')),
        )
      : null,
  );
}

/** 下から出る札は、出た時だけふわっと出す（描き直しのたびに出直さない） */
const lastSheet = new WeakMap<CouncilState, string>();
function freshSheet(s: CouncilState, ui: CouncilUi, el: HTMLElement | null): HTMLElement | null {
  const key = el ? `${s.prompt?.kind ?? ''}:${s.prompt && 'until' in s.prompt ? s.prompt.until : ''}:${ui.sheet ?? ''}:${ui.nemaKind ?? ''}:${ui.nemaTo ?? ''}` : '';
  if (el && lastSheet.get(s) !== key) el.classList.add('fresh');
  lastSheet.set(s, key);
  return el;
}

const PHASE_NAME = { situation: '状況', agenda: '議題', nemawashi: '根回し', vote: '投票', result: '結果' } as const;

/** 画面全体。rerender は状態が変わった時に呼ぶ（時計だけの更新は updateClock） */
export function renderCouncil(s: CouncilState, ui: CouncilUi, rerender: () => void, extra?: HTMLElement | null): HTMLElement {
  const topic = cTopic(s);
  const canClaim = s.phase === 'agenda' && !!topic && !s.prompt && cHeroClaimOptions(s).length > 0 && (topic.target === 'hero' || !topic.lines.some((l) => l.from === 'hero' && l.kind === 'claim'));
  const canReact = s.phase === 'agenda' && !!topic && topic.lines.some((l) => l.from !== 'hero' && l.dir !== 0 && !s.heroReact[l.id]);
  const canNema = s.phase === 'nemawashi' && s.cards > 0;
  const center = s.phase === 'situation' ? situation(s) : s.phase === 'agenda' ? agenda(s, ui, rerender) : s.phase === 'nemawashi' ? nemawashi(s) : s.phase === 'vote' ? vote(s, ui, rerender) : result(s, ui, rerender);
  const role = s.p.hero!.role;
  return h(
    'div',
    { class: `akc-screen phase-${s.phase}`, 'data-testid': 'ark-council' },
    h(
      'header',
      { class: 'akc-head' },
      h('b', null, 'PANDEMIC ARK　会議'),
      h('span', { class: 'akc-phase' }, (['situation', 'agenda', 'nemawashi', 'vote'] as const).map((p) => h('i', { class: p === s.phase ? 'on' : '' }, PHASE_NAME[p]))),
      h('span', { class: 'akc-clock', 'data-clock': '' }, s.phase === 'result' ? '' : fmt(cPhaseLeft(s))),
      h('span', { class: `akc-role r-${role}` }, `あなた：${ROLE_NAME[role]}`),
      extra ?? null,
    ),
    h('div', { class: 'akc-body' }, people(s), h('main', { class: 'akc-center' }, center), h('nav', { class: 'akc-actions' }, button(h('span', null, h('b', null, '主張する'), h('small', null, '目撃・検査')), () => ((ui.sheet = 'claim'), rerender()), { disabled: !canClaim, cls: 'akc-act' }), button(h('span', null, h('b', null, '反応する'), h('small', null, '同意・疑問')), () => ((ui.sheet = 'react'), (ui.react = undefined), rerender()), { disabled: !canReact, cls: 'akc-act' }), button(h('span', null, h('b', null, '根回しする'), h('small', null, s.phase === 'nemawashi' ? `持ち札 ${s.cards}` : '議題のあと')), () => ((ui.sheet = 'nema'), rerender()), { disabled: !canNema, cls: 'akc-act' }))),
    freshSheet(s, ui, sheet(s, ui, rerender)),
    cVirus(role) && s.phase === 'agenda' && s.p.hero!.mates.length ? h('div', { class: 'akc-mates' }, '相方：', s.p.hero!.mates.map((m) => cName(s, m)).join('・')) : null,
  );
}
/** 時計だけの書き換え（毎秒の全部の描き直しを避ける） */
export function updateCouncilClock(root: HTMLElement, s: CouncilState) {
  const el = root.querySelector<HTMLElement>('[data-clock]');
  if (el) {
    el.textContent = s.phase === 'result' ? '' : fmt(cPhaseLeft(s));
    el.classList.toggle('hurry', (s.phase === 'nemawashi' || s.phase === 'vote') && cPhaseLeft(s) <= 10000);
  }
  const pr = root.querySelector<HTMLElement>('[data-prompt-left]');
  if (pr && s.prompt && s.prompt.kind !== 'deal') pr.textContent = `${fmt(Math.max(0, s.prompt.until - s.t))} で${s.prompt.kind === 'defense' ? '「ごまかす」' : '断ったことになる'}`;
  const tm = root.querySelector<HTMLElement>('.akc-timer');
  if (tm) tm.style.setProperty('--p', String(Math.max(0, Math.min(1, (Number(tm.dataset.until) - s.t) / Number(tm.dataset.total)))));
}
/**
 * 会議の音（2026-12-11 本人の希望）。時計を進めたあと毎回呼ぶ。前の様子と比べて、変わった時だけ鳴らす。
 * - BGM：状況・議題・根回しはいつもの競技の曲 match_main、投票と結果は ark_vote（本番の ARK と同じ割り当て）
 * - 段が変わる・議題が立つ：phase／自分への問いかけ（弁明・庇いの頼み・持ちかけ）：notice
 * - 投票の始まり：「ドーン」と鐘（akcBell）。投票先を選ぶ「トン」（akcBallot）は投票の画面が鳴らす
 * - 残り 10 秒から：根回し・投票の締め切りと、自分への問いかけの締め切りでカウントダウン
 * - 結果：追放（akcExile）／追放なし（akcSpared）、約束を破られたと気づいたら少し遅れて akcBetray
 */
export interface CouncilSoundMemo { phase?: string; topics: number; prompt?: string; line?: number; named?: string[] }
export function councilSounds(s: CouncilState, memo: CouncilSoundMemo): void {
  if (memo.phase !== s.phase) {
    const first = memo.phase === undefined;
    memo.phase = s.phase;
    countdownReset('akc');
    countdownReset('akcAsk');
    // 会議中（状況・議題・根回し）はほかの競技と同じいつもの競技の曲（match_main）、投票と結果は重い曲（2026-12-11 本人。探索の Deep Haze は探索の間だけ）
    Sound.bgm(s.phase === 'vote' || s.phase === 'result' ? 'ark_vote' : 'match_main', 900);
    if (s.phase === 'vote') Sound.se('akcBell');
    else if (s.phase === 'result') {
      Sound.se(s.exiled ? 'akcExile' : 'akcSpared');
      if (s.notices.some((n) => n.to === 'hero')) window.setTimeout(() => Sound.se('akcBetray'), 1300);
    } else if (!first) Sound.se('phase');
  }
  if (s.topics.length !== memo.topics) {
    if (s.topics.length > memo.topics && s.phase === 'agenda') Sound.se('notice', { volume: 0.7 });
    memo.topics = s.topics.length;
  }
  const pk = s.prompt ? `${s.prompt.kind}:${s.prompt.until}` : undefined;
  if (pk !== memo.prompt) {
    if (pk) Sound.se('notice');
    memo.prompt = pk;
    countdownReset('akcAsk');
  }
  // 検査官の名乗り（検査の結果を言う＝検査官だと明かす）と対抗は大事な場面なので、専用の音（2026-12-11 本人）
  const lines = s.topics.flatMap((t) => t.lines);
  const last = lines.at(-1)?.id ?? -1;
  if (memo.line === undefined) memo.line = last;
  else if (last > memo.line) {
    const fresh = lines.filter((l) => l.id > memo.line!);
    memo.line = last;
    if (fresh.some((l) => l.kind === 'counter')) {
      Sound.se('akcCounter');
      (memo.named ??= []).push(...fresh.filter((l) => l.kind === 'counter').map((l) => l.from as string));
    }
    else {
      // 同じ人が2回目の結果を言う時は鳴らさない（名乗った瞬間だけ）
      const named = (memo.named ??= []);
      const by = fresh.filter((l) => l.grounds === 'scan' && l.from !== 'system' && (l.kind === 'claim' || l.kind === 'cover' || l.kind === 'raise') && !named.includes(l.from as string));
      if (by.length) {
        named.push(...by.map((l) => l.from as string));
        Sound.se('akcClaim');
      }
    }
  }
  if (s.phase === 'nemawashi' || s.phase === 'vote') countdownSe('akc', cPhaseLeft(s));
  if (s.prompt && s.prompt.kind !== 'deal') countdownSe('akcAsk', s.prompt.until - s.t);
}
/** 描き直しが要るかどうかの目印 */
export function councilSig(s: CouncilState, ui: CouncilUi): string {
  const t = s.topics.at(-1);
  return [s.phase, s.topics.length, t?.lines.length, t?.step, t?.lines.reduce((n, l) => n + l.agree.length + l.doubt.length, 0), s.prompt?.kind, s.deals.length, s.deals.filter((d) => d.accepted !== null).length, s.cards, s.red?.pick, s.ballots.hero, JSON.stringify(ui), C_RULES.step, fxOf(s).stampAt, fxOf(s).keptAt].join('|');
}

/**
 * 本番の ARK の会議（2026-12-11 本番接続）。会場の時計（ark2Tick）が会議を進め、この画面は描くだけ。
 * 会議の間と、結果の画面の間だけ開く。閉じるのは会場（arkdeductionhall.ts）
 */
export interface CouncilLayer {
  close(): void;
}
export function openCouncilLayer(get: () => CouncilState | undefined, footer: () => string | undefined, openLayer: (el: HTMLElement) => () => void): CouncilLayer {
  const host = h('div', { class: 'overlay solid akc-host', 'data-testid': 'ark-council-layer' });
  const closeIt = openLayer(host);
  let cur: CouncilState | undefined;
  let ui: CouncilUi = { prod: true };
  let memo: CouncilSoundMemo = { topics: 0 };
  let sig = '';
  let root: HTMLElement | null = null;
  const draw = (force = false) => {
    const s = get();
    if (!s) return;
    if (s !== cur) {
      cur = s;
      ui = { prod: true };
      memo = { topics: 0 };
      force = true;
    }
    ui.footer = footer();
    councilSounds(s, memo);
    const now = councilSig(s, ui);
    if (!force && now === sig && root) {
      updateCouncilClock(root, s);
      return;
    }
    sig = now;
    root = renderCouncil(s, ui, () => draw(true));
    host.replaceChildren(root);
  };
  const timer = window.setInterval(() => draw(), 250);
  draw(true);
  return {
    close() {
      clearInterval(timer);
      closeIt();
    },
  };
}
