/**
 * ロックダウン・アークの館の壁の組み立て（2026-12-23）。床の形から「どこに壁を描くか」だけを決める（絵は arkarchitecture.ts、当たり・視界の線は変えない）。
 * 壁は全部屋・廊下とも同じ木の腰壁 1 種類。角・T 字・はし・戸口のわきには同じ柱を立てて、4 方向どのつなぎ目も柱が受ける
 * （12-22・12-23 本人「壁は統一」「つなぎ目を4方向デザインしてもいい」）。
 */
import contract from '../../../resources/ark_1209/room_contract.json';
import {ARK_ROOM_FLOORS,arkTerrain} from '../../matches/ark_terrain';
import {ARK2_ROOM_BOUNDARIES,ARK2_SIZE,ark2Ground} from '../../matches/ark_deduction_layout';

const T=64;
export type ArkRoomKey=keyof typeof contract;
/** 部屋の絵を出す範囲（世界の px、マスの線にそろえる）。納品の絵のうち、床と、床の真上の奥の壁だけ。わきの余り（談話室の右・動力室の左の通路の上）は出さない */
const ART_LOCAL:Record<ArkRoomKey,number[][]>={
 lounge:[[64,64],[1920,64],[1920,896],[1984,896],[1984,1920],[64,1920]],
 library:[[64,64],[2112,64],[2112,1792],[1856,2048],[1088,2048],[1088,1728],[64,1728]],
 medical:[[64,64],[1600,64],[1600,832],[1152,832],[1152,1600],[64,1600]],
 storage:[[64,64],[1984,64],[1984,1344],[1216,1344],[1216,1600],[64,1600]],
 garden:[[64,64],[2432,64],[2432,1856],[1984,2368],[448,2368],[64,1984]],
 lab:[[64,64],[2048,64],[2048,1664],[64,1664]],
 power:[[512,64],[1472,64],[1472,704],[192,704],[192,384],[320,384],[320,320],[512,320]],
};
export const ARK_ROOM_ART=Object.fromEntries(Object.entries(ART_LOCAL).map(([id,p])=>{
 const [ox,oy]=contract[id as ArkRoomKey].world_origin_px;return [id,p.map(([x,y])=>[x+ox,y+oy])];
})) as Record<ArkRoomKey,number[][]>;
/** 絵に描いてある奥の壁：左右のはしと上のはし（マス）。lanes＝壁を切り抜いて下りてくる廊下の列、foot＝その列で絵の床が始まる高さ（世界の px） */
export const ARK_PAINTED:Record<ArkRoomKey,{x0:number;x1:number;y0:number;y1:number;lanes?:[number,number];foot?:number}>={
 lounge:{x0:3,x1:32,y0:3,y1:10},
 library:{x0:45,x1:77,y0:3,y1:9},
 medical:{x0:3,x1:27,y0:40,y1:46,lanes:[23,26],foot:2998},
 storage:{x0:47,x1:77,y0:42,y1:47,lanes:[59,62],foot:3016},
 garden:{x0:3,x1:40,y0:79,y1:93,lanes:[13,16],foot:5720},
 lab:{x0:46,x1:77,y0:73,y1:79},
 power:{x0:61,x1:76,y0:105,y1:109},
};
/** 切り抜いた通路の出口：最後のマスから、絵の床が始まる所まで（px） */
export const ARK_LANE_FEET=Object.values(ARK_PAINTED).flatMap(p=>p.lanes?[[p.lanes[0]*T,p.foot!-64,p.lanes[1]*T,p.foot!]]:[]);
/** 絵の奥の壁のマスか（床と、切り抜いた廊下は違う）。奥の壁に重なって歩ける 1 マス（談話室の右の入口、31,9）は、床の扱いだが絵を出す */
export const arkPaintedWall=(x:number,y:number):boolean=>Object.values(ARK_PAINTED).some(p=>x>=p.x0&&x<p.x1&&y>=p.y0&&y<p.y1&&(!ark2Ground({x,y})||arkPaintedOver(x,y)));
export const arkPaintedOver=(x:number,y:number):boolean=>x===31&&y===9;
/** その x（px）の奥の壁の絵の上のはし（px）。壁の下の線から上へ見せる高さに使う */
export function arkPaintedTop(x:number,y:number):number|undefined{
 const p=Object.values(ARK_PAINTED).find(p=>x>=p.x0*T-1&&x<=p.x1*T+1&&y>p.y0*T&&y<=(p.y1+1)*T);return p&&p.y0*T;
}

