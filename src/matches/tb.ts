/** トラップ・ボックス。公開の発言、本人の位置情報、実カードを分離する。 */
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { Rng, type RngState } from '../core/rng';
import { deskPay } from '../core/desk';
import { t } from '../i18n/i18n';
import type { AiCtx, MatchEngine, StageInfo } from './types';
import DATA from '../data/tb.json';
import { TB_LEVEL } from '../data/difficulty';

export const TB_CONF = DATA;
export type TbKind = 'gem' | 'bomb' | 'empty';
export type TbRole = 'explorer' | 'saboteur';
export type TbPhase = 'preference' | 'role' | 'layout' | 'claim' | 'consult' | 'cut' | 'result' | 'done';
export interface TbCard { id: string; kind: TbKind }
export interface TbClaim { gems: number; bomb: boolean }
export interface TbQuestion { from: CharId; to: CharId; index: number; answer?: TbKind | 'unknown' }
export interface TbLine { id: number; game: number; round: number; who: CharId; type: 'claim' | 'ask' | 'answer' | 'call' | 'open' | 'declare' | 'key'; to?: CharId; index?: number; kind?: TbKind | 'unknown'; claim?: TbClaim; call?: 'openMe' | 'warn'; side?: TbRole; react?: number; why?: 'lie' | 'side'; note?: TbKeyNote | 'fooled' | 'knew' | 'held' | 'counter' | 'late' }
/** 鍵が渡った時の周りの一言（12-23）：疑う・名乗った人に渡った・自分の箱が選ばれなかった・開けた人が信じて渡した */
export type TbKeyNote = 'doubt' | 'known' | 'missed' | 'trust';
/** 名乗りへの返事を順に聞く窓（12-17）。名乗った人の次の席から1人ずつ、名乗り返すか黙るか */
export interface TbReact { id: number; by: CharId; side: TbRole; left: CharId[]; /** 黙った人 */ passed?: CharId[]; /** 後から別の人が名乗ったので、もう1度聞く（聞いた）人 */ again?: CharId[] }
export interface TbOpening { game: number; round: number; opener: CharId; owner: CharId; index: number; kind: TbKind; points: number }
export interface TbResult { game: number; winner: TbRole; why: 'bomb' | 'gems' | 'time'; roles: Partial<Record<CharId,TbRole>>; delta: Partial<Record<CharId,number>>; score: Partial<Record<CharId,number>>; cuts: number }
export interface TbEvidence { game: number; round: number; from: CharId; to: CharId; index: number; said: TbKind; actual: TbKind }
export interface TbState {
  players: CharId[]; priority: CharId[]; phase: TbPhase; stage: string; serial: number;
  game: number; round: number; rng: RngState; holder: CharId;
  score: Partial<Record<CharId,number>>; baseScore: Partial<Record<CharId,number>>;
  bank: Partial<Record<CharId,number>>; charges: { who: CharId; game: number; paid: boolean }[];
  preference: Partial<Record<CharId,TbRole|null>>; wonPreference: Partial<Record<CharId,boolean>>;
  roles: Partial<Record<CharId,TbRole>>; hands: Partial<Record<CharId,TbCard[]>>;
  arranged: Partial<Record<CharId,boolean>>; claims: Partial<Record<CharId,TbClaim>>;
  ready: Partial<Record<CharId,boolean>>; opened: Partial<Record<CharId,number[]>>;
  gems: number; cuts: number; cutsInRound: number; turn: number;
  question: TbQuestion|null; lines: TbLine[]; openings: TbOpening[]; results: TbResult[];
  evidence: TbEvidence[]; metrics: Partial<Record<CharId,{answers:number;lies:number}>>;
  live: boolean; release: boolean;
  /** 今の鍵の手番で聞いた札（同じ札を同じ手番で二度聞かない）。古い保存には無い */
  turnAsks?: { to: CharId; index: number }[];
  /** 手番・相談の時間切れ。質問・呼びかけをやめて、開ける・準備完了だけにする */
  timeUp?: boolean;
  /** この試合で名乗った陣営（最後の名乗り）。古い保存には無い */
  declared?: Partial<Record<CharId,TbRole>>;
  react?: TbReact|null;
}
export type TbMove =
  | { t:'prefer'; role:TbRole|null }
  | { t:'ready' }
  | { t:'arrange'; ids:string[] }
  | { t:'claim'; gems:number; bomb:boolean }
  | { t:'ask'; to:CharId; index:number }
  | { t:'answer'; kind:TbKind|'unknown' }
  | { t:'open'; to:CharId; index:number }
  | { t:'call'; to:CharId; call:'openMe'|'warn'; index?:number }
  | { t:'declare'; side:TbRole }
  | { t:'pass' };
export interface TbView {
  players:CharId[]; me:CharId|null; phase:TbPhase; stage:string; game:number; round:number;
  holder:CharId; turn:number; gems:number; cutsInRound:number; saboteurs:number;
  score:Partial<Record<CharId,number>>; role:TbRole|null; hand:TbCard[];
  remaining:Partial<Record<CharId,number>>; opened:Partial<Record<CharId,number[]>>;
  claims:Partial<Record<CharId,TbClaim>>; ready:Partial<Record<CharId,boolean>>;
  question:TbQuestion|null; lines:TbLine[]; openings:TbOpening[]; results:TbResult[];
  preference:TbRole|null|undefined; wonPreference:boolean|undefined; bank:number;
  live:boolean; evidence:TbEvidence[];
  turnAsks:{to:CharId;index:number}[]; timeUp:boolean;
  declared:Partial<Record<CharId,TbRole>>; react:TbReact|null;
  /** 画面の側だけが入れる、今の手番の残り時間。CPU 同士の対戦では無い */
  timeLeftMs?:number;
}
const A=DATA.approved, P=DATA.provisional, N=DATA.npc;
const kinds:TbKind[]=['gem','bomb','empty'];
const roles:TbRole[]=['explorer','saboteur'];
export const tbSaboteurs=(n:number)=>Math.max(1,Math.min(n-1,Math.round(n/3)));
const add=(s:TbState,p:CharId,n:number)=>{s.score[p]=(s.score[p]??0)+n;};
function touch(s:TbState, phase:TbPhase):void {s.phase=phase;s.stage=String(++s.serial);s.ready={};s.release=false;s.turnAsks=[];s.timeUp=false;s.react=null;}
const askedNow=(s:Pick<TbState,'turnAsks'>,to:CharId,index:number)=>(s.turnAsks??[]).some(a=>a.to===to&&a.index===index);
function line(s:TbState, l:Omit<TbLine,'id'|'game'|'round'>):void {s.lines.push({id:s.lines.length,game:s.game,round:s.round,...l});}
const all=(s:TbState, f:(p:CharId)=>boolean)=>s.players.every(f);
export function tbAvailable(s:Pick<TbState,'hands'|'opened'>,p:CharId):number[] {return (s.hands[p]??[]).flatMap((_,i)=>(s.opened[p]??[]).includes(i)?[]:[i]);}
export function tbCanOpen(s:TbState,p:CharId,to:CharId,index:number):boolean {return s.phase==='cut'&&!s.react?.left.length&&p===s.holder&&to!==p&&s.players.includes(to)&&(!s.question||s.question.answer!==undefined)&&Number.isInteger(index)&&tbAvailable(s,to).includes(index);}

