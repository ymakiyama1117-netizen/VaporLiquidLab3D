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
 const last=Array.from({length:12},()=>new Float64Array(3))
 let d=data(m.snapshot(),320)
 for(let i=1;i<=Math.round(duration/dt);i++){
  if(changes[(i-1)*dt])m.configure(...changes[(i-1)*dt])
  // Input compositions are taken from the parcels arriving on this step.
  const incoming=check?Array.from({length:12},(_,j)=>{
   if(!j||j===11)return
   let li=data(m.profile(j-1,0,.9999),5).slice()
   let vi=data(m.profile(j+1,1,.9999),5).slice()
   let feed=data(m.profile(-1,0,.9999),5)
   return [1,2,3].map(k=>[li[0]*li[k]+(j===6?feed[0]*feed[k]:0),vi[0]*vi[k]])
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
    n+=h*.12*.0225/4.5e-5;gas+=r[k+5]
    worst.temperature=Math.max(worst.temperature,r[k+1])
    worst.depth=Math.max(worst.depth,h)
    worst.velocity=Math.max(worst.velocity,Math.abs(u))
   }
   assert.ok(Math.abs(gas-1)<1e-9)
   worst.cellBalance=Math.max(worst.cellBalance,Math.abs(n-d[s]))
   assert.equal(r[b+4]-r[b+5]-r[b+6],r[b+11],'representative bubble count')
   if(check){
    const exiting=data(m.profile(j,0,0),5)
    for(let c=0;c<3;c++){
     const [l,v]=incoming[j][c],inventory=d[s]*d[s+6+c],moving=r[b+12+c]
     const error=(inventory-last[j][c])/dt-l+exiting[0]*exiting[c+1]+moving
     worst.transfer=Math.max(worst.transfer,Math.abs(error),Math.abs(moving-(d[s+5]*d[s+9+c]-v)))
     last[j][c]=inventory
    }
   }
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
 return {end:d.slice(),f:r.slice(),events,arrival,checkpoints}
}
const main=simulate(.05,600,std,{},true)
const f=main.f,d=main.end
console.log('First observations (s)',main.events,'liquid front on tray 6',main.arrival)
assert.ok(main.events.every((t,i,a)=>i===0||t>a[i-1]))
assert.ok(main.arrival.length===6&&main.arrival.every((t,i,a)=>!i||t>a[i-1]))
assert.ok(Math.abs(1-d[1]-d[2])<.0001&&d[39]>.7&&d[304]>.38)
console.log('600 s products, xD, xB, bottom kPa',d[1],d[2],d.slice(38,41),d.slice(302,305),d[317])
console.log('steady component flux (mol/s)',std.slice(1,4).map((z,i)=>z-d[1]*d[38+i]-d[2]*d[302+i]))
console.log('tray 6 sensors',f.slice(768,784))
const half=simulate(.025,600)
for(const t of [40,60,100,200,600]){
 const i=t/10-1,delta=main.checkpoints[i].map((x,k)=>x-half.checkpoints[i][k])
 console.log('step diff, s, max flow, x, pressure kPa, temperature K',t,max(delta.slice(0,2)),max(delta.slice(2,8)),Math.abs(delta[8]),max(delta.slice(9)))
 if(t===600)assert.ok(max(delta.slice(2,8))<.004&&Math.abs(delta[8])<.05&&max(delta.slice(9))<.5)
}
const cold=simulate(.05,80,quiet)
assert.equal(cold.end[1],0);assert.equal(cold.end[317],101.3);assert.equal(cold.f[772],0)
const halted=simulate(.05,180,std,{95:quiet})
console.log('heat off',halted.end[1],halted.end[301],halted.end[317],halted.f[779])
assert.ok(halted.end[1]<1e-4&&halted.end[301]<1e-6&&halted.end[317]<101.31&&halted.f[779]===0)
for(const z of [[2,.4,.35,.25,65,6,0],[2,0,1,0,65,6,0],[1,1,0,0,65,0,1],[.5,0,0,1,65,0,0],[.3,.01,.01,.98,65,6,1]])simulate(.05,180,z)
simulate(.05,450,std,{50:[2,0,1,0,65,0,0],100:[0,1,0,0,65,6,0],190:[.2,0,0,1,65,1,1],250:[2,1,0,0,0,1,0],320:std})
console.log('maximum errors and values',worst)
assert.ok(worst.mass<1e-7&&worst.energy<1e-4&&worst.unit<1e-9&&worst.cellBalance<1e-8&&worst.transfer<1e-7)
// Check the actual 5 ms samples that the slow motion renderer receives.
// Compare a single-size freely rising sphere with constant-diameter terminal
// velocity. Exclude coalesced bubbles. Hydrostatic expansion is small here.
function motion(){
 m.reset();m.flow_mode(1);m.configure(...std);m.observe(6)
 const g=9.81,rho=940,diameter=Math.cbrt(6*.036*.00130/(g*rho))
 const terminal=Math.sqrt(4*g*diameter/(3*.9))
 const samples=Array.from({length:11},(_,j)=>data(m.sample(j),768))
 const cells=data(m.details(),12*128).subarray(768)
 let rises=0,settled=0,maxSlip=0,maxHeightError=0,maxPError=0,mergers=0,pops=0
 for(let i=1;i<=2000;i++){
  m.step(.05);m.snapshot()
  if(i<=1800)continue
  for(let k=0;k<6;k++){
   const h=cells[16+16*k],p=cells[25+16*k]
   maxPError=Math.max(maxPError,Math.abs(1000*(p-cells[0])-rho*g*h))
  }
  for(let s=0;s<10;s++){
   const a=samples[s],b=samples[s+1]
   for(let k=0;k<768;k+=8){
    if(a[k+6]!==1||a[k+7]!==b[k+7])continue
    if(b[k+6]===2){pops++;continue}
    if(b[k+6]!==1)continue
    if(b[k+3]>a[k+3]*1.01){mergers++;continue}
    rises++
    const dy=b[k+1]-a[k+1]
    assert.ok(dy>0&&b[k+4]>0&&b[k+3]>=a[k+3])
    maxHeightError=Math.max(maxHeightError,Math.abs(dy-.005*b[k+4]))
    if(b[k+5]>=.04&&b[k+3]<1.002*diameter){
      settled++
      maxSlip=Math.max(maxSlip,Math.abs(b[k+4]/terminal-1))
    }
   }
  }
 }
 console.log('motion 90-100 s',{diameter,terminal,rises,settled,maxSlip,maxHeightError,maxPError,mergers,pops})
 assert.ok(rises>0&&settled>0&&pops>0&&mergers>0)
 assert.ok(maxSlip<.01&&maxHeightError<1e-12&&maxPError<1e-7)
}
motion()
console.log('FLOW PASS')
