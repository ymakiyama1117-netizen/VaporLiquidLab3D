// A bounded record of 30 minutes, sampled every 0.5 simulated seconds.
const trend=(()=>{
  const get=id=>document.getElementById(id),dialog=get('trends'),history=[],marks=[]
  let tab=0,stage=6,index=-1,follow=true,last=0
  const seek=get('scrollTime').firstElementChild
  function record(data){
    history.push(data.slice())
    if(history.length>3601){history.shift();index=Math.max(index-1,0)}
    if(follow)index=history.length-1
  }
  function clear(){history.length=marks.length=0;follow=true;index=-1}
  function mark(time){if(marks.at(-1)!==time&&time>0)marks.push(time);if(marks.length>120)marks.shift()}
  function plot(canvas,sets,max,ylabel,units){
    const w=canvas.clientWidth,h=canvas.clientHeight,ctx=canvas.getContext('2d'),r=Math.min(2,devicePixelRatio)
    canvas.width=w*r;canvas.height=h*r;ctx.scale(r,r)
    const l=34,b=h-24,a=14,end=w-10,time=history[0][0],duration=Math.max(5,history.at(-1)[0]-time)
    const x=t=>l+(t-time)/duration*(end-l),y=v=>b-(v/max)*(b-a)
    ctx.font='11px "Segoe UI", sans-serif'
    function rule(x0,y0,x1,y1,c){
      ctx.strokeStyle=c;ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke()
    }
    ctx.fillStyle='#9aafc6';ctx.textAlign='right'
    for(let k=0;k<=4;k++){
      const v=max*k/4
      rule(l,y(v),end,y(v),'#2b3d50');ctx.fillText(v+'',l-6,y(v)+4)
    }
    for(let k=0;k<=4;k++){
      const t=time+k*duration/4;ctx.textAlign=k===4?'right':k?'center':'left'
      ctx.fillText(t.toFixed(duration<20?1:0)+' s',x(t),h-6)
    }
    ctx.setLineDash([4,4]);for(const m of marks)if(m>=time)rule(x(m),a,x(m),b,'#eaa259ab');ctx.setLineDash([])
    const j=history[index]
    rule(x(j[0]),a,x(j[0]),b,'#d6f3ff6b')
    const info=[]
    for(const [name,color,read,hidden] of sets){
      ctx.beginPath();ctx.lineWidth=hidden?1:2;ctx.strokeStyle=color
      let gap=true
      for(const sample of history){
        const v=read(sample)
        if(v==null){gap=true;continue}
        if(gap)ctx.moveTo(x(sample[0]),y(v));else ctx.lineTo(x(sample[0]),y(v))
        gap=false
      }
      ctx.stroke()
      if(!hidden){
        const v=read(j)
        if(v!=null){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x(j[0]),y(v),3,0,Math.PI*2);ctx.fill()}
        info.push('<span class="key" style="--color:'+color+'">'+name+' '+(v==null?'—':v.toFixed(1)+units)+'</span>')
      }
    }
    canvas.previousElementSibling.textContent=ylabel
    canvas.nextElementSibling.innerHTML=info.join('')
    canvas.onpointerdown=e=>{
      const f=Math.min(1,Math.max(0,(e.offsetX-l)/(end-l)))
      index=Math.min(history.length-1,Math.round(f*duration*2));follow=index===history.length-1;update(true)
    }
  }
  function update(force=false){
    if(!dialog.open||!history.length||(!force&&performance.now()-last<350))return
    last=performance.now()
    const p=get('plots'),j=history[index]
    seek.max=history.length-1;seek.value=index
    seek.style.setProperty('--fraction',100*index/Math.max(1,history.length-1)+'%')
    get('sampleTime').textContent=j[0].toFixed(1)+' s'
    get('chartInfo').textContent=tab===2?'累積値は mol。系内量には段間・原料・還流管内を含みます。':'直近30分を0.5秒間隔で記録。破線は条件変更。グラフを押すとその時刻の値を表示し、右端で最新時刻に追従します。'
    if(tab===2){
      const row=(label,start,fn)=>'<tr><th>'+label+'</th>'+names.map((_,i)=>'<td>'+fn(j[start+i])+'</td>').join('')+'</tr>'
      const fixed=x=>x.toFixed(3)
      p.innerHTML='<table><thead><tr><th>mol</th>'+names.map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+
        row('供給',7,fixed)+row('留出',10,fixed)+row('塔底',13,fixed)+row('系内',16,fixed)+row('残差',19,x=>x.toExponential(1))+
        '</tbody></table><p>残差 ＝ 供給 − 留出 − 塔底 − 系内</p><small>簡略エネルギー収支の残差 '+j[22].toExponential(2)+' J</small>'
      return
    }
    const block='<b></b><canvas></canvas><div style="margin-bottom:12px"></div>'
    if(!tab){
      if(!p.querySelector('#dchart'))p.innerHTML='<div id="dchart">'+block+block+'</div>'
      p.querySelectorAll('canvas').forEach((canvas,i)=>plot(canvas,names.map((n,k)=>[n,colors[k],a=>a[i+1]>1e-6?a[(i?302:38)+k]*100:null]),100,i?'塔底液  /  mol%':'留出液  /  mol%','%'))
      if(!history.some(d=>d[1]||d[2]))get('chartInfo').textContent='まだ製品が流出していません。開始して液が塔底と凝縮器に届くまでお待ちください。'
    }else{
      if(!p.querySelector('select')){
        p.innerHTML='<select id="tempPick" aria-label="温度を追跡する段">'+stages.slice(0,12).map(([v,label])=>'<option value="'+v+'">'+label+'</option>').join('')+'</select><br>'+block
        get('tempPick').value=stage;get('tempPick').onchange=e=>{stage=+e.target.value;update(true)}
        p.querySelector('canvas').style.height='230px'
      }
      const set=(k,c,other)=>[stages[k][1],c,d=>d[32+k*24]>1e-7?d[33+k*24]-273.15:null,other]
      const sets=stages.slice(0,12).filter(([k])=>k!==stage).map(([k])=>set(k,'#829db275',true))
      sets.push(set(stage,'#57ebd1',false))
      plot(p.querySelector('canvas'),sets,220,'各段の液温  /  °C',' °C')
    }
  }
  seek.oninput=()=>{index=+seek.value;follow=index===history.length-1;update(true)}
  get('trendBtn').onclick=()=>{dialog.showModal();update(true)}
  Array.from(get('chartTabs').children).forEach((b,i)=>b.onclick=()=>{tab=i;highlight('chartTabs',i);update(true)})
  addEventListener('resize',()=>update(true))
  return {clear,record,mark,update}
})()
