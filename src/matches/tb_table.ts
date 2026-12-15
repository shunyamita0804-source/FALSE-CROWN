/** 卓と席の原寸座標。導入と到達検査で同じ配置を使う。 */
import { FURNITURE, type Seat } from '../world/furniture';
export const TB_TABLE={x:890,y:520,w:640,h:320};
export const TB_SEATS:Seat[]=Array.from({length:6},(_,i)=>{
 const front=i>=3,x=1010+(i%3)*200,y=front?830:610;
 return {id:`tb_seat_${i}`,prop:'tb_table',hip:[x,y],a:[x,front?900:500],facing:front?'N':'S',role:'player',depth:front?880:640,over:front?undefined:{y:610,depth:842}};
});
export function installTbSeats():void {for(const seat of TB_SEATS)if(!FURNITURE.main_arena.seats.some(s=>s.id===seat.id))FURNITURE.main_arena.seats.push(seat);}
