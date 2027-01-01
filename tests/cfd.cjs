// Run from the project root. Same binary and parameter conventions as the UI.
const fs=require('node:fs'),assert=require('node:assert/strict')
const m=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('model.wasm')),{env:Math}).exports
const f=(p,n)=>new Float32Array(m.memory.buffer,p,n)
const stages=Array.from({length:10},(_,k)=>[f(m.measures(k+1),32),f(m.field2(k+1),36*32*12),f(m.field3(k+1),640*12)])
const main=[1,.4,.35,.25,45,1.25,0]
const max={mol:0,J:0,unit:0,corrected:0},abs=Math.abs
function trial(dt,duration,on=1,config=main,changes={},watch=false){
 m.reset();m.flow_mode(1);m.cfd_mode(on);m.configure(...config)
 const d=new Float64Array(m.memory.buffer,m.snapshot(),320),detail=new Float64Array(m.memory.buffer,m.details(),1536)
 const series={},outlet=[0,0,0],mean=new Float64Array(8)
 for(const [a,b,c] of stages)assert.ok(!a.some(Boolean)&&!b.some(Boolean)&&!c.some(Boolean))
 for(let it=1;it<=Math.round(duration/dt);it++){
  const t=it*dt
  if(changes[(it-1)*dt])m.configure(...changes[(it-1)*dt])
  if(watch)m.observe(it%13)
  m.step(dt);m.snapshot()
  max.mol=Math.max(max.mol,abs(d[19]),abs(d[20]),abs(d[21]))
  max.J=Math.max(max.J,abs(d[22]))
  const state=[d[1],d[2],...d.slice(38,41),...d.slice(302,305),d[317],...Array.from({length:12},(_,j)=>d[33+j*24])]
  if(t>duration-20){
   for(let k=0;k<3;k++)outlet[k]+=(d[1]*d[38+k]+d[2]*d[302+k])*dt/20
   for(let k=0;k<8;k++)mean[k]+=state[k]*dt/20
  }
  for(let j=0;j<12;j++)assert.ok(d[32+24*j]>=-1e-12)
  if(t%10===0)series[t]=state
  if(!on||t%1)continue
  for(const [j,[r,a,b]] of stages.entries()){
   const p=128*(1+j)
   assert.equal(detail[p+4]+r[13]-detail[p+5]-detail[p+6],detail[p+11])
   assert.ok(r.every(Number.isFinite))
   for(const v of [a,b]){
    for(let i=0;i<v.length;i+=12){
     assert.ok(Number.isFinite(v[i]+v[i+1]+v[i+2]+v[i+3]+v[i+4]+v[i+5]+v[i+9]+v[i+10]+v[i+11]))
     assert.ok(v[i+4]>=0&&v[i+4]<1)
     if(!v[i+5])continue
     for(let k=6;k<=8;k++)assert.ok(v[i+k]>=0&&v[i+k]<=1.000001)
     max.unit=Math.max(max.unit,abs(v[i+6]+v[i+7]+v[i+8]-1))
    }
   }
   if(t===90&&config===main){
    assert.ok(r[0]>0&&r[1]>0&&r[4]>0&&r[5]>0&&r[6]>0&&r[7]>0&&r[9]<r[8]&&r[19]>1&&r[25]>1&&r[14]>0)
    max.corrected=Math.max(max.corrected,r[9]/r[8])
    assert.ok(b.some((x,i)=>i%12===2&&x<0)&&b.some((x,i)=>i%12===2&&x>0))
   }
  }
 }
 const report={dt,duration,on,mean:[...mean],balance:outlet.map((x,i)=>config[0]*config[1+i]-x),splits:stages.map(s=>s[0][13])}
 console.log(JSON.stringify(report))
 return {series,end:d.slice(),report}
}
const standard=trial(.05,600),half=trial(.025,600),old=trial(.05,600,0)
assert.ok(standard.report.balance.every(x=>abs(x)<.002))
assert.ok(standard.report.splits.some(x=>x>0))
for(let i=0;i<10;i++)assert.ok(abs(standard.report.splits[i]/half.report.splits[i]-1)<.05)
for(const t of [40,60,100,200,600]){
 for(const [which,other] of [['half',half],['old',old]]){
  const err=standard.series[t].map((v,j)=>abs(v-other.series[t][j]))
  const x=Math.max(...err.slice(2,8)),temp=Math.max(...err.slice(9))
  console.log(which,t,Math.max(err[0],err[1]),x,err[8],temp)
  if(t===600&&which==='half')assert.ok(x<.004&&temp<.5&&err[8]<.05)
 }
}
const cool=trial(.05,150,1,main,{95:[1,.4,.35,.25,0,1.25,0]},true)
assert.deepEqual(cool.series[90],standard.series[90])
assert.ok(cool.end[1]<.001&&stages.every(a=>a[0][6]<.01))
trial(.05,110,1,[2,.4,.35,.25,65,6,2])
trial(.05,60,1,[0,.4,.35,.25,65,6,1])
assert.ok(stages.every(a=>!a[1].some(Boolean)&&!a[2].some(Boolean)))
console.log('worst',max,'WASM RAM',m.memory.buffer.byteLength)
assert.ok(max.mol<1e-7&&max.J<1e-4&&max.unit<1e-6)
