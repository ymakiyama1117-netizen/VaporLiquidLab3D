// Numerical state shared by the instrument panel and WebGL renderer.
function flowReader(api){
  const view=(p,n)=>new Float64Array(api.memory.buffer,p,n)
  const source=view(api.details(),12*128),prev=source.slice(),data=source.slice()
  const bubbles=Array.from({length:12},(_,j)=>view(api.bubbles(j),768))
  const recorded=Array.from({length:11},(_,j)=>Array.from({length:11},(_,i)=>view(api.sample(i,j),768)))
  const samples=Array.from({length:12},(_,j)=>Array.from({length:11},(_,i)=>
    new Float32Array(api.memory.buffer,api.waves(j,i),288)))
  const blended=new Float32Array(288)
  let fraction=1
  return {data,bubbles,
    reset(){prev.set(source);data.set(source);fraction=1},
    prepare(){api.observe(12);prev.set(source)},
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
    wave(j){
      const frames=samples[j],k=Math.floor(10*fraction),u=10*fraction-k
      if(!u)return frames[k]
      const a=frames[k],b=frames[k+1]
      for(let n=0;n<288;n++)blended[n]=a[n]+(b[n]-a[n])*u
      return blended
    },
    samples(j){
      if(j>10||fraction>=1)return [bubbles[j],bubbles[j],0]
      const a=Math.floor(10*fraction)
      return [recorded[j][a],recorded[j][a+1],10*fraction-a]
    }
  }
}
// A shared grid layout for circular trays, with skirts down to the deck.
function filmRenderer(T,scene){
  const mat=new T.ShaderMaterial({
    transparent:true,side:T.DoubleSide,depthWrite:false,
    vertexShader:`
      attribute vec3 hue;
      attribute float wet,aeration;
      varying vec3 col,N,E;
      varying float depth,top,foam,slope;
      void main(){
        col=hue;foam=aeration;depth=wet;top=uv.y;
        N=normalMatrix*normal;
        slope=dot(normalize(normal),vec3(.55,0.,.83));
        vec4 p=modelViewMatrix*vec4(position,1.);
        E=-p.xyz;gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 col,N,E;
      varying float depth,top,foam,slope;
      void main(){
        if(depth<.0004)discard;
        vec3 n=normalize(N),eye=normalize(E);
        vec3 r=reflect(-eye,n);
        float fres=pow(1.-abs(dot(n,eye)),3.);
        float shine=pow(max(0.,dot(r,normalize(vec3(-.3,.56,-.84)))),22.);
        float pin=pow(max(0.,dot(r,normalize(vec3(.38,.28,-.84)))),65.);
        vec3 c=col*(.62+.33*top)+vec3(.035,.092,.128)*top;
        float crest=smoothstep(.02,.29,slope);
        c*=1.-.31*top*smoothstep(.03,.34,-slope);
        c+=vec3(.48,.81,1.)*(.25*fres+.46*shine+.61*pin+.075*foam+.48*crest*top);
        gl_FragColor=vec4(c,(.73+.10*top-.21*foam)*smoothstep(0.,.023,depth));
      }`
  })
  mat.forceSinglePass=true
  function sheet(nx,nz){
    const g=new T.BufferGeometry(),ix=[],uv=[],pos=[],stride=nz+3
    for(let i=0;i<=nx;i++){
      const a=i*Math.PI/nx,r=1.201*Math.sin(a)
      for(let n=-1;n<=nz+1;n++){
        const side=n<0||n>nz,b=i*stride+n+1
        uv.push(-1.201*Math.cos(a),side?0:1)
        pos.push(0,0,r*(1-2*Math.min(nz,Math.max(0,n))/nz))
        if(i<nx&&n<=nz)ix.push(b,b+1,b+stride,b+stride,b+1,b+stride+1)
      }
    }
    g.setIndex(ix)
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    for(const [key,n] of [['position',3],['normal',3],['hue',3],['wet',1],['aeration',1]]){
      const data=key==='position'?new Float32Array(pos):new Float32Array(uv.length/2*n)
      g.setAttribute(key,new T.BufferAttribute(data,n).setUsage(T.DynamicDrawUsage))
    }
    g.userData.stride=stride
    return g
  }
  const meshes=[],detail=sheet(48,36)
  for(let j=1;j<=10;j++){
    const mesh=new T.Mesh(sheet(20,12),mat)
    mesh.userData.base=mesh.geometry
    mesh.renderOrder=2;mesh.frustumCulled=false;mesh.visible=false
    scene.add(mesh);meshes[j]=mesh
  }
  // All expanding annuli in one dynamic draw, following the local surface.
  const rings=new T.BufferGeometry(),segments=20,indices=[],unit=[]
  const points=11*96*segments*2
  const ringPos=new T.BufferAttribute(new Float32Array(3*points),3).setUsage(T.DynamicDrawUsage)
  const fade=new T.BufferAttribute(new Float32Array(points),1).setUsage(T.DynamicDrawUsage)
  for(let n=0;n<segments;n++){
    const a=n*2*Math.PI/segments
    unit.push([Math.cos(a),Math.sin(a)])
  }
  for(let n=0;n<points;n+=2){
    const next=(n+2)%(2*segments)===0?n+2-2*segments:n+2
    indices.push(n,n+1,next,next,n+1,next+1)
  }
  rings.setAttribute('position',ringPos);rings.setAttribute('strength',fade);rings.setIndex(indices)
  const spray=new T.Mesh(rings,new T.ShaderMaterial({
    transparent:true,side:T.DoubleSide,depthWrite:false,
    vertexShader:'attribute float strength;varying float a;void main(){a=strength;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying float a;void main(){gl_FragColor=vec4(.70,.97,1.,a);}'
  }))
  spray.frustumCulled=false;spray.renderOrder=3;spray.material.forceSinglePass=true;scene.add(spray)
  let count=0
  function flush(){
    spray.visible=count>0;rings.setDrawRange(0,3*count)
    if(count)for(const a of [ringPos,fade]){
      a.clearUpdateRanges();a.addUpdateRange(0,a.itemSize*count);a.needsUpdate=true
    }
    const result=count/(segments*2)
    count=0
    return result
  }
  const at=x=>Math.min(5,Math.max(0,(x/2.04+.5)*6-.5))
  const level=h=>Math.min(.62,9.4*h)
  function draw(state,j,p,dot,far,visible){
    const {local,phase,d,tint}=state
    const kettle=j===11,mesh=meshes[j],dir=j%2?1:-1
    if(!visible){if(mesh)mesh.visible=false;return}
    if(!kettle)mesh.visible=!!local&&phase!=='gas'&&d[32+24*j]>1e-7
    if(!local)return
    const data=local.data,m=128*j,stage=32+24*j
    const heights=[],rgb=[]
    for(let k=0;k<6;k++){
      const q=m+16+16*k
      heights[k]=level(data[q+10])
      rgb[k]=tint(data,q+6,data[q+1],d[stage+3],data[q+9],data[q+2])
    }
    const eta=kettle?null:local.wave(j)
    // Bilinear interpolation of the 18 x 16 grid, in flow coordinates.
    function ripple(x,z){
      const q=Math.max(0,Math.min(16.99999,x*(18/2.04)+8.5))
      const w=Math.max(0,Math.min(14.99999,z*(16/1.68)+7.5))
      const i=q|0,k=w|0,o=i*16+k,u=q-i,v=w-k
      return (1-u)*((1-v)*eta[o]+v*eta[o+1])+u*((1-v)*eta[o+16]+v*eta[o+17])
    }
    function surface(x,z=0){
      if(kettle)return Math.min(1.14,d[stage]*1.14/7.3)
      const t=at(x),i=Math.floor(t),f=t-i
      const h=heights[i]*(1-f)+heights[Math.min(i+1,5)]*f
      return h+Math.max(-.45*h,Math.min(.45*h,30*ripple(x,z)))
    }
    const near=!far&&j===state.selected
    if(!kettle&&mesh.visible){
      mesh.geometry=near?detail:mesh.userData.base
      const {position,hue,wet,aeration,uv,normal}=mesh.geometry.attributes
      const stride=mesh.geometry.userData.stride
      for(let a=0;a<position.count;a+=stride){
        const x=uv.getX(a),t=at(x),k=Math.floor(t),u=t-k,ix=m+27+16*k
        const l=rgb[k],r=rgb[Math.min(5,k+1)]
        const foam=data[ix]*(1-u)+data[Math.min(m+107,ix+16)]*u
        for(let n=a;n<a+stride;n++){
          const z=position.getZ(n),H=surface(x,z)
          position.setXYZ(n,x*dir,p.y+uv.getY(n)*H,z)
          hue.setXYZ(n,l[0]*(1-u)+r[0]*u,l[1]*(1-u)+r[1]*u,l[2]*(1-u)+r[2]*u)
          wet.setX(n,H);aeration.setX(n,foam)
          const dx=surface(x-.052,z)-surface(x+.052,z)
          const dz=surface(x,z-.052)-surface(x,z+.052)
          normal.setXYZ(n,dir*dx,.104,dz)
        }
      }
      normal.needsUpdate=position.needsUpdate=hue.needsUpdate=wet.needsUpdate=aeration.needsUpdate=true
      // Surface chevrons follow the integrated signed face velocity.
      for(let k=0;k<6;k++){
        const a=m+16+16*k,u=data[a+2]
        if(Math.abs(u)<.00015||heights[k]<.004)continue
        for(let row=0;row<(far?1:3);row++){
          const z=[.42,-.41,.02][row],run=data[a+3]/.0225+row*.38
          const x=((k+run-Math.floor(run))/6-.5)*2.04,head=Math.sign(u)
          for(let pt=far?0:-3;pt<=(far?0:3);pt++){
            const q=x-head*Math.abs(pt)*.014
            dot(dir*q,p.y+surface(q,z+pt*.016)+.008,z+pt*.016,far?.034:.020,[.77,.98,1],.65)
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
          const source=surface(x,z)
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
          const t=frac(i*.43+d[0]/.25),y=.69+ (surface(x,z)-.69)*t*t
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
        const x=(b[k]/.135-.5)*2.04,H=surface(x,14*b[k+2])
        if(H>.003)dot(x*dir,p.y+Math.min(H,level(t*b[k+1])),14*b[k+2],b[k+3]*20*Math.sqrt(t),gas,.98,1)
        continue
      }
      if(!a[k+6])continue
      const same=a[k+7]===b[k+7]&&b[k+6]!==0
      const x=((same?sample(k,0):a[k])/.135-.5)*2.04,z=(same?sample(k,2):a[k+2])*14
      const H=surface(x,z),height=same?sample(k,1):a[k+1]
      const y=Math.min(H,kettle?height*H/Math.max(.0001,data[m+8]):level(height))
      const dia=(same?sample(k,3):a[k+3])*15
      if(a[k+6]===1){
        if(H<.003)continue
        dot(x*dir,p.y+y,z,dia*1.35,gas,.98,1)
      }else if(H>.002){
        // Only actual surface arrivals (kind 2) trigger this transient.
        const age=a[k+5]+.005*t,life=Math.min(1,age/.034)
        const r=Math.max(.0005,dia/30),rho=data[m+122]||950,sigma=data[m+124]||.04
        const jet=Math.min(.15,.84*Math.sqrt(sigma/(rho*r)))
        const speed=Math.sqrt(9.81*r+sigma/(rho*r))
        const radius=.38*dia+15*speed*age
        const light=[.80,.96,1]
        if(!far){
          const alpha=(near?.96:.67)*(1-life*life)
          for(const [c,s] of unit){
            for(let n=0;n<2;n++){
              const rr=radius+n*(.008+.011*(1-life))
              const rx=x+rr*c,rz=z+rr*s
              ringPos.setXYZ(count,rx*dir,p.y+surface(rx,rz)+.005,rz)
              fade.setX(count++,n?0:alpha)
            }
          }
        }
        // A short cap collapse, followed by the returning jet and spray.
        if(life<.22)dot(x*dir,p.y+H,z,dia*(1-life/.22),light,.84,1)
        const elapsed=age-.002
        if(elapsed>0){
          for(let n=0;n<(near?3:1);n++){
            const t=elapsed-.001*n,v=jet*(1-.16*n)
            const dy=t*(v-4.905*t)
            if(dy<=0)continue
            const shift=n?(n===1?1:-1)*t*speed*7:0
            const rx=x+shift,rz=z+.36*shift
            dot(rx*dir,p.y+surface(rx,rz)+46*dy,rz,dia*(n?.31:.52),light,.97,1)
          }
        }
      }
    }
  }
  return {draw,flush}
}
