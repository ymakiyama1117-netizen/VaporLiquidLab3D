// Hydraulic checks use the same wasm that the app loads. No browser required.
const fs=require('node:fs'),assert=require('node:assert/strict')
const m=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('model.wasm')),{env:Math}).exports
const data=(p,n)=>new Float64Array(m.memory.buffer,p,n)
const std=[1,.4,.35,.25,45,1.25,0],quiet=[1,.4,.35,.25,0,1.25,0]
const max=arr=>Math.max(...arr.map(Math.abs))
const worst={mass:0,energy:0,temperature:0,pressure:0,depth:0,unit:0,cellBalance:0,transfer:0,velocity:0}
function simulate(dt,duration,settings=std,changes={},check=false){
 m.reset();m.flow_mode(1);m.configure(...settings)
 const r=data(m.details(),12*128),events=[],checkpoints=[],arrival=[]
 const maxima={weep:0,spray:0,load:0,cond:0,froth:0,area:0,wall:0}
 const avg=new Float64Array(8)
 const last=Array.from({length:12},()=>new Float64Array(3))
 let d=data(m.snapshot(),320)
 for(let i=1;i<=Math.round(duration/dt);i++){
  if(changes[(i-1)*dt])m.configure(...changes[(i-1)*dt])
  // Input compositions are taken from the parcels arriving on this step.
  const incoming=check?Array.from({length:12},(_,j)=>{
   if(!j||j===11)return
   let li=data(m.profile(j-1,0,.9999),5).slice()
   let vi=data(m.profile(j+1,1,.9999),5).slice()
   let w=data(m.profile(j-1,2,.9999),5).slice()
   let e=data(m.profile(j+1,3,.9999),5).slice()
   let feed=data(m.profile(-1,0,.9999),5)
   return [1,2,3].map(k=>[li[0]*li[k]+w[0]*w[k]+e[0]*e[k]+(j===6?feed[0]*feed[k]:0),vi[0]*vi[k]])
  }):null
  m.observe(6);m.step(dt);m.snapshot()
  const now=i*dt
  worst.mass=Math.max(worst.mass,max(d.slice(19,22)))
  worst.energy=Math.max(worst.energy,Math.abs(d[22]))
  worst.pressure=Math.max(worst.pressure,d[317])
  assert.ok(Number.isFinite(worst.mass+worst.energy+d[317]))
  for(const [k,x] of [d[176],d[296],d[301],d[4],d[3],d[56]].entries())if(!events[k]&&x>1e-5)events[k]=now
  for(let k=0;k<6;k++)if(!arrival[k]&&r[784+16*k]>.00001)arrival[k]=now
  for(let j=1;j<=10;j++){
   let b=j*128,s=32+j*24,n=0,gas=0
   assert.ok(d[s+21]>=101.3&&Math.abs(d[s+21]+.001*d[s+22]-d[s+45])<1e-8)
   for(let k=b+16;k<b+112;k+=16){
    let h=r[k],u=r[k+2]
    assert.ok(h>=-1e-13&&h<.07&&Number.isFinite(h))
    if(h>1e-8){
     assert.ok(r[k+1]>=298.14&&r[k+1]<510)
     const x=r[k+6]+r[k+7]+r[k+8]
     worst.unit=Math.max(worst.unit,Math.abs(1-x))
    }
    const vm=[.018015/998.2,.046069/789,.076095/1055].reduce((z,v,i)=>z+v*(1+[.00050,.00115,.00078][i]*(r[k+1]-293.15))*r[k+6+i],0)
    if(vm>0)n+=h*.12*.0225/vm
    assert.ok(Math.abs(h-r[k+10]*(1-r[k+11]))<1e-10&&r[k+10]>=h-1e-10)
    assert.ok(r[k+11]>=0&&r[k+11]<=.841&&r[k+12]>0&&r[k+13]>=0)
    gas+=r[k+5]
    worst.temperature=Math.max(worst.temperature,r[k+1])
    worst.depth=Math.max(worst.depth,h)
    worst.velocity=Math.max(worst.velocity,Math.abs(u))
   }
   assert.ok(Math.abs(gas-1)<1e-9)
   worst.cellBalance=Math.max(worst.cellBalance,Math.abs(n-d[s]))
   assert.equal(r[b+4]-r[b+5]-r[b+6],r[b+11],'representative bubble count')
   for(const [key,index] of [['weep',116],['spray',117],['load',118],['cond',121],['froth',112],['area',115],['wall',119]])maxima[key]=Math.max(maxima[key],r[b+index])
   if(check){
    const exiting=data(m.profile(j,0,0),5).slice()
    const weep=data(m.profile(j,2,0),5).slice(),mist=data(m.profile(j,3,0),5).slice()
    if(i%20===0)for(let lane=1;lane<=6;lane++){
      const cell=b+lane*16
      for(const way of [2,3]){
        const q=data(m.profile(j,way,0,lane),5)[0]
        assert.ok(Math.abs(q-r[cell+12+way])<1e-9)
      }
    }
    assert.ok(Math.abs(weep[0]-r[b+116])+Math.abs(mist[0]-r[b+117])<1e-9)
    for(let c=0;c<3;c++){
     const [l,v]=incoming[j][c],inventory=d[s]*d[s+6+c],moving=r[b+12+c]
     const error=(inventory-last[j][c])/dt-l+exiting[0]*exiting[c+1]+weep[0]*weep[c+1]+mist[0]*mist[c+1]+moving
     worst.transfer=Math.max(worst.transfer,Math.abs(error),Math.abs(moving-(d[s+5]*d[s+9+c]-v)))
     last[j][c]=inventory
    }
   }
  }
  if(now>duration-20+1e-7){
    const flux=[d[1],d[2],...Array.from(d.slice(38,41),x=>x*d[1]),...Array.from(d.slice(302,305),x=>x*d[2])]
    flux.forEach((x,j)=>avg[j]+=x*dt/20)
  }
  if(i%Math.round(10/dt)===0){
    const state=[d[1],d[2],...d.slice(38,41),...d.slice(302,305),d[317],...Array.from({length:12},(_,j)=>d[33+24*j])]
    checkpoints.push(state)
    if(check&&now>=80&&now<=100){
      assert.ok(r[768+4]>0&&r[768+5]>0&&r[768+6]>0)
      assert.ok(r[768+8]>0&&r[768+10]>0&&r[768+9]>0&&r[768+9]<1)
      assert.ok(Math.abs(r[768+2])>0&&Math.abs(r[768+3])>0)
    }
  }
 }
 return {maxima,avg,end:d.slice(),f:r.slice(),events,arrival,checkpoints}
}
const main=simulate(.05,600,std,{},true)
const f=main.f,d=main.end
console.log('First observations (s)',main.events,'liquid front on tray 6',main.arrival)
// Cold metal can wet tray 1 before the first liquid reflux.
const [start,bottom,vapor,cond,reflux,firstWet]=main.events
assert.ok(start<bottom&&bottom<vapor&&vapor<cond&&cond<reflux&&firstWet>vapor&&firstWet<reflux)
console.log('peak',main.maxima,'mean outlet flux',main.avg,'details',f.slice(880,896))
console.log('film velocities',data(m.resistances(6,3),3))
assert.ok(main.maxima.cond>0&&main.maxima.weep>0&&main.maxima.spray>0)
assert.ok(f[880]>f[776]&&f[881]>0&&f[881]<1&&f[883]>0&&f[887]>298.15&&f[888]>298.15)
assert.ok(data(m.resistances(6,3),3).every(x=>x>0))
assert.ok(f[890]>600&&f[890]<1100&&f[891]>0&&f[892]>.008)
assert.ok(main.arrival.length===6&&main.arrival.every((t,i,a)=>!i||t>a[i-1]))
assert.ok(Math.abs(1-main.avg[0]-main.avg[1])<.002&&d[39]>.7&&d[304]>.38)
console.log('600 s products, xD, xB, bottom kPa',d[1],d[2],d.slice(38,41),d.slice(302,305),d[317])
console.log('steady component flux (mol/s)',std.slice(1,4).map((z,i)=>z-d[1]*d[38+i]-d[2]*d[302+i]))
console.log('tray 6 sensors',f.slice(768,784))
const half=simulate(.025,600)
for(const t of [40,60,100,200,600]){
 const i=t/10-1,delta=main.checkpoints[i].map((x,k)=>x-half.checkpoints[i][k])
 console.log('step diff, s, max flow, x, pressure kPa, temperature K',t,max(delta.slice(0,2)),max(delta.slice(2,8)),Math.abs(delta[8]),max(delta.slice(9)))
 if(t===600)assert.ok(max(delta.slice(2,8))<.004&&Math.abs(delta[8])<.05&&max(delta.slice(9))<.5)
}
const loaded=simulate(.05,160,[2,.4,.35,.25,65,6,0])
console.log('high load',loaded.maxima)
assert.ok(loaded.maxima.load>1&&loaded.maxima.spray>main.maxima.spray)
const cold=simulate(.05,80,quiet)
assert.equal(cold.end[1],0);assert.equal(cold.end[317],101.3);assert.equal(cold.f[772],0)
const halted=simulate(.05,180,std,{95:quiet})
console.log('heat off',halted.end[1],halted.end[301],halted.end[317],halted.f[779])
assert.ok(halted.end[1]<1e-4&&halted.end[301]<1e-6&&halted.end[317]<101.31&&halted.f[779]===0)
for(const z of [[2,.4,.35,.25,65,6,0],[2,0,1,0,65,6,0],[1,1,0,0,65,0,1],[.5,0,0,1,65,0,0],[.3,.01,.01,.98,65,6,1]])simulate(.05,180,z)
simulate(.05,450,std,{50:[2,0,1,0,65,0,0],100:[0,1,0,0,65,6,0],190:[.2,0,0,1,65,1,1],250:[2,1,0,0,0,1,0],320:std})
console.log('maximum errors and values',worst)
assert.ok(worst.mass<1e-7&&worst.energy<1e-4&&worst.unit<1e-9&&worst.cellBalance<1e-8&&worst.transfer<1e-7)
// Check displacement of the actual bubble samples shown in slow motion.
m.reset();m.flow_mode(1);m.configure(...std);m.observe(6)
const frames=Array.from({length:11},(_,i)=>data(m.sample(i),768))
let steps=0,merges=0,bursts=0,dyMax=0
for(let i=1;i<=2000;i++){
 m.step(.05)
 if(i<=1800)continue
 for(let j=0;j<10;j++){
   let a=frames[j],b=frames[j+1]
   for(let k=0;k<a.length;k+=8){
     if(a[k+6]!==1||a[k+7]!==b[k+7])continue
     if(b[k+6]===2){bursts++;continue}
     if(!b[k+6])continue
     if(b[k+3]>a[k+3]*1.01){merges++;continue}
     steps++
     dyMax=Math.max(dyMax,Math.abs(b[k+1]-a[k+1]-.005*b[k+4]))
   }
 }
}
console.log('motion', {steps,merges,bursts,dyMax})
assert.ok(steps>0&&bursts>0&&merges>0&&dyMax<1e-10)
console.log('FLOW PASS')
