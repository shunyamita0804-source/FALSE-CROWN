/* 会話と手帳の見本（2026-11-29、見本だけ。ゲーム本体には組み込んでいない）。
   mock.html?s=<画面>&notch=1 で開く。画面の大きさの決め方はゲーム（src/ui/dom.ts の initStage）と同じ。
   人物・数字はすべて見本用の例（DAY3 午前、自分＝天城 湊、同盟＝自分・レオン・クロエ）。 */
const A = '../../../public/assets/';
const FACE = { x: 405, y: 410, size: 470, w: 768, h: 1024 };
const BOX = {
  npc_02_kanzaki: [405, 410], npc_03_kurose: [415, 410], npc_04_mido: [395, 415], npc_05_shiraishi: [410, 430], npc_06_kiryu: [390, 455], npc_07_tachibana: [378, 405],
  npc_08_dojima: [390, 395], npc_09_asahina: [345, 430], npc_10_kujo: [425, 435], npc_11_kisaragi: [400, 420], npc_12_kuze: [370, 420], hero_m: [400, 440],
};
const P = {
  L: { id: 'npc_02_kanzaki', n: 'レオン', age: 28, job: '数学者' }, V: { id: 'npc_03_kurose', n: 'ヴィクトリア', age: 32, job: '弁護士' }, R: { id: 'npc_04_mido', n: 'リチャード', age: 45, job: '経営者' },
  C: { id: 'npc_05_shiraishi', n: 'クロエ', age: 24, job: '心理学研究者' }, M: { id: 'npc_06_kiryu', n: 'マイク', age: 21, job: 'プロゲーマー' }, Y: { id: 'npc_07_tachibana', n: 'ヨウコ', age: 38, job: '医師', out: 2 },
  VR: { id: 'npc_08_dojima', n: 'ヴィクター', age: 52, job: '元刑事' }, E: { id: 'npc_09_asahina', n: 'エミリー', age: 19, job: '大学生' }, F: { id: 'npc_10_kujo', n: 'フェリックス', age: 35, job: 'ギャンブラー' },
  RO: { id: 'npc_11_kisaragi', n: 'ロザリー', age: 29, job: '俳優' }, AL: { id: 'npc_12_kuze', n: 'アルバート', age: 62, job: '元大学教授', out: 1 }, H: { id: 'hero_m', n: '湊', full: '天城 湊' },
};
const NPCS = ['L', 'V', 'R', 'C', 'M', 'Y', 'VR', 'E', 'F', 'RO', 'AL'];
const pic = (k, expr = 'normal') => `${A}characters/${P[k].id}/portrait_${expr}.png`;
const ic = (n, cls = 'ic') => `<img class="${cls}" src="${A}ui/icons/${n}.png">`;
function face(k, size, extra = '') {
  const [x, y] = BOX[P[k].id];
  const pct = (c, full) => ((c - FACE.size / 2) / (full - FACE.size)) * 100;
  return `<span class="face ${P[k].out ? 'out' : ''} ${extra}" style="width:${size}px;height:${size}px;background-image:url('${pic(k)}');background-size:${(FACE.w / FACE.size) * 100}% auto;background-position:${pct(x, FACE.w)}% ${pct(y, FACE.h)}%"></span>`;
}
const piece = (n) => `<span class="row" style="gap:6px">${ic('piece_gold')}<b style="font-size:1.15em">${n}</b></span>`;
const btn = (label, o = {}) => `<div class="btn ${o.cls || ''}" style="${o.style || ''}">${o.icon ? ic(o.icon) : ''}<span class="col" style="align-items:${o.cls?.includes('left') ? 'flex-start' : 'center'};line-height:1.2">${label}${o.sub ? `<span class="sub">${o.sub}</span>` : ''}</span></div>`;
const steps = (n) => `<span class="steps">${[1, 2, 3, 4, 5].map((i) => `<i class="${i <= n ? 'on' : ''}"></i>`).join('')}</span>`;

// ---------------- 会話 ----------------
function talkBase({ bg, who, expr = 'normal', line, where, chips = [], body, compact = false, over = '' }) {
  return `<div class="bg" style="background-image:url('bg_${bg}.jpg')"></div><div class="shade" style="background:rgba(4,5,12,0.25)"></div>
  <img class="portrait" src="${pic(who, expr)}">
  ${compact ? '' : `<div class="hudbox"><span class="tag">${where}</span>${chips.join('')}<span class="dim">所持</span>${piece(7)}</div>`}
  ${body}
  <div class="dlg ${compact ? 'compact' : ''}"><div class="name">${P[who].n}<small>${P[who].age}歳　${P[who].job}</small></div>${line}</div>${over}`;
}

const S = {};

S.talk_normal = () => talkBase({
  bg: 'hall', who: 'R', where: '生活棟：人目あり', line: 'やあ。朝の廊下は静かでいい。何か用かな？',
  body: `<div class="menu" style="grid-template-columns:330px">
    ${btn('話をする', { icon: 'rumor' })}
    ${btn('2人で話す', { icon: 'secret', sub: '自室へ誘う' })}
    ${btn('会話を終える', { icon: 'back', cls: 'ghost' })}</div>`,
});