function dealRound(s:TbState,cards:TbCard[]):void {
  const rng=new Rng(s.rng);rng.shuffle(cards);const n=cards.length/s.players.length;
  s.hands={};s.opened={};s.arranged={};s.claims={};s.question=null;s.cutsInRound=0;
  s.players.forEach((p,i)=>{s.hands[p]=cards.slice(i*n,(i+1)*n);});
  touch(s,'layout');
}
function dealRoles(s:TbState):void {
  const rng=new Rng(s.rng), cap=tbSaboteurs(s.players.length);
  const chosen:Partial<Record<CharId,TbRole>>={};s.wonPreference={};
  for(const r of roles){const want=rng.shuffle(s.players.filter(p=>s.preference[p]===r));for(const p of want.slice(0,r==='saboteur'?cap:s.players.length-cap)){chosen[p]=r;s.wonPreference[p]=true;}}
  const left=rng.shuffle(s.players.filter(p=>!chosen[p]));const need=cap-Object.values(chosen).filter(r=>r==='saboteur').length;
  left.forEach((p,i)=>{chosen[p]=i<need?'saboteur':'explorer';if(s.preference[p])s.wonPreference[p]=false;});
  s.roles=chosen;s.holder=rng.pick(s.players);s.round=0;s.gems=0;s.cuts=0;s.turn=0;
  const deck:TbCard[]=Array.from({length:s.players.length*A.cards},(_,i)=>({id:`${s.game}:${i}`,kind:i<s.players.length?'gem':i===s.players.length?'bomb':'empty'}));
  dealRound(s,deck);touch(s,'role');
}
function finishGame(s:TbState,winner:TbRole,why:TbResult['why']):void {
  for(const p of s.players)if(s.roles[p]===winner)add(s,p,A.winPoints);
  const delta:Partial<Record<CharId,number>>={};for(const p of s.players)delta[p]=(s.score[p]??0)-(s.baseScore[p]??0);
  s.results.push({game:s.game,winner,why,roles:{...s.roles},delta,score:{...s.score},cuts:s.cuts});
  s.question=null;touch(s,'result');
}
function openCard(s:TbState,p:CharId,to:CharId,index:number):void {
  const kind=s.hands[to]![index].kind;const pts=kind==='gem'?(s.roles[p]==='explorer'?A.gemPoints:A.saboteurGemPoints):kind==='bomb'?(s.roles[p]==='saboteur'?A.bombPoints:-A.bombPoints):0;
  add(s,p,pts);(s.opened[to]??=[]).push(index);s.cuts++;s.cutsInRound++;if(kind==='gem')s.gems++;
  s.openings.push({game:s.game,round:s.round,opener:p,owner:to,index,kind,points:pts});line(s,{who:p,type:'open',to,index,kind});
  for(const l of s.lines.filter(l=>l.game===s.game&&l.round===s.round&&l.type==='answer'&&l.who===to&&l.index===index&&l.kind!=='unknown')){
    if(l.kind!==kind&&!s.evidence.some(e=>e.game===s.game&&e.round===s.round&&e.from===to&&e.to===l.to&&e.index===index))s.evidence.push({game:s.game,round:s.round,from:to,to:l.to!,index,said:l.kind as TbKind,actual:kind});
  }
  s.holder=to;s.question=null;s.turn++;s.react=null;
  if(kind==='bomb'){finishGame(s,'saboteur','bomb');return;}
  if(s.gems===s.players.length){finishGame(s,'explorer','gems');return;}
  if(s.cutsInRound===s.players.length){
    if(s.round===A.rounds-1){finishGame(s,'saboteur','time');return;}
    const left=s.players.flatMap(q=>tbAvailable(s,q).map(i=>s.hands[q]![i]));s.round++;dealRound(s,left);
  }else touch(s,'cut');
}
export function tbView(s:TbState,p:CharId|'spectator'):TbView {
  const me=p==='spectator'?null:p;
  return {players:[...s.players],me,phase:s.phase,stage:s.stage,game:s.game,round:s.round,holder:s.holder,turn:s.turn,gems:s.gems,cutsInRound:s.cutsInRound,saboteurs:tbSaboteurs(s.players.length),score:{...s.score},role:me?s.roles[me]??null:null,hand:me?(s.hands[me]??[]).map(c=>({...c})):[],remaining:Object.fromEntries(s.players.map(q=>[q,tbAvailable(s,q).length])),opened:structuredClone(s.opened),claims:structuredClone(s.claims),ready:{...s.ready},question:s.question?{...s.question}:null,lines:s.lines.map(x=>({...x})),openings:s.openings.map(x=>({...x})),results:structuredClone(s.results),preference:me?s.preference[me]:undefined,wonPreference:me?s.wonPreference[me]:undefined,bank:me?s.bank[me]??0:0,live:s.live,evidence:s.evidence.map(e=>({...e})),turnAsks:(s.turnAsks??[]).map(a=>({...a})),timeUp:!!s.timeUp,declared:{...(s.declared??{})},react:s.react?{...s.react,left:[...s.react.left],again:[...(s.react.again??[])],passed:[...(s.react.passed??[])]}:null};
}
/** この回に、その人の札から出た宝石の数 */
const gemsOut=(v:TbView,o:CharId,game=v.game,round=v.round)=>v.openings.filter(t=>t.game===game&&t.round===round&&t.owner===o&&t.kind==='gem').length;
/** 言った宝石の数が、もう残りの札では足りない（多めに言ったのがばれた） */
export function tbOverclaimed(v:TbView,o:CharId,game=v.game,round=v.round):boolean {
  const claim=game===v.game&&round===v.round?v.claims[o]:v.lines.find(l=>l.game===game&&l.round===round&&l.who===o&&l.type==='claim')?.claim;
  if(!claim)return false;
  const out=v.openings.filter(t=>t.game===game&&t.round===round&&t.owner===o).length;
  return claim.gems>gemsOut(v,o,game,round)+A.cards-round-out;
}
/**
 * 申告の数をどれだけ当てにするか（0〜1）。残りの宝石から見て、めったに無い多さは話半分に聞く。もうばれた申告は当てにしない。
 * 前の試合で、探索者なのに多めに言っていた人は、次からも割り引く（2026-12-24：「全部宝石」と言い続けるだけで鍵が回ってきた）
 */
