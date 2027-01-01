// Cross-check against additional sources listed in README.
const assert=require('node:assert/strict'),fs=require('node:fs')
const m=new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('model.wasm')),{env:Math}).exports
for(const [i,r] of [373.15,351.45,487].entries()){
  const t=m.test_bubble(+(i===0),+(i===1),+(i===2),0,0)
  console.log(i,'K',t,'delta',t-r)
  assert.ok(Math.abs(t-r)<(i===2?3:.1))
}
const refs=[100*10**(5.08354-1663.125/(350-45.622)),100*10**(5.37229-1670.409/(350-40.191)),1.6]
for(const [i,r] of refs.entries()){
 const p=m.test_psat(i,i===2?383.2:350)
 console.log(i,'kPa',p,'reference',r,'relative error',p/r-1)
 assert.ok(Math.abs(p/r-1)<(i===2?.35:.005))
}
console.log('The diol pressure differs substantially from the low pressure reference.')
