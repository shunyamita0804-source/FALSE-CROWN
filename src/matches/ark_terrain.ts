/** Physical floor traced against the delivered v02 backdrops (image pixels, never roof/window faces). 動力室の左上の段は 12-16 に 496→384、入口の通路は 109→108 行まで（通路の下端と部屋の床の間の行き止まりの 1 マスと、床の中に突き出た壁の柱をなくした） */
import contract from '../../resources/ark_1209/room_contract.json';
export type TerrainPoint={x:number;y:number};
export const ARK_ROOM_FLOORS:Record<keyof typeof contract,number[][]>={
 lounge:[[64,520],[1920,520],[1920,896],[1984,896],[1984,1920],[64,1920]],
 library:[[64,500],[2112,500],[2112,1792],[1856,2048],[1088,2048],[1088,1728],[64,1728]],
 medical:[[64,492],[1600,492],[1600,832],[1152,832],[1152,1600],[64,1600]],
 storage:[[64,392],[1984,392],[1984,1344],[1216,1344],[1216,1600],[64,1600]],
 garden:[[64,1024],[144,864],[320,752],[512,728],[2032,728],[2256,800],[2432,1024],[2432,1856],[1984,2368],[448,2368],[64,1984]],
 lab:[[64,492],[2048,492],[2048,1664],[64,1664]],
 power:[[336,320],[1450,320],[1450,704],[180,704],[180,384],[336,384]],
};
/** Explicit floor thresholds cut through the painted north/side wall at existing public connections. */
export const ARK_ENTRY_LANES=[
 [31,9,39,11],[23,39,25,47],[59,41,61,47],[13,78,15,91],[56,106,60,108],
] as const;
export const ARK_DEPOSIT_DOCKS=[
 {id:'lounge',key:'lounge_south_w',terminal:{x:12,y:30}},
 {id:'lounge',key:'lounge_south_e',terminal:{x:29,y:30}},
 {id:'lounge',key:'lounge_east',terminal:{x:31,y:12}},
 {id:'library',key:'library_west',terminal:{x:47,y:11}},
 {id:'library',key:'library_south',terminal:{x:67,y:32}},
 {id:'medical',key:'medical_north',terminal:{x:23,y:48}},
 {id:'medical',key:'medical_east',terminal:{x:25,y:48}},
 {id:'storage',key:'storage_north',terminal:{x:60,y:49}},
 {id:'garden',key:'garden_north',terminal:{x:16,y:92}},
 {id:'garden',key:'garden_east',terminal:{x:38,y:95}},
 {id:'garden',key:'garden_south',terminal:{x:30,y:112}},
 {id:'lab',key:'lab_west',terminal:{x:48,y:82}},
 {id:'lab',key:'lab_south',terminal:{x:64,y:96}},
 {id:'power',key:'power_west',terminal:{x:60,y:110}},
] as const;
const inside=(x:number,y:number,poly:readonly (readonly number[])[])=>{
 let hit=false;for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[i],b=poly[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])hit=!hit;
 }return hit;
};
export const arkEntryLane=(p:TerrainPoint)=>ARK_ENTRY_LANES.some(([x,y,X,Y])=>p.x>=x&&p.x<X+1&&p.y>=y&&p.y<Y+1);
// 1マスごとに何万回も呼ばれる。毎回 Object.entries で一覧を作ると、アークの使い捨てのデータの3分の1がここから出ていた（12-30 iPhone で落ちる件）
const TERRAIN_ROOMS=Object.entries(contract).map(([id,c])=>{
 const poly:readonly (readonly number[])[]=c.floor_polygon_px,xs=poly.map(q=>q[0]),ys=poly.map(q=>q[1]);
 return {ox:c.world_origin_px[0],oy:c.world_origin_px[1],poly,floor:ARK_ROOM_FLOORS[id as keyof typeof contract] as readonly (readonly number[])[],x0:Math.min(...xs),x1:Math.max(...xs),y0:Math.min(...ys),y1:Math.max(...ys)};
});
export function arkTerrain(p:TerrainPoint):'floor'|'wall'|'outside'{
 const x=(p.x+.5)*64,y=(p.y+1)*64-10;
 for(const r of TERRAIN_ROOMS){
  const lx=x-r.ox,ly=y-r.oy;
  if(lx<r.x0||lx>r.x1||ly<r.y0||ly>r.y1)continue;
  if(inside(lx,ly,r.poly))return inside(lx,ly,r.floor)?'floor':'wall';
 }return 'outside';
}