export function tbClaimCredit(v:TbView,o:CharId):number {
  const claim=v.claims[o];
  if(!claim||claim.gems<=1)return 1;
  if(tbOverclaimed(v,o))return 0;
  const size=A.cards-v.round,pool=(v.players.length-1)*size,before=v.gems-v.openings.filter(t=>t.game===v.game&&t.round===v.round&&t.kind==='gem').length;
  const gems=Math.max(0,v.players.length-before-v.hand.filter(c=>c.kind==='gem').length);
  const pick=(n:number,k:number)=>{let x=1;for(let i=0;i<k;i++)x*=(n-i)/(i+1);return k<0||k>n?0:x;};
  let tail=0;for(let k=claim.gems;k<=size;k++)tail+=pick(gems,k)*pick(pool-gems,size-k)/pick(pool,size);
  const habit=v.results.filter(r=>r.roles[o]==='explorer'&&Array.from({length:A.rounds},(_,i)=>i).some(i=>tbOverclaimed(v,o,r.game,i))).length;
  return Math.min(1,tail/N.claimRare)/(1+habit);
}
/** 難易度の段の数字（うまさだけ。見える情報は同じ） */
const lvOf=(ctx:AiCtx)=>TB_LEVEL[ctx.level??'normal'];
const honestTo=(ctx:AiCtx,to:CharId)=>!!ctx.trueAllies?.includes(to)||!!ctx.honestTo?.includes(to);
export function tbHonesty(ctx:AiCtx,to:CharId):number {
  if(honestTo(ctx,to))return 1;
  const p=ctx.personality;return Math.max(.08,Math.min(.98,DATA.npc.honestyBase+(p.honesty??50)*DATA.npc.honestyWeight+(p.scheming??50)*DATA.npc.schemingWeight+((ctx.friendship?.(to)??40)-40)*DATA.npc.trustWeight));
}
/**
 * 公開の情報と自分の役・手札だけから、ほかの人が妨害者である見込み（0〜1）を出す。乱数を使わない。
 * 12-17 本人：嘘がばれた人は妨害者だと疑われる（探索者は避け、妨害者は相方候補として見る）。名乗りは信じすぎない（探索者の偽の名乗りがある）。
 * 自分が妨害者なら、残りの妨害者（相方）がほかの人の中に何人いるかで割り振る
 */
