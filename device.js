// Direct WebGL 2 passes for the column. Coordinates are in tower space.
function columnDevice(canvas,wasm){
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'})
  if(!gl)throw Error('WebGL 2')
  const head=`#version 300 es
precision highp float;
precision highp int;
`
  const projection=`
    layout(location=0) in vec3 pos;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 rgb;
    layout(location=3) in vec3 extra;
    uniform vec3 eye;
    uniform mat3 basis;
    uniform vec2 zoom;
    vec3 view(vec3 p){return (p-eye)*basis;}
    vec4 project(vec3 p){return vec4(p.xy*zoom,-1.000455*p.z-.050011,-p.z);}
  `
  const programs=[],meshes=[]
  function shader(type,s){
    const o=gl.createShader(type)
    gl.shaderSource(o,head+s);gl.compileShader(o)
    if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(o))
    return o
  }
  function program(v,f){
    const data={v,f}
    programs.push(data)
    return data
  }
  function link(p){
    const o=gl.createProgram()
    for(const s of [shader(gl.VERTEX_SHADER,projection+p.v),shader(gl.FRAGMENT_SHADER,'out vec4 result;\n'+p.f)]){
      gl.attachShader(o,s);gl.deleteShader(s)
    }
    gl.linkProgram(o)
    if(!gl.getProgramParameter(o,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(o))
    p.handle=o;p.u={}
    for(const k of ['eye','basis','zoom','pass','selector','first','decks','heat','pixels'])p.u[k]=gl.getUniformLocation(o,k)
  }
  const metal=program(`
    uniform int pass,first;
    uniform vec3 decks[10];
    uniform vec4 selector;
    uniform float heat;
    out vec3 N,E,C;
    out float kind,lip;
    void main(){
      vec3 p=pos,n=normal;C=rgb;kind=extra.x;lip=-1.;
      if(pass==1){
        int j=gl_InstanceID+first;
        float dir=(j%2==0)?1.:-1.;
        p.x*=dir;n.x*=dir;p.y+=3.43-float(j)*.795;
        C=decks[j];kind=4.;if(abs(normal.y)<.01)lip=clamp(1.+pos.y/.03,0.,1.);
      }else if(pass==3){
        p=p*selector.w+selector.xyz;
        C=vec3(.29,1.,.88);kind=1.;
      }else if(kind==2.)C=vec3(.36+.64*min(1.,heat/36.),.075+.39*heat/65.,.028);
      N=n*basis;E=-view(p);gl_Position=project(-E);
    }`,`
    uniform int pass;
    in vec3 N,E,C;
    in float kind,lip;
    float line(float x,float c,float w){return 1.-smoothstep(0.,w,abs(x-c));}
    void main(){
      vec3 n=normalize(N),v=normalize(E);
      float facing=dot(n,v);
      if(facing<0.)n=-n;
      float fres=pow(max(0.,1.-abs(facing)),2.5);
      vec3 r=reflect(-v,n);
      float x=r.x+.14*r.y;
      float key=line(x,-.70,.22)+.72*line(x,.91,.13)+.20*line(x,.36,.42);
      float pin=line(x,-.59,.042)+line(x,.83,.045);
      float sky=smoothstep(-.36,.9,r.y);
      float band=line(r.y,.47,.32)+.8*line(r.y,-.5,.12);
      if(pass==2){
        float a=(.038+.53*fres+.19*key+.52*pin+.13*band)*kind;
        float through=max(0.,refract(-v,n,.662).y);
        vec3 tint=C+vec3(.06,.15,.18)*through+vec3(.32,.28,.25)*(.73*key+pin+fres);
        result=vec4(tint,clamp(a*(facing<0.?.19:1.),0.,.9));
      }else if(kind==1.)result=vec4(C,1.);
      else{
        vec3 light=vec3(.69,.86,1.)*(.39*pin+.07*key+.25*fres+.16*line(r.y,.32,.08));
        vec3 c=C*(.34+.38*sky+.48*band+.37*key+.13*n.y)+light;
        if(kind==4.)c=mix(c,C*.87,.18);
        if(lip>=0.){
          c*=.55+.35*lip;
          c+=vec3(.46,.66,.86)*smoothstep(.84,1.,lip);
        }
        if(kind==2.)c+=C*.45;
        result=vec4(c,1.);
      }
    }`)
  const water=program(`
    out vec3 N,E,C,F;
    out float slope;
    void main(){
      F=extra;C=rgb;
      slope=dot(normalize(normal),vec3(.55,0.,.83));
      N=normal*basis;E=-view(pos);gl_Position=project(-E);
    }`,`
    in vec3 N,E,C,F;
    in float slope;
    void main(){
      if(F.x<.0004)discard;
      vec3 n=normalize(N),v=normalize(E),r=reflect(-v,n);
      float fres=pow(max(0.,1.-abs(dot(n,v))),3.);
      float key=pow(max(0.,dot(r,normalize(vec3(-.3,.56,-.84)))),22.);
      float pin=pow(max(0.,dot(r,normalize(vec3(.38,.28,-.84)))),65.);
      vec3 transmitted=refract(-v,faceforward(n,-v,n),.75188);
      float caustic=pow(max(0.,dot(transmitted,normalize(vec3(.24,-.62,-.94)))),18.);
      float crest=smoothstep(.016,.285,slope);
      vec3 c=C*(.62+.35*F.y)+vec3(.03,.075,.11)*F.y;
      c*=1.-.34*F.y*smoothstep(.025,.32,-slope);
      c+=vec3(.48,.81,1.)*(.26*fres+.45*key+.62*pin+.075*F.z+.53*crest*F.y+.14*caustic*F.y);
      float lip=smoothstep(.91,.997,F.y)*(1.-step(.999,F.y));
      c+=vec3(.35,.74,.89)*lip*.44;
      result=vec4(c,(.75+.10*F.y-.21*F.z)*smoothstep(0.,.023,F.x));
    }`)
  const points=program(`
    uniform float pixels;
    out vec3 C;
    out vec2 style;
    void main(){
      vec3 p=view(pos);
      gl_Position=project(p);
      gl_PointSize=clamp(normal.x*pixels/max(.05,-p.z),1.,74.);
      C=rgb;style=normal.yz;
    }`,`
    in vec3 C;
    in vec2 style;
    void main(){
      vec2 xy=gl_PointCoord-.5;
      xy.y*=max(1.,style.y);
      float d=length(xy)*2.;
      if(d>=1.)discard;
      vec3 c=C;float a=style.x;
      if(style.y>.5){
        float ring=smoothstep(.49,.9,d);
        float pin=1.-smoothstep(.025,.15,length(xy+vec2(.15,.19)));
        float arc=1.-smoothstep(.0,.13,length(xy-vec2(.19,.22)));
        c+=vec3(.92,.96,1.)*(.77*pin+.32*ring+.24*arc);
        a*=min(1.,.33+ring+pin+arc);
      }
      result=vec4(c,a*(1.-smoothstep(.84,1.,d)));
    }`)
  const foam=program(`
    layout(location=4) in float gain;
    out float light;
    void main(){light=gain;gl_Position=project(view(pos));}`,`
    in float light;
    void main(){result=vec4(.72,.975,1.,light);}`)
  const fluidData=new Float32Array(wasm.memory.buffer,wasm.verts(),120000)
  const indexData=new Uint16Array(wasm.memory.buffer,wasm.elements(),50000)
  const mesh=(v,i,width=12,dynamic=false,changingIndices=false)=>{
    const m={v,i,width,dynamic,changingIndices}
    meshes.push(m)
    return m
  }
  function upload(m){
    m.vao=gl.createVertexArray();gl.bindVertexArray(m.vao)
    m.vbo=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,m.vbo)
    gl.bufferData(gl.ARRAY_BUFFER,m.dynamic?m.v.byteLength:m.v,m.dynamic?gl.DYNAMIC_DRAW:gl.STATIC_DRAW)
    for(let n=0;n<m.width;n+=3){
      const id=m.width===4&&n===3?4:n/3
      gl.enableVertexAttribArray(id)
      gl.vertexAttribPointer(id,Math.min(3,m.width-n),gl.FLOAT,false,m.width*4,n*4)
    }
    if(m.i){
      m.ibo=gl.createBuffer();gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,m.ibo)
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,m.changingIndices?m.i.byteLength:m.i,m.changingIndices?gl.DYNAMIC_DRAW:gl.STATIC_DRAW)
    }
  }
  function init(){
    programs.forEach(link);meshes.forEach(upload)
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL)
    gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  }
  const decks=[0,1].map(lod=>{
    wasm.deck(lod)
    return mesh(fluidData.slice(0,12*wasm.vcount()),indexData.slice(0,wasm.icount()))
  })
  const liquid=mesh(fluidData,indexData,12,true,true)
  const particles=mesh(new Float32Array(18000*9),null,9,true)
  const ringCount=96*11,segments=20,indices=new Uint16Array(ringCount*segments*6)
  for(let j=0;j<indices.length/6;j++){
    const a=2*j,b=a+2-((j+1)%segments===0?2*segments:0)
    indices.set([a,a+1,b,b,a+1,b+1],6*j)
  }
  const rings=mesh(new Float32Array(ringCount*segments*8),indices,4,true)
  let calls,tris,camera
  function bind(p){
    gl.useProgram(p.handle)
    const {eye,basis,zoom}=camera
    gl.uniform3f(p.u.eye,eye.x,eye.y,eye.z);gl.uniformMatrix3fv(p.u.basis,false,basis)
    gl.uniform2fv(p.u.zoom,zoom)
    return p.u
  }
  function send(m,n){
    gl.bindVertexArray(m.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER,m.vbo)
    gl.bufferSubData(gl.ARRAY_BUFFER,0,m.v,0,n*m.width)
  }
  function indexed(m,n=m.i.length,times=1){
    gl.bindVertexArray(m.vao)
    gl.drawElementsInstanced(gl.TRIANGLES,n,gl.UNSIGNED_SHORT,0,times)
    calls++;tris+=times*n/3
  }
  function render(cam,hardware,selection,colors,heat,far,solo,focus,highlight,count,bursts){
    if(gl.isContextLost())return [0,0,0,0]
    camera=cam;calls=tris=0
    gl.viewport(0,0,canvas.width,canvas.height)
    gl.depthMask(true);gl.disable(gl.BLEND)
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
    const u=bind(metal)
    gl.uniform1f(u.heat,heat);gl.uniform3fv(u.decks,colors)
    if(!solo){gl.uniform1i(u.pass,0);indexed(hardware.solid)}
    gl.uniform1i(u.pass,1);gl.uniform1i(u.first,solo?focus-1:0)
    indexed(decks[far?0:1],undefined,solo?1:10)
    if(!solo&&highlight){
      gl.uniform1i(u.pass,3);gl.uniform4fv(u.selector,highlight);indexed(selection)
    }
    gl.enable(gl.BLEND);gl.depthMask(false)
    const ni=wasm.icount()
    if(ni){
      bind(water);send(liquid,wasm.vcount())
      gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER,0,indexData,0,ni)
      indexed(liquid,ni)
    }
    if(bursts){
      bind(foam);send(rings,bursts*segments*2);indexed(rings,bursts*segments*6)
    }
    if(count){
      const p=bind(points);gl.uniform1f(p.pixels,canvas.height*camera.zoom[1]*.5)
      send(particles,count);gl.drawArrays(gl.POINTS,0,count);calls++
    }
    if(!solo){bind(metal);gl.uniform1i(u.pass,2);indexed(hardware.glass)}
    return [count,calls,tris,bursts]
  }
  return {mesh,init,render,decks,dots:particles.v,rings:rings.v,segments}
}
