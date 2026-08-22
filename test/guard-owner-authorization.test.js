const test=require("node:test");
const assert=require("node:assert/strict");

let activeDb=null;
const dbProxy={query(...args){return activeDb.query(...args);}};
const databasePath=require.resolve("../src/database.js");
require.cache[databasePath]={id:databasePath,filename:databasePath,loaded:true,exports:dbProxy};

const checksPath=require.resolve("../src/guard/guardBaseChecks.js");
require.cache[checksPath]={
  id:checksPath,
  filename:checksPath,
  loaded:true,
  exports:{activeBaseMembershipForPlayer:async()=>null}
};

const guardCommand=require("../src/commands/guard.js");

function interaction({sub,userId="owner-discord",base="Home",gamertag="Guest",name="Renamed"}){
  const replies=[];
  return {
    user:{id:userId},
    options:{
      getSubcommand:()=>sub,
      getString:key=>({base,gamertag,name})[key]
    },
    replies,
    async reply(payload){replies.push(payload);return payload;}
  };
}

function fakeDb({requester="Owner Name",baseOwner="OwnerName",ownerDiscordId="owner-discord"}={}){
  const writes=[];
  const base={
    id:7,
    name:"Home",
    owner_gamertag:baseOwner,
    owner_discord_id:ownerDiscordId,
    map_key:"chernarusplus",
    status:"active",
    rule_key:"white_deer",
    radius:100,
    world_x:10,
    world_y:20,
    world_entity_id:19
  };
  return {
    writes,
    async query(sql,params=[]){
      if(sql.includes("SELECT xbox_gamertag FROM players"))return [[{xbox_gamertag:requester}]];
      if(sql.includes("FROM server_settings"))return [[{setting_value:"dayzOffline.chernarusplus"}]];
      if(sql.includes("FROM guard_bases b")&&sql.includes("JOIN guard_base_members"))return [[base]];
      if(sql.includes("SELECT discord_id FROM players"))return [[{discord_id:"guest-discord"}]];
      if(/^\s*(INSERT|UPDATE|DELETE)/.test(sql)){
        writes.push({sql,params});
        return [{affectedRows:1}];
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }
  };
}

async function run(options,dbOptions){
  activeDb=fakeDb(dbOptions);
  const i=interaction(options);
  await guardCommand.execute(i);
  return {interaction:i,db:activeDb};
}

test("owner can /guard allow",async()=>{
  const {db}=await run({sub:"allow"});
  assert.equal(db.writes.length,1);
  assert.match(db.writes[0].sql,/INSERT INTO guard_base_members/);
});

test("non-owner member cannot /guard allow",async()=>{
  const {interaction:i,db}=await run({sub:"allow",userId:"member-discord"},{requester:"Member",baseOwner:"Owner",ownerDiscordId:"owner-discord"});
  assert.equal(db.writes.length,0);
  assert.match(i.replies[0].content,/Only the base owner/);
});

test("owner can /guard remove",async()=>{
  const {db}=await run({sub:"remove"});
  assert.equal(db.writes.length,1);
  assert.match(db.writes[0].sql,/DELETE FROM guard_base_members/);
});

test("non-owner member cannot /guard remove",async()=>{
  const {interaction:i,db}=await run({sub:"remove",userId:"member-discord"},{requester:"Member",baseOwner:"Owner",ownerDiscordId:"owner-discord"});
  assert.equal(db.writes.length,0);
  assert.match(i.replies[0].content,/Only the base owner/);
});

test("owner can /guard rename",async()=>{
  const {db}=await run({sub:"rename"});
  assert.equal(db.writes.length,2);
  assert.match(db.writes[0].sql,/UPDATE guard_bases/);
  assert.match(db.writes[1].sql,/UPDATE world_entities/);
});

test("non-owner member cannot /guard rename",async()=>{
  const {interaction:i,db}=await run({sub:"rename",userId:"member-discord"},{requester:"Member",baseOwner:"Owner",ownerDiscordId:"owner-discord"});
  assert.equal(db.writes.length,0);
  assert.match(i.replies[0].content,/Only the base owner/);
});

test("/guard bases remains accessible to legitimate members",async()=>{
  const {interaction:i,db}=await run({sub:"bases",userId:"member-discord"},{requester:"Member",baseOwner:"Owner",ownerDiscordId:"owner-discord"});
  assert.equal(db.writes.length,0);
  assert.match(i.replies[0].content,/Home/);
});

test("owner identity normalization accepts case and spacing variants",async()=>{
  const {db}=await run({sub:"rename",name:"New Home"},{requester:"  Ow NeR Name ",baseOwner:"ownername",ownerDiscordId:"owner-discord"});
  assert.equal(db.writes.length,2);
});

test("mismatched stored owner Discord identity is rejected",async()=>{
  const {interaction:i,db}=await run({sub:"rename"},{requester:"Owner Name",baseOwner:"OwnerName",ownerDiscordId:"different-discord"});
  assert.equal(db.writes.length,0);
  assert.match(i.replies[0].content,/Only the base owner/);
});

test("empty allow gamertag is rejected",async()=>{
  const {interaction:i,db}=await run({sub:"allow",gamertag:"   "});
  assert.equal(db.writes.length,0);
  assert.match(i.replies[0].content,/Gamertag cannot be empty/);
});

test("empty remove gamertag is rejected",async()=>{
  const {interaction:i,db}=await run({sub:"remove",gamertag:"\t  "});
  assert.equal(db.writes.length,0);
  assert.match(i.replies[0].content,/Gamertag cannot be empty/);
});

test("empty rename target and base name are rejected",async()=>{
  const rename=await run({sub:"rename",name:"   "});
  assert.equal(rename.db.writes.length,0);
  assert.match(rename.interaction.replies[0].content,/New base name cannot be empty/);

  const base=await run({sub:"rename",base:"  ",name:"Valid"});
  assert.equal(base.db.writes.length,0);
  assert.match(base.interaction.replies[0].content,/Base name cannot be empty/);
});
