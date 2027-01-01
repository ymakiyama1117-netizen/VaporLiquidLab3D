// Numerical state shared by the instrument panel and WebGL renderer.
function flowReader(api){
  const view=(p,n)=>new Float64Array(api.memory.buffer,p,n)
  const source=view(api.details(),12*128),prev=source.slice(),data=source.slice()
  const bubbles=Array.from({length:12},(_,j)=>view(api.bubbles(j),768))
  const recorded=Array.from({length:11},(_,j)=>view(api.sample(j),768))
  let chosen=0,fraction=1
  return {data,bubbles,
    reset(){prev.set(source);data.set(source);chosen=0;fraction=1},
    prepare(j){chosen=j>0&&j<11?j:0;api.observe(chosen);prev.set(source)},
    blend(t){
      fraction=t
      if(t===1){data.set(source);return}
      for(let i=0;i<data.length;i++)data[i]=prev[i]+(source[i]-prev[i])*t
      for(let j=1;j<=10;j++){
        for(let k=0;k<6;k++){
          const a=j*128+16+16*k
          if(!source[a+1]||!prev[a+1]){
            const live=source[a+1]?source:prev
            for(const i of [1,6,7,8])data[a+i]=live[a+i]
          }
        }
      }
    },
    samples(j){
      if(j!==chosen||fraction>=1)return [bubbles[j],bubbles[j],0]
      const a=Math.floor(10*fraction)
      return [recorded[a],recorded[a+1],10*fraction-a]
    }
  }
}
// A disk strip at each sampled level. No free-running wave phase.
function filmRenderer(T,scene){
  const steps=40
  const mat=new T.ShaderMaterial({
    transparent:true,side:T.DoubleSide,depthWrite:false,
    vertexShader:'attribute vec3 hue; attribute float wet,aeration;varying float foam; varying vec3 col; varying float depth,edge;void main(){col=hue;foam=aeration;depth=wet;edge=uv.y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying float foam;varying vec3 col;varying float depth,edge;void main(){if(depth<0.0004)discard;float rim=smoothstep(.83,1.,edge);vec3 rgb=col*(.65+.32*edge)+vec3(.12,.23,.29)*rim;rgb=mix(rgb,vec3(.65,.88,1.),foam*(.06+.25*rim));gl_FragColor=vec4(rgb,(.72+.1*rim-.19*foam)*smoothstep(0.,.023,depth));}'
  })
  mat.forceSinglePass=true
  const meshes=[]
  for(let j=1;j<=10;j++){
    const geo=new T.BufferGeometry(),ix=[],uv=[]
    for(let i=0;i<=steps;i++){
      const a=4*i
      uv.push(0,0,0,1,1,1,1,0)
      if(i<steps)for(let m=a;m<a+3;m++)ix.push(m,m+1,m+4,m+4,m+1,m+5)
    }
    geo.setIndex(ix)
    geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    for(const [key,n] of [['position',3],['hue',3],['wet',1],['aeration',1]]){
      geo.setAttribute(key,new T.BufferAttribute(new Float32Array(4*(steps+1)*n),n).setUsage(T.DynamicDrawUsage))
    }
    const mesh=new T.Mesh(geo,mat)
    mesh.renderOrder=2;mesh.frustumCulled=false;mesh.visible=false
    scene.add(mesh);meshes[j]=mesh
  }
  const at=x=>Math.min(5,Math.max(0,(x/2.04+.5)*6-.5))
  const level=h=>Math.min(.62,9.4*h)
  function draw(state,j,p,dot,far){
    const {local,phase,d,tint}=state
    const kettle=j===11,mesh=meshes[j],dir=j%2?1:-1
    if(!kettle)mesh.visible=!!local&&phase!=='gas'&&d[32+24*j]>1e-7
    if(!local)return
    const data=local.data,m=128*j,stage=32+24*j
    const heights=[],rgb=[]
    for(let k=0;k<6;k++){
      const q=m+16+16*k
      heights[k]=level(data[q+10])
      rgb[k]=tint(data,q+6,data[q+1],d[stage+3],data[q+9],data[q+2])
    }
    const surface=x=>{
      if(kettle)return Math.min(1.14,d[stage]*1.14/7.3)
      const t=at(x),i=Math.floor(t),f=t-i
      return heights[i]*(1-f)+heights[Math.min(i+1,5)]*f
    }
    if(!kettle&&mesh.visible){
      const {position,hue,wet,aeration}=mesh.geometry.attributes
      for(let i=0;i<=steps;i++){
        const a=4*i,theta=Math.PI*i/steps,x=-1.201*Math.cos(theta),z=1.201*Math.sin(theta)
        const t=at(x),k=Math.floor(t),u=t-k,H=surface(x)
        const l=rgb[k],r=rgb[Math.min(5,k+1)]
        for(let n=0;n<4;n++){
          position.setXYZ(a+n,x*dir,p.y+(n===1||n===2?H:0),n<2?z:-z)
          hue.setXYZ(a+n,l[0]*(1-u)+r[0]*u,l[1]*(1-u)+r[1]*u,l[2]*(1-u)+r[2]*u)
          wet.setX(a+n,H)
          const ix=m+27+16*k
          aeration.setX(a+n,data[ix]*(1-u)+data[Math.min(m+107,ix+16)]*u)
        }
      }
      position.needsUpdate=hue.needsUpdate=wet.needsUpdate=aeration.needsUpdate=true
      // Surface chevrons follow the integrated signed face velocity.
      for(let k=0;k<6;k++){
        const a=m+16+16*k,u=data[a+2]
        if(Math.abs(u)<.00015||heights[k]<.004)continue
        for(let row=0;row<(far?1:3);row++){
          const z=[.42,-.41,.02][row],run=data[a+3]/.0225+row*.38
          const x=((k+run-Math.floor(run))/6-.5)*2.04,head=Math.sign(u)
          for(let pt=far?0:-3;pt<=(far?0:3);pt++){
            const q=x-head*Math.abs(pt)*.014
            dot(dir*q,p.y+surface(q)+.008,z+pt*.016,far?.034:.024,[.77,.98,1],.8)
          }
        }
      }
    }
    if(!kettle&&phase!=='gas'){
      // The two liquid paths have independent FIFO inventories. A droplet
      // keeps travelling after a feed or boil-up interruption.
      const frac=x=>x-Math.floor(x)
      for(let way=2;way<=3;way++){
        const rise=way===3,lag=rise&&j===1?.5:.25
        const total=far?16:40
        for(let i=0;i<total;i++){
          const v=frac(i/total+d[0]/lag),a=state.stream(j,way,v,1+i%6)
          if(a[0]<.000001||frac(i*.618034)>.08+Math.sqrt(6*a[0])*(rise?2:1.35))continue
          const k=i%6,b=(i*3+(i>>2))%8
          const x=((k+.35+.3*(b&1))/6-.5)*2.04,z=((b>>1)-1.5)*.023*14
          const source=surface(x)
          const top=j===1?1.06:.745,bottom=j===10?1.28:.775
          const y=rise?source+(top-source)*v:-bottom*v*v
          const c=tint(a,1,a[4],a[0],data[m])
          dot(dir*x,p.y+y,z+(rise?.06*Math.sin(6*v+i):0),rise?.028:.037,c.map(z=>.23+.77*z),.94)
        }
      }
      const liquid=data[m+121]
      if(liquid>1e-6){
        const hue=tint(d,stage+6,data[m+119],liquid,data[m])
        for(let i=0;i<Math.min(far?8:28,1+liquid*420);i++){
          const a=i*2.39996,x=1.18*Math.cos(a),z=1.18*Math.sin(a)
          const t=frac(i*.43+d[0]/.25),y=.69+ (surface(x)-.69)*t*t
          for(let n=0;n<(far?1:4);n++)dot(x*dir,p.y+y+.011*n,z,.04-n*.006,hue.map(v=>.32+.68*v),.94)
        }
      }
    }
    if(phase==='liquid')return
    const [a,b,t]=local.samples(j)
    const base=state.d[stage+5]>1e-7?stage+9:kettle?stage+6:stage+24+14
    const gas=tint(d,base,d[stage+20]||d[stage+1],d[stage+4],data[m]).map(v=>.24+.76*v)
    const sample=(k,offset)=>a[k+offset]+(b[k+offset]-a[k+offset])*t
    for(let k=0;k<a.length;k+=8){
      // A 5 ms interval may span a birth or surface arrival. Keep each
      // new bead anchored at its orifice, never tween between unrelated IDs.
      const born=b[k+6]===1&&(!a[k+6]||a[k+7]!==b[k+7])
      if(born){
        const x=(b[k]/.135-.5)*2.04,H=surface(x)
        if(H>.003)dot(x*dir,p.y+Math.min(H,level(t*b[k+1])),14*b[k+2],b[k+3]*20*Math.sqrt(t),gas,.98,1)
        continue
      }
      if(!a[k+6])continue
      const same=a[k+7]===b[k+7]&&b[k+6]!==0
      const x=((same?sample(k,0):a[k])/.135-.5)*2.04,z=(same?sample(k,2):a[k+2])*14
      const H=surface(x),height=same?sample(k,1):a[k+1]
      const y=Math.min(H,kettle?height*H/Math.max(.0001,data[m+8]):level(height))
      const dia=(same?sample(k,3):a[k+3])*15
      if(a[k+6]===1){
        if(H<.003)continue
        dot(x*dir,p.y+y,z,dia*1.35,gas,.98,1)
      }else if(!far&&H>.002&&Math.abs(j-state.selected)<=1){
        // A bursting sample becomes a spreading ring on the local free surface.
        const age=same?sample(k,5):a[k+5],radius=dia*.4+Math.sqrt(9.81*H/9.4)*age*14
        for(let n=0;n<12;n++){
          const theta=n*Math.PI/6,rx=x+radius*Math.cos(theta)
          dot(rx*dir,p.y+surface(rx)+.007,z+radius*Math.sin(theta),.016,[.88,.98,1],.85*Math.max(0,1-age/.034))
        }
      }
    }
  }
  return draw
}
