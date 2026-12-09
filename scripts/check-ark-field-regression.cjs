/** Explicit fixtures: walk into every traced wall and sample the real fog texture. */
exports.run=async(page,check,shot)=>{
 for(const [name,x,y] of [['lounge',20,10],['library',60,9],['medical',10,46],['storage',53,47],['garden',25,89],['lab',55,79],['power',65,109]]){
  await page.evaluate(({x,y})=>{const {G}=window.__fc,s=G.state.match.state,a=G.state.actors.hero;s.phaseAt=s.t;a.pos={room:'ark_exploration',x,y,dir:'up'};a.path=[];a.route=[];a.step=undefined;s.p.hero.pos={x,y};s.p.hero.goal=undefined;s.p.hero.search=undefined;s.p.hero.hiddenUntil=0;},{x,y});
  await page.waitForTimeout(450);await page.keyboard.down('ArrowUp');await page.waitForTimeout(800);await page.keyboard.up('ArrowUp');await page.waitForTimeout(150);
  check(`cannot walk onto ${name} wall`,await page.evaluate(y=>window.__fc.G.state.actors.hero.pos.y===y,y));
  await shot(`regression-wall-${name}`);
 }
 check('unseen area is opaque black',await page.evaluate(()=>{const c=window.__fc.field().worldCanvases.get('ark2_sight'),p=c.tex.getContext().getImageData(0,0,1,1).data;return p[0]===0&&p[1]===0&&p[2]===0&&p[3]===255;}));
 await page.evaluate(()=>{const {G}=window.__fc,s=G.state.match.state;G.state.actors.hero.pos={room:'ark_exploration',x:53,y:24,dir:'up'};G.state.actors.hero.step=undefined;s.p.hero.pos={x:53,y:24};});
 await page.waitForTimeout(1500);
 check('visible shelf surface stays clear through the fog',await page.evaluate(()=>{
  const cs=window.__fc.field().worldCanvases,fog=cs.get('ark2_sight'),shelf=[...cs].find(([id])=>id.startsWith('ark_art_furniture_2_')&&!id.endsWith('shadow'))?.[1];if(!fog||!shelf)return false;
  const a=shelf.tex.getContext().getImageData(0,0,shelf.tex.width,shelf.tex.height),b=fog.tex.getContext().getImageData(0,0,fog.tex.width,fog.tex.height);let solid=0,clear=0;
  for(let y=4;y<a.height;y+=9)for(let x=4;x<a.width;x+=9){if(a.data[(y*a.width+x)*4+3]<245)continue;solid++;
   const wx=shelf.img.x+x/a.width*shelf.img.displayWidth,wy=shelf.img.y+y/a.height*shelf.img.displayHeight;
   const fx=Math.floor(wx/(85*64)*b.width),fy=Math.floor(wy/(127*64)*b.height);if(b.data[(fy*b.width+fx)*4+3]<32)clear++;
  }return solid>10&&clear/solid>.95;
 }));
 await shot('regression-visible-shelf');
 await page.evaluate(()=>{const {G}=window.__fc,s=G.state.match.state;G.state.actors.hero.pos={room:'ark_exploration',x:25,y:48,dir:'up'};G.state.actors.hero.step=undefined;s.p.hero.pos={x:25,y:48};});
 await page.waitForTimeout(1000);
 check('entry delivery sign has a solid readable frame',await page.evaluate(()=>{const c=window.__fc.field().worldCanvases.get('ark_art_label_medical_east');return !!c&&c.img.displayWidth>=130&&c.tex.getContext().getImageData(Math.floor(c.tex.width/2),8,1,1).data[3]>240;}));
 await shot('regression-entry-delivery');
 const place=async(x,y)=>{
  await page.evaluate(({x,y})=>{const {G}=window.__fc,s=G.state.match.state,a=G.state.actors.hero;s.phaseAt=s.t;a.pos={room:'ark_exploration',x,y,dir:'up'};a.path=[];a.step=undefined;s.p.hero.pos={x,y};s.p.hero.search=undefined;s.p.hero.goal=undefined;},{x,y});
  await page.waitForTimeout(850);
 };
 await place(18,92);
 check('delivery equipment does not cut a black wedge out of the room floor',await page.evaluate(()=>{
  const c=window.__fc.field().worldCanvases.get('ark2_sight');
  return c.tex.getContext().getImageData(Math.round(14.5*c.tex.width/85),Math.round(92.5*c.tex.height/127),1,1).data[3]<32;
 }));
 await shot('regression-delivery-no-shadow');
 for(const [name,x,y] of [['lounge',31,10],['library',47,11],['medical',24,48],['storage',60,49],['garden',39,94],['lab',47,81],['power',59,109]]){
  await place(x,y);
  check(`${name} entrance has a delivered jamb and threshold`,await page.evaluate(name=>[...window.__fc.field().worldCanvases].some(([id,c])=>id.startsWith(`ark_arch_door_${name}:`)&&c.tex&&c.img.visible),name));
  await shot(`regression-door-${name}`);
 }
 await place(41,20);
 check('vertical corridor fog edges stay straight over the full visible wall',await page.evaluate(()=>{
  const c=window.__fc.field().worldCanvases.get('ark2_sight'),ctx=c.tex.getContext(),edges=[],sx=c.tex.width/85,sy=c.tex.height/127;
  for(let y=17*sy;y<=23*sy;y+=sy/2){const row=ctx.getImageData(Math.floor(38*sx),Math.floor(y),Math.ceil(8*sx),1).data;const clear=[];for(let x=0;x<Math.ceil(8*sx);x++)if(row[x*4+3]<32)clear.push(x);if(!clear.length)return false;edges.push([clear[0],clear.at(-1)]);}
  return Math.max(...edges.map(e=>e[0]))-Math.min(...edges.map(e=>e[0]))<=1&&Math.max(...edges.map(e=>e[1]))-Math.min(...edges.map(e=>e[1]))<=1;
 }));
 await shot('regression-corridor-straight');
 for(const [name,x,y] of [['west',34,50],['east',41,88],['south',51,112]]){await place(x,y);await shot(`regression-corridor-${name}`);}
 check('NPC walking detours through an entrance instead of stalling at the new room wall',await page.evaluate(()=>{
  const {G}=window.__fc,s=G.state.match.state,id=s.players.find(id=>id!=='hero'&&s.p[id].alive),a=G.state.actors[id],p=s.p[id];
  a.pos={room:'ark_exploration',x:39,y:100,dir:'up'};a.path=[];a.step=undefined;a.route=[];
  p.pos={x:39,y:100};p.goal={x:41,y:100};p.search=undefined;p.transit=undefined;p.hiddenUntil=0;p.nextThink=Number.MAX_SAFE_INTEGER;
  let usedDoor=false;
  for(let i=0;i<1200;i++){G.tick(50);if(a.pos.x===40&&Math.abs(a.pos.y-94)<=1)usedDoor=true;if(a.pos.x===41&&a.pos.y===100)return usedDoor;}
  return false;
 }));
};
