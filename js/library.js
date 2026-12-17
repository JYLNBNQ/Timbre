// js/library.js
import {V} from './dsp.js';
import {signals,edges} from './signals.js';
export const categories={A:'器乐',B:'人声',C:'流行',D:'极限',T:'测试信号'};
const keys=['20-60','60-200','200-500','500-2k','2k-4k','4k-8k','8k-20k'];
const labels=['极低频','低频','中低频','中频','中高频','齿音高频','空气感'];
export const clampMatch=x=>Math.min(5,Math.max(-5,x));
const gains=new WeakMap();
const valid=x=>Number.isFinite(x)&&x>=0;

export function powerVector(raw){
 const v=raw?.parseval||raw,p=v?.p||v?.power2049;
 const low=v?.low??v?.lowEdgePower,high=v?.high??v?.highEdgePower;
 if(p?.length!==V.length||!valid(low)||!valid(high)||!p.every(valid))throw Error('功率谱数据无效');
 const ref=p.reduce((s,x)=>s+x,low+high);
 if(!valid(ref)||!ref)throw Error('曲目能量无效');
 return {sr:raw.sr||v.sr||48000,low,high,p:Float64Array.from(p),ref};
}

export function parseval(vector,profile){
 const a=profile.actual;
 let cache=gains.get(a);
 if(!cache){
  if(a.length!==V.length||!a.every(Number.isFinite))throw Error('目标响应无效');
  cache={linear:Float64Array.from(a,x=>10**(x/10)),values:new WeakMap()};
  gains.set(a,cache);
 }
 const {linear,values}=cache;
 if(values.has(vector))return values.get(vector);
 const {low,high,p,ref}=vector;
 let sim=low*linear[0]+high*linear[linear.length-1];
 for(let i=0;i<p.length;i++)sim+=p[i]*linear[i];
 const delta=clampMatch(10*Math.log10(ref/sim));
 values.set(vector,delta);
 return delta;
}

export function warmMatches(profiles,tracks){
 for(const p of profiles)for(const t of tracks)if(t.vector)parseval(t.vector,p);
}

// Fixed acoustic scales in dB. Independent of the headphone database.
const scaleDb=[5.0,3.2,2.2,1.5,1.8,2.2,2.2];

function normalize(values){
 const sum=values.reduce((s,x)=>s+x,0)||1;
 return values.map(x=>x/sum);
}

// Compute relative spectral prominence using only the music catalog.
function assignWeights(tracks){
 const shares=tracks.map(t=>{
  const db=t.spectrum?.bandDb;
  return normalize(keys.map(k=>Number.isFinite(db?.[k])?10**(db[k]/10):0));
 });

 const meanP=keys.map((_,b)=>shares.reduce((s,p)=>s+p[b],0)/tracks.length);

 tracks.forEach((t,i)=>{
  const focusSet=new Set(t.focusBands||[]);
  const rel=shares[i].map((p,b)=>p/(meanP[b]||1)*(focusSet.has(keys[b])?1.25:1));
  t.weights=normalize(rel);
 });
}

export function recommend(tracks,profiles){
 if(!profiles.length)return [];

 const square=keys.map(()=>0),counts=keys.map(()=>0);
 let b=0;

 // Include the original 0 dB response in the spread at every grid point.
 for(let i=0;i<V.length;i++){
  while(b<keys.length-1&&V[i]>=edges[b+1])b++;
  let lo=0,hi=0;
  for(const p of profiles){
   const x=p.actual[i];
   lo=Math.min(lo,x);
   hi=Math.max(hi,x);
  }
  square[b]+=(hi-lo)**2;
  counts[b]++;
 }

 const bandDiff=square.map((s,i)=>s/counts[i]/(scaleDb[i]**2));
 const maxBandDiff=Math.max.apply(null,bandDiff);

 if(maxBandDiff<=1e-6)return [];

 const scored=tracks.filter(t=>t.weights).map(track=>{
  const parts=track.weights.map((w,i)=>w*bandDiff[i]);
  const score=Math.sqrt(parts.reduce((s,x)=>s+x,0));
  const bestBand=parts.indexOf(Math.max.apply(null,parts));
  return {track,score,bestBand,reason:labels[bestBand]};
 }).filter(x=>x.score>1e-6).sort((a,b)=>b.score-a.score);

 if(!scored.length)return [];

 // Keep the strongest candidate, then favor distinct, meaningful bands.
 const top=[scored.shift()],usedBands=new Set([top[0].bestBand]);

 while(top.length<3&&scored.length){
  const i=scored.findIndex(x=>
   !usedBands.has(x.bestBand)&&bandDiff[x.bestBand]>=.25*maxBandDiff
  );

  // Fall back to the strongest remaining track for narrow-band differences.
  const [pick]=scored.splice(i<0?0:i,1);
  top.push(pick);
  usedBands.add(pick.bestBand);
 }

 return top;
}

async function json(path){
 const r=await fetch(path);
 if(!r.ok)throw Error(path+' · HTTP '+r.status);
 return r.json();
}

export async function loadLibrary(){
 const [catalog,analysis]=await Promise.all([
  json('music/catalog.json'),
  json('music/analysis_2049_all.json')
 ]);

 const found=new Map();

 function visit(v,key){
  if(!v||typeof v!=='object')return;
  const id=v.id||key;
  if(/^[ABCDT]\d\d$/.test(id)&&(v.files||v.titleZh)){
   if(!found.has(id)||v.files)found.set(id,Object.assign({},v,{id}));
   return;
  }
  for(const k of Object.keys(v))visit(v[k],k);
 }

 visit(catalog);

 const tracks=[];

 for(const t of found.values()){
  if(t.id.startsWith('T')||!t.files?.preview||!t.files.full)continue;

  const raw=analysis[t.id]||analysis.tracks?.[t.id];
  const vector=powerVector(raw||await json(t.files.analysis));
  const cues=t.cues||await json(t.files.cues);

  tracks.push(Object.assign({},t,{
   category:t.id[0],
   vector,
   cues:Array.isArray(cues)?cues:cues.cues||[],
   stems:t.stems??null
  }));
 }

 if(!tracks.length)throw Error('曲库未包含可播放曲目');

 // Signals are appended only after the music-only statistics are complete.
 assignWeights(tracks);

 tracks.sort((a,b)=>a.id.localeCompare(b.id));

 return tracks.concat(signals.map(s=>Object.assign({},s,found.get(s.id),{
  category:'T',
  cues:[],
  durationSec:s.durationSec
 })));
}

export function cueRange(cue,mode){
 if(!cue||mode==='preview'&&!cue.inPreview)return null;
 const start=mode==='preview'?cue.previewStartSec:cue.startSec;
 const end=mode==='preview'?cue.previewEndSec:cue.endSec;
 return valid(start)&&Number.isFinite(end)&&end>start?[start,end]:null;
}

export function mapTime(track,to,t){
 const offset=track.previewOffsetSec,dt=t-offset;
 if(to==='full')return offset+t;
 return dt>=0&&dt<=track.previewDurationSec?dt:0;
}