export function tbBeliefs(v:TbView,ctx:AiCtx):Partial<Record<CharId,number>> {
  const self=ctx.self,others=v.players.filter(p=>p!==self);
  const n=Math.max(0,v.saboteurs-(v.role==='saboteur'?1:0));
  const score:Partial<Record<CharId,number>>={};
  // 妨害者だと名乗った人数が、残りの妨害者の人数とちょうど同じなら、ほぼその人たち（12-22 本人：2人とも名乗ったら残りの4人で回すはず）。
  // 多い時は誰かが偽って名乗っているので、1人ずつは信じきらない
  // 多い時は、返事で乗ってきた人より、自分から言い出した人の方が本物らしい（探索者が自分から言い出しても、鍵も番号も手に入らない）
  const rootSab=(q:CharId)=>v.lines.some(l=>l.game===v.game&&l.type==='declare'&&l.side==='saboteur'&&l.who===q&&l.react===undefined);
  const named=others.filter(q=>v.declared[q]==='saboteur').length;
  for(const q of others){
    let x=0;
    const lies=v.evidence.filter(e=>e.game===v.game&&e.from===q).length;x+=lies*1.3;
    const told=v.lines.filter(l=>l.game===v.game&&l.who===q&&l.type==='answer'&&l.kind!=='unknown');
    let truths=0;for(const l of told){const o=v.openings.find(o=>o.game===v.game&&o.round===l.round&&o.owner===q&&o.index===l.index);if(o&&o.kind===l.kind)truths++;}
    // 本当を言った分だけ信用が増える（上限あり）。自分から妨害者だと名乗った人は、前に本当を言っていても割り引かない
    if(v.declared[q]!=='saboteur')x-=Math.min(.75,truths*.3);
    const d=v.declared[q];if(d==='saboteur')x+=named===n&&n>0?(v.role==='saboteur'?2:2.4):1.2+(rootSab(q)?N.rootReal/(1+tbFakedBefore(v,q)):0);else if(d==='explorer')x-=.35;
    const gemsOpened=v.openings.filter(o=>o.game===v.game&&o.opener===q&&o.kind==='gem').length;x-=gemsOpened*.15;
    const claim=v.claims[q];if(claim){if(gemsOut(v,q)>claim.gems)x+=.7;}
    // 多めに言ったのがばれた回（この試合の前の回も）。探索者は宝石の数を盛らない
    for(let i=0;i<=v.round;i++)if(tbOverclaimed(v,q,v.game,i))x+=N.overclaim;
    // 妨害者だと名乗った自分に、名乗った後で鍵を渡してきた人は相方らしい（探索者なら、名乗った人の箱は避ける）
    if(v.role==='saboteur'&&v.declared[self]==='saboteur'){const at=v.lines.find(l=>l.game===v.game&&l.who===self&&l.type==='declare'&&l.side==='saboteur')?.id??Infinity;if(v.lines.some(l=>l.id>at&&l.type==='open'&&l.who===q&&l.to===self))x+=N.passBack;}
    // 探索者から見て：妨害者だと名乗っている人の箱をわざわざ開けて鍵を渡した人は、その相方かもしれない（宝石が足りない最後のラウンドは仕方がないので数えない）
    if(v.role==='explorer')for(const o of v.lines)if(o.game===v.game&&o.type==='open'&&o.who===q&&o.round<A.rounds-1&&o.to!==self&&v.lines.filter(l=>l.game===v.game&&l.id<o.id&&l.who===o.to&&l.type==='declare').at(-1)?.side==='saboteur')x+=N.fedSaboteur;
    x-=((ctx.relation(q).trust??50)-50)/250;
    score[q]=x*lvOf(ctx).read;
  }
  // 残りの妨害者 n 人の組み合わせ全部を重みで数え、その人が入っている割合を出す（1人が確実に怪しくても、もう1人の見込みは消えない）
  const w=others.map(q=>Math.exp(score[q]!));
  const combos=(ws:number[],k:number)=>{const e=[1,...Array<number>(k).fill(0)];for(const x of ws)for(let j=k;j>0;j--)e[j]+=e[j-1]*x;return e[k];};
  const whole=n>0?combos(w,n):1;
  const out:Partial<Record<CharId,number>>={};others.forEach((q,i)=>{out[q]=Math.max(.02,Math.min(.97,n>0?w[i]*combos(w.filter((_,j)=>j!==i),n-1)/whole:0));});
  return out;
}
/** 前の試合までに、探索者なのに妨害者だと名乗った回数（役は試合の後に公開される） */
export const tbFakedBefore=(v:Pick<TbView,'results'|'lines'>,q:CharId):number=>v.results.filter(r=>r.roles[q]==='explorer'&&v.lines.some(l=>l.game===r.game&&l.who===q&&l.type==='declare'&&l.side==='saboteur')).length;
/** 嘘をつく強さ（0.15〜0.95）。腹黒いほど上手に、素直な人ほど顔に出る（嘘が減る） */
function lieScale(ctx:AiCtx):number {const p=ctx.personality;return Math.max(.15,Math.min(.95,(.35+(p.scheming??50)/100*.6-((p.honesty??50)-50)/100*.4)*lvOf(ctx).lie));}
const thisGame=(v:TbView)=>v.lines.filter(l=>l.game===v.game);
/** 名乗った回数（1試合2回まで） */
export const tbDeclares=(v:Pick<TbView,'lines'|'game'>,p:CharId)=>v.lines.filter(l=>l.game===v.game&&l.who===p&&l.type==='declare').length;
/** 相方と見なす相手：妨害者を名乗り、自分の見込みでも妨害者らしい人（自分が妨害者の時だけ） */
function partnerOf(v:TbView,b:Partial<Record<CharId,number>>):CharId|undefined {
  if(v.role!=='saboteur')return undefined;
  return v.players.filter(q=>q!==v.me&&v.declared[q]==='saboteur'&&(b[q]??0)>=.45).sort((a,c)=>(b[c]??0)-(b[a]??0))[0];
}
/** この見込み以上の人は、妨害者と分かったものとして動く（鍵を渡さない・札を教えない） */
const KNOWN=.7;
/** 回答：探索者は基本本当。爆弾は妨害者らしい人には隠す。妨害者は鍵がほしくて嘘で開けさせる（序盤は本当を言って信用を貯める） */
function tbAnswer(v:TbView,ctx:AiCtx,b:Partial<Record<CharId,number>>):TbKind|'unknown' {
  const q=v.question!,actual=v.hand[q.index].kind,asker=q.from,lie=lieScale(ctx);
  if(honestTo(ctx,asker))return actual;
  const sus=b[asker]??.4;
  if(v.role==='explorer'){
    // 妨害者らしい人には、どの札でもときどき答えない（「答えない＝爆弾」と読まれないように）
    if(actual!=='bomb')return sus>.5&&ctx.rng.chance(sus>=KNOWN?.6:.25)?'unknown':actual;
    // 自分の爆弾を仲間（ほかの探索者）が開けたら負けるので「宝石」とは言わない。信じられる人には教え、そうでなければ空箱と言うか、はぐらかす
    if(sus<.22)return 'bomb';
    return ctx.rng.chance(.68+lie*.25)?'empty':'unknown';
  }
  // 妨害者：相方と見なした人には本当のこと（爆弾の場所も）
  if(partnerOf(v,b)===asker)return actual;
  const early=v.round===0&&v.evidence.filter(e=>e.game===v.game&&e.from===ctx.self).length===0;
  if(actual==='bomb')return ctx.rng.chance(.45+lie*.5)?'gem':ctx.rng.chance(.5)?'empty':'unknown';
  if(actual==='gem'){if(early&&ctx.rng.chance(.35+lie*.4))return 'gem';return ctx.rng.chance(.12+lie*.45)?(ctx.rng.chance(.6)?'empty':'bomb'):'gem';}
  const hasBomb=v.hand.some((c,i)=>c.kind==='bomb'&&!(v.opened[ctx.self]??[]).includes(i));
  return ctx.rng.chance((hasBomb?.35:.15)+lie*.4)?'gem':'empty';
}
/** この名乗りに、先に「自分も妨害者だ」と返した人（いちばん新しい人） */
export const tbRival=(v:Pick<TbView,'lines'|'game'|'react'>,self:CharId):CharId|undefined=>v.react?[...v.lines].reverse().find(l=>l.game===v.game&&l.type==='declare'&&l.react===v.react!.id&&l.side==='saboteur'&&l.who!==self)?.who:undefined;
/** 場を読む力（0〜1）：観察と戦略が高いほど、名乗る・黙るの損得を間違えない */
const readOf=(ctx:AiCtx)=>Math.max(0,Math.min(1,(ctx.stats.observation+ctx.stats.strategy-6)/12*lvOf(ctx).read));
/**
 * 名乗りへの返事。基本は自分の陣営が得をする方を選ぶ（2026-12-25 本人「本物は名乗り出た方が強い。それぞれの陣営が有利になる動きを基本はする」）。
 * - 妨害者：名乗り出て相方と鍵をつなぐ。偽物が先に名乗った時こそ、黙ると鍵が偽物へ流れるので対抗する。黙って泳がせるのは、
 *   第1ラウンドで自分が爆弾を持っていない時（急いで名乗っても2人とも締め出されるだけで、後から名乗る方が得。自動対戦で確かめた）が中心
 * - 探索者：妨害者が鍵を持っている時、偽って名乗って鍵を取り上げることがある（裏の裏）
 * 前の試合で偽って名乗った人の名乗りには、読める人ほど乗らない（毎試合同じ手で釣られないように）。
 * 読みの弱い人ほど損得を取り違え、度胸のある人ほど名乗る（全員が同じ手だと、黙った人・名乗った人から役が読めてしまう）
 */
