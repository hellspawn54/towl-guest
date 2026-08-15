const {runChronicleCycle}=require("./chronicleService.js");
function startChronicleWorker(){
 let running=false;
 async function cycle(){if(running)return;running=true;try{await runChronicleCycle();}
 catch(e){
 console.error("[CHRONICLE ERROR]",{
  code:e.code,
  errno:e.errno,
  sqlState:e.sqlState,
  message:e.message,
  sql:e.sql,
  stack:e.stack
 });
}finally{running=false;}}
 setTimeout(cycle,20000);setInterval(cycle,15*60*1000);
 console.log("[CHRONICLE] Living World worker started");
}
module.exports={startChronicleWorker};
