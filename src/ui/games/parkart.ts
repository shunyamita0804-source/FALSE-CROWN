/**
 * クラウン・パークの絵。置く物・オークションの品・池・客は public/assets/park/（足元は下から 5.9/100、光は左上から）、天気などの小さな印は SVG。
 */
import { assetUrl } from '../../assets/registry';
import { PARK_ITEMS, PARK_LOTS } from '../../matches/park_ai';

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
