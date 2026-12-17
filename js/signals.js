// js/signals.js
export const edges=[20,60,200,500,2000,4000,8000,20000];
export const tones=[31,63,125,250,500,1000,2000,4000,6300,10000,16000];
const bass=[20,25,31.5,40,50,63],tau=2*Math.PI;
export const signals=['粉红噪声','对数扫频','合成和弦','极低频阶梯','七频段带限粉噪','11 点中心纯音','脉冲与底鼓','声道与相位'].map((titleZh,i)=>({
 id:'T0'+(i+1),category:'T',titleZh,durationSec:i===4?14:12,cues:[],stems:null
}));
export function phaseLabel(id,t){
 if(id==='T04')return bass[Math.floor(t/2)%6]+' Hz';
 if(id==='T05'){const i=Math.floor(t/2)%7;return edges[i]+'–'+edges[i+1]+' Hz'}
 if(id==='T06')return tones[Math.floor(t*11/12)%11]+' Hz';
 if(id==='T08')return ['左声道','右声道','双声道同相','双声道反相'][Math.floor(t/3)%4];
 return '';
}
const fade=(t,len,sec=.025)=>Math.sin(Math.PI*.5*Math.max(0,Math.min(1,t/sec,(len-t)/sec)))**2;
// Random-phase Fourier synthesis, power per bin proportional to 1/f.
// Conjugate pairs give a real waveform. Overall scale is set by band RMS.
function pinkBand(z,start,sr,lo,hi){
 const size=2*sr,N=2**Math.ceil(Math.log2(size));
 const x=new Float64Array(N),y=new Float64Array(N);
 for(let k=Math.ceil(lo*N/sr);k<Math.min(hi*N/sr,N/2);k++){
  const p=tau*Math.random(),a=Math.sqrt(-Math.log(Math.max(1e-12,Math.random()))/k);
  x[k]=x[N-k]=a*Math.cos(p);y[k]=a*Math.sin(p);y[N-k]=-y[k];
 }
 for(let i=1,j=0;i<N;i++){
  let bit=N>>1;
  while(j&bit){j^=bit;bit>>=1}
  j^=bit;
  if(i<j){const a=x[i],b=y[i];x[i]=x[j];y[i]=y[j];x[j]=a;y[j]=b}
 }
 for(let half=1;half<N;half*=2){
  const c=Math.cos(Math.PI/half),s=Math.sin(Math.PI/half);
  for(let i=0;i<N;i+=2*half){
   let a=1,b=0;
   for(let u=i;u<i+half;u++){
    const v=u+half,re=a*x[v]-b*y[v],im=a*y[v]+b*x[v];
    x[v]=x[u]-re;y[v]=y[u]-im;x[u]+=re;y[u]+=im;
    const next=a*c-b*s;b=b*c+a*s;a=next;
   }
  }
 }
 let sum=0;
 for(let i=0;i<size;i++)sum+=x[i]*x[i];
 const scale=.048/Math.sqrt(sum/size||1);
 for(let i=0;i<size;i++)z[start+i]=x[i]*scale*fade(i/sr,2,.04);
}
export function signal(ctx,id){
 const item=signals.find(s=>s.id===id);
 if(!item)throw Error('未知测试信号');
 const sr=ctx.sampleRate,sec=item.durationSec,n=sr*sec,buf=ctx.createBuffer(2,n,sr);
 const h=Math.log(Math.min(20000,sr*.47)/20)/12;
 let peak=0;
 for(let j=0;j<2;j++){
  const z=buf.getChannelData(j);
  let a=0,c=0,d=0;
  if(id==='T05'){
   for(let k=0;k<7;k++)pinkBand(z,k*2*sr,sr,edges[k],edges[k+1]);
  }else for(let i=0;i<n;i++){
   const t=i/sr;
   let v=0;
   if(id==='T01'){
    const r=Math.random()*2-1;
    a=.99765*a+r*.099046;c=.963*c+r*.2965164;d=.57*d+r*1.0526913;
    v=(a+c+d+r*.1848)*.037;
   }else if(id==='T02'){
    v=.11*Math.sin(tau*20*Math.expm1(h*t)/h);
   }else if(id==='T03'){
    const u=t%3,root=[48,45,41,43][Math.floor(t/3)];
    for(const step of [0,7,12,16,19,24]){
     const f=440*2**((root+step-69)/12),phase=tau*f*u;
     v+=.046*Math.exp(-u*(.7+step/21))*(Math.sin(phase)+.34*Math.sin(phase*2+j*.05)+.12*Math.sin(phase*3));
    }
    v*=Math.min(1,u*55,(3-u)*8);
   }else if(id==='T04'||id==='T06'){
    const fs=id==='T04'?bass:tones,len=sec/fs.length,k=Math.min(fs.length-1,Math.floor(t/len)),u=t-len*k;
    v=.13*Math.sin(tau*fs[k]*u)*fade(u,len,.045);
   }else if(id==='T07'){
    const u=t%.5;
    v=(.20*Math.sin(tau*(55*u+110*(1-Math.exp(-35*u))/35))*Math.exp(-10*u)
      +.054*Math.sin(tau*2300*u)*Math.exp(-260*u))*fade(u,.5,.001);
   }else{
    const k=Math.floor(t/3),u=t%3;
    v=.12*Math.sin(tau*440*u)*fade(u,3)*(k<2?Number(k===j):k===3&&j?-1:1);
   }
   z[i]=v*Math.min(1,t*12,(sec-t)*12);
  }
  for(const v of z)peak=Math.max(peak,Math.abs(v));
 }
 if(peak>.25)for(let ch=0;ch<2;ch++){
  const z=buf.getChannelData(ch);
  for(let i=0;i<n;i++)z[i]*=.25/peak;
 }
 return buf;
}
