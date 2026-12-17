/** 全員の手札と人物の中心を共有する、横3人×上下2列の卓。 */
export const TB_CARD_W=44, TB_CARD_H=68.75, TB_CARD_GAP=3;
export const TB_PERSON_W=180, TB_PERSON_H=28;
/** 人ごとのトレイ（名札と札をひとまとめに囲む台）。名札の側は名札を包む分、卓の中央の側は札のすぐ外まで。
 *  2026-12-17 本人「人と人の間の5枚が、上下に15枚並んでいるように見えて整っていない」→ 誰の札か分かるまとまりにした */
export const TB_TRAY_PAD=5, TB_TRAY_INNER=2;
export const tbHandW=(n:number)=>n*TB_CARD_W+Math.max(0,n-1)*TB_CARD_GAP;
export function tbLayout(w:number,h:number,cards=5){
 const small=h<336,y=small?101:105,py=small?36:40,near=h-y;
 const centers=[142,w/2,w-142];
 // 中央の帯（発言・操作）は、上下のトレイの内側の縁に重ねない
 const chatH=Math.min(56,near-y-TB_CARD_H-2*TB_TRAY_INNER-1),cy=h/2-chatH/2;
 const handW=tbHandW(cards),trayW=Math.max(handW,TB_PERSON_W)+2*TB_TRAY_PAD;
 return {w,h,cardW:TB_CARD_W,cardH:TB_CARD_H,gap:TB_CARD_GAP,handW,
  chat:{x:24,y:cy,w:w-282,h:chatH},
  controls:{x:w-244,y:cy,w:220,h:chatH},
  seats:Array.from({length:6},(_,i)=>{
   const far=i<3,x=centers[i%3],cy2=far?y:near,ppy=far?py:h-py-TB_PERSON_H;
   const top=far?ppy-TB_TRAY_PAD:cy2-TB_CARD_H/2-TB_TRAY_INNER,bottom=far?cy2+TB_CARD_H/2+TB_TRAY_INNER:ppy+TB_PERSON_H+TB_TRAY_PAD;
   return {x,y:cy2,angle:0,px:x-TB_PERSON_W/2,py:ppy,far,tray:{x:x-trayW/2,y:top,w:trayW,h:bottom-top}};
  })};
}
