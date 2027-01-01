'use strict'
const $=id=>document.getElementById(id)
const icons={
 chart:'M3 3v18h18 M7 15l4-5 4 2 6-7',
 info:'M12 11v6 M12 7v.3 M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
 sliders:'M3 6h5m4 0h9M3 18h9m4 0h5M3 12h12m4 0h2 M8 4h4v4H8z M15 10h4v4h-4z M12 16h4v4h-4z',
 focus:'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 reset:'M4 4v6h6M4 10a8.5 8.5 0 1 1 1 7',
 play:'M6 4l13 8-13 8z',pause:'M8 5v14m8-14v14',
 expand:'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5'
}
const icon=k=>'<svg viewBox="0 0 24 24" fill="'+(k==='play'?'currentColor':'none')+'" stroke="currentColor" stroke-width="'+(k==='pause'?4:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+icons[k]+'"/></svg>'
document.querySelectorAll('i[data-icon]').forEach(el=>el.innerHTML=icon(el.dataset.icon))
const names=['水','エタノール','1,3-PDO'],colors=['#53acff','#ff6672','#ffcd51']
const key=i=>'<span class="key" style="--color:'+colors[i]+'">'+names[i]+'</span>'
const pct=x=>(100*x).toFixed(1),num=(x,p=2)=>x.toFixed(p)
const bar=x=>'<div class="bar">'+(x?colors.map((c,i)=>'<div style="width:'+Math.max(0,x[i]*100)+'%;background:'+c+'"></div>').join(''):'')+'</div>'
const stages=[[0,'全凝縮器'],...Array.from({length:10},(_,k)=>[k+1,'第 '+(k+1)+' 段'+(k===5?' ・ 原料':'')]),[11,'リボイラー'],[-1,'原料管'],['R','還流管'],['D','留出液'],['B','塔底液']]
$('tray').innerHTML=stages.map(([id,name])=>'<option value="'+id+'">'+name+'</option>').join('')
let sim,scene,playing=false,selected=6,mode='mix',phase='both',speed=3,ideal=0
let before=new Float64Array(320),d=before.slice(),now=before.slice(),tick=0,acc=0
let values=[1,45,1.25],z=[40,35,25],lastPaint=0,dirty=true
const settings=[['原料流量',2,.05,2,'mol/s'],['加熱量',65,1,0,'kW'],['還流比',6,.05,2,'']]
const range=(id,max,step,c,title)=>'<input aria-label="'+title+'" id="'+id+'" min="0" max="'+max+'" step="'+step+'" type="range" style="--color:'+c+'">'
$('mainControls').innerHTML=settings.map(([name,max,step,p,unit],i)=>'<label title="0 ～ '+max+' '+unit+'"><div class="row">'+name+'<output id="read'+i+'"></output></div>'+range('v'+i,max,step,['var(--accent)','#ff9a69','#77baff'][i],name+' 0～'+max+' '+unit)+'</label>').join('')
$('mixture').innerHTML=names.map((name,i)=>'<label>'+key(i)+range('x'+i,100,1,colors[i],name+' mol%')+'<output id="share'+i+'"></output></label>').join('')
function updateInputs(){
  for(let i=0;i<3;i++){
    for(const [k,val] of [['v',values[i]],['x',z[i]]]){
      const el=$(k+i);el.value=val;el.style.setProperty('--fraction',val/el.max*100+'%')
    }
    $('read'+i).innerHTML=num(values[i],settings[i][3])+'<small>'+settings[i][4]+'</small>'
    $('share'+i).textContent=z[i]+'%'
  }
  $('feedBar').innerHTML=bar(z.map(x=>x/100))
  $('source').textContent=ideal===2?'追加の温度項を二成分の実測から回帰':ideal?'理想溶液の比較用仮定 ・ 活量係数 1':'二成分の実測値から係数を回帰'
  highlight('thermo',ideal)
  queue?.discard()
  sim?.configure(values[0],...z,values[1],values[2],ideal)
  dirty=true
}
for(let i=0;i<3;i++){
  $('v'+i).oninput=e=>{values[i]=+e.target.value;updateInputs()}
  $('x'+i).oninput=e=>{
    const j=(i+1)%3,k=(i+2)%3,left=100-(+e.target.value),sum=z[j]+z[k]
    z[i]=+e.target.value;z[j]=Math.round(left*(sum?z[j]/sum:.5));z[k]=left-z[j]
    updateInputs()
  }
  for(const id of ['v','x']) $(id+i).onchange=()=>trend.mark(now[0])
}
function highlight(id,k){[...$(id).children].forEach((b,i)=>{b.classList.toggle('on',k===i);b.setAttribute('aria-pressed',k===i)})}
function tabs(id,f){[...$(id).children].forEach((b,i)=>b.onclick=()=>{highlight(id,i);f(i);dirty=true})}
let cfdOn=true,queue,grid,inspector,flowOn=true,local,hydPanel=false,savedSpeed=2
function panel(){
  const tray=flowOn&&selected>=1&&selected<=10
  $('readout').hidden=!tray
  $('viewSieve').hidden=$('hydraulicData').hidden=!(tray&&hydPanel)
  $('stats').hidden=$('composition').hidden=!!(tray&&hydPanel)
  $('slow').hidden=!flowOn
  const choice=cfdOn?0:flowOn?2:1
  highlight('physics',choice)
  $('inspect').hidden=!cfdOn
  for(const op of $('mode').options)if(['curl','void','stream'].includes(op.value))op.disabled=!cfdOn
  if(!cfdOn&&['curl','void','stream'].includes(mode)){$('mode').value='mix';legend()}
  highlight('readout',hydPanel?1:0)
  for(const [i,b] of Array.from($('physics').children).entries())b.disabled=(playing||!!tick)&&(i!==choice)
  $('physicsHint').textContent=(playing||tick)?'空塔に戻すと方式を変更できます':cfdOn?'各段で平面流と2穴周辺の立体流を計算':flowOn?'各段を6区画に分けて計算':'初版の等圧・完全混合モデル'
  for(const op of $('mode').options)if(['press','velocity'].includes(op.value))op.disabled=!flowOn
  if(!flowOn&&['press','velocity'].includes(mode)){$('mode').value='mix';legend()}
}
tabs('readout',i=>{hydPanel=!!i;panel();dataUI()})
tabs('physics',i=>{
  if(playing||tick||!sim)return
  flowOn=i!==1;cfdOn=i===0;reset();panel()
})
$('slow').onclick=()=>{
  if(speed<=.05)rate(savedSpeed)
  else{
    savedSpeed=$('rate').selectedIndex
    if(!(selected>=1&&selected<=10))selectObject(6,true)
    if(phase!=='both'){phase='both';highlight('phase',0)}
    rate(6);scene.go('bubble',selected);highlight('angles',-1)
    hydPanel=true;panel()
  }
  dirty=true
}
$('viewSieve').onclick=()=>{
  if(!(selected>=1&&selected<=10))return
  if(speed<=.05)rate(savedSpeed)
  phase='gas';highlight('phase',2);highlight('angles',-1)
  sheet('');scene.go('holes',selected);dirty=true
}
function hydInfo(){
  const k=128*selected,a=local.data
  const row=(label,s)=>'<div class="row"><span>'+label+'</span><b>'+s+'</b></div>'
  const event=(name,val)=>'<div><small>'+name+'</small><b>'+Math.round(val).toLocaleString('ja-JP')+'</b></div>'
  const signed=v=>(v>0?'+':'')+v.toFixed(3)
  const load=a[k+118],wet=a[k+8]>1e-7
  const state=load>=1?'溢流域':a[k+116]>.001?'漏液あり':a[k+121]>.0001?'壁面凝縮':a[k+113]>.01?'気泡層あり':wet?'液あり':'空の段'
  let s='<div class="loading'+(load>=1?' limit':'')+'"><b>'+state+'</b><span>負荷指標 '+num(load)+'</span></div>'
  s+=row('段圧 / 圧力差',num(a[k],2)+' kPa ・ '+Math.round(a[k+1])+' Pa')
  s+=row('平均液深 / 速さ',num(a[k+8]*1000,1)+' mm ・ '+num(a[k+10]*100,1)+' cm/s')
  s+=row('フロス高さ / 気体率',num(a[k+112]*1000,1)+' mm ・ '+pct(a[k+113])+'%')
  s+=row('漏液 / 飛沫',num(a[k+116],3)+' / '+num(a[k+117],3)+' mol/s')
  s+='<table><thead><tr><th>流れ順</th><th>深さ mm</th><th>cm/s</th><th>液温 °C</th></tr></thead><tbody>'
  for(let i=0;i<6;i++){
    const p=k+16+i*16
    s+='<tr><th>'+['入口','2','3','4','5','堰'][i]+'</th><td>'+num(1000*a[p],1)+'</td><td class="delta">'+num(100*a[p+2],1)+'</td><td>'+(a[p]>.000001?num(a[p+1]-273.15,1):'—')+'</td></tr>'
  }
  s+='</tbody></table><small>代表泡の累計 ・ 実際の個数とは異なります</small>'
  s+='<div class="events">'+event('発生',a[k+4])+event('合体',a[k+5])+event('破裂',a[k+6])+'</div>'
  if(cfdOn){
    const r=grid.metrics[selected]
    s+=row('代表泡の分裂',Math.round(r[13]).toLocaleString('ja-JP')+' 回')
    s+=row('平面流速 RMS',num(r[0]*100,2)+' cm/s')
    s+=row('局所の最大上下速度',num(r[7]*100,2)+' cm/s')
    s+=row('区画4の接触補正',num(r[19]||1,3)+' 倍')
  }
  s+=row('泡の平均上昇速度' ,a[k+11]>.5?num(a[k+15]*100,1)+' cm/s':'—')
  s+=row('平均径 D₃₂ / 界面積',a[k+115]>1e-8?num(a[k+114]*1000)+' mm ・ '+num(a[k+115],3)+' m²':'—')
  s+='<small>熱移動 ・ 温度</small>'
  s+=row('壁 / トレー',num(a[k+119]-273.15,1)+' / '+num(a[k+120]-273.15,1)+' °C')
  s+=row('壁面凝縮',num(a[k+121],4)+' mol/s')
  s+=row('金属の蓄熱 / 放熱',signed(a[k+125]/1000)+' / '+num(a[k+126]/1000,3)+' kW')
  s+='<small>気液の熱移動（kW）・ 潜熱は壁面凝縮を含む</small>'+row('顕熱 / 凝縮潜熱',signed(a[k+2]/1000)+' / '+signed(a[k+3]/1000))
  s+='<small>気相への正味移動（mol/s）・ 負は凝縮</small>'
  names.forEach((_,i)=>{s+='<div class="rate">'+key(i)+'<b>'+signed(a[k+12+i])+'</b></div>'})
  const K=new Float64Array(sim.memory.buffer,sim.resistances(selected,3),3)
  s+='<small>区画4の総括物質移動係数（推算）</small>'
  for(let i=0;i<3;i++)s+='<div class="rate">'+key(i)+'<b>'+(K[i]>0?num(K[i]*1000,1)+' mm/s':'—')+'</b></div>'
  s+='<small>液の物性 ・ 濡れた区画の平均（推算）</small>'
  s+=row('密度',wet?num(a[k+122],1)+' kg/m³':'—')
  s+=row('粘度',wet?num(a[k+123],3)+' mPa·s':'—')
  s+=row('表面張力',wet?num(a[k+124]*1000,1)+' mN/m':'—')
  $('hydraulicData').innerHTML=s
}

tabs('thermo',i=>{ideal=i;updateInputs();trend.mark(now[0])})
function rate(i){
  queue?.discard();acc=Math.min(.049999,acc);actual=fpsStart=0
  if(speed<=.05&&i<5){scene.go('all');highlight('angles',0)}
  speed=[.5,1,3,10,20,.05,.02][i]
  $('slow').classList.toggle('on',i>=5)
  $('slow').textContent=i>=5?'倍率を戻す':'泡を観察'
  dirty=true;$('rate').selectedIndex=i;highlight('speeds',i)
}
tabs('speeds',rate);$('rate').onchange=()=>rate($('rate').selectedIndex)
tabs('phase',i=>phase=['both','liquid','gas'][i])
tabs('angles',i=>{
  const j=typeof selected==='number'&&selected>=0?selected:({'R':1,'D':0,'B':11,'-1':6})[selected]
  scene?.go(['all','side','close','inside'][i],j)
})
$('viewport').addEventListener('pointerdown',e=>{if(e.target.tagName==='CANVAS')highlight('angles',-1)})
$('viewport').addEventListener('wheel',()=>highlight('angles',-1))
$('defaults').onclick=()=>{z=[40,35,25];values=[1,45,1.25];ideal=0;updateInputs();trend.mark(now[0])}
$('fullscreen').onclick=()=>document.body.classList.toggle('wide')
function sheet(id){
  for(const name of ['conditions','observations'])$(name).classList.toggle('shown',name===id)
  for(const button of $('mobileTabs').children)button.classList.toggle('on',button.dataset.sheet===id)
  if(sim)dataUI()
}
for(const b of $('mobileTabs').children)b.onclick=()=>sheet(b.dataset.sheet)
function selectObject(id,move){
  selected=id;$('tray').value=String(id);dirty=true
  panel();if(sim)dataUI()
  if(move&&typeof id==='number'&&id>=0){
    const inspect=flowOn&&speed<=.05&&id>0&&id<11
    scene?.go(inspect?'bubble':'close',id);highlight('angles',inspect?-1:2)
  }
  if(!move&&matchMedia('(max-width:940px)').matches)sheet('observations')
  if(!move&&document.body.classList.contains('wide'))document.body.classList.remove('wide')
}
$('tray').onchange=()=>selectObject(stages[$('tray').selectedIndex][0],true)
for(const [id,step] of [['prev',-1],['next',1]])$(id).onclick=()=>selectObject(stages[($('tray').selectedIndex+step+stages.length)%stages.length][0],true)
$('products').onclick=e=>{const b=e.target.closest('button');if(b)selectObject(b.dataset.id,false)}
const mix=(a,b,k)=>a.map((v,i)=>v+(b[i]-v)*k)
const ramp=[[.09,.23,.51],[.15,.86,.8],[1,.86,.34],[1,.33,.24]]
function tint(data,a,t,q,pressure,velocity){
  if(mode==='void'||mode==='curl')return [.32,.41,.5]
  if(mode!=='mix'){
    if((mode==='press'&&!pressure)||((mode==='velocity'||mode==='stream')&&velocity==null))return [.32,.41,.5]
    const value=mode==='press'?(pressure-101.3)/5:(mode==='velocity'||mode==='stream')?Math.abs(velocity)/.10:mode==='temp'?(t-298.15)/190:mode==='flow'?q/2:data[a+(+mode)]
    const h=Math.max(0,Math.min(2.99999,value*3)),k=Math.floor(h)
    return mix(ramp[k],ramp[k+1],h-k)
  }
  // Piecewise artist's primaries on the composition simplex. Equal parts go dark.
  const w=data[a],e=data[a+1],p=data[a+2],low=Math.min(w,e,p)
  const weights=[w-low,e-low,p-low],sum=w+e+p-3*low
  if(sum<1e-6)return [.055,.08,.115]
  const a0=weights.indexOf(0),u=(a0+1)%3,v=(a0+2)%3
  const pure=[[.1,.53,1],[1,.16,.27],[1,.82,.08]],pair=[[1,.41,.055],[.03,.87,.47],[.69,.26,.99]]
  const k=weights[u]/sum
  const hue=mix(pair[a0],pure[k>.5?u:v],Math.abs(2*k-1))
  return mix([.038,.062,.10],hue,Math.pow(sum,.85))
}
function legend(){
  mode=$('mode').value
  const limits=mode==='curl'?['−15','+15 s⁻¹']:mode==='press'?['101.3','≥106.3 kPa']:(mode==='velocity'||mode==='stream')?['0','≥10 cm/s']:mode==='temp'?['25 °C','215 °C']:mode==='flow'?['0','≥2 mol/s']:['0%','100%']
  $('legend').innerHTML=mode==='mix'?[0,1,2].map(key).join(''):'<span>'+limits[0]+'</span><div class="gradient"></div><span>'+limits[1]+'</span>'
  dirty=true
}
$('mode').onchange=()=>{
  legend()
  if(mode==='stream'){
    selectObject(selected>0&&selected<11?selected:6,true)
    scene.go('bubble',selected);highlight('angles',-1)
    phase='both';highlight('phase',0)
  }
}
function stream(j,up,t,lane=0){return new Float64Array(sim.memory.buffer,sim.profile(j,up,t,lane),5)}
function label(id,value){
  const el=$(id)
  if(el.textContent!==value)el.textContent=value
}
function dataUI(){
  const timed=d[0]>0
  label('clock',num(d[0],speed<=.05?2:1))
  const watching=selected>=1&&selected<=10&&flowOn
  $('flowBadge').hidden=!(watching&&speed<=.05)
  $('inspect').classList.toggle('below',!$('flowBadge').hidden)
  if(watching&&speed<=.05){
    const f=local.data,j=selected*128
    const wet=f[j+112]>.0001
    const text=f[j+11]>.5?(phase==='liquid'?'液面の波':phase==='gas'?'泡・破裂':'波・破裂'):(d[0]<35?'通常倍率で約40秒まで進めてください':'泡の発生待ち')
    label('flowBadge','第'+selected+'段  ·  '+text+(wet&&d[0]>=35?'  ·  '+num(f[j+112]*1000,1)+' mm フロス':'')+(playing&&fps?'  ·  '+fps+' fps':''))
  }
  const status=!timed?'空の塔':d[3]>1e-5?'還流中':d[4]>1e-5?'凝縮中':d[301]>1e-5?'蒸気上昇':d[5]>1e-5?'昇温中':values[0]?'原料供給':'供給停止'
  const behind=playing&&speed>=1&&actual>0&&actual<speed*.9
  $('actualRate').hidden=!behind
  if(behind)label('actualRate','実効 '+actual.toFixed(1)+'×')
  label('status',playing&&limited?'速度調整中':playing?status:timed?'一時停止':'開始待ち')
  if(matchMedia('(max-width:940px)').matches&&!$('observations').classList.contains('shown'))return
  if(watching&&hydPanel)hydInfo()
  const current=typeof selected==='number'&&selected>=0
  const s=32+24*(current?selected:selected==='B'?11:0)
  const inlet=selected===-1||selected==='R'
  const path=inlet?stream(selected===-1?-1:0,0,.5):null
  const flow=current?d[s+3]:inlet?path[0]:d[selected==='D'?1:2]
  const n=current?d[s]:inlet?(selected===-1?d[25]:d[45]):null
  const x=(current?n:flow)>1e-7?(path?path.slice(1,4):d.slice(s+6,s+9)):null
  const y=current&&d[s+5]>1e-7?d.slice(s+9,s+12):null
  const temp=x?(path?path[4]:d[s+1]):y?d[s+20]:0
  const stat=(label,value,unit)=>'<div class="stat"><span>'+label+'</span><b>'+value+'<small>'+unit+'</small></b></div>'
  const metric=(label,q)=>'<div class="metric">'+label+'<b>'+num(q,3)+'</b></div>'
  $('wet').textContent=current?(x?(selected===0?'凝縮液':y?'気液接触':'液あり'):y?'蒸気通過':'空'):(x?'流れあり':'流れなし')
  $('stats').innerHTML=stat(x?'液温':y?'気相温度':'温度',temp?num(temp-273.15,1):'—','°C')+
      stat(current?'保有液量':'流量',current?num(n):num(flow,3),current?'mol':'mol/s')+
      (current?metric('液流入',d[s+2])+metric('液流出',flow)+metric('蒸気流入',d[s+4])+metric('蒸気流出',d[s+5])+
      '<small style="grid-column:span 2">流量の単位は mol/s</small>'+(flowOn?(selected===11?metric('底圧',d[s+21])+'<small>kPa</small>'+metric('加熱',d[5])+'<small>kW</small>':selected===0?metric('除熱',d[6])+'<small>kW</small>':''):''):inlet?'<small style="grid-column:span 2">管中央の流れ ・ 管内 '+num(n,3)+' mol</small>':'')
  const row=(value,i)=>'<span>'+(value?pct(value[i]):'—')+'</span>'
  $('composition').innerHTML='<div class="comps"><small>組成 / mol%</small><small>液相</small><small>気相</small>'+
    names.map((_,i)=>key(i)+row(x,i)+row(y,i)).join('')+'</div><div class="barname">液相'+bar(x)+'</div><div class="barname">気相'+bar(y)+'</div>'
  $('products').innerHTML=[['D','留出液',1,38],['B','塔底液',2,302]].map(([id,label,k,p])=>{
    const u=d[k]>1e-6?d.slice(p,p+3):null
    return '<button class="product" data-id="'+id+'"><span class="row">'+label+'<span>'+num(d[k],3)+' mol/s</span></span>'+bar(u)+'<small class="row">'+names.map((name,i)=>'<span style="color:'+colors[i]+'">'+name+' '+(u?pct(u[i]):'—')+'</span>').join('')+'</small></button>'
  }).join('')
  $('note').innerHTML='<b>'+status+'</b> 実加熱 '+num(d[5],1)+' kW ・ 還流 '+num(d[3],2)+' mol/s'
}
function run(flag){
  queue?.discard()
  playing=flag;panel();actual=fpsStart=fps=0
  document.body.classList.toggle('running',flag)
  $('play').innerHTML='<i data-icon>'+icon(flag?'pause':'play')+'</i><strong>'+(flag?'一時停止':tick?'再開':'開始')+'</strong>'
  if(!flag&&tick===0){local.blend(1);d.set(now);before.set(now);acc=0}
  dirty=true
}
function reset(){
  limited=false;tick=acc=0;sim.reset();sim.flow_mode(+flowOn);sim.cfd_mode(+cfdOn);grid.prepare();grid.blend(1);updateInputs();now.set(new Float64Array(sim.memory.buffer,sim.snapshot(),320))
  local.reset();trend.clear();trend.record(now);run(false)
}
$('reset').onclick=reset;$('play').onclick=()=>run(!playing)
$('helpBtn').onclick=()=>$('help').showModal()
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close())
document.addEventListener('visibilitychange',()=>{last=0})
addEventListener('resize',()=>{dirty=true})
let simMark=0,actual=0,stepCost=4,limited=false,last=0,frames=0,stats=[],fpsStart=0,fpsCount=0,fps=0
function frame(ms){
  const force=playing||dirty
  const elapsed=last?Math.max(0,(ms-last)/1000):0;last=ms
  if(playing&&!document.hidden){
    if(!fpsStart||elapsed>1){fpsStart=ms;fpsCount=frames;simMark=d[0]}
    if(ms-fpsStart>=1000){
      actual=(d[0]-simMark)*1000/(ms-fpsStart);simMark=d[0]
      fps=Math.round((frames-fpsCount)*1000/(ms-fpsStart));fpsStart=ms;fpsCount=frames
    }
    // Recycle complete Wasm snapshots. The camera never changes the solver.
    const chunk=speed>=20?5:speed>=10?5:speed>=3&&matchMedia('(max-width:940px)').matches?2:1
    if(cfdOn&&speed>=1)queue.prime(chunk)
    const threaded=queue.active,steps=threaded?chunk:1,period=.05*steps
    const budget=threaded?3:cfdOn?Math.max(1,Math.min(10,Math.floor(18/Math.max(.5,stepCost)))):60
    const delta=Math.min(1,elapsed)*speed
    const maxLag=period*budget+.049999
    limited=acc+delta>maxLag
    acc=Math.min(maxLag,acc+delta)
    const workStart=performance.now(),stepStart=tick
    let todo=Math.min(budget,Math.floor(acc/period),threaded?queue.ready:Infinity)
    while(todo--){
      if(flowOn&&!todo){local.prepare();if(cfdOn)grid.prepare()}
      before.set(now)
      if(threaded)queue.consume()
      else sim.step(.05)
      tick+=steps;acc-=period
      now.set(new Float64Array(sim.memory.buffer,sim.snapshot(),320))
      if(tick%10<steps)trend.record(now)
    }
    if(!threaded&&tick>stepStart)stepCost=.8*stepCost+.2*Math.min(30,(performance.now()-workStart)/(tick-stepStart))
    const fraction=Math.min(1,acc/period)
    if(flowOn)local.blend(fraction)
    if(cfdOn)grid.blend(fraction)
    for(let k=0;k<320;k++)d[k]=before[k]+(now[k]-before[k])*fraction
    // Avoid mixing an undefined composition with the first valid composition.
    for(let j=0;j<12;j++){
      const p=32+j*24
      for(const o of [6,9,14,17]){
        let s=d[p+o]+d[p+o+1]+d[p+o+2]
        if(s>1e-9)for(let i=0;i<3;i++)d[p+o+i]/=s
      }
      for(const o of [1,20])if(!before[p+o]||!now[p+o])d[p+o]=before[p+o]||now[p+o]
    }
  }
  if(dirty||ms-lastPaint>160&&playing){
    lastPaint=ms;dirty=false;if(!$('fieldDialog').open){dataUI();trend.update()}
  }
  if($('fieldDialog').open)inspector.paint(ms,force)
  else stats=scene.draw({force,elapsed,grid:cfdOn?grid:null,local:flowOn?local:null,d,selected,mode,phase,tint,stream})
  frames++;requestAnimationFrame(frame)
}
function failure(error){
  $('failure').hidden=false
  $('failure').textContent='起動できませんでした。WebGL 2 と WebAssembly に対応したブラウザで開いてください。 '+error.message
  console.error(error)
}
window.addEventListener('error',e=>{if(e.error)failure(e.error)})
async function start(){
  legend()
  sim=(await WebAssembly.instantiate(modelBytes,{env:Math})).instance.exports
  queue=stepQueue(sim);local=flowReader(sim);grid=fieldReader(sim);inspector=flowInstrument(grid)
  const graphics=(await WebAssembly.instantiate(renderBytes,{env:Math})).instance.exports
  scene=createColumn($('viewport'),selectObject,graphics)
  selectObject(6,true);scene.go('all',6,true);highlight('angles',0)
  reset();$('inspect').disabled=$('play').disabled=false;requestAnimationFrame(frame)
}
start().catch(failure)
