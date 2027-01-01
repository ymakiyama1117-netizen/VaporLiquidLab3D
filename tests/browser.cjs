// Usage: node tests/browser.cjs [URL or path] [existing screenshot directory]
const path=require('node:path'),{pathToFileURL}=require('node:url')
const {chromium,webkit}=require('playwright'),assert=require('node:assert/strict')
const file=process.argv[2]||'index.html'
const url=/^https?:/.test(file)?file:pathToFileURL(path.resolve(file)).href
const shots=process.argv[3]
const cases=[[chromium,'desktop',1366,768,1],[webkit,'mobile',390,844,3]]
async function check(engine,name,width,height,deviceScaleFactor){
 const phone=name==='mobile'
 const browser=await engine.launch({headless:true,...(phone?{}:process.env.WINDOWS_GPU?{channel:'chromium',args:['--enable-gpu','--use-angle=d3d11','--enable-precise-memory-info']}:{args:['--enable-unsafe-swiftshader','--enable-precise-memory-info']})})
 try{
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor,isMobile:phone,hasTouch:phone})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)})
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text().slice(0,250))})
  page.setDefaultTimeout(25000)
  const tap=async selector=>phone?page.tap(selector):page.click(selector)
  const shot=async n=>{
    const verify=['empty','active','bubble','sieve','short','portrait'].includes(n)
    if(!shots&&!verify)return
    const raw=await page.screenshot({path:shots?path.join(shots,name+n+'.png'):undefined,scale:'css'})
    if(!verify)return
    // Verify the composited screenshot as well as the WebGL drawing buffer.
    const visible=await page.evaluate(async base64=>{
      const pic=new Image();pic.src='data:image/png;base64,'+base64
      await pic.decode()
      const {x,y,width,height}=document.getElementById('viewport').getBoundingClientRect()
      const c=document.createElement('canvas');c.width=c.height=90
      const ctx=c.getContext('2d')
      ctx.drawImage(pic,x+.27*width,y+.23*height,.46*width,.55*height,0,0,90,90)
      const pix=ctx.getImageData(0,0,90,90).data
      let lit=0
      for(let i=0;i<pix.length;i+=4)if(pix[i]+pix[i+1]+pix[i+2]>285)lit++
      return lit
    },raw.toString('base64'))
    assert.ok(visible>100,name+' '+n+' lost 3D layer ('+visible+')')
  }
  const read=()=>page.evaluate(()=>({t:now[0],v:now[301],D:now[1],R:now[3],B:now[2],
    particles:stats[0],running:playing,step:tick,ethanol:now[39],error:Math.max(...now.slice(19,22).map(Math.abs))}))
  const until=async time=>page.waitForFunction(t=>d[0]>=t,time,{timeout:45000})
  const memSample=()=>{
   if(process.env.BROWSER_MEMORY_PROBE){
     const cp=require('node:child_process')
     const measurement=cp.execFileSync('python',[path.join(__dirname,'process_memory.py'),String(process.pid)],{encoding:'utf8'})
     console.log(name,'browser process private bytes',measurement.trim())
   }
  }
  async function perforated(){
    const count=await page.evaluate(()=>{
      const T=THREE
      // Include assembled flanges, skirts and both neighboring faces.
      const solids=scene.sieves[0].parent.children.filter(o=>o.visible&&o.isMesh&&!o.material.transparent)
      let opened=0,solid=0,drains=0
      for(let j=1;j<=10;j++){
        const plate=scene.sieves[j-1],sign=j%2?1:-1
        for(const side of [-1,1]){
          const ray=new T.Raycaster(new T.Vector3(0,plate.position.y+side*.18,0),new T.Vector3(0,-side,0),0,.36)
          if(ray.intersectObjects(solids,false).length)solid++
          ray.ray.origin.x=sign*1.067;ray.ray.origin.z=.17
          if(!ray.intersectObjects(solids,false).length)drains++
          for(let k=0;k<6;k++)for(let b=0;b<8;b++){
            ray.ray.origin.x=sign*2.04*((k+.35+.3*(b&1))/6-.5)
            ray.ray.origin.z=((b>>1)-1.5)*.023*14
            if(!ray.intersectObjects(solids,false).length)opened++
          }
        }
      }
      return [opened,solid,drains]
    })
    console.log(name,'through holes and solid controls (both faces)',count)
    assert.deepEqual(count,[960,20,20])
  }
  const begin=Date.now()
  const res=await page.goto(url,{waitUntil:'load'})
  if(res)assert.ok(res.ok(),String(res.status()))
  await page.waitForFunction(()=>typeof frames==='number'&&frames>=2&&stats[1]>0)
  console.log(name, browser.version(),'entry ms',Date.now()-begin,await page.evaluate(()=>[innerWidth,innerHeight,document.body.scrollWidth,stats,sim.memory.buffer.byteLength]))
  assert.equal((await read()).particles,0)
  await shot('empty');await perforated()
  await tap('#play');await until(2)
  assert.equal((await read()).v,0)
  await tap('#play')
  const frozen=await read();await page.waitForTimeout(350);assert.equal(frozen.t,(await read()).t)
  assert.ok(frozen.particles>0)
  if(phone)await page.selectOption('#rate',{label:'10×'})
  else await tap('#speeds button:nth-child(4)')
  await tap('#play');await until(65)
  const perf=await page.evaluate(async()=>{
    const start=performance.now(),t=now[0],mem=()=>performance.memory?.usedJSHeapSize??null
    const initial=mem(),samples=[]
    let p=start
    while(p-start<5200){
      await new Promise(requestAnimationFrame)
      const next=performance.now()
      samples.push(next-p);p=next
    }
    return {seconds:(p-start)/1000,frames:samples.length,fps:samples.length*1000/(p-start),speed:(now[0]-t)*1000/(p-start),ratio:document.querySelector('#viewport canvas').width/document.querySelector('#viewport').clientWidth,heapStart:initial,heapEnd:mem(),draw:stats,resources:performance.getEntriesByType('resource').map(a=>[a.name.split('/').pop(),a.transferSize,a.decodedBodySize])}
  })
  console.log(name,perf);memSample()
  await tap('#play')
  const live=await read();console.log(name,live)
  assert.ok(live.D>0&&live.R>0&&live.B>0&&live.ethanol>.55&&live.error<1e-7)
  await page.waitForTimeout(550)
  await shot('active')
  const visible=await page.evaluate(()=>{
    const src=document.querySelector('#viewport canvas')
    const c=document.createElement('canvas');c.width=100;c.height=100
    const ctx=c.getContext('2d');ctx.drawImage(src,0,0,100,100)
    const a=ctx.getImageData(0,0,100,100).data
    let n=0
    for(let i=3;i<a.length;i+=4)if(a[i]>90)n++
    return n
  })
  console.log('3D coverage /10000',visible)
  assert.ok(visible>300&&visible<5000)
  // Watch live microsteps and freeze an intermediate bubble state.
  await tap('#slow')
  await tap('#play')
  await page.waitForFunction(()=>speed===.02&&local.data[773]>0)
  const counters=()=>page.evaluate(()=>Array.from(local.data.slice(772,775)))
  const first=await counters()
  await page.waitForTimeout(1300)
  const slow=await page.evaluate(async()=>{
    const t0=performance.now(),n0=frames,time=d[0]
    let rings=0,move=0,old=local.wave(6).slice()
    while(performance.now()-t0<4400){
      await new Promise(requestAnimationFrame)
      const h=local.wave(6)
      if(h.some((a,i)=>a!==old[i]))move++
      if(stats[3]>0)rings++
      old.set(h)
    }
    const dt=(performance.now()-t0)/1000
    return {fps:(frames-n0)/dt,speed:(d[0]-time)/dt,count:frames-n0,rings,move,draw:stats}
  })
  console.log(name,'isolated surface',slow)
  assert.ok(slow.rings>0&&slow.move>=slow.count*.9&&Math.abs(slow.speed-.02)<.004)
  assert.ok((await page.textContent('#flowBadge')).includes('fps'))
  await shot('playing')
  const second=await counters()
  assert.ok(second[0]>first[0]&&second[1]>=first[1]&&second[2]>first[2])
  await tap('#play')
  const frozenWave=()=>page.evaluate(()=>Array.from(local.wave(6)))
  const paused=await counters(),pausedWave=await frozenWave()
  await shot('bubble');await page.waitForTimeout(300)
  assert.deepEqual(paused,await counters())
  assert.deepEqual(pausedWave,await frozenWave())
  await tap('#phase button:nth-child(2)')
  await page.waitForFunction(()=>stats[3]===0)
  await shot('liquid');await tap('#phase button:first-child')
  await page.waitForFunction(()=>stats[3]>0)
  if(phone)await tap('[data-sheet="observations"]')
  assert.ok(await page.isVisible('#hydraulicData'))
  await shot('local')
  assert.ok((await page.textContent('#hydraulicData')).includes('総括物質移動係数'))
  await tap('#viewSieve')
  await page.waitForTimeout(1400);await shot('sieve')
  assert.equal(await page.evaluate(()=>phase),'gas')
  await perforated()
  await tap('#phase button:first-child');await tap('#angles button:first-child')
  if(phone)await tap('[data-sheet="observations"]')
  await tap('#readout button:first-child')
  if(phone)await tap('[data-sheet=""]')
  for(const val of ['velocity','press']){
    await page.selectOption('#mode',val)
    await page.waitForTimeout(650)
    await shot(val)
  }
  await tap('#phase button:nth-child(3)')
  await page.selectOption('#mode','temp')
  await tap('#angles button:nth-child(3)')
  await page.waitForTimeout(1250);await shot('gas')
  await tap('#angles button:nth-child(4)')
  await page.waitForTimeout(1200);await shot('inside')
  await tap('#angles button:first-child');await tap('#phase button:first-child');await page.selectOption('#mode','mix')
  await tap('#trendBtn');await shot('chart')
  await tap('#chartTabs button:nth-child(2)');await page.selectOption('#tempPick','11')
  await tap('#chartTabs button:nth-child(3)');assert.ok((await page.textContent('#plots')).includes('残差'))
  await tap('#trends button.close')
  if(phone)await tap('[data-sheet="observations"]')
  await page.selectOption('#tray','11');await page.waitForTimeout(450);await shot('tray')
  await page.selectOption('#tray','D')
  if(phone)await tap('[data-sheet="conditions"]')
  await tap('#thermo button:nth-child(2)')
  await tap('#x0')
  await shot('conditions')
  assert.equal(await page.evaluate(()=>z.reduce((a,b)=>a+b)),100)
  await page.locator('#v1').focus();await page.keyboard.press('Home')
  assert.equal(await page.inputValue('#v1'),'0')
  if(phone)await tap('[data-sheet=""]')
  await tap('#play');await until(live.t+35);await tap('#play')
  const off=await read();console.log('heat off',off)
  assert.ok(off.v<.0001&&off.D<.001&&off.B>0)
  await tap('#reset');assert.equal((await read()).t,0)
  await page.waitForTimeout(300);assert.equal((await read()).particles,0)
  if(phone)await tap('[data-sheet="conditions"]')
  await tap('#physics button:nth-child(2)')
  assert.equal(await page.evaluate(()=>flowOn),false)
  await tap('#physics button:first-child')
  if(phone)await tap('[data-sheet=""]')
  await tap('#helpBtn');assert.ok(await page.isVisible('#help'));await tap('#help button.close')
  await page.setViewportSize(phone?{width:844,height:390}:{width:1024,height:650})
  await tap('#angles button:first-child');await page.waitForTimeout(1100);await shot('short')
  if(phone){await page.setViewportSize({width,height});await page.waitForTimeout(750);await shot('portrait')}
  assert.deepEqual(errors,[])
  console.log(name,'PASS')
 }finally{await browser.close()}
}
;(async()=>{for(const c of cases)try{await check(...c)}catch(e){console.error(e);process.exitCode=1}})()
