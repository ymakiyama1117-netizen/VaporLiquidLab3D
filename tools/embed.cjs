const fs=require('node:fs')
for(const name of ['model','render']){
  const bytes=fs.readFileSync(name+'.wasm')
  const mod=new WebAssembly.Module(bytes)
  console.log(bytes.length,WebAssembly.Module.imports(mod),WebAssembly.Module.exports(mod))
  fs.writeFileSync(name+'.js',"const "+name+"Bytes=Uint8Array.from(atob('"+bytes.toString('base64')+"'),c=>c.charCodeAt(0))\n")
}
