/** Production ARK backgrounds: exact floor topology, textured cutaway walls, streamed tiles. */
import {ARK_ROOM_FLOORS,arkTerrain} from '../../matches/ark_terrain';
import contract from '../../../resources/ark_1209/room_contract.json';
import {ARK2_AREAS,ARK2_SIZE,ARK2_ROOM,ARK2_ROOM_BOUNDARIES,ark2Ground,ark2InPolygon} from '../../matches/ark_deduction_layout';
import type {Ark2State} from '../../matches/ark_deduction';
import {canvasImage,setWorldCanvas,type WorldCanvasDef} from '../worldcanvas';
import {ARK_ROOM_ART,ARK_WALL,ARK_LANE_FEET,arkPaintedOver,arkPaintedWall,arkWallPlan} from './arkwallplan';

const url=(f:string)=>`${import.meta.env.BASE_URL}assets/ui/ark/${f}.webp`;
const TILE=64,CHUNK=512;
/** 廊下の床の絵（4×4 の石の板）を何 px に敷くか。板 1 枚＝2 マス */
const FLOOR_TILE=512;
/** back：部屋の絵に描いてある奥の壁の下の線（見えない線として視界・当たりには使うが、壁の絵は重ねない。2026-12-16 本人「壁が重なってる」） */
export type ArkWallEdge={x:number;y:number;length:number;vertical:boolean;stone:boolean;partition?:boolean;back?:boolean;endX?:number;endY?:number};
let edgeCache:ArkWallEdge[]|undefined;
/** The same floor union used by walking cuts every opening, including T intersections. */
export function arkArchitectureEdges():ArkWallEdge[]{
 if(edgeCache)return edgeCache;
 const edges:ArkWallEdge[]=[];
 for(let y=0;y<ARK2_SIZE.h;y++)for(let x=0;x<ARK2_SIZE.w;x++){
  if(!ark2Ground({x,y}))continue;
  const area=ARK2_AREAS.find(a=>ark2InPolygon({x,y},a.polygon));
  const stone=!!area&&['garden','medical','lab','storage'].includes(area.id);
  for(const [dx,dy] of [[0,-1],[0,1],[-1,0],[1,0]]){
   if(ark2Ground({x:x+dx,y:y+dy}))continue;
   // 上の線（床の上が壁）で、その上のマスが部屋の絵の奥の壁なら、作った壁は描かない
   const back=dy<0&&arkPaintedWall(x,y-1);
   edges.push({x:(x+(dx>0?1:0))*TILE,y:(y+(dy>0?1:0))*TILE,length:TILE,vertical:dx!==0,stone,back});
  }
 }
 // Trace sloping room silhouettes from the delivered floor, rather than drawing tile-sized stairs.
 const diagonal:ArkWallEdge[]=[];
 for(const [id,poly] of Object.entries(ARK_ROOM_FLOORS)){
  const c=contract[id as keyof typeof contract];
  for(let i=0;i<poly.length;i++){
   const a=poly[i],b=poly[(i+1)%poly.length];if(a[0]===b[0]||a[1]===b[1])continue;
   const x=a[0]+c.world_origin_px[0],y=a[1]+c.world_origin_px[1]-22,dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy),nx=-dy/length,ny=dx/length;
   let begin:number|undefined;
   const count=Math.ceil(length/16);
   const flush=(end:number)=>{if(begin===undefined)return;const sx=x+dx*begin,sy=y+dy*begin,ex=x+dx*end,ey=y+dy*end;diagonal.push({back:arkPaintedWall(Math.floor((sx+ex)/128),Math.floor((sy+ey)/128)-1),x:sx,y:sy,endX:ex,endY:ey,length:Math.hypot(ex-sx,ey-sy),vertical:false,stone:['garden','medical','lab','storage'].includes(id)});begin=undefined;};
   for(let j=0;j<count;j++){
    const t=(j+.5)/count,px=x+dx*t,py=y+dy*t;
    const ground=(sign:number)=>ark2Ground({x:(px+nx*sign*20)/64-.5,y:(py+ny*sign*20)/64-.5});
    if(ground(1)!==ground(-1)){if(begin===undefined)begin=j/count;}else flush(j/count);
   }flush(1);
  }
 }
 const onSlope=(e:ArkWallEdge)=>diagonal.some(d=>{
  const x=e.x+(e.vertical?0:e.length/2),y=e.y+(e.vertical?e.length/2:0),dx=d.endX!-d.x,dy=d.endY!-d.y;
  const t=((x-d.x)*dx+(y-d.y)*dy)/(dx*dx+dy*dy);
  return t>0&&t<1&&Math.hypot(x-(d.x+dx*t),y-(d.y+dy*t))<46;
 });
 for(let i=edges.length-1;i>=0;i--)if(onSlope(edges[i]))edges.splice(i,1);
 for(const e of ARK2_ROOM_BOUNDARIES.filter(e=>!e.opening))edges.push({...e,stone:['garden','medical','lab','storage'].includes(e.room),partition:true});
 // Merge collinear neighbours: panel profiles stay continuous rather than repeating every tile.
 const groups=new Map<string,ArkWallEdge[]>();
 for(const e of edges){const k=`${e.vertical}:${e.vertical?e.x:e.y}:${e.stone}:${!!e.partition}:${!!e.back}`;const g=groups.get(k)??[];g.push(e);groups.set(k,g);}
 const out:ArkWallEdge[]=[];
 for(const g of groups.values()){
  g.sort((a,b)=>a.vertical?a.y-b.y:a.x-b.x);
  for(const e of g){const last=out.at(-1);if(last&&last.vertical===e.vertical&&last.stone===e.stone&&last.partition===e.partition&&last.back===e.back&&(e.vertical?last.x===e.x&&last.y+last.length===e.y:last.y===e.y&&last.x+last.length===e.x))last.length+=e.length;else out.push({...e});}
 }
 return edgeCache=[...out,...diagonal];
}
/** PANDEMIC ARK 新は部屋ごとの扉の絵（敷居・閉じた扉・ランプ）を自分で描くので、ここの敷居を隠す（2026-12-13） */
let hideDoorJambs=false;
export const setArkDoorJambsHidden=(v:boolean)=>{hideDoorJambs=v;};
export function installArkArchitecture(s:Ark2State):()=>void{
 const ids:string[]=[];const put=(id:string,d:WorldCanvasDef)=>{ids.push(id);setWorldCanvas(id,d);};
 const near=(x:number,y:number,w:number,h:number)=>{
  const p=s.p.hero?.pos;if(!p)return false;
  return Math.abs(x+w/2-(p.x+.5)*TILE)<w/2+1200&&Math.abs(y+h/2-(p.y+.5)*TILE)<h/2+900;
 };
 // Static images only load in/near the visible region. No full 5440x8128 GPU texture.
 for(let y=0;y<ARK2_SIZE.h*TILE;y+=CHUNK)for(let x=0;x<ARK2_SIZE.w*TILE;x+=CHUNK){
  const w=Math.min(CHUNK,ARK2_SIZE.w*TILE-x)+2,h=Math.min(CHUNK,ARK2_SIZE.h*TILE-y)+2,ox=x-1,oy=y-1;
  put(`ark_arch_floor_${x}_${y}`,{room:ARK2_ROOM,rect:{x:ox,y:oy,w,h},base:{w:w/2,h:h/2},depth:.51,get:()=>!near(x,y,w,h)?null:{key:'official-v2-bleed',draw(g){
   // One-pixel bleed avoids GPU sampling cracks between adjacent texture tiles.
   g.save();g.scale(.5,.5);g.translate(-ox,-oy);g.fillStyle='#11151b';g.fillRect(ox,oy,w,h);
   for(const a of ARK2_AREAS){const c=contract[a.id as keyof typeof contract],[ax,ay]=c.world_origin_px;if(ax>x+w||ay>y+h||ax+c.width<x||ay+c.height<y)continue;
    const im=canvasImage(url(`ark_bg_${a.id}_floor_back`));if(!im)continue;
    g.save();g.beginPath();ARK_ROOM_ART[a.id as keyof typeof contract].forEach(([px,py],i)=>i?g.lineTo(px,py):g.moveTo(px,py));g.closePath();g.clip();g.drawImage(im,ax,ay,c.width,c.height);g.restore();
   }
   // 廊下と、奥の壁を切り抜いて下りる通路に石の板を敷く（部屋の床は部屋の絵のまま。斜めの壁の外へ階段状に出さない）
   const floor=canvasImage(url('ark_corridor_floor_tile'));if(floor){
    g.beginPath();
    for(let yy=Math.floor(oy/TILE);yy<Math.ceil((oy+h)/TILE);yy++)for(let xx=Math.floor(ox/TILE);xx<Math.ceil((ox+w)/TILE);xx++)
     if(ark2Ground({x:xx,y:yy})&&arkTerrain({x:xx,y:yy})!=='floor'&&!arkPaintedOver(xx,yy))g.rect(xx*TILE,yy*TILE,TILE,TILE);
    // 奥の壁を切り抜いた通路は、絵の床が始まる所まで敷く（腰板の切れはしが通路の前に残らないように）
    for(const [x0,y0,x1,y1] of ARK_LANE_FEET)g.rect(x0,y0,x1-x0,y1-y0);
    g.clip();
    for(let yy=Math.floor(oy/FLOOR_TILE)*FLOOR_TILE;yy<oy+h;yy+=FLOOR_TILE)for(let xx=Math.floor(ox/FLOOR_TILE)*FLOOR_TILE;xx<ox+w;xx+=FLOOR_TILE)g.drawImage(floor,xx,yy,FLOOR_TILE,FLOOR_TILE);
   }
   g.restore();
  }}});
 }
 const {cap:CAP,face:FACE,post:POST,postFace:PF}=ARK_WALL,HALF=CAP/2,WOOD='ark_wall_material_wood',GOLD='#c49c56';
 const wall=(id:string,rect:{x:number;y:number;w:number;h:number},depth:number,draw:(g:CanvasRenderingContext2D,im:HTMLImageElement)=>void)=>
  put(id,{room:ARK2_ROOM,rect,base:{w:rect.w*2,h:rect.h*2},depth,get:()=>!near(rect.x,rect.y,rect.w,rect.h)?null:{key:'timber-v2',draw(g){
   const im=canvasImage(url(WOOD));if(!im)return;
   g.save();g.imageSmoothingQuality='high';g.scale(2,2);g.translate(-rect.x,-rect.y);draw(g,im);g.restore();
  }}});
 /** 上の板：木目は壁の長さの向き。w＝長さ。両わきに金の細い線 */
 const plank=(g:CanvasRenderingContext2D,im:HTMLImageElement,w:number)=>{
  for(let x=0;x<w;x+=640){const pw=Math.min(640,w-x);g.drawImage(im,700,215,1250*pw/640,40,x,-HALF,pw+.5,CAP);}
  g.fillStyle=GOLD;g.fillRect(0,-HALF,w,1);g.fillRect(0,HALF-1,w,1);
 };
 /** 前の面：羽目板を長さに合わせて等分（途中で切れない） */
 const panels=(g:CanvasRenderingContext2D,im:HTMLImageElement,x:number,y:number,w:number,tall:number=FACE)=>{
  const n=Math.max(1,Math.round(w/102));for(let i=0;i<n;i++)g.drawImage(im,580,262,930,328,x+w*i/n,y,w/n+.5,tall);
 };
 const plan=arkWallPlan();
 for(const [i,r] of plan.runs.entries()){
  const id=`ark_arch_wall_${i}`;
  if(r.kind==='rail'){
   wall(id,{x:r.x1,y:r.y1-HALF-FACE,w:r.x2-r.x1,h:CAP+8},r.y1-FACE-1,(g,im)=>{
    g.fillStyle='#00000059';g.fillRect(r.x1,r.y1+HALF-FACE,r.x2-r.x1,6);g.translate(r.x1,r.y1-FACE);plank(g,im,r.x2-r.x1);});
  }else if(r.kind==='h'){
   const F=FACE+(r.rise??0);
   wall(id,{x:r.x1,y:r.y1-HALF-F,w:r.x2-r.x1,h:CAP+F+8},r.y1+.1,(g,im)=>{
    const w=r.x2-r.x1,shade=g.createLinearGradient(0,r.y1+HALF,0,r.y1+HALF+8);shade.addColorStop(0,'#00000066');shade.addColorStop(1,'#0000');
    g.fillStyle=shade;g.fillRect(r.x1,r.y1+HALF,w,8);panels(g,im,r.x1,r.y1+HALF-F,w,F);
    g.fillStyle='#00000059';g.fillRect(r.x1,r.y1+HALF-F,w,3);g.translate(r.x1,r.y1-F);plank(g,im,w);});
  }else if(r.kind==='v'){
   const top=r.fromPost?r.y1+POST/2:r.y1-FACE,len=r.y2-FACE-top;if(len<=0)continue;
   wall(id,{x:r.x1-HALF,y:top,w:CAP+8,h:len},(r.y1+r.y2)/2+.1,(g,im)=>{
    const shade=g.createLinearGradient(r.x1+HALF,0,r.x1+HALF+8,0);shade.addColorStop(0,'#00000059');shade.addColorStop(1,'#0000');
    g.fillStyle=shade;g.fillRect(r.x1+HALF,top,8,len);g.translate(r.x1,r.y2-FACE);g.rotate(-Math.PI/2);plank(g,im,len);});
  }else{
   const top=Math.min(r.y1,r.y2);
   wall(id,{x:r.x1,y:top-HALF-FACE-4,w:r.x2-r.x1,h:Math.abs(r.y2-r.y1)+CAP+FACE+8},(r.y1+r.y2)/2+.1,(g,im)=>{
    const dx=r.x2-r.x1,dy=r.y2-r.y1,len=Math.hypot(dx,dy);
    g.save();g.transform(1,dy/dx,0,1,r.x1,r.y1);panels(g,im,0,HALF-FACE,dx);g.fillStyle='#00000059';g.fillRect(0,HALF-FACE,dx,5);g.restore();
    g.translate(r.x1,r.y1-FACE);g.rotate(Math.atan2(dy,dx));plank(g,im,len);});
  }
 }
 // つなぎ目の柱：真上から見て四角なので、どの向きの壁が来ても同じ形で受けられる
 const H=POST/2;
 for(const [i,p] of plan.posts.entries()){
  const PF=ARK_WALL.postFace+(p.rise??0);
  wall(`ark_arch_post_${i}`,{x:p.x-H-1,y:p.y-(p.cap?FACE+H:H+PF)-1,w:POST+8,h:(p.cap?POST:POST+PF)+6},p.y+(p.cap?600:.25),(g,im)=>{
   const x=p.x-H,y=p.y-(p.cap?FACE+H:H+PF);
   if(!p.cap){
    g.fillStyle='#00000059';g.fillRect(p.x+H,p.y+H-PF+6,5,PF-6);g.fillRect(x+3,p.y+H,POST,4);
    g.drawImage(im,556,262,106,250,x,p.y+H-PF,POST,PF);g.fillStyle='#3c2012';g.fillRect(x,p.y+H-5,POST,5);
    g.fillStyle='#321a0e';g.fillRect(x,p.y+H-PF,1,PF);g.fillRect(p.x+H-1,p.y+H-PF,1,PF);g.fillStyle='#00000066';g.fillRect(x,p.y+H-PF,POST,3);
   }
   g.drawImage(im,900,215,100,40,x,y,POST,POST);
   g.strokeStyle='#cea65c';g.lineWidth=1.5;g.strokeRect(x+.75,y+.75,POST-1.5,POST-1.5);
   g.strokeStyle='#784e24';g.lineWidth=1;g.strokeRect(x+6.5,y+6.5,POST-13,POST-13);
   g.fillStyle='#182642';g.strokeStyle='#cea65c';g.lineWidth=1.2;g.beginPath();
   const cx=p.x,cy=y+H;g.moveTo(cx,cy-7);g.lineTo(cx+7,cy);g.lineTo(cx,cy+7);g.lineTo(cx-7,cy);g.closePath();g.fill();g.stroke();
  });
 }
 // 戸口の敷居（旧版の ARK だけ。わきの柱は上の共通の柱が受ける。追いかけっこ版は部屋ごとの敷居の絵を自分で描く）
 const doors=new Map<string,typeof ARK2_ROOM_BOUNDARIES>();
 for(const e of ARK2_ROOM_BOUNDARIES.filter(e=>e.opening)){
  const key=`${e.room}:${e.vertical}:${e.vertical?e.x:e.y}`,list=doors.get(key)??[];list.push(e);doors.set(key,list);
 }
 for(const [key,list] of doors){
  list.sort((a,b)=>a.vertical?a.y-b.y:a.x-b.x);
  const runs:typeof list[]=[];for(const e of list){const r=runs.at(-1),last=r?.at(-1);if(last&&(e.vertical?last.y+64===e.y:last.x+64===e.x))r!.push(e);else runs.push([e]);}
  for(const [i,run] of runs.entries()){
   const a=run[0],length=run.length*64;
   const rect=a.vertical?{x:a.x-4,y:a.y+POST/2,w:8,h:length-POST/2-H-PF}:{x:a.x+H,y:a.y-4,w:length-POST,h:8};
   put(`ark_arch_door_${key}_${i}`,{room:ARK2_ROOM,rect,base:{w:rect.w,h:rect.h},depth:.6,get:()=>hideDoorJambs||!near(rect.x,rect.y,rect.w,rect.h)?null:{key:'door-sill-v2',draw(g,w,h){g.fillStyle='#b99a59aa';g.fillRect(0,0,w,h);}}});
  }
 }
 return()=>ids.forEach(id=>setWorldCanvas(id,null));
}
