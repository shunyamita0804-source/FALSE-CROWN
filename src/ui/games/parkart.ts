/**
 * クラウン・パークの絵。置く物・オークションの品・池・客は public/assets/park/（足元は下から 5.9/100、光は左上から）、天気などの小さな印は SVG。
 */
import { assetUrl } from '../../assets/registry';
import { PARK_ITEMS, PARK_LOTS, type ParkGroup } from '../../matches/park_ai';

const url = (n: string) => assetUrl(`park/${n}`) ?? '';
/** 置く物・オークションの品の絵 */
export const parkIcon = (id: string): string => `<img src="${url(id)}" alt="" draggable="false">`;
export const parkBoard = () => url('board');
export const parkPond = () => url('pond');
const VISITORS = ['boy', 'girl', 'father', 'mother', 'grandpa', 'lady'];
/** 客の絵。入口から入る間はうしろ姿、着いたら正面 */
export const parkVisitor = (i: number, side: 'front' | 'back') => url(`visitor_${VISITORS[i % VISITORS.length]}_${side}`);
/** 競技の前に読んでおく絵 */
export const parkPictures = () => [...[...PARK_ITEMS, ...PARK_LOTS].map((i) => url(i.id)), parkBoard(), parkPond(), ...VISITORS.flatMap((_, i) => [parkVisitor(i, 'front'), parkVisitor(i, 'back')])];

const sun='<circle cx="12" cy="12" r="5.500" fill="#ffcf4d"/><path d="M12 1.500v3M12 19.500v3M1.500 12h3M19.500 12h3M4.600 4.600l2.100 2.100M17.300 17.300l2.100 2.100M4.600 19.400l2.100-2.100M17.300 6.700l2.100-2.100" stroke="#ffcf4d" stroke-width="2" stroke-linecap="round"/>';
const cloud='M6 15a4.500 4.500 0 0 1 .6-8.900A6 6 0 0 1 18 7.200A4 4 0 0 1 18 15z';
/** 天気などの小さな印 */
export const PARK_MARK = {sun:`<svg viewBox="0 0 24 24">${sun}</svg>`,rain:`<svg viewBox="0 0 24 24"><path d="${cloud}" fill="#b8c6e8"/><path d="M8 17l-1.500 4M12.500 17L11 21M17 17l-1.500 4" stroke="#6fb0ff" stroke-width="2" stroke-linecap="round"/></svg>`,cloud:`<svg viewBox="0 0 24 24"><g transform="translate(5 -3) scale(.75)">${sun}</g><path d="${cloud}" transform="translate(0 4)" fill="#dfe6f7"/></svg>`,
 wrench:'<svg viewBox="0 0 24 24"><path d="M21 6.500a5.500 5.500 0 0 1-7.500 5.100L6.500 20a2.500 2.500 0 0 1-3.600-3.500l8.300-7A5.500 5.500 0 0 1 17.500 3L14.500 6l3.500 3.500z" fill="#ffb35c"/></svg>',
 hammer:'<svg viewBox="0 0 24 24"><path d="M13.500 2.500l8 8l-2.500 2.500l-8-8zM8 8l3.500-3.500l8 8L16 16z" fill="#d8a24a"/><path d="M12 11l2 2l-9 9l-2.500-2.500z" fill="#a06a35"/></svg>',
 hint:'<svg viewBox="0 0 24 24"><path d="M12 2a7 7 0 0 0-4 12.700V17h8v-2.300A7 7 0 0 0 12 2z" fill="#ffd866"/><path d="M9 18.500h6M10 21h4" stroke="#ffd866" stroke-width="2" stroke-linecap="round"/></svg>'};

const gsvg = (d: string) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
/** 物の種類の印。色は文字の色（currentColor）で、小さくても形で見分けられるようにする。いつも種類の名前と一緒に出す */
export const PARK_GROUP_MARK: Record<ParkGroup, string> = {
  // コースターの山
  thrill: gsvg('<path d="M1.5 14C5 14 5.5 5.5 9.5 5.5S14 14 17 14s2.5-3 5.5-3" stroke-width="2.8"/><path d="M4.5 18.5v2.5M9.5 11v10M14.5 17.5v3.5M20 17v4" stroke-width="2"/>'),
  // 観覧車
  calm: gsvg('<circle cx="12" cy="10" r="6.5" stroke-width="2"/><path d="M12 10L7 22.5M12 10l5 12.5" stroke-width="2.2"/><g fill="currentColor" stroke="none"><circle cx="12" cy="3" r="2.4"/><circle cx="18.1" cy="6.5" r="2.4"/><circle cx="18.1" cy="13.5" r="2.4"/><circle cx="12" cy="17" r="2.4"/><circle cx="5.9" cy="13.5" r="2.4"/><circle cx="5.9" cy="6.5" r="2.4"/><circle cx="12" cy="10" r="2"/></g>'),
  // 店の日よけ
  shop: gsvg('<path d="M4 2.5h16l2.5 7a3.2 3.2 0 0 1-5.2 1.2a3.7 3.7 0 0 1-5.3 0a3.7 3.7 0 0 1-5.3 0A3.2 3.2 0 0 1 1.5 9.5z" fill="currentColor" stroke="none"/><path d="M4.5 13.5v7.5h15v-7.5" stroke-width="2.2"/><path d="M10 21v-5h4v5" stroke-width="2"/>'),
  // くまの顔
  mascot: gsvg('<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M5.5 2.5a4 4 0 0 0-2.7 7A9 9 0 0 0 2.5 13c0 5 4.2 8.5 9.5 8.5s9.5-3.5 9.5-8.5a9 9 0 0 0-.3-3.5a4 4 0 1 0-6-5.3a11 11 0 0 0-6.4 0A4 4 0 0 0 5.5 2.5zM8.3 10a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3zM15.7 10a1.5 1.5 0 1 1 0 3a1.5 1.5 0 0 1 0-3zM12 14.3c1.5 0 2.4.6 2.4 1.5S13 18 12 18s-2.4-1.3-2.4-2.2s.9-1.5 2.4-1.5z"/>'),
};
