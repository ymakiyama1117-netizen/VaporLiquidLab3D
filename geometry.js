// Parametric fittings, coils and pipes. A batch per material class and LOD.
function hardwareBuilder(device,lite){
  const solid={v:[],i:[]},clear={v:[],i:[]}
  const save=g=>{
    if(g.v.length/12>65535)throw Error('装置の頂点数が上限を超えました')
    return device.mesh(new Float32Array(g.v),new Uint16Array(g.i))
  }
  const up=V(0,1,0),tau=2*Math.PI
  let group
  function part(m){group=m[4]?clear:solid}
  function vert(p,n,m){
    const a=group.v.length/12
    group.v.push(p.x,p.y,p.z,n.x,n.y,n.z,m[0],m[1],m[2],m[3]||0,0,0)
    return a
  }
  function quad(a,b,c,d){group.i.push(a,b,c,a,c,d)}
  function frame(axis){
    const a=axis.cross(Math.abs(axis.x)<.85?V(1,0,0):up).unit()
    return [a,axis.cross(a).unit()]
  }
  function dir(a,b,t){return a.scale(Math.cos(t)).add(b.scale(Math.sin(t)))}
  function disk(p,inner,r,m,axis=up,n=48){
    part(m)
    const [a,b]=frame(axis)
    if(!inner){
      const center=vert(p,axis,m)
      for(let j=0;j<=n;j++){
        const i=vert(p.plus(dir(a,b,tau*j/n).scale(r)),axis,m)
        if(j)group.i.push(center,i-1,i)
      }
      return
    }
    for(let j=0;j<=n;j++){
      const d=dir(a,b,tau*j/n)
      const i=vert(p.plus(d.scale(inner)),axis,m)
      vert(p.plus(d.scale(r)),axis,m)
      if(j)quad(i-2,i-1,i+1,i)
    }
  }
  function cyl(p,r,h,m,axis=up,ns=48,open=false){
    part(m)
    const n=lite?Math.min(ns,r>.5?32:r>.15?14:8):Math.min(ns,r>.15?96:20)
    const [a,b]=frame(axis),lower=p.plus(axis.scale(-h/2)),upper=p.plus(axis.scale(h/2))
    for(let j=0;j<=n;j++){
      const d=dir(a,b,tau*j/n)
      const i=vert(lower.plus(d.scale(r)),d,m)
      vert(upper.plus(d.scale(r)),d,m)
      if(j)quad(i-2,i-1,i+1,i)
    }
    if(!open){
      disk(upper,0,r,m,axis,n);disk(lower,0,r,m,axis.scale(-1),n)
    }
  }
  function box(p,x,y,z,m){
    part(m)
    const axes=[V(x/2,0,0),V(0,y/2,0),V(0,0,z/2)]
    for(let k=0;k<3;k++)for(const side of [-1,1]){
      const normal=axes[k].scale(side),a=axes[(k+1)%3],b=axes[(k+2)%3]
      const i=group.v.length/12
      for(const [u,v] of [[1,1],[-1,1],[-1,-1],[1,-1]])
        vert(p.plus(normal).add(a.scale(u)).add(b.scale(v)),normal.unit(),m)
      quad(i,i+1,i+2,i+3)
    }
  }
  function hoop(p,r,h,m,axis=up){
    part(m)
    const [a,b]=frame(axis),n=r>.6?(lite?30:68):(lite?10:22),w=lite?4:9
    for(let j=0;j<=n;j++){
      const d=dir(a,b,tau*j/n),center=p.plus(d.scale(r))
      for(let k=0;k<=w;k++){
        const norm=dir(d,axis,tau*k/w)
        const i=vert(center.plus(norm.scale(h)),norm,m)
        if(j&&k)quad(i-w-2,i-w-1,i,i-1)
      }
    }
  }
  function dome(m){
    part(m)
    const n=lite?36:76
    for(let k=0;k<=12;k++){
      const a=k*Math.PI/24
      for(let j=0;j<=n;j++){
        const d=V(Math.cos(tau*j/n)*Math.cos(a),Math.sin(a),Math.sin(tau*j/n)*Math.cos(a))
        const i=vert(V(d.x*1.24,4.18+.4464*d.y,d.z*1.24),V(d.x,d.y/.36,d.z).unit(),m)
        if(k&&j)quad(i-n-2,i-n-1,i,i-1)
      }
    }
  }
  function tube(pts,r,m,sides=10){
    part(m)
    const w=lite?6:sides
    let a,b
    for(let j=0;j<pts.length;j++){
      const t=pts[Math.min(j+1,pts.length-1)].minus(pts[Math.max(0,j-1)]).unit()
      if(!j)[a,b]=frame(t)
      else {b=t.cross(a).unit();a=b.cross(t).unit()}
      for(let k=0;k<=w;k++){
        const d=dir(a,b,tau*k/w)
        const i=vert(pts[j].plus(d.scale(r)),d,m)
        if(j&&k)quad(i-w-2,i-w-1,i,i-1)
      }
    }
  }
  return {cyl,box,disk,dome,hoop,tube,finish:()=>({solid:save(solid),glass:save(clear)})}
}
function bentPipe(coords){
  const q=coords.map(v=>V(...v)),points=[q[0]],length=[0]
  function add(p){
    const delta=p.distanceTo(points.at(-1))
    if(delta<1e-7)return
    points.push(p);length.push(length.at(-1)+delta)
  }
  for(let i=1;i<q.length-1;i++){
    const c=q[i],a=q[i-1].minus(c),b=q[i+1].minus(c)
    const d=Math.min(.24,a.length()*.43,b.length()*.43)
    a.setLength(d);b.setLength(d)
    for(let k=0;k<=7;k++){
      const u=k/7
      add(c.plus(a.scale((1-u)*(1-u))).add(b.scale(u*u)))
    }
  }
  add(q.at(-1))
  const L=length.at(-1)
  function point(u){
    const s=u*L
    let i=1
    while(i<length.length-1&&length[i]<s)i++
    return points[i-1].clone().lerp(points[i],(s-length[i-1])/(length[i]-length[i-1]))
  }
  return {points,L,point}
}
