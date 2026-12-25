import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { getLang, t } from '../../i18n/i18n';
import { TB, TB_CONF, type TbKind, type TbLine, type TbMove, type TbState, type TbView } from '../../matches/tb';
import { tn, YOU } from '../../npc/speech';
import { button, closeX, h, talkCmdRow, type Child } from '../dom';
import { face } from '../art';
import { assetUrl } from '../../assets/registry';
import type { MatchUi } from '../matchui';
import { tbReactLine } from '../../matches/tb_key';
import { tbLayout } from './tb_layout';
import { tbHoldClock, tbPassBeat, tbRevealBeats, tbSceneOn, tbSceneText, tbSceneView, tbStartScene } from './tb_pass';
import './tb.css';

type Local={ selected?:{to:CharId;index:number}; chat?:boolean; private?:boolean; modalClosed?:boolean; order?:string[]; pick?:string; claimGems?:number; claimBomb?:boolean; scheduled?:string; answerMenu?:boolean; historyScroll?:number; claimsSeen?:boolean; claimsAt?:number; menu?:'declare'|'call' };
export const tbUrl=(name:string)=>assetUrl(`ui/tb/${name}`)??'';
export const tbImage=(name:string,cls='')=>h('img',{src:tbUrl(name),class:`tb-art ${cls}`,alt:'',draggable:false});
const kindName=(kind:TbKind|'unknown')=>t(`tb.kind.${kind}`);
const roleName=(role:string)=>t(`tb.role.${role}`);
const opened=(v:TbView,p:CharId,i:number)=>(v.opened[p]??[]).includes(i);
function command(label:string,fn:()=>void,disabled=false,why?:string){return button(label,fn,{disabled,why,cls:'tb-command'});}

