import { t } from '../../i18n/i18n';
import type { HallHooks } from '../hall';
/** 本体は卓上の連続進行。会場への帰還は導入の着席まで。登録は共通の live 時計を有効にする。 */
export function tbHall(): HallHooks {
  return { title:()=>t('eng.tb.name'), noReady:true, notes:()=>[], move:()=>{}, ready:()=>{}, approach:()=>null, talk:()=>[] };
}
