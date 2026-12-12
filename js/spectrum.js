// js/spectrum.js
const count=60;
export class Spectrum {
 constructor(player,canvas,toggle){
  this.player=player;
  this.canvas=canvas;
  this.toggle=toggle;
  this.level=new Float32Array(count);
  this.samples=player.meters.map(m=>new Float32Array(m.frequencyBinCount));
  const df=player.ctx.sampleRate/player.meters[0].fftSize;
  this.edges=Array.from({length:count+1},(_,i)=>20*1000**(i/count));
  // Fractional overlap shares unresolved bass bins between adjacent bands.
  this.bands=Array.from({length:count},(_,i)=>{
   const lo=this.edges[i]/df,hi=this.edges[i+1]/df,bins=[];
   for(let k=Math.max(1,Math.round(lo));k<Math.min(this.samples[0].length,hi+.5);k++){
    const weight=Math.min(hi,k+.5)-Math.max(lo,k-.5);
    if(weight>0)bins.push({k,weight:weight/Math.min(1,hi-lo)});
   }
   return bins;
  });
  this.tick=time=>{this.frame=0;this.paint(time)};
  player.onTransport=()=>this.wake();
  player.ctx.addEventListener('statechange',player.onTransport);
  toggle.addEventListener('change',player.onTransport);
  document.addEventListener('visibilitychange',()=>{
   if(document.hidden)this.stop();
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
 layers(grid,lines,X,h,d){
  this.grid=grid;
  this.lines=lines;
  this.x=this.edges.map(f=>X(f)*d);
  this.bottom=(h-24)*d;
  this.height=(h-32)*d;
  const fill=this.canvas.getContext('2d').createLinearGradient(0,8*d,0,this.bottom);
  fill.addColorStop(0,'rgba(151,203,216,.46)');
  fill.addColorStop(.6,'rgba(121,194,184,.31)');
  fill.addColorStop(1,'rgba(114,157,190,.13)');
  this.fill=fill;
  this.paint(performance.now());
 }
 paint(time){
  const g=this.canvas.getContext('2d'),live=this.running()&&!document.hidden;
  const dt=this.last?Math.max(0,time-this.last):16;
  this.last=time;
  const decay=Math.exp(-dt/78);
  const [left,right]=this.samples;
  if(live){
   this.player.meters[0].getFloatFrequencyData(left);
   this.player.meters[1].getFloatFrequencyData(right);
  }
  g.clearRect(0,0,this.grid.width,this.grid.height);
  g.drawImage(this.grid,0,0);
  g.fillStyle=this.fill;
  this.fading=false;
  for(let i=0;i<count;i++){
   let value=this.level[i]*decay;
   if(live){
    let power=0;
    const bins=this.bands[i];
    for(let j=0;j<bins.length;j++){
     const {k,weight}=bins[j];
     power+=weight*(10**(left[k]/10)+10**(right[k]/10))*.5;
    }
    value=Math.max(value,Math.min(1,(10*Math.log10(power)+64)/48));
   }
   this.level[i]=value<.002?0:value;
   if(!this.level[i])continue;
   this.fading=true;
   const width=this.x[i+1]-this.x[i];
   g.fillRect(this.x[i]+width*.09,this.bottom,width*.82,-this.height*value);
  }
  g.drawImage(this.lines,0,0);
  this.wake();
 }
}
