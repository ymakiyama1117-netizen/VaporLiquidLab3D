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
// The rendering module receives only a copy of each tray's display values.
function filmRenderer(device,wasm){
  const {rings,segments}=device
  const mesh=new Float32Array(wasm.memory.buffer,wasm.meshPtr(),36*32*24)
  const input=new Float32Array(wasm.memory.buffer,wasm.input(),30)
  const field=new Float32Array(wasm.memory.buffer,wasm.field(),288)
  const unit=Array.from({length:segments},(_,n)=>[Math.cos(2*Math.PI*n/segments),Math.sin(2*Math.PI*n/segments)])
  let count=0
  function flush(){
    const result=count/(segments*2)
    count=0
    return result
  }
  function pool(p,r,h,c){
    input.set([h,...c,0])
    wasm.sheet(p.x,p.y,r,0,0)
  }
  const at=x=>Math.min(5,Math.max(0,(x/2.04+.5)*6-.5))
  const level=h=>Math.min(.62,9.4*h)
  function draw(state,j,p,dot,far){
    const {local,phase,d,tint}=state
    const kettle=j===11,dir=j%2?1:-1
    if(!local)return
    const data=local.data,m=128*j,stage=32+24*j
    const heights=[],rgb=[]
    for(let k=0;k<6;k++){
      const q=m+16+16*k
      heights[k]=level(data[q+10])
      rgb[k]=tint(data,q+6,data[q+1],d[stage+3],data[q+9],data[q+2])
    }
    const eta=kettle?null:local.wave(j),grid=kettle?null:state.grid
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
      return h+Math.max(-.45*h,Math.min(.45*h,30*ripple(x,z)+(grid?grid.relief(j,x,z):0)))
    }
    const near=!far&&j===state.selected
    if(!kettle&&phase!=='gas'&&d[stage]>1e-7){
      for(let k=0;k<6;k++){
        input.set([heights[k],...rgb[k],data[m+27+16*k]],k*5)
      }
      field.set(eta)
      if(grid)grid.sheet(wasm,mesh,j,p,dir,near,state.mode,data[m+25])
      else wasm.sheet(0,p.y,1.201,dir,+near)
      // Surface chevrons follow the integrated signed face velocity.
      for(let k=0;k<6;k++){
        const a=m+16+16*k,u=data[a+2]
        if(Math.abs(u)<.00015||heights[k]<.004)continue
        for(let row=0;row<(far?1:3);row++){
          const z=[.42,-.41,.02][row],run=data[a+3]/.0225+row*.38
          const x=((k+run-Math.floor(run))/6-.5)*2.04
          let ux=u,uz=0
          if(grid){
            const field=grid.planes[j],o=grid.idx(x,z)
            ux=field[o];uz=field[o+1]
          }
          const norm=Math.hypot(ux,uz)
          if(norm<.00015)continue
          ux/=norm;uz/=norm
          for(let pt=far?0:-3;pt<=(far?0:3);pt++){
            const q=x-ux*Math.abs(pt)*.014-uz*pt*.016,w=z+ux*pt*.016-uz*Math.abs(pt)*.014
            dot(dir*q,p.y+surface(q,w)+.008,w,far?.034:.020,[.77,.98,1],.65)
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
    if(grid&&near&&state.mode==='stream')grid.plume(j,dir,p,dot,phase)
    if(phase==='liquid')return
    const drops=[]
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
        if(H>.003)dot(x*dir,p.y+Math.min(H,level((grid&&b[k+5]>.0051?1:t)*b[k+1])),14*b[k+2],b[k+3]*20*Math.sqrt(t),gas,.98,1)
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
        const slip=(same?sample(k,4):a[k+4])-(grid?grid.metrics[j][4]:0)
        const we=(data[m+122]||950)*dia/15*slip*slip/(data[m+124]||.04)
        const shape=grid?1+.38*we/(we+8):1
        dot(x*dir,p.y+y,z,dia*1.35*Math.cbrt(shape),gas,.98,shape)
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
              const index=4*count++
              rings[index]=rx*dir;rings[index+1]=p.y+surface(rx,rz)+.005
              rings[index+2]=rz;rings[index+3]=n?0:alpha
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
            if(grid&&near){
              // Representative spray: inelastic collision of approaching droplets.
              const bead=[rx,rz,dy,dia*(n?.31:.52),v-9.81*t,n===0?0:n===1?speed*.5:-speed*.5,k]
              let merged=false
              for(const other of drops){
                if(other[6]===k)continue
                const dx=(rx-other[0])/15,dz=(rz-other[1])/14,dh=dy-other[2]
                if(dx*dx+dz*dz+dh*dh>((other[3]+bead[3])/30)**2)continue
                if(dx*(bead[5]-other[5])+dh*(bead[4]-other[4])>=0)continue
                const vol=other[3]**3+bead[3]**3,frac=bead[3]**3/vol
                for(const i of [0,1,2,4,5])other[i]+=frac*(bead[i]-other[i])
                other[3]=Math.cbrt(vol);merged=true;break
              }
              if(!merged)drops.push(bead)
            }else dot(rx*dir,p.y+surface(rx,rz)+46*dy,rz,dia*(n?.31:.52),light,.97,1)
          }
        }
      }
    }
    for(const [x,z,h,size] of drops)dot(dir*x,p.y+surface(x,z)+46*h,z,size,[.80,.96,1],.97,1)
  }
  return {draw,flush,pool}
}
