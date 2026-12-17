// js/app.js
import {data} from './data.js';
import {wearing,records,products,V,fit,classify} from './dsp.js';
import {Player} from './audio.js';
import {loadLibrary,categories,recommend,warmMatches} from './library.js';
import {signals,edges,phaseLabel} from './signals.js';
import {Spectrum} from './spectrum.js';

const $=id=>document.getElementById(id),put=(id,text)=>$(id).textContent=text;
const ctx=new AudioContext(),player=new Player(ctx,s=>put('audioInfo',s));
const spectrum=new Spectrum(player,$('chart'),$('spectrum'));

// Keep all original measurement records in data.js for DSP validation.
// Restrict X3 to its Dynaudio tuning in both wearing and target selectors.
const all=Array.from(records.values()).filter(m=>m.headphoneId!=='x3'||m.mode==='丹拿特调');

const compare=new Intl.Collator('en',{sensitivity:'base',numeric:true}).compare;

const wearable=Array.from(products.values())
 .filter(h=>h.calibrationAvailable||h.estimateOnly)
 .sort((a,b)=>compare(a.displayName,b.displayName));

const configs=new Map(data.configurations.map(c=>[c.configurationId,c]));
const groups=new Map();

for(const m of all){
 if(!groups.has(m.headphoneId))groups.set(m.headphoneId,[]);
 groups.get(m.headphoneId).push(m);
}

const measurements=id=>groups.get(id)||[];
const multiMode=id=>new Set(measurements(id).map(m=>m.mode)).size>1;
const sourceLabel=m=>m.sourceId==='bk'?'RTINGS · 5128':m.source;

const fmt=x=>x.toFixed(2);
const key=i=>String.fromCharCode(65+i);
const color=i=>[
 '#91f3d5','#ffc07e','#baa7ff','#82c8ff','#ff9ab9',
 '#eef18e','#ffa28a','#9bdeff','#d9e8a1'
][i];

// Single-record tuning names that should remain visible in product titles.
const tuningModes=new Set([
 '丹拿特调',
 '红管',
 '金管',
 '银管',
 '蓝管',
 'B 管'
]);

function title(m){
 const name=products.get(m.headphoneId).displayName;

 // Multiple modes measured by the same source represent selectable tunings.
 // Measurement notes from separate sources stay out of the main title.
 const show=tuningModes.has(m.mode)||measurements(m.headphoneId).some(
  other=>other.sourceId===m.sourceId&&other.mode!==m.mode
 );

 return show&&m.mode?name+' · '+m.mode:name;
}

const choices=all.filter(m=>products.get(m.headphoneId)?.simulationAvailable)
 .sort((a,b)=>compare(title(a),title(b))||compare(a.source,b.source));

const targetIds=new Set(choices.map(m=>m.measurementId));

// Preserve the initial comparison group without restricting available targets.
const defaultIds=['alba','mp','m4','amiron'].map(id=>{
 const list=measurements(id);
 return (id==='mp'&&list.find(m=>m.mode==='金管')||list[0])?.measurementId;
}).filter(id=>targetIds.has(id));

let ids=defaultIds,draft=[],profiles=[],order=[],active=-1;
let hidden=false,match=true,prior=new Map();

const worn=()=>wearing($('wear').value,$('mode').value);

let revealed=false,blindPeak=false,tracks=[],category='',signalMatch=false;

const byId=id=>tracks.find(t=>t.id===id);
const diagnostic=()=>player.mode==='signal';
const wantsMatch=t=>t.category==='T'?signalMatch:match;
const selected=()=>order[active],pro=()=>$('pro').checked;

function button(id,text,fn,on=false,ink=''){
 const x=document.createElement('button');
 x.textContent=text;
 x.onclick=fn;
 x.setAttribute('aria-pressed',String(on));
 if(ink)x.style.color=ink;
 $(id).append(x);
 return x;
}

function row(id,code,text,sub,fn,on,ink){
 const b=button(id,'',fn,on,ink);
 const tag=document.createElement('b');
 const s=document.createElement('span');
 const small=document.createElement('small');

 tag.textContent=code;
 s.textContent=text;
 small.textContent=sub;

 s.append(small);
 b.append(tag,s);

 return b;
}

