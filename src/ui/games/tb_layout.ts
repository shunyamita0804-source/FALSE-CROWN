/** 実画面pxで設計する6人卓。札の寸法を端末ごとに縮めない。 */
export const TB_CARD_W=44, TB_CARD_H=68.75, TB_CARD_GAP=4;
export function tbLayout(w:number,h:number){
 const steep=h>=340,angle=steep?35:30,y=steep?100:94,near=h-y,bY=y+(steep?24:32),chatH=Math.min(44,near-bY-TB_CARD_H-6);
 return {w,h,cardW:TB_CARD_W,cardH:TB_CARD_H,gap:TB_CARD_GAP,
  chat:{x:w/2-120,y:(bY+near)/2-chatH/2,w:240,h:chatH},
  seats:[
   {x:w*.25,y,angle:180-angle,px:w*.25-110,py:24,far:true},
   {x:w*.5,y:bY,angle:180,px:w*.5-55,py:46,far:true},
   {x:w*.75,y,angle:180+angle,px:w*.75,py:24,far:true},
   {x:124,y:near,angle,px:4,py:h-58,far:false},
   {x:w*.5,y:near,angle:0,px:w*.5-55,py:h-58,far:false},
   {x:w-124,y:near,angle:-angle,px:w-114,py:h-58,far:false}
  ]};
}
