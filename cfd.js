// Read-only field views. The schedule and physical state never depend on the camera.
function fieldReader(api){
  const series=(method,size)=>Array.from({length:11},(_,j)=>new Float32Array(api.memory.buffer,api[method](j),size))
  const planes=series('field2',36*32*12),boxes=series('field3',640*12),metrics=series('measures',32)
  const prev=planes.map(a=>a.slice()),prior=boxes.map(a=>a.slice())
  const clamp=(x,b)=>Math.max(0,Math.min(b,x))
  let f=1
  function prepare(){
    for(let j=1;j<=10;j++){prev[j].set(planes[j]);prior[j].set(boxes[j])}
  }
  function idx(x,z){return 12*((clamp(x*(36/2.04)+18,35)|0)*32+(clamp(z*(32/1.68)+16,31)|0))}
  function relief(j,x,z){
    const u=clamp(x*(36/2.04)+17.5,34.99999),v=clamp(z*(32/1.68)+15.5,30.99999)
    const i=u|0,k=v|0,o=(i*32+k)*12+9,a=u-i,b=v-k
    const h=p=>(1-a)*((1-b)*p[o]+b*p[o+12])+a*((1-b)*p[o+384]+b*p[o+396])
    return 9.4*((1-f)*h(prev[j])+f*h(planes[j]))
  }
  const maps={velocity:2,temp:3,press:4,0:5,1:6,2:7,void:8,curl:9,stream:2}
  // Normalized x, z, y. Trilinear interpolation of a staggered velocity field.
  function vector(j,x,z,y,gas=false){
    const a=boxes[j],b=prior[j],r=metrics[j],out=[0,0,0,0]
    const h=Math.max(.004,Math.min(.08,r[3]))
    for(let c=0;c<4;c++){
      const u=clamp(8*x-(c===0?1:.5),6.99999),v=clamp(8*z-(c===1?1:.5),6.99999),w=clamp(10*y-(c===2?1:.5),8.99999)
      const i=u|0,k=v|0,l=w|0,t=u-i,s=v-k,q=w-l
      const o=(l*64+i*8+k)*12+(c===3?4:c)
      for(let m=0;m<8;m++){
        const p=o+(m&1)*12+(m&2)*48+(m&4)*192
        out[c]+=(m&1?s:1-s)*(m&2?t:1-t)*(m&4?q:1-q)*(b[p]+(a[p]-b[p])*f)
      }
    }
    if(gas)out[2]+=Math.min(.24,Math.sqrt(9.81*local.data[j*128+16*4+12]))
    out[0]/=.018;out[1]/=.018;out[2]/=h
    return out
  }
  // Integral curves at the current instant. Arrowheads encode orientation.
  function paths(j,emit,gas=false){
    const h=metrics[j][3]
    if(h<.0002)return
    for(let s=0;s<18;s++){
      let x=gas?(s%2?.3125:.6875):.045,z=gas?.43+.07*(s%3):.13+.37*(s%3),y=gas?.02:.086+.165*(s/3|0)
      if(gas&&metrics[j][6]<.01)continue
      if(!gas&&s>=12){x=.26+.46*(s%2);z=.35+.14*(s%3);y=.045}
      let last=null
      for(let k=0;k<38;k++){
        if(x<0||x>1||z<0||z>1||y<0||y>1)break
        const v=vector(j,x,z,y,gas)
        const len=Math.hypot(v[0],v[1],v[2])
        if(len<.01)break
        const dt=Math.min(.025,.038/len)
        emit(x,z,y,v[3],k,last,s)
        last=[x,z,y]
        const w=vector(j,x+.5*dt*v[0],z+.5*dt*v[1],y+.5*dt*v[2],gas)
        x+=w[0]*dt;z+=w[1]*dt;y+=w[2]*dt
      }
    }
  }
  return {planes,boxes,metrics,prev,prior,idx,relief,prepare,paths,
    blend(t){f=t},get fraction(){return f},
    sheet(wasm,mesh,j,p,dir,near,mode,pressure){
      mesh.set(prev[j]);mesh.set(planes[j],prev[j].length)
      wasm.sheet(0,p.y,1.201,dir,+near,maps[mode]||1,f,pressure)
    },
    plume(j,dir,p,dot,phase){
      const h=Math.min(.62,metrics[j][3]*9.4)
      const plot=gas=>(x,z,y,a,k)=>dot(dir*(.17+.272*(x-.5)),p.y+.006+y*h,.161+.252*(z-.5),k%9?.009:.018,
        gas?[1,.76,.29]:[.68,1,.99],.95)
      if(phase!=='gas')paths(j,plot(false))
      if(phase!=='liquid')paths(j,plot(true),true)
    }
  }
}