// Optional preferences for existing products.
// New products use their first available measurement.
const preferred=new Map([
 ['x3',m=>m.mode==='丹拿特调'],
 ['alba',m=>m.sourceId==='ag'],
 ['m4',m=>m.sourceId==='bk'],
 ['amiron',m=>m.sourceId==='hms']
]);

const modes=Object.create(null);

for(const h of wearable){
 const id=h.headphoneId;
 const list=measurements(id);
 const pref=preferred.get(id);

 modes[id]=(pref&&list.find(pref)||list[0])?.measurementId??null;
}

function persist(){
 try{
  localStorage.setItem(
   'timbre-local-222',
   JSON.stringify([$('wear').value,modes,ids,match])
  );
 }catch{}
}

function redrawModes(){
 const id=$('wear').value;
 const mode=$('mode');
 const list=measurements(id);

 const varied=multiMode(id);
 const sources=new Set(list.map(sourceLabel)).size>1;

 const label=!varied?'测量来源':sources?'调音模式与测量来源':'调音模式';

 mode.replaceChildren();

 mode.setAttribute(
  'aria-label',
  (products.get(id)?.displayName||'耳机')+' '+label
 );

 for(const m of list){
  const text=!varied
   ?sourceLabel(m)
   :sources
    ?m.mode+' · '+sourceLabel(m)
    :m.mode;

  mode.add(new Option(text,m.measurementId));
 }

 if(modes[id])mode.value=modes[id];

 mode.hidden=list.length<2;
}

// Group all eligible wearing products by form factor.
for(const [label,iem] of [
 ['入耳式 · IEM',true],
 ['头戴式 · Over-Ear',false]
]){
 const group=document.createElement('optgroup');
 group.label=label;

 for(const h of wearable){
  if((h.formFactor==='IEM')===iem){
   group.append(new Option(h.displayName,h.headphoneId));
  }
 }

 if(group.children.length)$('wear').append(group);
}

if(Object.hasOwn(modes,'x3'))$('wear').value='x3';

// Restore both current and legacy preference formats.
// Validate against the filtered UI records to reject retired X3 modes.
for(const storageKey of ['timbre-local-222','timbre-local-22']){
 try{
  const state=JSON.parse(localStorage.getItem(storageKey));

  if(!Array.isArray(state))continue;

  const [h,saved,a,v]=state;

  if(Object.hasOwn(modes,h))$('wear').value=h;

  for(const id of Object.keys(modes)){
   const k=typeof saved==='string'?saved:saved?.[id];

   if(all.some(m=>m.measurementId===k&&m.headphoneId===id)){
    modes[id]=k;
   }
  }

  if(Array.isArray(a)){
   ids=Array.from(new Set(a.filter(k=>targetIds.has(k)))).slice(0,8);
  }

  if(typeof v==='boolean')match=v;

  break;
 }catch{}
}

redrawModes();

put('rate',(ctx.sampleRate/1000)+' kHz · 本地处理');

// Search dictionaries supplement the aliases stored in the product database.
const brandAliases=new Map(Object.entries({
 oppo:'OPPO 欧珀',
 hidizs:'海帝思',
 moondrop:'水月雨',
 simgot:'兴戈',
 tanchjim:'天使吉米',
 beyerdynamic:'拜雅',
 akg:'爱科技',
 'audio-technica':'铁三角',
 shure:'舒尔',
 sony:'索尼',
 sennheiser:'森海塞尔',
 dunu:'达音科'
}));

const modelAliases=new Map(Object.entries({
 falcon:'隼u 隼ultra 隼 隼 ultra',
 m4:'馒头',
 m5:'馒头',
 amiron:'阿米罗 铜版',
 kadenz:'终章'
}));

const fold=s=>String(s).normalize('NFKC').toLowerCase();

