// js/app.js
import {data} from './data.js';
import {wearing,records,products,V,fit,classify} from './dsp.js';
import {Player,demo} from './audio.js';
const $=id=>document.getElementById(id), put=(id,text)=>$(id).textContent=text;
const ctx=new AudioContext(),player=new Player(ctx,s=>put('audioInfo',s));
import {Spectrum} from './spectrum.js';
const spectrum=new Spectrum(player,$('chart'),$('spectrum'));
const all=Array.from(records.values()),wearable=Array.from(products.values()).filter(h=>['x3','alba','m4','amiron','e700','h1i'].includes(h.headphoneId));
const fmt=x=>x.toFixed(2),key=i=>String.fromCharCode(65+i),color=i=>['#91f3d5','#ffc07e','#baa7ff','#82c8ff','#ff9ab9','#eef18e','#ffa28a','#9bdeff','#d9e8a1'][i];
const title=m=>products.get(m.headphoneId).displayName+(['falcon','mp','kadenz','x3'].includes(m.headphoneId)?' · '+m.mode:'');
const choices=all.filter(m=>m.headphoneId!=='x3'||m.mode==='丹拿特调').sort((a,b)=>title(a).localeCompare(title(b),'en',{sensitivity:'base',numeric:true})||a.source.localeCompare(b.source));
const defaultIds=['alba','mp','m4','amiron'].map((id,i)=>all.find(m=>m.headphoneId===id&&(i!==1||m.mode==='金管')).measurementId);
let ids=defaultIds,draft=[],profiles=[],order=[],active=-1,hidden=false,match=true,job=0,pending=0,prior=new Map();
const worn=()=>wearing($('wear').value,$('mode').value);
let revealed=false;
const selected=()=>order[active],pro=()=>$('pro').checked;
function button(id,text,fn,on=false,ink=''){
 const x=document.createElement('button');x.textContent=text;x.onclick=fn;
 x.setAttribute('aria-pressed',String(on));if(ink)x.style.color=ink;$(id).append(x);return x;
}
function row(id,code,text,sub,fn,on,ink){
 const b=button(id,'',fn,on,ink),tag=document.createElement('b'),s=document.createElement('span'),small=document.createElement('small');
 tag.textContent=code;s.textContent=text;small.textContent=sub;s.append(small);b.append(tag,s);return b;
}
const modes={x3:all.find(m=>m.headphoneId==='x3'&&m.mode==='丹拿特调').measurementId,
 alba:all.find(m=>m.headphoneId==='alba'&&m.sourceId==='ag').measurementId,
 amiron:all.find(m=>m.headphoneId==='amiron'&&m.sourceId==='hms').measurementId,
 m4:all.find(m=>m.headphoneId==='m4'&&m.sourceId==='bk').measurementId};
