import { t } from '../i18n/i18n';
import { Sound } from '../audio/audio';
import { button, h } from './dom';
import { card, col, row, arrow, titleCard } from './slidekit';
import { focus, type VoicedGuide } from './voicetut';
import { tbCard, tbImage } from './games/tb';
import { redButton } from './redbtn';

const cardExample=(kind:'gem'|'bomb'|'empty'|null,label:string)=>card('',undefined,h('div',{style:'width:95px;height:131px'},tbCard(kind)),h('b',null,label));
export function tbVoiced():VoicedGuide {
 const ids=['title','roles','cards','layout','key','talk','rounds','points','medal','practice'];
 return {name:t('eng.tb.name'),plainHead:true,bg:'tb',steps:ids.map(id=>({id,title:t(`sl.tb.${id}.t`),text:t(`sl.tb.${id}.v`),build:()=>{
  if(id==='title')return {el:h('div',{class:'tb-tutorial'},titleCard(t('eng.tb.name'),'TRAP BOX',undefined,'tb'))};
  if(id==='practice'){
   let picked=false,asked=false,finished=false,done!:()=>void;const task=new Promise<void>(r=>done=r);
   const box=button(tbCard(null),()=>{if(finished)return;picked=true;box.replaceChildren(tbCard(null,true));ask.disabled=false;msg.textContent=t('tb.practice.ask');Sound.se('select');},{cls:'tb-practice-card'});
   const msg=h('p',null,t('tb.practice.pick')),answer=h('div',{class:'tb-practice-answer'});
   const ask=button(t('tb.ask'),()=>{asked=true;answer.textContent=t('tb.practice.answer');go.el.hidden=false;msg.textContent=t('tb.practice.open');Sound.se('notice');},{disabled:true});
   const go=redButton(t('tb.open'),{size:96});go.el.hidden=true;
   go.el.addEventListener('click',()=>{if(!picked||!asked||finished)return;finished=true;box.replaceChildren(tbCard('gem'));ask.disabled=true;go.el.hidden=true;msg.textContent=t('tb.practice.ok');Sound.se('confirm');setTimeout(done,900);});
   return {el:col('tb-practice tb-tutorial',row('',box,col('',ask,answer,go.el)),msg),task,final:true,prompt:t('tb.practice.pick')};
  }
  let el:HTMLElement;
  if(id==='roles')el=col('',row('',card('ok','explorer',h('div',{style:'width:128px;height:170px'},tbImage('tb_role_explorer')),h('b',null,t('tb.role.explorer')),h('small',null,t('tb.goal.explorer'))),card('ng','saboteur',h('div',{style:'width:128px;height:170px'},tbImage('tb_role_saboteur')),h('b',null,t('tb.role.saboteur')),h('small',null,t('tb.goal.saboteur')))),h('b',null,t('tb.slide.roles')));
  else if(id==='cards')el=row('',cardExample('gem',t('tb.kind.gem')+' ×6'),cardExample('bomb',t('tb.kind.bomb')+' ×1'),cardExample('empty',t('tb.kind.empty')+' ×23'));
  else if(id==='layout')el=col('',row('',...(['gem','empty','bomb','empty','gem'] as const).map((k,i)=>cardExample(k,String(i+1)))),row('',card('gold',undefined,t('tb.slide.remember')),card('',undefined,t('tb.slide.claim'))));
  else if(id==='key')el=col('',row('',h('div',{style:'width:100px;height:50px'},tbImage('tb_key')),arrow(),cardExample(null,t('tb.selected',{name:t('cin.me'),n:2})),arrow(),h('div',{class:'tb-practice-red'},redButton(t('tb.open'),{size:90}).el)),card('gold',undefined,t('tb.slide.pass')));
  else if(id==='talk')el=col('',row('',cardExample(null,t('tb.ask')),arrow(),card('gold','answer',h('b',null,t('tb.practice.answer')))),card('',undefined,t('tb.slide.public')));
  else if(id==='rounds')el=col('',row('',...['5','4','3','2'].flatMap((n,i)=>[i?arrow():null,card('gold',`round${i}`,h('div',{style:'width:66px;height:91px'},tbCard(null)),h('b',null,n))])),h('b',null,t('tb.slide.rounds')),card('',undefined,t('tb.slide.limit')));
  else if(id==='points')el=col('',card('gold',undefined,h('b',null,t('tb.slide.points'))),row('',cardExample('gem',t('tb.slide.gem')),cardExample('bomb',t('tb.slide.bomb')),cardExample('empty',t('tb.slide.empty'))));
  else el=col('',row('',card('ok',undefined,t('tb.role.explorer')),card('ng',undefined,t('tb.role.saboteur'))),card('gold',undefined,h('b',null,t('tb.slide.cost'))));
  el.classList.add('tb-tutorial');
  return {el,cues:[{at:.1,run:()=>focus(el,'.cer-box','cgv-hl')}]};
 } }))};
}