const searchIndex=new Map(choices.map(m=>{
 const h=products.get(m.headphoneId);

 const fields=[
  title(m),
  h.brand,
  h.model,
  h.aliases,
  brandAliases.get(fold(h.brand)),
  modelAliases.get(h.headphoneId),
  m.mode,
  m.source,
  sourceLabel(m),
  m.rig,
  h.formFactor,
  h.formFactor==='IEM'?'入耳式':'头戴式 Over-Ear'
 ];

 const text=fold(fields.flat().filter(Boolean).join(' '));

 return [m,text+' '+text.replace(/\s+/g,'')];
}));

function dialog(){
 const terms=fold($('query').value).trim().split(/\s+/);
 const a=worn();

 $('choices').replaceChildren();

 for(const m of choices){
  if(!terms.every(term=>searchIndex.get(m).includes(term)))continue;

  const id=m.measurementId;
  const on=draft.includes(id);
  const info=classify(a,m);

  const b=row('choices',on?'✓':'+',title(m),m.source,()=>{
   draft=on?draft.filter(k=>k!==id):draft.concat(id);
   dialog();
  },on);

  b.disabled=!info.allowed||(!on&&draft.length>=8);
 }

 put('save','完成 · '+draft.length+'/8');

 $('save').disabled=!a;
 $('clear').disabled=!a;
}

$('choose').onclick=()=>{
 draft=ids.slice();
 $('query').value='';
 dialog();
 $('picker').showModal();
};

$('query').oninput=dialog;

$('cancel').onclick=()=>$('picker').close();

$('clear').onclick=()=>{
 draft=[];
 dialog();
};

$('save').onclick=()=>{
 ids=draft.slice();
 $('picker').close();
 refresh();
};

function table(id,names,rows){
 const t=document.createElement('table');

 for(const r of [names].concat(rows)){
  const tr=t.insertRow();

  for(const k of r)tr.insertCell().textContent=k;
 }

 $(id).replaceChildren(t);
}

function debug(p){
 $('debug').hidden=!pro()||!p||hidden;
 $('technical').hidden=$('debug').hidden;

 if($('debug').hidden)return;

 $('stats').replaceChildren();

 for(const [label,val] of [
  ['总 RMSE',p.metrics[0].total],
  ['拟合 RMSE',p.metrics[0].fit],
  ['核心拟合',p.metrics[1].fit],
  ['前级',player.db]
 ]){
  const d=document.createElement('div');
  const l=document.createElement('small');
  const v=document.createElement('strong');

  l.textContent=label+' · dB';
  v.textContent=fmt(val);

  d.append(l,v);
  $('stats').append(d);
 }

 table(
  'metrics',
  ['Hz','总误差','拟合','约束','峰差'],
  p.metrics.map(m=>[
   m.l+'–'+m.h,
   fmt(m.total),
   fmt(m.fit),
   fmt(m.constraint),
   fmt(m.peak)
  ])
 );

 table(
  'filters',
  ['类型','Hz','Q','增益 dB'],
  p.ps.map(q=>[
   q.type,
   fmt(q.f),
   q.type==='peaking'?fmt(q.q):'固定',
   fmt(q.g)
  ])
 );

 const s=document.createElement('p');

 s.textContent='合成峰值 '+fmt(p.peak)+' / '+fmt(p.cut)+
  ' dB · 中频残差 '+p.mid.toFixed(4)+
  ' dB · 对齐偏置 '+fmt(p.offset)+
  ' dB · 匹配 '+fmt(p.match)+' dB';

 $('filters').prepend(s);

 const m=records.get(p.id);

 put(
  'parameters',
  p.info.label.replace(/[①②③④]/g,'').trim()+' · '+
  (player.effectiveMatch
   ?player.track.vector
    ?'2049 点 Parseval RMS 匹配，最大 ±5 dB'
    :'前 15 秒内选取高能量 5 秒 RMS 匹配，最大 ±5 dB'
   :'仅中频对齐')+
  ' · 公共前级 '+fmt(player.db)+' dB · '+m.rig+'。'+m.limitations
 );
}

const bands=$('bands');

bands.style.gridTemplateColumns=edges.slice(1)
 .map((f,i)=>Math.log(f/edges[i])+'fr')
 .join(' ');

