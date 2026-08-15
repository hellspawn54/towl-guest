const automation=require("./intelligenceAutomationService.js");

function startIntelligenceAutomation(){
  let running=false;

  async function cycle(){
    if(running)return;
    running=true;
    try{
      await automation.detectGroups();
      await automation.generateOperationsReport();
    }catch(error){
      console.error("[INTELLIGENCE AUTOMATION]",error.message);
    }finally{
      running=false;
    }
  }

  setTimeout(cycle,15000);
  setInterval(cycle,10*60*1000);
  console.log("[INTELLIGENCE AUTOMATION] Worker started");
}

module.exports={startIntelligenceAutomation};
