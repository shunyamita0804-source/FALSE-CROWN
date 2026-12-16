// 卓上レイアウト・質問対象・ラウンド配り直し。iPhone相当、実機ではない。
// VITE_CHANNEL=dev npm run build の後に、IPHONE=1 sh scripts/with-preview.sh node scripts/check-tb-presence.cjs
const {chromium}=require('playwright');
const fs=require('fs');const path=require('path');const {newPhoneContext,offscreen}=require('./iphone.cjs');
const output=process.env.TB_SHOTS||'/tmp/tb-presence';
async function main(){
 const b=await chromium.launch(process.env.TB_CHROMIUM?{executablePath:process.env.TB_CHROMIUM,args:['--no-sandbox','--disable-dev-shm-usage','--use-angle=swiftshader','--enable-unsafe-swiftshader']}:{});
 const p=await (await newPhoneContext(b)).newPage();const shot=name=>process.env.TB_NO_SHOTS?Promise.resolve():p.screenshot({path:path.join(output,name),timeout:5000,animations:'disabled'});const errors=[];p.on('pageerror',e=>errors.push(e.message));fs.mkdirSync(output,{recursive:true});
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
 await p.waitForFunction(()=>{const g=window.__fc.G.state,spots=[[15,10],[18,10],[21,10],[15,13],[21,13]];return g.match.players.filter(p=>p!=='hero').every((p,i)=>{const a=g.actors[p];return !a.step&&a.pos.x===spots[i][0]&&a.pos.y===spots[i][1]&&!a.seat;});},{},{timeout:45000});await shot('hall.png');
 await p.getByRole('button',{name:'競技を始める',exact:true}).last().click();await p.locator('.tb-root').waitFor();console.log('TB board entered');
 for(let i=0;i<240;i++){
  const phase=await p.evaluate(()=>window.__fcSlot?.state?.phase);if(phase==='cut')break;
  await p.evaluate(()=>window.__fcAuto?.());await p.waitForTimeout(100);
 }
 // 固定の検証局面：全札が未開封で、主人公が鍵を持つ状態。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.holder='hero';s.question=null;s.phase='cut';s.stage=String(++s.serial);window.__fcRender();s.live=true;});
 await p.waitForTimeout(1800);
 async function closeProbe(open,selector){await open();const x=p.locator(selector);await x.waitFor({state:'visible'});const hit=await x.evaluate(el=>{const r=el.getBoundingClientRect(),at=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {ok:el===at||el.contains(at),x:r.x+r.width/2,y:r.y+r.height/2};});if(!hit.ok)throw Error('×の上に別要素');await p.touchscreen.tap(hit.x,hit.y);await x.waitFor({state:'hidden'});}
 await closeProbe(()=>p.getByRole('button',{name:'自分の配置を見る',exact:true}).click(),'.tb-modal-x');
 await closeProbe(()=>p.getByRole('button',{name:'会話履歴を開く',exact:true}).click(),'.tb-chat-x');
 if(await p.locator('.tb-open:visible').count())throw Error('未選択で開封ボタン');
 const ownBacks=await p.locator('.tb-seat.self .tb-card>img').evaluateAll(xs=>xs.every(x=>x.src.endsWith('tb_card_back.webp')));if(!ownBacks)throw Error('自分の札が表向き');
 const bad=await offscreen(p,'.tb-stage,.tb-side,.tb-person,.tb-box,.tb-command,.tb-last-line');if(bad.length)throw Error(bad.join('\n'));
 const geometry=await p.evaluate(()=>{
  const table=document.querySelector('.tb-table').getBoundingClientRect();const cards=[...document.querySelectorAll('.tb-box')];
  for(const c of cards){const r=c.getBoundingClientRect();if(r.x<table.x||r.right>table.right||r.y<table.y||r.bottom>table.bottom)throw Error('天板の矩形外に札');const s=getComputedStyle(c),span=getComputedStyle(c.firstElementChild);if(s.opacity!=='1'||span.opacity!=='1'||s.filter!=='none')throw Error('札が減光されている');}
  const widths=cards.map(c=>parseFloat(getComputedStyle(c).width));for(const c of cards){const r=c.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);if(!c.contains(hit))throw Error('札の中央に別要素が重なっている '+c.title);}const angles=[...document.querySelectorAll('.tb-hand')].map(c=>c.style.getPropertyValue('--angle'));return {cards:cards.length,widths,angles,stage:document.querySelector('.tb-stage').getBoundingClientRect().toJSON()};
 });
 if(geometry.cards!==30||geometry.widths.some(w=>Math.abs(w-44)>.01))throw Error(JSON.stringify(geometry));
 // 鍵が誰に移っても、対面は顔の上・手前は下。絵の幅も44px以上。
 for(let i=0;i<6;i++){
  await p.evaluate(i=>{const s=window.__fcSlot.state,others=s.players.filter(p=>p!=='hero'),order=[...others.slice(0,3),others[3],'hero',others[4]];s.holder=order[i];s.live=true;s.stage=String(++s.serial);window.__fcRender();},i);await p.waitForTimeout(130);
  await p.waitForFunction(i=>{const el=document.querySelector(`.tb-seat[data-seat="${i}"] .tb-key`);if(!el?.style.top)return false;const k=el.getBoundingClientRect(),a=el.parentElement.querySelector('.tb-face').getBoundingClientRect();return k.width>=44&&(i<3?k.bottom<=a.top+3:k.top>=a.bottom);},i,{timeout:5000});
 }
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.holder='hero';s.live=true;s.stage=String(++s.serial);window.__fcRender();});await p.waitForTimeout(130);
 await shot('table.png');
 await p.locator('.tb-box:not([disabled])').first().click();await p.getByRole('button',{name:'これは何？',exact:true}).click();await p.waitForTimeout(300);
 const focus=await p.locator('.tb-box.targeted').count();if(focus!==1)throw Error('質問対象が一意でない');
 const color=await p.locator('.tb-card.selected').evaluate(el=>getComputedStyle(el).outlineColor);if(color!=='rgb(255, 74, 74)')throw Error('赤枠なし '+color);
 await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform);const overlap=await p.locator('.tb-box:not([disabled])').evaluateAll(xs=>xs.flatMap(c=>{const r=c.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return c.contains(hit)?[]:[{card:c.title,rect:r.toJSON(),hit:hit?.outerHTML.slice(0,250)}];}));if(overlap.length)throw Error('選択中の操作が札に重なっている '+JSON.stringify(overlap));
 await p.waitForFunction(()=>{const c=document.querySelector('.tb-command-x'),a=document.querySelector('.tb-controls>.tb-command');if(!c||!a||!document.querySelector('.tb-hand')?.style.transform)return false;const cr=c.getBoundingClientRect(),ar=a.getBoundingClientRect();return cr.width>=43&&ar.width>=43&&cr.x>=ar.right-1;},{},{timeout:5000});
 await shot('question.png');console.log('TB cards and red question frame verified');
 // 通常開封：札は元の位置でめくれ、宝石が全員に公開されたまま残る。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.question=null;s.holder='hero';s.live=true;s.cutsInRound=0;s.opened={};s.openings=[];for(const h of Object.values(s.hands))for(const c of h)c.kind='gem';s.stage=String(++s.serial);window.__fcRender();});await p.waitForTimeout(120);
 const regular=p.locator('.tb-box:not([disabled])').first();await regular.click();await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform);const before=await regular.boundingBox();await p.locator('.tb-open').click();await p.locator('.tb-flip').waitFor();await p.locator('.tb-flip').waitFor({state:'hidden'});await p.waitForFunction(()=>!!document.querySelector('.tb-hand')?.style.transform);
 const front=p.locator('.tb-box:has(img[src$="tb_card_gem.webp"])').first(),after=await front.boundingBox();if(Math.abs(before.x-after.x)>1||Math.abs(before.y-after.y)>1)throw Error('開封した札の位置が動いた '+JSON.stringify({before,after,state:await p.evaluate(()=>({round:window.__fcSlot.state.round,gems:window.__fcSlot.state.gems,openings:window.__fcSlot.state.openings}))}));await shot('opened.png');
 console.log('TB local flip and public face verified');
 // 6枚目直前を作る。通常の操作で開封し、エンジンの回収とUIの演出を確認。
 await p.evaluate(()=>{const s=window.__fcSlot.state;s.question=null;s.holder='hero';s.cutsInRound=5;const owner=s.players.find(p=>p!=='hero');s.opened={[owner]:[0,1,2,3,4]};s.openings=[0,1,2,3,4].map(index=>({game:s.game,round:s.round,opener:'hero',owner,index,kind:'empty',points:0}));for(const h of Object.values(s.hands))for(const c of h)c.kind='empty';s.stage=String(++s.serial);window.__fcRender();});await p.waitForTimeout(1400);
 await p.locator('.tb-box:not([disabled])').first().click();await p.locator('.tb-open').click();
 await p.locator('.tb-flip').waitFor({state:'visible'});if(await p.locator('.tb-reveal').count())throw Error('中央の巨大開封画面が残っている');
 await p.locator('.tb-transfer').waitFor();await p.waitForTimeout(1250);await shot('redeal.png');
 // 開封済み6枚を除いた24枚を配り直し、4枚の配置パネルへ進む。
 await p.locator('.tb-transfer').waitFor({state:'hidden'});await p.locator('.tb-modal').waitFor({state:'visible'});
 const dealt=await p.evaluate(()=>Object.values(window.__fcSlot.state.hands).map(h=>h.length));if(dealt.some(n=>n!==4))throw Error('再配布が4枚でない '+dealt);const round=await p.evaluate(()=>window.__fcSlot.state.round);if(round!==1)throw Error('次ラウンドへ進まない');
 if(errors.length)throw Error(errors.join('\n'));console.log('TB PRESENCE OK',JSON.stringify({viewport:p.viewportSize(),...geometry,round,focus}));
 }catch(e){console.error(e);console.error((await p.locator('body').innerText()).slice(-1800));await p.screenshot({path:path.join(output,'failure.png'),timeout:3000}).catch(()=>{});throw e;}finally{await b.close();}
}
main().catch(e=>{console.error(e);process.exit(1)});