for(const labels of [
 ['极低频','低频','中低频','中频','中高频','高频','超高频'],
 ['大鼓·极低频','贝斯·男低音','人声厚度','人声·乐器核心','咬字·清晰度','齿音·亮感','镲片·空气感']
]){
 labels.forEach((label,i)=>{
  const cell=document.createElement('span');

  cell.textContent=label;
  cell.title=edges[i]+'–'+edges[i+1]+' Hz · '+label;

  bands.append(cell);
 });
}

function chart(){
 const c=$('chart');

 if(!c.clientWidth||hidden||!order.length)return spectrum.clear();

 const w=c.clientWidth;
 const h=c.clientHeight;
 const d=Math.min(devicePixelRatio||1,3);
 const p=selected();

 c.width=w*d;
 c.height=h*d;

 const layer=()=>Object.assign(
  document.createElement('canvas'),
  {width:c.width,height:c.height}
 );

 const grid=layer(),lines=layer();

 let g=grid.getContext('2d');

 g.scale(d,d);

 const series=pro()&&p
  ?[
   [p.theoretical,'#b6c4d4',[5,4],'理论'],
   [p.safe,'#ffc174',[3,3],'工程'],
   [p.actual,color(active),[],'实际']
  ]
  :order.map((q,i)=>[
   q?q.actual:new Float64Array(V.length),
   color(i),
   [],
   key(i)
  ]);

 let top=9,bot=-15;

 if(!$('zoom').checked){
  for(const [a] of series){
   for(const v of a){
    top=Math.max(top,Math.ceil(v/3)*3);
    bot=Math.min(bot,Math.floor(v/3)*3);
   }
  }
 }

 const show=$('spectrum').checked;
 const right=show?32:17;

 bands.style.marginRight=right+'px';

 $('powerKey').hidden=!show;

 const eqVisible=$('eqVisible').checked;

 $('eqKey').hidden=$('legend').hidden=$('probe').hidden=!eqVisible;

 const X=f=>32+Math.log10(f/20)/3*(w-32-right);
 const Y=v=>8+(top-v)/(top-bot)*(h-32);

 g.fillStyle='#203448';
 g.fillRect(X(6000),8,X(20000)-X(6000),h-32);

 g.fillStyle='#193338';
 g.fillRect(X(500),8,X(2000)-X(500),h-32);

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

 g.font='11px system-ui';
 g.fillStyle='#acc2d4';

 const tick=3*Math.ceil((top-bot)/24);

 for(let v=Math.ceil(bot/tick)*tick;v<=top;v+=tick){
  if(eqVisible)g.fillText(String(v),3,Y(v)+4);

  g.strokeStyle=v?'#314354':'#8eacbf';

  g.beginPath();
  g.moveTo(32,Y(v));
  g.lineTo(w-right,Y(v));
  g.stroke();
 }

 if(show)spectrum.axis(g,w,h);

 g.textAlign='center';

 const ticks=[
  20,40,60,100,200,500,1000,2000,4000,6000,10000,16000,20000
 ];

 const occupied=[];

 for(const f of [
  20,20000,1000,100,6000,500,2000,60,200,10000,4000,40,16000
 ]){
  const label=f>=1000?f/1000+'k':String(f);
  const x=X(f),size=g.measureText(label).width/2;

  if(occupied.some(([u,r])=>Math.abs(x-u)<r+size+4))continue;

  occupied.push([x,size]);

  g.fillText(label,x,h-6);
 }

 g.strokeStyle='#506579';
 g.lineWidth=.8;
 g.beginPath();

 for(const f of ticks){
  g.moveTo(X(f),h-24);
  g.lineTo(X(f),h-20);
 }

 g.stroke();

 $('legend').replaceChildren();

 g=lines.getContext('2d');
 g.scale(d,d);
 g.save();

 g.beginPath();
 g.rect(X(20),8,X(20000)-X(20),h-32);
 g.clip();

 if(eqVisible){
  series.forEach(([a,col,dash,label],i)=>{
   g.strokeStyle=col;
   g.setLineDash(dash);

   g.lineWidth=pro()&&p?i===2?2.3:1.5:i===active?2.5:1.4;
   g.globalAlpha=pro()&&p||i===active ? .98 : .58;

   g.beginPath();

   V.forEach((f,j)=>g.lineTo(X(f),Y(a[j])));

   g.stroke();

   const el=document.createElement('span');

   el.style.color=col;
   el.textContent=(dash.length?'┄ ':'━ ')+label;

   $('legend').append(el);
  });
 }

 g.restore();

 spectrum.layers(grid,lines,X,h,d,order,p,color);

 put(
  'probe',
  $('zoom').checked
   ?'超出范围的曲线已裁切，触摸查看原值'
   :'横轴 Hz · 纵轴 dB · 触摸读数'
 );

 if(!eqVisible){
  c.onpointermove=c.onpointerdown=null;
  return;
 }

 c.onpointermove=c.onpointerdown=e=>{
  const i=Math.min(
   V.length-1,
   Math.max(
    0,
    Math.round(
     (e.clientX-c.getBoundingClientRect().left-32)/
     (w-32-right)*(V.length-1)
    )
   )
  );

  put(
   'probe',
   Math.round(V[i])+' Hz · '+
   series.map(([a,col,dash,label])=>label+' '+fmt(a[i])).join(' / ')+
   ' dB'
  );
 };
}

