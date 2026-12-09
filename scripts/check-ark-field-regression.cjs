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
};