// Section viewer. Geometry, colors and arrows all read the same fields as WebGL.
function flowInstrument(grid){
  const dlg=$('fieldDialog'),canvas=$('fieldCanvas'),ctx=canvas.getContext('2d')
  const props=[['液の速さ','cm/s',1],['圧力変動','Pa',2],['気体率','%',1],['液温','°C',2],['水','mol%',2],['エタノール','mol%',2],['1,3-PDO','mol%',2],['渦度','s⁻¹',1],['界面積密度','m²/m³',0]]
  const colors=[[22,52,105],[18,124,166],[55,220,192],[255,220,114],[255,104,71]]
  const lut=Array.from({length:256},(_,i)=>{
    const t=i/255*3.999999,k=t|0
    return 'rgb('+colors[k].map((x,c)=>Math.round(x+(colors[k+1][c]-x)*(t-k))).join(',')+')'
  })
  const map=document.createElement('canvas')
  map.width=36;map.height=32
  const paintMap=map.getContext('2d'),tile=paintMap.createImageData(36,32)
  const palette=lut.map(s=>s.slice(4,-1).split(',').map(Number))
  const el=$('fieldTray'),attr=$('fieldVariable'),slice=$('slice')
  el.innerHTML=stages.slice(1,11).map(([i,s])=>'<option value="'+i+'">'+s+'</option>').join('')
  attr.innerHTML=props.map(([s],i)=>'<option value="'+i+'">'+s+'</option>').join('')
  $('fieldSpeed').innerHTML=$('rate').innerHTML
  let lastLabels=-1,three=false,theta=.59,anchor=null,pick=null,prev=0,refresh=true,flat=null,W=0,H=0
  const redraw=()=>{refresh=true}
  const change=()=>{pick=null;redraw()}
  const switchView=i=>{
    three=!!i;highlight('dimension',i);$('sliceRow').hidden=!three;change()
  }
  tabs('dimension',switchView)
  attr.onchange=el.onchange=change;slice.oninput=redraw
  $('fieldSpeed').onchange=()=>{rate($('fieldSpeed').selectedIndex);redraw()}
  $('fieldZoom').onclick=()=>{dlg.close();selectObject(+el.value,true);scene.go('bubble',+el.value);highlight('angles',-1)}
  $('inspect').onclick=()=>{
    el.value=selected>0&&selected<11?selected:6
    $('fieldSpeed').selectedIndex=$('rate').selectedIndex
    document.body.classList.add('fieldOpen');dlg.showModal();switchView(0)
  }
  dlg.onclose=()=>{document.body.classList.remove('fieldOpen');dirty=true}
  $('fieldPlay').onclick=()=>{run(!playing);redraw()}
  canvas.onpointerdown=e=>{
    canvas.setPointerCapture(e.pointerId)
    if(three)anchor=[e.clientX,theta]
    else if(flat){
      const [x,z,w,h]=flat,u=(e.offsetX-x)/w,v=(e.offsetY-z)/h
      if(Math.abs(u-.5833)<.084&&Math.abs(v-.596)<.091)switchView(1)
      else if(u>=0&&u<1&&v>=0&&v<1)pick=[u*36|0,v*32|0]
      else pick=null
    }
    redraw()
  }
  canvas.onpointermove=e=>{if(anchor&&three){theta=anchor[1]+(e.clientX-anchor[0])*.012;redraw()}}
  canvas.onlostpointercapture=()=>{anchor=null}
  new ResizeObserver(redraw).observe(canvas)
  const labelAt=(s,x,y,color='#bdd3e4',align='left',size=11)=>{
    ctx.fillStyle=color;ctx.font='550 '+size+'px system-ui,sans-serif';ctx.textAlign=align;ctx.fillText(s,x,y)
  }
  function line(a,b,color,lw=1,tip=0){
    const [x,y]=a,[u,v]=b
    ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=lw;ctx.moveTo(x,y);ctx.lineTo(u,v)
    if(tip){
      const r=Math.atan2(v-y,u-x)
      for(const d of [-.55,.55]){ctx.moveTo(u,v);ctx.lineTo(u-tip*Math.cos(r+d),v-tip*Math.sin(r+d))}
    }
    ctx.stroke()
  }
  function poly(points,color){
    ctx.beginPath()
    for(const p of points)ctx.lineTo(...p)
    ctx.closePath();ctx.fillStyle=color;ctx.fill()
  }
  const values=new Float32Array(1152)
  function paint(ms,force){
    if(!refresh&&(!force||ms-prev<30))return
    const refreshLabels=refresh||!playing;prev=ms;refresh=false
    const j=+el.value,k=+attr.value,r=grid.metrics[j],a=three?grid.boxes[j]:grid.planes[j]
    const prior=three?grid.prior[j]:grid.prev[j],f=grid.fraction
    W=canvas.clientWidth;H=canvas.clientHeight
    const dpi=Math.min(playing?1.25:2,devicePixelRatio)
    if(canvas.width!==Math.round(W*dpi)||canvas.height!==Math.round(H*dpi)){
      canvas.width=Math.round(W*dpi);canvas.height=Math.round(H*dpi)
    }
    ctx.setTransform(dpi,0,0,dpi,0,0);ctx.clearRect(0,0,W,H)
    const val=o=>prior[o]+(a[o]-prior[o])*f
    let lo=Infinity,hi=-Infinity
    for(let i=0;i<a.length/12;i++){
      const n=12*i
      if(!a[n+5]||(!prior[n+5]&&f<1)){values[i]=NaN;continue}
      const x=k===0?100*Math.hypot(val(n),val(n+1),val(n+2)):k===1?val(n+3):k===2?100*val(n+4):
        k===3?val(n+5)-273.15:k<=6?100*val(n+2+k):val(n+k+3)
      values[i]=x;lo=Math.min(lo,x);hi=Math.max(hi,x)
    }
    const wet=hi>=lo
    if(k===1||k===7){hi=Math.max(.05,Math.abs(lo),Math.abs(hi));lo=-hi}
    else if(k===0||k===2||k===8)lo=0
    if(hi-lo<.05){const mid=(hi+lo)*.5;lo=mid-.025;hi=mid+.025}
    const entry=i=>Math.max(0,Math.min(255,(values[i]-lo)*255/(hi-lo)|0))
    const color=i=>isNaN(values[i])?'#112a40':lut[entry(i)]
    const [title,unit,precision]=props[k]
    const fmt=n=>n.toFixed(precision)
    const legend=$('fieldBar').children
    const report=refreshLabels||ms-lastLabels>=250
    if(report){
    lastLabels=ms
    const min=wet?fmt(lo):'—',max=(wet?fmt(hi)+' ':'')+unit
    if(legend[0].textContent!==min)legend[0].textContent=min
    if(legend[1].textContent!==max)legend[1].textContent=max
    label('fieldTime',d[0].toFixed(2)+' s'+(playing&&fps?'  ·  '+fps+' fps':''))
    label('fieldPlay',playing?'一時停止':tick?'再開':'開始')
    label('sliceOut',(+slice.value+1)+' / 8')
    }
    if(three){
      const h=Math.max(.004,Math.min(.08,r[3])),ratio=Math.max(.56,Math.min(1.39,h/.018))
      const c=Math.cos(theta),s=Math.sin(theta),scale=Math.min((W-34)/1.42,(H-62)/(.94*ratio+.53))
      function project(x,z,y){
        const X=x-.5,Z=z-.5
        return [W/2+scale*(c*X-s*Z),H/2+scale*(.36*(s*X+c*Z)-.94*ratio*(y-.5))]
      }
      const edges=(y,col)=>{
        for(const u of [0,1]){
          line(project(0,u,y),project(1,u,y),col)
          line(project(u,0,y),project(u,1,y),col)
        }
      }
      poly([project(0,0,0),project(1,0,0),project(1,1,0),project(0,1,0)],'#27475c')
      edges(0,'#84b9cc')
      for(const x of [0,1])for(const z of [0,1])line(project(x,z,0),project(x,z,1),'#6d9facaa')
      for(const x of [.3125,.6875]){
        poly(Array.from({length:20},(_,i)=>project(x+.083*Math.cos(i*.31416),.5+.083*Math.sin(i*.31416),0)),'#051729')
      }
      const z=(+slice.value+.5)/8
      ctx.globalAlpha=.82
      for(let x=0;x<8;x++)for(let y=0;y<10;y++){
        const p=(u,v)=>project((x+u)/8,z,(y+v)/10)
        poly([p(0,0),p(1,0),p(1,1),p(0,1)],color(y*64+x*8+(+slice.value)))
      }
      ctx.globalAlpha=1
      for(const gas of [false,true]){
        if(!wet)continue
        ctx.beginPath()
        grid.paths(j,(x,z,y,air,n,last,id)=>{
          if(!last||gas&&id>=6)return

          ctx.globalAlpha=gas?.96:.79
          const [X,Z]=project(...last),[U,V]=project(x,z,y)
          ctx.moveTo(X,Z);ctx.lineTo(U,V)
          if(n%13===6){
            const r=Math.atan2(V-Z,U-X)
            for(const d of [-.55,.55]){ctx.moveTo(U,V);ctx.lineTo(U-4.5*Math.cos(r+d),V-4.5*Math.sin(r+d))}
          }
        },gas)
        ctx.strokeStyle='#081e3b99';ctx.lineWidth=gas?3.1:2.35;ctx.stroke()
        ctx.strokeStyle=gas?'#ffd480':'#c4fffc';ctx.lineWidth=gas?1.9:1.15;ctx.stroke()
      }
      ctx.globalAlpha=1
      edges(1,'#99daea')
      labelAt('18 × 18 mm  ·  8 × 8 × 10',12,18)
      labelAt('層高 '+(r[3]*1000).toFixed(1)+' mm',W-12,18,'#d0e2ee','right')
      labelAt('↗ 液の流線',13,H-10,'#b3fff8')
      labelAt('↑ 気体の流線',W-13,H-10,'#ffd480','right')
    }else{
      const w=Math.min(W-24,(H-58)*36/32),h=w*32/36,x=(W-w)/2,z=(H-h)/2,step=w/36
      flat=[x,z,w,h]
      for(let i=0;i<36;i++)for(let b=0;b<32;b++){
        const n=i*32+b,p=4*(36*b+i),rgb=isNaN(values[n])?[17,42,64]:palette[entry(n)]
        tile.data[p]=rgb[0];tile.data[p+1]=rgb[1];tile.data[p+2]=rgb[2];tile.data[p+3]=255
      }
      paintMap.putImageData(tile,0,0)
      ctx.imageSmoothingEnabled=false;ctx.drawImage(map,x,z,w,h)
      ctx.beginPath()
      for(let i=1;i<36;i+=3)for(let b=1;b<32;b+=3){
        const o=12*(i*32+b)
        if(!a[o+5])continue
        const u=val(o),v=val(o+1),mag=Math.hypot(u,v)
        if(mag<.0003)continue
        const l=step*Math.min(1.18,.3+mag*14)/mag
        const X=x+(i+.5)*step,Z=z+(b+.5)*step
        const endX=X+l*u,endZ=Z+l*v
        ctx.moveTo(X-l*u,Z-l*v);ctx.lineTo(endX,endZ)
        for(const dir of [-1,1]){
          ctx.moveTo(endX,endZ);ctx.lineTo(endX-(2.8*u+dir*1.7*v)/mag,endZ-(2.8*v-dir*1.7*u)/mag)
        }
      }
      ctx.strokeStyle='#071c39a1';ctx.lineWidth=2.8;ctx.stroke()
      ctx.strokeStyle='#ffffffed';ctx.lineWidth=1.12;ctx.stroke()
      ctx.strokeStyle='#c2e5fb66';ctx.lineWidth=1
      for(let i=0;i<6;i++)ctx.strokeRect(x+w*i/6,z,w/6,h)
      for(let i=0;i<48;i++){
        const X=x+w*((i>>3)+.35+.3*(i&1))/6,Z=z+h*(.5+((i%8>>1)-1.5)*.023/.12)
        ctx.fillStyle='#041929ad';ctx.beginPath();ctx.arc(X,Z,step*.33,0,7);ctx.fill()
      }
      ctx.strokeStyle='#fff';ctx.lineWidth=2
      ctx.strokeRect(x+.516667*w,z+.520833*h,.13333*w,.15*h)
      if(pick)ctx.strokeRect(x+step*pick[0],z+step*pick[1],step,step)
      labelAt('流入 →',x,z-9,'#a1eee7');labelAt('36 × 32',W/2,z-9,'#c3deed','center')
      labelAt('→ 堰',x+w,z-9,'#a1eee7','right')
      const p=pick?values[32*pick[0]+pick[1]]:NaN
      labelAt(!isNaN(p)?title+'  '+fmt(p)+' '+unit:'135 × 120 mm  ·  白枠をタップで局所3D',W/2,z+h+19,'#b1d5e4','center')
    }
    if(!wet){
      ctx.fillStyle='#071728e8';ctx.fillRect(0,H/2-29,W,58)
      labelAt(three?'代表穴に液が届くまで待機':'液の到着を待っています',W/2,H/2-3,'#dbf8ff','center',13)
      labelAt(playing?'標準条件で約40秒後に泡を観察できます':'下のボタンでシミュレーションを開始',W/2,H/2+16,'#9ac0d4','center')
    }
    if(!report)return
    const metrics=three?[['上下降の最大速さ',num(100*r[7],1)+' cm/s'],['平均気体率',pct(r[6])+' %'],['界面積密度',num(r[5],0)+' m²/m³']]:
      [['液速 RMS',num(100*r[0],2)+' cm/s'],['平均絶対渦度',num(r[1],2)+' s⁻¹'],['代表泡の分裂',Math.round(r[13]).toLocaleString('ja-JP')+' 回']]
    const html=metrics.map(([key,v])=>'<div>'+key+'<b>'+(wet?v:'—')+'</b></div>').join('')
    if($('fieldStats').innerHTML!==html)$('fieldStats').innerHTML=html
    label('fieldHint',three?'左右にドラッグで回転。第4区画の代表2穴を通る流れを表示します。縦の縮尺と色範囲は自動調整します。':'流入側を左にそろえた液層の上面図です。タップで値を確認できます。色範囲は段と時刻に応じて変わります。')
  }
  return {paint}
}