function choose(i){
 if(i< -1||i>=order.length||(i<0&&(hidden||revealed)))return;

 active=i;

 const p=selected();

 if(player.index!==profiles.indexOf(p)){
  player.select(profiles.indexOf(p));
 }

 $('tabs').replaceChildren();
 $('list').replaceChildren();

 $('panel').hidden=hidden||!order.length;
 $('pro').parentElement.hidden=$('panel').hidden;
 $('list').hidden=hidden;

 if(!hidden&&!revealed){
  button('tabs','原音',()=>choose(-1),i===-1,'#fff');
 }

 order.forEach((q,j)=>{
  button('tabs',key(j),()=>choose(j),i===j,hidden?'#fff':color(j));

  if(!hidden){
   const m=q?records.get(q.id):null;

   row(
    'list',
    key(j),
    m?title(m):'原音',
    m?m.source:'',
    ()=>choose(j),
    i===j,
    color(j)
   );
  }
 });

 if(p&&!hidden){
  const a=worn(),b=records.get(p.id);

  data.simulations[0]={
   wearingMeasurementId:p.wear,
   targetMeasurementId:p.id,
   wearingTargetId:a.targetId,
   destinationTargetId:b.targetId,
   normalizationMode:p.info.cross?'CROSS':'DIRECT',
   confidenceLevel:p.info.level,
   sampleRate:p.rate,
   filterDefinitions:p.ps,
   preampDb:player.db,
   metrics:p.metrics,
   algorithmVersion:data.version,
   simulationStatus:'READY'
  };
 }else{
  data.simulations.length=0;
 }

 put(
  'current',
  hidden?'盲听 '+key(i):p?title(records.get(p.id)):'原音'
 );

 put(
  'confidence',
  hidden?'':p?records.get(p.id).source:''
 );

 $('blind').disabled=!profiles.length;

 put('blind',hidden?'揭晓型号':'随机盲听');

 $('choose').disabled=hidden;
 $('match').disabled=!profiles.length||hidden;

 put(
  'match',
  diagnostic()
   ?signalMatch?'✓ 信号 RMS 抵消':'信号 RMS 已停用'
   :match?'✓ 电平匹配':'电平未匹配'
 );

 $('peakAlert').hidden=!(hidden&&blindPeak);
 $('diagnostic').hidden=!diagnostic()||signalMatch;
 $('wear').disabled=$('mode').disabled=hidden;

 debug(p);
 chart();
}

$('eqVisible').onchange=chart;
$('spectrum').onchange=chart;
$('zoom').onchange=chart;
$('pro').onchange=chartAndDebug;

function chartAndDebug(){
 debug(selected());
 chart();
}

window.addEventListener('resize',chart);

