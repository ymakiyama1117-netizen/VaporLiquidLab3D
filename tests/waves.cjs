// Exercise the same numerical surface that drives the WebGL vertices.
const fs=require('node:fs'),assert=require('node:assert/strict')
const m=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('model.wasm')),{env:Math}).exports
const grid=(j,k=10)=>new Float32Array(m.memory.buffer,m.waves(j,k),288)
const mean=h=>h.reduce((a,b)=>a+b,0)/h.length
const amplitude=h=>h.reduce((a,b)=>Math.max(a,Math.abs(b)),0)
const base=[1,.4,.35,.25,45,1.25,0]
function start(){
  m.reset();m.flow_mode(1);m.configure(...base)
  for(let j=1;j<=10;j++)for(let u=0;u<=10;u++)assert.equal(amplitude(grid(j,u)),0)
}
start()
for(let i=0;i<10;i++)m.step(.05)
assert.equal(amplitude(grid(6)),0)
m.step(.05)
const first=amplitude(grid(6))
assert.ok(first>1e-6)
assert.equal(amplitude(grid(6).slice(96)),0)
for(let i=0;i<5;i++)m.step(.05)
const downstream=amplitude(grid(6).slice(96))
assert.ok(downstream>1e-7)
for(let i=0;i<64;i++)m.step(.05)
const quiet=amplitude(grid(6))
assert.ok(quiet<first*.01)
console.log('inlet, downstream, quiet (m)',first,downstream,quiet)
const detail=new Float64Array(m.memory.buffer,m.details(),12*128)
let maxOffset=0,peak=0,minActive=1
for(let i=0;i<1720;i++){
  m.observe(12);m.step(.05)
  if(i<1600)continue
  m.snapshot()
  for(let j=1;j<=10;j++){
    assert.ok(detail[128*j+6]>0)
    const last=new Float64Array(m.memory.buffer,m.sample(10,j),768)
    const live=new Float64Array(m.memory.buffer,m.bubbles(j),768)
    assert.deepEqual(last,live)
    for(let u=0;u<=10;u++){
      const h=grid(j,u),a=amplitude(h)
      peak=Math.max(peak,a);minActive=Math.min(minActive,a)
      maxOffset=Math.max(maxOffset,Math.abs(mean(h)))
      assert.ok(a<=.003001&&maxOffset<1e-9&&minActive>1e-6)
    }
  }
}
console.log('all ten active, max displacement, max mean offset (m)',minActive,peak,maxOffset)
for(const dt of [.0625,.025,.0125,.01]){
  start()
  for(let n=0;n<3/dt;n++){
    m.step(dt)
    assert.ok(amplitude(grid(6))<=.003001)
  }
}
start()
console.log('WAVES PASS')
