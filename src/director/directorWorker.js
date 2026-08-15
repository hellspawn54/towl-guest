const {generateRecommendations}=require("./directorService.js");
function startDirectorWorker(){
 let running=false;
 async function cycle(){if(running)return;running=true;try{await generateRecommendations();}
 catch(e){console.error("[DIRECTOR]",e.message);}finally{running=false;}}
 setTimeout(cycle,30000);setInterval(cycle,10*60*1000);
 console.log("[DIRECTOR] Dynamic world worker started");
}
module.exports={startDirectorWorker};
