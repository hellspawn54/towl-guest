const {
  splitRemotePath,
  downloadRemoteText,
  uploadRemoteText,
}=require("./fileServer");

function required(name){
  const value=process.env[name];
  if(!value)throw new Error(`${name}_MISSING`);
  return value;
}

function remoteParts(){
  return splitRemotePath(required("NITRADO_BANLIST_REMOTE_PATH"));
}

function normaliseList(content){
  return String(content||"")
    .split(/\r?\n/)
    .map(value=>value.trim())
    .filter(Boolean);
}

async function syncGamertag(gamertag,action="add"){
  const parts=remoteParts();
  const current=normaliseList(await downloadRemoteText(parts.full));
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

  const body=next.length?`${next.join("\n")}\n`:"";
  await uploadRemoteText(parts.path,parts.name,body);
  const verified=normaliseList(await downloadRemoteText(parts.full));
  const present=verified.some(item=>item.toLowerCase()===lower);
  if(action==="add"&&!present)throw new Error("NITRADO_BANLIST_VERIFY_ADD_FAILED");
  if(action==="remove"&&present)throw new Error("NITRADO_BANLIST_VERIFY_REMOVE_FAILED");

  return {
    remotePath:parts.full,
    action,
    gamertag:wanted,
    entries:verified.length,
    changed:next.join("\n")!==current.join("\n"),
    verified:true
  };
}

module.exports={syncGamertag};
