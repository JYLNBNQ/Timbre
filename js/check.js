// js/check.js
import {wearing,records,products,fit,classify,F,design,mid,bounds,node,response,preamp,V} from './dsp.js';
import {data} from './data.js';
const view=document.querySelector('pre'),btn=document.querySelector('button');
function assert(ok,msg){if(!ok)throw Error(msg)}
const all=Array.from(records.values()),x=all.filter(m=>['x3','m4','alba','amiron'].includes(m.headphoneId)).concat([wearing('e700'),wearing('h1i')]),dest=all.filter(m=>m.headphoneId!=='x3'||m.mode==='丹拿特调');
export async function run(rates,wear=x){
 const result=[];
 for(const f of [4000,6000,10000,16000]){
  const left=bounds(f-.001),right=bounds(f+.001);
  assert(left.every((v,i)=>Math.abs(v-right[i])<1e-6),'增益包络跳变');
 }
 for(const a of data.curves){
  const f=a.frequencyHz;
  assert(f.length>=100&&f[0]<=20&&f[f.length-1]>=20000&&f.length===a.amplitudeDb.length&&f.every((z,i)=>!i||z>f[i-1])&&a.amplitudeDb.every(Number.isFinite),a.curveId);
 }
 for(const id of ['e700','h1i']){
  const p=products.get(id);assert(p.measurementStatus==='UNAVAILABLE'&&p.simulationAvailable&&classify(wearing(id),x[0]).allowed&&!p.calibrationAvailable&&!p.measurementIds.length&&!classify(p,x[0]).allowed,id);
 }
 for(const id of ['m4','alba']){
  const [a,b]=all.filter(m=>m.headphoneId===id);
  assert(classify(a,b).cross&&design(a,b).theoretical.some(v=>Math.abs(v)>.01),id);
 }
 for(const rate of rates){
  const ctx=new OfflineAudioContext(1,1,rate);
  for(const a of wear){
   let max=0;
   for(const b of dest){
    const p=fit(ctx,a,b),q=design(a,b),rev=a.estimated?null:design(b,a);
    if(rev)assert(q.raw.every((v,i)=>Math.abs(v+rev.raw[i])<1e-6),'正反差');
    assert(Math.abs(mid(F,q.safe))<.00001&&Math.abs(p.mid)<.1,'对齐');
    assert(p.ps.length<=32&&p.ps.every(v=>v.f<6000||v.q<=1.2),'高频');
    if(a===b)assert(p.actual.every(v=>Math.abs(v)<.001),'自身');
    const fresh=response(p.ps.map(q=>node(ctx,q)),V,p.offset);
    assert(fresh.every((v,i)=>{const [lo,hi]=bounds(V[i]);return v>=lo-.001&&v<=hi+.001&&Math.abs(v-p.actual[i])<.0001}),'增益限制');
    assert(preamp([p])+p.peak<=-1.499,'安全余量');
    max=Math.max(max,p.metrics[1].fit);
    result.push([rate,a.measurementId,b.measurementId,p.metrics[1].fit,p.metrics[0].fit,p.metrics[0].total,p.mid,p.peak,p.cut,p.metrics[6].fit,p.ps.length]);
    if(result.length%4===0)await new Promise(r=>setTimeout(r,0));
   }
   if(view)view.textContent+=rate+' Hz · '+(['m4','alba','amiron'].includes(a.headphoneId)?products.get(a.headphoneId).displayName+' / '+a.source:a.mode||a.headphoneId)+' · '+dest.length+' 组 · 核心拟合最大 '+max.toFixed(3)+' dB\n';
  }
 }
 return result;
}
if(btn)btn.onclick=async()=>{
 btn.disabled=true;view.textContent='开始核验，浏览器会进行大量计算。\n';
 try{const rows=await run([44100,48000,96000]);view.textContent+='完成 '+rows.length+' 组 · 硬约束通过\n核心拟合超过 0.5 dB 的组合 '+rows.filter(r=>r[3]>.5).length+' 组'}
 catch(e){view.textContent+='失败 '+e.message}finally{btn.disabled=false}
};
