const axios=require("axios");

const API_BASE="https://api.nitrado.net";

function required(name){
  const value=process.env[name];
  if(!value)throw new Error(`${name}_MISSING`);
  return value;
}

async function apiRequest(method,path,params=null){
  const token=required("NITRADO_API_TOKEN");
  const response=await axios({
    method,
    url:`${API_BASE}${path}`,
    headers:{Authorization:`Bearer ${token}`},
    params,
    timeout:30000,
  });

  if(response.data?.status&&response.data.status!=="success"){
    throw new Error(`NITRADO_API_ERROR: ${JSON.stringify(response.data)}`);
  }

  return response.data;
}

function normaliseList(content){
  return String(content||"")
    .split(/\r?\n/)
    .map(value=>value.trim())
    .filter(Boolean);
}

async function syncGamertag(gamertag,action="add"){
  const serviceId=required("NITRADO_SERVICE_ID");
  const settings=await apiRequest("GET",`/services/${serviceId}/gameservers/settings`);
  const current=normaliseList(settings.data?.settings?.general?.bans||"");
  const wanted=String(gamertag||"").trim();
  const lower=wanted.toLowerCase();

  let next;
  if(action==="remove"){
    next=current.filter(item=>item.toLowerCase()!==lower);
  }else{
    next=current.some(item=>item.toLowerCase()===lower)
      ? current
      : [...current,wanted];
  }

  const body=next.join("\r\n");
  await apiRequest("POST",`/services/${serviceId}/gameservers/settings`,{
    category:"general",
    key:"bans",
    value:body,
  });

  const refreshed=await apiRequest("GET",`/services/${serviceId}/gameservers/settings`);
  const verified=normaliseList(refreshed.data?.settings?.general?.bans||"");
  const present=verified.some(item=>item.toLowerCase()===lower);
  if(action==="add"&&!present)throw new Error("NITRADO_SETTINGS_BANLIST_VERIFY_ADD_FAILED");
  if(action==="remove"&&present)throw new Error("NITRADO_SETTINGS_BANLIST_VERIFY_REMOVE_FAILED");

  return {
    remotePath:"settings:general.bans",
    action,
    gamertag:wanted,
    entries:verified.length,
    changed:next.join("\n")!==current.join("\n"),
    verified:true
  };
}

module.exports={syncGamertag};
