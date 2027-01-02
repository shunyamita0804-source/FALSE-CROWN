/** DAY7：既存スクリーンの拡大 → 共通スライド → 暗転して卓を設置 → 近づいて開始。 */
import { G, save } from '../app/game';
import type { MatchSlot } from '../core/types';
import type { NpcId } from '../data/characters';
import { getLang, t } from '../i18n/i18n';
import { sayHost } from '../audio/hostVoice';
import { tn } from '../npc/speech';
import { requestRender } from '../display/renderGate';
import { setMatchFurniture } from '../world/furniture';
import { TB_STANDS, tbCanStart, clearTbSideTables } from '../matches/tb_table';
import { standAll } from '../world/seats';
import { moveActor, setPathTo, speedOf } from '../world/sim';
import { mainScreenPreview, mainZoomLabels, releaseZoom, screenZoom } from './asmbrief';
import { clearToasts, fade, toast } from './dom';
import { runHall, type HallHooks } from './hall';
import { setScreenProvider } from './worldscreen';

const frames=()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve())));
const wait=(ms:number)=>new Promise<void>(r=>setTimeout(r,ms));
async function prepareTable():Promise<void>{
 await fade(true,200);G.fieldVisible=false;requestRender(3);await frames();
 setMatchFurniture('tb');G.fieldVisible=true;requestRender(3);await frames();await fade(false,200);
}
export async function tbBriefing(slot:MatchSlot):Promise<void>{
 const g=G.state!,key=`tbSeated:${g.day}`;
 if(g.flags[key]){setMatchFurniture('tb');return;}
 G.fieldVisible=true;G.camFocus={x:8,y:4};setMatchFurniture(null);standAll(g,'main_arena');
 const labels=mainZoomLabels(g.day, 'tb'),name=t('eng.tb.name');
 setScreenProvider('main_arena',()=>({key:'tb-brief',build:()=>mainScreenPreview(name,labels,t('tb.arr.tag'))}));
 try{await wait(700);await screenZoom(name,'in',labels);releaseZoom();await G.ui.rulesScreen('tb',{prison:false});await screenZoom(name,'out',labels);}
 finally{G.camFocus=null;setScreenProvider('main_arena',null);}
 standAll(g,'main_arena');for(const p of slot.players){const a=g.actors[p];a.goal=undefined;a.route=[];a.path=[];a.step=undefined;}
 G.gather=null;G.heroBusy=false;
 const restoreTables=clearTbSideTables();
 await prepareTable();sayHost(t('tb.arr.host')); toast(t('tb.arr.host'),'info',4200);
 const parked=new Set<NpcId>();
 const begin=()=>{if(!tbCanStart(g))return;clearToasts();g.flags[key]=true;save();};
 const hooks:HallHooks={title:()=>t('tb.arr.title'),timeText:()=>'',noReady:true,ready:()=>{},screenHidden:()=>true,approach:()=>null,talk:()=>[],
 greet:npc=>({text:tn(getLang()==='ja'&&npc==='npc_19_celine'?`tb.before#hero${g.hero.gender==='m'?'M':'F'}`:'tb.before',npc)}),
 notes:()=>[t('tb.arr.prompt')],door:()=>false,
 // 案内は一度きりの帯だけだと、消えた後に何をすればいいか分からない（2026-12-21 DAY7）。卓に着くまで出しておく
 urge:()=>tbCanStart(g)?null:t('tb.arr.prompt'),
 fieldAct:()=>tbCanStart(g)?{act:t('tb.arr.sit'),prompt:t('tb.arr.prompt'),run:begin}:null,
 extras:[{label:t('tb.arr.sit'),run:async()=>begin(),show:()=>tbCanStart(g),cls:'tb-start-match'}],
 move(dt){for(const [i,id] of slot.players.filter((p):p is NpcId=>p!=='hero').entries()){
   const a=g.actors[id],spot=TB_STANDS[[0,1,2,3,5][i]];if(!spot)continue;
   if(!parked.has(id)){a.goal=undefined;a.route=[];a.path=[];a.step=undefined;if(setPathTo(g,a,spot.x,spot.y))parked.add(id);}
   moveActor(g,a,dt,speedOf(id));if(!a.step&&!a.path.length)a.pos.dir=spot.dir;
 }},finish:restoreTables};
 await runHall(slot,hooks,{left:()=>1,total:1,over:()=>!!g.flags[key],screen:async()=>{}});
}
