/** Production ARK backgrounds: exact floor topology, textured cutaway walls, streamed tiles. */
import {ARK_ENTRY_LANES,ARK_ROOM_FLOORS,arkTerrain} from '../../matches/ark_terrain';
import contract from '../../../resources/ark_1209/room_contract.json';
import {ARK2_AREAS,ARK2_SIZE,ARK2_ROOM,ARK2_ROOM_BOUNDARIES,ark2Ground,ark2InPolygon} from '../../matches/ark_deduction_layout';
import type {Ark2State} from '../../matches/ark_deduction';
import {canvasImage,setWorldCanvas,type WorldCanvasDef} from '../worldcanvas';

const url=(f:string)=>`${import.meta.env.BASE_URL}assets/ui/ark/${f}.webp`;
const TILE=64,CHUNK=512;
/** back：部屋の絵に描いてある奥の壁の下の線（見えない線として視界・当たりには使うが、壁の絵は重ねない。2026-12-16 本人「壁が重なってる」） */
export type ArkWallEdge={x:number;y:number;length:number;vertical:boolean;stone:boolean;partition?:boolean;back?:boolean;endX?:number;endY?:number};
/** 部屋の絵（ark_bg_*_floor_back）の範囲に入っているマスか */
const inRoomArt=(x:number,y:number)=>Object.values(contract).some(c=>{const px=(x+.5)*64,py=(y+.5)*64;return px>=c.world_origin_px[0]&&px<c.world_origin_px[0]+c.width&&py>=c.world_origin_px[1]&&py<c.world_origin_px[1]+c.height;});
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
   const back=dy<0&&arkTerrain({x,y:y-1})==='wall'&&inRoomArt(x,y-1);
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
   const flush=(end:number)=>{if(begin===undefined)return;const sx=x+dx*begin,sy=y+dy*begin,ex=x+dx*end,ey=y+dy*end;diagonal.push({x:sx,y:sy,endX:ex,endY:ey,length:Math.hypot(ex-sx,ey-sy),vertical:false,stone:['garden','medical','lab','storage'].includes(id)});begin=undefined;};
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
/** PANDEMIC ARK 新は部屋ごとの扉の絵（枠・閉じた扉・ランプ）を自分で描くので、ここの仮の柱を隠す（2026-12-13） */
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
   const floor=canvasImage(url('ark_corridor_floor_tile'));
   if(floor){g.save();g.beginPath();for(let yy=Math.floor(oy/TILE);yy<Math.ceil((oy+h)/TILE);yy++)for(let xx=Math.floor(ox/TILE);xx<Math.ceil((ox+w)/TILE);xx++)if(ark2Ground({x:xx,y:yy}))g.rect(xx*TILE,yy*TILE,TILE,TILE);g.clip();const pat=g.createPattern(floor,'repeat');if(pat){g.fillStyle=pat;g.fillRect(ox,oy,w,h);}g.restore();}
   for(const a of ARK2_AREAS){const c=contract[a.id as keyof typeof contract],ox=c.world_origin_px[0],oy=c.world_origin_px[1];if(ox>x+w||oy>y+h||ox+c.width<x||oy+c.height<y)continue;
    const im=canvasImage(url(`ark_bg_${a.id}_floor_back`));if(im){g.save();g.beginPath();a.polygon.forEach(([px,py],i)=>i?g.lineTo(px*TILE,py*TILE):g.moveTo(px*TILE,py*TILE));g.closePath();g.clip();
    // 絵の左右の余白（床より外に描いてある横の壁・黒い四角）は出さない：作った横の壁と二重になる（2026-12-16 本人「壁が重なってる」）
    const fx=ARK_ROOM_FLOORS[a.id as keyof typeof ARK_ROOM_FLOORS].map(p=>p[0]),left=ox+Math.min(...fx)-16,right=ox+Math.max(...fx)+16;
    g.beginPath();g.rect(left,oy,right-left,c.height);g.clip();
    g.beginPath();g.rect(ox,oy,c.width,c.height);for(const [x,y,X,Y] of ARK_ENTRY_LANES)for(let ty=y;ty<=Y;ty++)for(let tx=x;tx<=X;tx++)if(arkTerrain({x:tx,y:ty})!=='floor')g.rect(tx*TILE,ty*TILE,TILE,TILE);g.clip('evenodd');g.drawImage(im,ox,oy,c.width,c.height);g.restore();}
   }
   g.restore();
  }}});
 }
 // 横の壁の高さ（線の上に立てる面）を 1 マスごとに。縦の壁の端は、そこに横の壁があればその面の上の縁にそろえる
 // （上の端は面の上まで伸ばして角をふさぎ、下の端は面の上で止める＝床や前の壁へ突き出さない。2026-12-16 本人「壁が突き出てる」）
 const faces=new Map<string,number>();
 for(const e of arkArchitectureEdges())if(!e.vertical&&e.endX===undefined&&!e.back)for(let x=e.x;x<e.x+e.length;x+=TILE)faces.set(`${x},${e.y}`,Math.max(faces.get(`${x},${e.y}`)??0,e.partition?76:44));
 const faceAt=(x:number,y:number)=>Math.max(faces.get(`${x-TILE},${y}`)??0,faces.get(`${x},${y}`)??0);
 for(const [i,e] of arkArchitectureEdges().entries()){
  if(e.back)continue;
  if(e.endX!==undefined&&e.endY!==undefined){
   const rect={x:Math.min(e.x,e.endX)-22,y:Math.min(e.y,e.endY)-22,w:Math.abs(e.endX-e.x)+44,h:Math.abs(e.endY-e.y)+44};
   put(`ark_arch_wall_${i}`,{room:ARK2_ROOM,rect,base:{w:rect.w,h:rect.h},depth:(e.y+e.endY)/2+.1,get:()=>!near(rect.x,rect.y,rect.w,rect.h)?null:{key:'diagonal-profile-v1',draw(g){
    const im=canvasImage(url(`ark_wall_material_${e.stone?'stone':'wood'}`));if(!im)return;
    g.save();g.translate(e.x-rect.x,e.y-rect.y);g.rotate(Math.atan2(e.endY!-e.y,e.endX!-e.x));
    for(let x=0;x<e.length;x+=320){const width=Math.min(320,e.length-x);g.drawImage(im,30,e.stone?238:190,2100*width/320,e.stone?278:400,x-1,-18,width+2,36);}
    g.restore();
   }}});continue;
  }
  // A low profile preserves player visibility. All anchors lie at the actual non-walkable boundary.
  const height=e.partition?76:44;
  const top=faceAt(e.x,e.y),bottom=faceAt(e.x,e.y+e.length);
  const up=top?top-2:0,down=bottom?-(bottom-2):0,len=Math.max(8,e.length+up+down);
  const rect=e.vertical?{x:e.x-16,y:e.y-up,w:32,h:len}:{x:e.x,y:e.y-height+2,w:e.length,h:height};
  put(`ark_arch_wall_${i}`,{room:ARK2_ROOM,rect,base:{w:rect.w/2,h:rect.h/2},depth:e.y+(e.vertical?e.length/2:0)+.1,get:()=>!near(rect.x,rect.y,rect.w,rect.h)?null:{key:'cutaway-v1',draw(g,w,h){
   const im=canvasImage(url(`ark_wall_material_${e.stone?'stone':'wood'}`));if(!im)return;
   const sy=e.stone?238:190,sh=e.stone?278:400;
   if(!e.vertical){for(let x=0;x<w;x+=160){const pw=Math.min(160,w-x);g.drawImage(im,30,sy,2100*pw/160,sh,x,0,pw,h);}}
   else {
    // Side walls use the timber/stone top surface vertically; a narrow side face supplies thickness.
    g.drawImage(im,150,sy,1750,48,0,0,w,h);
    g.fillStyle=e.stone?'#5a534266':'#0a101a88';g.fillRect(w*.65,0,w*.35,h);
    g.strokeStyle=e.stone?'#dfcfa1':'#b99b60';g.lineWidth=.6;g.strokeRect(.5,.5,w-1,h-1);
   }
  }}});
 }
 // Door jambs and a flush threshold make every room transition legible without blocking its opening.
 const doors=new Map<string,typeof ARK2_ROOM_BOUNDARIES>();
 for(const e of ARK2_ROOM_BOUNDARIES.filter(e=>e.opening)){
  const key=`${e.room}:${e.vertical}:${e.vertical?e.x:e.y}`,list=doors.get(key)??[];list.push(e);doors.set(key,list);
 }
 for(const [key,list] of doors){
  list.sort((a,b)=>a.vertical?a.y-b.y:a.x-b.x);
  const runs:typeof list[]=[];for(const e of list){const r=runs.at(-1),last=r?.at(-1);if(last&&(e.vertical?last.y+64===e.y:last.x+64===e.x))r!.push(e);else runs.push([e]);}
  for(const [i,run] of runs.entries()){
   const a=run[0],length=run.length*64;
   const rect=a.vertical?{x:a.x-18,y:a.y-42,w:36,h:length+84}:{x:a.x-20,y:a.y-82,w:length+40,h:100};
   put(`ark_arch_door_${key}_${i}`,{room:ARK2_ROOM,rect,base:{w:rect.w,h:rect.h},depth:a.y+(a.vertical?length:0)+.2,get:()=>hideDoorJambs||!near(rect.x,rect.y,rect.w,rect.h)?null:{key:'door-jamb-v1',draw(g,w,h){
    const stone=['garden','medical','lab','storage'].includes(a.room),im=canvasImage(url(`ark_wall_material_${stone?'stone':'wood'}`));if(!im)return;
    g.strokeStyle='#c6aa68';g.lineWidth=2;
    if(a.vertical){g.drawImage(im,150,stone?238:190,1750,80,0,0,w,42);g.drawImage(im,150,stone?238:190,1750,80,0,h-42,w,42);g.fillStyle='#b99a5966';g.fillRect(14,42,8,h-84);g.strokeRect(.5,.5,w-1,41);g.strokeRect(.5,h-42,w-1,41);}
    else {g.drawImage(im,60,stone?238:190,300,stone?278:400,0,0,20,h);g.drawImage(im,60,stone?238:190,300,stone?278:400,w-20,0,20,h);g.fillStyle='#b99a5966';g.fillRect(20,h-20,w-40,8);g.strokeRect(.5,.5,19,h-1);g.strokeRect(w-20,.5,19,h-1);}
   }}});
  }
 }
 return()=>ids.forEach(id=>setWorldCanvas(id,null));
}
