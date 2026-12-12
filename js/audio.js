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
function analyze(buf,skip=0){
 let energy=0,peak=0;
 for(let j=0;j<buf.numberOfChannels;j++){
  const z=buf.getChannelData(j);
  for(let i=skip;i<z.length;i++){
   const v=z[i];if(i<buf.sampleRate*25)energy+=v*v;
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
  this.guard=this.protect();
 }
 async protect(){
  const c=this.ctx;
  try{
   if(!c.audioWorklet)throw Error();
   await c.audioWorklet.addModule(new URL('./guard.js',import.meta.url));
   const q=new AudioWorkletNode(c,'timbre-guard',{outputChannelCount:[2]});
   q.port.onmessage=()=>{this.extra+=2;this.master.gain.setTargetAtTime(amp(this.db-this.extra),c.currentTime,.006);this.info('峰值保护触发 · 额外衰减 '+this.extra+' dB')};
   this.master.connect(q).connect(c.destination);
  }catch{
   const q=c.createWaveShaper();q.curve=Float32Array.of(-.995,0,.995);
   this.master.connect(q).connect(c.destination);this.fallback=true;
  }
 }
 tell(){return this.src?(this.ctx.currentTime-this.start)%this.buf.duration:this.pos}
 stop(){
  if(this.src){this.pos=this.tell();this.src.stop();this.src.disconnect();this.src=null}
  for(const g of this.gains||[])g.disconnect();
  this.gains=[];
 }
 reset(){this.generation++;this.stop();this.profiles=[];this.ready=false;this.index=-1;this.extra=0}
 async prepare(profiles,match){
  this.reset();
  const token=this.generation,buf=this.buf,c=this.ctx,ref=analyze(buf);
  this.profiles=profiles;
  await this.guard;
  for(const p of profiles){
   if(token!==this.generation)return false;
   if(p.sound!==buf){
    let peak=0,energy=0;
    const sr=c.sampleRate;
    for(let start=0;start<buf.length;start+=30*sr){
     const from=Math.max(0,start-sr),end=Math.min(buf.length,start+30*sr);
     const off=new OfflineAudioContext(buf.numberOfChannels,end-from,sr);
     const s=off.createBufferSource();s.buffer=buf;
     build(off,s,p).connect(off.destination);s.start(0,from/sr);
     const result=analyze(await off.startRendering(),start-from);
     if(token!==this.generation)return false;
     if(!start)energy=result.energy;
     peak=Math.max(peak,result.peak);
    }
    p.energy=energy*amp(2*p.offset);p.max=peak*amp(p.offset);p.sound=buf;
   }
   p.match=match&&ref.energy>1e-12&&p.energy>1e-12?Math.min(5,Math.max(-5,10*Math.log10(ref.energy/p.energy))):0;
   p.trackPeak=20*Math.log10(Math.max(1e-9,p.max))+p.match;
  }
  if(token!==this.generation)return false;
  this.db=Math.min(preamp(profiles),-1.5-20*Math.log10(Math.max(1,ref.peak)));
  this.master.gain.cancelScheduledValues(c.currentTime);this.master.gain.value=amp(this.db);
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
  this.src=s;this.start=c.currentTime-this.pos;s.start(0,this.pos);
 }
}
