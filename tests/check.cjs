const fs=require('node:fs'), assert=require('node:assert/strict')
const wasm = fs.readFileSync('model.wasm')
const m=new WebAssembly.Instance(new WebAssembly.Module(wasm),{env:Math}).exports
const snapshot=()=>new Float64Array(m.memory.buffer,m.snapshot(),320)
const normal=[1,.40,.35,.25,45,1.25,0]
let err=0,energy=0,unit=0,min=0,maxT=0
const sum=a=>a.reduce((v,n)=>v+n,0)
const delta=(a,b)=>Math.max(...a.map((v,i)=>Math.abs(v-b[i])))
function simulate(dt,seconds,args=normal,changes={},trace=false){
  m.reset();m.configure(...args)
  assert.equal(sum(snapshot()),0)
  const events={}, trajectory=[]
  let prev
  for(let k=0;k<Math.round(seconds/dt);k++){
    const time=k*dt
    if(changes[time])m.configure(...changes[time])
    m.step(dt)
    let d=snapshot()
    for(let i=0;i<3;i++)err=Math.max(err,Math.abs(d[19+i]))
    energy=Math.max(energy,Math.abs(d[22]))
    for(let j=0;j<=11;j++){
      const p=32+j*24
      for(let i=0;i<14;i++)min=Math.min(min,d[p+i])
      maxT=Math.max(maxT,d[p+1])
      for(const q of [6,9]){
        const n=d[p+q]+d[p+q+1]+d[p+q+2]
        unit=Math.max(unit,Math.abs(n-(n>.5?1:0)))
        if(d[p+(q===6?0:5)]>1e-7)assert.ok(n>.99)
      }
      assert.ok(d[p+1]===0 || (d[p+1]>295 && d[p+1]<495))
    }
    if(trace){
      const watched={feed:d[176],kettle:d[296],vapor:d[301],condenser:d[4],reflux:d[3],tray1:d[56]}
      for(const [key,value] of Object.entries(watched))if(value>1e-5 && !events[key])events[key]=time+dt
    }
    if((k+1)%Math.round(10/dt)===0){
      trajectory.push([d[1],d[2],...d.slice(38,41),...d.slice(302,305),...Array.from({length:12},(_,j)=>d[33+24*j])])
      if(Math.abs(time+dt-seconds+10)<.001)prev=d.slice()
    }
  }
  let end=snapshot().slice()
  if(trace){
    console.log('first events (s)',events)
    const seq=Object.values(events)
    assert.equal(seq.length,6)
    assert.ok(seq.every((x,i)=>!i||x>seq[i-1]))
    console.log('steady (mol/s)',end[1],end[2],1-end[1]-end[2],
      normal.slice(1,4).map((z,i)=>z-end[1]*end[38+i]-end[2]*end[302+i]))
    console.log('steady xD,xB',end.slice(38,41),end.slice(302,305),'10s delta',delta(end.slice(32),prev.slice(32)))
    assert.ok(Math.abs(1-end[1]-end[2])<1e-4)
    assert.ok(end[39]>.7 && end[304]>.38)
  }
  return {end,trajectory}
}
const ref=simulate(.05,600,normal,{},true)
const fine=simulate(.025,600)
for(const j of [2,5,9,19,59]){
 const a=ref.trajectory[j],b=fine.trajectory[j]
 console.log('step diff',10*(j+1),'s: D/B, x, T',delta(a.slice(0,2),b.slice(0,2)),delta(a.slice(2,8),b.slice(2,8)),delta(a.slice(8),b.slice(8)))
}
const cold=simulate(.05,100,[1,.4,.35,.25,0,6,0])
assert.equal(cold.end[1],0)
assert.equal(cold.end[301],0)
const stop=simulate(.05,180,normal,{80:[0,0,1,0,0,0,0]})
assert.ok(stop.end[4]<1e-6 && stop.end[1]<1e-6)
assert.ok(sum(stop.end.slice(16,19))>1)
for(const cfg of [[0,0,0,1,65,0,0],[2,0,1,0,65,6,0],[1,1,0,0,65,0,1],[.1,0,0,1,65,0,0],
  [1,.4,.35,.25,45,1.25,1],[.3,.01,.01,.98,65,6,1]]){
  simulate(.05,220,cfg)
}
simulate(.05,500,normal,{40:[2,0,1,0,65,0,0],70:[0,1,0,0,65,6,0],130:[.2,0,0,1,65,1,1],240:[2,1,0,0,0,1,0],320:normal})
console.log({err,energy,unit,min,maxT,wasmBytes:wasm.length,memory:m.memory.buffer.byteLength})
assert.ok(err<1e-7 && energy<1e-4 && unit<1e-8 && min>=-1e-9 && maxT<495)
assert.ok(fs.readFileSync('model.js','utf8').includes(wasm.toString('base64')))
console.log('PASS')
