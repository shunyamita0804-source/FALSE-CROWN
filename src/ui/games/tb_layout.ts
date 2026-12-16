/** 全員の手札と人物の中心を共有する、横3人×上下2列の卓。 */
export const TB_CARD_W=44, TB_CARD_H=68.75, TB_CARD_GAP=4;
export const TB_PERSON_W=180;
export function tbLayout(w:number,h:number){
 const small=h<336,y=small?101:105,py=small?36:40,near=h-y;
 const centers=[142,w/2,w-142];
 const chatH=Math.min(56,near-y-TB_CARD_H-4),cy=h/2-chatH/2;
 return {w,h,cardW:TB_CARD_W,cardH:TB_CARD_H,gap:TB_CARD_GAP,
  chat:{x:24,y:cy,w:w-282,h:chatH},
  controls:{x:w-244,y:cy,w:220,h:chatH},
  seats:Array.from({length:6},(_,i)=>({x:centers[i%3],y:i<3?y:near,angle:0,px:centers[i%3]-TB_PERSON_W/2,py:i<3?py:h-py-28,far:i<3}))};
}