function persist(){
 try{localStorage.setItem('timbre-local-222',JSON.stringify([$('wear').value,modes,ids,match]))}catch{}
}
function redrawModes(){
 const h=$('wear').value,mode=$('mode');
 mode.replaceChildren();
 mode.setAttribute('aria-label',h==='m4'?'Momentum 4 测量来源':h==='alba'?'Meze Alba 测量来源':h==='amiron'?'Amiron 测量来源':'X3 调音模式');
 for(const m of all.filter(r=>r.headphoneId===h)){
  const label=h==='m4'?(m.sourceId==='bk'?'RTINGS · 5128':m.source):h==='alba'?m.source:m.mode;
  mode.add(new Option(label,m.measurementId));
 }
 if(modes[h])mode.value=modes[h];
 mode.hidden=mode.length<2;
}
for(const h of wearable)$('wear').add(new Option(h.displayName,h.headphoneId));
try{
 const [h,saved,a,v]=JSON.parse(localStorage.getItem('timbre-local-222')||localStorage.getItem('timbre-local-22'));
 if(wearable.some(p=>p.headphoneId===h)&&a.length<=8&&a.every(k=>choices.some(m=>m.measurementId===k))){
  $('wear').value=h;ids=a;match=v;
  for(const id of Object.keys(modes)){
   const k=typeof saved==='string'?saved:saved[id];
   if(records.get(k)?.headphoneId===id)modes[id]=k;
  }
 }
}catch{}
redrawModes();
put('rate',(ctx.sampleRate/1000)+' kHz · 本地处理');
function dialog(){
 const q=$('query').value.toLowerCase().trim();
 $('choices').replaceChildren();
 for(const m of choices){
  const id=m.measurementId,on=draft.includes(id),a=worn(),info=classify(a,m);
  const alias={falcon:'达音科 隼u 隼ultra 隼 隼 ultra',mp:'海帝思',m4:'森海塞尔 馒头',m5:'森海塞尔 馒头',amiron:'拜雅 阿米罗 铜版',kadenz:'水月雨 终章'};
  if(!(title(m)+' '+m.source+' '+m.rig+' '+(alias[m.headphoneId]||'')).toLowerCase().includes(q))continue;
  const b=row('choices',on?'✓':'+',title(m),m.source,()=>{
   draft=on?draft.filter(k=>k!==id):draft.concat(id);dialog();
  },on);
  b.disabled=!info.allowed||(!on&&draft.length>=8);
 }
 put('save','完成 · '+draft.length+'/8');$('save').disabled=!worn();$('clear').disabled=!worn();
}
$('choose').onclick=()=>{draft=ids.slice();$('query').value='';dialog();$('picker').showModal()};
$('query').oninput=dialog;$('cancel').onclick=()=>$('picker').close();
$('clear').onclick=()=>{draft=[];dialog()};
$('save').onclick=()=>{ids=draft.slice();$('picker').close();refresh()};
function table(id,names,rows){
 const t=document.createElement('table');
 for(const r of [names].concat(rows)){const tr=t.insertRow();for(const k of r)tr.insertCell().textContent=k}
 $(id).replaceChildren(t);
}
function debug(p){
 $('debug').hidden=!pro()||!p||hidden;
 $('technical').hidden=$('debug').hidden;if($('debug').hidden)return;
 $('stats').replaceChildren();
 for(const [label,val] of [['总 RMSE',p.metrics[0].total],['拟合 RMSE',p.metrics[0].fit],['核心拟合',p.metrics[1].fit],['前级',player.db]]){
  const d=document.createElement('div'),l=document.createElement('small'),v=document.createElement('strong');
  l.textContent=label+' · dB';v.textContent=fmt(val);d.append(l,v);$('stats').append(d);
 }
 table('metrics',['Hz','总误差','拟合','约束','峰差'],p.metrics.map(m=>[m.l+'–'+m.h,fmt(m.total),fmt(m.fit),fmt(m.constraint),fmt(m.peak)]));
 table('filters',['类型','Hz','Q','增益 dB'],p.ps.map(q=>[q.type,fmt(q.f),q.type==='peaking'?fmt(q.q):'固定',fmt(q.g)]));
 const s=document.createElement('p');s.textContent='合成峰值 '+fmt(p.peak)+' / '+fmt(p.cut)+' dB · 中频残差 '+p.mid.toFixed(4)+' dB · 对齐偏置 '+fmt(p.offset)+' dB · 匹配 '+fmt(p.match)+' dB';
 $('filters').prepend(s);
 const m=records.get(p.id);
 put('parameters',p.info.label.replace(/[①②③④]/g,'').trim()+' · '+(match?'前 15 秒内选取高能量 5 秒 RMS 匹配，最大 ±5 dB':'仅中频对齐')+' · 公共前级 '+fmt(player.db)+' dB · '+m.rig+'。'+m.limitations);
}
const edges=[20,60,200,500,2000,6000,10000,20000];
const bands=$('bands');
bands.style.gridTemplateColumns=edges.slice(1).map((f,i)=>Math.log(f/edges[i])+'fr').join(' ');
for(const labels of [
 ['极低频','低频','中低频','中频','中高频','高频','超高频'],
 ['大鼓·极低频','贝斯·男低音','人声厚度','人声·乐器核心','咬字·清晰度','齿音·亮感','镲片·空气感']
])labels.forEach((label,i)=>{
 const cell=document.createElement('span');
 cell.textContent=label;
 cell.title=edges[i]+'–'+edges[i+1]+' Hz · '+label;
 bands.append(cell);
});
function chart(){
 const c=$('chart');if(!c.clientWidth||hidden||!order.length)return spectrum.clear();
 const w=c.clientWidth,h=c.clientHeight,d=Math.min(devicePixelRatio||1,3),p=selected();
 c.width=w*d;c.height=h*d;const layer=()=>Object.assign(document.createElement('canvas'),{width:c.width,height:c.height});
 const grid=layer(),lines=layer();
 let g=grid.getContext('2d');g.scale(d,d);
 const series=pro()&&p?[[p.theoretical,'#b6c4d4',[5,4],'理论'],[p.safe,'#ffc174',[3,3],'工程'],[p.actual,color(active),[],'实际']]:order.map((q,i)=>[q?q.actual:new Float64Array(V.length),color(i),[],key(i)]);
 let top=9,bot=-15;
 if(!$('zoom').checked)for(const [a] of series)for(const v of a){top=Math.max(top,Math.ceil(v/3)*3);bot=Math.min(bot,Math.floor(v/3)*3)}
 const show=$('spectrum').checked,right=show?32:17;
 bands.style.marginRight=right+'px';
 $('powerKey').hidden=!show;
 const eqVisible=$('eqVisible').checked;
 $('eqKey').hidden=$('legend').hidden=$('probe').hidden=!eqVisible;
 const X=f=>32+Math.log10(f/20)/3*(w-32-right),Y=v=>8+(top-v)/(top-bot)*(h-32);
 g.fillStyle='#203448';g.fillRect(X(6000),8,X(20000)-X(6000),h-32);
 g.fillStyle='#193338';g.fillRect(X(500),8,X(2000)-X(500),h-32);
 // Static grid only. Share the band strip's edges and the chart's log scale.
 g.save();
 g.lineWidth=1;
 for(const [frequencies,ink] of [
  [[40,100,1000,4000,16000],'rgba(142,172,191,.16)'],
  [edges,'rgba(142,172,191,.35)']
 ]){
  g.strokeStyle=ink;
  g.beginPath();
  for(const f of frequencies){
   const x=X(f);
   g.moveTo(x,8);
   g.lineTo(x,h-24);
  }
  g.stroke();
 }
 g.restore();
 g.font='11px system-ui';g.fillStyle='#acc2d4';
 const tick=3*Math.ceil((top-bot)/24);
 for(let v=Math.ceil(bot/tick)*tick;v<=top;v+=tick){
  if(eqVisible)g.fillText(String(v),3,Y(v)+4);
  g.strokeStyle=v?'#314354':'#8eacbf';g.beginPath();g.moveTo(32,Y(v));g.lineTo(w-right,Y(v));g.stroke()
 }
 if(show)spectrum.axis(g,w,h);
 g.textAlign='center';
 const ticks=[20,40,60,100,200,500,1000,2000,4000,6000,10000,16000,20000];
 const occupied=[];
 for(const f of [20,20000,1000,100,6000,500,2000,60,200,10000,4000,40,16000]){
  const label=f>=1000?f/1000+'k':String(f);
  const x=X(f),size=g.measureText(label).width/2;
  if(occupied.some(([u,r])=>Math.abs(x-u)<r+size+4))continue;
  occupied.push([x,size]);
  g.fillText(label,x,h-6);
 }
 g.strokeStyle='#506579';g.lineWidth=.8;g.beginPath();
 for(const f of ticks){g.moveTo(X(f),h-24);g.lineTo(X(f),h-20)}
 g.stroke();
 $('legend').replaceChildren();
 g=lines.getContext('2d');g.scale(d,d);
 g.save();g.beginPath();g.rect(X(20),8,X(20000)-X(20),h-32);g.clip();
 if(eqVisible)series.forEach(([a,col,dash,label],i)=>{
  g.strokeStyle=col;g.setLineDash(dash);g.lineWidth=pro()&&p?i===2?2.3:1.5:i===active?2.5:1.4;
  g.globalAlpha=pro()&&p||i===active?.98:.58;g.beginPath();V.forEach((f,j)=>g.lineTo(X(f),Y(a[j])));g.stroke();
  const el=document.createElement('span');el.style.color=col;el.textContent=(dash.length?'┄ ':'━ ')+label;$('legend').append(el);
 });
 g.restore();spectrum.layers(grid,lines,X,h,d,order,p,color);put('probe',$('zoom').checked?'超出范围的曲线已裁切，触摸查看原值':'横轴 Hz · 纵轴 dB · 触摸读数');
 if(!eqVisible){c.onpointermove=c.onpointerdown=null;return}
 c.onpointermove=c.onpointerdown=e=>{
  const i=Math.min(V.length-1,Math.max(0,Math.round((e.clientX-c.getBoundingClientRect().left-32)/(w-32-right)*(V.length-1))));
  put('probe',Math.round(V[i])+' Hz · '+series.map(([a,col,dash,label])=>label+' '+fmt(a[i])).join(' / ')+' dB');
 };
}
function choose(i){
 if(i>=order.length||(i<0&&(hidden||revealed)))return;
 active=i;const p=selected();player.select(profiles.indexOf(p));$('tabs').replaceChildren();$('list').replaceChildren();
 $('panel').hidden=hidden||!order.length;$('pro').parentElement.hidden=$('panel').hidden;
 $('list').hidden=hidden;
 if(!hidden&&!revealed)button('tabs','原音',()=>choose(-1),i===-1,'#fff');
 order.forEach((q,j)=>{
  button('tabs',key(j),()=>choose(j),i===j,hidden?'#fff':color(j));
  if(!hidden){
   const m=q?records.get(q.id):null;
   row('list',key(j),m?title(m):'原音',m?m.source:'',()=>choose(j),i===j,color(j));
  }
 });
 if(p&&!hidden){const a=worn(),b=records.get(p.id);data.simulations[0]={wearingMeasurementId:p.wear,targetMeasurementId:p.id,wearingTargetId:a.targetId,destinationTargetId:b.targetId,normalizationMode:p.info.cross?'CROSS':'DIRECT',confidenceLevel:p.info.level,sampleRate:p.rate,filterDefinitions:p.ps,preampDb:player.db,metrics:p.metrics,algorithmVersion:data.version,simulationStatus:'READY'};}else data.simulations.length=0;
 put('current',hidden?'盲听 '+key(i):p?title(records.get(p.id)):'原音');
 put('confidence',hidden?'':p?records.get(p.id).source:'');
 $('blind').disabled=!profiles.length;put('blind',hidden?'揭晓型号':'随机盲听');$('choose').disabled=hidden;
 $('match').disabled=!profiles.length||hidden;put('match',match?'✓ 电平匹配':'电平未匹配');
 debug(p);chart();
}
$('eqVisible').onchange=chart;$('spectrum').onchange=chart;$('zoom').onchange=chart;$('pro').onchange=chartAndDebug;
function chartAndDebug(){debug(selected());chart()}
window.addEventListener('resize',chart);
$('blind').onclick=()=>{
 if(hidden){hidden=false;revealed=true;choose(active);return}
 order=profiles.concat(null);
 for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
 hidden=true;revealed=false;choose(0)
};
function playLabel(){put('play',player.src?'Ⅱ 暂停':'▶ 播放')}
function fail(e){put('status',e.message||String(e));playLabel()}
async function refresh(){
 const began=performance.now(),ticket=++job,a=worn(),resume=Boolean(player.src);
 player.reset();profiles=[];order=[];hidden=false;revealed=false;persist();choose(-1);
 $('mode').hidden=$('mode').length<2;
 put('hint',a.estimated?'使用平均基准估算':['m4','amiron'].includes(a.headphoneId)?'请关闭自定义 EQ 和个性化音效':a.headphoneId==='alba'?'有线直推 · 请关闭系统 EQ 和音效':'请同步耳机原厂 EQ，关闭个性化音效');
 $('play').disabled=true;$('choose').disabled=true;playLabel();put('status',a?'正在拟合并检查音频峰值…':'正在准备原音');
 try{
  const next=[];
  if(a)for(const id of ids){
   await new Promise(r=>setTimeout(r,0));if(job!==ticket)return;
   const k=a.measurementId+'|'+id;
   if(!prior.has(k))prior.set(k,fit(ctx,a,records.get(id)));
   next.push(prior.get(k));
  }
  if(!await player.prepare(next,match)||job!==ticket)return;
  profiles=next;order=profiles.slice();choose(order.length?0:-1);
  put('status','');
  put('audioInfo',player.fallback?'已启用兼容保护':'');
  document.body.dataset.prepareMs=(performance.now()-began).toFixed(1);
  if(resume)player.play();
 }catch(e){if(ticket===job){player.reset();profiles=[];order=[];choose(-1);fail(e)}}
 finally{if(ticket===job){$('play').disabled=!player.ready;$('choose').disabled=false;playLabel()}}
}
$('wear').onchange=()=>{redrawModes();refresh()};
$('mode').onchange=()=>{modes[$('wear').value]=$('mode').value;refresh()};
$('match').onclick=()=>{match=!match;refresh()};
$('play').onclick=async()=>{try{await ctx.resume();if(player.src)player.stop();else player.play();playLabel()}catch(e){fail(e)}};
$('seek').oninput=()=>{const playing=Boolean(player.src);player.stop();player.pos=Number($('seek').value);if(playing)player.play()};
const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
setInterval(()=>{if(!player.buf)return;const t=player.tell();$('seek').value=t;put('time',clock(t)+' / '+clock(player.buf.duration))},180);
function use(buf,name){
 player.stop();player.pos=0;player.buf=buf;
 for(const p of prior.values())p.sound=null;
 put('filename',$('demo').selectedIndex<0?name:'使用内置音源');
 put('track',$('demo').selectedIndex<0?'本地音乐':name);$('seek').max=buf.duration;return refresh();
}
$('demo').onchange=()=>{pending++;if($('demo').selectedIndex>=0)use(demo(ctx,$('demo').selectedIndex),'内置 · '+$('demo').value)};
$('browse').onclick=()=>$('file').click();
$('file').onchange=async()=>{
 const file=$('file').files[0];if(!file)return;
 $('file').value='';const started=performance.now(),id=++pending;put('audioInfo','正在本地解码…');
 try{const buf=await ctx.decodeAudioData(await file.arrayBuffer());if(id===pending){$('demo').selectedIndex=-1;await use(buf,file.name);if(id===pending)document.body.dataset.fileMs=(performance.now()-started).toFixed(1)}}
 catch{if(id===pending)put('audioInfo','无法解码。请使用浏览器支持的无加密音频。')}
};
document.onkeydown=e=>{
 if($('picker').open||['SELECT','INPUT'].includes(e.target.tagName)||e.altKey||e.ctrlKey||e.metaKey)return;
 if(e.key==='0'&&!hidden)choose(revealed?order.indexOf(null):-1);else if(/^[A-Za-z]$/.test(e.key))choose(e.key.toUpperCase().charCodeAt(0)-65)
};
$('demo').onchange();