const clock=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');

const modeFor=t=>t.category==='T'
 ?'signal'
 :t.file
  ?'local'
  :player.mode==='full'
   ?'full'
   :'preview';

function updateClock(){
 if(!player.ready)return;

 const t=player.tell(),duration=player.duration;

 $('seek').max=duration;
 $('seek').value=t;

 put('time',clock(t)+' / '+clock(duration));
 put('phase',hidden?'':phaseLabel(player.track.id,t));
}

setInterval(updateClock,120);

function showCategory(id){
 category=id;

 $('categories').replaceChildren();

 const demo=$('demo');

 demo.replaceChildren();

 for(const [k,label] of Object.entries(categories)){
  const n=tracks.filter(t=>t.category===k).length;
  const b=button('categories',label,()=>showCategory(k),k===id);
  const count=document.createElement('span');

  count.textContent=n;

  b.append(count);
  b.disabled=!n;
 }

 const list=tracks.filter(t=>t.category===id);

 if(player.track?.category!==id){
  const placeholder=new Option(
   id==='T'?'选择测试信号':'选择'+categories[id]+'曲目',
   ''
  );

  placeholder.disabled=true;

  demo.add(placeholder);
 }

 for(const t of list){
  const title=[t.id,t.titleZh,t.titleEn].filter(Boolean).join(' · ');

  demo.add(new Option(title,t.id));
 }

 demo.value=player.track?.category===id?player.track.id:'';
}

function picks(){
 const wrap=$('recommendations');

 wrap.hidden=true;

 $('picks').replaceChildren();

 // Never expose recommendation reasons or directional clues in blind mode.
 if(hidden)return;

 const top=recommend(tracks,profiles);

 for(const {track,reason} of top){
  const b=button('picks','',()=>switchTrack(track),track===player.track);
  const title=document.createElement('span');
  const sub=document.createElement('small');

  title.textContent=track.titleZh;
  sub.textContent=track.id+' · '+reason;

  b.title=track.titleZh;
  b.append(title,sub);
 }

 wrap.hidden=!top.length;
}

function render(){
 const t=player.track;

 put('play',player.isPlaying()?'Ⅱ 暂停':'▶ 播放');

 $('play').disabled=$('seek').disabled=!player.ready;

 if(!t)return;

 $('versions').hidden=!t.vector;

 for(const mode of ['preview','full']){
  $(mode).setAttribute('aria-pressed',String(mode===player.mode));
 }

 put('track',t.file?'本地音乐':t.id+' · '+t.titleZh);

 put(
  'filename',
  t.file?t.file.name:'WAV · FLAC · M4A · MP3 · OGG'
 );

 put('description',hidden?'':t.highlight||t.genre||'');
 put('timing',player.timing);

 $('cues').replaceChildren();

 if(t.vector){
  button('cues','整曲',()=>cueTo(null),!player.cue);

  for(const c of t.cues){
   const b=button(
    'cues',
    c.label,
    ()=>cueTo(c===player.cue?null:c),
    c===player.cue
   );

   if(player.mode==='preview'&&!c.inPreview){
    const tag=document.createElement('small');

    tag.textContent='完整版';

    b.append(tag);
   }
  }
 }

 showCategory(category||t.category||'T');
 picks();
 updateClock();
}

function lock(on){
 player.busy=on;

 for(const id of [
  'wear','mode','choose','blind','match','play',
  'demo','browse','preview','full','seek'
 ]){
  $(id).disabled=on;
 }

 for(const b of document.querySelectorAll(
  '#tabs button,#list button,#categories button,#picks button,#cues button'
 )){
  b.disabled=on;
 }

 if(on&&player.playing)$('play').disabled=false;

 if(!on){
  $('wear').disabled=$('mode').disabled=$('choose').disabled=hidden;
  $('match').disabled=hidden||!profiles.length;
  $('blind').disabled=!profiles.length;
  $('play').disabled=$('seek').disabled=!player.ready;
 }
}

