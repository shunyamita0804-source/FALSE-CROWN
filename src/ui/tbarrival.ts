/** DAY7：既存スクリーンの拡大 → 共通スライド → 卓の搬入 → 歩いて着席。 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import type { NpcId } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { tn } from '../npc/speech';
import { requestRender } from '../display/renderGate';
import { setMatchFurniture } from '../world/furniture';
import { TB_TABLE as rect, installTbSeats } from '../matches/tb_table';
import { reserveSeat, seatTile, sitDown, standAll } from '../world/seats';
import { moveActor, setPathTo, speedOf } from '../world/sim';
import { releaseZoom, screenZoom } from './asmbrief';
import { fade, h, toast } from './dom';
import { runHall, type HallHooks } from './hall';
import { canvasImage, releaseCanvasImages, setWorldCanvas } from './worldcanvas';
import { setScreenProvider } from './worldscreen';
import { tbUrl } from './games/tb';

installTbSeats();
const frames=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function carryTable():Promise<void>{
  const start=performance.now();canvasImage(tbUrl('tb_table_hall'));
  setWorldCanvas('tb-carry',{room:'main_arena',rect:{x:rect.x-800,y:rect.y,w:rect.w+800,h:rect.h},base:{w:rect.w+800,h:rect.h},depth:841,interval:16,get:()=>{
    const progress=Math.min(1,(performance.now()-start)/1500),x=800*(1-Math.pow(1-progress,3));
    return {key:`tb-carry:${Math.round(progress*100)}`,draw:g=>{const image=canvasImage(tbUrl('tb_table_hall'));if(image)g.drawImage(image,x,0,rect.w,rect.h);}};
  }});
  toast(t('tb.arr.carry'),'info',1800);await wait(1600);
  await fade(true,100);setWorldCanvas('tb-carry',null);setMatchFurniture('tb');G.fieldVisible=false;requestRender(3);await frames();G.fieldVisible=true;requestRender(3);await frames();await fade(false,150);releaseCanvasImages(u=>u.includes('/ui/tb/'));requestRender();
}
export async function tbBriefing(slot:MatchSlot):Promise<void>{
 const g=G.state!,key=`tbSeated:${g.day}`;
 if(g.flags[key]){setMatchFurniture('tb');return;}
 G.fieldVisible=true;G.camFocus={x:8,y:4};setMatchFurniture(null);standAll(g,'main_arena');
 const labels={order:t('tb.arr.zoom',{day:g.day}),sub:t('tb.arr.sub',{n:slot.players.length})};
 setScreenProvider('main_arena',()=>({key:'tb-brief',build:()=>h('div',{class:'ark-screen-preview'},h('small',null,labels.order),h('h1',null,'TRAP BOX'),h('b',{class:'ark2-kana'},t('eng.tb.name')),h('p',null,t('tb.arr.tag')))}));
 try{await wait(700);await screenZoom('TRAP BOX','in',labels);releaseZoom();await G.ui.rulesScreen('tb',{prison:false});await screenZoom('TRAP BOX','out',labels);}
 finally{G.camFocus=null;setScreenProvider('main_arena',null);}
 standAll(g,'main_arena');for(const p of slot.players){const a=g.actors[p];a.goal=undefined;a.route=[];a.path=[];a.step=undefined;}
 G.fieldVisible=true;await carryTable();toast(t('tb.arr.host'),'info',4200);
 let seatingRequested=false;
 const parked=new Set<NpcId>();const mine=()=>reserveSeat(g,'hero','main_arena',{id:'tb_seat_4'});
 mine();
 const near=()=>{const a=g.actors.hero,s=mine();if(!s||a.pos.room!=='main_arena')return false;const p=seatTile(s);return Math.abs(a.pos.x-p.x)+Math.abs(a.pos.y-p.y)<=1&&!a.step;};
 const hooks:HallHooks={title:()=>t('tb.arr.title'),timeText:()=>'',noReady:true,ready:()=>{},screenHidden:()=>true,approach:()=>null,talk:()=>[],greet:npc=>({text:tn(getLang()==='ja'&&npc==='npc_19_celine'?`tb.before#hero${g.hero.gender==='m'?'M':'F'}`:'tb.before',npc)}),notes:()=>[t('tb.arr.prompt')],door:()=>false,
 fieldAct:()=>near()?{act:t('tb.arr.sit'),prompt:t('tb.arr.prompt'),run:()=>{seatingRequested=true;const s=mine()!,a=g.actors.hero,p=seatTile(s);if(a.pos.x!==p.x||a.pos.y!==p.y)setPathTo(g,a,p.x,p.y);}}:null,
 move(dt){if(seatingRequested&&sitDown(g,'hero')){g.flags[key]=true;save();}for(const [i,id] of slot.players.filter((p):p is NpcId=>p!=='hero').entries()){
   const a=g.actors[id];if(a.seat)continue;const seat=reserveSeat(g,id,'main_arena',{id:`tb_seat_${[0,1,2,3,5][i]}`});if(!seat)continue;
   if(!parked.has(id)){a.goal=undefined;a.route=[];a.path=[];a.step=undefined;const p=seatTile(seat);if(setPathTo(g,a,p.x,p.y))parked.add(id);}
   moveActor(g,a,dt,speedOf(id));if(!a.step&&!a.path.length)sitDown(g,id);
 }},};
 await runHall(slot,hooks,{left:()=>1,total:1,over:()=>!!g.flags[key],screen:async()=>{}});
}