function tbReact(v:TbView,ctx:AiCtx,b:Partial<Record<CharId,number>>):TbMove {
  const r=v.react!,p=ctx.personality,lie=lieScale(ctx),self=ctx.self;
  if(r.side!=='saboteur'||tbDeclares(v,self)>=2||v.declared[self])return {t:'pass'};
  const rival=tbRival(v,self),again=!!r.again?.includes(self),key=v.holder===r.by;
  const too=(x:number):TbMove=>ctx.rng.chance(Math.max(0,Math.min(1,x)))?{t:'declare',side:'saboteur'}:{t:'pass'};
  if(v.role==='saboteur'){
    const bomb=v.hand.some((c,i)=>c.kind==='bomb'&&!(v.opened[self]??[]).includes(i));
    const best=rival?(!bomb&&v.round===0?N.rivalEarly:N.rivalReply):key?N.replyKey:N.replyOff;
    return too(best+(.5-best)*(1-readOf(ctx))*N.misread+((p.risk??50)-50)/400+((b[r.by]??.4)-.4)*.3-Math.min(2,tbFakedBefore(v,r.by))*N.onceBitten*readOf(ctx));
  }
  // 探索者の偽の名乗りは、妨害者から鍵を取り上げ、爆弾の番号を言わせるため。鍵を持っていない人の名乗りに乗っても得がない
  return too((N.fakeReactBase+lie*N.fakeReactLie+(ctx.stats.acting-5)*.02)*(key?1:.3)*(rival?.6:1)*(again?N.fakeAgain:1));
}
/**
 * 自分から名乗るか：妨害者は鍵を持っている時に名乗って相方を探す（相方が名乗り返せば、鍵と爆弾の番号を渡せる）。
 * 鍵が無い時に名乗ると、探索者は二度と鍵を渡さなくなるので、めったに名乗らない。
 * 偽って名乗った探索者は、鍵を取り上げた後に「実は探索者」と明かすことがある
 */
