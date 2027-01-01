// Usage: node tests/compare.cjs old/index.html index.html [runs=3] [chromium|webkit]
// Two local snapshots, in alternating order on the same machine.
const {chromium,webkit}=require('playwright')
const {pathToFileURL}=require('node:url'),path=require('node:path'),assert=require('node:assert/strict')
const [old,current,repeat='3',engine='webkit']=process.argv.slice(2)
const url=p=>/^https?:/.test(p)?p:pathToFileURL(path.resolve(p)).href
async function trial(browser,file){
  const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:3,isMobile:true,hasTouch:true})
  const errors=[]
  page.on('pageerror',e=>errors.push(e.message))
  try{
    await page.goto(url(file))
    await page.waitForFunction(()=>typeof stats!=='undefined'&&stats[1]>0)
    // Both versions integrate all steps, including the initial transient.
    const result=await page.evaluate(async()=>{
      const result={}
      for(let i=0;i<1500;i++)sim.step(.05)
      now.set(new Float64Array(sim.memory.buffer,sim.snapshot(),320))
      before.set(now);d.set(now);tick=1500;local.reset()
      if(typeof grid!=='undefined')grid.prepare()
      rate(2);run(true)
      const wait=()=>new Promise(requestAnimationFrame)
      for(const key of ['standard','fast','bubble']){
        if(key==='fast')rate(3)
        if(key==='bubble')document.querySelector('#slow').click()
        const enter=performance.now()
        do await wait();while(performance.now()-enter<1150)
        const start=performance.now(),n=frames,t=d[0]
        do await wait();while(performance.now()-start<4000)
        const seconds=(performance.now()-start)/1000
        result[key]={fps:(frames-n)/seconds,speed:(d[0]-t)/seconds,worker:typeof queue!=='undefined'&&queue.active,draws:stats[1],triangles:stats[2]}
      }
      return result
    })
    assert.deepEqual(errors,[])
    // Report achieved rate alongside frame rate when the workload limiter kicks in.
    for(const [i,r] of Object.values(result).entries()){
      assert.ok(r.fps>0&&r.speed>0&&r.speed<1.2*[3,10,.02][i])
      if(i===2)assert.ok(Math.abs(r.speed/.02-1)<.20)
      if(r.speed<.8*[3,10,.02][i])console.log('below requested rate',i,r.speed)
    }
    return result
  }finally{await page.close()}
}
;(async()=>{
  const browser=await (engine==='webkit'?webkit:chromium).launch(engine==='webkit'?{}:{channel:'chromium',args:['--enable-gpu','--use-angle=d3d11']})
  const samples=[[],[]]
  try{
    console.log(engine,browser.version())
    for(let n=0;n<Number(repeat);n++){
      for(const i of n%2?[1,0]:[0,1]){
        const r=await trial(browser,[old,current][i])
        console.log(n,i,JSON.stringify(r))
        samples[i].push(r)
      }
    }
    for(const k of ['standard','fast','bubble']){
      const v=samples.map(a=>a.map(x=>x[k].fps).sort((a,b)=>a-b))
      const mid=v.map(a=>(a[Math.floor(a.length/2)]+a[Math.ceil(a.length/2)-1])/2)
      console.log(k,'median',mid,'change %',100*(mid[1]/mid[0]-1))
    }
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
