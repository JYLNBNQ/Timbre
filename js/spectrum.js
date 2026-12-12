// js/spectrum.js
const count=60;
export class Spectrum {
 constructor(player,canvas,toggle){
  this.player=player;
  this.canvas=canvas;
  this.toggle=toggle;
  this.level=new Float32Array(count);this.cache=new WeakMap();this.dash=[4,3];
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
   entry={match:p.match,db};
   this.cache.set(p,entry);
  }
  return entry.db;
 }
 layers(grid,lines,X,h,d,order,selected,color){
  this.grid=grid;
  this.lines=lines;
  this.x=this.edges.map(X);
  this.bottom=h-24;
  this.height=h-32;
  this.d=d;
  this.targets=[];
  this.active=null;
  order.forEach((p,i)=>{
   if(!p)return;
   const target={ink:color(i),db:this.offsets(p)};
   this.targets.push(target);
   if(p===selected)this.active=target;
  });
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
   this.level[i]=10*Math.log10(power*4/.3046);
  }
 }
 size(i,target){
  const db=this.level[i]+(target?target.db[i]:0);
  return this.height*this.fade*Math.min(1,Math.max(0,(db+64)/48));
 }
 contour(g,target){
  g.strokeStyle=target?target.ink:'#eef4fa';
  g.globalAlpha=(target ? .52 : .72)*this.fade;
  if(!target)g.setLineDash(this.dash);
  g.lineWidth=1.3;
  g.beginPath();
  let prev=0;
  for(let i=0;i<count;i++){
   const value=this.size(i,target),x=(this.x[i]+this.x[i+1])/2;
   if(!i||(!prev&&!value))g.moveTo(x,this.bottom-value);
   else g.lineTo(x,this.bottom-value);
   prev=value;
  }
  g.stroke();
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
   g.fillStyle=this.active?this.active.ink:'#c1cbd4';
   g.globalAlpha=(this.active ? .25 : .19)*this.fade;
   for(let i=0;i<count;i++){
    const width=this.x[i+1]-this.x[i];
    g.fillRect(this.x[i]+width*.09,this.bottom,width*.82,-this.size(i,this.active));
   }
   if(this.active)this.contour(g,null);
   else for(let i=0;i<this.targets.length;i++)this.contour(g,this.targets[i]);
   g.restore();
  }
  g.drawImage(this.lines,0,0);
  this.wake();
 }
}
