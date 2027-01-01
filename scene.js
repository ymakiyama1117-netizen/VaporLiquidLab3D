// Procedural WebGL apparatus. All visible fluids are driven by model state.
function createColumn(host, selectObject) {
  const T=THREE, V=(...p)=>new T.Vector3(...p), pi=Math.PI, tau=2*pi
  const renderer=new T.WebGLRenderer({alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'})
  let canvas=renderer.domElement,copy=null
  canvas.setAttribute('aria-label','透明な10段蒸留塔。ドラッグで回転、ピンチで拡大、段をタップして選択')
  host.prepend(canvas)
  const scene=new T.Scene(),drawFilm=filmRenderer(T,scene),camera=new T.PerspectiveCamera(31,1,.025,110)
  const control=new T.OrbitControls(camera,canvas)
  control.minDistance=.35;control.maxDistance=60;control.enableDamping=true;control.dampingFactor=.16
  control.zoomSpeed=1.2;control.panSpeed=.8;control.screenSpacePanning=true
  const cV=V(),tV=V(),trayY=i=>3.43-(i-1)*.795,rad=1.24
  // Keep the drawing buffer stable during playback on mobile WebKit.
  const pixelLimit=matchMedia('(max-width:940px)').matches?1:1.4
  let redraw=true,W,H,goal,view='all',focus=6
  const position=(i)=>i===0?V(2.65,3.87,0):i===11?V(0,-5.03,0):V(0,trayY(i)+.32,0)
  function go(mode,i=focus,snap=false){
    view=mode;focus=i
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
    goal={pos:center.clone().add(offset),center}
    if(snap){camera.position.copy(goal.pos);control.target.copy(center);goal=null;control.update()}
  }
  function resize(){
    const oldW=W,oldH=H
    redraw=true;W=host.clientWidth;H=host.clientHeight
    if(!W||!H)return
    // On rotation a touch WebKit compositor may lose the WebGL layer.
    // Keep the same GL context and present it via a 2D canvas after rotation.
    if(!copy&&oldW&&oldH&&(navigator.maxTouchPoints||matchMedia('(max-width:940px)').matches)&&(oldW<oldH)!==(W<H)){
      const element=document.createElement('canvas')
      element.setAttribute('aria-label',canvas.getAttribute('aria-label'))
      control.disconnect();canvas.replaceWith(element)
      canvas=element;copy=canvas.getContext('2d')
      control.domElement=canvas;control.connect()
    }
    camera.aspect=W/H;camera.updateProjectionMatrix()
    const fullDpr=Math.min(devicePixelRatio,pixelLimit,W<500?1.4:1.35,Math.sqrt(1500000/(W*H)))
    if(renderer.getPixelRatio()!==fullDpr)renderer.setPixelRatio(fullDpr)
    renderer.setSize(W,H,false)
    if(copy){canvas.width=renderer.domElement.width;canvas.height=renderer.domElement.height}
    if(view==='all'||view==='side')go(view,focus,true)
  }
  resize();new ResizeObserver(resize).observe(host)
  control.addEventListener('change',()=>redraw=true)
  control.addEventListener('start',()=>{goal=null;if(view!=='bubble')view='free'})
  const vert='varying vec3 vN,vP; varying vec2 vUv; void main(){vUv=uv;vN=normalize(normalMatrix*normal);vec4 p=modelViewMatrix*vec4(position,1.);vP=p.xyz;gl_Position=projectionMatrix*p;}'
  function surface(kind,color,alpha=1){
    const transparent=kind!==0
    const m=new T.ShaderMaterial({
      transparent,depthWrite:!transparent,side:kind===1?T.FrontSide:T.DoubleSide,
      uniforms:{base:{value:V(...color)},clock:{value:0},opacity:{value:alpha}},
      vertexShader:vert,fragmentShader:
      'uniform vec3 base; uniform float clock,opacity; varying vec3 vN,vP; varying vec2 vUv;\n#define STYLE '+kind+'\n'+
      'float lightBar(float x,float center,float width){return 1.-smoothstep(0.,width,abs(x-center));}\n'+
      'void main(){vec3 n=normalize(vN),eye=normalize(-vP);if(dot(n,eye)<0.)n=-n;float f=pow(1.-max(0.,dot(n,eye)),2.4);vec3 r=reflect(-eye,n);float x=r.x+.14*r.y;'+
      'float key=lightBar(x,-.7,.21)+.7*lightBar(x,.91,.14)+.24*lightBar(x,.36,.42);float pin=lightBar(x,-.59,.042)+lightBar(x,.83,.045);'+
      'float sky=smoothstep(-.36,.9,r.y);float band=lightBar(r.y,.47,.32)+.8*lightBar(r.y,-.5,.12);vec3 c=base;float a=opacity;\n'+
      '#if STYLE == 0\n'+
      'c=base*(.32+.38*sky+.49*band+.37*key+.13*n.y)+vec3(.70,.85,1.)*(.40*pin+.07*key+.28*f+.16*lightBar(r.y,.32,.08));\n'+
      '#elif STYLE == 1\n'+
      'c=base+vec3(.25,.26,.27)*(key+pin+f);a*=.046+.55*f+.21*key+.6*pin+.13*band;\n'+
      '#else\n'+
      'float h=vUv.y;float wave=sin(vUv.x*45.+clock*4.)*sin(vUv.y*37.-clock*2.)*.034;float rim=smoothstep(.78,.99,h+wave);'+
      'c=base*(.67+.34*h+.26*key+wave)+vec3(.33,.53,.62)*(.33*key+.55*f+.53*rim+.25*pin);a*=.86+.12*rim;\n'+
      '#endif\n gl_FragColor=vec4(c,a);}'
    })
    m.forceSinglePass=true;return m
  }
  const metal=surface(0,[.68,.79,.92]), dark=surface(0,[.19,.28,.39]),rim=surface(0,[.79,.88,1]),copper=surface(0,[1,.48,.23])
  const glass=surface(1,[.35,.72,.91],.93),clear=surface(1,[.44,.77,.95],.68),cool=surface(0,[.14,.83,.98])
  const solid=hex=>new T.MeshBasicMaterial({color:hex}),cyan=solid(0x56f6db),navy=solid(0x132536),heater=solid(0x914638)
  const groups=new Map(),batches=[],targets=[],pipes=[],pools=[],anchors=[]
  const yAxis=V(0,1,0),side=V(1,0,0)
  function part(g,m,p=V(),axis=yAxis,dynamic=false){
    if(dynamic){
      const obj=new T.Mesh(g,m);obj.position.copy(p);obj.quaternion.setFromUnitVectors(yAxis,axis);scene.add(obj);return obj
    }
    if(!g.index)throw Error('index required')
    const rot=new T.Quaternion().setFromUnitVectors(yAxis,axis)
    // Build a lighter silhouette for the whole-tower view.
    const q=g.parameters
    let lite
    if(g.type==='CylinderGeometry'&&q.radialSegments>6){
      lite=new T.CylinderGeometry(q.radiusTop,q.radiusBottom,q.height,q.radiusTop>.5?26:7,1,q.openEnded)
    }else if(g.type==='TorusGeometry'){
      lite=new T.TorusGeometry(q.radius,q.tube,4,q.radius>.6?28:10).rotateX(pi/2)
    }else if(g.type==='TubeGeometry'){
      lite=new T.TubeGeometry(q.path,Math.max(6,Math.ceil(q.tubularSegments*.68)),q.radius,6)
    }
    if(lite)lite.applyQuaternion(rot).translate(p.x,p.y,p.z)
    g.applyQuaternion(rot)
    g.translate(p.x,p.y,p.z)
    if(!groups.has(m))groups.set(m,[])
    groups.get(m).push([g,lite||g])
  }
  const cyl=(p,r,h,m,axis=yAxis,ns=48,open=false)=>part(new T.CylinderGeometry(r,r,h,ns,1,open),m,p,axis)
  const box=(p,x,y,z,m)=>part(new T.BoxGeometry(x,y,z),m,p)
  const hoop=(p,r,h,m,axis=yAxis)=>part(new T.TorusGeometry(r,h,6,r>.7?48:18).rotateX(pi/2),m,p,axis)
  function target(p,r,h,id){
    const mesh=new T.Mesh(new T.CylinderGeometry(r,r,h,32),navy)
    mesh.position.copy(p);mesh.userData.id=id;mesh.updateMatrixWorld();targets.push(mesh)
  }
  function flange(y,r,h,bolts=0){
    // A solid cylinder here masks two complete sieves and the bottom outlet.
    const bore=1.212
    for(const radius of [bore,r])cyl(V(0,y,0),radius,h,dark,yAxis,60,true)
    for(const side of [-1,1])part(new T.RingGeometry(bore,r,60).rotateX(-pi/2),dark,V(0,y+side*h*.5,0))
    hoop(V(0,y+h*.43,0),r,.027,rim);hoop(V(0,y-h*.43,0),r,.027,metal)
    for(let k=0;k<bolts;k++){
      const a=k*tau/bolts
      cyl(V(r*Math.cos(a),y,r*Math.sin(a)),.046,h+.04,metal,yAxis,6)
    }
  }
  function tube(path,r,m,segments=40,sides=9){part(new T.TubeGeometry(path,segments,r,sides,false),m)}
  function bend(points,b=.16){
    const path=new T.CurvePath(),p=points.map(a=>V(...a))
    let last=p[0]
    for(let j=1;j<p.length-1;j++){
      const v=p[j],d=Math.min(b,v.distanceTo(p[j-1])*.43,v.distanceTo(p[j+1])*.43)
      const a=v.clone().add(p[j-1].clone().sub(v).setLength(d)),c=v.clone().add(p[j+1].clone().sub(v).setLength(d))
      path.add(new T.LineCurve3(last,a));path.add(new T.QuadraticBezierCurve3(a,v,c));last=c
    }
    path.add(new T.LineCurve3(last,p.at(-1)))
    return path
  }
  function conduit(coords,r,id,gas=0,lag=0,joints=true){
    const path=bend(coords,.24),L=path.getLength()
    tube(path,r,glass,Math.max(8,Math.floor(L*16)))
    if(joints)for(const u of [.04,.1,.9,.96]){
      const p=path.getPointAt(u),d=path.getTangentAt(u).normalize()
      cyl(p,r*1.19,.075,metal,d,20,true);hoop(p,r*1.18,.012,rim,d)
    }
    const n=Math.max(10,Math.round(L*10)),samples=[]
    for(let k=0;k<=n;k++)samples.push(path.getPointAt(k/n))
    pipes.push({path,id,gas,lag,r,n,samples,L})
  }
  function pool(j,p,r,max,cap){
    const mat=surface(2,[.1,.3,.7],.95),mesh=part(new T.CylinderGeometry(r,r,1,56),mat,p,yAxis,true)
    mesh.renderOrder=2
    const lip=part(new T.TorusGeometry(r-.012,.015,6,60).rotateX(pi/2),solid(0),p,yAxis,true)
    pools.push({j,p,r,max,cap,mesh,lip,mat})
  }
  // Shared, triangulated sieve decks. Shape coordinates (x, -z).
  // The two skins and bore walls contain no discs covering either opening.
  const plates=[],cache=new Map()
  function plate(dir,lite){
    const id=dir*(lite?1:2)
    if(cache.has(id))return cache.get(id)
    const shape=new T.Shape()
    shape.absarc(0,0,1.211,0,tau,false)
    const bore=(x,z,r)=>{
      const path=new T.Path()
      path.absarc(x,-z,r,0,tau,true);shape.holes.push(path)
    }
    for(let k=0;k<6;k++)for(let h=0;h<8;h++)
      bore(dir*2.04*((k+.35+.3*(h&1))/6-.5),((h>>1)-1.5)*.023*14,.042)
    bore(dir*1.067,.17,.092)
    // Keep the outer rim round even at a distance.
    const ring=shape.getPoints(30)
    const outline=new T.Shape(ring);outline.holes=shape.holes
    const g=new T.ExtrudeGeometry(outline,{depth:.030,bevelEnabled:false,curveSegments:lite?3:6,steps:1})
    g.rotateX(-pi/2).translate(0,-.030,0)
    cache.set(id,g);return g
  }
  // Glass body, sieve plates and alternating downcomers
  cyl(V(0,.14,0),rad,8.08,glass,yAxis,80,true)
  for(let i=1;i<=10;i++){
    const y=trayY(i),sign=i%2?1:-1
    const hi=plate(sign,false),lo=plate(sign,true)
    const skin=surface(0,[.55,.71,.83])
    const mesh=new T.Mesh(lo,skin)
    mesh.position.y=y;scene.add(mesh);batches.push({mesh,hi,lo});plates.push(mesh)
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
  part(new T.SphereGeometry(1.24,60,16,0,tau,0,pi/2).scale(1,.36,1),glass,V(0,4.18,0))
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
    tube(new T.CatmullRomCurve3(pts),.047,m,n,8)
  }
  helix(V(0,-4.985,0),1.12,.67,4,heater)
  for(let sign of [-1,1]){cyl(V(-1.32,-5.08+sign*.22,0),.086,.84,copper,side);cyl(V(-1.75,-5.08+sign*.22,0),.13,.13,dark,side)}
  pool(11,V(0,-5.34,0),1.27,1.14,7.3);target(V(0,-4.77,0),1.34,1.56,11)
  // Overhead line, horizontal total condenser with cooling coil, receiver
  conduit([[0,4.69,0],[0,5.17,0],[2.60,5.17,0],[2.60,4.45,0]],.161,1,1,.5)
  const cx=2.60,cy=4.07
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
  // Combine static geometry by material to keep draw count independent of hole count.
  for(const [m,geos] of groups){
    const hi=T.mergeGeometries(geos.map(a=>a[0])),lo=T.mergeGeometries(geos.map(a=>a[1]))
    const mesh=new T.Mesh(lo,m);batches.push({mesh,hi,lo})
    mesh.renderOrder=m.transparent?6:0
    scene.add(mesh);for(const [a,b] of geos){a.dispose();if(b!==a)b.dispose()}
  }
  groups.clear()
  const selection=part(new T.TorusGeometry(1,.012,6,72).rotateX(pi/2),cyan,V(),yAxis,true)
  const pickRay=new T.Raycaster()
  let press
  host.addEventListener('pointerdown',e=>press=e.target===canvas?[e.clientX,e.clientY]:null)
  host.addEventListener('pointerup',e=>{
    if(!press||Math.hypot(e.clientX-press[0],e.clientY-press[1])>6)return
    press=null
    const r=canvas.getBoundingClientRect()
    pickRay.setFromCamera(new T.Vector2(2*(e.clientX-r.x)/W-1,1-2*(e.clientY-r.y)/H),camera)
    if(view==='bubble')return
    const hit=pickRay.intersectObjects(targets)[0];if(hit)selectObject(hit.object.userData.id,false)
  })
  for(const [name,id,p,dx,dy] of [['原料',-1,[-3.34,-.14,.12],0,-28],['全凝縮器',0,[2.69,4.58,0],0,-17],['還流','R',[1.72,2.67,0],-2,26],['留出','D',[3.84,2.31,0],0,26],['塔底液','B',[3.65,-5.37,0],0,-28],['リボイラー',11,[-1.38,-4.93,0],-58,0]]){
    const el=document.createElement('button');el.className='tag';el.textContent=name
    el.onclick=()=>selectObject(id,false);host.append(el)
    anchors.push({el,id,p:V(...p),dx,dy})
  }
  // Particles are analytic point sprites. The camera can move between trays.
  const N=18000,coords=new Float32Array(N*3),colors=new Float32Array(N*3),styles=new Float32Array(N*3)
  const sprites=new T.BufferGeometry()
  for(const [key,a] of [['position',coords],['hue',colors],['style',styles]])sprites.setAttribute(key,new T.BufferAttribute(a,3).setUsage(T.DynamicDrawUsage))
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{res:{value:1}},
    vertexShader:'attribute vec3 hue,style;varying vec3 c;varying vec2 type;uniform float res;void main(){vec4 p=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;gl_PointSize=clamp(style.x*res/max(.05,-p.z),1.,68.);c=hue;type=style.yz;}',
    fragmentShader:'varying vec3 c;varying vec2 type;void main(){vec2 v=gl_PointCoord-.5;float d=length(v)*2.;if(d>=1.)discard;float ring=smoothstep(.54,.9,d);float glint=1.-smoothstep(0.,.17,length(v+vec2(.15,.19)));vec3 color=c;float a=type.x;if(type.y>.5){color+=vec3(.69)*glint+vec3(.28)*ring;a*=.38+ring+glint;}gl_FragColor=vec4(color,a*(1.-smoothstep(.83,1.,d)));}'
  })
  const cloud=new T.Points(sprites,material);cloud.frustumCulled=false;cloud.renderOrder=4;scene.add(cloud)
  let count
  function dot(x,y,z,size,c,alpha=1,bubble=0){
    if(count>=N)return
    const p=3*count++
    coords[p]=x;coords[p+1]=y;coords[p+2]=z;styles[p]=size;styles[p+1]=alpha;styles[p+2]=bubble
    colors[p]=c[0];colors[p+1]=c[1];colors[p+2]=c[2]
  }
  const fract=x=>x-Math.floor(x),rand=i=>fract(Math.sin(i*54.243+11.4)*48754.564)
  const frustum=new T.Frustum(),pv=new T.Matrix4()
  const bounds=new T.Box3()
  let diagnostics=[0,0,0]
  const seeds=Array.from({length:150},(_,k)=>[rand(k),rand(k+162),rand(k+353),rand(k+611)])
  function draw(state){
    const {d,mode,selected,phase,tint,stream}=state
    const time=d[0],liquid=phase!=='gas',gas=phase!=='liquid'
    if(goal){
      const ease=1-Math.exp(-Math.max(.008,state.elapsed)*12)
      camera.position.lerp(goal.pos,ease);control.target.lerp(goal.center,ease)
      if(camera.position.distanceTo(goal.pos)<.0005){goal=null}
    }
    control.update();if(!redraw&&!goal&&!state.force)return diagnostics
    redraw=false;camera.updateMatrixWorld()
    frustum.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse))
    const far=camera.position.distanceTo(control.target)>13
    // Isolate a single tray for slow observation. Other decks, braces
    // and the glass cannot occlude its free surface from a steep angle.
    const solo=view==='bubble'&&focus>=1&&focus<=10&&state.local
    for(const batch of batches){
      batch.mesh.visible=!solo||batch.mesh===plates[focus-1]
      if(batch.mesh.visible)batch.mesh.geometry=far?batch.lo:batch.hi
    }
    for(let n=0;n<plates.length;n++){
      const k=(n+1)*128
      const color=mode==='temp'&&state.local?tint(d,0,state.local.data[k+120],0):[.55,.71,.83]
      plates[n].material.uniforms.base.value.set(...color)
    }
    material.uniforms.res.value=canvas.height/(2*Math.tan(camera.fov*pi/360))
    count=0
    heater.color.setRGB(.26+.74*Math.min(1,d[5]/36),.05+.20*d[5]/65,.015)
    selection.visible=!solo&&typeof selected==='number'&&selected>=0
    if(selection.visible){
      const i=selected
      selection.position.set(i===0?cx:0,i===0?2.89:i===11?-5.40:trayY(i)+.05,0)
      selection.scale.setScalar(i===0?.65:i===11?1.45:1.30)
    }
    for(const {j,p,r,max,cap,mesh,lip,mat} of pools){
      const resolved=state.local&&j>0&&j<11
      bounds.min.set(p.x-r,p.y-1.31,p.z-r)
      bounds.max.set(p.x+r,p.y+1.35,p.z+r)
      const visible=solo?j===focus:far||frustum.intersectsBox(bounds)
      if(j>0)drawFilm.draw(state,j,p,dot,far,visible)
      if(!visible){mesh.visible=lip.visible=false;continue}
      const a=32+24*j,n=d[a],h=resolved?Math.min(.62,9.4*state.local.data[j*128+112]):Math.min(max,max*n/cap),flow=d[a+3],v=d[a+5],vin=d[a+4]
      const c=tint(d,a+6,d[a+1],flow,d[a+21])
      mesh.visible=lip.visible=!resolved&&liquid&&h>.00003
      if(mesh.visible){
        mesh.scale.y=h;mesh.position.y=p.y+h*.5;lip.position.y=p.y+h
        mat.uniforms.base.value.set(...c);mat.uniforms.clock.value=state.local?0:time
        lip.material.color.setRGB(...c.map(q=>Math.min(1,.07+q*q)))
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
    sprites.setDrawRange(0,count)
    for(const a of Object.values(sprites.attributes)){
      a.clearUpdateRanges()
      if(count){a.addUpdateRange(0,3*count);a.needsUpdate=true}
    }
    const labels=!solo&&camera.position.distanceTo(control.target)>15&&Math.abs(camera.position.z)>9
    for(const tag of anchors){
      const v=tV.copy(tag.p).project(camera),x=(v.x+1)*W/2+tag.dx,y=(1-v.y)*H/2+tag.dy
      tag.el.hidden=!labels||v.z>1||x<-20||x>W+20||y<0||y>H
      if(tag.el.hidden)continue
      tag.el.classList.toggle('active',tag.id===selected)
      tag.el.style.transform='translate(-50%,-50%) translate('+Math.max(40,Math.min(W-40,x))+'px,'+y+'px)'
    }
    renderer.render(scene,camera)
    if(copy){copy.clearRect(0,0,canvas.width,canvas.height);copy.drawImage(renderer.domElement,0,0)}
    return diagnostics=[count,renderer.info.render.calls,renderer.info.render.triangles,bursts]
  }
  return {draw,go,sieves:plates}
}
