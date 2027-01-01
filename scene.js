// Camera and pointer controls for the column. A right-handed frame is also
// used to project labels and to ray-test finite cylinders for tray picking.
class Vec{
  constructor(x=0,y=0,z=0){this.set(x,y,z)}
  set(x,y,z){this.x=x;this.y=y;this.z=z;return this}
  copy(p){return this.set(p.x,p.y,p.z)}
  clone(){return V(this.x,this.y,this.z)}
  add(p){this.x+=p.x;this.y+=p.y;this.z+=p.z;return this}
  plus(p){return this.clone().add(p)}
  minus(p){return V(this.x-p.x,this.y-p.y,this.z-p.z)}
  scale(s){return V(this.x*s,this.y*s,this.z*s)}
  dot(p){return this.x*p.x+this.y*p.y+this.z*p.z}
  cross(p){return V(this.y*p.z-this.z*p.y,this.z*p.x-this.x*p.z,this.x*p.y-this.y*p.x)}
  length(){return Math.sqrt(this.dot(this))}
  unit(){return this.scale(1/(this.length()||1))}
  distanceTo(p){return this.minus(p).length()}
  setLength(s){return this.copy(this.unit().scale(s))}
  lerp(p,t){this.x+=(p.x-this.x)*t;this.y+=(p.y-this.y)*t;this.z+=(p.z-this.z)*t;return this}
}
const V=(...p)=>new Vec(...p)
function createColumn(host,selectObject,wasm){
  const pi=Math.PI,tau=2*pi,rad=1.24,cx=2.60,trayY=i=>3.43-(i-1)*.795
  const glCanvas=document.createElement('canvas'),device=columnDevice(glCanvas,wasm)
  const drawFilm=filmRenderer(device,wasm)
  let canvas=glCanvas,copy=null
  canvas.setAttribute('aria-label','透明な10段蒸留塔。ドラッグで回転、ピンチで拡大、段をタップして選択')
  host.prepend(canvas)
  const eye=V(0,0,22),targetPoint=V(),cV=V()
  const camera={eye,basis:new Float32Array(9),zoom:new Float32Array(2)}
  const pixelLimit=matchMedia('(max-width:940px)').matches?.92:1.4
  let redraw=true,W,H,goal,view='all',focus=6
  const projection=1/Math.tan(31*pi/360)
  let right,up,back,range
  function orient(){
    const delta=eye.minus(targetPoint)
    range=delta.length();back=delta.unit()
    right=V(0,1,0).cross(back).unit();up=back.cross(right)
    camera.basis.set([right.x,right.y,right.z,up.x,up.y,up.z,back.x,back.y,back.z])
    camera.zoom.set([projection*H/W,projection])
  }
  function project(p){
    const v=p.minus(eye),z=-v.dot(back)
    return V(v.dot(right)*camera.zoom[0]/z,v.dot(up)*projection/z,z)
  }
  function visiblePool(p,r){
    const v=p.minus(eye),d=-v.dot(back),s=Math.hypot(r,1.36)
    return d+s>0&&Math.abs(v.dot(right))<(d+s)/camera.zoom[0]+s&&Math.abs(v.dot(up))<(d+s)/projection+s
  }
  const position=i=>i===0?V(2.65,3.87,0):i===11?V(0,-5.03,0):V(0,trayY(i)+.32,0)
  function go(mode,i=focus,snap=false){
    view=mode;focus=i;redraw=true
    const far=Math.max(21.9,18.2*H/W),p=position(i)
    const whole=mode==='all'||mode==='side'
    const center=whole?V(.18,-.37,0):p
    const d=whole?far:Math.max(6.2,6*H/W)
    const offset=mode==='side'?V(-.96,.09,.28):mode==='inside'?V(-.10,.075,.88):V(-.235,.174,1)
    if(mode==='holes'){
      center.set(i%2?.30:-.30,trayY(i),0)
      offset.set(.045,.63,.33)
    }else if(mode==='bubble'){center.x=i%2?.22:-.22;center.z=.05;offset.set(.22,.60,1).setLength(Math.max(2.32,1.80*H/W))}
    else if(mode!=='inside')offset.setLength(d)
    else center.add(V(.18,-.035,-.27))
    goal={pos:center.plus(offset),center}
    if(snap){eye.copy(goal.pos);targetPoint.copy(center);goal=null;orient()}
  }
  function resize(){
    const oldW=W,oldH=H
    W=host.clientWidth;H=host.clientHeight
    if(!W||!H)return
    redraw=true
    // Keep the GL buffer stable on mobile. After rotation a second canvas
    // presents the same context on WebKit compositors that drop the GL layer.
    if(!copy&&oldW&&oldH&&(navigator.maxTouchPoints||matchMedia("(max-width:940px)").matches)&&(oldW<oldH)!==(W<H)){
      const el=document.createElement('canvas')
      el.setAttribute('aria-label',canvas.getAttribute('aria-label'))
      canvas.replaceWith(el);canvas=el;copy=canvas.getContext('2d')
    }
    const dpr=Math.min(devicePixelRatio,pixelLimit,1.35,Math.sqrt(1500000/(W*H)))
    glCanvas.width=Math.floor(W*dpr);glCanvas.height=Math.floor(H*dpr)
    if(copy){canvas.width=glCanvas.width;canvas.height=glCanvas.height}
    if(view==='all'||view==='side')go(view,focus,true)
    else orient()
  }
  const pointers=new Map(),pools=[],targets=[],pipes=[],anchors=[]
  function pick(x,y){
    const r=canvas.getBoundingClientRect()
    const u=(2*(x-r.left)/W-1)/camera.zoom[0],v=(1-2*(y-r.top)/H)/projection
    const d=right.scale(u).add(up.scale(v)).add(back.scale(-1)).unit()
    let nearest=Infinity,selected=-1
    for(const obj of targets){
      const a=eye.minus(obj.p),h=obj.h/2
      const A=d.x*d.x+d.z*d.z,B=a.x*d.x+a.z*d.z,C=a.x*a.x+a.z*a.z-obj.r*obj.r
      const det=B*B-A*C
      if(det<0)continue
      const root=Math.sqrt(det)
      const t0=(-h-a.y)/d.y,t1=(h-a.y)/d.y
      const lo=Math.max(A>1e-10?(-B-root)/A:-Infinity,Math.min(t0,t1),0)
      const hi=Math.min(A>1e-10?(-B+root)/A:Infinity,Math.max(t0,t1))
      if(lo<=hi&&lo<nearest){selected=obj.id;nearest=lo}
    }
    if(selected>=0)selectObject(selected,false)
  }
  function manual(){goal=null;redraw=true;if(view!=='bubble')view='free'}
  const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
  function move(dx,dy,pan,factor=1){
    manual()
    if(pan){
      const v=right.scale(-dx).add(up.scale(dy)).scale(2*range/(projection*H))
      targetPoint.add(v)
    }else{
      const a=Math.atan2(back.x,back.z)-dx*tau/H
      const b=clamp(Math.asin(back.y)+dy*tau/H,-1.565,1.565)
      back=V(Math.sin(a)*Math.cos(b),Math.sin(b),Math.cos(a)*Math.cos(b))
    }
    eye.copy(targetPoint).add(back.scale(clamp(range*factor,.35,60)))
    orient()
  }
  host.addEventListener('contextmenu',e=>e.preventDefault())
  host.addEventListener('wheel',e=>{
    e.preventDefault()
    move(0,0,true,Math.exp(clamp(e.deltaY*(e.deltaMode?16:1)*.0015,-1,1)))
  },{passive:false})
  host.addEventListener('pointerdown',e=>{
    if(e.target!==canvas)return
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,dist:0,pan:e.button===2||e.shiftKey})
    if(pointers.size>1)for(const p of pointers.values())p.dist=99
  })
  host.addEventListener('pointermove',e=>{
    const p=pointers.get(e.pointerId)
    if(!p)return
    const x=e.clientX,y=e.clientY,dx=x-p.x,dy=y-p.y
    p.dist+=Math.hypot(dx,dy)
    if(pointers.size>1){
      const q=[...pointers.values()].find(o=>o!==p)
      const k=Math.hypot(p.x-q.x,p.y-q.y)/Math.max(2,Math.hypot(x-q.x,y-q.y))
      move(dx/2,dy/2,true,clamp(k,.5,2))
    }else if(p.dist>3)move(dx,dy,p.pan)
    p.x=x;p.y=y
  })
  host.addEventListener('pointerup',e=>{
    const p=pointers.get(e.pointerId)
    pointers.delete(e.pointerId)
    if(p&&p.dist<6&&!p.pan&&view!=='bubble')pick(e.clientX,e.clientY)
  })
  for(const k of ['pointercancel','lostpointercapture'])host.addEventListener(k,e=>pointers.delete(e.pointerId))
  resize();new ResizeObserver(resize).observe(host)
  function build(lite){
    const builder=hardwareBuilder(device,lite)
    const {cyl,box,disk,dome,hoop,tube}=builder
    const yAxis=V(0,1,0),side=V(1,0,0)
    const metal=[.68,.79,.92],dark=[.19,.28,.39],rim=[.79,.88,1],copper=[1,.48,.23]
    const glass=[.35,.72,.91,.93,1],clear=[.44,.77,.95,.68,1],cool=[.14,.83,.98]
    const heater=[1,.35,.04,2],cyan=[.24,.96,.82,1]
    function flange(y,r,h,bolts=0){
      const bore=1.212
      for(const radius of [bore,r])cyl(V(0,y,0),radius,h,dark,yAxis,60,true)
      for(const sign of [-1,1])disk(V(0,y+sign*h*.5,0),bore,r,dark,yAxis.scale(sign),lite?32:60)
      hoop(V(0,y+h*.43,0),r,.027,rim);hoop(V(0,y-h*.43,0),r,.027,metal)
      for(let k=0;k<bolts;k++){
        const a=k*tau/bolts
        cyl(V(r*Math.cos(a),y,r*Math.sin(a)),.046,h+.04,metal,yAxis,6)
      }
    }
    function target(p,r,h,id){if(!lite)targets.push({p,r,h,id})}
    function pool(j,p,r,max,cap){if(!lite)pools.push({j,p,r,max,cap})}
    function conduit(coords,r,id,gas=0,lag=0,joints=true){
      const {points,L,point}=bentPipe(coords)
      tube(points,r,glass,12)
      if(joints)for(const u of [.04,.1,.9,.96]){
        const p=point(u),d=point(u+.001).minus(point(u-.001)).unit()
        cyl(p,r*1.19,.075,metal,d,20,true);hoop(p,r*1.18,.012,rim,d)
      }
      if(!lite){
        const n=Math.max(10,Math.round(L*10)),samples=[]
        for(let k=0;k<=n;k++)samples.push(point(k/n))
        pipes.push({id,gas,lag,r,n,samples,L})
      }
    }
    // Glass body, sieve plates and alternating downcomers
    cyl(V(0,.14,0),rad,8.08,glass,yAxis,80,true)
    for(let i=1;i<=10;i++){
      const y=trayY(i),sign=i%2?1:-1
      hoop(V(0,y-.025,0),1.235,.035,dark);hoop(V(0,y+.007,0),1.248,.015,rim)
      const x=sign*1.067,z=.17
      box(V(.966*sign,y+.034,z),.016,.068,.58,metal)
      const bottom=i===10?-4.78:y-.73
      cyl(V(x,(y+bottom)/2,z),.132,y-bottom,clear,yAxis,16,true)
      hoop(V(x,bottom,z),.129,.018,rim)
      conduit([[x,y+.114,z],[x,bottom,z]],.087,i,0,.25,false)
      target(V(0,y+.32,0),1.24,.77,i)
      pool(i,V(0,y+.013,0),1.205,.43,3.65)
    }
    for(const y of [4.13,-3.86])flange(y,1.298,.135,16)
    for(const y of [1.87,-1.315])flange(y,1.268,.074,12)
    dome(glass)
    cyl(V(0,4.61,0),.29,.18,metal);hoop(V(0,4.7,0),.29,.035,rim)
    for(const a of [.13,pi-.13,pi*1.5]){
      const x=1.297*Math.cos(a),z=1.297*Math.sin(a)
      cyl(V(x,.12,z),.027,8.12,metal,yAxis,10)
    }
    // Shielded heater coil and vapor space below the bottom tray
    cyl(V(0,-4.69,0),1.32,1.46,glass,yAxis,64,true)
    flange(-5.44,1.39,.18,16);flange(-4,1.37,.09,16)
    cyl(V(0,-5.61,0),1.47,.2,dark);cyl(V(0,-5.75,0),1.7,.13,metal)
    cyl(V(0,-5.84,0),1.77,.09,dark);hoop(V(0,-5.68,0),1.50,.019,cyan)
    function helix(center,r,h,turns,m,axis=0){
      const pts=[],n=turns*18
      for(let k=0;k<=n;k++){
        const a=k/n*tau*turns,x=r*Math.cos(a),z=r*Math.sin(a),y=(k/n-.5)*h
        pts.push(center.clone().add(axis?V(y,x,z):V(x,y,z)))
      }
      tube(pts,.047,m,8)
    }
    helix(V(0,-4.985,0),1.12,.67,4,heater)
    for(let sign of [-1,1]){cyl(V(-1.32,-5.08+sign*.22,0),.086,.84,copper,side);cyl(V(-1.75,-5.08+sign*.22,0),.13,.13,dark,side)}
    pool(11,V(0,-5.34,0),1.27,1.14,7.3);target(V(0,-4.77,0),1.34,1.56,11)
    // Overhead line, horizontal total condenser with cooling coil, receiver
    conduit([[0,4.69,0],[0,5.17,0],[2.60,5.17,0],[2.60,4.45,0]],.161,1,1,.5)
    const cy=4.07
    cyl(V(cx,cy,0),.456,1.95,glass,side,48,true)
    helix(V(cx,cy,0),.328,1.58,9,cool,1)
    for(const sign of [-1,1]){
      const x=cx+sign*.94
      cyl(V(x,cy,0),.493,.122,metal,side)
      hoop(V(x+sign*.069,cy,0),.474,.035,dark,side)
      cyl(V(x+sign*.10,cy,0),.34,.079,dark,side)
      cyl(V(x+sign*.13,cy,0),.133,.135,cool,side)
      cyl(V(cx+sign*.40,3.61,0),.092,.28,clear)
    }
    cyl(V(cx,3.21,0),.57,.6,glass,yAxis,40,true)
    for(const y of [2.91,3.51])hoop(V(cx,y,0),.56,.047,metal)
    cyl(V(cx,2.91,0),.571,.062,dark)
    pool(0,V(cx,2.96,0),.54,.48,1.8)
    target(V(cx,3.68,0),.94,1.65,0)
    conduit([[cx-.2,2.93,0],[cx-.2,2.61,0],[1.72,2.61,0],[1.72,3.96,0],[-1.02,3.96,0],[-1.02,3.66,.08]],.106,0,0,.75)
    cyl(V(1.72,2.98,0),.176,.28,dark);hoop(V(1.72,2.98,0),.185,.033,cyan)
    conduit([[cx+.2,2.93,0],[cx+.2,2.31,0],[4,2.31,0]],.11,'D')
    conduit([[-4.11,-.14,.11],[-2.11,-.14,.11],[-2.11,-.09,.11],[-1.58,-.09,.11],[-1.58,-.09,-1.40],[1.10,-.09,-1.40],[1.10,-.09,-.24]],.112,-1,0,.5)
    conduit([[1.12,-5.12,.11],[2.27,-5.12,.11],[2.27,-5.37,.11],[3.84,-5.37,.11]],.125,'B')
    for(const [x,y] of [[-3.18,-.14],[3.5,2.31],[3,-5.37]]){
      cyl(V(x,y,.08),.20,.23,dark,side,18);cyl(V(x,y+.18,.08),.04,.30,metal)
      hoop(V(x,y+.32,.08),.158,.036,copper);cyl(V(x,y+.32,.08),.065,.073,rim)
    }
    return builder.finish()
  }
  const hardware=[build(true),build(false)]
  const marker=hardwareBuilder(device,false)
  marker.hoop(V(),1,.012,[.3,1,.88])
  const selection=marker.finish().solid
  device.init()
  glCanvas.addEventListener('webglcontextlost',e=>e.preventDefault())
  glCanvas.addEventListener('webglcontextrestored',()=>{device.init();redraw=true})
  for(const [name,id,p,dx,dy] of [['原料',-1,[-3.34,-.14,.12],0,-28],['全凝縮器',0,[2.69,4.58,0],0,-17],['還流','R',[1.72,2.67,0],-2,26],['留出','D',[3.84,2.31,0],0,26],['塔底液','B',[3.65,-5.37,0],0,-28],['リボイラー',11,[-1.38,-4.93,0],-58,0]]){
    const el=document.createElement('button');el.className='tag';el.textContent=name
    el.onclick=()=>selectObject(id,false);host.append(el)
    anchors.push({el,id,p:V(...p),dx,dy})
  }
  const colors=new Float32Array(30),dots=device.dots
  let count=0,lod=0
  function dot(x,y,z,size,c,alpha=1,bubble=0){
    if(count>=18000)return
    const i=9*count++
    dots[i]=x;dots[i+1]=y;dots[i+2]=z
    dots[i+3]=size;dots[i+4]=alpha;dots[i+5]=bubble
    dots[i+6]=c[0];dots[i+7]=c[1];dots[i+8]=c[2]
  }
  const fract=x=>x-Math.floor(x),rand=i=>fract(Math.sin(i*54.243+11.4)*48754.564)
  const seeds=Array.from({length:150},(_,k)=>[rand(k),rand(k+162),rand(k+353),rand(k+611)])
  let diagnostics=[0,0,0,0]
  function draw(state){
    const {d,mode,selected,phase,tint,stream}=state
    const time=d[0],liquid=phase!=='gas',gas=phase!=='liquid'
    if(!redraw&&!goal&&!state.force)return diagnostics
    if(goal){
      const ease=1-Math.exp(-Math.max(.008,state.elapsed)*12)
      eye.lerp(goal.pos,ease);targetPoint.lerp(goal.center,ease)
      if(eye.distanceTo(goal.pos)<.0005){eye.copy(goal.pos);targetPoint.copy(goal.center);goal=null}
    }
    redraw=false;orient()
    const far=range>13,solo=view==='bubble'&&focus>=1&&focus<=10&&!!state.local
    lod=far?0:1
    for(let n=0;n<10;n++){
      const k=(n+1)*128
      colors.set(mode==='temp'&&state.local?tint(d,0,state.local.data[k+120],0):[.55,.71,.83],n*3)
    }
    count=0;wasm.begin()
    const i=selected
    const highlight=typeof i==='number'&&i>=0?[i===0?cx:0,i===0?2.89:i===11?-5.40:trayY(i)+.05,0,i===0?.65:i===11?1.45:1.30]:null
    for(const {j,p,r,max,cap} of pools){
      const resolved=state.local&&j>0&&j<11
      const visible=solo?j===focus:far||visiblePool(p,r)
      if(!visible)continue
      if(j>0)drawFilm.draw(state,j,p,dot,far)
      const a=32+24*j,n=d[a],h=resolved?Math.min(.62,9.4*state.local.data[j*128+112]):Math.min(max,max*n/cap),flow=d[a+3],v=d[a+5],vin=d[a+4]
      if(!resolved&&liquid&&h>.00003){
        drawFilm.pool(p,r,h,tint(d,a+6,d[a+1],flow,d[a+21]))
        if(flow>.001&&j>0&&j<11){
          for(let k=0;k<12+flow*9;k++){
            const [w,z,u]=seeds[k],offset=(z-.5)*1.47,dir=j%2?1:-1
            const x=(fract(time*.67+w)*2-1)*Math.sqrt(.98-offset*offset)
            dot(x*dir,p.y+h+.015,offset,.036,[.8,.97,1],.65)
          }
        }
      }
      if(!gas||solo)continue
      const g=tint(d,a+9,d[a+20],v,d[a+21]).map(q=>.16+.84*q)
      if(j>0&&d[a+12]>1e-7){
        const high=j===1?4.53:j===11?trayY(10):trayY(j-1)
        const L=high-p.y-h
        const m=Math.min(138,Math.ceil((far?52:84)*Math.max(v,d[a+12]/(j===1?.5:.25))))
        for(let k=0;k<m;k++){
          const [u,w,z,b]=seeds[(k+11*j)%150],f=fract(u+time/(j===1?.14:.25))
          const ang=w*tau,rr=Math.sqrt(z)*.94
          const sample=stream(j,1,j===1?.28*f:f)
          if(sample[0]<1e-6)continue
          const vapor=tint(sample,1,sample[4],sample[0],d[a+21]).map(q=>.16+.84*q)
          let x=rr*Math.cos(ang),zz=rr*Math.sin(ang)
          if(state.local&&j>1){
            // Join the inlet plume to a receiving perforation.
            const lane=k%6,hole=(k*5+(k>>3))%8,sign=(j-1)%2?1:-1
            const approach=f*f*f
            x+=(sign*2.04*((lane+.35+.3*(hole&1))/6-.5)-x)*approach
            zz+=(((hole>>1)-1.5)*.023*14-zz)*approach
          }
          dot(x,p.y+h+L*f,zz,.022+b*.037,vapor,.44,0)
        }
      }
      if(resolved||state.local&&j===11)continue
      const bubbleRate=j===11?v:vin
      if((h>.008||j===0)&&bubbleRate>1e-5){
        const gc=j===0?tint(d,38,323.15,vin,101.3):j===11?g:tint(d,a+24+14,d[a+24+20]||d[a+1],vin)
        for(let k=0;k<Math.min(148,Math.ceil((far?60:121)*bubbleRate));k++){
          const [u,w,z,b]=seeds[k],f=fract(u+time*(j===0?4:1.7)),ang=w*tau+.04*Math.cos(10*f)
          const rr=.99*Math.sqrt(z)*r
          dot(p.x+rr*Math.cos(ang),p.y+(j===0?h+.79*(1-f*f):h*f),rr*Math.sin(ang),(.03+.058*b)*(.73+.52*f),gc.map(q=>.28+.72*q),.89,1)
        }
      }
    }
    if(!solo)for(const line of pipes){
      const {samples,id,lag,r,n,gas:up}=line
      if(up?!gas:!liquid)continue
      const fall=state.local&&id>=1&&id<=10&&!up
      const steps=(fall?(far?4:7):(far?2:3))*n
      for(let k=0;k<steps;k++){
        const f=fract(k/steps+time/(up?.36:lag||1)),s=(fall?f*f:f)*n,j=Math.floor(s)
        let q,c
        if(lag){
          const a=stream(id,up,up?.28+.72*f:f);q=a[0];if(q<1e-6)continue
          c=tint(a,1,a[4],q,id<0?101.3:d[53+24*id])
        }else{
          const top=id==='D'
          q=d[top?1:2];if(q<1e-6)continue
          c=tint(d,top?38:302,d[top?33:297],q,d[top?53:317])
        }
        const p=cV.copy(samples[j]).lerp(samples[j+1],s-j)
        const pulse=k%19<3
        dot(p.x,p.y,p.z,r*Math.min(1.82,.64+Math.sqrt(q)*1.1)*(fall?Math.sqrt(.3/(.16+f))*.94:1),pulse?c.map(q=>q*.65+.49):c,up?.46:.96,up)
      }
    }
    const bursts=drawFilm.flush()
    const labels=!solo&&range>15&&Math.abs(eye.z)>9
    for(const tag of anchors){
      const v=project(tag.p),x=(v.x+1)*W/2+tag.dx,y=(1-v.y)*H/2+tag.dy
      tag.el.hidden=!labels||v.z<=0||x<-20||x>W+20||y<0||y>H
      if(tag.el.hidden)continue
      tag.el.classList.toggle('active',tag.id===selected)
      tag.el.style.transform='translate(-50%,-50%) translate('+Math.max(40,Math.min(W-40,x))+'px,'+y+'px)'
    }
    diagnostics=device.render(camera,hardware[lod],selection,colors,d[5],far,solo,focus,highlight,count,bursts)
    if(copy){copy.clearRect(0,0,canvas.width,canvas.height);copy.drawImage(glCanvas,0,0)}
    return diagnostics
  }
  return {draw,go,geometry:()=>({deck:device.decks[lod],solid:hardware[lod].solid,lod}),
    camera:()=>[eye.x,eye.y,eye.z,targetPoint.x,targetPoint.y,targetPoint.z,range]}
}
