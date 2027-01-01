const fs = require('node:fs')
const m = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync('model.wasm')),{env:Math}).exports
const rows=JSON.parse(fs.readFileSync(0,'utf8'))
console.log(JSON.stringify((process.argv[2]==='thermal'?[2]:[0,1]).map(mode=>rows.map(x=>[0,1,2,3].map(i=>m.test_bubble(...x,mode,i))))))
