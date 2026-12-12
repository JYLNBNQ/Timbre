// js/guard.js
class Guard extends AudioWorkletProcessor {
 process(inputs,outputs){
  let hit=false;
  const input=inputs[0],out=outputs[0];
  for(let c=0;c<out.length;c++){
   const from=input[c]||input[0],to=out[c];if(!from)continue;
   for(let j=0;j<to.length;j++){
    const v=from[j];if(Math.abs(v)>.995)hit=true;
    to[j]=Math.max(-.995,Math.min(.995,v));
   }
  }
  if(hit&&(!this.last||currentFrame-this.last>sampleRate*.25)){this.last=currentFrame;this.port.postMessage(1)}
  return true;
 }
}
registerProcessor('timbre-guard',Guard);