// Predict only whole 50 ms steps. A change of controls invalidates every
// unconsumed packet. The last committed state is always on the UI thread.
function stepQueue(api){
  let thread=null,epoch=0,size=0,broken=false
  const pending=[],mem=new Uint8Array(api.memory.buffer)
  function workerCode(){
    let core,memory,epoch,steps
    self.onmessage=({data:p})=>{
      if(p.bytes){
        core=new WebAssembly.Instance(new WebAssembly.Module(p.bytes),{env:Math}).exports
        memory=new Uint8Array(core.memory.buffer)
      }else if(p.state){
        epoch=p.epoch;steps=p.steps;memory.set(p.state)
      }else if(p.epoch===epoch){
        const packet=p.packet
        for(let i=0;i<steps;i++){
          if(i===steps-1)core.observe(12)
          core.step(.05);core.snapshot()
        }
        packet.set(memory)
        self.postMessage({epoch,packet},[packet.buffer])
      }
    }
  }
  function discard(){epoch++;pending.length=0;size=0}
  function fail(){discard();broken=true;thread?.terminate();thread=null}
  function send(packet){thread.postMessage({epoch,packet},[packet.buffer])}
  function prime(steps){
    if(broken||steps===size)return
    try{
      if(!thread){
        const url=URL.createObjectURL(new Blob(['('+workerCode.toString()+')()'],{type:'text/javascript'}))
        thread=new Worker(url);URL.revokeObjectURL(url)
        thread.onerror=e=>{e.preventDefault();fail()}
        thread.onmessage=({data:p})=>{if(p.epoch===epoch)pending.push(p.packet)}
        thread.postMessage({bytes:modelBytes})
      }
      discard();size=steps
      thread.postMessage({epoch,steps,state:mem})
      for(let i=0;i<3;i++)send(new Uint8Array(mem.length))
    }catch{fail()}
  }
  return {discard,prime,get active(){return size>0},get ready(){return pending.length},
    consume(){
      const packet=pending.shift()
      mem.set(packet);send(packet)
    }
  }
}
