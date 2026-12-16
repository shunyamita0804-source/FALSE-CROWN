/** DAY7専用の卓、立ち位置、開始判定。ワールドの原寸px。 */
import type { GameState } from '../core/types';
import { FURNITURE } from '../world/furniture';
export const TB_TABLE={x:890,y:730,w:640,h:160,depth:822};
/** 奥側は卓より後ろで立ち、手前側は卓より前で立つ。席スプライトは使わない。 */
export const TB_STANDS=Array.from({length:6},(_,i)=>({x:[15,18,21][i%3],y:i<3?11:13,dir:i<3?'down' as const:'up' as const}));
export function tbCanStart(g:Pick<GameState,'actors'>):boolean {
 const a=g.actors.hero;if(a.pos.room!=='main_arena'||a.step)return false;
 const x=a.pos.x*64+32,y=a.pos.y*64+54;
 const dx=Math.max(TB_TABLE.x-x,0,x-TB_TABLE.x-TB_TABLE.w);
 const dy=Math.max(TB_TABLE.y-y,0,y-TB_TABLE.y-TB_TABLE.h);
 return Math.hypot(dx,dy)<=96;
}
/** 競技前だけ、右の立ち飲み卓も撤去する。既存の競技へは持ち越さない。 */
export function clearTbSideTables():()=>void {
 const f=FURNITURE.main_arena,props=f.props,colliders=f.colliders;
 f.props=props.filter(p=>!p.id.startsWith('hall_high_table_'));
 f.colliders=colliders.filter(p=>!p.id.startsWith('hall_high_table_'));
 return ()=>{f.props=props;f.colliders=colliders;};
}
