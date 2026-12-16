// 卓上レイアウト・質問対象・ラウンド配り直し。iPhone相当、実機ではない。
// VITE_CHANNEL=dev npm run build の後に、IPHONE=1 sh scripts/with-preview.sh node scripts/check-tb-presence.cjs
const {chromium}=require('playwright');
const fs=require('fs');const path=require('path');const {newPhoneContext,offscreen}=require('./iphone.cjs');
const output=process.env.TB_SHOTS||'/tmp/tb-presence';
async function main(){
 const b=await chromium.launch(process.env.TB_CHROMIUM?{executablePath:process.env.TB_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{});
 const p=await (await newPhoneContext(b)).newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));fs.mkdirSync(output,{recursive:true});
 try{
 // 部分チェックアウトに音源がない場合だけ、画面検証用の無音WAVを配る。本体は変更しない。
 if(process.env.TB_SILENT_FIXTURE){const wav=Buffer.alloc(1644);wav.write('RIFF');wav.writeUInt32LE(1636,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(8000,24);wav.writeUInt32LE(16000,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(1600,40);await p.route('**/assets/audio/**',r=>r.fulfill({status:200,contentType:'audio/wav',body:wav}));}
 await p.goto(process.env.TB_URL||'http://localhost:4173/FALSE-CROWN/');
 await p.getByRole('button',{name:'設定',exact:true}).click();await p.locator('.title-settings-dev').click();
 await p.getByRole('button',{name:/トラップ・ボックス（説明/}).click({timeout:120000});
 for(let i=0;i<120;i++){
  if(await p.getByText('卓の近くで「競技を始める」を押してください。',{exact:true}).count())break;
  const skip=p.getByRole('button',{name:'説明を飛ばす',exact:true});
  if(await skip.isVisible().catch(()=>false)){await skip.click();}
  else{const next=p.getByRole('button',{name:'次へ',exact:true});if(await next.isVisible().catch(()=>false))await next.click();}
  await p.waitForTimeout(300);
 }
 await p.evaluate(()=>{const {G,sim}=window.__fc;sim.placeIn(G.state,'hero','main_arena',{x:18,y:13});});
 await p.getByRole('button',{name:'競技を始める',exact:true}).last().waitFor();
 await p.waitForFunction(()=>{const g=window.__fc.G.state,spots=[[15,11],[18,11],[21,11],[15,13],[21,13]];return g.match.players.filter(p=>p!=='hero').every((p,i)=>{const a=g.actors[p];return !a.step&&a.pos.x===spots[i][0]&&a.pos.y===spots[i][1]&&!a.seat;});},{},{timeout:45000});await p.screenshot({path:path.join(output,'hall.png')});
 await p.getByRole('button',{name:'競技を始める',exact:true}).last().click();await p.locator('.tb-root').waitFor();console.log('TB board entered');
 for(let i=0;i<240;i++){
  const phase=await p.evaluate(()=>window.__fcSlot?.state?.phase);if(phase==='cut')break;
  await p.evaluate(()=>window.__fcAuto?.());await p.waitForTimeout(100);
 }
 // 固定の検証局面：全札が未開封で、主人公が鍵を持つ状態。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.holder='hero';s.question=null;s.phase='cut';s.stage=String(++s.serial);s.live=true;});
 await p.waitForTimeout(1800);
 async function closeProbe(open,selector){await open();const x=p.locator(selector);await x.waitFor({state:'visible'});const hit=await x.evaluate(el=>{const r=el.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:el===at||el.contains(at),x:r.x+r.width/2,y:r.y+r.height/2};});if(!hit.ok)throw Error('×の上に別要素');await p.touchscreen.tap(hit.x,hit.y);await x.waitFor({state:'hidden'});}
 await closeProbe(()=>p.getByRole('button',{name:'自分の配置を見る',exact:true}).click(),'.tb-modal-x');
 await closeProbe(()=>p.getByRole('button',{name:'会話履歴を開く',exact:true}).click(),'.tb-chat-x');
 if(await p.locator('.tb-open:visible').count())throw Error('未選択で開封ボタン');
 const ownBacks=await p.locator('.tb-seat.self .tb-card>img').evaluateAll(xs=>xs.every(x=>x.src.endsWith('tb_card_back.webp')));if(!ownBacks)throw Error('自分の札が表向き');
 const bad=await offscreen(p,'.tb-stage,.tb-side,.tb-person,.tb-box,.tb-last-line');if(bad.length)throw Error(bad.join('\n'));
 const geometry=await p.evaluate(()=>{
  const table=document.querySelector('.tb-table').getBoundingClientRect();const cards=[...document.querySelectorAll('.tb-box')];
  for(const c of cards){const r=c.getBoundingClientRect();if(r.x<table.x||r.right>table.right||r.y<table.y||r.bottom>table.bottom)throw Error('天板の矩形外に札');const s=getComputedStyle(c),span=getComputedStyle(c.firstElementChild);if(s.opacity!=='1'||span.opacity!=='1'||s.filter!=='none')throw Error('札が減光されている');}
  const me=document.querySelector('.tb-seat.self .tb-box').getBoundingClientRect();const other=document.querySelector('.tb-seat:not(.front) .tb-box').getBoundingClientRect();return {cards:cards.length,selfWidth:me.width,otherWidth:other.width};
 });
 if(geometry.cards!==30||geometry.selfWidth<=geometry.otherWidth)throw Error(JSON.stringify(geometry));
 await p.screenshot({path:path.join(output,'table.png')});
 await p.locator('.tb-box:not([disabled])').first().click();await p.getByRole('button',{name:'これは何？',exact:true}).click();await p.waitForTimeout(300);
 const focus=await p.locator('.tb-box.targeted').count();if(focus!==1)throw Error('質問対象が一意でない');
 const color=await p.locator('.tb-card.selected').evaluate(el=>getComputedStyle(el).outlineColor);if(color!=='rgb(255, 74, 74)')throw Error('赤枠なし '+color);
 await p.screenshot({path:path.join(output,'question.png')});console.log('TB cards and red question frame verified');
 // 6枚目直前を作る。通常の操作で開封し、エンジンの回収とUIの演出を確認。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.question=null;s.holder='hero';s.cutsInRound=5;const owner=s.players.find(p=>p!=='hero');s.opened={[owner]:[0,1,2,3,4]};s.openings=[0,1,2,3,4].map(index=>({game:s.game,round:s.round,opener:'hero',owner,index,kind:'empty',points:0}));for(const h of Object.values(s.hands))for(const c of h)c.kind='empty';s.stage=String(++s.serial);});await p.waitForTimeout(1400);
 await p.locator('.tb-box:not([disabled])').first().click();await p.locator('.tb-open').click();
 await p.locator('.tb-transfer').waitFor();await p.waitForTimeout(1250);await p.screenshot({path:path.join(output,'redeal.png')});
 // 開封済み6枚を除いた24枚を配り直し、4枚の配置パネルへ進む。
 await p.locator('.tb-transfer').waitFor({state:'hidden'});await p.locator('.tb-modal').waitFor({state:'visible'});
 const dealt=await p.evaluate(()=>Object.values(window.__fcSlot.state.hands).map(h=>h.length));if(dealt.some(n=>n!==4))throw Error('再配布が4枚でない '+dealt);const round=await p.evaluate(()=>window.__fcSlot.state.round);if(round!==1)throw Error('次ラウンドへ進まない');
 if(errors.length)throw Error(errors.join('\n'));console.log('TB PRESENCE OK',JSON.stringify({viewport:p.viewportSize(),...geometry,round,focus}));
 }catch(e){console.error(e);console.error((await p.locator('body').innerText()).slice(-1800));await p.screenshot({path:path.join(output,'failure.png'),timeout:3000}).catch(()=>{});throw e;}finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exit(1)});