S.talk_topics = () => talkBase({
  bg: 'hall', who: 'R', expr: 'think', where: '生活棟：人目あり', compact: true, line: '話か。いいとも、少しなら付き合おう。',
  body: `<div class="sheet" style="bottom:166px"><h3>${ic('rumor')}話をする<span class="dim" style="font-size:22px;font-family:var(--sans);white-space:nowrap">場面で入れ替わる</span><span class="grow"></span><span class="qbtn">？</span>${btn('戻る', { icon: 'back', cls: 'ghost small', style: 'width:180px' })}</h3>
    <div class="topic">${ic('rumor')}近況を聞く<span class="why">誰でも知っている話</span></div>
    <div class="topic done">${ic('rumor')}雑談<span class="why">今日はもう話した</span></div>
        <div class="topic">${ic('help')}テストの話<span class="why">DAY1 のテストの成績</span></div>
    <div class="topic">${ic('alliance')}「次は協力しよう」<span class="why">緩い約束</span></div>
    </div>`,
});

S.talk_ally_prison = () => talkBase({
  bg: 'prison', who: 'C', where: '監獄棟：人目あり', chips: [`<span class="tag ally">${ic('alliance')}同盟</span>`, `<span class="tag">${ic('contract')}約束 1</span>`],
  line: 'ここは格子越しに全部見えるわ。込み入った話なら、奥の洗い場のほうへ行きましょう。',
  body: `<div class="menu" style="grid-template-columns:330px 330px">
    ${btn('話をする', { icon: 'rumor' })}${btn('2人で話す', { icon: 'secret', sub: '共用部の端で立ち話' })}
    <div class="mlabel" style="grid-column:1/-1">同盟の仲間だけ</div>
    ${btn('ピースを渡す', { icon: 'piece_gold' })}${btn('ピースを借りる', { icon: 'piece_silver' })}
    ${btn('約束を確認する', { icon: 'contract' })}${btn('会話を終える', { icon: 'back', cls: 'ghost' })}</div>`,
});

S.private_plain = () => talkBase({
  bg: 'room', who: 'M', where: '自室：2人きり', line: 'で、わざわざ部屋まで呼んだ理由は？',
  body: `<div class="menu" style="grid-template-columns:330px 330px">
    ${btn('話をする', { icon: 'rumor' })}${btn('同盟を提案する', { icon: 'alliance' })}
    ${btn('ピースを渡す', { icon: 'piece_gold' })}${btn('ピースを借りる', { icon: 'piece_silver' })}
    ${btn('密談を終える', { icon: 'back', cls: 'ghost wide' })}</div>`,
});

S.private_ally = () => talkBase({
  bg: 'room', who: 'L', where: '自室：2人きり', chips: [`<span class="tag ally">${ic('alliance')}同盟 3人</span>`, `<span class="tag">${ic('contract')}約束 2</span>`],
  line: 'ここなら聞かれない。何から話す？',
  body: `<div class="menu" style="grid-template-columns:330px 330px">
    ${btn('話をする', { icon: 'rumor' })}${btn('情報を聞く', { icon: 'evidence' })}
    ${btn('計略を相談する', { icon: 'secret' })}${btn('同盟について話す', { icon: 'alliance' })}
    ${btn('ピースを渡す', { icon: 'piece_gold' })}${btn('ピースを借りる', { icon: 'piece_silver' })}
    ${btn('約束を確認する', { icon: 'contract' })}${btn('密談を終える', { icon: 'back', cls: 'ghost' })}</div>`,
});

const sidePanel = (title, inner, o = {}) => `<div class="panel" style="left:${o.left ?? 380}px;right:30px;top:16px;bottom:${o.bottom ?? 166}px;display:flex;flex-direction:column">
  <div class="ptitle">${title}<span class="grow"></span>${o.q === false ? '' : '<span class="qbtn">？</span>'}${btn('戻る', { icon: 'back', cls: 'ghost small', style: 'width:180px' })}</div>
  <div style="flex:1;padding:16px 22px;position:relative;min-height:0">${inner}</div></div>`;

const srcRow = (tag, cls, text, meta) => `<div class="card row" style="gap:16px;padding:12px 18px;margin-bottom:10px"><span class="tag ${cls}" style="min-width:110px;justify-content:center">${tag}</span><span class="grow" style="font-size:27px">${text}</span><span class="dim" style="font-size:22px">${meta}</span></div>`;

S.private_info = () => talkBase({
  bg: 'room', who: 'L', expr: 'think', where: '自室：2人きり', chips: [`<span class="tag ally">${ic('alliance')}同盟 3人</span>`],
  compact: true, line: 'マイクのことなら、見たことと聞いた話がある。混ぜないで聞いてくれ。他人の秘密までは話せないが。',
  body: sidePanel(`${ic('evidence')}情報を聞く`, `
    <div class="row" style="gap:14px;margin-bottom:14px"><span class="dim" style="font-size:24px">誰について</span>
      ${['M', 'F', 'E', 'RO', 'R'].map((k) => `<span class="col" style="align-items:center;gap:2px">${face(k, 64, k === 'M' ? 'sel' : '')}<span style="font-size:22px;${k === 'M' ? 'color:var(--gold2)' : ''}">${P[k].n}</span></span>`).join('')}
      <span class="dim" style="font-size:22px">… 他 3人</span></div>
    ${srcRow('目撃', 'sight', 'DAY2 の夜、マイクがフェリックスの個室に入るのを見た。', 'レオン本人')}
    ${srcRow('伝聞', 'heard', 'マイクはピースを貯めているらしい。', 'エミリーから')}
    ${srcRow('推測', 'guess', 'マイクとフェリックスは組んでいるのかもしれない。', '未確認')}
    <div class="dim" style="font-size:22px;margin-top:4px">手帳には「レオンから聞いた話」として残ります。</div>`),
});