function wantDeclare(v:TbView,ctx:AiCtx):TbRole|null {
  const mine=tbDeclares(v,ctx.self),holding=v.holder===ctx.self,p=ctx.personality;
  if(v.role==='explorer')return mine===1&&holding&&v.declared[ctx.self]==='saboteur'&&ctx.rng.chance(.6)?'explorer':null;
  // 相方が見つからなかった妨害者も「実は探索者」と取り消すことがある（取り消した人が必ず探索者、と読まれないように）
  if(mine===1&&v.declared[ctx.self]==='saboteur'&&!v.players.some(q=>q!==ctx.self&&v.declared[q]==='saboteur'))return ctx.rng.chance(N.takeBack*lieScale(ctx))?'explorer':null;
  if(mine>=1||v.declared[ctx.self])return null;
  const hasBomb=v.hand.some((c,i)=>c.kind==='bomb'&&!(v.opened[ctx.self]??[]).includes(i));
  const late=v.round>=1||v.cutsInRound>=3;
  // もう誰かが妨害者だと名乗っているなら、鍵を持った今が名乗り返す時
  const mate=v.players.some(q=>q!==ctx.self&&v.declared[q]==='saboteur');
  const base=N.declareBase+(p.scheming??50)/100*.3+((p.risk??50)-50)/200+(late?.15:0)+(mate&&holding?.25:0);
  return ctx.rng.chance(base*(holding?1:.25)*(hasBomb?1:.45))?'saboteur':null;
}
/** 1回の手番で聞く回数の上限（1〜3）。観察・戦略が高い人、慎重な人ほど確かめる */
export function tbAskBudget(ctx:AiCtx):number {
  const st=ctx.stats,p=ctx.personality;
  return Math.max(1,Math.min(3,1+(st.observation+st.strategy>=13?1:0)+((p.risk??50)<45||(p.suspicion??50)>=60?1:0)+lvOf(ctx).ask));
}
export function tbAi(v:TbView,ctx:AiCtx):TbMove {
  const b=['cut','consult'].includes(v.phase)?tbBeliefs(v,ctx):{};
  if(v.react&&v.react.left[0]===ctx.self)return tbReact(v,ctx,b);
  if(v.question&&v.question.to===ctx.self&&v.question.answer===undefined)return {t:'answer',kind:tbAnswer(v,ctx,b)};
  if(v.phase==='preference')return {t:'prefer',role:v.bank>=A.roleCost&&ctx.pieces>=A.roleCost&&ctx.rng.chance(Math.max(.03,Math.min(.8,DATA.npc.buyBase+((ctx.personality.risk??50)-50)/200-((ctx.personality.greed??50)-50)/250)))?(ctx.rng.chance((ctx.personality.scheming??50)/100)?'saboteur':'explorer'):null};
  const myBomb=v.hand.findIndex((c,i)=>c.kind==='bomb'&&!(v.opened[ctx.self]??[]).includes(i));
  if(v.phase==='consult'){
    if(v.timeUp)return {t:'ready'};
    const said=thisGame(v).some(l=>l.round===v.round&&l.who===ctx.self&&(l.type==='call'||l.type==='declare'));
    if(said)return {t:'ready'};
    {const side=wantDeclare(v,ctx);if(side)return {t:'declare',side};}
    // 嘘がばれた人には注意を（探索者）。妨害者は相方の気を引くため自分の箱を勧める
    // もう2人が注意した相手には、重ねて言わない（同じ注意が3人以上続くと間延びする）
    const warned=(q:CharId)=>thisGame(v).filter(l=>l.round===v.round&&l.type==='call'&&l.call==='warn'&&l.to===q).length>=2;
    const liar=v.players.find(q=>q!==ctx.self&&!warned(q)&&v.evidence.some(e=>e.game===v.game&&e.from===q)&&(b[q]??0)>.5);
    // 名乗っていない妨害者も、探索者らしく見せるために同じ注意をする（注意した人が必ず探索者、と読まれないように）
    const pose=v.role==='saboteur'&&!v.declared[ctx.self]?N.poseWarn*(.4+lieScale(ctx)):0;
    if(liar&&ctx.rng.chance(v.role==='explorer'?.6:pose))return {t:'call',to:liar,call:'warn'};
    // 妨害者だと名乗った人には鍵を渡さないよう、残りの人へ呼びかける
    const named=v.players.filter(q=>q!==ctx.self&&!warned(q)&&v.declared[q]==='saboteur'&&(b[q]??0)>=KNOWN);
    if(named.length&&ctx.rng.chance(v.role==='explorer'?.4:pose))return {t:'call',to:ctx.rng.pick(named),call:'warn'};
    // 妨害者は、爆弾が無くても鍵が来れば得をする。探索者は、自分の箱に爆弾がある時は勧めない（仲間が開けて負ける。2026-12-25）
    const useful=v.role==='saboteur'?!v.declared[ctx.self]||myBomb>=0:myBomb<0&&v.hand.some(c=>c.kind==='gem');
    if(useful&&ctx.rng.chance(v.role==='saboteur'?.25+lieScale(ctx)*.2:.45))return {t:'call',to:ctx.self,call:'openMe'};
    return {t:'ready'};
  }
  if(v.phase==='role'||v.phase==='result')return {t:'ready'};
  if(v.phase==='layout')return {t:'arrange',ids:ctx.rng.shuffle(v.hand.map(c=>c.id))};
  if(v.phase==='claim'){
    const real={gems:v.hand.filter(c=>c.kind==='gem').length,bomb:v.hand.some(c=>c.kind==='bomb')};
    // 全員に聞こえる名乗り：主人公に嘘をつかない人は、本当の事を言う（双子どうしの真同盟は、相方が事情を知っているだけなので変えない）
    if(v.players.includes('hero')&&ctx.self!=='hero'&&honestTo(ctx,'hero')||ctx.self==='hero'&&v.players.some(p=>p!==ctx.self&&honestTo(ctx,p)))return {t:'claim',...real};
    const lie=lieScale(ctx);
    // 探索者：宝石の数は本当。爆弾は妨害者に場所の見当をつけさせないよう、隠すことが多い
    if(v.role==='explorer')return {t:'claim',gems:real.gems,bomb:real.bomb&&ctx.rng.chance(.2)};
    // 妨害者：宝石を多めに言って開けさせる・爆弾は隠す
    if(ctx.rng.chance(.3+lie*.5))return {t:'claim',gems:Math.min(v.hand.length,real.gems+1+(ctx.rng.chance(.3)?1:0)),bomb:false};
    return {t:'claim',gems:real.gems,bomb:false};
  }
  if(v.phase==='cut'){
    const q=v.question;
    const candidates=v.players.filter(p=>p!==ctx.self).flatMap(to=>Array.from({length:v.hand.length},(_,index)=>({to,index})).filter(x=>!(v.opened[x.to]??[]).includes(x.index)));
    if(!candidates.length)return {t:'ready'};
    const partner=partnerOf(v,b);
    // 名乗った妨害者で爆弾を持つ：相方が名乗り出たら、自分の爆弾の番号を教える（まだなら）
    if(!v.timeUp&&partner&&myBomb>=0&&!thisGame(v).some(l=>l.round===v.round&&l.who===ctx.self&&l.type==='call'&&l.index===myBomb))return {t:'call',to:ctx.self,call:'openMe',index:myBomb};
    // 爆弾を持つ妨害者は、鍵を持った時に名乗る
    if(!v.timeUp&&!q){const side=wantDeclare(v,ctx);if(side)return {t:'declare',side};}
    const unopened=candidates.length,gemsLeft=v.players.length-v.gems;
    const pg0=Math.min(.9,gemsLeft/Math.max(1,unopened+v.hand.length)),pb0=1/Math.max(2,unopened+v.hand.length);
    // 最後のラウンドの終わりぎわ：信じられる人の申告だけでは宝石が足りないなら、妨害者らしい人の箱も開けるしかない
    const openedGems=(o:CharId)=>v.openings.filter(t=>t.game===v.game&&t.round===v.round&&t.owner===o&&t.kind==='gem').length;
    const safeGems=v.hand.filter((c,i)=>c.kind==='gem'&&!(v.opened[ctx.self]??[]).includes(i)).length+v.players.filter(o=>o!==ctx.self&&(b[o]??.4)<KNOWN).reduce((a,o)=>a+Math.max(0,(v.claims[o]?.gems??0)-openedGems(o)),0);
    const forced=v.role==='explorer'&&v.round===A.rounds-1&&safeGems<gemsLeft&&v.cutsInRound>=v.players.length-2;
    const rating=(x:{to:CharId;index:number})=>{
      const o=x.to,sab=b[o]??.4,rel=partner===o?.92:Math.max(.08,1-sab*.9);
      const answer=[...v.lines].reverse().find(l=>l.game===v.game&&l.round===v.round&&l.who===o&&l.type==='answer'&&l.index===x.index);
      const hint=[...v.lines].reverse().find(l=>l.game===v.game&&l.round===v.round&&l.who===o&&l.type==='call'&&l.call==='openMe'&&l.index===x.index);
      const claim=v.claims[o],n=Math.max(1,v.remaining[o]??v.hand.length);
      const claimGems=Math.max(0,(claim?.gems??1)-v.openings.filter(t=>t.game===v.game&&t.round===v.round&&t.owner===o&&t.kind==='gem').length);
      const trust=rel*tbClaimCredit(v,o);
      let pg=pg0*(1-trust)+trust*Math.min(.95,claimGems/n),pb=pb0*(claim?.bomb?1+rel*2:1);
      if(answer?.kind==='gem'){pg=rel+(1-rel)*.15;pb=(1-rel)*.45;}
      else if(answer?.kind==='bomb'){pb=rel;pg=(1-rel)*.4;}
      else if(answer?.kind==='empty'){pg=(1-rel)*.35;pb=(1-rel)*.3;}
      else if(answer?.kind==='unknown'){pb=Math.max(pb,.22);}
      // 名乗った妨害者が「開けて」と言った自分の札は、爆弾の見込みが高い
      if(hint&&v.declared[o]==='saboteur')pb=Math.max(pb,.5+.4*(partner===o?1:sab));
      // 爆弾は1つだけ。自分が持っているなら、ほかの人の箱には無い（12-22 本人：爆弾を持っているのに人の箱へ当てに行った）
      if(myBomb>=0)pb=0;
      // 鍵は開けた札の持ち主へ渡る。探索者は探索者らしい人へ、妨害者は相方へ渡したい
      const key=v.role==='saboteur'?(partner===o?1:sab*.6-.3):(1-sab)-sab;
      // 相方が分かったら妨害者どうしで鍵を回す（爆弾を持っている時は必ず相方へ）。探索者は、妨害者と分かった人には渡さず残りの人で回す
      const objective=v.role==='saboteur'?pb*5-pg*1.2+key*(partner===o?(myBomb>=0?6:2.4):.8):pg*2-pb*6+key*1.0-(sab>=KNOWN&&!forced?5*sab:0);
      return {r:objective+ctx.rng.gauss(0,lvOf(ctx).blur*ctx.noise*(.05+(10-ctx.stats.observation)*.005+(10-ctx.stats.strategy)*.003)),pg,pb};
    };
    const sorted=candidates.map(x=>({x,...rating(x)})).sort((a,c)=>c.r-a.r);const top=sorted[0],best=top.x;
    if(q&&q.answer===undefined)return {t:'open',...best};
    // 質問は手番の時間の中で何回でも（12-17）。聞く回数は観察・戦略・慎重さで1〜3回。残り時間が少なければ開ける
    const asked=(x:{to:CharId;index:number})=>v.turnAsks.some(a=>a.to===x.to&&a.index===x.index);
    const timeOk=v.timeLeftMs===undefined||v.timeLeftMs>P.npcAskReserveMs;
    const convincing=v.role==='saboteur'?top.pb>=.4||top.pg<.25:top.pg>=.5&&top.pb<.15;
    if(!v.timeUp&&timeOk&&v.turnAsks.length<tbAskBudget(ctx)&&!(partner===best.to&&top.pb>=.5)){
      if(!asked(best))return {t:'ask',to:best.to,index:best.index};
      if(!convincing){const other=sorted.slice(1,4).find(y=>!asked(y.x));if(other)return {t:'ask',to:other.x.to,index:other.x.index};}
    }
    return {t:'open',...best};
  }
  return {t:'ready'};
}
function validate(s:TbState,p:CharId,m:TbMove):boolean {
  if(!s.players.includes(p)||!m||typeof m!=='object'||s.phase==='done')return false;
  const sides:TbRole[]=['explorer','saboteur'];
  // 名乗りへの返事の番：名乗り返すか、黙るかだけ
  if(s.react?.left.length){if(s.react.left[0]!==p)return false;return m.t==='pass'||m.t==='declare'&&sides.includes(m.side)&&tbDeclares(s,p)<2;}
  if(m.t==='pass')return false;
  // 名乗る（12-17）：相談と開封の時間に、質問の答え待ちでなければ。1試合2回まで
  if(m.t==='declare')return ['consult','cut'].includes(s.phase)&&!s.timeUp&&(s.phase!=='consult'||!s.ready[p])&&sides.includes(m.side)&&(!s.question||s.question.answer!==undefined)&&tbDeclares(s,p)<2;
  if(m.t==='call')return ['consult','cut'].includes(s.phase)&&!s.timeUp&&s.players.includes(m.to)&&['openMe','warn'].includes(m.call)&&(!s.question||s.question.answer!==undefined)&&(m.index===undefined||m.call==='openMe'&&m.to===p&&Number.isInteger(m.index)&&tbAvailable(s,p).includes(m.index));
  // 質問は鍵の持ち主だけ、手番の時間の中なら何回でも（12-17 本人：回数ではなく時間で区切る）。同じ札を同じ手番で二度は聞かない
  if(m.t==='ask')return s.phase==='cut'&&p===s.holder&&!s.timeUp&&s.players.includes(m.to)&&m.to!==p&&(!s.question||s.question.answer!==undefined)&&Number.isInteger(m.index)&&tbAvailable(s,m.to).includes(m.index)&&!askedNow(s,m.to,m.index);
  if(s.question?.answer===undefined&&s.question?.to===p)return m.t==='answer'&&[...kinds,'unknown'].includes(m.kind);
  if(s.phase==='cut')return m.t==='open'&&tbCanOpen(s,p,m.to,m.index);
  if(s.phase==='preference')return m.t==='prefer'&&s.preference[p]===undefined&&(m.role===null||(roles.includes(m.role)&&(s.bank[p]??0)>=A.roleCost));
  if(s.phase==='layout')return m.t==='arrange'&&!s.arranged[p]&&Array.isArray(m.ids)&&m.ids.length===s.hands[p]!.length&&new Set(m.ids).size===m.ids.length&&m.ids.every(id=>s.hands[p]!.some(c=>c.id===id));
  if(s.phase==='claim')return m.t==='claim'&&!s.claims[p]&&Number.isInteger(m.gems)&&m.gems>=0&&m.gems<=s.hands[p]!.length&&typeof m.bomb==='boolean';
  return m.t==='ready'&&!s.ready[p]&&['role','consult','result'].includes(s.phase);
}
export const TB:MatchEngine<TbState,TbMove,TbView>={
  id:'tb',get name(){return t('eng.tb.name');},kind:'main',minPlayers:5,maxPlayers:7,
  get summary(){return t('eng.tb.summary');},get rules(){return Array.from({length:8},(_,i)=>t(`tb.rules.${i}`));},
  init(players,rng,opts={}){
    if(players.length<5||players.length>7||new Set(players).size!==players.length)throw Error('tb: players');
    const s:TbState={players:[...players],priority:[...((opts.priority as CharId[]|undefined)??players)],phase:'preference',stage:'0',serial:0,game:0,round:0,rng:{s:rng.int(0,0xffffffff)},holder:players[0],score:Object.fromEntries(players.map(p=>[p,0])),baseScore:{},bank:{...((opts.bank as Partial<Record<CharId,number>>|undefined)??{})},charges:[],preference:{},wonPreference:{},roles:{},hands:{},arranged:{},claims:{},ready:{},opened:{},gems:0,cuts:0,cutsInRound:0,turn:0,question:null,lines:[],openings:[],results:[],evidence:[],metrics:{},live:false,release:false};
    return s;
  },
  settle(game:GameState,s){
    // 自動対戦はGameState.matchへslotを置かずに呼ぶ。窓口の記録もこの競技の鍵で精算する。
    const previous=game.match;
    if(previous?.id!=='tb'||previous.state!==s)game.match={id:'tb',day:game.day,kind:'main',players:[...s.players],state:s,stageLeft:0};
    try{for(const c of s.charges)if(!c.paid){if(!deskPay(game,c.who,A.roleCost,'tb:role'))throw Error('tb: role payment could not settle');c.paid=true;}}finally{game.match=previous;}
  },
  live(s){s.live=true;},
  // 開封の手番と相談（雑談）は、画面の側が NPC を1人ずつ間をあけて動かす（吹き出しを1人ずつ読めるように）
  held(s,p){return s.live&&(s.phase==='cut'||s.phase==='consult'||!!s.react?.left.length)&&!s.release&&p!=='hero';},
  open(s,p){return s.live&&p==='hero'&&s.phase!=='done';},
  unhold(s){s.release=true;},
  timeUp(s){if(s.phase==='cut'||s.phase==='consult')s.timeUp=true;},
  pending(s){if(s.phase==='done')return [];if(s.react?.left.length)return [s.react.left[0]];if(s.question&&s.question.answer===undefined)return [s.question.to];if(s.phase==='cut')return [s.question&&s.question.answer===undefined?s.question.to:s.holder];return s.players.filter(p=>s.phase==='preference'?s.preference[p]===undefined:s.phase==='layout'?!s.arranged[p]:s.phase==='claim'?!s.claims[p]:!s.ready[p]);},
  stage(s):StageInfo {const seconds=s.phase==='cut'?A.turnSec:s.phase==='consult'?A.consultSec:s.phase==='done'?0:P[`${s.phase}Sec` as keyof typeof P]??15;return {label:t(`tb.stage.${s.phase}`,{g:s.game+1,r:s.round+1}),time:Number(seconds)*1000};},
  validate,
  defaultMove(s,p){if(s.react?.left[0]===p)return {t:'pass'};if(s.question&&s.question.to===p&&s.question.answer===undefined)return {t:'answer',kind:'unknown'};if(s.phase==='preference')return {t:'prefer',role:null};if(s.phase==='layout')return {t:'arrange',ids:s.hands[p]!.map(c=>c.id)};if(s.phase==='claim')return {t:'claim',gems:s.hands[p]!.filter(c=>c.kind==='gem').length,bomb:s.hands[p]!.some(c=>c.kind==='bomb')};if(s.phase==='cut'){if(s.question&&s.question.to===p&&s.question.answer===undefined)return {t:'answer',kind:'unknown'};const options=s.players.filter(q=>q!==p).flatMap(to=>tbAvailable(s,to).map(index=>({to,index})));return {t:'open',...new Rng(s.rng).pick(options)};}return {t:'ready'};},
  submit(s,p,m){
    if(!validate(s,p,m))throw Error('tb: illegal move');
    if(m.t==='call'){
      // 注意の理由（嘘がばれた／妨害者だと名乗った）を残し、言い方を合わせる
      const why=m.call!=='warn'?undefined:s.evidence.some(e=>e.game===s.game&&e.from===m.to)?'lie' as const:s.declared?.[m.to]==='saboteur'?'side' as const:undefined;
      line(s,{who:p,type:'call',to:m.to,call:m.call,...(m.index!==undefined?{index:m.index}:{}),...(why?{why}:{})});return;
    }
    if(m.t==='pass'){const r=s.react!;r.left.shift();(r.passed??=[]).push(p);if(!r.left.length)s.react=null;return;}
    if(m.t==='declare'){
      const reacting=s.react?.left[0]===p;
      // 言い方は、全員に見えている流れだけで決める（先に名乗り返した人がいる＝対抗、前の名乗りの時は黙っていた＝後から）。本当の役は見ない
      const rival=reacting&&m.side==='saboteur'?tbRival({lines:s.lines,game:s.game,react:s.react!},p):undefined;
      const late=m.side==='saboteur'&&!tbDeclares(s,p)&&s.lines.some(l=>l.game===s.game&&l.type==='declare'&&l.side==='saboteur'&&l.who!==p&&l.react===undefined&&s.declared?.[l.who]==='saboteur'&&(!reacting||l.id<s.react!.id));
      line(s,{who:p,type:'declare',side:m.side,...(reacting?{react:s.react!.id}:{}),...(rival?{to:rival,note:'counter' as const}:late?{note:'late' as const}:{})});(s.declared??={})[p]=m.side;
      if(reacting){
        const r=s.react!;r.left.shift();
        // 後から別の人が妨害者だと名乗ったら、先に黙った人にも1度だけ聞き直す（席順だけで、本物が言い返せなくなっていた。2026-12-25）。主人公は「名乗る」からいつでも言えるので聞き直さない
        if(r.side==='saboteur'&&m.side==='saboteur'){const back=(r.passed??[]).filter(q=>q!=='hero'&&!r.again?.includes(q)&&!s.declared![q]&&tbDeclares(s,q)<2);r.left.push(...back);(r.again??=[]).push(...back);}
        if(!r.left.length)s.react=null;return;
      }
      const at=s.players.indexOf(p),order=[...s.players.slice(at+1),...s.players.slice(0,at)];
      s.react={id:s.lines.length-1,by:p,side:m.side,left:order};return;
    }
    if(m.t==='ask'){s.question={from:p,to:m.to,index:m.index};(s.turnAsks??=[]).push({to:m.to,index:m.index});line(s,{who:p,type:'ask',to:m.to,index:m.index});return;}
    if(m.t==='answer'){const q=s.question!;q.answer=m.kind;line(s,{who:p,type:'answer',to:q.from,index:q.index,kind:m.kind});const metrics=s.metrics[p]??={answers:0,lies:0};metrics.answers++;if(m.kind!=='unknown'&&s.hands[p]![q.index].kind!==m.kind)metrics.lies++;s.release=false;return;}
    if(m.t==='open'){openCard(s,p,m.to,m.index);return;}
    if(m.t==='prefer'){s.preference[p]=m.role;if(m.role){s.bank[p]=(s.bank[p]??0)-A.roleCost;s.charges.push({who:p,game:s.game,paid:false});}if(all(s,q=>s.preference[q]!==undefined))dealRoles(s);return;}
    if(m.t==='arrange'){const hand=s.hands[p]!;s.hands[p]=m.ids.map(id=>hand.find(c=>c.id===id)!);s.arranged[p]=true;if(all(s,q=>!!s.arranged[q]))touch(s,'claim');return;}
    if(m.t==='claim'){s.claims[p]={gems:m.gems,bomb:m.bomb};line(s,{who:p,type:'claim',claim:s.claims[p]});if(all(s,q=>!!s.claims[q]))touch(s,'consult');return;}
    if(m.t==='ready'){s.ready[p]=true;if(!all(s,q=>!!s.ready[q]))return;switch(s.phase){case 'role':touch(s,'layout');break;case 'consult':s.question=null;touch(s,'cut');break;case 'result':s.game++;s.declared={};if(s.game===A.games)touch(s,'done');else{s.baseScore={...s.score};s.preference={};s.roles={};s.hands={};s.claims={};s.question=null;touch(s,'preference');}break;} }
  },
  view:tbView,ai:tbAi,done:s=>s.phase==='done',scores:s=>({...s.score}),
  ranking(s){return [...s.players].sort((a,b)=>(s.score[b]??0)-(s.score[a]??0)||(s.priority.indexOf(a)<0?999:s.priority.indexOf(a))-(s.priority.indexOf(b)<0?999:s.priority.indexOf(b))||s.players.indexOf(a)-s.players.indexOf(b)).map(p=>[p]);}
};
