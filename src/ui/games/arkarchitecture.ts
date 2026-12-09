/** Production ARK backgrounds: exact floor topology, textured cutaway walls, streamed tiles. */
import {ARK_ENTRY_LANES} from '../../matches/ark_terrain';
import contract from '../../../resources/ark_1209/room_contract.json';
import {ARK2_AREAS,ARK2_SIZE,ARK2_ROOM,ark2Ground,ark2InPolygon} from '../../matches/ark_deduction_layout';
import type {Ark2State} from '../../matches/ark_deduction';
import {canvasImage,setWorldCanvas,type WorldCanvasDef} from '../worldcanvas';

const url=(f:string)=>`${import.meta.env.BASE_URL}assets/ui/ark/${f}.webp`;
const TILE=64,CHUNK=512;
export type ArkWallEdge={x:number;y:number;length:number;vertical:boolean;stone:boolean};
/** The same floor union used by walking cuts every opening, including T intersections. */
export function arkArchitectureEdges():ArkWallEdge[]{
 const edges:ArkWallEdge[]=[];
 for(let y=0;y<ARK2_SIZE.h;y++)for(let x=0;x<ARK2_SIZE.w;x++){
  if(!ark2Ground({x,y}))continue;
  const area=ARK2_AREAS.find(a=>ark2InPolygon({x,y},a.polygon));
  const stone=!!area&&['garden','medical','lab','storage'].includes(area.id);
  for(const [dx,dy] of [[0,-1],[0,1],[-1,0],[1,0]]){
   if(ark2Ground({x:x+dx,y:y+dy}))continue;
   edges.push({x:(x+(dx>0?1:0))*TILE,y:(y+(dy>0?1:0))*TILE,length:TILE,vertical:dx!==0,stone});
  }
 }
 // Merge collinear neighbours: panel profiles stay continuous rather than repeating every tile.
 const groups=new Map<string,ArkWallEdge[]>();
 for(const e of edges){const k=`${e.vertical}:${e.vertical?e.x:e.y}:${e.stone}`;const g=groups.get(k)??[];g.push(e);groups.set(k,g);}
 const out:ArkWallEdge[]=[];
 for(const g of groups.values()){
  g.sort((a,b)=>a.vertical?a.y-b.y:a.x-b.x);
  for(const e of g){const last=out.at(-1);if(last&&last.vertical===e.vertical&&last.stone===e.stone&&(e.vertical?last.x===e.x&&last.y+last.length===e.y:last.y===e.y&&last.x+last.length===e.x))last.length+=e.length;else out.push({...e});}
 }
 return out;
}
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
    const im=canvasImage(url(`ark_bg_${a.id}_floor_back`));if(im){g.save();g.beginPath();a.polygon.forEach(([px,py],i)=>i?g.lineTo(px*TILE,py*TILE):g.moveTo(px*TILE,py*TILE));g.closePath();g.clip();g.beginPath();g.rect(ox,oy,c.width,c.height);for(const [x,y,X,Y] of ARK_ENTRY_LANES)g.rect(x*TILE,y*TILE,(X-x+1)*TILE,(Y-y+1)*TILE);g.clip('evenodd');g.drawImage(im,ox,oy,c.width,c.height);g.restore();}
   }
   g.restore();
  }}});
 }
 for(const [i,e] of arkArchitectureEdges().entries()){
  // A low profile preserves player visibility. All anchors lie at the actual non-walkable boundary.
  const rect=e.vertical?{x:e.x-16,y:e.y-20,w:32,h:e.length+40}:{x:e.x,y:e.y-42,w:e.length,h:44};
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
 return()=>ids.forEach(id=>setWorldCanvas(id,null));
}