S.scheme_target = () => talkBase({
  bg: 'room', who: 'L', where: '自室：2人きり', chips: [`<span class="tag ally">${ic('alliance')}同盟 3人</span>`],
  compact: true, line: '誰を誘う？ 俺が話しやすい相手なら引き受ける。ただし、うまくいく保証はない。',
  body: sidePanel(`${ic('secret')}計略を相談する`, `
    <div class="row" style="gap:16px;height:100%;align-items:stretch">
      <div class="col" style="gap:12px;width:360px">
        <div class="dim" style="font-size:22px">① 頼むこと</div>
        ${btn('口添え・紹介', { cls: 'left', sub: '第三者に話をつないでもらう', style: 'height:100px' })}
        ${btn('同盟へ勧誘', { cls: 'left on', sub: '第三者を同盟に誘ってもらう', style: 'height:100px' })}
      </div>
      <div class="col grow" style="gap:10px">
        <div class="dim" style="font-size:22px">② 誰を（同盟の仲間・脱落者・レオン本人は出ません）</div>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px">
          ${['M', 'E', 'RO', 'F', 'VR', 'R', 'V'].map((k) => `<div class="card col" style="align-items:center;padding:8px 4px;gap:2px;${k === 'M' ? 'border-color:var(--gold2);background:rgba(216,178,90,0.18)' : ''}">${face(k, 72)}<span style="font-size:24px">${P[k].n}</span>${k === 'R' || k === 'V' ? '<span class="tag fact">別の同盟</span>' : ''}</div>`).join('')}
        </div>
        <div class="row" style="gap:12px;margin-top:auto"><span class="dim grow" style="font-size:22px">③ 実行は今日の夜まで。結果は「約束を確認する」で見られます。</span>${btn('マイクの勧誘を頼む', { cls: 'primary small' })}</div>
      </div></div>`),
});

const pipe = (labels, state) => `<div class="pipe">${labels.map((l, i) => `${i ? '<b></b>' : ''}<span class="${state[i] || ''}">${l}</span>`).join('')}</div>`;

S.promises = () => talkBase({
  bg: 'room', who: 'L', expr: 'wary', where: '自室：2人きり', chips: [`<span class="tag ally">${ic('alliance')}同盟 3人</span>`],
  compact: true, line: '期限は過ぎている。取り立てはしないが、次に貸すかは考えさせてもらう。',
  body: sidePanel(`${ic('contract')}約束を確認する（レオン）`, `
    <div class="card row" style="gap:14px;padding:12px 18px;margin-bottom:12px;border-color:var(--crimson2)">${ic('piece_silver', 'ic')}<span class="col grow"><span class="row" style="gap:10px;white-space:nowrap"><b>3 ピース借りている</b><span class="tag warn">延滞</span></span><span style="font-size:22px;white-space:nowrap">期限：DAY3 の夕食後まで（過ぎた）</span></span>${btn('期限の延長を頼む', { cls: 'small', style: 'width:250px' })}${btn('返す', { cls: 'primary small', style: 'width:130px' })}</div>
    <div class="card col" style="gap:8px;padding:12px 18px;margin-bottom:12px"><div class="row" style="gap:14px">${ic('secret')}<b class="grow">マイクを同盟へ勧誘してもらう</b>${btn('取り消す', { cls: 'small danger', style: 'width:170px' })}</div>
      <div class="row" style="gap:16px">${pipe(['頼んだ', '引き受けた', '実行待ち', '結果'], ['done', 'done', 'now', ''])}<span class="dim" style="font-size:22px">今日の夜までに話す</span></div></div>
    <div class="card row" style="gap:14px;padding:10px 18px;opacity:0.85">${ic('rumor')}<b style="white-space:nowrap">ヨウコへの口添え</b><span class="tag bad warn">取りやめ</span><span class="dim" style="font-size:22px">ヨウコが DAY2 に脱落したため</span></div>`),
});