/** 画像の枠を含む同一画布。選択は同じ原点で重ね、裏面の違いを作らない。 */
export function tbCard(kind:TbKind|null,selected=false):HTMLElement {
  return h('div',{class:`tb-card${selected?' selected':''}`},tbImage(kind?`tb_card_${kind}`:'tb_card_back'));
}
const lineCache=new WeakMap<object,Map<number,string>>();
export function tbLineText(ui:MatchUi,l:TbLine):string {
  // 「私も妨害者」は、妨害者だと名乗った人への返事の時だけ（「探索者だ」への返事で「も」と言わない）
  l=tbReactLine(l,(ui.slot.state as TbState).lines);
  let cache=lineCache.get(ui.slot);if(!cache)lineCache.set(ui.slot,cache=new Map());
  const old=cache.get(l.id);if(old)return old;
  const vars={name:l.to?(l.to==='hero'?t('cin.me'):ui.name(l.to)):t('cin.me'),n:l.claim?.gems??0,bomb:t(l.claim?.bomb?'tb.have':'tb.none'),card:(l.index??0)+1,kind:kindName(l.kind??'unknown'),_seed:l.id,_st:l.game*4+l.round};
  const key=l.type==='key'?(l.note==='fooled'||l.note==='knew'||l.note==='held'?`tb.after.${l.note}`:`tb.key.${l.note??'doubt'}`):l.type==='answer'?`tb.answer.${l.kind??'unknown'}`:l.type==='call'?(l.call==='openMe'&&l.index!==undefined?'tb.call.openMeAt':l.call==='warn'&&l.why==='side'?'tb.call.warnSide':`tb.call.${l.call}`):l.type==='declare'?(l.who!=='hero'&&l.note==='counter'?'tb.declare.saboteurCounter':l.who!=='hero'&&l.note==='late'?'tb.declare.saboteurLate':l.side==='saboteur'&&l.react!==undefined?'tb.declare.saboteurToo':`tb.declare.${l.side}`):`tb.say.${l.type}`;
  const gender=l.to==='hero'?ui.state.hero.gender:l.to?NPC_BY_ID[l.to as NpcId]?.gender:undefined;
  const typed=getLang()==='ja'&&l.who==='npc_19_celine'&&gender?`${key}#subj${gender==='m'?'M':'F'}`:key;
  let text=l.who==='hero'?t(`${key}.hero`,vars):tn(typed,l.who,vars);
  if(l.to==='hero')text=text.split(t('cin.me')).join(YOU[l.who]??t('cin.me'));
  else if(l.to&&(l.who==='npc_18_lance'||l.who==='npc_20_marlene')){const name=ui.name(l.to);const younger=l.who==='npc_18_lance'||NPC_BY_ID[l.to as NpcId]?.age<NPC_BY_ID[l.who as NpcId]?.age;if(younger)text=text.split(`${name}さん`).join(`${name}${gender==='f'?'ちゃん':'くん'}`);}
  cache.set(l.id,text);return text;
}
tbSceneText(tbLineText);
/** 吹き出しで見せる発言（質問・回答・呼びかけ）。いちばん新しい発言がそれの時だけ、話した人の札から出す。開封・申告の後は消す */
const BUBBLE_TYPES:TbLine['type'][]=['ask','answer','call','declare','key'];
export function tbBubbleLine(v:Pick<TbView,'lines'|'game'|'round'>):TbLine|undefined {
  const l=v.lines.at(-1);
  return l&&l.game===v.game&&l.round===v.round&&BUBBLE_TYPES.includes(l.type)?l:undefined;
}
/** 発言が出た時刻（吹き出しを読み終える前に次の人が話さないように）。画面の側だけで持つ */
const spokenAt=new WeakMap<object,{n:number;at:number}>();
function sinceLastLine(v:TbView,ui:MatchUi):number {
  let e=spokenAt.get(ui.slot);const now=performance.now();
  if(!e||e.n!==v.lines.length){e={n:v.lines.length,at:now};spokenAt.set(ui.slot,e);}
  return now-e.at;
}
const reactHeld=new WeakSet<object>();
/** NPC が返事をしている間だけ時計を止める（主人公の返事の番は進む） */
function holdReact(ui:MatchUi):void {
  if(reactHeld.has(ui.slot))return;reactHeld.add(ui.slot);
  tbHoldClock(ui,()=>{const left=(ui.slot.state as TbState).react?.left;const on=!!left?.length&&left[0]!=='hero';if(!on)reactHeld.delete(ui.slot);return on;});
}
/** NPC の手を1人ずつ、吹き出しを読める間をあけて出す（相談の雑談と、開封の手番の質問・回答・開封） */
function npcStep(v:TbView,ui:MatchUi,L:Local):void {
  const since=sinceLastLine(v,ui);
  if(!v.live||ui.finished||tbSceneOn(ui)||(v.phase!=='cut'&&v.phase!=='consult'))return;
  const s0=ui.slot.state as TbState,P=TB_CONF.provisional;
  // 相談：全員の申告の大画面を閉じてから、席の順に1人ずつ
  if(v.phase==='consult'&&!L.claimsSeen)return;
  // 名乗りへの返事は、席の順に短い間で（黙る人は待たせない）
  const reacting=!!v.react;
  const who=v.phase==='cut'||reacting?TB.pending(s0)[0]:v.players.find(p=>p!=='hero'&&!s0.ready[p]);
  if(!who||who==='hero')return;
  // 名乗りへの返事を1人ずつ聞いている間は、残り時間を減らさない（後ろの席の人が時間切れで黙った事になっていた。2026-12-25）
  if(reacting)holdReact(ui);
  const key=`${v.stage}:${who}:${v.lines.length}:${s0.react?.left.length??0}:${Object.keys(s0.ready).length}`;if(L.scheduled===key)return;L.scheduled=key;
  const answering=v.question?.answer===undefined&&v.question?.to===who;
  const base=reacting?Math.max(700,P.bubbleMinMs-since):v.phase==='consult'?(v.lines.some(l=>l.game===v.game&&l.round===v.round&&l.type==='call')?P.npcTalkMs:900)
    :answering?P.npcAnswerMs:v.turnAsks.length?P.npcFollowMs:['open','key'].includes(v.lines.at(-1)?.type??'')&&v.cutsInRound?P.npcAfterKeyMs:P.npcThinkMs;
  const ms=Math.max(base-(v.phase==='consult'?since:0),v.phase==='consult'?P.bubbleMinMs-since:0,0);
  setTimeout(()=>{
    const s=ui.slot.state as TbState;
    if(ui.finished||s.stage!==v.stage||s.lines.length!==v.lines.length)return;
    if((s.phase==='cut'||s.react)&&TB.pending(s)[0]!==who)return;
    if(s.phase==='consult'&&!s.react&&s.ready[who])return;
    const view={...TB.view(s,who),timeLeftMs:ui.slot.stageLeft};
    const m=TB.ai(view,buildCtx(ui.state,who,'tb',rngOf(ui.state)));
    const move=TB.validate(s,who,m)?m:TB.defaultMove(s,who);
    ui.npc?.(who,move);
    // 雑談は1人1言。言い終えた人は準備完了にして、次の人の番へ
    if(s.phase==='consult'&&!s.react&&(move as TbMove).t==='call'&&!s.ready[who])ui.npc?.(who,{t:'ready'});
  },ms);
}
function selection(v:TbView,L:Local):{to:CharId;index:number}|null {
  const x=L.selected;
  return x&&v.phase==='cut'&&v.holder===v.me&&x.to!==v.me&&!opened(v,x.to,x.index)?x:null;
}
function canOpen(v:TbView,L:Local):boolean {return v.phase==='cut'&&v.holder===v.me&&!v.react&&!!selection(v,L)&&(!v.question||v.question.answer!==undefined)&&!L.chat&&!L.private;}
/** 名乗りへの返事（主人公の番）：名乗り返す・探索者だと言う・黙る */
function reactControls(v:TbView,ui:MatchUi):HTMLElement {
  const r=v.react!;const say=(m:TbMove)=>ui.submit(m);
  return h('div',{class:'tb-replies tb-react'},h('p',null,t('tb.react.prompt',{name:ui.name(r.by),role:roleName(r.side)})),
    command(t(r.side==='saboteur'?'tb.react.too':'tb.react.saboteur'),()=>say({t:'declare',side:'saboteur'}),!TB.validate(ui.slot.state as TbState,'hero',{t:'declare',side:'saboteur'})),
    command(t(r.side==='saboteur'?'tb.react.explorer':'tb.react.explorerToo'),()=>say({t:'declare',side:'explorer'}),!TB.validate(ui.slot.state as TbState,'hero',{t:'declare',side:'explorer'})),
    command(t('tb.react.pass'),()=>say({t:'pass'})));
}
/** 名乗る・呼びかけ（番号つき）の小さな一覧。卓の帯いっぱいに出す */
function menuControls(v:TbView,ui:MatchUi,L:Local):HTMLElement {
  const back=command(t('common.back'),()=>{L.menu=undefined;ui.rerender();});
  const go=(m:TbMove)=>{L.menu=undefined;ui.submit(m);};
  if(L.menu==='declare')return h('div',{class:'tb-menu'},h('p',null,t('tb.declare.note')),
    ...(['explorer','saboteur'] as const).map(side=>command(t('tb.declare.as',{role:roleName(side)}),()=>go({t:'declare',side}),!TB.validate(ui.slot.state as TbState,'hero',{t:'declare',side}))),back);
  const mine=v.hand.flatMap((_,i)=>opened(v,v.me!,i)?[]:[i]);
  return h('div',{class:'tb-menu'},h('p',null,t('tb.call.pick')),
    command(t('tb.call'),()=>go({t:'call',to:v.me!,call:'openMe'})),
    ...mine.map(i=>command(t('tb.number',{n:i+1}),()=>go({t:'call',to:v.me!,call:'openMe',index:i}))),back);
}
/** 人物札の印：名乗った陣営（妨／探）と、この試合で嘘がばれた（嘘） */
function personMarks(v:TbView,p:CharId):HTMLElement|null {
  const d=v.declared[p],lie=v.evidence.some(e=>e.game===v.game&&e.from===p);
  if(!d&&!lie)return null;
  return h('span',{class:'tb-marks'},d?h('i',{class:`tb-mark ${d}`,title:t(`tb.mark.${d}Long`)},t(`tb.mark.${d}`)):null,lie?h('i',{class:'tb-mark lie',title:t('tb.mark.lieLong')},t('tb.mark.lie')):null);
}
function rankRows(v:TbView,ui:MatchUi):HTMLElement {
  const ids=TB.ranking(ui.slot.state as TbState).flat();
  return h('div',{class:'tb-ranking'},ids.map((p,i)=>h('div',{class:`tb-rankrow ${p===v.me?'me':''}`},h('b',null,i+1),face(p),h('span',null,ui.name(p)),h('b',null,t('tb.points',{n:v.score[p]??0})))));
}
/** 最終順位：下の順位から1人ずつ出す。描き直しても続きから（押すと全部出る） */
const finalAt=new WeakMap<object,number>();
const FINAL_STEP=520;
function finalBoard(v:TbView,ui:MatchUi):HTMLElement {
  const ids=TB.ranking(ui.slot.state as TbState).flat(),now=performance.now();
  let at=finalAt.get(ui.slot);
  if(at===undefined){at=now;finalAt.set(ui.slot,at);ids.forEach((_,i)=>setTimeout(()=>{if(finalAt.get(ui.slot)===at)Sound.se(i===ids.length-1?'fhxWin':'card',{gap:30});},400+i*FINAL_STEP));}
  const elapsed=now-at,end=400+(ids.length-1)*FINAL_STEP;
  const el=h('div',{class:'tb-overlay tb-final'},h('section',{class:'tb-modal'},h('h2',null,t('tb.final')),
    h('div',{class:'tb-final-rows'},ids.map((p,i)=>h('div',{class:`tb-final-row${p===v.me?' me':''}${i===0?' top':''}`,style:`animation-delay:${Math.round(400+(ids.length-1-i)*FINAL_STEP-elapsed)}ms`},h('b',{class:'tb-final-no'},i+1),face(p),h('span',null,ui.name(p)),h('b',null,t('tb.points',{n:v.score[p]??0}))))),
    h('div',{class:'tb-final-go','data-done-slot':'1',style:`animation-delay:${Math.round(end+300-elapsed)}ms`})));
  el.addEventListener('click',()=>{if(performance.now()-at!<end+300){finalAt.set(ui.slot,performance.now()-end-1000);ui.rerender();}});
  return el;
}
function modal(title:string,body:Child,close:()=>void,cls=''):HTMLElement {
  return h('div',{class:`tb-overlay ${cls}`},h('section',{class:'tb-modal'},h('h2',null,title),closeX(t('common.close'),close,'tb-modal-x'),body));
}
/** 自分の箱の並び。初めから配られた順に置いてあり、変えたい時だけ2つ押して入れ替える */
function layout(v:TbView,ui:MatchUi,L:Local):Child {
  const hand=v.hand;
  if(!L.order)L.order=hand.map(c=>c.id);
  const order=L.order;
  const tap=(i:number)=>{
    const j=L.pick?order.indexOf(L.pick):-1;
    if(j<0){L.pick=order[i];Sound.se('cardSlide');}
    else{if(i!==j){[order[i],order[j]]=[order[j],order[i]];Sound.se('card');}else Sound.se('cardSlide');L.pick=undefined;}
    ui.rerender();
  };
  const shuffle=()=>{for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]];}L.pick=undefined;Sound.se('card');ui.rerender();};
  return h('div',{class:'tb-layout'},h('p',null,t(L.pick?'tb.layout.swap':'tb.layout.how')),
    h('div',{class:'tb-places'},order.map((id,i)=>{const c=hand.find(c=>c.id===id)!;return h('button',{class:`tb-place placed ${L.pick===id?'on':''}`,onclick:()=>tap(i),'aria-label':t('tb.layout.slot',{n:i+1,kind:kindName(c.kind)})},h('span',null,t('tb.number',{n:i+1})),tbCard(c.kind));})),
    h('div',{class:'tb-footer'},command(t('tb.layout.shuffle'),shuffle,hand.length<2),h('span',null,t('tb.layout.secret')),command(t('tb.layout.finish'),()=>ui.submit({t:'arrange',ids:[...order]} satisfies TbMove))));
}
function phaseBody(v:TbView,ui:MatchUi,L:Local):Child {
  const send=(m:TbMove)=>ui.submit(m);
  if(v.phase==='preference')return h('div',{class:'tb-phase'},h('p',null,t('tb.preference.note')),h('div',{class:'tb-role-options'},(['explorer','saboteur'] as const).map(r=>command(t('tb.preference.buy',{role:roleName(r)}),()=>{Sound.se('coins');send({t:'prefer',role:r});},v.bank<1))),command(t('tb.preference.random'),()=>send({t:'prefer',role:null})),h('p',{class:'dim'},t('tb.preference.secret')));
  if(v.phase==='role')return h('div',{class:'tb-phase tb-phase-role'},tbImage(`tb_role_${v.role}`,'tb-role-card'),h('h3',null,roleName(v.role!)),h('p',null,t(`tb.goal.${v.role}`)),v.preference?h('p',null,t(v.wonPreference?'tb.preference.won':'tb.preference.lost')):null,command(t('tb.role.confirm'),()=>send({t:'ready'})));
  if(v.phase==='layout')return layout(v,ui,L);
  if(v.phase==='claim'){
    L.claimGems??=v.hand.filter(c=>c.kind==='gem').length;L.claimBomb??=v.hand.some(c=>c.kind==='bomb');
    return h('div',{class:'tb-phase tb-phase-claim'},h('p',null,t('tb.claim.note')),h('div',{class:'tb-private-inline'},v.hand.map((c,i)=>h('div',null,h('small',null,t('tb.number',{n:i+1})),tbCard(c.kind)))),h('div',{class:'tb-claim-controls'},command('−',()=>{L.claimGems=Math.max(0,L.claimGems!-1);ui.rerender();}),h('b',null,t('tb.claim.gems',{n:L.claimGems})),command('＋',()=>{L.claimGems=Math.min(v.hand.length,L.claimGems!+1);ui.rerender();})),command(t(L.claimBomb?'tb.claim.bombYes':'tb.claim.bombNo'),()=>{L.claimBomb=!L.claimBomb;ui.rerender();}),command(t('tb.claim.submit'),()=>{Sound.se('chip');send({t:'claim',gems:L.claimGems!,bomb:L.claimBomb!});}));
  }
  if(v.phase==='result'){
    const r=v.results.at(-1)!;
    return h('div',{class:'tb-phase tb-phase-result'},h('h3',null,t('tb.result.winner',{role:roleName(r.winner)})),h('p',null,t(`tb.result.${r.why}`)),h('div',{class:'tb-result-detail'},h('div',{class:'tb-result-roles'},v.players.map(p=>h('div',null,face(p),ui.name(p),h('b',null,roleName(r.roles[p]!)),h('span',null,t('tb.points',{n:r.delta[p]??0}))))),rankRows(v,ui)),command(t(v.game===TB_CONF.approved.games-1?'tb.result.finish':'tb.result.next'),()=>send({t:'ready'})));
  }
  return null;
}
function lineView(v:TbView,ui:MatchUi,L:Local):HTMLElement {
  const current=v.lines.filter(l=>l.game===v.game);
  return h('section',{class:'tb-full-chat'},h('div',{class:'tb-chat-head'},h('h2',null,t('tb.chat.title')),closeX(t('common.close'),()=>{L.chat=false;ui.rerender();},'tb-chat-x')),h('div',{class:'tb-chat-stream'},current.map(l=>h('div',{class:`tb-chat-line ${l.who===v.me?'mine':''}`},face(l.who),h('div',null,h('b',null,ui.name(l.who)),h('p',null,tbLineText(ui,l)))))),v.question?.to===v.me&&v.question.answer===undefined?replyControls(v,ui):command(t('tb.chat.back'),()=>{L.chat=false;ui.rerender();}));
}
function replyControls(v:TbView,ui:MatchUi):HTMLElement {
  const q=v.question!,L=ui.local as Local,actual=v.hand[q.index].kind;
  const choices=L.answerMenu?(['gem','bomb','empty'] as const).filter(k=>k!==actual).map(kind=>command(kindName(kind),()=>{L.answerMenu=false;ui.submit({t:'answer',kind});})): [
    command(t('tb.reply.truth',{kind:kindName(actual)}),()=>ui.submit({t:'answer',kind:actual})),
    command(t('tb.reply.lie'),()=>{L.answerMenu=true;ui.rerender();}),
    command(t('tb.reply.refuse'),()=>ui.submit({t:'answer',kind:'unknown'}))];
  return h('div',{class:'tb-replies'},h('p',null,t('tb.question.toHero',{name:ui.name(q.from),n:q.index+1})),...choices,L.answerMenu?command(t('common.back'),()=>{L.answerMenu=false;ui.rerender();}):null);
}
const flips=new WeakMap<object,{last:TbView;count:number;until:number;start:number;board?:TbView;owner?:CharId;index?:number;kind?:TbKind}>();
/** めくった後の見せ方の長さ（ms）。爆弾は短い溜め→爆発→揺れ→薄煙まで待ってから結果へ */
const FLIP_MS:Record<TbKind,number>={gem:900,empty:620,bomb:2100};
export const TB_BOMB_AT=650;
/** ラウンド切替直前も、その卓上の札を先にめくってから次の表示へ進む。 */
function openingFrame(v:TbView,ui:MatchUi){
 let e=flips.get(ui.slot);
 if(!e){e={last:v,count:v.openings.length,until:0,start:0};flips.set(ui.slot,e);}
 if(e.count<v.openings.length){
  const o=v.openings.at(-1)!,old=e.last;e.count=v.openings.length;
  if(old.game===o.game&&old.round===o.round){
   const now=performance.now(),ms=FLIP_MS[o.kind];
   e.owner=o.owner;e.index=o.index;e.kind=o.kind;e.start=now;e.until=now+ms;
   e.board={...old,openings:v.openings,opened:{...old.opened,[o.owner]:[...(old.opened[o.owner]??[]),o.index]},question:null,gems:old.gems+(o.kind==='gem'?1:0),cutsInRound:old.cutsInRound+1};
   // 音：めくる「パシッ」→ 中身（宝石のきらめき／空箱の「コトッ」／爆弾は導火線の溜めから爆発）→ 鍵が渡る。嘘がばれたら「ブブッ」
   const lie=v.evidence.length>old.evidence.length;
   Sound.se('tbxFlip');
   if(o.kind==='bomb'){setTimeout(()=>Sound.se('tbxFuse'),120);setTimeout(()=>Sound.se('tbxBomb'),TB_BOMB_AT);}
   else{setTimeout(()=>Sound.se(o.kind==='gem'?'tbxGem':'tbxEmpty'),200);}
   if(lie)setTimeout(()=>Sound.se('tbxBusted'),o.kind==='bomb'?1300:560);
   // めくり終えたら幕へ：鍵が渡る（駆け引き）か、試合の決着（12-23）
   const r=v.phase==='result'?v.results.at(-1):undefined;
   tbStartScene(ui,r?tbRevealBeats(e.board,r,ui):[tbPassBeat(v,e.board,o,ui,l=>tbLineText(ui,l))],ms);
   setTimeout(()=>ui.rerender(),250);
  }
 }
 const active=performance.now()<e.until;e.last=v;
 return {view:(active||tbSceneOn(ui))&&e.board?e.board:v,active,busy:active||tbSceneOn(ui),owner:e.owner,index:e.index,kind:e.kind,elapsed:performance.now()-e.start};
}
const transfers=new WeakMap<object,{game:number;round:number;until:number}>();
/** エンジンは未開封のみを配り直す。こちらはその境目を有限の演出で見せる。 */
function roundTransfer(v:TbView,ui:MatchUi):HTMLElement|null {
 let x=transfers.get(ui.slot);
 if(!x){x={game:v.game,round:v.round,until:0};transfers.set(ui.slot,x);}
 if(x.game!==v.game||x.round!==v.round){
  const nextRound=x.game===v.game&&v.round>x.round;
  x.game=v.game;x.round=v.round;x.until=nextRound?performance.now()+2600:0;
  if(nextRound){const x0=x;setTimeout(()=>ui.rerender(),2650);dealSe(300);tbHoldClock(ui,()=>performance.now()<x0.until);}
 }
 if(performance.now()>=x.until)return null;
 return h('div',{class:'tb-transfer',role:'status'},h('div',{class:'tb-transfer-stack'},[0,1,2].map(i=>h('div',{style:`--i:${i}`},tbCard(null)))),h('p',null,t('tb.redeal.note',{n:v.hand.length})),h('div',{class:'tb-transfer-steps'},t('tb.redeal.steps')));
}
/** 配る音：まとめて切る→1人ずつ置く */
function dealSe(at=0):void {setTimeout(()=>Sound.se('shuffle'),at);[0,1,2,3].forEach(i=>setTimeout(()=>Sound.se('card',{gap:30}),at+900+i*170));}
/** 場面が変わった時の音（役が分かる・配る・申告の大画面・試合の勝ち負け）。同じ場面では1回だけ */
const phaseSeen=new WeakMap<object,string>();
function phaseSe(v:TbView,ui:MatchUi,flipping:boolean):void {
  if(flipping)return;
  const key=`${v.game}:${v.round}:${v.phase}`,old=phaseSeen.get(ui.slot);if(old===key)return;phaseSeen.set(ui.slot,key);
  if(old===undefined)return;
  if(v.phase==='role'&&v.role)setTimeout(()=>Sound.se(v.role==='saboteur'?'tbxRoleS':'tbxRoleE'),150);
  else if(v.phase==='layout'&&v.round===0)dealSe();
  else if(v.phase==='consult')Sound.se('tbxClaims');
}
/** 吹き出しが出た時の音（問いかけは「ポン↑ポン↑」、ほかは小さな「ポッ」） */
const bubbleSeen=new WeakMap<object,number>();
function bubbleSe(ui:MatchUi,l:TbLine|undefined):void {
  if(!l)return;const old=bubbleSeen.get(ui.slot);if(old!==undefined&&old>=l.id)return;bubbleSeen.set(ui.slot,l.id);
  if(old===undefined)return;
  Sound.se(l.type==='ask'?'tbxAsk':l.type==='declare'?'tbxDeclare':'tbxSpeak');
}
/** めくった札の上の演出（宝石のきらめき／爆弾の爆発と薄煙）。描き直しても続きから動くよう、経過時間を負の遅れで渡す */
function revealFx(frame:{active:boolean;owner?:CharId;index?:number;kind?:TbKind;elapsed:number},seating:CharId[]):HTMLElement|null {
  if(!frame.active||!frame.owner||frame.index===undefined||frame.kind==='empty')return null;
  const seat=seating.indexOf(frame.owner);if(seat<0)return null;
  const d=(ms:number)=>`animation-delay:${ms-frame.elapsed}ms`;
  return h('div',{class:`tb-fx ${frame.kind}`,'data-seat':seat,'data-index':frame.index},
    frame.kind==='gem'?h('img',{src:tbUrl('tb_fx_gem'),class:'tb-fx-gem',style:d(150),alt:''}):[
      h('img',{src:tbUrl('tb_fx_blast'),class:'tb-fx-blast',style:d(TB_BOMB_AT),alt:''}),
      h('img',{src:tbUrl('tb_fx_smoke'),class:'tb-fx-smoke',style:d(TB_BOMB_AT+120),alt:''})]);
}
/** 人物札の顔の右に残す申告（宝石の数と爆弾の有無） */
function claimBadge(claim:TbView['claims'][CharId]):HTMLElement {
  if(!claim)return h('span',{class:'tb-claim-badge empty'});
  // 爆弾は印だけ（あり＝赤い輪、なし＝斜線）。名前を削らないように短くする
  return h('span',{class:'tb-claim-badge'},h('i',null,t('tb.claim.tag')),tbImage('tb_ic_gem','tb-claim-ic'),h('b',null,claim.gems),h('span',{class:`tb-bomb-mark ${claim.bomb?'yes':'no'}`},tbImage('tb_ic_bomb','tb-claim-ic')));
}
/** 持ち主がその箱について最後に何と答えたか（嘘かもしれない、本人の言葉のまま） */
function saidMark(v:TbView,p:CharId,index:number):HTMLElement|null {
  const l=[...v.lines].reverse().find(l=>l.game===v.game&&l.round===v.round&&l.type==='answer'&&l.who===p&&l.index===index);
  if(!l?.kind||l.kind==='unknown')return null;
  return h('span',{class:`tb-said ${l.kind}`,'aria-label':t('tb.said',{kind:kindName(l.kind)})},l.kind==='empty'?t('tb.said.empty'):tbImage(l.kind==='gem'?'tb_ic_gem':'tb_ic_bomb'));
}
/** 全員の申告の大画面。席と同じ並び（奥3人・手前3人） */
function claimsPop(v:TbView,ui:MatchUi,seating:CharId[],close:()=>void):HTMLElement {
  // 合計が残りの数と合わなければ、だれかの申告が違う
  const told=v.players.reduce((n,p)=>n+(v.claims[p]?.gems??0),0),left=v.players.length-v.gems;
  const pop=h('div',{class:'tb-claims-pop',role:'dialog','aria-label':t('tb.claims.title')},h('section',null,
    h('h2',null,t('tb.claims.title')),h('p',{class:`tb-claims-sub${told>left?' over':''}`},t('tb.claims.sum',{r:v.round+1,n:told,m:left})),
    h('div',{class:'tb-claims-grid'},seating.map(p=>{const c=v.claims[p];return h('div',{class:`tb-claims-cell${p===v.me?' me':''}`},face(p),h('b',null,ui.name(p)),
      c?h('div',{class:'tb-claims-val'},h('span',null,tbImage('tb_ic_gem'),h('b',null,`×${c.gems}`)),h('span',{class:c.bomb?'bomb':'nobomb'},tbImage('tb_ic_bomb'),h('b',null,t(c.bomb?'tb.have':'tb.none')))):null);})),
    h('p',{class:'tb-claims-note'},t('tb.claims.note')),
    closeX(t('common.close'),close,'tb-claims-x')));
  pop.addEventListener('click',close);
  return pop;
}
/** 吹き出しの置き場所：上下の手札の間の帯。奥の人は帯の上端、手前の人は帯の下端から、話した人の札の方へしっぽを向ける */
function placeBubble(stage:HTMLElement,bubble:HTMLElement,seats:HTMLElement[],q:ReturnType<typeof tbLayout>,side:HTMLElement|null):void {
  const i=Number(bubble.dataset.speaker),seat=seats[i],person=seat?.querySelector<HTMLElement>('.tb-person');if(!person)return;
  const sr=stage.getBoundingClientRect(),k=sr.width/q.w||1;
  const rel=(r:DOMRect)=>({l:(r.left-sr.left)/k,r:(r.right-sr.left)/k,t:(r.top-sr.top)/k,b:(r.bottom-sr.top)/k});
  let bandTop=0,bandBottom=q.h;
  // 帯は上下のトレイ（名札と札を囲む台）の内側の縁の間。トレイが無ければ手札の縁
  seats.forEach((x,j)=>{const p=q.seats[j];if(!p)return;const tray=p.tray;let t:number,b:number;if(tray){t=tray.y;b=tray.y+tray.h;}else{const hand=x.querySelector<HTMLElement>('.tb-hand');if(!hand)return;const r=rel(hand.getBoundingClientRect());t=r.t;b=r.b;}if(p.far)bandTop=Math.max(bandTop,b);else bandBottom=Math.min(bandBottom,t);});
  const far=!!q.seats[i]?.far,pr=rel(person.getBoundingClientRect()),sx=(pr.l+pr.r)/2;
  const zoneL=12,zoneR=side&&side.childElementCount?Math.min(q.w-12,side.offsetLeft-8):q.w-12;
  bubble.style.maxWidth=`${Math.max(160,zoneR-zoneL)}px`;
  const bw=bubble.offsetWidth,bh=bubble.offsetHeight,tail=7;
  const left=Math.max(zoneL,Math.min(zoneR-bw,sx-bw/2));
  bubble.style.left=`${left}px`;
  bubble.style.top=`${far?bandTop+tail+1:bandBottom-bh-tail-1}px`;
  bubble.dataset.far=far?'1':'0';
  bubble.style.setProperty('--tail',`${Math.max(14,Math.min(bw-14,sx-left))}px`);
}
const observers=new WeakMap<object,ResizeObserver>();
export function renderTb(v:TbView,ui:MatchUi):{main:Child;side?:Child} {
  const L=ui.local as Local;const frame=openingFrame(v,ui);npcStep(v,ui,L);v=frame.view;phaseSe(v,ui,frame.busy);
  const root=h('div',{class:`tb-root${frame.busy?' tb-flipping':''}`}),stage=h('div',{class:'tb-stage'});
  // 爆弾：爆発の瞬間に卓が揺れる
  if(frame.active&&frame.kind==='bomb'){stage.classList.add('tb-quake');stage.style.setProperty('--quake-delay',`${TB_BOMB_AT-frame.elapsed}ms`);}
  const me=v.me;
  const other=v.players.filter(p=>p!==me),topCount=3,seating=[...other.slice(0,3),other[3],me,other[4]].filter((p):p is CharId=>!!p);
  const seatsById=new Map<CharId,number>();
  const selected=selection(v,L);
  const speech=frame.busy?undefined:tbBubbleLine(v);
  // 赤い枠：自分が選んだ札。無ければ、いま吹き出しで話題の札（質問・回答の札）
  const talked=speech&&speech.type!=='call'&&speech.index!==undefined?{to:speech.type==='ask'?speech.to!:speech.who,index:speech.index}:null;
  const focus=selected??(v.question&&v.question.answer===undefined?{to:v.question.to,index:v.question.index}:talked&&!opened(v,talked.to,talked.index)?talked:null);
  const select=(to:CharId,index:number)=>{if(v.phase!=='cut'||v.holder!==me||to===me||opened(v,to,index))return;L.selected={to,index};Sound.se('cardSlide');ui.rerender();};
  const table=h('div',{class:'tb-table'},tbImage('tb_table_screen'));
  const seats=seating.map((p,i)=>{seatsById.set(p,i);
    const front=i>=topCount,claim=v.claims[p],isSpeaking=speech?.who===p;
    const person=button([face(p,'tb-face'),h('div',{class:'tb-person-name'},h('b',null,ui.name(p)),p===me?h('small',null,''):null),personMarks(v,p),claimBadge(claim)],()=>{if(p===me){L.private=true;ui.rerender();}},{cls:`tb-person ${v.holder===p?'holder':''} ${isSpeaking?'speaking':''}`});
    if(claim)person.setAttribute('aria-description',t('tb.claim.short',{n:claim.gems,b:t(claim.bomb?'tb.have':'tb.none')}));
    if(p===me){person.setAttribute('aria-label',t('tb.private.see'));person.classList.add('tb-me-person');const note=person.querySelector('small');if(note)note.textContent=v.role?roleName(v.role):t('tb.see.short');}
    const cards=h('div',{class:'tb-hand'},Array.from({length:v.hand.length||TB_CONF.approved.cards},(_,j)=>{
      const o=v.openings.find(o=>o.game===v.game&&o.round===v.round&&o.owner===p&&o.index===j);
      return button([h('div',{class:'tb-card-stack'},tbCard(o?.kind??null,focus?.to===p&&focus.index===j),frame.active&&frame.owner===p&&frame.index===j?tbImage('tb_card_back','tb-flip-back'):null),h('span',{class:'tb-box-number'},j+1),o?null:saidMark(v,p,j)],()=>select(p,j),{disabled:frame.busy||!!o||!['consult','cut'].includes(v.phase)||v.phase==='cut'&&v.holder!==me||p===me,cls:`tb-box${o?' open':''}${focus?.to===p&&focus.index===j?' targeted':''}${frame.active&&frame.owner===p&&frame.index===j?' tb-flip':''}`,title:t('tb.box.label',{name:ui.name(p),n:j+1})});
    }));
    // トレイ＝名札と札をひとまとめにする台（誰の札か分かるように）。鍵の持ち主は名札と顔を黄色で光らせ、選んだ札の赤とは分ける
    const holder=v.holder===p;
    return h('div',{class:`tb-seat ${front?'front':''} ${p===me?'self':''} ${holder?'holder':''}`,'data-owner':p,'data-seat':i},h('div',{class:'tb-tray'}),person,cards,holder?h('div',{class:'tb-key','aria-label':t('tb.holder')},tbImage('tb_key_glow','tb-key-glow'),tbImage('tb_key')):null);
  });
  stage.append(table,...seats);
  stage.append(h('div',{class:'tb-center'},h('div',{class:'tb-progress'},Array.from({length:v.players.length},(_,i)=>tbImage(i<v.gems?'tb_gem_on':'tb_gem_off'))),h('b',null,t('tb.progress',{n:v.gems,max:v.players.length})),h('p',null,t('tb.opened.short',{n:v.cutsInRound,max:v.players.length}))));
  const side=h('aside',{class:'tb-side'});
  const controls=h('div',{class:'tb-controls'});
  if(v.react&&v.react.left[0]===me)side.append(reactControls(v,ui));
  else if(v.question?.to===me&&v.question.answer===undefined)side.append(replyControls(v,ui));
  else if(L.menu&&(v.phase==='consult'||v.phase==='cut'))side.append(menuControls(v,ui,L));
  else if(selected){
    side.append(h('h3',null,t('tb.selected',{name:ui.name(selected.to),n:selected.index+1})));
    const askedThis=v.turnAsks.some(a=>a.to===selected.to&&a.index===selected.index);
    const ask=command(t(askedThis?'tb.ask.done':'tb.ask.short'),()=>ui.submit({t:'ask',...selected}),!!v.question&&v.question.answer===undefined||askedThis||v.timeUp,v.timeUp?t('tb.why.time'):askedThis?undefined:t('tb.why.ask'));ask.setAttribute('aria-label',t('tb.ask'));controls.append(ask);
    if(canOpen(v,L)&&!frame.busy){const rb=h('button',{class:'tb-open',type:'button','aria-label':t('tb.open')},tbImage('tb_open_idle','idle'),tbImage('tb_open_pressed','pressed'),tbImage('tb_open_disabled','disabled'),h('b',null,t('tb.open')));rb.addEventListener('click',()=>{if(!canOpen(TB.view(ui.slot.state as TbState,me!),L))return;Sound.se('tbxOpen');ui.submit({t:'open',...selected});});controls.append(rb);}
    side.append(talkCmdRow(controls,closeX(t('common.cancel'),()=>{L.selected=undefined;ui.rerender();},'tb-command-x')));
  }else{
    side.append(h('h3',null,t(`tb.stage.${v.phase}`,{g:v.game+1,r:v.round+1})),h('p',null,t(v.phase==='cut'?(v.holder===me?'tb.choose':'tb.otherTurn'):'tb.stage.help',{name:ui.name(v.holder)})));
    if(v.phase==='consult'){const done=command(t('tb.consult.short'),()=>ui.submit({t:'ready'}),!!v.ready[me!]);done.setAttribute('aria-label',t('tb.consult.done'));side.append(done);}
    if(['preference','role','layout','claim','result'].includes(v.phase))side.append(command(t(v.phase==='result'?'tb.panel.result':'tb.panel.reopen'),()=>{L.modalClosed=false;ui.rerender();}));
    // 名乗る（12-17）・呼びかけ（番号つきで自分の箱を勧められる）
    if(v.phase==='consult'||v.phase==='cut'){
      const free=!v.timeUp&&!v.react&&(!v.question||v.question.answer!==undefined);
      const wait=free?undefined:t(v.timeUp?'tb.why.time':v.react?'tb.why.react':'tb.why.ask');
      side.append(command(t('tb.declare'),()=>{L.menu='declare';ui.rerender();},!free||!TB.validate(ui.slot.state as TbState,'hero',{t:'declare',side:'explorer'}),wait??t(v.phase==='consult'&&v.ready[me!]?'tb.why.ready':'tb.why.two')),
        command(t('tb.callMenu'),()=>{L.menu='call';ui.rerender();},!free,wait));
    }
  }
  {const hist=command(t('tb.history.short'),()=>{L.chat=true;ui.rerender();});hist.setAttribute('aria-label',t('tb.history'));side.append(hist);}
  if(ui.hallBack)side.append(command(t('tb.backHall'),()=>ui.hallBack?.()));
  stage.append(side);
  // 吹き出し：話した人の人物札から出す（12-17 本人：卓の真ん中の表示は臨場感がない。1人ずつ、横に長く）
  bubbleSe(ui,speech);
  const fx=revealFx(frame,seating);if(fx)stage.append(fx);
  if(speech){const i=seating.indexOf(speech.who);if(i>=0)stage.append(h('div',{class:'tb-bubble','data-speaker':i,'data-line':speech.id,role:'status'},h('b',null,ui.name(speech.who)),h('p',null,tbLineText(ui,speech)),h('i',{class:'tb-bubble-tail'})));}
  // 時間切れの時、選んでいた札があればそれを開ける（選んでいなければ今までどおり抽選）
  // 並べ替えと申告も、画面で選んである通りに出す（既定の手は本当の中身なので、直しかけの申告が消えて爆弾を明かしてしまう）
  ui.timeoutMove=selected&&v.phase==='cut'&&v.holder===me?()=>({t:'open',...selected} satisfies TbMove)
    :v.phase==='layout'&&L.order?()=>({t:'arrange',ids:[...L.order!]} satisfies TbMove)
    :v.phase==='claim'?()=>({t:'claim',gems:L.claimGems??v.hand.filter(c=>c.kind==='gem').length,bomb:L.claimBomb??v.hand.some(c=>c.kind==='bomb')} satisfies TbMove):undefined;

  if(!frame.active&&!L.modalClosed&&['preference','role','layout','claim','result'].includes(v.phase)&&me&&TB.pending(ui.slot.state as TbState).includes(me))stage.append(modal(t(`tb.stage.${v.phase}`,{g:v.game+1,r:v.round+1}),phaseBody(v,ui,L),()=>{L.modalClosed=true;ui.rerender();}));
  // 全員の申告：相談の初めに大画面でドンと出す。押すか×で閉じる。内容は人物札の顔の右に残る
  if(v.phase==='consult'&&!L.claimsSeen&&!frame.active)stage.append(claimsPop(v,ui,seating,()=>{L.claimsSeen=true;Sound.se('close');ui.rerender();}));
  if(L.private)stage.append(modal(t('tb.private'),h('div',{class:'tb-private-inline'},v.hand.map((c,i)=>h('div',null,h('b',null,t('tb.number',{n:i+1})),tbCard(c.kind)))),()=>{L.private=false;ui.rerender();}));
  if(L.chat)stage.append(lineView(v,ui,L));
  const redeal=roundTransfer(v,ui);if(redeal)stage.append(redeal);
  if(v.phase==='done'&&!frame.busy)stage.append(finalBoard(v,ui));
  // 鍵の受け渡し・決着の幕（12-23）
  const scene=tbSceneView(ui);if(scene)stage.append(scene);

  root.append(stage);
  const fit=()=>{
   if(!root.isConnected)return;const r=root.getBoundingClientRect();if(!r.width||!r.height)return;
   const zoom=Math.max(1,Math.min(r.width/814,r.height/350));const q=tbLayout(r.width/zoom,r.height/zoom,v.hand.length||TB_CONF.approved.cards);stage.style.width=`${q.w}px`;stage.style.height=`${q.h}px`;stage.style.transform=`scale(${root.clientWidth/r.width*zoom})`;stage.style.left='0';const mid=stage.querySelector<HTMLElement>('.tb-center');if(mid)mid.style.left=`${Math.round((q.seats[0].x+q.seats[1].x)/2)}px`;stage.style.setProperty('--ch',`${Math.round(Math.min(230,q.h*.6))}px`);
   const carry=stage.querySelector<HTMLElement>('.tb-pass-carry');if(carry){const p=q.seats[seating.indexOf(carry.dataset.from as CharId)];if(p){carry.style.setProperty('--fx',`${Math.round(p.x-q.w*.46)}px`);carry.style.setProperty('--fy',`${Math.round((p.far?p.tray.y-8:p.tray.y+p.tray.h+9)-q.h/2)}px`);}}
   seats.forEach((seat,i)=>{const p=q.seats[i];if(!p)return;
    const hand=seat.querySelector<HTMLElement>('.tb-hand')!;hand.style.setProperty('--gap',`${q.gap}px`);hand.style.left=`${p.x}px`;hand.style.top=`${p.y}px`;hand.style.setProperty('--angle',`${p.angle}deg`);hand.style.transform=`translate(-50%,-50%) rotate(${p.angle}deg)`;
    const person=seat.querySelector<HTMLElement>('.tb-person')!;person.style.left=`${p.px}px`;person.style.top=`${p.py}px`;
    const tray=seat.querySelector<HTMLElement>('.tb-tray')!;tray.style.left=`${p.tray.x}px`;tray.style.top=`${p.tray.y}px`;tray.style.width=`${p.tray.w}px`;tray.style.height=`${p.tray.h}px`;
    // 鍵はトレイの外の縁（名札の側）に札のように掛ける
    const key=seat.querySelector<HTMLElement>('.tb-key');if(key){key.style.left=`${p.x-29}px`;key.style.top=`${p.far?p.tray.y-20:p.tray.y+p.tray.h-3}px`;}
   });
   const answering=!!side.querySelector('.tb-replies,.tb-menu');side.style.left=`${answering?24:q.controls.x}px`;side.style.top=`${q.controls.y}px`;side.style.width=`${answering?q.w-48:q.controls.w}px`;side.style.height=`${q.controls.h}px`;
   const fxEl=stage.querySelector<HTMLElement>('.tb-fx');if(fxEl){const box=seats[Number(fxEl.dataset.seat)]?.querySelectorAll<HTMLElement>('.tb-box')[Number(fxEl.dataset.index)];if(box){const sr=stage.getBoundingClientRect(),k=sr.width/q.w||1,r=box.getBoundingClientRect();fxEl.style.left=`${(r.left+r.width/2-sr.left)/k}px`;fxEl.style.top=`${(r.top+r.height/2-sr.top)/k}px`;}}
   const bubble=stage.querySelector<HTMLElement>('.tb-bubble');if(bubble)placeBubble(stage,bubble,seats,q,answering?null:side);
  };
  const previous=observers.get(ui.slot);previous?.disconnect();
  requestAnimationFrame(fit);const observer=new ResizeObserver(()=>{if(!root.isConnected){observer.disconnect();return;}fit();});observers.set(ui.slot,observer);requestAnimationFrame(()=>{if(root.isConnected)observer.observe(root);});
  return {main:root};
}
