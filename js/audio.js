// js/audio.js
import {node,preamp} from './dsp.js';
import {signal} from './signals.js';
import {parseval,clampMatch,mapTime,cueRange} from './library.js';

const amp=db=>10**(db/20),now=()=>performance.now();
const db=x=>20*Math.log10(Math.max(x,1e-12));
const precision=x=>Number(x.toFixed(3));
function mobile(){
 return navigator.userAgentData?.mobile||/Android|iPhone|iPod|iPad|Mobile/i.test(navigator.userAgent)||
  (navigator.maxTouchPoints>1&&(/Mac/.test(navigator.platform)||matchMedia('(pointer: coarse)').matches));
}
export class PreviewCache{
 constructor(limit=(mobile()?80:160)*1024*1024){
  this.limit=limit;this.bytes=0;this.items=new Map();this.pins=new Set();
 }
 lock(ids){this.pins=new Set(ids);this.trim()}
 get(id){
  const entry=this.items.get(id);
  if(!entry)return null;
  this.items.delete(id);this.items.set(id,entry);
  return entry.buf;
 }
 put(id,buf){
  const bytes=buf.length*buf.numberOfChannels*4;
  this.bytes+=bytes-(this.items.get(id)?.bytes||0);
  this.items.delete(id);this.items.set(id,{bytes,buf});this.trim();
 }
 trim(){
  for(const [id,e] of this.items){
   if(this.bytes<=this.limit)break;
   if(this.pins.has(id))continue;
   this.bytes-=e.bytes;this.items.delete(id);
  }
 }
}
function ramp(param,value,time,seconds=.032){
 if(param.cancelAndHoldAtTime)param.cancelAndHoldAtTime(time);
 else{
  const current=param.value;
  param.cancelScheduledValues(time);param.setValueAtTime(current,time);
 }
 param.linearRampToValueAtTime(value,time+seconds);
}
function build(ctx,src,p){
 let x=src;
 if(p)for(const spec of p.ps){const q=node(ctx,spec);x.connect(q);x=q}
 return x;
}
function measure(buf){
 let energy=0,peak=0;
 for(let j=0;j<buf.numberOfChannels;j++){
  const z=buf.getChannelData(j);
  for(let i=0;i<z.length;i++){
   energy+=z[i]*z[i];peak=Math.max(peak,Math.abs(z[i]));
  }
 }
 if(!Number.isFinite(energy))throw Error('音频含无效采样值');
 return {energy,peak};
}
function sampleWindow(ctx,buf){
 const sr=buf.sampleRate,n=Math.min(buf.length,15*sr),size=Math.min(n,5*sr);
 const sums=new Float64Array(Math.ceil(n/sr));
 let peak=0;
 for(let ch=0;ch<buf.numberOfChannels;ch++){
  const y=buf.getChannelData(ch);
  for(let i=0;i<y.length;i++){
   if(i<n)sums[Math.floor(i/sr)]+=y[i]*y[i];
   peak=Math.max(peak,Math.abs(y[i]));
  }
 }
 if(!Number.isFinite(peak))throw Error('音频含无效采样值');
 let best=-1,start=0;
 for(let j=0;j*sr+size<=n;j++){
  let e=0;
  for(let i=j;i<Math.min(sums.length,j+5);i++)e+=sums[i];
  if(e>best){best=e;start=j*sr}
 }
 const clip=ctx.createBuffer(buf.numberOfChannels,size,sr);
 for(let ch=0;ch<buf.numberOfChannels;ch++)clip.copyToChannel(buf.getChannelData(ch).subarray(start,start+size),ch);
 return {clip,peak,energy:best,results:new WeakMap()};
}
async function offline(buf,p,energy){
 const off=new OfflineAudioContext(buf.numberOfChannels,buf.length,buf.sampleRate);
 const s=off.createBufferSource();s.buffer=buf;
 build(off,s,p).connect(off.destination);s.start();
 const r=measure(await off.startRendering());
 const sim=r.energy*amp(2*p.offset);
 return {delta:energy>1e-12&&sim>1e-12?clampMatch(10*Math.log10(energy/sim)):0,peak:db(r.peak)+p.offset};
}
async function decode(ctx,path,stats){
 const begin=now(),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),60000);
 let data;
 try{
  const r=await fetch(path,{signal:controller.signal});
  if(!r.ok)throw Error('音频下载失败 · HTTP '+r.status);
  data=await r.arrayBuffer();
 }finally{clearTimeout(timer)}
 const start=now();stats.loadMs=start-begin;
 const buf=await ctx.decodeAudioData(data);
 stats.decodeMs=now()-start;
 return buf;
}
function deadline(promise,ms){
 let timer;
 const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('媒体响应超时')),ms)});
 return Promise.race([promise,timeout]).finally(()=>clearTimeout(timer));
}
function playable(el){
 return new Promise((resolve,reject)=>{
  function finish(){
   clearTimeout(timer);
   el.removeEventListener('canplay',finish);el.removeEventListener('error',finish);
   if(el.error||el.readyState<3)reject(Error('流式音频不可用'));
   else resolve();
  }
  const timer=setTimeout(finish,15000);
  el.addEventListener('canplay',finish);el.addEventListener('error',finish);
  if(el.readyState>=3||el.error)finish();
 });
}
export class Player{
 constructor(ctx,info){
  this.ctx=ctx;this.info=info;this.pos=0;this.index=-1;this.profiles=[];this.pauseSerial=0;this.stopSerial=0;
  this.extra=0;this.db=-2;this.cache=new PreviewCache();this.windows=new WeakMap();
  this.input=ctx.createGain();this.master=ctx.createGain();this.master.gain.value=0;
  this.dry=ctx.createGain();this.dry.channelCountMode='explicit';this.dry.channelCount=2;
  this.split=ctx.createChannelSplitter(2);
  this.input.connect(this.dry).connect(this.split);
  this.meters=[0,1].map(channel=>{
   const meter=ctx.createAnalyser();
   meter.fftSize=4096;meter.smoothingTimeConstant=.8;
   this.split.connect(meter,channel);return meter;
  });
  this.guard=this.protect();
  this.el=new Audio();this.el.crossOrigin='anonymous';this.el.preload='auto';this.el.loop=true;
  this.el.addEventListener('timeupdate',()=>this.checkLoop());
  this.el.addEventListener('error',()=>{if(this.stream&&this.playing&&!this.busy)this.onFailure?.()});
  this.watchSamples=new Float32Array(4096);
  setInterval(()=>this.watch(),250);
  setInterval(()=>this.checkLoop(),20);
 }
 get playing(){return Boolean(this.src)}
 isPlaying(){return this.playing}
 get duration(){return this.stream?(Number.isFinite(this.el.duration)?this.el.duration:this.track.durationSec):this.buf?.duration||0}
 hit(){
  if(!this.playing)return;
  this.extra=Math.min(60,this.extra+2);
  this.level();this.onPeak?.();
  this.info('峰值保护已触发 · 额外衰减 '+this.extra+' dB');
 }
 async protect(){
  const c=this.ctx;
  try{
   if(!c.audioWorklet)throw Error();
   await c.audioWorklet.addModule(new URL('./guard.js',import.meta.url));
   const q=new AudioWorkletNode(c,'timbre-guard',{outputChannelCount:[2]});
   q.port.onmessage=()=>this.hit();
   this.master.connect(q).connect(c.destination);this.guardNode=q;
  }catch{
   const q=c.createWaveShaper();q.curve=Float32Array.of(-.995,0,.995);
   this.master.connect(q).connect(c.destination);this.fallback=true;
   // Sample the input of the compatibility limiter, without mixing this tap into the output.
   if(c.createScriptProcessor){
    const tap=c.createScriptProcessor(1024,2,1);
    let last=-1;
    tap.onaudioprocess=e=>{
     if(c.currentTime-last<.25)return;
     for(let ch=0;ch<2;ch++)if(e.inputBuffer.getChannelData(ch).some(x=>Math.abs(x)>.995)){
      last=c.currentTime;this.hit();break;
     }
    };
    this.master.connect(tap).connect(c.destination);this.tap=tap;
   }
  }
 }
 level(immediate=false){
  for(const bus of [this.master,this.dry]){
   const t=this.ctx.currentTime,x=bus.gain,v=amp(this.db-this.extra);
   if(immediate){x.cancelScheduledValues(t);x.setValueAtTime(v,t)}
   else ramp(x,v,t,.006);
  }
 }
 // One permanent input feeds both the dry meters and all parallel EQ branches.
 route(profiles){
  if(this.branches&&profiles.length===this.profiles.length&&profiles.every((p,i)=>p===this.profiles[i]))return;
  for(const b of this.branches||[]){this.input.disconnect(b.entry);b.gain.disconnect()}
  this.profiles=profiles;
  this.branches=[null].concat(profiles).map(p=>{
   const entry=this.ctx.createGain(),gain=this.ctx.createGain();
   gain.gain.value=0;this.input.connect(entry);build(this.ctx,entry,p).connect(gain).connect(this.master);
   return {entry,gain};
  });
 }
 select(index,immediate=false){
  this.index=index;
  const t=this.ctx.currentTime;
  this.branches?.forEach(({gain},i)=>{
   const p=this.profiles[i-1],v=i===index+1?amp(p?p.offset+p.match:0):0;
   if(immediate){gain.gain.cancelScheduledValues(t);gain.gain.setValueAtTime(v,t)}
   else ramp(gain.gain,v,t);
  });
 }
 async levels(track,buf,profiles,match){
  const start=now(),values=[];
  let peak=1;
  if(track.vector){
   for(const p of profiles)values.push({match:match?parseval(track.vector,p):0});
  }else if(track.category==='T'&&!match){
   for(const p of profiles)values.push({match:0});
  }else{
   if(!this.windows.has(buf))this.windows.set(buf,sampleWindow(this.ctx,buf));
   const w=this.windows.get(buf);peak=w.peak;
   for(const p of profiles){
    if(!w.results.has(p))w.results.set(p,await offline(w.clip,p,w.energy));
    const r=w.results.get(p),delta=match?r.delta:0;
    values.push({match:delta,trackPeak:r.peak+delta});
   }
  }
  const safety=profiles.map((p,i)=>({peak:p.peak,match:values[i].match,trackPeak:values[i].trackPeak}));
  const headroom=Math.min(preamp(safety)-(track.vector ? .5 : 0),-1.5-db(Math.max(1,peak)));
  return {values,headroom,ms:now()-start};
 }
 async preview(track,stats){
  const cached=this.cache.get(track.id);
  if(cached){stats.cached=true;return cached}
  const buf=await decode(this.ctx,track.files.preview,stats);
  this.cache.put(track.id,buf);return buf;
 }
 media(){
  if(this.mediaAttempted){
   if(!this.mediaNode)throw Error('媒体路由不可用');
   return;
  }
  this.mediaAttempted=true;
  const c=this.ctx;
  this.mediaNode=c.createMediaElementSource(this.el);
  this.mediaGate=c.createGain();this.mediaGate.gain.value=0;
  this.mediaNode.connect(this.mediaGate).connect(this.input);
 }
 async stageStream(track,stats,play,position){
  this.media();
  const el=this.el,t=this.ctx.currentTime;
  this.mediaGate.gain.cancelScheduledValues(t);this.mediaGate.gain.setValueAtTime(0,t);
  el.pause();
  const start=now();
  el.src=track.files.full;el.load();
  if(position>0)el.currentTime=position;
  const startPlay=play?el.play():Promise.resolve();
  const ready=playable(el).then(()=>{stats.loadMs=now()-start});
  await deadline(Promise.all([ready,startPlay]),16000);
 }
 range(){return cueRange(this.cue,this.mode)||[0,this.duration]}
 position(t){
  const [lo,hi]=this.range(),end=Math.min(this.duration,hi);
  if(t===end&&!this.cue&&this.mode==='preview')return Math.max(0,end-1/this.ctx.sampleRate);
  return t>=lo&&t<end?t:lo;
 }
 tell(){
  if(!this.playing)return this.pos;
  if(this.stream)return this.el.currentTime;
  const [lo,hi]=this.range(),span=Math.min(hi,this.duration)-lo;
  return span>0?lo+((this.pos-lo+Math.max(0,this.ctx.currentTime-this.start))%span):0;
 }
 checkLoop(){
  if(!this.stream||!this.playing||!this.cue||this.el.seeking)return;
  const [lo,hi]=this.range(),t=this.el.currentTime;
  if(t>=hi||t<lo-.02){
   try{this.el.currentTime=lo}catch{if(!this.busy)this.onFailure?.()}
  }
 }
 watch(){
  if(!this.stream||!this.playing||this.busy||this.ctx.state!=='running'||document.hidden){
   this.silent=0;this.stall=0;return;
  }
  const el=this.el,t=el.currentTime;
  if(el.error){this.onFailure?.();return}
  if(el.seeking||el.readyState<2||el.paused||this.lastTime===t){
   this.stall=(this.stall||0)+1;
   if(this.stall>32)this.onFailure?.();
   return;
  }
  this.stall=0;this.lastTime=t;
  for(const m of this.meters){
   m.getFloatTimeDomainData(this.watchSamples);
   if(this.watchSamples.some(x=>Math.abs(x)>1e-8)){this.silent=0;return}
  }
  this.silent=(this.silent||0)+1;
  if(this.silent>=14)this.onFailure?.();
 }
 attach(){
  const c=this.ctx,t=c.currentTime;
  if(this.stream){
   this.src=this.mediaNode;this.gate=this.mediaGate;
  }else{
   const s=c.createBufferSource(),gate=c.createGain();
   s.buffer=this.buf;s.loop=true;
   const [lo,hi]=this.range();s.loopStart=lo;s.loopEnd=Math.min(hi,this.duration);
   gate.gain.value=0;s.connect(gate).connect(this.input);
   s.onended=()=>{s.disconnect();gate.disconnect()};
   this.src=s;this.gate=gate;this.start=t;s.start(t,this.pos);
  }
  ramp(this.gate.gain,1,t,.012);
  this.silent=this.stall=0;this.onTransport?.();
 }
 detach(fade=true){
  if(!this.src)return;
  const t=this.ctx.currentTime,src=this.src;
  this.pos=this.tell();this.src=null;
  const seconds=fade ? .012 : 0;
  if(fade)ramp(this.gate.gain,0,t,seconds);
  else{this.gate.gain.cancelScheduledValues(t);this.gate.gain.setValueAtTime(0,t)}
  if(this.stream){
   if(fade){
    const token=++this.pauseSerial;
    setTimeout(()=>{if(this.pauseSerial===token&&this.src!==this.mediaNode)this.el.pause()},16);
   }else this.el.pause();
  }else src.stop(t+seconds);
  this.onTransport?.();
 }
 stop(){this.stopSerial++;this.detach(false)}
 async play(){
  if(this.playing||!this.ready)return;
  this.pos=this.position(this.pos);
  if(this.stream){
   this.pauseSerial++;
   try{
    this.el.currentTime=this.pos;
    await deadline(this.el.play(),12000);
   }catch{await this.recover(true);return}
  }
  this.attach();
 }
 seek(t){
  const next=this.position(t);
  if(this.stream){this.el.currentTime=next;this.pos=next;return}
  const restart=this.playing;
  this.detach();this.pos=next;
  if(restart)this.attach();
 }
 async setCue(cue){
  const t=this.tell();this.cue=cue;
  this.seek(cue?this.range()[0]:t);
  if(cue&&!this.playing)await this.play();
 }
 async recover(play=this.playing){
  if(!this.stream)return;
  const serial=this.stopSerial,t=this.tell(),stats={loadMs:0,decodeMs:0,matchMs:this.stats.matchMs,decoded:true};
  this.detach(false);this.el.pause();this.pos=t;
  this.info('流式播放异常，正在完整解码');
  const buf=await decode(this.ctx,this.track.files.full,stats);
  this.buf=buf;this.stream=false;this.stats=stats;
  this.pos=this.position(t);
  if(play&&serial===this.stopSerial)this.attach();
  this.report();
 }
 async load(track,mode,profiles,match,index,cue=null,jump=false){
  const same=this.track===track,unchanged=same&&this.mode===mode&&this.ready;
  const serial=this.stopSerial,play=this.playing||jump,oldMode=this.mode;
  const stats=unchanged?Object.assign({},this.stats):{loadMs:0,decodeMs:0,matchMs:0};
  const offset=()=>jump?cueRange(cue,mode)?.[0]||0:!same?0:unchanged?this.tell():mapTime(track,mode,this.tell());
  let buf=unchanged?this.buf:null,stream=unchanged&&this.stream;
  this.cache.lock([this.track?.id,track.id]);
  try{
   if(!unchanged){
    if(mode==='preview')buf=await this.preview(track,stats);
    else if(mode==='signal'){
     const start=now();buf=signal(this.ctx,track.id);stats.decodeMs=now()-start;
    }else if(mode==='local'){
     const start=now(),data=await track.file.arrayBuffer(),time=now();
     buf=await this.ctx.decodeAudioData(data);stats.loadMs=time-start;stats.decodeMs=now()-time;
    }else{
     if(this.stream)this.detach(false);
     this.pauseSerial++;
     try{await this.stageStream(track,stats,play,offset());stream=true}
     catch{
      this.el.pause();this.info('流式加载失败，正在完整解码');
      buf=await decode(this.ctx,track.files.full,stats);stats.decoded=true;
     }
    }
   }
   await this.guard;
   const levels=await this.levels(track,buf,profiles,match);
   stats.matchMs=levels.ms;
   const pos=offset(),swap=same&&oldMode!==mode;
   if(!unchanged&&stream&&Math.abs(this.el.currentTime-pos)>.025){
    try{
     this.el.currentTime=pos;
     if(play&&this.el.readyState<3)await playable(this.el);
    }catch{
     this.el.pause();stream=false;stats.decoded=true;
     buf=await decode(this.ctx,track.files.full,stats);
    }
   }
   const at=swap&&!jump&&!stream?offset():pos;
   if(!unchanged)this.detach(swap);
   if(!stream&&this.mediaNode&&!swap){
    this.el.pause();
    if(this.el.hasAttribute?.('src')){this.el.removeAttribute('src');this.el.load()}
   }
   if(!same)this.extra=0;
   this.track=track;this.stems=track.stems??null;this.mode=mode;this.buf=buf;
   this.stream=stream;this.stats=stats;this.cue=cue;this.effectiveMatch=match;
   this.db=levels.headroom;
   profiles.forEach((p,i)=>{p.match=levels.values[i].match;p.trackPeak=levels.values[i].trackPeak});
   const different=this.profiles.length!==profiles.length||profiles.some((p,i)=>this.profiles[i]!==p);
   this.route(profiles);this.level(!unchanged);this.select(index,!unchanged||different);
   this.ready=true;
   if(!unchanged){
    this.pos=this.position(at);
    if(play&&serial===this.stopSerial)this.attach();
    else if(stream)this.el.pause();
   }
   this.report();
  }catch(e){
   if(!unchanged&&mode==='full')this.el.pause();
   if(!same&&this.stream&&mode==='full')this.ready=false;
   throw e;
  }finally{this.cache.lock([this.track?.id])}
 }
 report(){
  const s=this.stats,ms=x=>Math.round(x)+' ms';
  const name={preview:'精华版',full:'完整版',signal:'测试信号',local:'本地音乐'}[this.mode];
  const note=s.cached?'命中缓存 0 ms':this.stream?'首帧可播 '+ms(s.loadMs):this.mode==='signal'?'合成 '+ms(s.decodeMs):
   (this.mode==='local'?'读取 ':'下载 ')+ms(s.loadMs)+' · 解码 '+ms(s.decodeMs);
  this.timing=name+' · '+note+' · 匹配 '+s.matchMs.toFixed(2)+' ms';
  Object.assign(document.body.dataset,{loadMs:precision(s.loadMs),decodeMs:precision(s.decodeMs),
   matchMs:precision(s.matchMs),playMode:this.mode,transport:this.stream?'stream':'buffer'});
  this.info([s.decoded?'流式异常，已切换至完整解码':'',this.fallback?'已启用兼容保护':''].filter(Boolean).join(' · '));
 }
 async verify(track,mode='preview'){
  if(!track?.vector||!['preview','full'].includes(mode))throw Error('请选择有效的曲库曲目和版本');
  const profiles=this.profiles.slice();
  if(!profiles.length)throw Error('请先选择目标耳机');
  const buf=track===this.track&&this.mode===mode&&this.buf?this.buf:
   mode==='preview'?await this.preview(track,{}):await decode(this.ctx,track.files.full,{});
  const {energy}=measure(buf),rows=[];
  for(const p of profiles){
   const predicted=parseval(track.vector,p),rendered=(await offline(buf,p,energy)).delta;
   const errorDb=Math.abs(predicted-rendered);
   rows.push({target:p.id,parsevalDb:predicted,offlineDb:rendered,errorDb,pass:errorDb<.35});
  }
  return {trackId:track.id,mode,sampleRate:buf.sampleRate,rows,maxErrorDb:Math.max.apply(null,rows.map(r=>r.errorDb)),pass:rows.every(r=>r.pass)};
 }
}