S.alliance_leave = () => talkBase({
  bg: 'room', who: 'L', expr: 'wary', where: '自室：2人きり', chips: [`<span class="tag ally">${ic('alliance')}同盟 3人</span>`],
  compact: true, line: '……抜けるのか。理由は聞かないでおく。',
  body: sidePanel(`${ic('alliance')}同盟について話す`, `
    <div class="row" style="gap:28px;margin-bottom:16px">${['H', 'L', 'C'].map((k) => `<span class="col" style="align-items:center;gap:4px">${face(k, 104)}<span>${P[k].n}</span></span>`).join('')}<span class="col dim" style="font-size:22px">DAY2 から<br>加入は本人の承諾が必要<br>競技中の行動は強制できない</span></div>
    <div class="row" style="gap:14px">${btn('仲間を誘う相談', { icon: 'invitation', style: 'width:330px' })}${btn('同盟を抜ける', { cls: 'danger', style: 'width:300px' })}</div>`),
  over: `<div class="shade" style="background:rgba(4,5,12,0.6)"></div>
    <div class="panel" style="left:50%;top:50%;width:780px;transform:translate(-50%,-50%);padding:0 0 22px">
      <div class="ptitle">${ic('warning')}同盟を抜けますか？</div>
      <div style="padding:20px 28px;font-size:27px">レオン・クロエとの同盟から抜けます。<br><span class="dim" style="font-size:24px">・頼んでいる計略 1 件は終了します<br>・借りている 3 ピースの期限（DAY5）は変わりません<br>・2 人には抜けたことが伝わります</span></div>
      <div class="row" style="gap:16px;justify-content:flex-end;padding:0 28px">${btn('やめておく', { cls: 'primary', style: 'width:260px' })}${btn('抜ける', { cls: 'danger', style: 'width:220px' })}</div></div>`,
});

const infoTrade = (over) => talkBase({
  bg: 'room', who: 'M', expr: 'smirk', where: '自室：2人きり', compact: true,
  line: 'タダで話せるのは世間話まで。ここから先は商売だ。',
  body: sidePanel(`${ic('rumor')}話をする`, `
    <div class="row" style="gap:16px;height:100%;align-items:stretch">
      <div class="col" style="gap:10px;width:330px"><div class="dim" style="font-size:22px">無料の会話</div>
        <div class="topic" style="margin:0">${ic('rumor')}近況を聞く</div><div class="topic" style="margin:0">${ic('rumor')}雑談</div><div class="topic" style="margin:0">${ic('trust')}個人的な話</div></div>
      <div class="col grow" style="gap:10px"><div class="row" style="gap:10px"><span style="font-size:22px;color:var(--gold2)">有料の取引</span>${ic('piece_gold')}<span class="dim" style="font-size:22px">買う前に確認があります</span></div>
        <div class="card row" style="gap:14px;padding:10px 16px;border-color:var(--gold2);background:rgba(216,178,90,0.16)"><span class="col grow"><b>誰かの裏切りについての話</b><span class="dim" style="font-size:22px">マイクが自分で見た・DAY2</span></span><span class="row" style="gap:6px">${ic('piece_gold')}<b>2</b></span></div>
        <div class="card row" style="gap:14px;padding:10px 16px"><span class="col grow"><b>参加者についての噂</b><span class="dim" style="font-size:22px">人から聞いた話・確かではない</span></span><span class="row" style="gap:6px">${ic('piece_gold')}<b>1</b></span></div>
        <div class="card row" style="gap:14px;padding:10px 16px"><span class="col grow"><b>自分の情報を売る</b><span class="dim" style="font-size:22px">売る話と値段を選ぶ</span></span></div>
      </div></div>`, { q: false }),
  over: over ? `<div class="shade" style="background:rgba(4,5,12,0.6)"></div>
    <div class="panel" style="left:50%;top:46%;width:820px;transform:translate(-50%,-50%);padding:0 0 22px">
      <div class="ptitle">${ic('piece_gold')}この情報を買いますか？</div>
      <div style="padding:18px 28px;font-size:27px">誰かの裏切りについての話<br><span class="dim" style="font-size:24px">・マイクが自分で見たこと（DAY2）<br>・中身は買った後に聞けます。払ったピースは戻りません</span>
        <div class="row" style="gap:12px;margin-top:10px">値段 ${piece(2)}<span class="dim" style="font-size:24px">所持 7 → 5</span></div></div>
      <div class="row" style="gap:16px;justify-content:flex-end;padding:0 28px">${btn('やめておく', { cls: 'ghost', style: 'width:240px' })}${btn('2 ピースで買う', { cls: 'primary', style: 'width:280px' })}</div></div>` : '',
});
S.info_trade = () => infoTrade(false);
S.info_trade_confirm = () => infoTrade(true);

// ---------------- 手帳 ----------------
// 上の段：大きなタブ 4 つ＋「？」（いま開いている画面の説明）＋歯車（設定・セーブ・タイトルへ）＋閉じる。左の列：タブの中の画面
const TABS = [['tour', '大会', 'rank'], ['people', '人物・関係', 'alliance'], ['items', '持ち物・約束', 'contract'], ['map', '館内図', 'map']];
const RAILS = {
  tour: [['状況', 'rank'], ['予定・ルール', 'help'], ['記録', 'document'], ['自分の成績', 'trophy']],
  people: [['関係図', 'alliance'], ['人物', 'participant_list'], ['知っていること', 'evidence']],
  items: [['持ち物', 'inventory'], ['約束・依頼', 'contract'], ['気になること', 'search'], ['資料', 'letter']],
};
function notebook(tab, railOn, content, o = {}) {
  const bg = `<div class="bg" style="background-image:url('bg_hall.jpg')"></div><div class="shade"></div>`;
  const head = `<div class="nbhead"><span class="ttl" title="手帳">${ic('notebook', 'ic" style="width:56px;height:56px')}</span>
    ${TABS.map(([k, l, i]) => `<div class="tab ${k === tab ? 'on' : ''}">${ic(i)}${l}</div>`).join('')}
    <span class="grow"></span><span class="qbtn" style="width:84px;height:84px;border-radius:12px">？</span><div class="iconbtn">${ic('settings', 'ic" style="width:48px;height:48px')}</div>${btn('閉じる', { icon: 'close', cls: 'ghost small', style: 'min-height:84px;padding:0 14px' })}</div>`;
  const rail = RAILS[tab] ? `<div class="rail">${RAILS[tab].map(([l, i], n) => `<div class="it ${n === railOn ? 'on' : ''}">${ic(i)}${l}</div>`).join('')}</div>` : '';
  return `${bg}<div class="panel nb">${head}<div class="nbbody">${rail}<div class="content">${content}</div></div></div>${o.over ?? ''}`;
}

