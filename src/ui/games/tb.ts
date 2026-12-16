import { Sound } from '../../audio/audio';
import { buildCtx } from '../../core/runner';
import { rngOf } from '../../core/state';
import { NPC_BY_ID, type CharId, type NpcId } from '../../data/characters';
import { getLang, t } from '../../i18n/i18n';
import { TB, TB_CONF, type TbKind, type TbLine, type TbMove, type TbState, type TbView } from '../../matches/tb';
import { tn, YOU } from '../../npc/speech';
import { button, closeX, h, talkCmdRow, type Child } from '../dom';
import { face } from '../art';
import type { MatchUi } from '../matchui';
import { redButton } from '../redbtn';
import './tb.css';

type Local={ selected?:{to:CharId;index:number}; chat?:boolean; private?:boolean; modalClosed?:boolean; order?:string[]; pick?:string; claimGems?:number; claimBomb?:boolean; scheduled?:string; speech?:number; muteSpeech?:number; answerMenu?:boolean; historyScroll?:number };
export const tbUrl=(name:string)=>`${import.meta.env.BASE_URL}assets/ui/tb/${name}.webp`;
export const tbImage=(name:string,cls='')=>h('img',{src:tbUrl(name),class:`tb-art ${cls}`,alt:'',draggable:false});
const kindName=(kind:TbKind|'unknown')=>t(`tb.kind.${kind}`);
const roleName=(role:string)=>t(`tb.role.${role}`);
const opened=(v:TbView,p:CharId,i:number)=>(v.opened[p]??[]).includes(i);
function command(label:string,fn:()=>void,disabled=false){return button(label,fn,{disabled,cls:'tb-command'});}