async function run(task,message='',gesture=true){
 if(player.busy)return;

 lock(true);
 put('status',message);

 try{
  // Start the audio context synchronously within the user gesture.
  if(gesture&&ctx.state!=='running'){
   const resumed=ctx.resume();

   const results=await Promise.allSettled([
    resumed,
    (async()=>task())()
   ]);

   for(const r of results){
    if(r.status==='rejected')throw r.reason;
   }
  }else{
   await task();
  }

  put('status','');
 }catch(e){
  put('status',e?.message||'音频加载失败，请重试或选择其他音源');
 }finally{
  lock(false);
  render();
 }
}

function remember(){
 if(player.track?.file)return;

 try{
  localStorage.setItem(
   'timbre-library-230',
   JSON.stringify([player.track.id,player.mode])
  );
 }catch{}
}

async function change(t,mode,cue=null,jump=false){
 const previousSignal=signalMatch;

 if(t!==player.track)signalMatch=false;

 try{
  await player.load(
   t,
   mode,
   profiles,
   wantsMatch(t),
   profiles.indexOf(selected()),
   cue,
   jump
  );
 }catch(e){
  signalMatch=previousSignal;
  throw e;
 }

 category=t.category||category||'T';

 choose(active);
 remember();
}

function switchTrack(t){
 if(!t)return;

 return run(()=>change(t,modeFor(t)),'正在准备音源');
}

function version(mode){
 if(mode===player.mode||!player.track?.vector)return;

 const cue=mode==='preview'&&!player.cue?.inPreview?null:player.cue;

 return run(()=>change(player.track,mode,cue),'正在切换版本');
}

function cueTo(cue){
 return run(async()=>{
  if(cue&&player.mode==='preview'&&!cue.inPreview){
   await change(player.track,'full',cue,true);
  }else{
   await player.setCue(cue);
  }
 });
}

// Generate wearing instructions from measurement and configuration metadata.
function wearHint(a){
 if(!a)return '';

 if(a.estimated)return '使用平均基准估算';

 if(a.headphoneId==='x3'){
  return '请同步耳机对应调音模式，关闭额外音效';
 }

 const h=products.get(a.headphoneId);
 const config=configs.get(a.configurationId);

 const wireless=/wireless/i.test(h.displayName)||
  config?.ancMode==='ON'||
  a.ancMode==='ON'||
  h.ancMode==='ON';

 const sync=multiMode(a.headphoneId);

 if(wireless){
  return (sync?'请同步耳机对应调音模式，':'请')+
   '关闭自定义 EQ 和个性化音效';
 }

 return sync
  ?'请同步耳机对应调音模式，关闭额外音效'
  :'有线直推 · 请关闭系统 EQ 和音效';
}

async function fitTargets(){
 const a=worn(),next=[],fresh=[];

 put('hint',wearHint(a));

 if(a){
  ids=ids.filter(id=>classify(a,records.get(id)).allowed);
 }

 if(a){
  for(const id of ids){
   const k=a.measurementId+'|'+id;

   if(!prior.has(k)){
    await new Promise(r=>setTimeout(r,0));

    const p=fit(ctx,a,records.get(id));

    prior.set(k,p);
    fresh.push(p);
   }

   next.push(prior.get(k));
  }
 }

 warmMatches(fresh,tracks);

 return next;
}

function refresh(){
 return run(async()=>{
  const start=performance.now();
  const previous=selected();
  const next=await fitTargets();

  let index=next.findIndex(p=>p.id===previous?.id);

  if(index<0&&next.length&&(previous||!profiles.length))index=0;

  await player.load(
   player.track,
   player.mode,
   next,
   wantsMatch(player.track),
   index,
   player.cue
  );

  profiles=next;
  order=next.slice();
  revealed=false;

  choose(index);
  persist();

  document.body.dataset.prepareMs=(performance.now()-start).toFixed(1);
 },'正在拟合并检查音频峰值');
}

$('wear').onchange=()=>{
 redrawModes();
 refresh();
};

$('mode').onchange=()=>{
 modes[$('wear').value]=$('mode').value;
 refresh();
};