S.nb_status = () => {
  const X = (h) => 40 + (880 * (h - 7)) / 15;
  const now = 10 + 40 / 60;
  const marks = [[7, '起床'], [12, 'メイン'], [14.5, '棟分け'], [18, '監獄'], [20, '夕食'], [22, '消灯']];
  const box = (big, small, cls = '') => `<span class="col" style="align-items:center;white-space:nowrap">${cls ? `<span class="tag ${cls}" style="font-size:24px">${big}</span>` : `<b style="font-size:26px">${big}</b>`}<span class="dim" style="font-size:22px">${small}</span></span>`;
  return notebook('tour', 0, `
  <div class="row" style="gap:16px;height:100%;align-items:stretch">
    <div class="card col" style="width:300px;align-items:center;justify-content:center;gap:10px;padding:14px">
      ${face('H', 136)}<b class="gold" style="font-size:32px;font-family:var(--serif)">天城 湊</b>
      <div class="row" style="gap:10px;font-size:26px">${ic('piece_gold', 'ic" style="width:52px;height:52px')}<b style="font-size:56px;color:var(--gold2);line-height:1">7</b><span class="dim">ピース</span></div>
      <span class="tag" style="font-size:24px">生活棟</span>
      <div class="col" style="align-items:center;gap:4px"><span style="font-size:24px">生存 <b style="font-size:34px">10</b> / 12 人</span>
        <span class="row" style="gap:5px">${Array.from({ length: 12 }, (_, i) => `<i style="width:16px;height:16px;border-radius:50%;background:${i < 10 ? 'var(--gold)' : '#3a3f55'}"></i>`).join('')}</span></div>
    </div>
    <div class="col grow" style="gap:14px;min-width:0">
      <div class="card" style="padding:12px 20px 6px">
        <div class="row" style="gap:14px;white-space:nowrap"><b class="gold" style="font-size:30px">DAY 3</b><span class="dim" style="font-size:24px">10:40</span><span class="grow"></span><span style="font-size:26px">次は <b class="gold">12:00 メインマッチ</b>（あと 1 時間 20 分）</span></div>
        <svg viewBox="0 0 960 120" style="width:100%;height:116px">
          <line x1="40" y1="56" x2="920" y2="56" stroke="#556" stroke-width="6" stroke-linecap="round"/>
          <line x1="40" y1="56" x2="${X(now)}" y2="56" stroke="#d8b25a" stroke-width="6" stroke-linecap="round"/>
          ${marks.map(([h, l]) => { const x = X(h); const big = h === 12 || h === 18; return `<circle cx="${x}" cy="56" r="${big ? 13 : 9}" fill="${h <= now ? '#d8b25a' : big ? '#b8293d' : '#8a8fa8'}" stroke="#0e1428" stroke-width="3"/><text x="${x}" y="104" text-anchor="middle" font-size="26" fill="${big ? '#f0d890' : '#d0cabc'}">${l}</text><text x="${x}" y="26" text-anchor="middle" font-size="22" fill="#a8a8b8">${Math.floor(h)}:${h % 1 ? '30' : '00'}</text>`; }).join('')}
          <g transform="translate(${X(now)},56)"><polygon points="-14,-30 14,-30 0,-14" fill="#f0d890"/></g>
        </svg></div>
      <div class="row" style="gap:14px;flex:1;align-items:stretch;min-height:0">
        <div class="card col" style="flex:1;padding:12px 18px;gap:8px;min-width:0"><span class="dim" style="font-size:22px">今日の競技</span>
          <div class="row" style="gap:14px"><img src="${A}ui/games/m03/asset_01.png" style="width:92px;height:92px;object-fit:contain;border-radius:10px;background:#11162c"><div class="col"><b style="font-size:30px;white-space:nowrap">ツイン・リンク</b><span class="dim" style="font-size:22px">メイン　10 人　12:00</span></div></div>
          ${btn('ルールを見る', { icon: 'help', cls: 'small', style: 'margin-top:auto' })}</div>
        <div class="card col" style="flex:1.15;padding:12px 18px;gap:10px;min-width:0"><span class="dim" style="font-size:22px">監獄行きと脱落</span>
          <div class="row" style="gap:14px;justify-content:center">${box('メイン 10 人', '12:00')}<span class="gold" style="font-size:30px">→</span>${box('下位 4 人', '監獄棟へ', 'warn')}</div>
          <div class="row" style="gap:14px;justify-content:center">${box('監獄 4 人', '18:00')}<span class="gold" style="font-size:30px">→</span>${box('最下位 1 人', '脱落', 'warn')}</div>
          <span class="dim" style="font-size:22px;text-align:center;margin-top:auto">ピースが 0 でも脱落しません</span></div>
      </div>
    </div></div>`);
};