/** fromPost：縦の壁の上のはしが柱（柱の前の面の下から描き始める） */
export type ArkWallRun={kind:'h'|'v'|'d'|'rail';x1:number;y1:number;x2:number;y2:number;fromPost?:boolean;rise?:number};
/** cap：柱の頭だけ（奥の壁の絵の上の角） */
export type ArkWallPost={x:number;y:number;cap?:boolean;rise?:number};
export type ArkWallPlan={runs:ArkWallRun[];posts:ArkWallPost[]};
/** 腰壁の寸法（世界の px）。cap＝上の板の幅、face＝前の面の高さ */
export const ARK_WALL={cap:22,face:36,post:34,postFace:42} as const;
/** 動力室の左上：通路の下の壁と部屋の上の壁が 1 マスちがいで二重になる所。1 枚の背の高い壁にする（rise＝高くする px） */
const TALL={x0:56,x1:58,y:110};
export const arkWallRise=(x:number,y:number):number=>y===TALL.y*T&&x>=TALL.x0*T-1&&x<=TALL.x1*T+1?T:0;
/** 奥の壁の絵の上に渡す木の縁の線（板の高さの分だけ下げておくと、絵の上のはしに重なる） */
const RAIL=ARK_WALL.face;
/** 1 枚の絵の長さの上限（px）。長い壁を 1 枚にすると、画像の大きさの上限を超える */
const MAX=512;

