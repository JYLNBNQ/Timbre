// js/audio.js
import {node,preamp} from './dsp.js';
const amp=d=>10**(d/20);
export function demo(ctx,which){
 const sr=ctx.sampleRate,n=sr*12,b=ctx.createBuffer(2,n,sr);
 for(let j=0;j<2;j++){
  let z=b.getChannelData(j),a=0,c=0,d=0;
  for(let i=0;i<n;i++){
   let t=i/sr,v=0;
   if(which===0){
    const r=Math.random()*2-1;
    a=.99765*a+r*.099046;c=.963*c+r*.2965164;d=.57*d+r*1.0526913;
    v=(a+c+d+r*.1848)*.037;
   }else if(which===1){
    const h=Math.log(Math.min(20000,sr*.47)/20)/12;
    v=.11*Math.sin(2*Math.PI*20*Math.expm1(h*t)/h);
   }else{
    const u=t%3,root=[48,45,41,43][Math.floor(t/3)];
    for(const step of [0,7,12,16,19,24]){
     const f=440*2**((root+step-69)/12),phase=2*Math.PI*f*u;
     v+=.046*Math.exp(-u*(.7+step/21))*(Math.sin(phase)+.34*Math.sin(phase*2+j*.05)+.12*Math.sin(phase*3));
    }
    v*=Math.min(1,u*55,(3-u)*8);
   }
   z[i]=v*Math.min(1,t*12,(12-t)*12);
  }
 }
 return b;
}
// Scan the first 15 s, render only the most energetic contiguous 5 s.
function sampleWindow(buf){
 const sr=buf.sampleRate,n=Math.min(buf.length,15*sr),size=Math.min(n,5*sr);
 const sums=new Float64Array(Math.ceil(n/sr));let peak=0;
 for(let c=0;c<buf.numberOfChannels;c++){
  const y=buf.getChannelData(c);
  for(let j=0;j<sums.length;j++){
   const end=Math.min(n,(j+1)*sr);let energy=0;
   for(let k=j*sr;k<end;k++){const v=y[k];energy+=v*v;peak=Math.max(peak,Math.abs(v))}
   sums[j]+=energy;
  }
 }
 let best=-1,start=0;
 for(let j=0;j*sr+size<=n;j++){
  let e=0;
  for(let i=j;i<Math.min(sums.length,j+5);i++)e+=sums[i];
  if(e>best){best=e;start=j*sr}
 }
 return {length:size,start,peak,energy:best};
}
function analyze(buf){
 let energy=0,peak=0;
 for(let j=0;j<buf.numberOfChannels;j++){
  const z=buf.getChannelData(j);
  const n=Math.min(z.length,buf.sampleRate*15);
  for(let i=0;i<n;i++){
   const v=z[i];energy+=v*v;
   peak=Math.max(peak,Math.abs(v));
  }
 }
 if(!Number.isFinite(peak))throw Error('音频含非有限值');
 return {energy,peak};
}
function build(ctx,src,p){
 let x=src;
 if(p)for(const spec of p.ps){const q=node(ctx,spec);x.connect(q);x=q}
 return x;
}
export class Player{
 constructor(ctx,info){
  this.ctx=ctx;this.info=info;this.pos=0;this.generation=0;this.extra=0;
  this.master=ctx.createGain();this.master.gain.value=0;
  // Mirror the common preamp on a dry analysis bus, independent of the audible crossfade.
  this.split=ctx.createChannelSplitter(2);
  this.dry=ctx.createGain();
  this.dry.channelCountMode='explicit';
  this.dry.channelCount=2;
  this.dry.connect(this.split);
  this.meters=[0,1].map(channel=>{
   const meter=ctx.createAnalyser();
   meter.fftSize=4096;
   meter.smoothingTimeConstant=.8;
   this.split.connect(meter,channel);
   return meter;
  });
  this.guard=this.protect();
 }
 async protect(){
  const c=this.ctx;
  try{
   if(!c.audioWorklet)throw Error();
   await c.audioWorklet.addModule(new URL('./guard.js',import.meta.url));
   const q=new AudioWorkletNode(c,'timbre-guard',{outputChannelCount:[2]});
   q.port.onmessage=()=>{this.extra+=2;for(const bus of [this.master,this.dry])bus.gain.setTargetAtTime(amp(this.db-this.extra),c.currentTime,.006);this.info('峰值保护触发 · 额外衰减 '+this.extra+' dB')};
   this.master.connect(q).connect(c.destination);
  }catch{
   const q=c.createWaveShaper();q.curve=Float32Array.of(-.995,0,.995);
   this.master.connect(q).connect(c.destination);this.fallback=true;
  }
 }
 tell(){return this.src?(this.ctx.currentTime-this.start)%this.buf.duration:this.pos}
 stop(){
  if(this.src){this.pos=this.tell();this.src.stop();this.src.disconnect();this.src=null;this.onTransport?.()}
  for(const g of this.gains||[])g.disconnect();
  this.gains=[];
 }
 reset(){this.generation++;this.stop();this.profiles=[];this.ready=false;this.index=-1;this.extra=0}
 async prepare(profiles,match){
  this.reset();
  const token=this.generation,buf=this.buf,c=this.ctx,ref=sampleWindow(buf);
  this.profiles=profiles;
  await this.guard;
  if(token!==this.generation)return false;
  const length=ref.length;
  const todo=profiles.filter(p=>p.sound!==buf);
  if(todo.length){
   const n=buf.numberOfChannels;
   const clip=c.createBuffer(n,length,c.sampleRate);
   for(let ch=0;ch<n;ch++)clip.copyToChannel(buf.getChannelData(ch).subarray(ref.start,ref.start+length),ch);
   for(let j=0;j<todo.length;j+=4){
    if(token!==this.generation)return false;
    await Promise.all(todo.slice(j,j+4).map(async p=>{
     const off=new OfflineAudioContext(n,length,c.sampleRate);
     const s=off.createBufferSource();s.buffer=clip;
     build(off,s,p).connect(off.destination);s.start();
     const r=analyze(await off.startRendering());
     if(token!==this.generation)return;
     p.energy=r.energy*amp(2*p.offset);p.max=r.peak*amp(p.offset);p.sound=buf;
    }));
   }
  }
  if(token!==this.generation)return false;
  for(const p of profiles){
   p.match=match&&ref.energy>1e-12&&p.energy>1e-12?Math.min(5,Math.max(-5,10*Math.log10(ref.energy/p.energy))):0;
   p.trackPeak=20*Math.log10(Math.max(1e-9,p.max))+p.match;
  }
  if(token!==this.generation)return false;
  this.db=Math.min(preamp(profiles),-1.5-20*Math.log10(Math.max(1,ref.peak)));
  for(const bus of [this.master,this.dry]){
   bus.gain.cancelScheduledValues(c.currentTime);
   bus.gain.value=amp(this.db);
  }
  this.ready=true;return true;
 }
 select(index){
  this.index=index;const now=this.ctx.currentTime;
  this.gains.forEach((g,i)=>{
   const x=g.gain,p=this.profiles[i-1],v=i===index+1?amp(p?p.offset+p.match:0):0;
   if(x.cancelAndHoldAtTime)x.cancelAndHoldAtTime(now);else {const old=x.value;x.cancelScheduledValues(now);x.setValueAtTime(old,now)}
   x.linearRampToValueAtTime(v,now+.032);
  });
 }
 play(){
  if(!this.ready||this.src)return;
  const c=this.ctx,s=c.createBufferSource();s.buffer=this.buf;s.loop=true;
  this.gains=[null].concat(this.profiles).map((p,i)=>{
   const g=c.createGain();g.gain.value=i===this.index+1?amp(p?p.offset+p.match:0):0;
   build(c,s,p).connect(g);g.connect(this.master);return g;
  });
  s.connect(this.dry);
  this.src=s;this.start=c.currentTime-this.pos;s.start(0,this.pos);this.onTransport?.();
 }
}