// 関係図：自分の同盟は左の枠、ほかの人は右に並べる（座標は iPhone 横でノッチがある時の幅に合わせる）
const POS = { R: [410, 70], V: [680, 70], RO: [380, 245], VR: [550, 245], M: [720, 245], E: [470, 430], F: [660, 430] };
S.nb_relations = () => {
  const W = 800, Hh = 500;
  const fc = (k, x, y, sel, dim) => `<div style="position:absolute;left:${x - 70}px;top:${y - 46}px;width:140px;text-align:center;opacity:${dim ? 0.45 : 1}">${face(k, 84, '')}<div style="font-size:23px;margin-top:-2px;white-space:nowrap;${sel ? 'color:var(--gold2);font-weight:bold' : ''}">${P[k].n}</div>${sel ? `<div style="position:absolute;left:23px;top:-5px;width:94px;height:94px;border-radius:50%;box-shadow:0 0 0 5px #f0d890,0 0 24px #f0d890"></div>` : ''}</div>`;
  const line = (a, b, kind, hi) => { const [x1, y1] = POS[a], [x2, y2] = POS[b]; const col = kind === 'fact' ? '#5ac08a' : kind === 'heard' ? '#d8b25a' : '#a68be0'; const mx = x1 + (x2 - x1) * 0.62, my = y1 + (y2 - y1) * 0.62;
    return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="${hi ? 7 : 4}" ${kind === 'fact' ? '' : 'stroke-dasharray="14 10"'} opacity="${hi ? 1 : 0.4}"/>${kind === 'fact' ? '' : `<g transform="translate(${mx},${my})"><rect x="-46" y="-18" width="92" height="36" rx="18" fill="#0e1428" stroke="${col}" stroke-width="2" opacity="${hi ? 1 : 0.6}"/><text y="8" text-anchor="middle" font-size="22" fill="${col}" opacity="${hi ? 1 : 0.7}">未確認</text></g>`}`; };
  const graph = `<div style="position:absolute;left:0;top:0;width:${W}px;height:${Hh}px">
    <div style="position:absolute;left:10px;top:22px;width:320px;height:380px;border:3px solid var(--gold);border-radius:24px;background:rgba(216,178,90,0.08)"><div class="tag ally" style="position:absolute;left:18px;top:-20px">${ic('alliance')}自分の同盟</div></div>
    <svg style="position:absolute;left:0;top:0" width="${W}" height="${Hh}">${line('R', 'V', 'fact', false)}${line('M', 'F', 'heard', true)}${line('E', 'RO', 'guess', false)}</svg>
    ${fc('H', 170, 110)}${fc('L', 95, 300)}${fc('C', 245, 300)}
    ${Object.keys(POS).map((k) => fc(k, POS[k][0], POS[k][1], k === 'M', !['M', 'F'].includes(k))).join('')}
    <div style="position:absolute;left:20px;top:420px;display:flex;gap:12px;align-items:center"><span class="dim" style="font-size:22px">脱落</span>${face('AL', 52)}${face('Y', 52)}</div>
  </div>`;
  const side = `<div class="card col" style="position:absolute;right:0;top:0;bottom:60px;width:290px;padding:14px 16px;gap:8px">
    <div class="row" style="gap:12px">${face('M', 76)}<div class="col" style="gap:4px"><b class="gold" style="font-size:30px">マイク</b><span class="tag" style="align-self:flex-start">生活棟</span></div></div>
    <div style="font-size:22px" class="dim">同盟</div>
    <div class="card" style="padding:8px 10px;border-style:dashed;border-color:var(--gold)"><div class="row" style="gap:8px">${face('F', 44)}<b style="font-size:24px">フェリックス</b></div><div class="row" style="gap:6px;margin-top:6px;flex-wrap:wrap"><span class="tag heard">伝聞・未確認</span><span class="dim" style="font-size:22px">クロエから DAY3</span></div></div>
    <div style="font-size:22px" class="dim">親密度〈推定〉・同盟とは別</div><div class="row" style="gap:10px">${steps(2)}</div><span style="font-size:22px">やや冷たい</span>
    ${btn('人物を見る', { icon: 'participant_list', cls: 'small', style: 'margin-top:auto' })}</div>`;
  const legend = `<div class="legend" style="position:absolute;left:0;bottom:0;right:300px;height:52px">
    <span style="white-space:nowrap"><span style="height:22px;border:3px solid var(--gold);border-radius:8px;width:34px;display:inline-block;vertical-align:middle;margin-right:6px"></span>自分の同盟</span>
    <span style="white-space:nowrap"><span class="sw" style="border-top:5px solid #5ac08a"></span>確認済み</span>
    <span style="white-space:nowrap"><span class="sw" style="border-top:5px dashed #d8b25a"></span>伝聞</span>
    <span style="white-space:nowrap"><span class="sw" style="border-top:5px dashed #a68be0"></span>推測</span></div>`;
  return notebook('people', 0, graph + side + legend);
};

S.nb_people = () => notebook('people', 1, `
  <div style="display:grid;grid-template-columns:repeat(6,1fr);grid-template-rows:repeat(2,1fr);gap:14px;height:calc(100% - 4px)">
    ${NPCS.map((k) => `<div class="card col" style="align-items:center;justify-content:center;gap:4px;${k === 'L' ? 'border-color:var(--gold2);background:rgba(216,178,90,0.16)' : ''}${P[k].out ? 'opacity:0.8' : ''}">${face(k, 112)}<b style="font-size:26px;white-space:nowrap">${P[k].n}</b>${P[k].out ? `<span class="tag grey">脱落 DAY${P[k].out}</span>` : ['R', 'V', 'M', 'F'].includes(k) ? '<span class="tag">監獄棟</span>' : '<span class="tag">生活棟</span>'}</div>`).join('')}
    <div class="card col" style="align-items:center;justify-content:center;gap:6px;border-style:dashed"><span class="dim" style="font-size:22px;text-align:center">顔を押すと<br>詳しく見る</span></div>
  </div>`);

function radar(vals) {
  const L = ['論理力', '記憶力', '観察力', '戦略力', '交渉力', '運'];
  const cx = 200, cy = 175, R = 120;
  const pt = (r, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 3; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; };
  const poly = (f) => L.map((_, i) => pt(f(i), i).join(',')).join(' ');
  return `<svg viewBox="0 0 400 350" style="width:400px;height:350px">${[1, 2, 3, 4, 5].map((k) => `<polygon points="${poly(() => (R * k) / 5)}" fill="none" stroke="#445" stroke-width="2"/>`).join('')}
    <polygon points="${poly((i) => (R * vals[i]) / 5)}" fill="rgba(216,178,90,0.35)" stroke="#f0d890" stroke-width="3"/>
    ${L.map((l, i) => { const [x, y] = pt(R + 36, i); return `<text x="${x}" y="${y + 8}" text-anchor="middle" font-size="25" fill="#f2ecdc">${l}</text>`; }).join('')}</svg>`;
}
S.nb_people_detail = () => notebook('people', 1, '', { over: `<div class="shade" style="background:rgba(4,5,12,0.6)"></div>
  <div class="panel" style="left:40px;right:40px;top:20px;bottom:20px;overflow:hidden">
    <img src="${pic('L')}" style="position:absolute;left:0;bottom:0;height:620px">
    <div style="position:absolute;left:450px;top:30px;width:520px" class="col">
      <b class="gold" style="font-size:44px;font-family:var(--serif)">レオン</b><span style="font-size:28px">28 歳　数学者</span>
      <span class="tag" style="align-self:flex-start;margin-top:8px">生活棟</span>
      <div style="font-size:27px;margin-top:16px">合理性を何より重んじる若き数学者。買収や情に訴える話には乗らない。</div>
      <div class="row" style="gap:12px;margin-top:22px">${btn('自己紹介を聞く', { icon: 'sound', style: 'width:320px' })}</div>
      <div class="row" style="gap:12px;margin-top:14px">${btn('関係図で見る', { icon: 'alliance', cls: 'small', style: 'width:320px' })}</div>
    </div>
    <div style="position:absolute;right:30px;top:110px;width:400px" class="col"><span class="dim" style="font-size:22px;text-align:center">能力の目安（大会資料）</span>${radar([5, 4, 3, 4, 2, 3])}<span class="dim" style="font-size:22px;text-align:center">得意：論理力　苦手：交渉力</span></div>
    <div style="position:absolute;right:20px;top:16px" class="row">${btn('閉じる', { icon: 'close', cls: 'ghost small', style: 'width:180px' })}</div>
  </div>` });

// 館内図：部屋どうしのつながりの図。部屋の一覧と扉は部屋データ（src/world/maps.ts の doors）から作る想定で、ここは今の main の接続を写したもの
S.nb_map = () => {
  const N = {
    room: [110, 110, '自室'], hall: [110, 275, '生活棟 廊下'], lib: [110, 430, '図書室'], living: [350, 275, 'リビング'], game: [350, 110, '遊戯室'], bath: [350, 430, 'シャワー・トイレ'],
    chall: [600, 275, '中央ホール'], arena: [600, 110, '大会競技場'], cells: [845, 275, '共同牢'], parena: [845, 110, '監獄マッチ会場'],
  };
  const E = [['room', 'hall', 'door'], ['hall', 'lib', 'open'], ['hall', 'living', 'open'], ['living', 'game', 'door'], ['living', 'bath', 'door'], ['living', 'chall', 'stairs'], ['chall', 'arena', 'door'], ['chall', 'cells', 'iron'], ['cells', 'parena', 'open']];
  const KIND = { door: ['扉', '#d8b25a'], open: ['通路', '#8a8fa8'], stairs: ['階段', '#5aa0e0'], iron: ['鉄扉', '#e0485c'] };
  const svg = `<svg width="960" height="520" style="position:absolute;left:0;top:0">
    ${E.map(([a, b, k]) => { const [x1, y1] = N[a], [x2, y2] = N[b]; const [lab, col] = KIND[k]; const mx = (x1 + x2) / 2, my = (y1 + y2) / 2; return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${col}" stroke-width="6" ${k === 'stairs' ? 'stroke-dasharray="8 8"' : ''}/>${k === 'open' ? '' : `<g transform="translate(${mx},${my})"><rect x="-36" y="-19" width="72" height="38" rx="8" fill="#0e1428" stroke="${col}" stroke-width="2"/><text y="9" text-anchor="middle" font-size="23" fill="${col}">${lab}</text></g>`}`; }).join('')}</svg>`;
  const areas = `<div style="position:absolute;left:0;top:22px;width:460px;height:470px;border:2px dashed rgba(216,178,90,0.4);border-radius:18px"><span class="tag" style="position:absolute;left:14px;top:-18px">生活棟</span></div>
    <div style="position:absolute;left:490px;top:22px;width:220px;height:470px;border:2px dashed rgba(138,143,168,0.5);border-radius:18px"><span class="tag" style="position:absolute;left:14px;top:-18px;border-color:#8a8fa8;color:#ccd">共用</span></div>
    <div style="position:absolute;left:735px;top:22px;width:220px;height:470px;border:2px dashed rgba(224,72,92,0.5);border-radius:18px;background:rgba(40,10,16,0.35)"><span class="tag warn" style="position:absolute;left:14px;top:-18px">${ic('lock')}監獄棟</span></div>`;
  const node = (k) => { const [x, y, l] = N[k]; const here = k === 'hall'; const locked = k === 'cells' || k === 'parena'; const sel = k === 'living';
    return `<div style="position:absolute;left:${x - 100}px;top:${y - 40}px;width:200px;height:80px;border-radius:14px;display:flex;align-items:center;justify-content:center;gap:6px;font-size:${l.length > 6 ? 22 : 25}px;white-space:nowrap;box-sizing:border-box;
      background:${here ? 'linear-gradient(180deg,#4a3f22,#261f10)' : locked ? 'rgba(30,24,34,0.95)' : 'rgba(30,40,74,0.95)'};border:${here ? '4px solid #f0d890' : sel ? '4px solid #5aa0e0' : '2px solid rgba(216,178,90,0.45)'};color:${locked ? '#a99' : here ? '#f0d890' : '#f2ecdc'};${here ? 'box-shadow:0 0 22px rgba(240,216,144,0.6)' : ''}">${locked ? ic('lock') : ''}${l}</div>${here ? `<div class="tag ally" style="position:absolute;left:${x - 52}px;top:${y + 46}px;z-index:2">${ic('alive')}現在地</div>` : ''}`; };
  const side = `<div class="card col" style="position:absolute;right:0;top:0;width:300px;bottom:60px;padding:14px 16px;gap:10px">
    <b class="gold" style="font-size:30px">リビング</b><span class="dim" style="font-size:22px">生活棟　食事・団らん</span>
    <span style="font-size:24px">行き方：廊下 → リビング</span>
    <span class="dim" style="font-size:22px">10:20 ごろ見た人</span><div class="row" style="gap:8px">${face('E', 52)}${face('RO', 52)}</div>
    <span class="dim" style="font-size:22px;margin-top:auto">いま誰がいるかは、行くまで分かりません</span></div>`;
  const legend = `<div class="legend" style="position:absolute;left:0;bottom:0;right:310px;height:52px"><span style="white-space:nowrap">${ic('lock')}入れない</span><span style="white-space:nowrap"><span class="sw" style="border-top:5px solid #d8b25a"></span>扉</span><span style="white-space:nowrap"><span class="sw" style="border-top:5px solid #8a8fa8"></span>通路</span><span style="white-space:nowrap"><span class="sw" style="border-top:5px dashed #5aa0e0"></span>階段</span><span style="white-space:nowrap"><span class="sw" style="border-top:5px solid #e0485c"></span>鉄扉</span><span class="dim" style="white-space:nowrap">個室は廊下に並ぶ</span></div>`;
  return notebook('map', -1, `<div style="position:absolute;left:20px;top:16px;right:20px;bottom:16px">${areas}${svg}${Object.keys(N).map(node).join('')}${side}${legend}</div>`);
};

// ---------------- 起動 ----------------
const q = new URLSearchParams(location.search);
const name = q.get('s') || 'talk_normal';
const notch = q.get('notch') === '1';
const stage = document.getElementById('stage');
const vw = innerWidth, vh = innerHeight;
const scale = Math.min(vh / 720, vw / 960);
const W = vw / scale, H = vh / scale;
stage.style.width = `${W}px`;
stage.style.height = `${H}px`;
stage.style.transform = `scale(${scale})`;
const safe = notch ? { l: 59 / scale, r: 59 / scale, b: 21 / scale } : { l: 0, r: 0, b: 0 };
// 背景はセーフエリアの外まで、操作と文字はセーフエリアの内側
stage.innerHTML = `<div class="safe" style="left:${safe.l}px;right:${safe.r}px;top:0;bottom:${safe.b}px">${S[name]()}</div>`;
if (notch) { const bg = stage.querySelector('.bg'); if (bg) { bg.style.left = `${-safe.l}px`; bg.style.right = `${-safe.r}px`; bg.style.bottom = `${-safe.b}px`; } }
window.__mock = { scale, screens: Object.keys(S) };
