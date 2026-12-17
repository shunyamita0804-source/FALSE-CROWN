/** トラップ・ボックス。公開の発言、本人の位置情報、実カードを分離する。 */
import type { CharId } from '../data/characters';
import type { GameState } from '../core/types';
import { Rng, type RngState } from '../core/rng';
import { deskPay } from '../core/desk';
import { t } from '../i18n/i18n';
import type { AiCtx, MatchEngine, StageInfo } from './types';
import DATA from '../data/tb.json';

export const TB_CONF = DATA;
export type TbKind = 'gem' | 'bomb' | 'empty';
export type TbRole = 'explorer' | 'saboteur';
export type TbPhase = 'preference' | 'role' | 'layout' | 'claim' | 'consult' | 'cut' | 'result' | 'done';
export interface TbCard { id: string; kind: TbKind }
export interface TbClaim { gems: number; bomb: boolean }
export interface TbQuestion { from: CharId; to: CharId; index: number; answer?: TbKind | 'unknown' }
export interface TbLine { id: number; game: number; round: number; who: CharId; type: 'claim' | 'ask' | 'answer' | 'call' | 'open'; to?: CharId; index?: number; kind?: TbKind | 'unknown'; claim?: TbClaim; call?: 'openMe' | 'warn' }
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
}
export type TbMove =
  | { t:'prefer'; role:TbRole|null }
  | { t:'ready' }
  | { t:'arrange'; ids:string[] }
  | { t:'claim'; gems:number; bomb:boolean }
  | { t:'ask'; to:CharId; index:number }
  | { t:'answer'; kind:TbKind|'unknown' }
  | { t:'open'; to:CharId; index:number }
  | { t:'call'; to:CharId; call:'openMe'|'warn' };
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
  /** 画面の側だけが入れる、今の手番の残り時間。CPU 同士の対戦では無い */
  timeLeftMs?:number;
}
const A=DATA.approved, P=DATA.provisional;
const kinds:TbKind[]=['gem','bomb','empty'];
const roles:TbRole[]=['explorer','saboteur'];
export const tbSaboteurs=(n:number)=>Math.max(1,Math.min(n-1,Math.round(n/3)));
const add=(s:TbState,p:CharId,n:number)=>{s.score[p]=(s.score[p]??0)+n;};
function touch(s:TbState, phase:TbPhase):void {s.phase=phase;s.stage=String(++s.serial);s.ready={};s.release=false;s.turnAsks=[];s.timeUp=false;}
const askedNow=(s:Pick<TbState,'turnAsks'>,to:CharId,index:number)=>(s.turnAsks??[]).some(a=>a.to===to&&a.index===index);
function line(s:TbState, l:Omit<TbLine,'id'|'game'|'round'>):void {s.lines.push({id:s.lines.length,game:s.game,round:s.round,...l});}
const all=(s:TbState, f:(p:CharId)=>boolean)=>s.players.every(f);
export function tbAvailable(s:Pick<TbState,'hands'|'opened'>,p:CharId):number[] {return (s.hands[p]??[]).flatMap((_,i)=>(s.opened[p]??[]).includes(i)?[]:[i]);}
export function tbCanOpen(s:TbState,p:CharId,to:CharId,index:number):boolean {return s.phase==='cut'&&p===s.holder&&to!==p&&s.players.includes(to)&&(!s.question||s.question.answer!==undefined)&&Number.isInteger(index)&&tbAvailable(s,to).includes(index);}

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
  const kind=s.hands[to]![index].kind;const pts=kind==='gem'?(s.roles[p]==='explorer'?A.gemPoints:-A.gemPoints):kind==='bomb'?(s.roles[p]==='saboteur'?A.bombPoints:-A.bombPoints):0;
  add(s,p,pts);(s.opened[to]??=[]).push(index);s.cuts++;s.cutsInRound++;if(kind==='gem')s.gems++;
  s.openings.push({game:s.game,round:s.round,opener:p,owner:to,index,kind,points:pts});line(s,{who:p,type:'open',to,index,kind});
  for(const l of s.lines.filter(l=>l.game===s.game&&l.round===s.round&&l.type==='answer'&&l.who===to&&l.index===index&&l.kind!=='unknown')){
    if(l.kind!==kind&&!s.evidence.some(e=>e.game===s.game&&e.round===s.round&&e.from===to&&e.to===l.to&&e.index===index))s.evidence.push({game:s.game,round:s.round,from:to,to:l.to!,index,said:l.kind as TbKind,actual:kind});
  }
  s.holder=to;s.question=null;s.turn++;
  if(kind==='bomb'){finishGame(s,'saboteur','bomb');return;}
  if(s.gems===s.players.length){finishGame(s,'explorer','gems');return;}
  if(s.cutsInRound===s.players.length){
    if(s.round===A.rounds-1){finishGame(s,'saboteur','time');return;}
    const left=s.players.flatMap(q=>tbAvailable(s,q).map(i=>s.hands[q]![i]));s.round++;dealRound(s,left);
  }else touch(s,'cut');
}
export function tbView(s:TbState,p:CharId|'spectator'):TbView {
  const me=p==='spectator'?null:p;
  return {players:[...s.players],me,phase:s.phase,stage:s.stage,game:s.game,round:s.round,holder:s.holder,turn:s.turn,gems:s.gems,cutsInRound:s.cutsInRound,saboteurs:tbSaboteurs(s.players.length),score:{...s.score},role:me?s.roles[me]??null:null,hand:me?(s.hands[me]??[]).map(c=>({...c})):[],remaining:Object.fromEntries(s.players.map(q=>[q,tbAvailable(s,q).length])),opened:structuredClone(s.opened),claims:structuredClone(s.claims),ready:{...s.ready},question:s.question?{...s.question}:null,lines:s.lines.map(x=>({...x})),openings:s.openings.map(x=>({...x})),results:structuredClone(s.results),preference:me?s.preference[me]:undefined,wonPreference:me?s.wonPreference[me]:undefined,bank:me?s.bank[me]??0:0,live:s.live,evidence:s.evidence.map(e=>({...e})),turnAsks:(s.turnAsks??[]).map(a=>({...a})),timeUp:!!s.timeUp};
}
const honestTo=(ctx:AiCtx,to:CharId)=>!!ctx.trueAllies?.includes(to)||!!ctx.honestTo?.includes(to);
export function tbHonesty(ctx:AiCtx,to:CharId):number {
  if(honestTo(ctx,to))return 1;
  const p=ctx.personality;return Math.max(.08,Math.min(.98,DATA.npc.honestyBase+(p.honesty??50)*DATA.npc.honestyWeight+(p.scheming??50)*DATA.npc.schemingWeight+((ctx.friendship?.(to)??40)-40)*DATA.npc.trustWeight));
}
function trust(ctx:AiCtx,to:CharId,v:TbView):number {
  const past=v.evidence.filter(e=>e.from===to).length;
  return Math.max(.06,Math.min(.98,.5+((ctx.relation(to).trust??50)-50)/150+((ctx.friendship?.(to)??40)-40)/200-past*.18+(ctx.trueAllies?.includes(to)?.3:0)));
}
/** 1回の手番で聞く回数の上限（1〜3）。観察・戦略が高い人、慎重な人ほど確かめる */
export function tbAskBudget(ctx:AiCtx):number {
  const st=ctx.stats,p=ctx.personality;
  return Math.max(1,Math.min(3,1+(st.observation+st.strategy>=13?1:0)+((p.risk??50)<45||(p.suspicion??50)>=60?1:0)));
}
export function tbAi(v:TbView,ctx:AiCtx):TbMove {
  if(v.question&&v.question.to===ctx.self&&v.question.answer===undefined){
    const actual=v.hand[v.question.index].kind,to=v.question.from,honest=tbHonesty(ctx,to);
    if(honestTo(ctx,to))return {t:'answer',kind:actual};
    // 所有者は位置を知る。探索者が爆弾の場所を公開すると、敵にそこを開けられる。
    if(v.role==='explorer'&&actual==='bomb')return {t:'answer',kind:'unknown'};
    if(ctx.rng.chance(v.role==='explorer'?.85+.15*honest:honest))return {t:'answer',kind:actual};
    if(ctx.rng.chance(.25))return {t:'answer',kind:'unknown'};
    return {t:'answer',kind:actual==='bomb'?'gem':v.role==='saboteur'?'empty':'bomb'};
  }
  if(v.phase==='preference')return {t:'prefer',role:v.bank>=A.roleCost&&ctx.pieces>=A.roleCost&&ctx.rng.chance(Math.max(.03,Math.min(.8,DATA.npc.buyBase+((ctx.personality.risk??50)-50)/200-((ctx.personality.greed??50)-50)/250)))?(ctx.rng.chance((ctx.personality.scheming??50)/100)?'saboteur':'explorer'):null};
  if(v.phase==='consult'){
    if(v.timeUp)return {t:'ready'};
    const called=v.lines.some(l=>l.game===v.game&&l.round===v.round&&l.who===ctx.self&&l.type==='call');
    const useful=v.hand.some(c=>c.kind===(v.role==='saboteur'?'bomb':'gem'));
    if(!called&&useful&&ctx.rng.chance(.55))return {t:'call',to:ctx.self,call:'openMe'};
    return {t:'ready'};
  }
  if(v.phase==='role'||v.phase==='result')return {t:'ready'};
  if(v.phase==='layout')return {t:'arrange',ids:ctx.rng.shuffle(v.hand.map(c=>c.id))};
  if(v.phase==='claim'){
    const real={gems:v.hand.filter(c=>c.kind==='gem').length,bomb:v.hand.some(c=>c.kind==='bomb')};
    if(v.role==='explorer'&&real.bomb&&!v.players.some(p=>p!==ctx.self&&honestTo(ctx,p)))return {t:'claim',gems:real.gems,bomb:false};
    if(v.players.some(p=>p!==ctx.self&&honestTo(ctx,p))||ctx.rng.chance(v.role==='explorer'?.95:tbHonesty(ctx,v.players.find(p=>p!==ctx.self)!)))return {t:'claim',...real};
    return {t:'claim',gems:v.role==='saboteur'?Math.max(1,real.gems):Math.min(v.hand.length,real.gems+1),bomb:v.role==='saboteur'?false:real.bomb};
  }
  if(v.phase==='cut'){
    const q=v.question;
    const candidates=v.players.filter(p=>p!==ctx.self).flatMap(to=>Array.from({length:Math.max(0,v.hand.length)},(_,index)=>({to,index})).filter(x=>!(v.opened[to]??[]).includes(x.index)));
    if(!candidates.length)return {t:'ready'};
    const rating=(x:{to:CharId;index:number})=>{
      const claim=v.claims[x.to],n=Math.max(1,v.remaining[x.to]??v.hand.length),tr=trust(ctx,x.to,v);
      const answer=[...v.lines].reverse().find(l=>l.game===v.game&&l.round===v.round&&l.who===x.to&&l.type==='answer'&&l.index===x.index);
      const gemsLeft=Math.max(0,(claim?.gems??1)-v.openings.filter(o=>o.game===v.game&&o.round===v.round&&o.owner===x.to&&o.kind==='gem').length);
      let pg=.5*tr*gemsLeft/n+(1-tr)*.2,pb=(claim?.bomb?tr:(1-tr)*.1)/n;
      if(answer?.kind==='gem')pg=tr;else if(answer?.kind==='bomb')pb=tr;else if(answer?.kind==='empty'){pg=(1-tr)*.2;pb=(1-tr)*.1;}
      const calls=v.lines.filter(l=>l.game===v.game&&l.round===v.round&&l.type==='call'&&l.to===x.to);
      for(const c of calls.slice(-3)){const confidence=trust(ctx,c.who,v);if(c.call==='openMe')pg+=confidence*.08;else pb+=confidence*.08;}
      const objective=v.role==='saboteur'?pb*4-pg:pg*2-pb*5;
      return {r:objective+ctx.rng.gauss(0,ctx.noise*(.05+(10-ctx.stats.observation)*.005+(10-ctx.stats.strategy)*.003)),pg,pb};
    };
    const sorted=candidates.map(x=>({x,...rating(x)})).sort((a,b)=>b.r-a.r);const top=sorted[0],best=top.x;
    if(q&&q.answer===undefined)return {t:'open',...best};
    // 質問は手番の時間の中で何回でも（12-17）。聞く回数は観察・戦略・慎重さで1〜3回。残り時間が少なければ開ける
    const asked=(x:{to:CharId;index:number})=>v.turnAsks.some(a=>a.to===x.to&&a.index===x.index);
    const timeOk=v.timeLeftMs===undefined||v.timeLeftMs>P.npcAskReserveMs;
    const convincing=v.role==='saboteur'?top.pb>=.4||top.pg<.25:top.pg>=.5&&top.pb<.15;
    if(!v.timeUp&&timeOk&&v.turnAsks.length<tbAskBudget(ctx)){
      if(!asked(best))return {t:'ask',to:best.to,index:best.index};
      if(!convincing){const other=sorted.slice(1,4).find(y=>!asked(y.x));if(other)return {t:'ask',to:other.x.to,index:other.x.index};}
    }
    return {t:'open',...best};
  }
  return {t:'ready'};
}
function validate(s:TbState,p:CharId,m:TbMove):boolean {
  if(!s.players.includes(p)||!m||typeof m!=='object'||s.phase==='done')return false;
  if(m.t==='call')return ['consult','cut'].includes(s.phase)&&!s.timeUp&&s.players.includes(m.to)&&['openMe','warn'].includes(m.call)&&(!s.question||s.question.answer!==undefined);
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
  held(s,p){return s.live&&(s.phase==='cut'||s.phase==='consult')&&!s.release&&p!=='hero';},
  open(s,p){return s.live&&p==='hero'&&s.phase!=='done';},
  unhold(s){s.release=true;},
  timeUp(s){if(s.phase==='cut'||s.phase==='consult')s.timeUp=true;},
  pending(s){if(s.phase==='done')return [];if(s.question&&s.question.answer===undefined)return [s.question.to];if(s.phase==='cut')return [s.question&&s.question.answer===undefined?s.question.to:s.holder];return s.players.filter(p=>s.phase==='preference'?s.preference[p]===undefined:s.phase==='layout'?!s.arranged[p]:s.phase==='claim'?!s.claims[p]:!s.ready[p]);},
  stage(s):StageInfo {const seconds=s.phase==='cut'?A.turnSec:s.phase==='consult'?A.consultSec:s.phase==='done'?0:P[`${s.phase}Sec` as keyof typeof P]??15;return {label:t(`tb.stage.${s.phase}`,{g:s.game+1,r:s.round+1}),time:Number(seconds)*1000};},
  validate,
  defaultMove(s,p){if(s.question&&s.question.to===p&&s.question.answer===undefined)return {t:'answer',kind:'unknown'};if(s.phase==='preference')return {t:'prefer',role:null};if(s.phase==='layout')return {t:'arrange',ids:s.hands[p]!.map(c=>c.id)};if(s.phase==='claim')return {t:'claim',gems:s.hands[p]!.filter(c=>c.kind==='gem').length,bomb:s.hands[p]!.some(c=>c.kind==='bomb')};if(s.phase==='cut'){if(s.question&&s.question.to===p&&s.question.answer===undefined)return {t:'answer',kind:'unknown'};const options=s.players.filter(q=>q!==p).flatMap(to=>tbAvailable(s,to).map(index=>({to,index})));return {t:'open',...new Rng(s.rng).pick(options)};}return {t:'ready'};},
  submit(s,p,m){
    if(!validate(s,p,m))throw Error('tb: illegal move');
    if(m.t==='call'){line(s,{who:p,type:'call',to:m.to,call:m.call});return;}
    if(m.t==='ask'){s.question={from:p,to:m.to,index:m.index};(s.turnAsks??=[]).push({to:m.to,index:m.index});line(s,{who:p,type:'ask',to:m.to,index:m.index});return;}
    if(m.t==='answer'){const q=s.question!;q.answer=m.kind;line(s,{who:p,type:'answer',to:q.from,index:q.index,kind:m.kind});const metrics=s.metrics[p]??={answers:0,lies:0};metrics.answers++;if(m.kind!=='unknown'&&s.hands[p]![q.index].kind!==m.kind)metrics.lies++;s.release=false;return;}
    if(m.t==='open'){openCard(s,p,m.to,m.index);return;}
    if(m.t==='prefer'){s.preference[p]=m.role;if(m.role){s.bank[p]=(s.bank[p]??0)-A.roleCost;s.charges.push({who:p,game:s.game,paid:false});}if(all(s,q=>s.preference[q]!==undefined))dealRoles(s);return;}
    if(m.t==='arrange'){const hand=s.hands[p]!;s.hands[p]=m.ids.map(id=>hand.find(c=>c.id===id)!);s.arranged[p]=true;if(all(s,q=>!!s.arranged[q]))touch(s,'claim');return;}
    if(m.t==='claim'){s.claims[p]={gems:m.gems,bomb:m.bomb};line(s,{who:p,type:'claim',claim:s.claims[p]});if(all(s,q=>!!s.claims[q]))touch(s,'consult');return;}
    if(m.t==='ready'){s.ready[p]=true;if(!all(s,q=>!!s.ready[q]))return;switch(s.phase){case 'role':touch(s,'layout');break;case 'consult':s.question=null;touch(s,'cut');break;case 'result':s.game++;if(s.game===A.games)touch(s,'done');else{s.baseScore={...s.score};s.preference={};s.roles={};s.hands={};s.claims={};s.question=null;touch(s,'preference');}break;} }
  },
  view:tbView,ai:tbAi,done:s=>s.phase==='done',scores:s=>({...s.score}),
  ranking(s){return [...s.players].sort((a,b)=>(s.score[b]??0)-(s.score[a]??0)||(s.priority.indexOf(a)<0?999:s.priority.indexOf(a))-(s.priority.indexOf(b)<0?999:s.priority.indexOf(b))||s.players.indexOf(a)-s.players.indexOf(b)).map(p=>[p]);}
};
