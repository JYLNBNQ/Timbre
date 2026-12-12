// js/dsp.js
import {data} from './data.js';
const index=(a,k)=>new Map(a.map(x=>[x[k],x]));
export const products=index(data.headphones,'headphoneId'), records=index(data.measurements,'measurementId');
const targets=index(data.targets,'targetId'),curves=index(data.curves,'curveId');
export const grid=(n,a=20,b=20000)=>Float64Array.from({length:n},(_,i)=>i===n-1?b:a*(b/a)**(i/(n-1)));
export const F=grid(241), V=grid(2049);
const log=Math.log2, clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
export function pchip(x,y,fs){
 const u=Array.from(x,log),n=u.length,h=[],d=[],s=[];
 if(n<3||y.length!==n)throw Error('曲线长度错误');
 for(let i=0;i<n-1;i++){
  h[i]=u[i+1]-u[i];d[i]=(y[i+1]-y[i])/h[i];
  if(!(h[i]>0)||!Number.isFinite(d[i]))throw Error('曲线无效');
 }
 function end(a,b,c,e){
  const v=((2*a+b)*c-a*e)/(a+b);
  return v*c<=0?0:c*e<0&&Math.abs(v)>3*Math.abs(c)?3*c:v;
 }
 s[0]=end(h[0],h[1],d[0],d[1]);
 for(let i=1;i<n-1;i++){
  const a=2*h[i]+h[i-1],b=2*h[i-1]+h[i];
  s[i]=d[i]*d[i-1]<=0?0:(a+b)/(a/d[i-1]+b/d[i]);
 }
 s[n-1]=end(h[n-2],h[n-3],d[n-2],d[n-3]);
 let j=0;
 return Float64Array.from(fs,f=>{
  const z=log(f);
  if(z<u[0]-1e-10||z>u[n-1]+1e-10)throw Error('曲线不覆盖指定频段');
  while(j<n-2&&z>u[j+1])j++;
  while(j>0&&z<u[j])j--;
  const t=(z-u[j])/h[j],v=1-t;
  return (1+2*t)*v*v*y[j]+t*t*(3-2*t)*y[j+1]+h[j]*t*v*(v*s[j]-t*s[j+1]);
 });
}
const cache=new Map();
function read(id){
 if(cache.has(id))return cache.get(id);
 const c=curves.get(id);
 if(!c||c.frequencyHz.length<100||c.frequencyMin>20||c.frequencyMax<20000)throw Error('曲线覆盖不足');
 const a=pchip(c.frequencyHz,c.amplitudeDb,F);
 cache.set(id,a);return a;
}
export function wearing(id,mode){
 const h=products.get(id);
 if(!h)return null;
 if(!h.estimateOnly)return records.get(mode)?.headphoneId===id?records.get(mode):null;
 const ref=data.wearingReferences.find(r=>r.referenceId===h.wearingReference&&r.formFactor===h.formFactor);
 if(!ref||!ref.targetIds.length)return null;
 return {measurementId:'estimate-'+id,headphoneId:id,formFactor:h.formFactor,estimated:true,originalSmoothing:'unknown',reference:ref,targetId:ref.referenceId};
}
export function classify(a,b){
 const blocked={level:4,label:'④ 暂无实测曲线 / 不可校准',allowed:false};
 for(const m of [a,b]){
  if(m===a&&m?.estimated&&products.get(m.headphoneId)?.estimateOnly&&m.reference===data.wearingReferences[0])continue;
  if(!m||!products.get(m.headphoneId)?.simulationAvailable||!records.has(m.measurementId)||!curves.has(m.rawCurveId))return blocked;
 }
 if(a.estimated){
  const t=targets.get(b.targetId);
  if(!t||t.rigId!==b.rigId||!curves.has(t.curveId)||!a.reference.targetIds.every(id=>curves.has(targets.get(id)?.curveId)))return blocked;
  return {allowed:true,level:4,cross:true,estimated:true,label:'使用平均基准估算'};
 }
 const cross=a.sourceId!==b.sourceId||a.rigId!==b.rigId||a.dataRepresentation!==b.dataRepresentation;
 const shape=a.formFactor!==b.formFactor;
 if(cross){
  const p=targets.get(a.targetId),q=targets.get(b.targetId);
  for(const m of [a,b]){
   const t=targets.get(m.targetId);
   if(!t||t.rigId!==m.rigId||t.formFactor!==m.formFactor||!curves.has(t.curveId)||!t.compatibilityGroup||p?.compatibilityGroup!==q?.compatibilityGroup)
    return {allowed:false,label:'参考曲线不足，当前组合不可计算'};
  }
 }
 return {allowed:true,cross,level:shape?3:cross?2:1,label:shape?'③ 跨形态有限'+(cross?' · 跨库估算':''):cross?'② 跨库估算':'① 同形态同库'};
}
export function mid(x,y){
 let v=0;
 for(let i=1;i<x.length;i++){
  const l=Math.max(x[i-1],500),r=Math.min(x[i],2000);
  if(l>=r)continue;
  const m=(y[i]-y[i-1])/log(x[i]/x[i-1]);
  v+=(y[i-1]+m*(log(l/x[i-1])+log(r/x[i-1]))/2)*log(r/l);
 }
 return v/2;
}
const mix=f=>{const t=clamp(log(f/4000)/log(1.5),0,1);return t*t*(3-2*t)};
function piece(f,a,b,c,d){
 if(f<6000)return a+(b-a)*mix(f);
 if(f<10000)return b;
 if(f<16000)return b+(c-b)*log(f/10000)/log(1.6);
 return c+(d-c)*log(Math.min(20000,f)/16000)/log(1.25);
}
export function bounds(f){
 const u=piece(f,6,3,2,1.5),l=piece(f,-12,-9,-6,-4);
 return [Math.max(l,f>=16000?-4:f>=10000?-6:f>=6000?-9:-12),Math.min(u,f>=16000?1.5:f>=10000?2:f>=6000?3:6)];
}
export function design(a,b){
 const info=classify(a,b);if(!info.allowed)throw Error(info.label);
 // Center each rig reference on its own 500–2000 Hz mean. Below 200 Hz
 // both references use the same shelf. Fade back to native from 200 to 500 Hz.
 function normalize(r,t){
  const center=mid(F,t);
  return r.map((v,i)=>{
   const u=clamp(log(F[i]/200)/log(2.5),0,1);
   const blend=u*u*(3-2*u);
   const shelf=5/(1+(F[i]/110)**2);
   return v-center-(1-blend)*shelf-blend*(t[i]-center);
  });
 }
 function deviation(m){
  if(m.estimated){
   const ts=m.reference.targetIds.map(id=>read(targets.get(id).curveId));
   const avg=new Float64Array(F.length);
   for(const t of ts){const mu=mid(F,t);t.forEach((v,i)=>avg[i]+=(v-mu)/ts.length)}
   return normalize(avg,avg);
  }
  const r=read(m.rawCurveId);
  if(!info.cross)return r;
  const t=read(targets.get(m.targetId).curveId);
  return normalize(r,t);
 }
 const w=deviation(a),d=deviation(b),raw=d.map((v,i)=>v-w[i]),mu=mid(F,raw);
 const theoretical=raw.map(v=>v-mu);
 const width=m=>m.originalSmoothing.includes('1/12')?1/12:m.originalSmoothing.includes('1/24')?1/24:0;
 const native=Math.min(width(a),width(b));
 const smooth=F.map((f,i)=>{
  const bw=f>=16000?1:f>=10000?.5:(1+3*mix(f))/12;
  const sd=Math.sqrt(Math.max(0,bw*bw-native*native))/2.35482;
  if(!sd)return theoretical[i];
  let num=0,den=0;
  for(let j=0;j<F.length;j++){
   const z=log(F[j]/f)/sd;if(Math.abs(z)>4)continue;
   const s=Math.exp(-z*z/2);num+=s*theoretical[j];den+=s;
  }
  return num/den;
 });
 const project=c=>smooth.map((v,i)=>{const [l,h]=bounds(F[i]);return clamp(v-c,l,h)});
 let left=-256,right=256;
 for(let j=0;j<44;j++){let c=(left+right)/2;if(mid(F,project(c))>0)left=c;else right=c}
 return {info,raw,theoretical,safe:project((left+right)/2)};
}
export function node(ctx,p){
 const q=ctx.createBiquadFilter();
 q.type=p.type;q.frequency.value=p.f;q.Q.value=p.q;q.gain.value=p.g;
 return q;
}
function one(q,x){
 const m=new Float32Array(x.length);
 q.getFrequencyResponse(Float32Array.from(x),m,new Float32Array(x.length));
 return Float64Array.from(m,v=>20*Math.log10(v));
}
export function response(nodes,x,offset=0){
 const y=new Float64Array(x.length).fill(offset);
 for(const q of nodes){
  const z=one(q,x);
  for(let i=0;i<x.length;i++)y[i]+=z[i];
 }
 if(!y.every(Number.isFinite))throw Error('超出可用奈奎斯特频带');
 return y;
}
const weight=f=>f<500?1:f<2000?1.5:f<4000?1.3:f<6000?.8:f<10000?.5:f<16000?.25:.1;
function optimize(ctx,safe,alt){
 const ps=[],ns=[],basis=[],parts=[],sum=new Float64Array(F.length);
 function insert(type,f,q){
  const p={type,f,q,g:0},b=node(ctx,p);b.gain.value=1;
  ps.push(p);ns.push(b);basis.push(one(b,F));parts.push(new Float64Array(F.length));b.gain.value=0;
 }
 insert('lowshelf',alt?64:45,1);
 for(const f of grid(18,alt?21:26,alt?3860:3930))insert('peaking',f,f<100?2.2:alt?2.35:2.65);
 insert('peaking',4670,1.6);insert('peaking',5500,1.15);insert('peaking',7100,1);
 insert('peaking',9600,.75);insert('highshelf',12100,1);
 const weights=F.map(weight),limits=Array.from(F,bounds);
 for(let pass=0;pass<70;pass++){
  const bias=mid(F,sum);
  for(let step=0;step<ps.length;step++){
   const j=pass%2?ps.length-step-1:step,p=ps[j],u=basis[j];
   let dot=0,norm=.015;
   for(let i=0;i<F.length;i++){
    const v=sum[i]-bias,[lo,hi]=limits[i],over=v>hi?v-hi:v<lo?v-lo:0;
    const w=weights[i],pen=over?Math.min(90,pass*2):0;
    dot+=u[i]*((safe[i]-v)*w-pen*over);norm+=u[i]*u[i]*(w+pen);
   }
   const [low,high]=bounds(p.f);
   p.g=clamp(p.g+.9*(dot-.004*p.g)/norm,low,high);
   ns[j].gain.value=p.g;
   const fresh=one(ns[j],F);
   for(let i=0;i<F.length;i++)sum[i]+=fresh[i]-parts[j][i];
   parts[j]=fresh;
  }
  if([8,15,22,29,36,43,50,57].includes(pass)){
   let best=-1,score=.17;const drift=mid(F,sum);
   for(let i=0;F[i]<4000;i++){
    const x=F[i],v=Math.abs(safe[i]-sum[i]+drift)*weights[i];
    if(v>score&&!ps.some(p=>Math.abs(log(p.f/x))<.094)){score=v;best=x}
   }
   if(best>0)insert('peaking',best,best<100?3:4.6);
  }
 }
 return {ps,ns};
}
function scan(ns,rate){
 const x=Array.from(grid(8193,1,rate/2));x.push(0,4000,6000,10000,16000,20000);
 x.sort((a,b)=>a-b);
 const y=response(ns,x),extra=[];
 for(let i=1;i<x.length-1;i++){
  if((y[i]>y[i-1]&&y[i]>=y[i+1])||(y[i]<y[i-1]&&y[i]<=y[i+1]))
   for(let j=1;j<10;j++)extra.push(x[i-1]+(x[i+1]-x[i-1])*j/10);
 }
 const z=extra.length?response(ns,extra):[];
 return {x:x.concat(extra),y:Array.from(y).concat(Array.from(z))};
}
export const bands=[['全频',20,20000],['核心',20,4000],['低频',20,200],['中频',200,2000],['中高频',2000,4000],['过渡',4000,6000],['高频',6000,20000]];
function errors(th,safe,act){
 return bands.map(([name,l,h])=>{
  let n=0,t=0,e=0,c=0,peak=0;
  V.forEach((f,i)=>{
   if(f<l||f>h)return;
   n++;t+=(act[i]-th[i])**2;e+=(act[i]-safe[i])**2;c+=(safe[i]-th[i])**2;peak=Math.max(peak,Math.abs(act[i]-th[i]));
  });
  return {name,l,h,total:Math.sqrt(t/n),fit:Math.sqrt(e/n),constraint:Math.sqrt(c/n),peak};
 });
}
function trial(ctx,a,b,alt){
 if(ctx.sampleRate<40000)throw Error('当前采样率不足 40 kHz，完整模拟已停用');
 const d=design(a,b),{ps,ns}=optimize(ctx,d.safe,alt);
 let offset=0,peak=0,cut=0;
 for(let k=0;k<12;k++){
  offset=-mid(V,response(ns,V));
  const {x,y}=scan(ns,ctx.sampleRate);
  let ratio=1,hf=0,hcut=0;peak=-Infinity;cut=Infinity;
  for(let i=0;i<x.length;i++){
   const v=y[i]+offset,[l,h]=bounds(x[i]);
   if(x[i]>=15500&&v<l)hcut=Math.max(hcut,l-v);
   if(x[i]>11000&&v>h)hf=Math.max(hf,v-h);
   peak=Math.max(peak,v);cut=Math.min(cut,v);
   if(v>h)ratio=Math.min(ratio,h/v);
   if(v<l)ratio=Math.min(ratio,l/v);
  }
  if(ratio===1)break;
  if((hf>0||hcut>0)&&k<4){
   const j=ps.findIndex(p=>p.type==='highshelf');
   ps[j].g=clamp(ps[j].g+(hf>0?-hf*1.25-.012:hcut*1.15+.012),-6,2);ns[j].gain.value=ps[j].g;continue;
  }
  if(k===11)throw Error('增益约束未收敛，已阻止播放');
  ps.forEach((p,i)=>{p.g*=ratio*.998;ns[i].gain.value=p.g});
 }
 const theoretical=pchip(F,d.theoretical,V),safe=pchip(F,d.safe,V),actual=response(ns,V,offset);
 return {id:b.measurementId,wear:a.measurementId,rate:ctx.sampleRate,info:d.info,ps,offset,peak,cut,theoretical,safe,actual,mid:mid(V,actual),metrics:errors(theoretical,safe,actual)};
}
export function preamp(profiles){
 return -1.5-profiles.reduce((v,p)=>Math.max(v,p.peak+(p.match||0),p.trackPeak??-Infinity),0);
}

export function fit(ctx,a,b){
 const p=trial(ctx,a,b,false);
 if(p.metrics[1].fit<=.5)return p;
 const q=trial(ctx,a,b,true);
 return q.metrics[1].fit<p.metrics[1].fit?q:p;
}
