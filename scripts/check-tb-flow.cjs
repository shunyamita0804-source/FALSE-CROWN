// DAY7の導入と全6試合。PlaywrightのiPhone横画面相当。実機ではない。
// npm run build && IPHONE=1 sh scripts/with-preview.sh node scripts/check-tb-flow.cjs
const {chromium}=require('playwright');
const {newPhoneContext}=require('./iphone.cjs');
async function enter(page){await page.goto(process.env.TB_URL||'http://localhost:4173/FALSE-CROWN/');await page.getByText('開発者メニュー',{exact:true}).tap();await page.getByRole('button',{name:/トラップ・ボックス（説明/}).tap();for(let i=0;i<160;i++){
 if(await page.locator('.hall-panel').count())return;
 if(await page.locator('.tb-practice-card').isVisible().catch(()=>false)){await page.locator('.tb-practice-card').tap();await page.getByRole('button',{name:'これは何？',exact:true}).tap();await page.locator('.tb-practice .fc-redbtn').tap();}
 const buttons=page.getByRole('button',{name:/^(次へ|説明を飛ばす|ルールを確認した|本番へ|スタート|始める)$/});for(let n=0;n<await buttons.count();n++){const x=buttons.nth(n);if(await x.isVisible()&&await x.isEnabled()){await x.tap();break;}}await page.waitForTimeout(300);
 }throw Error('説明から会場へ進めませんでした');}
async function seat(page){await page.evaluate(()=>{const {G,sim}=window.__fc;const seat=sim.furnitureOf('main_arena').seats.find(s=>s.id==='tb_seat_4');if(!seat)throw Error('tb seat missing');sim.placeIn(G.state,'hero','main_arena',{x:Math.floor(seat.a[0]/64),y:Math.floor(seat.a[1]/64)});});await page.waitForTimeout(500);await page.getByRole('button',{name:'卓に着く',exact:true}).tap();await page.locator('.tb-root').waitFor({state:'visible'});}
async function main(){const b=await chromium.launch(),ctx=await newPhoneContext(b),p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(e.message));try{await enter(p);await seat(p);for(let i=0;i<1200;i++){const phase=await p.evaluate(()=>window.__fcSlot?.state?.phase);if(phase==='done')break;await p.evaluate(()=>{window.__fcAuto?.();const s=window.__fcSlot;if(s?.state.phase==='cut'&&s.state.holder!=='hero'&&s.state.question?.to!=='hero')s.stageLeft=Math.min(s.stageLeft,100);});await p.waitForTimeout(100);}const r=await p.evaluate(()=>({phase:window.__fcSlot.state.phase,games:window.__fcSlot.state.results.length}));if(r.phase!=='done'||r.games!==6)throw Error(JSON.stringify(r));if(errors.length)throw Error(errors.join('\n'));console.log('TB FLOW OK',r);}finally{await b.close();}}
module.exports={enter,seat};if(require.main===module)main().catch(e=>{console.error(e);process.exit(1);});
