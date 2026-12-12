// js/spectrum.js
const count=60;
const marks=[31,63,125,250,500,1000,2000,4000,6300,10000,16000];
export class Spectrum {
 constructor(player,canvas,toggle){
  this.player=player;
  this.canvas=canvas;
  this.toggle=toggle;
  this.level=new Float32Array(count);this.cache=new WeakMap();
  this.power=new Float64Array(count);
  this.original=new Float32Array(marks.length);
  this.simulated=new Float32Array(marks.length);
  this.samples=player.meters.map(m=>new Float32Array(m.frequencyBinCount));
  const df=player.ctx.sampleRate/player.meters[0].fftSize;
  this.edges=Array.from({length:count+1},(_,i)=>20*1000**(i/count));
  // Fractional overlap shares unresolved bass bins between adjacent bands.
  this.bands=Array.from({length:count},(_,i)=>{
   const lo=this.edges[i]/df,hi=this.edges[i+1]/df,bins=[];
   for(let k=Math.max(1,Math.round(lo));k<Math.min(this.samples[0].length,hi+.5);k++){
    const weight=Math.min(hi,k+.5)-Math.max(lo,k-.5);
    if(weight>0)bins.push({k,weight});
   }
   return bins;
  });
  // Average linear band powers over a centered octave, including partial edge bands.
  this.windows=marks.map(f=>{
   const center=Math.log2(f),weights=[];
   let sum=0;
   for(let i=0;i<count;i++){
    const span=Math.min(center+.5,Math.log2(this.edges[i+1]))-
               Math.max(center-.5,Math.log2(this.edges[i]));
    if(span>0){weights.push({i,span});sum+=span}
   }
   for(const w of weights)w.span/=sum;
   return weights;
  });
  this.tick=time=>{this.frame=0;this.paint(time)};
  player.onTransport=()=>this.wake();
  player.ctx.addEventListener('statechange',player.onTransport);
  toggle.addEventListener('change',player.onTransport);
  document.addEventListener('visibilitychange',()=>{
   if(document.hidden){this.stop();if(this.grid)this.paint(performance.now())}
   else if(this.grid)this.paint(performance.now());
  });
 }
 running(){
  return this.toggle.checked && this.player.src && this.player.ctx.state==='running';
 }
 wake(){
  if(this.grid&&!document.hidden&&!this.frame&&(this.running()||this.fading))
   this.frame=requestAnimationFrame(this.tick);
 }
 stop(){
  if(this.frame)cancelAnimationFrame(this.frame);
  this.frame=this.last=0;
  this.fading=false;
  this.level.fill(0);
 }
 clear(){
  this.stop();
  this.grid=this.lines=null;
  this.canvas.getContext('2d').clearRect(0,0,this.canvas.width,this.canvas.height);
 }
 axis(g,w,h){
  g.save();
  g.font='10px system-ui';
  g.fillStyle='#9bb1bd';
  g.textAlign='right';
  for(let i=0;i<=4;i++){
   const y=8+(h-32)*i/4;
   g.fillRect(w-32,y,3,1);
   g.fillText(String(-16-i*12),w-2,y+3);
  }
  g.restore();
 }
 offsets(p){
  let entry=this.cache.get(p);
  if(!entry||entry.match!==p.match){
   const a=p.actual,db=new Float32Array(count);
   // actual includes the fitted offset. Both axes are logarithmic in frequency.
   for(let i=0;i<count;i++){
    const k=(i+.5)*(a.length-1)/count,j=Math.floor(k);
    db[i]=a[j]+(a[j+1]-a[j])*(k-j)+p.match;
   }
   const anchors=marks.map(f=>{
    const k=Math.log10(f/20)*(a.length-1)/3,j=Math.floor(k);
    return a[j]+(a[j+1]-a[j])*(k-j)+p.match;
   });
   entry={match:p.match,db,anchors};
   this.cache.set(p,entry);
  }
  return entry;
 }
 layers(grid,lines,X,h,d,order,selected,color){
  this.grid=grid;
  this.lines=lines;
  this.x=this.edges.map(X);
  this.bottom=h-24;
  this.height=h-32;
  this.d=d;
  this.mx=marks.map(X);
  this.active=selected?this.offsets(selected):null;
  this.ink=selected?color(order.indexOf(selected)):'#c1cbd4';
  this.paint(performance.now());
 }
 sample(){
  const [left,right]=this.samples;
  this.player.meters[0].getFloatFrequencyData(left);
  this.player.meters[1].getFloatFrequencyData(right);
  for(let i=0;i<count;i++){
   let power=0;
   const bins=this.bands[i];
   for(let j=0;j<bins.length;j++){
    const {k,weight}=bins[j];
    power+=weight*(10**(left[k]/10)+10**(right[k]/10))*.5;
   }
   // One-sided Blackman power, referenced to a full-scale sine.
   this.power[i]=power*4/.3046;
   this.level[i]=10*Math.log10(this.power[i]);
  }
 }
 size(i,target){
  const db=this.level[i]+(target?target.db[i]:0);
  return this.height*this.fade*Math.min(1,Math.max(0,(db+64)/48));
 }
 contour(g,ys,ink,alpha){
  g.globalAlpha=alpha*this.fade;
  g.strokeStyle=g.fillStyle=ink;
  g.lineWidth=1.9;
  g.lineJoin='round';
  g.beginPath();
  g.moveTo(this.mx[0],ys[0]);
  for(let i=1;i<marks.length;i++)g.lineTo(this.mx[i],ys[i]);
  g.stroke();
  g.beginPath();
  for(let i=0;i<marks.length;i++){
   g.moveTo(this.mx[i]+2.25,ys[i]);
   g.arc(this.mx[i],ys[i],2.25,0,2*Math.PI);
  }
  g.fill();
 }
 compare(g){
  const a=this.original,b=this.simulated,x=this.mx;
  const scale=this.height*this.fade/48;
  for(let j=0;j<marks.length;j++){
   const weights=this.windows[j];
   let power=0;
   for(let k=0;k<weights.length;k++){
    const w=weights[k];
    power+=this.power[w.i]*w.span;
   }
   const db=10*Math.log10(power)+64;
   a[j]=this.bottom-scale*Math.min(48,Math.max(0,db));
   if(this.active)b[j]=this.bottom-scale*Math.min(48,Math.max(0,db+this.active.anchors[j]));
  }
  if(this.active){
   g.fillStyle=this.ink;
   g.globalAlpha=.115*this.fade;
   g.beginPath();
   g.moveTo(x[0],a[0]);
   for(let i=1;i<x.length;i++)g.lineTo(x[i],a[i]);
   for(let i=x.length-1;i>=0;i--)g.lineTo(x[i],b[i]);
   g.closePath();
   g.fill('evenodd');
  }
  this.contour(g,a,'#ffffff',.89);
  if(this.active)this.contour(g,b,this.ink,.76);
 }
 paint(time){
  const g=this.canvas.getContext('2d'),live=this.running()&&!document.hidden;
  if(live){
   this.sample();
   this.fade=1;
   this.last=time;
  }else{
   this.fade=this.last?Math.exp(-Math.max(0,time-this.last)/78):0;
  }
  this.fading=this.fade>.003;
  g.clearRect(0,0,this.grid.width,this.grid.height);
  g.drawImage(this.grid,0,0);
  if(this.fading){
   g.save();
   g.scale(this.d,this.d);
   g.fillStyle=this.ink;
   g.globalAlpha=(this.active ? .25 : .19)*this.fade;
   for(let i=0;i<count;i++){
    const width=this.x[i+1]-this.x[i];
    g.fillRect(this.x[i]+width*.09,this.bottom,width*.82,-this.size(i,this.active));
   }
   this.compare(g);
   g.restore();
  }
  g.drawImage(this.lines,0,0);
  this.wake();
 }
}
