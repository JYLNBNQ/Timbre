// js/app.js
import {data} from './data.js';
import {records,products,V,fit,classify} from './dsp.js';
import {Player,demo} from './audio.js';
const $=id=>document.getElementById(id), put=(id,text)=>$(id).textContent=text;
const ctx=new AudioContext(),player=new Player(ctx,s=>put('audioInfo',s));
const all=Array.from(records.values()),wearable=Array.from(products.values()).filter(h=>['x3','e700','h1i'].includes(h.headphoneId));
const fmt=x=>x.toFixed(2),key=i=>String.fromCharCode(65+i),color=i=>['#91f3d5','#ffc07e','#baa7ff','#82c8ff','#ff9ab9','#eef18e','#ffa28a','#9bdeff'][i];
const title=m=>products.get(m.headphoneId).displayName+(m.mode==='原配'||m.mode==='标准测量'?'':' · '+m.mode);
const defaultIds=['alba','mp','m4','amiron'].map((id,i)=>all.find(m=>m.headphoneId===id&&(i!==1||m.mode==='金管')).measurementId);
let ids=defaultIds,draft=[],profiles=[],order=[],active=-1,hidden=false,match=true,job=0,pending=0,prior=new Map();
const worn=()=>products.get($('wear').value).simulationAvailable?records.get($('mode').value):null;
const selected=()=>order[active],pro=()=>$('pro').checked;
function button(id,text,fn,on=false,ink=''){
 const x=document.createElement('button');x.textContent=text;x.onclick=fn;
 x.setAttribute('aria-pressed',String(on));if(ink)x.style.color=ink;$(id).append(x);return x;
}
function row(id,code,text,sub,fn,on,ink){
 const b=button(id,'',fn,on,ink),tag=document.createElement('b'),s=document.createElement('span'),small=document.createElement('small');
 tag.textContent=code;s.textContent=text;small.textContent=sub;s.append(small);b.append(tag,s);return b;
}
function persist(){try{localStorage.setItem('timbre-local-22',JSON.stringify([$('wear').value,$('mode').value,ids,match]))}catch{}}
for(const h of wearable)$('wear').add(new Option(h.displayName,h.headphoneId));
for(const m of all.filter(m=>m.headphoneId==='x3'))$('mode').add(new Option(m.mode,m.measurementId));
$('mode').selectedIndex=4;
try{
 const [h,m,a,v]=JSON.parse(localStorage.getItem('timbre-local-22'));
 if(wearable.some(p=>p.headphoneId===h)&&records.get(m)?.headphoneId==='x3'&&a.length<=8&&a.every(k=>records.has(k))){
  $('wear').value=h;$('mode').value=m;ids=a;match=v;
 }
}catch{}
put('rate',(ctx.sampleRate/1000)+' kHz · 本地处理');
function dialog(){
 const q=$('query').value.toLowerCase().trim();
 $('choices').replaceChildren();
 for(const m of all){
  const id=m.measurementId,on=draft.includes(id),a=worn(),info=classify(a,m);
  const alias={mp:'海帝思',m4:'森海塞尔 馒头',m5:'森海塞尔 馒头',amiron:'拜雅 阿米罗 铜版',kadenz:'水月雨 终章'};
  if(!(title(m)+' '+m.source+' '+m.rig+' '+(alias[m.headphoneId]||'')).toLowerCase().includes(q))continue;
  const b=row('choices',on?'✓':'+',title(m),m.source+' · '+m.rig+' · '+info.label,()=>{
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
function showSource(m){
 const src=data.sources.find(s=>s.sourceId===m.sourceId),t=data.targets.find(v=>v.targetId===m.targetId);
 const a=document.createElement('p');
 a.textContent=title(m)+' · '+m.source+' / '+m.rig+' · '+m.extractionMethod+' · '+m.originalSmoothing+' · Target '+t.targetName+'。'+m.limitations+' ';
 const links=[['来源',src.originalUrl],['设备',src.rigReference],['参考线',t.references[0].url]];
 m.rawFiles.forEach((r,i)=>links.push(['原文件 '+(i+1),r.url]));
 for(const [name,url] of links){const x=document.createElement('a');x.textContent=name+' ';x.href=url;x.target='_blank';x.rel='noopener';a.append(x)}
 $('refs').append(a);
}
function table(id,names,rows){
 const t=document.createElement('table');
 for(const r of [names].concat(rows)){const tr=t.insertRow();for(const k of r)tr.insertCell().textContent=k}
 $(id).replaceChildren(t);
}
function debug(p){
 $('debug').hidden=!pro()||!p||hidden;
 if($('debug').hidden)return;
 $('stats').replaceChildren();
 for(const [label,val] of [['总 RMSE',p.metrics[0].total],['拟合 RMSE',p.metrics[0].fit],['核心拟合',p.metrics[1].fit],['前级',player.db]]){
  const d=document.createElement('div'),l=document.createElement('small'),v=document.createElement('strong');
  l.textContent=label+' · dB';v.textContent=fmt(val);d.append(l,v);$('stats').append(d);
 }
 table('metrics',['Hz','总误差','拟合','约束','峰差'],p.metrics.map(m=>[m.l+'–'+m.h,fmt(m.total),fmt(m.fit),fmt(m.constraint),fmt(m.peak)]));
 table('filters',['类型','Hz','Q','增益 dB'],p.ps.map(q=>[q.type,fmt(q.f),q.type==='peaking'?fmt(q.q):'固定',fmt(q.g)]));
 const s=document.createElement('p');s.textContent='合成峰值 '+fmt(p.peak)+' / '+fmt(p.cut)+' dB · 中频残差 '+p.mid.toFixed(4)+' dB · 对齐偏置 '+fmt(p.offset)+' dB · 匹配 '+fmt(p.match)+' dB';
 $('filters').prepend(s);$('refs').replaceChildren();showSource(worn());showSource(records.get(p.id));
}
function chart(){
 const c=$('chart');if(!c.clientWidth||hidden||!order.length)return;
 const w=c.clientWidth,h=c.clientHeight,d=Math.min(devicePixelRatio||1,3),p=selected();
 c.width=w*d;c.height=h*d;const g=c.getContext('2d');g.scale(d,d);
 const series=pro()&&p?[[p.theoretical,'#b6c4d4',[5,4],'理论'],[p.safe,'#ffc174',[3,3],'工程'],[p.actual,color(active),[],'实际']]:order.map((q,i)=>[q.actual,color(i),[],key(i)]);
 let top=9,bot=-15;
 if(!$('zoom').checked)for(const [a] of series)for(const v of a){top=Math.max(top,Math.ceil(v/3)*3);bot=Math.min(bot,Math.floor(v/3)*3)}
 const X=f=>32+Math.log10(f/20)/3*(w-49),Y=v=>8+(top-v)/(top-bot)*(h-32);
 g.fillStyle='#203448';g.fillRect(X(6000),8,X(20000)-X(6000),h-32);
 g.fillStyle='#193338';g.fillRect(X(500),8,X(2000)-X(500),h-32);
 g.font='11px system-ui';g.fillStyle='#acc2d4';
 const tick=3*Math.ceil((top-bot)/24);
 for(let v=Math.ceil(bot/tick)*tick;v<=top;v+=tick){
  g.fillText(String(v),3,Y(v)+4);g.strokeStyle=v?'#314354':'#8eacbf';g.beginPath();g.moveTo(32,Y(v));g.lineTo(w-17,Y(v));g.stroke()
 }
 g.textAlign='center';
 for(const f of [20,100,500,2000,6000,20000])g.fillText(f>=1000?f/1000+'k':String(f),X(f),h-6);
 $('legend').replaceChildren();
 g.save();g.beginPath();g.rect(X(20),8,X(20000)-X(20),h-32);g.clip();
 series.forEach(([a,col,dash,label],i)=>{
  g.strokeStyle=col;g.setLineDash(dash);g.lineWidth=pro()&&p?i===2?2.3:1.5:i===active?2.5:1.4;
  g.globalAlpha=pro()&&p||i===active?.98:.58;g.beginPath();V.forEach((f,j)=>g.lineTo(X(f),Y(a[j])));g.stroke();
  const el=document.createElement('span');el.style.color=col;el.textContent=(dash.length?'┄ ':'━ ')+label;$('legend').append(el);
 });
 g.restore();put('probe',$('zoom').checked?'超出范围的曲线已裁切，触摸查看原值':'横轴 Hz · 纵轴 dB · 触摸读数');
 c.onpointermove=c.onpointerdown=e=>{
  const i=Math.min(V.length-1,Math.max(0,Math.round((e.clientX-c.getBoundingClientRect().left-32)/(w-49)*(V.length-1))));
  put('probe',Math.round(V[i])+' Hz · '+series.map(([a,col,dash,label])=>label+' '+fmt(a[i])).join(' / ')+' dB');
 };
}
function choose(i){
 if(i>=order.length)return;
 active=i;const p=selected();player.select(profiles.indexOf(p));$('tabs').replaceChildren();$('list').replaceChildren();
 $('panel').hidden=hidden||!order.length;$('pro').parentElement.hidden=$('panel').hidden;
 $('list').hidden=hidden;
 button('tabs','原音',()=>choose(-1),i===-1,'#fff');
 order.forEach((q,j)=>{
  button('tabs',key(j),()=>choose(j),i===j,hidden?'#fff':color(j));
  const m=records.get(q.id);
  if(!hidden)row('list',key(j),title(m),m.source+' · '+q.info.label,()=>choose(j),i===j,color(j));
 });
 if(p&&!hidden){const a=worn(),b=records.get(p.id);data.simulations[0]={wearingMeasurementId:p.wear,targetMeasurementId:p.id,wearingTargetId:a.targetId,destinationTargetId:b.targetId,normalizationMode:p.info.cross?'CROSS':'DIRECT',confidenceLevel:p.info.level,sampleRate:p.rate,filterDefinitions:p.ps,preampDb:player.db,metrics:p.metrics,algorithmVersion:data.version,simulationStatus:'READY'};}else data.simulations.length=0;
 put('current',!p?'原音 · 无模拟 EQ':hidden?'盲听 '+key(i):title(records.get(p.id)));
 put('confidence',hidden?'试听顺序已打乱':p?p.info.label+(p.info.cross?' · 参考标准有差异':'')+(p.metrics[1].fit>.5?' · 核心拟合偏差较大':'')+(p.metrics[0].fit>1?' · 全频拟合偏差较大':''):'公共前级仍生效');
 $('blind').disabled=order.length<2;put('blind',hidden?'揭晓型号':'随机盲听');$('choose').disabled=hidden;
 $('match').disabled=!order.length||hidden;put('match',match?'✓ 电平匹配':'电平未匹配');
 debug(p);chart();
}
$('zoom').onchange=chart;$('pro').onchange=chartAndDebug;
function chartAndDebug(){debug(selected());chart()}
window.addEventListener('resize',chart);
$('blind').onclick=()=>{
 if(!hidden)for(let i=order.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[order[i],order[j]]=[order[j],order[i]]}
 hidden=!hidden;choose(hidden?0:active)
};
function playLabel(){put('play',player.src?'Ⅱ 暂停':'▶ 播放')}
function fail(e){put('status',e.message||String(e));playLabel()}
async function refresh(){
 const ticket=++job,a=worn(),resume=Boolean(player.src);
 player.reset();profiles=[];order=[];hidden=false;persist();choose(-1);
 $('mode').hidden=!a;$('hint').className=a?'':'warn';
 put('hint',a?'请同步耳机原厂 EQ · 测量 ANC 未注明，关闭个性化音效。':'④ 暂无实测曲线 / 不可校准 · 仅可播放原音');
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
  put('status',!a?'已清除所有模拟滤波器':(match?'前 25 秒 RMS 匹配 · 最大 ±5 dB':'仅中频对齐')+' · 公共前级 '+fmt(player.db)+' dB');
  put('audioInfo','全曲采样峰值已检查 · '+(player.fallback?'兼容保护模式':'应急峰值保护已就绪'));
  if(resume)player.play();
 }catch(e){if(ticket===job){player.reset();profiles=[];order=[];choose(-1);fail(e)}}
 finally{if(ticket===job){$('play').disabled=!player.ready;$('choose').disabled=false;playLabel()}}
}
$('wear').onchange=$('mode').onchange=refresh;
$('match').onclick=()=>{match=!match;refresh()};
$('play').onclick=async()=>{try{await ctx.resume();if(player.src)player.stop();else player.play();playLabel()}catch(e){fail(e)}};
$('seek').oninput=()=>{const playing=Boolean(player.src);player.stop();player.pos=Number($('seek').value);if(playing)player.play()};
const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
setInterval(()=>{if(!player.buf)return;const t=player.tell();$('seek').value=t;put('time',clock(t)+' / '+clock(player.buf.duration))},180);
function use(buf,name){
 player.stop();player.pos=0;player.buf=buf;prior.clear();put('track',name);$('seek').max=buf.duration;refresh();
}
$('demo').onchange=()=>{pending++;if($('demo').selectedIndex>=0)use(demo(ctx,$('demo').selectedIndex),'内置 · '+$('demo').value)};
$('file').onchange=async()=>{
 const file=$('file').files[0];if(!file)return;
 $('file').value='';const id=++pending;put('audioInfo','正在本地解码…');
 try{const buf=await ctx.decodeAudioData(await file.arrayBuffer());if(id===pending){$('demo').selectedIndex=-1;use(buf,file.name)}}
 catch{if(id===pending)put('audioInfo','无法解码。请使用浏览器支持的无加密音频。')}
};
document.onkeydown=e=>{
 if($('picker').open||['SELECT','INPUT'].includes(e.target.tagName)||e.altKey||e.ctrlKey||e.metaKey)return;
 if(e.key==='0')choose(-1);else if(/^[A-Za-z]$/.test(e.key))choose(e.key.toUpperCase().charCodeAt(0)-65)
};
$('demo').onchange();