/** 画像の枠を含む同一画布。選択は同じ原点で重ね、裏面の違いを作らない。 */
export function tbCard(kind:TbKind|null,selected=false):HTMLElement {
  return h('div',{class:`tb-card${selected?' selected':''}`},tbImage(kind?`tb_card_${kind}`:'tb_card_back'));
}
const lineCache=new WeakMap<object,Map<number,string>>();
export function tbLineText(ui:MatchUi,l:TbLine):string {
  let cache=lineCache.get(ui.slot);if(!cache)lineCache.set(ui.slot,cache=new Map());
  const old=cache.get(l.id);if(old)return old;
  const vars={name:l.to?(l.to==='hero'?t('cin.me'):ui.name(l.to)):t('cin.me'),n:l.claim?.gems??0,bomb:t(l.claim?.bomb?'tb.have':'tb.none'),card:(l.index??0)+1,kind:kindName(l.kind??'unknown'),_seed:l.id,_st:l.game*4+l.round};
  const key=l.type==='answer'?`tb.answer.${l.kind??'unknown'}`:l.type==='call'?`tb.call.${l.call}`:`tb.say.${l.type}`;
  const gender=l.to==='hero'?ui.state.hero.gender:l.to?NPC_BY_ID[l.to as NpcId]?.gender:undefined;
  const typed=getLang()==='ja'&&l.who==='npc_19_celine'&&gender?`${key}#subj${gender==='m'?'M':'F'}`:key;
  let text=l.who==='hero'?t(`${key}.hero`,vars):tn(typed,l.who,vars);
  if(l.to==='hero')text=text.split(t('cin.me')).join(YOU[l.who]??t('cin.me'));
  else if(l.to&&(l.who==='npc_18_lance'||l.who==='npc_20_marlene')){const name=ui.name(l.to);const younger=l.who==='npc_18_lance'||NPC_BY_ID[l.to as NpcId]?.age<NPC_BY_ID[l.who as NpcId]?.age;if(younger)text=text.split(`${name}さん`).join(`${name}${gender==='f'?'ちゃん':'くん'}`);}
  cache.set(l.id,text);return text;
}
function lastSpeech(v:TbView,L:Local):TbLine|undefined {
  const answer=[...v.lines].reverse().find(l=>l.game===v.game&&l.round===v.round&&l.type==='answer');
  if(!answer||L.muteSpeech===answer.id)return undefined;
  const lastOpen=v.lines.filter(l=>l.type==='open').at(-1)?.id??-1;
  return answer.id>lastOpen?answer:undefined;
}
function npcStep(v:TbView,ui:MatchUi,L:Local):void {
  if(!v.live||v.phase!=='cut'||ui.finished)return;
  const who=TB.pending(ui.slot.state as TbState)[0];if(!who||who==='hero')return;
  const key=`${v.stage}:${who}:${v.lines.length}`;if(L.scheduled===key)return;L.scheduled=key;
  const ms=v.question?.answer===undefined&&v.question?.to===who?TB_CONF.provisional.npcAnswerMs:TB_CONF.provisional.npcThinkMs;
  setTimeout(()=>{
    const s=ui.slot.state as TbState;
    if(ui.finished||s.stage!==v.stage||s.lines.length!==v.lines.length||TB.pending(s)[0]!==who)return;
    const m=TB.ai(TB.view(s,who),buildCtx(ui.state,who,'tb',rngOf(ui.state)));
    ui.npc?.(who,TB.validate(s,who,m)?m:TB.defaultMove(s,who));
  },ms);
}
function selection(v:TbView,L:Local):{to:CharId;index:number}|null {
  const x=L.selected;
  return x&&(v.phase==='consult'||v.phase==='cut'&&v.holder==='hero')&&x.to!=='hero'&&!opened(v,x.to,x.index)?x:null;
}
function canOpen(v:TbView,L:Local):boolean {return v.phase==='cut'&&v.holder===v.me&&!!selection(v,L)&&(!v.question||v.question.answer!==undefined)&&!L.chat&&!L.private;}
function rankRows(v:TbView,ui:MatchUi):HTMLElement {
  const ids=TB.ranking(ui.slot.state as TbState).flat();
  return h('div',{class:'tb-ranking'},ids.map((p,i)=>h('div',{class:`tb-rankrow ${p===v.me?'me':''}`},h('b',null,i+1),face(p),h('span',null,ui.name(p)),h('b',null,t('tb.points',{n:v.score[p]??0})))));
}
function modal(title:string,body:Child,close:()=>void,cls=''):HTMLElement {
  return h('div',{class:`tb-overlay ${cls}`},h('section',{class:'tb-modal'},h('h2',null,title),closeX(t('common.close'),close,'tb-modal-x'),body));
}
function layout(v:TbView,ui:MatchUi,L:Local):Child {
  const hand=v.hand;
  if(!L.order)L.order=Array(hand.length).fill('');
  const order=L.order;
  const place=(i:number)=>{const old=order[i];if(L.pick){order[i]=L.pick;L.pick=old||undefined;}else if(old){order[i]='';L.pick=old;}ui.rerender();};
  const usable=order.filter(Boolean);
  return h('div',{class:'tb-layout'},h('p',null,t('tb.layout.how')),
    h('div',{class:'tb-dealt'},hand.map(c=>h('button',{class:`tb-dealt-card ${L.pick===c.id?'on':''}`,disabled:usable.includes(c.id),onclick:()=>{L.pick=c.id;Sound.se('select');ui.rerender();},'aria-label':t('tb.layout.pick',{kind:kindName(c.kind)})},tbCard(c.kind)))),
    h('div',{class:'tb-places'},order.map((id,i)=>h('button',{class:`tb-place ${id?'placed':''}`,onclick:()=>place(i),'aria-label':t('tb.layout.slot',{n:i+1})},h('span',null,t('tb.number',{n:i+1})),id?tbCard(hand.find(c=>c.id===id)!.kind):h('b',null,t('tb.layout.here'))))),
    h('div',{class:'tb-footer'},command(t('tb.layout.clear'),()=>{L.order=Array(hand.length).fill('');L.pick=undefined;ui.rerender();}),h('span',null,t('tb.layout.count',{n:usable.length,max:hand.length})),command(t('tb.layout.finish'),()=>ui.submit({t:'arrange',ids:[...order]} satisfies TbMove),usable.length!==hand.length)));
}
function phaseBody(v:TbView,ui:MatchUi,L:Local):Child {
  const send=(m:TbMove)=>ui.submit(m);
  if(v.phase==='preference')return h('div',{class:'tb-phase'},h('p',null,t('tb.preference.note')),h('div',{class:'tb-role-options'},(['explorer','saboteur'] as const).map(r=>command(t('tb.preference.buy',{role:roleName(r)}),()=>send({t:'prefer',role:r}),v.bank<1))),command(t('tb.preference.random'),()=>send({t:'prefer',role:null})),h('p',{class:'dim'},t('tb.preference.secret')));
  if(v.phase==='role')return h('div',{class:'tb-phase'},tbImage(`tb_role_${v.role}`,'tb-role-card'),h('h3',null,roleName(v.role!)),h('p',null,t(`tb.goal.${v.role}`)),v.preference?h('p',null,t(v.wonPreference?'tb.preference.won':'tb.preference.lost')):null,command(t('tb.role.confirm'),()=>send({t:'ready'})));
  if(v.phase==='layout')return layout(v,ui,L);
  if(v.phase==='claim'){
    L.claimGems??=v.hand.filter(c=>c.kind==='gem').length;L.claimBomb??=v.hand.some(c=>c.kind==='bomb');
    return h('div',{class:'tb-phase'},h('p',null,t('tb.claim.note')),h('div',{class:'tb-private-inline'},v.hand.map((c,i)=>h('div',null,h('small',null,t('tb.number',{n:i+1})),tbCard(c.kind)))),h('div',{class:'tb-claim-controls'},command('−',()=>{L.claimGems=Math.max(0,L.claimGems!-1);ui.rerender();}),h('b',null,t('tb.claim.gems',{n:L.claimGems})),command('＋',()=>{L.claimGems=Math.min(v.hand.length,L.claimGems!+1);ui.rerender();})),command(t(L.claimBomb?'tb.claim.bombYes':'tb.claim.bombNo'),()=>{L.claimBomb=!L.claimBomb;ui.rerender();}),command(t('tb.claim.submit'),()=>send({t:'claim',gems:L.claimGems!,bomb:L.claimBomb!})));
  }
  if(v.phase==='result'){
    const r=v.results.at(-1)!;
    return h('div',{class:'tb-phase'},h('h3',null,t('tb.result.winner',{role:roleName(r.winner)})),h('p',null,t(`tb.result.${r.why}`)),h('div',{class:'tb-result-roles'},v.players.map(p=>h('div',null,face(p),ui.name(p),h('b',null,roleName(r.roles[p]!)),h('span',null,t('tb.points',{n:r.delta[p]??0}))))),rankRows(v,ui),command(t(v.game===TB_CONF.approved.games-1?'tb.result.finish':'tb.result.next'),()=>send({t:'ready'})));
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
const effects=new WeakMap<object,{count:number;until:number;kind:TbKind}>();
function reveal(v:TbView,ui:MatchUi):HTMLElement|null {
  let e=effects.get(ui.slot);
  if(!e){effects.set(ui.slot,{count:v.openings.length,until:0,kind:'empty'});return null;}
  if(e.count!==v.openings.length){const o=v.openings.at(-1)!;e.count=v.openings.length;e.kind=o.kind;e.until=performance.now()+(o.kind==='bomb'?1900:1100);Sound.se(o.kind==='bomb'?'error':o.kind==='gem'?'confirm':'card');setTimeout(()=>ui.rerender(),o.kind==='bomb'?1950:1150);}
  if(performance.now()>=e.until)return null;
  return h('div',{class:`tb-reveal ${e.kind}`,role:'status'},e.kind!=='empty'?tbImage(e.kind==='bomb'?'tb_fx_blast':'tb_fx_gem'):null,e.kind==='bomb'?tbImage('tb_fx_smoke','tb-smoke'):null,h('div',{class:'tb-reveal-card'},tbCard(e.kind)),h('b',null,t(`tb.reveal.${e.kind}`)));
}
const transfers=new WeakMap<object,{game:number;round:number;until:number}>();
/** エンジンは未開封のみを配り直す。こちらはその境目を有限の演出で見せる。 */
function roundTransfer(v:TbView,ui:MatchUi):HTMLElement|null {
 let x=transfers.get(ui.slot);
 if(!x){x={game:v.game,round:v.round,until:0};transfers.set(ui.slot,x);}
 if(x.game!==v.game||x.round!==v.round){
  const nextRound=x.game===v.game&&v.round>x.round;
  x.game=v.game;x.round=v.round;x.until=nextRound?performance.now()+2600:0;
  if(nextRound)setTimeout(()=>ui.rerender(),2650);
 }
 if(performance.now()>=x.until)return null;
 return h('div',{class:'tb-transfer',role:'status'},h('div',{class:'tb-transfer-stack'},[0,1,2].map(i=>h('div',{style:`--i:${i}`},tbCard(null)))),h('p',null,t('tb.redeal.note',{n:v.hand.length})),h('div',{class:'tb-transfer-steps'},t('tb.redeal.steps')));
}
const observers=new WeakMap<object,ResizeObserver>();
export function renderTb(v:TbView,ui:MatchUi):{main:Child;side?:Child} {
  const L=ui.local as Local;npcStep(v,ui,L);
  const root=h('div',{class:'tb-root'}),stage=h('div',{class:'tb-stage'});
  const me=v.me;
  const other=v.players.filter(p=>p!==me),topCount=3,seating=[...other.slice(0,3),other[3],me,other[4]].filter((p):p is CharId=>!!p);
  const xs=[50,350,650,58,290,702];
  const selected=selection(v,L);
  const speech=lastSpeech(v,L);
  const focus=v.question?{to:v.question.to,index:v.question.index}:selected;
  const select=(to:CharId,index:number)=>{if(!['consult','cut'].includes(v.phase)||v.phase==='cut'&&v.holder!==me||to===me||opened(v,to,index))return;L.selected={to,index};L.muteSpeech=v.lines.at(-1)?.id;Sound.se('select');ui.rerender();};
  const table=h('div',{class:'tb-table'},tbImage('tb_table_screen'));
  const seats=seating.map((p,i)=>{
    const front=i>=topCount,claim=v.claims[p],isSpeaking=speech?.who===p;
    const person=button([face(p,'tb-face'),h('div',null,h('b',null,ui.name(p)),h('small',null,claim?t('tb.claim.short',{n:claim.gems,b:t(claim.bomb?'tb.have':'tb.none')}):t('tb.claim.waiting')))],()=>{if(p===me){L.private=true;ui.rerender();}else if(v.phase==='consult'){L.selected={to:p,index:0};ui.rerender();}},{cls:`tb-person ${v.holder===p?'holder':''} ${isSpeaking?'speaking':''}`});
    const cards=h('div',{class:'tb-hand'},Array.from({length:v.hand.length||TB_CONF.approved.cards},(_,j)=>{
      const o=v.openings.find(o=>o.game===v.game&&o.round===v.round&&o.owner===p&&o.index===j);
      return button([tbCard(o?.kind??null,focus?.to===p&&focus.index===j),h('span',{class:'tb-box-number'},j+1)],()=>select(p,j),{disabled:!!o||!['consult','cut'].includes(v.phase)||v.phase==='cut'&&v.holder!==me||p===me,cls:`tb-box${focus?.to===p&&focus.index===j?' targeted':''}`,title:t('tb.box.label',{name:ui.name(p),n:j+1})});
    }));
    return h('div',{class:`tb-seat ${front?'front':''} ${p===me?'self':''}`,'data-owner':p,style:`left:${xs[i]}px;top:${front?(p===me?352:400):10}px`},person,cards,v.holder===p?h('div',{class:'tb-key'},tbImage('tb_key'),h('small',null,t('tb.holder'))):null);
  });
  stage.append(table,...seats);
  stage.append(h('div',{class:'tb-center'},h('div',{class:'tb-progress'},Array.from({length:v.players.length},(_,i)=>tbImage(i<v.gems?'tb_gem_on':'tb_gem_off'))),h('b',null,t('tb.progress',{n:v.gems,max:v.players.length})),h('p',null,t('tb.opened',{n:v.cutsInRound,max:v.players.length}))));
  stage.append(h('div',{class:'tb-private-tag'},h('b',null,t('tb.private')),h('span',null,v.role?roleName(v.role):''),command(t('tb.private.see'),()=>{L.private=true;ui.rerender();})));
  const side=h('aside',{class:'tb-side'});
  const controls=h('div',{class:'tb-controls'});
  if(v.phase==='done')side.append(h('h3',null,t('tb.final')),rankRows(v,ui));
  else if(v.question?.to===me&&v.question.answer===undefined)side.append(replyControls(v,ui));
  else if(selected){
    side.append(h('h3',null,t('tb.selected',{name:ui.name(selected.to),n:selected.index+1})));
    controls.append(command(t('tb.ask'),()=>ui.submit({t:'ask',...selected}),!!v.question&&v.question.answer===undefined));
    if(canOpen(v,L)){const rb=redButton(t('tb.open'),{size:108,cls:'tb-open'});rb.el.addEventListener('click',()=>{if(!canOpen(TB.view(ui.slot.state as TbState,me!),L))return;Sound.se('card');ui.submit({t:'open',...selected});});controls.append(rb.el);}
    side.append(talkCmdRow(controls,closeX(t('common.cancel'),()=>{L.selected=undefined;L.muteSpeech=speech?.id;ui.rerender();},'tb-command-x')));
  }else{
    side.append(h('h3',null,t(`tb.stage.${v.phase}`,{g:v.game+1,r:v.round+1})),h('p',null,t(v.phase==='cut'?(v.holder===me?'tb.choose':'tb.otherTurn'):'tb.stage.help',{name:ui.name(v.holder)})));
    if(v.phase==='consult')side.append(command(t('tb.consult.done'),()=>ui.submit({t:'ready'})));
    if(['preference','role','layout','claim','result'].includes(v.phase))side.append(command(t('tb.panel.reopen'),()=>{L.modalClosed=false;ui.rerender();}));
    if(v.phase==='consult'||v.phase==='cut')side.append(command(t('tb.call'),()=>ui.submit({t:'call',to:me!,call:'openMe'})));
  }
  const recent=v.lines.at(-1);if(recent)side.prepend(button([h('small',null,ui.name(recent.who)),h('p',null,tbLineText(ui,recent)),h('small',null,t('tb.chat.tap'))],()=>{L.chat=true;ui.rerender();},{cls:'tb-last-line'}));
  side.append(command(t('tb.history'),()=>{L.chat=true;ui.rerender();}));
  if(ui.hallBack)side.append(command(t('tb.backHall'),()=>ui.hallBack?.()));
  stage.append(side);
  if(speech){const i=seating.indexOf(speech.who);if(i>=0)stage.append(h('div',{class:`tb-speech ${i<topCount?'upper':''}`,style:`left:${Math.min(680,Math.max(30,xs[i]-16))}px;top:236px`},h('b',null,face(speech.who),ui.name(speech.who)),h('p',null,tbLineText(ui,speech)),closeX(t('common.close'),()=>{L.muteSpeech=speech.id;ui.rerender();},'tb-speech-x')));}
  const fx=reveal(v,ui);
  if(!L.modalClosed&&['preference','role','layout','claim','result'].includes(v.phase)&&me&&TB.pending(ui.slot.state as TbState).includes(me))stage.append(modal(t(`tb.stage.${v.phase}`,{g:v.game+1,r:v.round+1}),phaseBody(v,ui,L),()=>{L.modalClosed=true;ui.rerender();}));
  if(L.private)stage.append(modal(t('tb.private'),h('div',{class:'tb-private-inline'},v.hand.map((c,i)=>h('div',null,h('b',null,t('tb.number',{n:i+1})),tbCard(c.kind)))),()=>{L.private=false;ui.rerender();}));
  if(L.chat)stage.append(lineView(v,ui,L));
  const redeal=roundTransfer(v,ui);if(redeal)stage.append(redeal);
  if(fx)stage.append(fx);
  root.append(stage);
  const fit=()=>{if(!root.isConnected)return;const scale=Math.min(root.clientWidth/1240,root.clientHeight/574);stage.style.transform=`scale(${scale})`;stage.style.left=`${Math.max(0,(root.clientWidth-1240*scale)/2)}px`;};
  const previous=observers.get(ui.slot);previous?.disconnect();
  requestAnimationFrame(fit);const observer=new ResizeObserver(()=>{if(!root.isConnected){observer.disconnect();return;}fit();});observers.set(ui.slot,observer);requestAnimationFrame(()=>{if(root.isConnected)observer.observe(root);});
  return {main:root};
}
