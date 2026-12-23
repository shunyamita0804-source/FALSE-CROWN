import { ARK2_AREAS } from '../../matches/ark_deduction_layout';
import { button, h, openLayer, closeLayer, closeX } from '../dom';
import './arkart.css';
/** Developer-only reference viewer. Concept sheets are never walking backgrounds. */
export function openArkArtGallery(): void {
  const image=h('img',{alt:'内装ラフ',class:'ark-art-concept'});
  const title=h('b',null,'内装ラフ：ラウンジ');
  const select=(id:string,name:string)=>{image.src=`${import.meta.env.BASE_URL}assets/ui/games/arkconcepts/${id}.webp`;image.alt=`${name}の内装ラフ`;title.textContent=`内装ラフ：${name}`;};
  const root=h('section',{class:'ark-art-gallery','data-testid':'ark-art-gallery'},
    title,h('small',null,'内装の方向性を確認する資料です。完成背景・歩行マップではありません。'),
    h('nav',null,ARK2_AREAS.map(a=>button(a.name,()=>select(a.id,a.name)))),image);
  const layer=openLayer(h('div',{class:'overlay'},root),{name:'arkArtGallery',pausesClock:true});
  root.prepend(closeX('閉じる',()=>closeLayer(layer)));select('lounge','ラウンジ');
}