$('match').onclick=()=>run(async()=>{
 const value=!wantsMatch(player.track);

 await player.load(
  player.track,
  player.mode,
  profiles,
  value,
  profiles.indexOf(selected()),
  player.cue
 );

 if(diagnostic()){
  signalMatch=value;
 }else{
  match=value;
 }

 choose(active);
 persist();
},'正在更新电平匹配');

$('play').onclick=()=>{
 if(player.busy){
  player.stop();

  $('play').disabled=true;

  put('play','▶ 播放');

  return;
 }

 return run(()=>player.playing?player.stop():player.play());
};

$('seek').oninput=()=>{
 if(!player.ready||player.busy)return;

 try{
  player.seek(Number($('seek').value));

  updateClock();
 }catch(e){
  put('status',e.message);
 }
};

$('preview').onclick=()=>version('preview');
$('full').onclick=()=>version('full');
$('demo').onchange=()=>switchTrack(byId($('demo').value));
$('browse').onclick=()=>$('file').click();

$('file').onchange=()=>{
 const file=$('file').files[0];

 $('file').value='';

 if(!file)return;

 run(async()=>{
  const start=performance.now();

  await change({
   id:'local',
   file,
   stems:null,
   cues:[]
  },'local');

  document.body.dataset.fileMs=(performance.now()-start).toFixed(1);
 },'正在本地解码');
};

player.onFailure=()=>run(
 ()=>player.recover(),
 '正在恢复流式音频',
 false
);

player.onPeak=()=>{
 if(hidden){
  blindPeak=true;

  $('peakAlert').hidden=false;
 }
};

$('blind').onclick=()=>{
 if(hidden){
  hidden=false;
  revealed=true;

  choose(active);
  render();

  return;
 }

 order=profiles.concat(null);

 for(let i=order.length-1;i>0;i--){
  const j=Math.floor(Math.random()*(i+1));

  [order[i],order[j]]=[order[j],order[i]];
 }

 blindPeak=false;
 hidden=true;
 revealed=false;

 choose(0);
 render();
};

document.onkeydown=e=>{
 if(
  player.busy||
  $('picker').open||
  ['SELECT','INPUT'].includes(e.target.tagName)||
  e.altKey||
  e.ctrlKey||
  e.metaKey
 )return;

 if(e.key==='0'&&!hidden){
  choose(revealed?order.indexOf(null):-1);
 }else if(/^[A-Za-z]$/.test(e.key)){
  choose(e.key.toUpperCase().charCodeAt(0)-65);
 }
};

window.__timbreVerifyParseval=async(
 id=player.track?.id,
 mode='preview'
)=>{
 try{
  if(hidden||player.busy){
   throw Error('请在非盲听且加载完成后校验');
  }

  const result=await player.verify(byId(id),mode);

  if(hidden)throw Error('盲听期间隐藏校验结果');

  return result;
 }catch(e){
  return {pass:false,error:e.message};
 }
};

run(async()=>{
 const start=performance.now();

 try{
  tracks=await loadLibrary();
 }catch(e){
  tracks=signals.slice();

  put(
   'catalogError',
   '音乐库未就绪 · '+e.message+'。可使用测试信号和本地音乐。'
  );
 }

 const music=tracks.filter(t=>t.vector);

 put(
  'count',
  music.length+' 首音乐 · '+(tracks.length-music.length)+' 种信号'
 );

 let saved=[];

 try{
  saved=JSON.parse(localStorage.getItem('timbre-library-230'))||[];
 }catch{}

 const t=byId(saved[0])||byId('C05')||byId('C01')||tracks[0];

 const mode=t.vector&&saved[0]===t.id&&saved[1]==='full'
  ?'full'
  :modeFor(t);

 profiles=await fitTargets();
 order=profiles.slice();
 active=profiles.length?0:-1;

 try{
  await change(t,mode);
 }catch(e){
  put(
   'catalogError',
   '音源加载失败 · '+e.message+'。可重新选择曲目。'
  );

  await change(byId('T01'),'signal');
 }

 document.body.dataset.prepareMs=(performance.now()-start).toFixed(1);
},'正在加载曲库并拟合目标耳机',false);
