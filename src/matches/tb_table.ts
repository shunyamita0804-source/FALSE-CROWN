/** DAY7専用の卓、立ち位置、開始判定。ワールドの原寸px。
 *  12-22 本人「テーブルはもうすこし位置を上にしたほうが良くないか、下すぎないか」→ 2マス（128px）上げ、大画面に近づけた（12-23） */
import type { GameState } from '../core/types';
import { FURNITURE } from '../world/furniture';
export const TB_TABLE={x:890,y:494,w:640,h:320,depth:684};
/** 奥側は卓より後ろで立ち、手前側は卓より前で立つ。席スプライトは使わない。 */
export const TB_STANDS=Array.from({length:6},(_,i)=>({x:[15,18,21][i%3],y:i<3?8:11,dir:i<3?'down' as const:'up' as const}));
export function tbCanStart(g:Pick<GameState,'actors'>):boolean {
 const a=g.actors.hero;if(a.pos.room!=='main_arena'||a.step)return false;
 const x=a.pos.x*64+32,y=a.pos.y*64+54;
 const dx=Math.max(899-x,0,x-1521);
 const dy=Math.max(552-y,0,y-750);
 return Math.hypot(dx,dy)<=96;
}
/** 競技前だけ、右の立ち飲み卓も撤去する。既存の競技へは持ち越さない。 */
export function clearTbSideTables():()=>void {
 const f=FURNITURE.main_arena,props=f.props,colliders=f.colliders;
 f.props=props.filter(p=>!p.id.startsWith('hall_high_table_'));
 f.colliders=colliders.filter(p=>!p.id.startsWith('hall_high_table_'));
 return ()=>{f.props=props;f.colliders=colliders;};
}
