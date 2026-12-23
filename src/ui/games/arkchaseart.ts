/** アーク（追いかけっこ版）の操作の絵の置き場。12-23 の納品は webp、12-13 の納品は png */
const WEBP_ART = new Set(['act_blackout', 'act_brew', 'act_crystal', 'act_disinfect', 'act_drug', 'act_emp', 'act_gather', 'act_mist', 'act_radar', 'act_sabotage', 'act_scream', 'act_target']);

/** n は拡張子なしの名前（act_lock_idle など） */
export const chaseArt = (n: string): string => `${import.meta.env.BASE_URL}assets/ui/ark/chase/${n}.${WEBP_ART.has(n.replace(/_(idle|pressed)$/, '')) ? 'webp' : 'png'}`;