let cache:ArkWallPlan|undefined;
export function arkWallPlan():ArkWallPlan{
 if(cache)return cache;
 // 1 マスごとの線：h＝(x,y)-(x+1,y)、v＝(x,y)-(x,y+1)
 const h=new Set<string>(),v=new Set<string>(),k=(x:number,y:number)=>`${x},${y}`;
 const roomFloor=(x:number,y:number)=>ark2Ground({x,y})&&arkTerrain({x,y})==='floor';
 for(let y=0;y<ARK2_SIZE.h;y++)for(let x=0;x<ARK2_SIZE.w;x++){
  if(!ark2Ground({x,y})||arkPaintedOver(x,y))continue;
  // 部屋の床と奥の壁の絵の境は、絵に描いてあるので作らない
  const wall=(X:number,Y:number)=>!ark2Ground({x:X,y:Y})&&!(arkPaintedWall(X,Y)&&roomFloor(x,y));
  if(wall(x,y-1)&&!arkPaintedWall(x,y-1))h.add(k(x,y));
  if(wall(x,y+1))h.add(k(x,y+1));
  if(wall(x-1,y))v.add(k(x,y));
  if(wall(x+1,y))v.add(k(x+1,y));
 }
 // 戸口のわき（廊下のまっすぐな壁の途中にある戸口にも、必ず柱を立てる）
 const jambs=new Set<string>(),open=new Set(ARK2_ROOM_BOUNDARIES.filter(e=>e.opening).map(e=>`${e.vertical}:${k(e.x/T,e.y/T)}`));
 for(const e of ARK2_ROOM_BOUNDARIES){
  const x=e.x/T,y=e.y/T,dx=e.vertical?0:1,dy=1-dx;
  if(!e.opening){(e.vertical?v:h).add(k(x,y));continue;}
  if(!open.has(`${e.vertical}:${k(x-dx,y-dy)}`))jambs.add(k(x,y));
  if(!open.has(`${e.vertical}:${k(x+dx,y+dy)}`))jambs.add(k(x+dx,y+dy));
 }
 const runs:ArkWallRun[]=[],nodes=new Map<string,ArkWallPost>();
 const post=(x:number,y:number,cap=false)=>{const id=k(x,y);if(!cap||!nodes.has(id))nodes.set(id,{x:x*T,y:y*T,...(cap?{cap}:{}),...(arkWallRise(x*T,y*T)?{rise:arkWallRise(x*T,y*T)}:{})});};
 // 斜めの壁（床の絵の輪郭のうち、奥の壁の絵に面していない所）。階段状に残るマスの線は消す
 for(const [id,poly] of Object.entries(ARK_ROOM_FLOORS)){
  const [ox,oy]=contract[id as ArkRoomKey].world_origin_px;
  for(let i=0;i<poly.length;i++){
   const [ax,ay]=poly[i],[bx,by]=poly[(i+1)%poly.length];if(ax===bx||ay===by)continue;
   const x1=ax+ox,y1=ay+oy,x2=bx+ox,y2=by+oy;
   if((y1+y2)/2<ARK_PAINTED[id as ArkRoomKey].y1*T+T)continue;
   const [L,R,U,D]=[Math.min(x1,x2)/T,Math.max(x1,x2)/T,Math.min(y1,y2)/T,Math.max(y1,y2)/T];
   for(let y=U;y<=D;y++)for(let x=L;x<=R;x++){if(x<R)h.delete(k(x,y));if(y<D)v.delete(k(x,y));}
   runs.push(x1<x2?{kind:'d',x1,y1,x2,y2}:{kind:'d',x1:x2,y1:y2,x2:x1,y2:y1});
   post(x1/T,y1/T);post(x2/T,y2/T);
  }
 }
 for(let x=TALL.x0;x<TALL.x1;x++)h.delete(k(x,TALL.y-1));
 v.delete(k(TALL.x1,TALL.y-1));
 // 奥の壁の絵の左右：床のわきの壁をそのまま絵の上のはしまで伸ばす
 for(const p of Object.values(ARK_PAINTED))for(const x of [p.x0,p.x1])for(let y=p.y0;y<p.y1;y++)if(!(ark2Ground({x:x-1,y})&&ark2Ground({x,y})))v.add(k(x,y));
 const at=(x:number,y:number)=>[h.has(k(x-1,y)),h.has(k(x,y)),v.has(k(x,y-1)),v.has(k(x,y))];
 for(let y=0;y<=ARK2_SIZE.h;y++)for(let x=0;x<=ARK2_SIZE.w;x++){
  const [l,r,u,d]=at(x,y),n=+l+ +r+ +u+ +d;
  if(!n||(n===2&&(l&&r||u&&d)&&!jambs.has(k(x,y))))continue;
  // 奥の壁の絵の上の角（ほかの壁が来ていない所）は、縁の角として頭だけ
  const top=!l&&!r&&!u&&Object.values(ARK_PAINTED).some(p=>p.y0===y&&(p.x0===x||p.x1===x));
  if(!top&&!(x===TALL.x0&&y===TALL.y-1))post(x,y);
 }
 const isPost=(x:number,y:number)=>nodes.has(k(x,y));
 const split=(kind:'h'|'v',x1:number,y1:number,x2:number,y2:number,fromPost=false)=>{
  const len=x2-x1+y2-y1,n=Math.ceil(len/MAX);
  for(let i=0;i<n;i++){const a=Math.round(len*i/n),b=Math.round(len*(i+1)/n);runs.push(kind==='h'?{kind,x1:x1+a,y1,x2:x1+b,y2,...(arkWallRise(x1+a,y1)&&arkWallRise(x1+b,y1)?{rise:T}:{})}:{kind,x1,y1:y1+a,x2,y2:y1+b,...(fromPost&&!i?{fromPost}:{})});}
 };
 for(let y=0;y<=ARK2_SIZE.h;y++)for(let x=0,s=-1;x<=ARK2_SIZE.w;x++){
  if(s>=0&&(!h.has(k(x,y))||isPost(x,y))){split('h',s*T,y*T,x*T,y*T);s=-1;}
  if(s<0&&h.has(k(x,y)))s=x;
 }
 for(let x=0;x<=ARK2_SIZE.w;x++)for(let y=0,s=-1;y<=ARK2_SIZE.h;y++){
  if(s>=0&&(!v.has(k(x,y))||isPost(x,y))){
   const rail=!isPost(x,s)&&Object.values(ARK_PAINTED).some(p=>p.y0===s&&(p.x0===x||p.x1===x));
   split('v',x*T,s*T+(rail?RAIL:0),x*T,y*T,isPost(x,s));s=-1;
  }
  if(s<0&&v.has(k(x,y)))s=y;
 }
 // 奥の壁の絵の上の縁と、その左右の角
 const posts=[...nodes.values()];
 for(const p of Object.values(ARK_PAINTED)){
  for(const [a,b] of p.lanes?[[p.x0,p.lanes[0]],[p.lanes[1],p.x1]]:[[p.x0,p.x1]])runs.push({kind:'rail',x1:a*T,y1:p.y0*T+RAIL,x2:b*T,y2:p.y0*T+RAIL});
  for(const x of [p.x0,p.x1])if(!isPost(x,p.y0))posts.push({x:x*T,y:p.y0*T+RAIL,cap:true});
 }
 return cache={runs,posts};
}
