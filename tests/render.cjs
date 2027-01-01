// Geometry and data isolation checks, independent of the browser and GPU.
const fs=require('node:fs'),assert=require('node:assert/strict')
const load=file=>new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(file)),{env:Math}).exports
const r=load('render.wasm'),s=load('model.wasm')
assert.notEqual(r.memory.buffer,s.memory.buffer)
assert.deepEqual(fs.readFileSync('render.wasm'),Buffer.from(fs.readFileSync('render.js','utf8').split("'")[1],'base64'))
const vertices=()=>new Float32Array(r.memory.buffer,r.verts(),r.vcount()*12)
function validate(){
  const v=vertices(),ix=new Uint16Array(r.memory.buffer,r.elements(),r.icount())
  assert.ok(v.every(Number.isFinite)&&ix.every(i=>i<r.vcount())&&ix.length%3===0)
  return ix
}
for(const near of [0,1]){
  r.deck(near)
  const ix=validate(),v=vertices()
  let area=0
  for(let i=0;i<ix.length;i+=3){
    const a=ix[i]*12,b=ix[i+1]*12,c=ix[i+2]*12
    if(v[a+1]||v[b+1]||v[c+1])continue
    area+=.5*Math.abs((v[b]-v[a])*(v[c+2]-v[a+2])-(v[b+2]-v[a+2])*(v[c]-v[a]))
  }
  const polygon=(r,n)=>n*.5*r*r*Math.sin(2*Math.PI/n)
  const exact=Math.PI*1.211**2-48*polygon(.042,near?16:8)-polygon(.092,near?24:12)
  console.log('deck LOD',near,'area',area,'relative error',Math.abs(1-area/exact))
  assert.ok(Math.abs(1-area/exact)<.003)
}
const input=new Float32Array(r.memory.buffer,r.input(),30),field=new Float32Array(r.memory.buffer,r.field(),288)
s.reset();s.flow_mode(1);s.configure(1,.4,.35,.25,45,1.25,0)
for(let i=0;i<1600;i++)s.step(.05)
const state=new Float64Array(s.memory.buffer,s.snapshot(),320),before=state.slice()
const details=new Float64Array(s.memory.buffer,s.details(),1536)
const clamp=(x,b)=>Math.max(0,Math.min(b,x))
let err=0
r.begin()
for(let j=1;j<=10;j++){
  const y=3.443-(j-1)*.795,dir=j%2?1:-1
  for(let i=0;i<6;i++)input.set([Math.min(.62,9.4*details[128*j+26+16*i]),.25,.3,.48,.4],i*5)
  field.set(new Float32Array(s.memory.buffer,s.waves(j,10),288))
  const start=r.vcount()
  r.sheet(0,y,1.201,dir,+(j===6))
  const v=vertices()
  for(let k=start*12;k<v.length;k+=12){
    const x=dir*v[k],z=v[k+2]
    // Original 50 ms display interpolation at the endpoint.
    const f=clamp((x/2.04+.5)*6-.5,5),i=Math.floor(f),a=f-i
    const h=input[5*i]*(1-a)+input[5*Math.min(i+1,5)]*a
    const u=clamp(x*(18/2.04)+8.5,16.99999),w=clamp(z*(16/1.68)+7.5,14.99999)
    const o=(u|0)*16+(w|0),b=u%1,c=w%1
    const dh=(1-b)*((1-c)*field[o]+c*field[o+1])+b*((1-c)*field[o+16]+c*field[o+17])
    const expected=y+v[k+10]*(h+Math.max(-.45*h,Math.min(.45*h,30*dh)))
    err=Math.max(err,Math.abs(v[k+1]-expected))
  }
}
validate();s.snapshot();assert.deepEqual(before,state)
console.log('maximum surface coordinate error',err,'graphics memory',r.memory.buffer.byteLength)
assert.ok(err<1e-6)
console.log('RENDER PASS')

// CFD perturbation and scalar mapping at the same surface vertex.
const map=new Float32Array(r.memory.buffer,r.meshPtr(),36*32*12*2)
for(let i=0;i<map.length;i+=12){
  map[i]=.05;map[i+5]=345;map[i+9]=i<36*32*12?.001:.003;map[i+4]=.45
}
r.begin();field.fill(0)
for(let i=0;i<6;i++)input.set([.15,.25,.3,.48,.4],5*i)
r.sheet(0,0,1.201,-1,1,2,.5,101.3)
const vv=vertices()
for(let off=0;off<vv.length;off+=12){
  assert.ok(Math.abs(vv[off+1]-vv[off+10]*(.15+9.4*.002))<1e-6)
  assert.ok(Math.abs(vv[off+6]-.575)<1e-6)
  assert.ok(Math.abs(vv[off+11]-.45)<1e-6)
}
s.snapshot();assert.deepEqual(before,state)
console.log('FIELD RENDER PASS')
