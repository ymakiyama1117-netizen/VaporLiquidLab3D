// Local or Pages smoke test with touch input; inspect every plane & box.
const {webkit}=require('playwright'),assert=require('node:assert/strict'),path=require('node:path')
const file=process.argv[2]||'index.html',shots=process.argv[3]
const url=/^https?:/.test(file)?file:require('node:url').pathToFileURL(path.resolve(file)).href
;(async()=>{
 const browser=await webkit.launch()
 try{
  const p=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:3})
  const errors=[]
  p.on('pageerror',e=>{console.log(e);errors.push(e.message)})
  const tap=s=>p.tap(s)
  const shot=async name=>{if(shots)await p.screenshot({path:path.join(shots,'field'+name+'.png'),scale:'css'})}
  await p.goto(url)
  await tap('#inspect');await tap('#fieldPlay')
  await p.selectOption('#fieldSpeed',{index:3})
  await p.waitForTimeout(2200);await shot('starting')
  console.log('clock',await p.evaluate(()=>[playing,d[0],tick,speed,queue.active,queue.ready,fps,document.querySelector('#fieldDialog').open]))
  await p.waitForFunction(()=>d[0]>57,null,{timeout:90000})
  await tap('#fieldPlay')
  await p.waitForTimeout(350)
  // Replay all accepted steps independently of Worker prefetch.
  const match=await p.evaluate(()=>{
    const reference=new WebAssembly.Instance(new WebAssembly.Module(modelBytes),{env:Math}).exports
    reference.reset();reference.flow_mode(1);reference.cfd_mode(1);reference.configure(1,40,35,25,45,1.25,0)
    for(let i=0;i<tick;i++)reference.step(.05)
    const copy=new Float64Array(reference.memory.buffer,reference.snapshot(),320)
    return Array.from(copy).every((x,i)=>x===now[i])
  })
  assert.ok(match,'worker result must match serial replay')
  const last=await p.evaluate(()=>{
    for(let j=1;j<=10;j++){
      const frame=new Float64Array(sim.memory.buffer,sim.sample(10,j),768)
      if(!frame.every((x,i)=>x===local.bubbles[j][i]))return j
    }
    return 0
  })
  assert.equal(last,0,'last bubble samples are current on every tray')
  await shot('plane')
  await tap('#dimension button:nth-child(2)')
  await p.selectOption('#fieldVariable','2');await p.waitForFunction(()=>$('fieldBar').textContent.endsWith('%'))
  await shot('box')
  const t=await p.evaluate(()=>d[0])
  for(let i=1;i<=10;i++){
   await p.selectOption('#fieldTray',String(i))
   await p.selectOption('#fieldVariable',String((i-1)%9))
   await p.waitForFunction(v=>$('fieldBar').textContent.endsWith(v),['cm/s','Pa','%','°C','mol%','mol%','mol%','s⁻¹','m²/m³'][(i-1)%9])
   assert.ok(!(await p.textContent('#fieldStats')).includes('—'))
   assert.ok(!(await p.textContent('#fieldBar')).includes('NaN'))
  }
  await p.locator('#slice').focus();await p.keyboard.press('End')
  await p.waitForTimeout(120)
  assert.equal(await p.textContent('#sliceOut'),'8 / 8')
  assert.equal(t,await p.evaluate(()=>d[0]))
  await tap('#fieldZoom');await p.waitForTimeout(800)
  for(const key of ['void','curl','stream'])await p.selectOption('#mode',key)
  await p.waitForTimeout(500);await shot('stream')
  assert.equal(await p.evaluate(()=>selected),10)
  await tap('#reset');await tap('#mobileTabs button:first-child')
  await tap('#physics button:nth-child(3)');assert.ok(await p.isHidden('#inspect'))
  await tap('#thermo button:nth-child(3)');assert.equal(await p.evaluate(()=>ideal),2)
  await tap('#physics button:first-child')
  await tap('#mobileTabs button:nth-child(2)')
  await tap('#inspect');await tap('#fieldPlay')
  await p.waitForFunction(()=>d[0]>1)
  assert.deepEqual(errors,[])
  console.log('FIELD PASS',t)
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
