/* All native layer writers share one small main-thread budget per frame. */
const LayerRenderBudget=(()=>{
  let start=null,pending=null;
  return{
    milliseconds:3,
    shouldYield(){const now=performance.now();if(start===null)start=now;return now-start>=this.milliseconds;},
    async pause(){do{await this.nextFrame();}while(this.shouldYield());},
    nextFrame(){if(!pending)pending=new Promise(resolve=>requestAnimationFrame(()=>{start=performance.now();pending=null;resolve();}));return pending;}
  };
})();
if(typeof module!=='undefined')module.exports=LayerRenderBudget;
